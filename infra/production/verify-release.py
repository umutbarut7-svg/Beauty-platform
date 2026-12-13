#!/usr/bin/env python3
"""Verify the reviewed ORZELL release inputs and optionally AWS readiness, read only."""

import argparse
import datetime as dt
import json
import os
import re
import subprocess

REGION = "eu-north-1"
HOST_KEYS = ("ORZELL_WEB_HOST", "ORZELL_ADMIN_HOST", "ORZELL_LINKS_HOST")
IMAGES = {
    "api": "ORZELL_API_IMAGE",
    "migration": "ORZELL_MIGRATION_IMAGE",
    "admin": "ORZELL_ADMIN_IMAGE",
    "gateway": "ORZELL_GATEWAY_IMAGE",
}


def verify_inputs(manifest, expected_sha, account, environ):
    if not re.fullmatch(r"[0-9a-f]{40}", expected_sha):
        raise ValueError("Expected a full reviewed application commit SHA.")
    if manifest["applicationSha"] != expected_sha:
        raise ValueError("Release manifest does not match the reviewed application.")
    if not re.fullmatch(r"[0-9]{12}", account):
        raise ValueError("Expected the authorized AWS account.")
    images = manifest["images"]
    if set(images) != set(IMAGES):
        raise ValueError("Expected reviewed API, migration, admin and gateway images.")
    pattern = re.compile(
        rf"{account}\.dkr\.ecr\.{REGION}\.amazonaws\.com/"
        r"(?P<repo>orzell/production)"
        r"@(?P<digest>sha256:[0-9a-f]{64})"
    )
    refs = []
    for service, key in IMAGES.items():
        reference = images[service]
        match = pattern.fullmatch(reference)
        if not match or environ.get(key) != reference:
            raise ValueError(f"{key} must match the reviewed Stockholm ECR digest.")
        refs.append((match["repo"], match["digest"], f"{service}-{expected_sha}"))
    if len({digest for _, digest, _ in refs}) != len(IMAGES):
        raise ValueError("The four reviewed release images must have distinct digests.")

    hosts = [environ.get(key, "") for key in HOST_KEYS]
    if len(set(hosts)) != 3 or any(
        not re.fullmatch(r"(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*orzell\.app", host)
        for host in hosts
    ):
        raise ValueError("Customer, admin and links need separate ORZELL DNS names.")
    if manifest.get("origins") != dict(zip(("web", "admin", "links"), hosts)):
        raise ValueError("Release hostnames differ from the reviewed image manifest.")
    return refs


def verify_database(database, now, rds_endpoint):
    if (
        database["DBInstanceStatus"] != "available"
        or database["Engine"] != "postgres"
        or not database["EngineVersion"].startswith("17.")
        or database["DBName"] != "orzell"
        or database["Endpoint"]["Address"] != rds_endpoint
        or database["PubliclyAccessible"] is not False
        or database["StorageEncrypted"] is not True
        or database["DeletionProtection"] is not True
        or database["BackupRetentionPeriod"] < 7
    ):
        raise ValueError("RDS does not match the reviewed private production configuration.")
    restorable = dt.datetime.fromisoformat(database["LatestRestorableTime"])
    if not dt.timedelta(0) <= now - restorable <= dt.timedelta(minutes=30):
        raise ValueError("RDS point-in-time restore evidence is stale.")
    if any(
        group["ParameterApplyStatus"] != "in-sync"
        for group in database["DBParameterGroups"]
    ) or not database["DBParameterGroups"]:
        raise ValueError("The PostgreSQL parameter group is not in sync.")


def aws(*args):
    command = ["aws", "--no-cli-pager", "--region", REGION, "--output", "json", *args]
    result = subprocess.run(command, check=True, capture_output=True, text=True)
    return json.loads(result.stdout)


def verify_ecr(refs, account, read=aws):
    if read("sts", "get-caller-identity")["Account"] != account:
        raise ValueError("AWS account differs from the authorized production account.")
    for repo, digest, tag in refs:
        result = read(
            "ecr", "describe-images", "--registry-id", account, "--repository-name",
            repo, "--image-ids", f"imageDigest={digest}",
        )
        if not any(
            row["imageDigest"] == digest and tag in (row.get("imageTags") or [])
            for row in result["imageDetails"]
        ):
            raise ValueError("A reviewed image or its immutable role/SHA tag is missing.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--expected-sha", required=True)
    parser.add_argument("--account", required=True)
    parser.add_argument("--check-ecr", action="store_true")
    parser.add_argument("--rds-id", help="Optional already running production RDS instance ID")
    args = parser.parse_args()
    try:
        with open(args.manifest, encoding="utf-8") as file:
            refs = verify_inputs(json.load(file), args.expected_sha, args.account, os.environ)
        if args.check_ecr or args.rds_id:
            verify_ecr(refs, args.account)
        if args.rds_id:
            result = aws("rds", "describe-db-instances", "--db-instance-identifier", args.rds_id)
            database, = result["DBInstances"]
            verify_database(database, dt.datetime.now(dt.timezone.utc), os.environ.get("ORZELL_DB_HOST"))
            for group in database["DBParameterGroups"]:
                result = aws(
                    "rds", "describe-db-parameters", "--db-parameter-group-name",
                    group["DBParameterGroupName"], "--source", "user",
                )
                if not any(
                    param.get("ParameterName") == "rds.force_ssl" and param.get("ParameterValue") == "1"
                    for param in result["Parameters"]
                ):
                    raise ValueError("RDS TLS enforcement is not configured.")
    except (KeyError, TypeError, ValueError, OSError, subprocess.CalledProcessError) as error:
        if isinstance(error, ValueError) and not isinstance(error, json.JSONDecodeError):
            parser.exit(1, f"Release verification failed: {error}\n")
        parser.exit(1, "Release verification failed: invalid input or AWS read failed.\n")
    print("PASS selected read-only release checks. No deploy or restore was run.")


if __name__ == "__main__":
    main()
