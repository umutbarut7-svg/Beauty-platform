"""Offline source comparison before planning a recovery rehearsal.

Run from a checkout containing both commits with python3
infra/operations/recovery_reference.py. No network, backups, database or
credentials. A zero exit only indicates identical tracked schema inputs.
"""
import json
import re
import subprocess
import sys

WORKFLOW = ".github/workflows/isolated-restore-safety.yml"
SCHEMA = "apps/api/prisma/schema.prisma"
MIGRATIONS = "apps/api/prisma/migrations/"


def git(*args):
    return subprocess.run(
        ["git", "--no-lazy-fetch", *args], check=True, stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL, timeout=20,
    ).stdout


def reference(workflow, controller):
    pins = [re.findall(rb"^\s*" + label + rb":\s*([0-9a-f]{40})\s*$",
                       workflow, re.MULTILINE)
            for label in (b"ref", b"ISOLATED_RESTORE_APPLICATION")]
    driver = re.findall(rb'^APPLICATION = "([0-9a-f]{40})"$', controller, re.MULTILINE)
    if len(pins[0]) != 1 or pins[0] != pins[1] or driver != pins[0]:
        raise ValueError("ambiguous recovery reference")
    return pins[0][0].decode("ascii")


def inventory(commit):
    # Compare Git object identities, including historical SQL edits where
    # schema.prisma and the migration count are both unchanged.
    files = {}
    for entry in git("ls-tree", "-rz", commit, "--", SCHEMA, MIGRATIONS).split(b"\0"):
        if not entry:
            continue
        meta, path = entry.split(b"\t", 1)
        mode, kind, oid = meta.split()
        if mode != b"100644" or kind != b"blob":
            raise ValueError("unexpected schema entry")
        files[path.decode("utf8")] = oid
    if SCHEMA not in files or not any(p.endswith("/migration.sql") for p in files):
        raise ValueError("incomplete source")
    return files


def compare(reviewed, candidate):
    new = candidate.keys() - reviewed.keys()
    removed = reviewed.keys() - candidate.keys()
    changed = {p for p in reviewed.keys() & candidate.keys() if reviewed[p] != candidate[p]}
    return {
        "sourceInputsMatch": not (new or removed or changed),
        "schemaChanged": SCHEMA in changed,
        "addedMigrationFiles": len(new),
        "removedMigrationFiles": len(removed),
        "modifiedMigrationFiles": len(changed - {SCHEMA}),
        "productionBackupVerified": False,
        "restoreAuthorized": False,
    }


def main():
    try:
        head = git("rev-parse", "--verify", "HEAD^{commit}").strip().decode("ascii")
        pin = reference(
            git("show", head + ":" + WORKFLOW),
            git("show", head + ":infra/operations/check-isolated-restore-ci.py"),
        )
        result = compare(inventory(pin), inventory(head))
    except (ValueError, OSError, subprocess.SubprocessError):
        print("Recovery comparison unavailable. Check both local commits and reviewed pins.", file=sys.stderr)
        return 2
    print(json.dumps(dict(result, reference=pin, candidate=head), sort_keys=True))
    return 0 if result["sourceInputsMatch"] else 1


if __name__ == "__main__":
    sys.exit(main())
