#!/usr/bin/env python3
"""Read-only AWS Tax Settings and potentially chargeable Stockholm resource counts."""

import argparse
import json
import re
import subprocess

REGION = "eu-north-1"

INVENTORY = {
    "ec2_running": ("ec2", "describe-instances", "length(Reservations[].Instances[?State.Name=='running'][])"),
    "ec2_stopped": ("ec2", "describe-instances", "length(Reservations[].Instances[?State.Name=='stopped'][])"),
    "ebs_volumes": ("ec2", "describe-volumes", "length(Volumes)"),
    "ebs_owned_snapshots": ("ec2", "describe-snapshots", "length(Snapshots)", "--owner-ids", "self"),
    "elastic_ips": ("ec2", "describe-addresses", "length(Addresses)"),
    "nat_gateways": ("ec2", "describe-nat-gateways", "length(NatGateways[?State=='available' || State=='pending'])"),
    "rds_instances": ("rds", "describe-db-instances", "length(DBInstances)"),
    "rds_clusters": ("rds", "describe-db-clusters", "length(DBClusters)"),
    "rds_manual_instance_snapshots": ("rds", "describe-db-snapshots", "length(DBSnapshots)", "--snapshot-type", "manual"),
    "rds_manual_cluster_snapshots": ("rds", "describe-db-cluster-snapshots", "length(DBClusterSnapshots)", "--snapshot-type", "manual"),
    "load_balancers_v2": ("elbv2", "describe-load-balancers", "length(LoadBalancers)"),
    "ecr_repositories": ("ecr", "describe-repositories", "length(repositories)"),
}


def read(region, service, operation, *args, query=None):
    command = ["aws", "--no-cli-pager", "--region", region, "--output", "json", service, operation, *args]
    if query:
        command += ["--query", query]
    result = subprocess.run(command, capture_output=True, check=True, timeout=25, text=True)
    return json.loads(result.stdout)


def collect(expected_account, call=read):
    if not re.fullmatch(r"[0-9]{12}", expected_account):
        raise ValueError("Enter the approved AWS account number locally.")
    if call(REGION, "sts", "get-caller-identity")["Account"] != expected_account:
        raise ValueError("The AWS session belongs to a different account.")
    result = {"stockholm_resource_counts": {}, "tax_registration": None, "unavailable": []}
    try:
        tax = call(
            "us-east-1", "taxsettings", "get-tax-registration", "--account-id", expected_account,
            query="taxRegistration.{country:legalAddress.countryCode,type:registrationType,status:status}",
        )
        if tax:
            country = tax.get("country")
            status = tax.get("status")
            tax_type = tax.get("type")
            result["tax_registration"] = {
                "country": country if re.fullmatch(r"[A-Z]{2}", country or "") else None,
                "type": tax_type if tax_type in {"VAT", "TIN", "GST"} else None,
                "status": status if status in {"Verified", "Pending", "Rejected", "Deleted"} else None,
            }
    except (OSError, ValueError, subprocess.SubprocessError):
        result["unavailable"].append("tax_registration")
    for name, (service, operation, query, *args) in INVENTORY.items():
        try:
            value = call(REGION, service, operation, *args, query=query)
            if type(value) is not int or value < 0:
                raise ValueError("Unexpected AWS resource count.")
            result["stockholm_resource_counts"][name] = value
        except (OSError, ValueError, subprocess.SubprocessError):
            result["unavailable"].append(name)
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--account", required=True)
    args = parser.parse_args()
    try:
        print(json.dumps(collect(args.account), indent=2))
    except (OSError, ValueError, subprocess.SubprocessError):
        parser.exit(1, "AWS identity could not be verified; no account data returned.\n")
