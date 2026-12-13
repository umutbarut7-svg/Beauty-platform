#!/usr/bin/env python3
"""Install the reviewed Docker Compose plugin on the approved new ORZELL host."""

import argparse
import hashlib
import json
import os
import platform
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

REGION = "eu-north-1"
STACK = "OrzellProduction"
PLUGIN = Path("/usr/local/lib/docker/cli-plugins/docker-compose")
STATE = Path("/var/lib/orzell/initial-launch")
IMDS = "http://169.254.169.254/latest"


def invoke(*args, capture=False):
    return subprocess.run(args, check=True, capture_output=capture, timeout=180).stdout


def check_identity(account, instance, document, stack_resource):
    if (
        document.get("accountId") != account
        or document.get("instanceId") != instance
        or document.get("region") != REGION
        or document.get("architecture") != "x86_64"
    ):
        raise ValueError("Host identity differs from the approved Stockholm instance.")
    details = stack_resource.get("StackResourceDetail", {})
    if (
        details.get("PhysicalResourceId") != instance
        or details.get("ResourceType") != "AWS::EC2::Instance"
        or details.get("ResourceStatus") not in {"CREATE_COMPLETE", "UPDATE_COMPLETE"}
    ):
        raise ValueError("The host is not the production CloudFormation ApplicationHost.")


def server_identity():
    curl = ("curl", "--silent", "--show-error", "--fail", "--noproxy", "*", "--max-time", "4")
    token = invoke(
        *curl, "--request", "PUT", "--header",
        "X-aws-ec2-metadata-token-ttl-seconds: 30", IMDS + "/api/token", capture=True,
    ).decode().strip()
    # Use curl config on stdin so the IMDS token does not appear in argv.
    if not re.fullmatch(r"[A-Za-z0-9+/=_.-]+", token):
        raise ValueError("Unexpected IMDSv2 token format.")
    response = subprocess.run(
        [*curl, "--config", "-", IMDS + "/dynamic/instance-identity/document"],
        input=f'header = "X-aws-ec2-metadata-token: {token}"\n'.encode(),
        check=True, capture_output=True, timeout=8,
    )
    return json.loads(response.stdout)


def verify_compose(data, expected):
    if not re.fullmatch(r"[0-9a-f]{64}", expected) or hashlib.sha256(data).hexdigest() != expected:
        raise ValueError("Compose binary does not match the reviewed SHA-256.")


def install_compose(data, target=PLUGIN):
    if target.exists() or target.is_symlink():
        if target.is_symlink() or not target.is_file() or target.read_bytes() != data:
            raise ValueError("A different Compose plugin is installed; leave it untouched.")
        return
    target.parent.mkdir(parents=True, exist_ok=True)
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(dir=target.parent, delete=False) as stream:
            temporary = Path(stream.name)
            stream.write(data)
            stream.flush()
            os.fchmod(stream.fileno(), 0o755)
        # A concurrent install must not replace an existing plugin.
        os.link(temporary, target)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--account", required=True)
    parser.add_argument("--instance", required=True)
    parser.add_argument("--compose-binary", required=True, type=Path)
    parser.add_argument("--compose-sha256", required=True)
    parser.add_argument("--approved", action="store_true")
    args = parser.parse_args()
    if not args.approved or os.geteuid() != 0:
        parser.error("Run as root only after the assigned host setup is approved.")
    if not re.fullmatch(r"\d{12}", args.account) or not re.fullmatch(r"i-[0-9a-f]{17}", args.instance):
        parser.error("Supply the exact AWS account and instance for the approved stack.")
    release = dict(line.split("=", 1) for line in Path("/etc/os-release").read_text().splitlines()
                   if "=" in line)
    if release.get("ID", "").strip('"') != "amzn" or release.get("VERSION_ID", "").strip('"') != "2023" or platform.machine() != "x86_64":
        raise ValueError("Expected the reviewed Amazon Linux 2023 x86-64 host.")

    document = server_identity()
    identity = json.loads(invoke("aws", "--no-cli-pager", "--region", REGION,
                                 "--output", "json", "sts", "get-caller-identity", capture=True))
    if identity["Account"] != args.account:
        raise ValueError("AWS CLI is authenticated to a different account.")
    resource = json.loads(invoke(
        "aws", "--no-cli-pager", "--region", REGION, "--output", "json",
        "cloudformation", "describe-stack-resource", "--stack-name", STACK,
        "--logical-resource-id", "ApplicationHost", capture=True,
    ))
    check_identity(args.account, args.instance, document, resource)
    data = args.compose_binary.read_bytes()
    verify_compose(data, args.compose_sha256)
    if PLUGIN.is_symlink() or (PLUGIN.exists() and PLUGIN.read_bytes() != data):
        raise ValueError("A different Compose plugin is installed; leave it untouched.")
    if shutil.which("docker") is None:
        invoke("dnf", "install", "-y", "docker")
    install_compose(data)
    invoke("docker", "compose", "version")
    if STATE.is_symlink():
        raise ValueError("The production state path must not be a symbolic link.")
    STATE.mkdir(mode=0o700, parents=True, exist_ok=True)
    if not STATE.is_dir() or STATE.stat().st_uid != 0 or STATE.stat().st_mode & 0o077:
        raise ValueError("The initial-launch state directory must be private and root-owned.")
    active = subprocess.run(
        ["systemctl", "is-active", "--quiet", "docker"], check=False, timeout=10
    ).returncode == 0
    if not active:
        containers = Path("/var/lib/docker/containers")
        if Path("/etc/docker/daemon.json").exists() or (
            containers.is_dir() and any(containers.iterdir())
        ):
            raise ValueError("Docker is stopped on a configured host; automatic startup is unsafe.")
        invoke("systemctl", "enable", "--now", "docker")
    print("PASS approved host runtime setup. No application, provider or timer started.")


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, subprocess.SubprocessError) as error:
        if isinstance(error, ValueError) and not isinstance(error, json.JSONDecodeError):
            print(f"Host setup stopped: {error}", file=os.sys.stderr)
        else:
            print("Host setup stopped. Inspect authorized host logs.", file=os.sys.stderr)
        raise SystemExit(1)
