"""Inspect production backup failure and reclaim only identified package/build cache."""
import importlib.util
import json
from pathlib import Path
import re
import sys
import time

DIRECTORY = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("preview_transport", DIRECTORY / "dispatch-admin.py")
transport = importlib.util.module_from_spec(spec)
spec.loader.exec_module(transport)
require = transport.require
INSTANCE = "i-09fe7fdb5f10d63b6"

HOST = r"""
import collections, hashlib, json, os, re, shutil, stat, subprocess, zipfile
from pathlib import Path

def execute(args, timeout=40):
    result = subprocess.run(args, capture_output=True, text=True, timeout=timeout)
    if result.returncode:
        raise ValueError("HOST_COMMAND_FAILED")
    return result.stdout

def checksum_state():
    rows = execute(["docker", "ps", "-aq", "--no-trunc"]).splitlines()
    if not rows or len(rows) > 100 or not all(re.fullmatch(r"[0-9a-f]{64}", row) for row in rows):
        raise ValueError("DOCKER_CONTAINER_INVENTORY_DIFFERS")
    fields = "{{.Id}}|{{.Image}}|{{.State.StartedAt}}|{{.State.Running}}|{{.Name}}"
    containers = sorted(execute(["docker", "inspect", "--format", fields, *rows]).splitlines())
    images = sorted(set(execute(["docker", "image", "ls", "-aq", "--no-trunc"]).splitlines()))
    volumes = sorted(execute(["docker", "volume", "ls", "-q"]).splitlines())
    return containers, images, volumes

def read_json(path):
    location = Path(path)
    if not location.is_file() or location.is_symlink() or location.stat().st_size > 32768:
        raise ValueError("INVALID_BACKUP_RECORD")
    return json.loads(location.read_text())

def measured(path):
    try:
        return int(execute(["du", "-sxB1", path], timeout=25).split()[0])
    except (OSError, ValueError, subprocess.TimeoutExpired):
        return None

def build_cache():
    lines = execute(["docker", "system", "df", "--format", "{{json .}}"]).splitlines()
    rows = [json.loads(line) for line in lines]
    return next(({"size": row["Size"], "reclaimable": row["Reclaimable"], "active": row["Active"]}
                 for row in rows if row["Type"] == "Build Cache"), {})

if os.geteuid() != 0:
    raise ValueError("HOST_ROOT_REQUIRED")
before = checksum_state()
services = {}
for line in before[0]:
    _, image, _, running, name = line.split("|")
    if name in {"/beauty-preview-api-1","/beauty-preview-worker-1"}:
        if running != "true" or not re.fullmatch(r"sha256:[0-9a-f]{64}", image):
            raise ValueError("LIVE_SOURCE_UNKNOWN")
        services[name.split("-")[2]] = image
if set(services) != {"api", "worker"}:
    raise ValueError("LIVE_SOURCE_UNKNOWN")

root = Path("/opt/epifiz/backup")
config = read_json(root / "managed-config.json")
state = read_json(root / "state/state.json")
journal = execute(["journalctl", "-u", "orzell-database-backup.service", "-n", "120", "--no-pager", "-o", "cat"])
reasons = re.findall(r'"reason"\s*:\s*"([A-Z_]{4,80})"', journal)
storage = {path: measured(path) for path in (
    "/opt/epifiz", "/opt/epifiz/backup", "/var/lib/docker", "/var/lib/containerd",
    "/var/cache/apt/archives", "/var/log", "/tmp",
)}
free = shutil.disk_usage("/opt/epifiz").free
cache = build_cache()
print(json.dumps({
    "api_worker_images": services,
    "backup_image": config.get("image"),
    "backup_release": config.get("release"),
    "backup_last_success": state.get("lastSuccessAt"),
    "backup_last_attempt": state.get("lastAttemptStatus"),
    "backup_last_failure_codes": dict(collections.Counter(reasons[-12:])),
    "free_bytes_before": free,
    "directory_bytes": storage,
    "builder_cache": cache,
}, sort_keys=True), flush=True)

# Inspect completed operation storage without reading file contents or
# removing artifacts that may still be required for rollback.
operation_root = Path("/opt/epifiz/operations")
operations = []
for child in operation_root.iterdir():
    if child.is_symlink() or not child.is_dir() or not re.fullmatch(r"[a-zA-Z0-9_.-]{1,100}", child.name):
        continue
    files = []
    for entry in child.iterdir():
        if entry.is_symlink() or not entry.is_file() or not re.fullmatch(r"[a-zA-Z0-9_.-]{1,100}", entry.name):
            continue
        st = entry.stat()
        if st.st_size >= 20_000_000:
            files.append((entry.name, st.st_size, st.st_nlink, int(st.st_mtime)))
    size = measured(str(child))
    if size and size >= 20_000_000:
        operations.append({"directory": child.name, "bytes": size, "largest_files": sorted(files, key=lambda x: -x[1])[:6],
                           "completion_marker": any((child / name).is_file() for name in ("complete", "result.json", "result.pending"))})
for operation in sorted(operations, key=lambda row: -row["bytes"])[:14]:
    print(json.dumps({"operation_storage": operation}, sort_keys=True), flush=True)
cleaned = []
pinned = (
    ("appointment-materials-release-20261105-1", "2e56def282c97a804a2f3d6c9b36a53b42a09df5", "12c149596cb90ecff1c76a4120874356638fa6db17370e53c9b64f964a3411a4", 772119203),
    ("catalog-b2b-release-20261104-1", "2e0c52f705d4ec26f161720a97914aa56965e0c2", "8091beee269f3e52d71554f50063d114f5b7eb2462cf8b918491a4c2f6176177", 772034003),
)
members = {"images.tar.gz", "release.json", "api-evidence.json", "worker-evidence.json"}
if operation_root.resolve() != operation_root:
    raise ValueError("OPERATION_ROOT_DIFFERS")
for name, source, payload_sha, size in pinned:
    if shutil.disk_usage("/opt/epifiz").free >= 3_000_000_000:
        break
    directory = operation_root / name
    if directory.resolve() != directory:
        raise ValueError("OPERATION_DIRECTORY_DIFFERS")
    receipt = read_json(directory / "result.json")
    if receipt.get("status") != "COMPLETED" or receipt.get("source") != source:
        raise ValueError("OPERATION_NOT_COMPLETED")
    wrapper = directory / "artifact.zip"
    with os.fdopen(os.open(wrapper, os.O_RDONLY | os.O_NOFOLLOW), "rb") as handle:
        info = os.fstat(handle.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or info.st_size != size:
            raise ValueError("TRANSPORT_ARCHIVE_DIFFERS")
        checked = {}
        with zipfile.ZipFile(handle) as archive:
            if len(archive.infolist()) != len(members) or set(archive.namelist()) != members:
                raise ValueError("TRANSPORT_MEMBERS_DIFFERS")
            for member in archive.infolist():
                with os.fdopen(os.open(directory / member.filename, os.O_RDONLY | os.O_NOFOLLOW), "rb") as copy:
                    original = os.fstat(copy.fileno())
                    if (not stat.S_ISREG(original.st_mode) or original.st_size != member.file_size
                            or original.st_size > (800_000_000 if member.filename == "images.tar.gz" else 20_000)):
                        raise ValueError("EXTRACTED_MEMBER_DIFFERS")
                    with archive.open(member) as stored:
                        digest = hashlib.sha256()
                        while data := stored.read(4 * 1024 * 1024):
                            if copy.read(len(data)) != data:
                                raise ValueError("EXTRACTED_BYTES_DIFFER")
                            digest.update(data)
                    if member.filename == "images.tar.gz" and digest.hexdigest() != payload_sha:
                        raise ValueError("PINNED_IMAGE_PAYLOAD_DIFFERS")
                    checked[member.filename] = original
        def key(st):
            return (st.st_dev, st.st_ino, st.st_size, st.st_mtime_ns, st.st_ctime_ns)
        if key(wrapper.lstat()) != key(info) or any(key((directory / entry).lstat()) != key(prior) for entry, prior in checked.items()):
            raise ValueError("ARCHIVE_STATE_CHANGED")
        wrapper.unlink()
        cleaned.append({"completed_operation": name, "redundant_wrapper_bytes": size, "verified_payload_sha256": payload_sha})



after = checksum_state()
if before != after:
    raise ValueError("PROTECTED_DOCKER_INVENTORY_CHANGED")
print(json.dumps({
    "cache_operations": cleaned,
    "free_bytes_after": shutil.disk_usage("/opt/epifiz").free,
    "containers_images_volumes_unchanged": True,
}, sort_keys=True))
"""

def host():
    identity = transport.aws("sts", "get-caller-identity")
    require(identity["Arn"].startswith("arn:aws:sts::926642724499:assumed-role/BeautyPlatformPreviewOperations/"), "Preview role differs")
    remote = "python3 - <<'ORZELL_BACKUP_DISK'\n" + HOST + "\nORZELL_BACKUP_DISK"
    response = transport.aws("ssm", "send-command", "--instance-ids", INSTANCE,
                             "--document-name", "AWS-RunShellScript", "--parameters",
                             json.dumps({"commands": [remote], "executionTimeout": ["300"]}),
                             "--comment", "ORZELL managed backup failure and cache inventory")
    command = response["Command"]["CommandId"]
    require(bool(re.fullmatch(r"[0-9a-f-]{36}", command)), "Invalid operation ID")
    print("SSM command:", command, flush=True)
    for _ in range(65):
        time.sleep(5)
        result = transport.aws("ssm", "get-command-invocation", "--command-id", command, "--instance-id", INSTANCE)
        if result["Status"] not in {"Pending", "InProgress", "Delayed"}:
            break
    output = result["StandardOutputContent"]
    require(len(output) < 16000, "Unexpected inventory size")
    for line in output.splitlines():
        print(json.dumps(json.loads(line), sort_keys=True))
    require(result["Status"] == "Success", "Inspect the SSM operation before retrying")
    require(json.loads(output.splitlines()[-1]).get("containers_images_volumes_unchanged") is True,
            "Protected inventory was not verified")

if __name__ == "__main__":
    try:
        if sys.argv[1] == "check":
            compile(HOST, "<backup-disk-host>", "exec")
            print("HOST_PROGRAM_COMPILED")
        else:
            require(sys.argv[1] == "host", "Unknown backup disk operation")
            host()
    except Exception as error:
        print(str(error) if isinstance(error, transport.Stop) else "Backup and disk operation stopped; private diagnostics withheld")
        raise SystemExit(1)
