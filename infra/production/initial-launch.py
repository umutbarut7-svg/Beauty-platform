#!/usr/bin/env python3
"""Stage a verified ORZELL release, then open ingress under separate approval."""

import argparse
import datetime as dt
import fcntl
import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
STATE = ".initial-launch.json"
STATE_DIRECTORY = Path("/var/lib/orzell/initial-launch")
COMPOSE = (
    "docker", "compose", "--project-name", "orzell-production",
    "--env-file", "/dev/null", "-f", "compose.yml", "-f", "compose.ingress.yml",
    "--profile", "migration",
)


def run(*args, capture=False):
    result = subprocess.run(args, cwd=ROOT, check=True, text=True, capture_output=capture)
    return result.stdout.strip() if capture else None


def compose(*args, capture=False):
    return run(*COMPOSE, *args, capture=capture)


def pull_release(account):
    registry = f"{account}.dkr.ecr.eu-north-1.amazonaws.com"
    with tempfile.TemporaryDirectory(prefix="orzell-ecr-") as config:
        commands = ("docker", "--config", config)
        password = subprocess.run(
            ["aws", "--no-cli-pager", "--region", "eu-north-1",
             "ecr", "get-login-password"],
            check=True, capture_output=True, timeout=30,
        ).stdout
        subprocess.run(
            [*commands, "login", "--username", "AWS", "--password-stdin", registry],
            input=password, check=True, capture_output=True, timeout=30,
        )
        run(*commands, *COMPOSE[1:], "pull", "api", "worker", "migrate", "admin", "gateway")


def verify_snapshot(snapshot, database, now):
    created = dt.datetime.fromisoformat(snapshot["SnapshotCreateTime"])
    if (
        snapshot["DBInstanceIdentifier"] != database
        or snapshot["Status"] != "available"
        or snapshot["Encrypted"] is not True
        or not dt.timedelta(0) <= now - created <= dt.timedelta(hours=1)
    ):
        raise ValueError("An available encrypted snapshot of this RDS instance from the last hour is required.")


def check_snapshot(snapshot, database):
    result = json.loads(run(
        "aws", "--no-cli-pager", "--region", "eu-north-1", "--output", "json",
        "rds", "describe-db-snapshots", "--db-snapshot-identifier", snapshot, capture=True,
    ))
    row, = result["DBSnapshots"]
    verify_snapshot(row, database, dt.datetime.now(dt.timezone.utc))


def write_state(directory, release, phase):
    temporary = directory / (STATE + ".tmp")
    with temporary.open("w", encoding="utf-8") as file:
        json.dump({"release": release, "phase": phase}, file)
        file.flush()
        os.fsync(file.fileno())
    temporary.replace(directory / STATE)


def gateway_running():
    return bool(compose("ps", "--status", "running", "--quiet", "gateway", capture=True))


def stage(directory, release, snapshot, database):
    if gateway_running():
        raise ValueError("This initial-launch workflow cannot touch an already open gateway.")
    state_file = directory / STATE
    if state_file.exists():
        state = json.loads(state_file.read_text())
        if state == {"release": release, "phase": "staged"}:
            raise ValueError("The reviewed core is already staged; do not repeat its migration.")
        if state != {"release": release, "phase": "migration-complete"}:
            raise ValueError("A prior launch or migration exists; reconcile it before proceeding.")
    else:
        check_snapshot(snapshot, database)
        pull_release(release["account"])
        write_state(directory, release, "migration-started")
        compose("run", "--rm", "--no-deps", "--pull", "never", "migrate")
        write_state(directory, release, "migration-complete")
    compose("up", "-d", "--no-build", "--pull", "never", "--wait", "--wait-timeout", "180",
            "api", "worker", "admin")
    write_state(directory, release, "staged")


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def verify_public_https(host):
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
    deadline = time.monotonic() + 120
    while time.monotonic() < deadline:
        try:
            with opener.open(f"https://{host}/api/health/ready", timeout=8) as response:
                if response.status == 200 and json.loads(response.read(4096)).get("status") == "ready":
                    return
        except (OSError, ValueError, AttributeError):
            pass
        time.sleep(4)
    raise ValueError("Public HTTPS API readiness did not pass within the opening window.")


def verify_staged_core(release):
    images = release["manifest"]["images"]
    for service, role in (("api", "api"), ("worker", "api"), ("admin", "admin")):
        containers = compose(
            "ps", "--status", "running", "--quiet", service, capture=True,
        ).splitlines()
        if len(containers) != 1:
            raise ValueError(f"Expected one running staged {service} container.")
        image, state, health = run(
            "docker", "inspect", "--type", "container", "--format",
            "{{json .Config.Image}} {{.State.Status}} "
            "{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}",
            containers[0], capture=True,
        ).split()
        if json.loads(image) != images[role] or state != "running":
            raise ValueError(f"Staged {service} does not match the reviewed image and state.")
        if service != "admin" and health != "healthy":
            raise ValueError(f"Staged {service} is not healthy.")
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
    with opener.open("http://127.0.0.1:3000/", timeout=5) as response:
        if response.status != 200:
            raise ValueError("Staged admin HTTP readiness did not pass.")


def open_ingress(directory, release):
    state = json.loads((directory / STATE).read_text())
    if state != {"release": release, "phase": "staged"} or gateway_running():
        raise ValueError("Only the exact staged release with a closed gateway can open ingress.")
    verify_staged_core(release)
    try:
        compose("up", "-d", "--no-deps", "--no-build", "--pull", "never", "--wait",
                "--wait-timeout", "60", "gateway")
        verify_public_https(release["webHost"])
    except (OSError, ValueError, KeyError, TypeError, subprocess.CalledProcessError):
        compose("stop", "gateway")
        raise
    write_state(directory, release, "open")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("phase", choices=("stage", "open"))
    parser.add_argument("--manifest", required=True, type=Path)
    parser.add_argument("--expected-sha", required=True)
    parser.add_argument("--account", required=True)
    parser.add_argument("--database", required=True)
    parser.add_argument("--snapshot")
    parser.add_argument("--approved", action="store_true")
    args = parser.parse_args()
    if not args.approved:
        parser.error("Execute only after the separate approval for this phase.")
    if args.phase == "stage" and not args.snapshot:
        parser.error("Staging requires a reviewed RDS snapshot.")
    os.environ["ORZELL_AWS_ACCOUNT"] = args.account
    os.umask(0o077)
    directory = STATE_DIRECTORY.resolve(strict=True)
    if not directory.is_dir() or directory.stat().st_mode & 0o077:
        parser.error("State directory must exist with private permissions.")
    with (directory / ".launch.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        manifest = args.manifest.resolve(strict=True)
        run(
            sys.executable, "verify-release.py", "--manifest", str(manifest),
            "--expected-sha", args.expected_sha, "--account", args.account,
            *(("--rds-id", args.database) if args.phase == "stage" else ()),
        )
        release = {
            "manifest": json.loads(manifest.read_text()),
            "account": args.account,
            "database": args.database,
            "databaseHost": os.environ["ORZELL_DB_HOST"],
            "webHost": os.environ["ORZELL_WEB_HOST"],
            "adminHost": os.environ["ORZELL_ADMIN_HOST"],
            "linksHost": os.environ["ORZELL_LINKS_HOST"],
        }
        if args.phase == "stage":
            stage(directory, release, args.snapshot, args.database)
        else:
            open_ingress(directory, release)
        print(f"PASS initial launch phase: {args.phase}")


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError) as error:
        if isinstance(error, ValueError) and not isinstance(error, json.JSONDecodeError):
            print(f"Initial launch stopped: {error}", file=sys.stderr)
        else:
            print("Initial launch stopped. Inspect persisted phase and authorized logs.", file=sys.stderr)
        raise SystemExit(1)
