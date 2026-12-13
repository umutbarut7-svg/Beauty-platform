#!/usr/bin/env python3
"""Check the signed ORZELL 1242 app, without modifying, signing or uploading it."""

import argparse
import datetime as dt
import json
import plistlib
import subprocess
import tempfile
from pathlib import Path

TEAM = "CDL78S6U9A"
BUNDLE = "com.orzell.app"
BUILD = "1242"
VERSION = "1.0.0"


def verify_identity(info, entitlements, profile, authority, now, links_host):
    if (
        info.get("CFBundleIdentifier") != BUNDLE
        or info.get("CFBundleVersion") != BUILD
        or info.get("CFBundleShortVersionString") != VERSION
        or "iPhoneOS" not in info.get("CFBundleSupportedPlatforms", [])
    ):
        raise ValueError("The signed app is not the approved ORZELL iOS build.")
    if not any(
        line.startswith("Authority=Apple Distribution:") for line in authority.splitlines()
    ):
        raise ValueError("The app does not show an Apple Distribution signing authority.")
    profile_entitlements = profile["Entitlements"]
    app_identifier = entitlements.get("application-identifier")
    if (
        TEAM not in profile.get("TeamIdentifier", [])
        or any(record.get("com.apple.developer.team-identifier") != TEAM
               for record in (profile_entitlements, entitlements))
        or app_identifier not in {
            f"{prefix}.{BUNDLE}" for prefix in profile.get("ApplicationIdentifierPrefix", [])
        }
        or profile_entitlements.get("application-identifier") != app_identifier
        or profile_entitlements.get("get-task-allow") is not False
        or entitlements.get("get-task-allow") is True
        or "ProvisionedDevices" in profile
        or profile.get("ProvisionsAllDevices")
        or profile["ExpirationDate"].replace(tzinfo=dt.timezone.utc) <= now
    ):
        raise ValueError("The signed entitlements and valid App Store profile must match.")
    if links_host and f"applinks:{links_host}" not in entitlements.get(
        "com.apple.developer.associated-domains", []
    ):
        raise ValueError("The approved universal-link entitlement is missing.")


def verify_signer(profile, signer):
    if not signer or signer not in profile.get("DeveloperCertificates", []):
        raise ValueError("The signature leaf certificate is absent from the embedded profile.")


def privacy_summary(app):
    manifests = list(app.rglob("PrivacyInfo.xcprivacy"))
    tracking = 0
    reasons = set()
    for manifest in manifests:
        with manifest.open("rb") as stream:
            value = plistlib.load(stream)
        if not isinstance(value, dict):
            raise ValueError("Privacy manifests must contain a dictionary.")
        tracking += int(value.get("NSPrivacyTracking") is True)
        for entry in value.get("NSPrivacyAccessedAPITypes", []):
            category = entry.get("NSPrivacyAccessedAPIType")
            if category:
                reasons.add(category)
    return {
        "manifestCount": len(manifests),
        "trackingDeclaredByManifests": tracking,
        "declaredRequiredReasonCategories": sorted(reasons),
    }


def run(*command):
    return subprocess.run(command, check=True, capture_output=True, timeout=120)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("app", type=Path, help="Signed distribution .app from the approved export")
    parser.add_argument("--links-host", choices=["links.orzell.app"])
    args = parser.parse_args()
    app = args.app.resolve(strict=True)
    if app.suffix != ".app" or not app.is_dir():
        parser.error("Provide the signed device .app bundle.")
    run("codesign", "--verify", "--strict", "--deep", str(app))
    info = plistlib.loads((app / "Info.plist").read_bytes())
    entitlements = plistlib.loads(run("codesign", "-d", "--entitlements", ":-", str(app)).stdout)
    authority = run("codesign", "-dv", "--verbose=4", str(app)).stderr.decode()
    profile = plistlib.loads(run(
        "security", "cms", "-D", "-i", str(app / "embedded.mobileprovision")
    ).stdout)
    verify_identity(info, entitlements, profile, authority, dt.datetime.now(dt.timezone.utc), args.links_host)
    with tempfile.TemporaryDirectory() as directory:
        prefix = str(Path(directory) / "signer")
        run("codesign", "-d", "--extract-certificates", prefix, str(app))
        verify_signer(profile, Path(prefix + "0").read_bytes())
    print("PASS signed ORZELL iOS 1.0.0 build 1242 identity and profile certificate.")
    print(json.dumps(privacy_summary(app), indent=2))
    print("Reconcile the inventory with the App Store privacy answers before submission.")


if __name__ == "__main__":
    main()
