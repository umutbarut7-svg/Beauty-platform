"""Construct the CRM recovery binding from the owner's versioned S3 receipt."""
import argparse
import base64
import binascii
from datetime import datetime, timedelta, timezone
import json
import re
import sys

ACCOUNT = "926642724499"
REGION = "eu-north-1"
BUCKET = "orzell-backups-926642724499-eu-north-1"
APPLICATION = "dd1015508c309aa637e8dadc4fa92d691f68f504"
IMAGE = "sha256:cdf870de3a8dd84c6fe0d0d93290c0c21b56ed3dbc2dffa214d39b638f4e3e69"
SIGNER = "1c99e1da54a5e4a303c98f42fddb15c8d924320a6ef772bbf15c61cebc22f13f"
RECIPIENT = "241abc0895734f656d4a5920ad074e008f56c405b0d5a144b0e823777293c84c"
MAX_BYTES = 128 * 1024 * 1024


def from_head(day, head):
    """Bind exact checksum, size and version. The runner still verifies CMS and signature."""
    midnight = datetime.strptime(day, "%Y-%m-%d").replace(tzinfo=timezone.utc)
    if midnight.date().isoformat() != day:
        raise ValueError("INVALID_SNAPSHOT_DAY")
    if type(head) is not dict or set(head) != {"VersionId", "Bytes", "SHA256", "Modified", "Encryption"}:
        raise ValueError("EXACT_HEAD_RECEIPT_REQUIRED")
    version, size = head["VersionId"], head["Bytes"]
    if (type(version) is not str or not re.fullmatch(r"[A-Za-z0-9_+.=-]{1,256}", version)
            or version == "null" or type(size) is not int or not 0 < size <= MAX_BYTES
            or head["Encryption"] != "AES256"):
        raise ValueError("VERSIONED_ENCRYPTED_SNAPSHOT_REQUIRED")
    checksum = base64.b64decode(head["SHA256"], validate=True)
    if len(checksum) != 32:
        raise ValueError("EXACT_SHA256_REQUIRED")
    modified = datetime.fromisoformat(head["Modified"])
    if modified.tzinfo is None or not midnight <= modified <= midnight + timedelta(minutes=15):
        raise ValueError("SCHEDULED_SNAPSHOT_WINDOW_REQUIRED")
    return {
        "version": 1, "kind": "ENCRYPTED_SNAPSHOT_METADATA_ONLY",
        "account": ACCOUNT, "region": REGION, "bucket": BUCKET,
        "objectKey": f"encrypted/v1/daily/{day}/orzell-database-{day.replace('-', '')}.zip",
        "versionId": version, "packageBytes": size, "packageSha256": checksum.hex(),
        "backupId": f"orzell-database-{day.replace('-', '')}",
        "applicationSha": APPLICATION, "sourceImage": IMAGE,
        "snapshotBoundary": "LIVE_DAILY_SNAPSHOT", "expectedSigner": SIGNER,
        "expectedRecipient": RECIPIENT,
        "notBefore": midnight.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "notAfter": modified.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "maxPackageBytes": size, "maxCipherBytes": size,
        "independentRecoveryApproval": False, "privateKeyRead": False,
        "backupBodyRead": False, "restoreVerified": False,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("day")
    day = parser.parse_args().day
    try:
        raw = sys.stdin.buffer.read(8193)
        if not raw or len(raw) > 8192:
            raise ValueError("HEAD_RECEIPT_LIMIT")
        print(json.dumps(from_head(day, json.loads(raw)), sort_keys=True))
    except (ValueError, TypeError, binascii.Error):
        print("RECOVERY_BINDING_REJECTED", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
