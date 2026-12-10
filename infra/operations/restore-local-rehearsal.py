#!/usr/bin/env python3
"""Restore an independently bound synthetic archive on a local Linux host."""

import argparse
import importlib.util
import json
from pathlib import Path
import sys


SPEC = importlib.util.spec_from_file_location(
    "local_restore_controller", Path(__file__).with_name("restore-backup-isolated.py")
)
RESTORE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(RESTORE)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    for name in ("package", "public-key", "certificate", "private-key", "passphrase-file"):
        parser.add_argument("--" + name, type=Path, required=name != "passphrase-file")
    for name in ("expected-signer", "expected-recipient", "backup-id", "application-sha",
                 "not-before", "not-after", "expected-schema"):
        parser.add_argument("--" + name, required=True)
    parser.add_argument("--acknowledge-access-invalidation", action="store_true", required=True)
    args = parser.parse_args(argv)
    if not args.backup_id.startswith("synthetic-"):
        parser.error("A synthetic backup identifier is required")

    context = dict(
        package=args.package, public_key=args.public_key, certificate=args.certificate,
        private_key=args.private_key, passphrase=args.passphrase_file,
        expected_signer=args.expected_signer, expected_recipient=args.expected_recipient,
        backup_id=args.backup_id, application_sha=args.application_sha, boundary="SYNTHETIC_ONLY",
        not_before=args.not_before, not_after=args.not_after, max_package_bytes=16 * 1024 * 1024,
        max_cipher_bytes=16 * 1024 * 1024, max_plaintext_bytes=RESTORE.MAX_DUMP,
        decrypt_timeout_seconds=30,
    )
    try:
        report = RESTORE.recover_and_restore(
            context, args.expected_schema, 180, acknowledge_invalidation=True
        )
        if report.get("temporaryDatabaseRemoved") is not True or report.get("domainIntegrityChecked") is not True:
            raise ValueError("LOCAL_RESTORE_EVIDENCE_INCOMPLETE")
    except Exception as exc:
        # Controller/provider exception text can include sensitive input or paths.
        failure = {"status": "LOCAL_SYNTHETIC_RESTORE_FAILED"}
        if isinstance(exc, ValueError) and exc.args == ("ACTIVE_OR_UNKNOWN_SWAP",):
            failure["reason"] = "ACTIVE_OR_UNKNOWN_SWAP"
        print(json.dumps(failure), file=sys.stderr)
        return 1
    print(json.dumps({
        "status": "LOCAL_SYNTHETIC_RESTORE_PASSED",
        "temporaryDatabaseRemoved": True,
        "domainIntegrityChecked": True,
        "productionRestoreVerified": False,
    }))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
