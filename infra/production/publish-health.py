#!/usr/bin/env python3
"""Report the local ORZELL API and worker health; publishing is explicit."""

import argparse
import json
import subprocess
import urllib.error
import urllib.request

NAMESPACE = "ORZELL/Production"
REGION = "eu-north-1"


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def api_ready(get=None):
    if get is None:
        get = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect()).open
    try:
        with get("http://127.0.0.1:3001/health/ready", timeout=4) as response:
            return response.status == 200 and json.loads(response.read(4096))["status"] == "ready"
    except (OSError, ValueError, KeyError, TypeError):
        return False


def read_command(command):
    result = subprocess.run(command, capture_output=True, text=True, timeout=8, check=True)
    return result.stdout.strip()


def worker_healthy(read=read_command):
    try:
        ids = read([
            "docker", "compose", "-f", "compose.yml", "ps", "--all", "--quiet", "worker"
        ]).splitlines()
        if len(ids) != 1:
            return False
        container_id = ids[0]
        if len(container_id) < 12 or not all(c in "0123456789abcdef" for c in container_id):
            return False
        return read([
            "docker", "inspect", "--format",
            "{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}",
            container_id,
        ]) == "running healthy"
    except (OSError, subprocess.SubprocessError):
        return False


def metric_data(api, worker):
    return [
        {"MetricName": name, "Value": int(healthy), "Unit": "Count"}
        for name, healthy in (("ApiReady", api), ("WorkerHealthy", worker))
    ]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--publish", action="store_true")
    args = parser.parse_args()
    data = metric_data(api_ready(), worker_healthy())
    if not args.publish:
        print(json.dumps(data))
        return 0
    try:
        subprocess.run(
            ["aws", "--no-cli-pager", "--region", REGION, "cloudwatch", "put-metric-data",
             "--namespace", NAMESPACE, "--metric-data", json.dumps(data)],
            capture_output=True, timeout=15, check=True,
        )
    except (OSError, subprocess.SubprocessError):
        parser.exit(1, "Health metrics could not be published. Check scoped CloudWatch access.\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
