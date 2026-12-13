#!/usr/bin/env python3
"""Read-only check of the production S3 adapter prerequisites."""

import argparse
import json
import re
import subprocess

REGION = "eu-north-1"
PUBLIC_BLOCK = {
    "BlockPublicAcls",
    "BlockPublicPolicy",
    "IgnorePublicAcls",
    "RestrictPublicBuckets",
}


def aws(*args):
    command = ["aws", "--no-cli-pager", "--region", REGION, "--output", "json", *args]
    result = subprocess.run(command, check=True, capture_output=True, text=True)
    return json.loads(result.stdout or "{}")


def verify_role(account, role, read):
    if not re.fullmatch(r"[0-9]{12}", account):
        raise ValueError("An AWS account number is required.")
    if not re.fullmatch(r"OrzellProduction[A-Za-z0-9+=,.@_-]{1,45}", role):
        raise ValueError("A dedicated ORZELL production role is required.")
    identity = read("sts", "get-caller-identity")
    if identity["Account"] != account or not identity["Arn"].startswith(
        f"arn:aws:sts::{account}:assumed-role/{role}/"
    ):
        raise ValueError("Run with the production application role.")



def verify_photo_bucket(bucket, account, role, read=aws):
    verify_role(account, role, read)
    args = ("--bucket", bucket, "--expected-bucket-owner", account)
    location = read("s3api", "get-bucket-location", *args)
    if location.get("LocationConstraint") != REGION:
        raise ValueError("Private photos must use the Stockholm bucket.")
    if read("s3api", "get-bucket-versioning", *args).get("Status"):
        raise ValueError("Versioned storage is incompatible with current photo erasure.")
    result = read("s3api", "get-public-access-block", *args)
    block = result.get("PublicAccessBlockConfiguration", {})
    if any(block.get(flag) is not True for flag in PUBLIC_BLOCK):
        raise ValueError("All S3 public-access blocks must be enabled.")
    result = read("s3api", "get-bucket-encryption", *args)
    rules = result["ServerSideEncryptionConfiguration"]["Rules"]
    if not rules or any(
        rule["ApplyServerSideEncryptionByDefault"]["SSEAlgorithm"] != "AES256"
        for rule in rules
    ):
        raise ValueError("Expected production bucket AES256 encryption.")


def verify_openai_binding(account, role, read=aws):
    verify_role(account, role, read)
    name = "/orzell/production/openai-api-key"
    result = read("ssm", "get-parameter", "--name", name, "--with-decryption")
    parameter = result["Parameter"]
    value = parameter.get("Value", "")
    if (
        parameter.get("Name") != name
        or parameter.get("ARN") != f"arn:aws:ssm:{REGION}:{account}:parameter{name}"
        or parameter.get("Type") != "SecureString"
        or not re.fullmatch(r"sk-[A-Za-z0-9_-]+", value)
    ):
        raise ValueError("The production OpenAI SecureString is invalid.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bucket")
    parser.add_argument("--verify-openai", action="store_true")
    parser.add_argument("--account", required=True)
    parser.add_argument("--role", required=True)
    args = parser.parse_args()
    if not (args.bucket or args.verify_openai):
        parser.error("Specify --bucket and/or --verify-openai.")
    try:
        if args.bucket:
            verify_photo_bucket(args.bucket, args.account, args.role)
        if args.verify_openai:
            verify_openai_binding(args.account, args.role)
    except subprocess.CalledProcessError as error:
        parser.exit(1, f"AWS read-only call failed ({error.cmd[6]} {error.cmd[7]}).\n")
    print("PASS requested production provider bindings; no live provider call was made.")
