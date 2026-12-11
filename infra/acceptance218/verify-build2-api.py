"""Check only the isolated acceptance origin, without credentials."""
import json
import re
from urllib.request import HTTPRedirectHandler, build_opener

ORIGIN = "https://acceptance-218.orzell.app"
REVISION = "aa98097a0b7d6fbee2fe79a0a58d25e13be7e0a4"
APP_ID = "CDL78S6U9A.com.orzell.app.acceptance218"


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def read(path):
    with build_opener(NoRedirect).open(ORIGIN + path, timeout=8) as response:
        return json.loads(response.read(16384))


def verify():
    proof = read("/__acceptance218")
    if (
        proof.get("candidate") != REVISION
        or proof.get("database") != "synthetic-only"
        or proof.get("providerNetwork") != "internal"
        or not re.fullmatch(r"sha256:[a-f0-9]{64}", str(proof.get("imageId")))
        or read("/api/health/ready").get("status") != "ready"
    ):
        raise SystemExit("Isolated acceptance API proof did not match.")
    details = read("/.well-known/apple-app-site-association")["applinks"]["details"]
    if len(details) != 1 or details[0].get("appIDs") != [APP_ID]:
        raise SystemExit("Acceptance-only Associated Domains required.")
    if {"/": "/discover/service"} not in details[0].get("components", []):
        raise SystemExit("Acceptance service link component missing.")
    print("PASS: exact isolated acceptance API and AASA")


if __name__ == "__main__":
    verify()
