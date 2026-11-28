"""Rebind the installed backup producer to the reviewed current image pair."""
import importlib.util
import json
from pathlib import Path
import re
import sys
import time

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("preview_transport", HERE / "dispatch-admin.py")
transport = importlib.util.module_from_spec(spec)
spec.loader.exec_module(transport)
require = transport.require

PATCH = r"""
OLD = "247668b35e8a8d63cdfda3f0e56dbc50be1acdab"
PREVIOUS_APP = "2e56def282c97a804a2f3d6c9b36a53b42a09df5"
APP = "dd1015508c309aa637e8dadc4fa92d691f68f504"
WORKER = "sha256:f13b300b0a0a236553b174b6453fc1d8ec3c06b1c912074401e625371464c99e"
API = "sha256:cdf870de3a8dd84c6fe0d0d93290c0c21b56ed3dbc2dffa214d39b638f4e3e69"
RECIPIENT = "241abc0895734f656d4a5920ad074e008f56c405b0d5a144b0e823777293c84c"
SIGNER = "1c99e1da54a5e4a303c98f42fddb15c8d924320a6ef772bbf15c61cebc22f13f"
PRODUCER = "managed-database-backup.py"
HASHES = {
    PRODUCER: "7f7d23af8c57edc4167f85701ffb9cf4708e3673661097527634fbaee1732028",
    "produce-backup.py": "36d9aa04d2b957d5f5b3cf77194abaca768b74675fefce6eb16f497a12714c99",
    "verified-backup.py": "7dfda5a588650a209ebe2705fd71bdb455f7ffe1917f4e1230a2559e52245c94",
    "backup-manifest.py": "2ad7d7c7634c9de033535a13483f5a899eda23fb1a3f87819a44ebed673f7a43",
    "encrypted-backup.py": "1753d75e1e8cac0f2ff6217d92eb3918465275f24b81b7cdffa1debe20e4b3f3",
}

def patched(text):
    substitutions = (
        (f'APPLICATION = "{PREVIOUS_APP}"', f'APPLICATION = "{APP}"'),
        (f'IMAGE = "{WORKER}"', f'IMAGE = "{API}"\nWORKER_IMAGE = "{WORKER}"'),
        ('name != "postgres" and value[1] != IMAGE',
         'name != "postgres" and value[1] != (IMAGE if name == "api" else WORKER_IMAGE)'),
    )
    for old, new in substitutions:
        if text.count(old) != 1:
            raise ValueError("PRODUCER_PATCH_DOES_NOT_MATCH")
        text = text.replace(old, new, 1)
    return text
"""

HOST = r"""
import datetime, fcntl, hashlib, json, os, re, shutil, stat, subprocess, tempfile
from pathlib import Path

def ensure(condition, reason):
    if not condition:
        raise ValueError(reason)

def read(path, limit=65536, private=True):
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW), "rb") as handle:
        mode = os.fstat(handle.fileno())
        ensure(stat.S_ISREG(mode.st_mode) and mode.st_uid == 0
               and (not private or not (mode.st_mode & 0o077))
               and 0 < mode.st_size <= limit, "UNSAFE_LOCAL_FILE")
        return handle.read(limit + 1)

def command(args, timeout=30, confirm=True):
    result = subprocess.run(args, capture_output=True, text=True, timeout=timeout)
    ensure(not confirm or result.returncode == 0, "HOST_COMMAND_FAILED")
    return result

def runtime():
    pair = {}
    for service in ("api", "worker", "postgres"):
        content = command(["docker", "inspect", "--format", "{{.Id}}|{{.Image}}|{{.State.StartedAt}}|{{.State.Running}}",
                           "beauty-preview-" + service + "-1"]).stdout.strip().split("|")
        ensure(len(content) == 4 and content[-1] == "true", "LIVE_SERVICE_NOT_RUNNING")
        pair[service] = content
    ensure(pair["api"][1] == API and pair["worker"][1] == WORKER, "LIVE_IMAGE_PAIR_DIFFERS")
    return pair

def atomic(path, data, mode):
    fd, name = tempfile.mkstemp(prefix=".crm-rebind-", dir=path.parent)
    try:
        with os.fdopen(fd, "wb") as handle:
            os.fchmod(handle.fileno(), mode)
            handle.write(data)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(name, path)
    finally:
        if os.path.exists(name):
            os.unlink(name)

def filesystem_inventory(root):
    rows = []
    for child in root.iterdir():
        if child.is_symlink() or not child.is_dir():
            continue
        result = command(["du", "-sxB1", str(child)], timeout=20, confirm=False)
        if result.returncode == 0:
            rows.append((int(result.stdout.split()[0]), child.name))
    print(json.dumps({"largest_live_root_directories": sorted(rows, reverse=True)[:8],
                      "docker_root": command(["docker", "info", "--format", "{{.DockerRootDir}}"]).stdout.strip(),
                      "free_bytes": shutil.disk_usage(root).free}, sort_keys=True), flush=True)

def main():
    ensure(os.geteuid() == 0, "ROOT_REQUIRED")
    root = Path("/opt/epifiz/backup")
    ensure(root.is_dir() and not root.is_symlink(), "BACKUP_ROOT_DIFFERS")
    before = runtime()
    config_path = root / "managed-config.json"
    prior_config = read(config_path)
    config = json.loads(prior_config)
    ensure(config == {"version": 1, "recipient": RECIPIENT, "signer": SIGNER,
                      "application": PREVIOUS_APP, "image": WORKER, "release": OLD},
           "UNEXPECTED_MANAGED_CONFIG")
    ensure(shutil.disk_usage(root).free >= 1024**3 + 2 * 128 * 1024**2, "BACKUP_DISK_RESERVE_REQUIRED")
    # Existing daily receipts are never replaced or reissued.
    today = datetime.datetime.now(datetime.timezone.utc).date().isoformat()
    ensure(not (root / "runs" / today / "started.json").exists(), "DAILY_ATTEMPT_REQUIRES_INSPECTION")
    source_dir = root / "releases" / OLD
    files = {name: read(source_dir / name) for name in HASHES}
    ensure(all(hashlib.sha256(files[name]).hexdigest() == HASHES[name] for name in files),
           "INSTALLED_RELEASE_HASH_DIFFERS")
    producer = patched(files[PRODUCER].decode()).encode()
    compile(producer, PRODUCER, "exec")
    release = hashlib.sha256(producer).hexdigest()[:40]
    target = root / "releases" / release
    ensure(not os.path.lexists(target), "BACKUP_REBIND_ALREADY_ATTEMPTED")
    units = {}
    for name, mode in (("orzell-database-backup.service", "run"), ("orzell-backup-health.service", "health")):
        path = Path("/etc/systemd/system") / name
        body = read(path, private=False)
        anchor = f"ExecStart=/usr/bin/python3 {source_dir / PRODUCER} {mode}\n".encode()
        ensure(body.count(anchor) == 1 and not command(["systemctl", "show", "-p", "DropInPaths", "--value", name]).stdout.strip()
               and command(["systemctl", "show", "-p", "ActiveState", "--value", name]).stdout.strip() in {"inactive", "failed"},
               "BACKUP_UNIT_DIFFERS_OR_RUNNING")
        units[path] = (body, body.replace(anchor, f"ExecStart=/usr/bin/python3 {target / PRODUCER} {mode}\n".encode(), 1))
    lock_path = root / "state/run.lock"
    with os.fdopen(os.open(lock_path, os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600), "r+") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        ensure(runtime() == before and read(config_path) == prior_config, "LIVE_STATE_CHANGED")
        target.mkdir(mode=0o700)
        for name, data in {**files, PRODUCER: producer}.items():
            atomic(target / name, data, 0o600)
        updated = {**config, "application": APP, "image": API, "release": release}
        try:
            atomic(config_path, json.dumps(updated, sort_keys=True).encode(), 0o600)
            for path, (_, changed) in units.items():
                atomic(path, changed, 0o644)
            command(["systemd-analyze", "verify", *map(str, units)])
            command(["systemctl", "daemon-reload"])
        except Exception:
            atomic(config_path, prior_config, 0o600)
            for path, (original, _) in units.items():
                atomic(path, original, 0o644)
            command(["systemctl", "daemon-reload"])
            raise
    print(json.dumps({"backup_rebound": True, "bound_application": APP, "bound_api": API,
                      "bound_worker": WORKER, "managed_release": release}), flush=True)
    backup = command(["systemctl", "start", "orzell-database-backup.service"], timeout=670, confirm=False)
    if backup.returncode != 0:
        journal = command(["journalctl", "-u", "orzell-database-backup.service", "-n", "15", "--no-pager", "-o", "cat"]).stdout
        reasons = re.findall(r'"reason"\s*:\s*"([A-Z_]{4,80})"', journal)
        print(json.dumps({"backup_success": False, "reason": reasons[-1] if reasons else "BACKUP_SERVICE_FAILED"}), flush=True)
        raise ValueError("CURRENT_BACKUP_FAILED")
    receipt = json.loads(read(root / "runs" / today / "result.json"))
    ensure(receipt["status"] == "BACKUP_VERIFIED" and receipt["applicationSha"] == APP
           and receipt["recipient"] == RECIPIENT and receipt["signer"] == SIGNER
           and re.fullmatch(r"[0-9a-f]{64}", receipt["sha256"]) and runtime() == before,
           "CURRENT_BACKUP_RECEIPT_DIFFERS")
    print(json.dumps({"backup_success": True, "backup_id": receipt["backupId"], "object_key": receipt["objectKey"],
                      "version": receipt["versionId"], "bytes": receipt["bytes"], "sha256": receipt["sha256"],
                      "verified_at": receipt["verifiedAt"], "live_containers_unchanged": True}, sort_keys=True), flush=True)
    filesystem_inventory(root.parent)

try:
    main()
except Exception as error:
    print(json.dumps({"error": str(error) if isinstance(error, ValueError) and re.fullmatch(r"[A-Z_]{3,80}", str(error)) else type(error).__name__}), flush=True)
    raise SystemExit(1)
"""

def check():
    helper = {}
    exec(compile(PATCH, "<backup-image-binding>", "exec"), helper)
    source = (HERE / helper["PRODUCER"]).read_text()
    updated = helper["patched"](source)
    compile(updated, helper["PRODUCER"], "exec")
    compile(PATCH + HOST, "<live-backup-rebind>", "exec")
    import types
    module = types.ModuleType("temporary_managed_producer")
    exec(compile(updated, helper["PRODUCER"], "exec"), module.__dict__)
    def inspect(service_image):
        return lambda args: f"id|{service_image[args[-1].split('-')[2]]}|0|started|true|false".encode()
    pair = {"api": helper["API"], "worker": helper["WORKER"], "postgres": "pg"}
    require(set(module.services(inspect(pair))) == set(pair), "Reviewed image pair rejected")
    for name in ("api", "worker"):
        try:
            module.services(inspect({**pair, name: "sha256:unreviewed"}))
        except ValueError as error:
            require(str(error) == "BACKUP_RELEASE_REQUIRES_REVIEW", "Unexpected rejection")
        else:
            raise transport.Stop("Image drift was accepted")
    print("REVIEWED_PAIR_PASSES_AND_DRIFT_IS_REJECTED")

def host():
    require(transport.aws("sts", "get-caller-identity")["Arn"].startswith(
        "arn:aws:sts::926642724499:assumed-role/BeautyPlatformPreviewOperations/"), "Preview role differs")
    instance = "i-09fe7fdb5f10d63b6"
    script = "PYTHONDONTWRITEBYTECODE=1 python3 - <<'ORZELL_BACKUP_REBIND'\n" + PATCH + HOST + "\nORZELL_BACKUP_REBIND"
    reply = transport.aws("ssm", "send-command", "--instance-ids", instance,
                          "--document-name", "AWS-RunShellScript", "--parameters",
                          json.dumps({"commands":[script], "executionTimeout":["800"]}),
                          "--comment", "ORZELL pinned image backup rebind and managed snapshot")
    command_id = reply["Command"]["CommandId"]
    require(bool(re.fullmatch(r"[0-9a-f-]{36}", command_id)), "Invalid operation ID")
    print("SSM command:", command_id, flush=True)
    for _ in range(102):
        time.sleep(8)
        reply = transport.aws("ssm", "get-command-invocation", "--command-id", command_id, "--instance-id", instance)
        if reply["Status"] not in {"Pending", "InProgress", "Delayed"}:
            break
    output = reply["StandardOutputContent"]
    require(len(output) < 8000, "Unexpected backup report size")
    rows = [json.loads(line) for line in output.splitlines()]
    for row in rows:
        print(json.dumps(row, sort_keys=True))
    require(reply["Status"] == "Success" and any(row.get("backup_success") for row in rows),
            "Backup not verified. Inspect existing run before retrying.")

if __name__ == "__main__":
    try:
        {"check": check, "host": host}[sys.argv[1]]()
    except Exception as error:
        print(str(error) if isinstance(error, transport.Stop) else "Backup rebind stopped; private diagnostics withheld")
        raise SystemExit(1)
