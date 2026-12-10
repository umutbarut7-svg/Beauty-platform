"""Inspect or narrow only the existing ORZELL synthetic provider AWS role."""

import argparse
import json
from pathlib import Path
import subprocess

ACCOUNT = "926642724499"
ROLE = "BeautyPlatformLiveAdapterTest"
REPOSITORY = "umutbarut7-svg/Beauty-platform"
REPOSITORY_OWNER_ID = "327211068"
REPOSITORY_ID = "1363270994"
RUNTIME_COMMIT = "6fab0fa973017cfe75b8005fa7f5d61c42927dc0"
ISSUER = "token.actions.githubusercontent.com"


def aws(service, operation, *args):
    reply = subprocess.run(
        ["aws", service, operation, *args, "--output", "json", "--no-cli-pager",
         "--cli-connect-timeout", "5", "--cli-read-timeout", "20"],
        capture_output=True, text=True, check=True, timeout=45,
    )
    return json.loads(reply.stdout) if reply.stdout.strip() else None


def statement(conditions):
    return {
        "Effect": "Allow",
        "Principal": {"Federated": f"arn:aws:iam::{ACCOUNT}:oidc-provider/{ISSUER}"},
        "Action": "sts:AssumeRoleWithWebIdentity",
        "Condition": {"StringEquals": {f"{ISSUER}:{key}": value for key, value in conditions.items()}},
    }


def policies():
    owner, repository = REPOSITORY.split("/")
    subject = (
        f"repo:{owner}@{REPOSITORY_OWNER_ID}/"
        f"{repository}@{REPOSITORY_ID}:ref:refs/heads/main"
    )
    baseline = {"aud": "sts.amazonaws.com", "sub": subject}
    old = {"Version": "2012-10-17", "Statement": [statement(baseline)]}
    approved = [
        ("openai", "Stage 33 single synthetic live embedding acceptance"),
        ("s3", "Stage 33 live storage erasure acceptance"),
    ]
    target = {"Version": old["Version"], "Statement": [
        statement({
            **baseline,
            "repository_id": REPOSITORY_ID,
            "ref": "refs/heads/main",
            "workflow": workflow,
            "job_workflow_ref": f"{REPOSITORY}/.github/workflows/stage33-provider-{kind}-runtime.yml@{RUNTIME_COMMIT}",
        })
        for kind, workflow in approved
    ]}
    return old, target


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    if aws("sts", "get-caller-identity")["Account"] != ACCOUNT:
        raise SystemExit("Wrong AWS account; no change.")
    role = aws("iam", "get-role", "--role-name", ROLE)["Role"]
    if role["Arn"] != f"arn:aws:iam::{ACCOUNT}:role/{ROLE}":
        raise SystemExit("Unexpected role ARN; no change.")
    current = role["AssumeRolePolicyDocument"]
    old, target = policies()
    if current == target:
        print("Exact restricted trust already active.")
        return
    if current != old:
        raise SystemExit("Existing trust differs from the reviewed baseline; no change.")
    if not args.apply:
        print(json.dumps(target, indent=2))
        print("Preview only. No IAM change.")
        return
    backup = Path("stage33-provider-previous-trust.json")
    import os
    with os.fdopen(os.open(backup, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w") as out:
        json.dump(current, out, indent=2)
    aws("iam", "update-assume-role-policy", "--role-name", ROLE,
        "--policy-document", json.dumps(target, separators=(",", ":")))
    observed = aws("iam", "get-role", "--role-name", ROLE)["Role"]["AssumeRolePolicyDocument"]
    if observed != target:
        raise SystemExit("Post-update verification differs; stop live dispatch and recheck IAM.")
    print("Restricted trust verified. The previous trust document was saved locally.")


if __name__ == "__main__":
    main()
