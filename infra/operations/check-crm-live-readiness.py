"""Verify the fixed CRM package and read only host readiness metadata."""
import hashlib
import importlib.util
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import time
import urllib.request
import zipfile

spec = importlib.util.spec_from_file_location(
    "preview_transport", Path(__file__).with_name("dispatch-admin.py")
)
transport = importlib.util.module_from_spec(spec)
spec.loader.exec_module(transport)
require = transport.require
MERGE = "dd1c93d24b95cb1f3d5766061dd0d50425ad3733"
TREE = "2584777f81dcb9f6244d8b8e53818846c1e13fea"
HEAD = "396ea7cbba9d07e779cf6e526bd2ed408acc83d5"
ARTIFACT = 15279104115
RUN = 46186236783
OUTER = "a3b5dd99941046c6688f5611cb813da08fcc349c69c2289d2cf86dc1ff8984d3"
INNER = "59c46bef20bd9f74b58da3a2260d7ec0689a57cd3740a01d6f0295b37d8e6922"
INSTANCE = "i-09fe7fdb5f10d63b6"
IMAGE_IDS = {
    "api": "sha256:556e0d034270f1f32cf2898e704d9ee2b6064623894bf36f016f8d86299eb41b",
    "migrate": "sha256:6ac01f6fa38518ee7e09ce610ec62667402a40d70fa9914b5c39b6ae54716b6e",
}

HOST_INSPECTION = r"""
import datetime, hashlib, json, re, shutil, subprocess
from pathlib import Path

def read(args):
    result = subprocess.run(args, capture_output=True, text=True, timeout=25, check=True)
    if len(result.stdout) > 8192:
        raise ValueError()
    return result.stdout.strip()

def image(service):
    return read(["docker", "inspect", "--format", "{{.Image}}", "beauty-preview-"+service+"-1"])

def obj(path):
    file = Path(path)
    if not file.is_file() or file.is_symlink() or file.stat().st_size > 32768:
        return {}
    return json.loads(file.read_text())

before = {name: image(name) for name in ("api", "worker", "postgres", "admin", "gateway")}
config = obj("/opt/epifiz/backup/managed-config.json")
state = obj("/opt/epifiz/backup/state/state.json")
release = config.get("release", "")
producer = Path("/opt/epifiz/backup/releases") / release / "managed-database-backup.py"
binding = re.search(r'^IMAGE = "(sha256:[0-9a-f]{64})"$', producer.read_text(), re.M) if re.fullmatch(r"[0-9a-f]{40}", release) and producer.is_file() and producer.stat().st_size < 60000 else None
pg = "beauty-preview-postgres-1"
sql = '''BEGIN READ ONLY;
SELECT current_setting('server_version_num');
SELECT count(*) FROM "_prisma_migrations" WHERE finished_at IS NULL AND rolled_back_at IS NULL;
SELECT count(*) FROM "_prisma_migrations" WHERE migration_name='20261128000000_crm_booking_identity' AND finished_at IS NOT NULL AND rolled_back_at IS NULL;
COMMIT;'''
schema = read(["docker", "exec", pg, "psql", "-XqAt", "-v", "ON_ERROR_STOP=1", "-U", "beauty", "-d", "beauty_preview", "-c", sql]).splitlines()
expected = "sha256:cdf870de3a8dd84c6fe0d0d93290c0c21b56ed3dbc2dffa214d39b638f4e3e69"
report = {
    "api_matches_prior_manifest": before["api"] == expected,
    "worker_matches_api": before["worker"] == before["api"],
    "backup_config_present": bool(config),
    "backup_image_matches_live_api_and_worker": config.get("image") == before["api"] == before["worker"],
    "backup_producer_matches_config": bool(binding and binding[1] == config.get("image")),
    "backup_timer_active": read(["systemctl", "show", "--property=ActiveState", "--value", "orzell-database-backup.timer"]) == "active",
    "backup_last_attempt": state.get("lastAttemptStatus") if state.get("lastAttemptStatus") in {"SUCCESS","FAILED","RUNNING"} else None,
    "backup_last_success": state.get("lastSuccessAt") if re.fullmatch(r"[0-9TZ:-]{20}", str(state.get("lastSuccessAt"))) else None,
    "postgres_version": int(schema[0]),
    "failed_migrations": int(schema[1]),
    "crm_migration_applied": int(schema[2]) == 1,
    "disk_above_3gb": shutil.disk_usage("/opt/epifiz").free > 3_000_000_000,
    "images_unchanged": before == {name: image(name) for name in before},
}
print(json.dumps(report, sort_keys=True))
"""

def package():
    commit = transport.github("git/commits/" + MERGE)
    require(commit["tree"]["sha"] == TREE, "Merged release tree differs")
    artifact = transport.github(f"actions/artifacts/{ARTIFACT}")
    size = artifact.get("size_in_bytes")
    require(artifact["digest"] == "sha256:" + OUTER and not artifact["expired"]
            and size == 772552245 and artifact["workflow_run"]["id"] == RUN
            and artifact["workflow_run"]["head_sha"] == HEAD, "Archive metadata differs")
    for run in (RUN, 46186236724, 46186236865, 46186236716, 46186236718):
        state = transport.github(f"actions/runs/{run}")
        require(state["head_sha"] == HEAD and state["status"] == "completed"
                and state["conclusion"] == "success", "Release gate differs")
    with tempfile.TemporaryFile() as file:
        digest = hashlib.sha256()
        length = 0
        with urllib.request.urlopen(transport.transfer_url(ARTIFACT), timeout=60) as response:
            while chunk := response.read(4 * 1024 * 1024):
                length += len(chunk)
                require(length <= size, "Archive exceeded its declared size")
                digest.update(chunk)
                file.write(chunk)
        require(length == size and digest.hexdigest() == OUTER, "Archive byte digest differs")
        file.seek(0)
        with zipfile.ZipFile(file) as archive:
            require(sorted(archive.namelist()) == ["images.tar.gz", "manifest.json"]
                    and archive.getinfo("manifest.json").file_size < 4096
                    and archive.getinfo("images.tar.gz").file_size == 772551493,
                    "Archive entries differ")
            manifest = json.loads(archive.read("manifest.json"))
            require(manifest["sourceTree"] == TREE and manifest["images"] == IMAGE_IDS
                    and manifest["sha256"] == INNER and manifest["migration"] == "PASS"
                    and manifest["isolatedRestore"] == "PASS"
                    and manifest["liveDeployment"] is False, "Image manifest differs")
            with archive.open("images.tar.gz") as images:
                require(hashlib.file_digest(images, "sha256").hexdigest() == INNER,
                        "Image archive byte digest differs")
    print("PACKAGE_BYTES_AND_REVIEWED_TREE_VERIFIED")

def inspect():
    identity = transport.aws("sts", "get-caller-identity")
    require(identity["Arn"].startswith("arn:aws:sts::926642724499:assumed-role/BeautyPlatformPreviewOperations/"),
            "Preview role differs")
    script = "python3 - <<'ORZELL_CRM_READ_ONLY'\n" + HOST_INSPECTION + "\nORZELL_CRM_READ_ONLY"
    out = transport.aws("ssm", "send-command", "--instance-ids", INSTANCE,
                        "--document-name", "AWS-RunShellScript", "--parameters",
                        json.dumps({"commands": [script], "executionTimeout": ["120"]}),
                        "--comment", "ORZELL CRM read-only cutover readiness")
    command = out["Command"]["CommandId"]
    require(bool(re.fullmatch(r"[0-9a-f-]{36}", command)), "Invalid operation ID")
    print("SSM command:", command, flush=True)
    for _ in range(32):
        time.sleep(5)
        result = transport.aws("ssm", "get-command-invocation", "--command-id", command, "--instance-id", INSTANCE)
        if result["Status"] not in {"Pending", "InProgress", "Delayed"}:
            break
    require(result["Status"] == "Success", "Live inspection incomplete")
    output = result["StandardOutputContent"]
    require(len(output) < 3500, "Live inspection output exceeds limit")
    report = json.loads(output)
    print(json.dumps(report, sort_keys=True))
    require(report["images_unchanged"], "Live services changed during inspection")
    if not report["backup_image_matches_live_api_and_worker"]:
        print("CUTOVER_BLOCKED: MANAGED_BACKUP_IMAGE_BINDING_DIFFERS")

if __name__ == "__main__":
    try:
        {"package": package, "inspect": inspect}[sys.argv[1]]()
    except Exception as error:
        print(str(error) if isinstance(error, transport.Stop) else "CRM readiness stopped; private diagnostics withheld")
        raise SystemExit(1)
