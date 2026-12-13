#!/usr/bin/env python3
"""Verify ORZELL 1242 signing inputs without importing keys or uploading builds."""

import argparse
import datetime as dt
import hashlib
import json
import os
import plistlib
import re
import subprocess
import urllib.parse
import urllib.request

TEAM = "CDL78S6U9A"
BUNDLE = "com.orzell.app"
APP = "6826621993"
VERSION = "1.0.0"
BUILD = "1242"
GROUP = "ORZELL iç test"
API = "https://api.appstoreconnect.apple.com"


def verify_profile(profile, identities, now):
    entitlements = profile["Entitlements"]
    prefix = profile.get("ApplicationIdentifierPrefix", [])
    app_id = entitlements.get("application-identifier")
    if (
        TEAM not in profile.get("TeamIdentifier", [])
        or entitlements.get("com.apple.developer.team-identifier") != TEAM
        or app_id not in {f"{value}.{BUNDLE}" for value in prefix}
        or "iOS" not in profile.get("Platform", [])
        or entitlements.get("get-task-allow") is not False
        or "ProvisionedDevices" in profile
        or profile.get("ProvisionsAllDevices")
    ):
        raise ValueError("Profile is not a distribution profile for the exact iOS identity.")
    if profile["ExpirationDate"].replace(tzinfo=dt.timezone.utc) <= now:
        raise ValueError("Provisioning profile has expired.")
    certificates = profile.get("DeveloperCertificates", [])
    if len(certificates) != 1:
        raise ValueError("Expected exactly one App Store distribution certificate.")
    thumbprint = hashlib.sha1(certificates[0]).hexdigest().upper()
    pattern = rf'^\s*\d+\)\s+{re.escape(thumbprint)}\s+"Apple Distribution:'
    if not re.search(pattern, identities, re.MULTILINE):
        raise ValueError("The matching valid Apple Distribution identity and private key are unavailable.")


class RejectRedirects(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def request_json(url, token):
    parsed = urllib.parse.urlsplit(url)
    if (parsed.scheme, parsed.netloc) != ("https", "api.appstoreconnect.apple.com"):
        raise ValueError("Unexpected App Store Connect API origin.")
    request = urllib.request.Request(url, headers={"Authorization": f"Bearer {token}"})
    with urllib.request.build_opener(RejectRedirects()).open(request, timeout=20) as response:
        return json.load(response)


def records(path, token, get=request_json):
    url = API + path
    visited = set()
    while url:
        if url in visited:
            raise ValueError("Repeated App Store Connect pagination link.")
        visited.add(url)
        page = get(url, token)
        yield from page["data"]
        url = page.get("links", {}).get("next")


def build_number_is_at_least_target(value):
    parts = str(value).split(".")
    if not all(part.isascii() and part.isdecimal() for part in parts):
        raise ValueError("Unexpected Apple build number format.")
    return int(parts[0]) >= int(BUILD)


def verify_build(token, get=request_json):
    app = get(f"{API}/v1/apps/{APP}", token)["data"]["attributes"]
    if app["bundleId"] != BUNDLE or app["sku"] != "ORZELL-IOS-001":
        raise ValueError("App Store Connect app identity differs from the approved app.")

    for build in records(f"/v1/apps/{APP}/builds?limit=200", token, get):
        if build_number_is_at_least_target(build["attributes"]["version"]):
            raise ValueError("App Store Connect already lists build 1242 or a newer build.")
    for upload in records(f"/v1/apps/{APP}/buildUploads?limit=200", token, get):
        attrs = upload["attributes"]
        if build_number_is_at_least_target(attrs["cfBundleVersion"]):
            raise ValueError(f"An upload already uses build 1242 or newer. Review iOS {VERSION} manually.")
    groups = records(f"/v1/apps/{APP}/betaGroups?limit=200", token, get)
    if not any(
        group["attributes"]["name"] == GROUP and group["attributes"].get("isInternalGroup") is True
        for group in groups
    ):
        raise ValueError("The existing internal TestFlight group could not be verified.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("profile", help="Existing .mobileprovision file in the authorized signing environment")
    args = parser.parse_args()
    token = os.environ.get("ORZELL_ASC_READ_TOKEN")
    if not token:
        parser.error("Supply an authorized App Store Connect token in ORZELL_ASC_READ_TOKEN.")
    profile = subprocess.run(
        ["security", "cms", "-D", "-i", args.profile], check=True, capture_output=True
    ).stdout
    identities = subprocess.run(
        ["security", "find-identity", "-v", "-p", "codesigning"],
        check=True, capture_output=True, text=True
    ).stdout
    verify_profile(plistlib.loads(profile), identities, dt.datetime.now(dt.timezone.utc))
    verify_build(token)
    print("PASS: existing signing identity, App Store Connect build availability and internal group.")


if __name__ == "__main__":
    main()
