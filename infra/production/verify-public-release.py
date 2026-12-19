#!/usr/bin/env python3
"""Read-only production checks for ORZELL service links or approved policy pages."""

import argparse
import html
import json
import os
import re
from html.parser import HTMLParser
import urllib.error
import urllib.parse
import urllib.request


class NoRedirects(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def origin(host):
    if not re.fullmatch(r"(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)*orzell\.app", host):
        raise ValueError("Expected an approved orzell.app hostname.")
    return f"https://{host}"


def get(url, caller=None):
    headers = {"Origin": caller} if caller else {}
    request = urllib.request.Request(url, headers=headers)
    opener = urllib.request.build_opener(NoRedirects())
    try:
        with opener.open(request, timeout=12) as response:
            body = response.read(2_000_001)
            if len(body) > 2_000_000:
                raise ValueError("Unexpected response size.")
            return response.status, response.headers, body.decode("utf-8")
    except urllib.error.HTTPError as error:
        return error.code, error.headers, ""


def verify(web_host, links_host, business, service, fetch=get):
    web, links = origin(web_host), origin(links_host)
    if web == links:
        raise ValueError("The customer web and public links hosts must be distinct.")
    for value in (business, service):
        if not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", value):
            raise ValueError("Expected published business and service IDs.")
    query = urllib.parse.urlencode({"businessId": business, "serviceId": service})
    status, headers, body = fetch(f"{web}/api/discovery/shared-service?{query}", links)
    if status != 200 or headers.get("Access-Control-Allow-Origin") != links:
        raise ValueError("Published customer API or links-origin CORS failed.")
    catalog = json.loads(body)
    if catalog["business"]["id"] != business or catalog["service"]["id"] != service:
        raise ValueError("Published service response does not match the requested tenant and service.")
    name = catalog["service"]["name"]
    if not isinstance(name, str) or not name.strip():
        raise ValueError("Published service name missing.")

    status, _, body = fetch(f"{links}/discover/service?{query}")
    if status != 200 or name not in html.unescape(body):
        raise ValueError("Public service detail did not render the catalog service.")
    status, _, body = fetch(f"{links}/.well-known/apple-app-site-association")
    details = json.loads(body)["applinks"]["details"] if status == 200 else []
    if not any(
        "CDL78S6U9A.com.orzell.app" in detail.get("appIDs", [])
        and {"/": "/discover/service"} in detail.get("components", [])
        for detail in details
    ):
        raise ValueError("Existing ORZELL iPhone service association is missing.")
    status, _, _ = fetch(f"{links}/api/health")
    if status != 404:
        raise ValueError("The public links origin must not proxy API traffic.")


POLICIES = {
    "/privacy": "ORZELL_PUBLIC_PRIVACY_TEXT",
    "/terms": "ORZELL_PUBLIC_TERMS_TEXT",
    "/data-deletion": "ORZELL_PUBLIC_DATA_DELETION_TEXT",
    "/support": "ORZELL_PUBLIC_SUPPORT_TEXT",
}


class PolicyDocument(HTMLParser):
    """Read the rendered policy text, not Next.js script payloads or a SPA fallback."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts = []
        self.count = 0
        self.inside = False
        self.invalid = False
        self.inert = []

    def handle_starttag(self, tag, attrs):
        marked = any(name == "data-orzell-policy-document" for name, _ in attrs)
        if tag in {"head", "template", "noscript", "script", "style"}:
            self.inert.append(tag)
        if self.inside:
            self.invalid = True  # The policy component renders plain text, not HTML.
        if marked:
            self.count += 1
            if (tag != "div" or self.inside or self.inert
                    or any(name in {"hidden", "inert"} for name, _ in attrs)):
                self.invalid = True
            else:
                self.inside = True

    def handle_startendtag(self, tag, attrs):
        if self.inside or any(name == "data-orzell-policy-document" for name, _ in attrs):
            self.invalid = True

    def handle_endtag(self, tag):
        if self.inert and self.inert[-1] == tag:
            self.inert.pop()
        if self.inside:
            if tag != "div":
                self.invalid = True
            else:
                self.inside = False

    def handle_data(self, data):
        if self.inside:
            self.parts.append(data)

    def matches(self, expected):
        return (
            self.count == 1
            and not self.inside
            and not self.invalid
            and normalize_policy("".join(self.parts)) == expected
        )


def normalize_policy(text):
    return text.replace("\r\n", "\n").replace("\r", "\n").strip()


def verify_policies(web_host, environ, fetch=get):
    web = origin(web_host)
    approved = {}
    # Validate all independently approved texts before making any HTTP request.
    for path, key in POLICIES.items():
        value = environ.get(key)
        if not isinstance(value, str) or not normalize_policy(value):
            raise ValueError(f"Missing independently approved policy text: {key}.")
        approved[path] = normalize_policy(value)
    for path, expected in approved.items():
        status, headers, body = fetch(web + path)
        content_type = headers.get("Content-Type", "").split(";", 1)[0].strip().lower()
        if status != 200 or content_type != "text/html":
            raise ValueError(f"Public policy {path} did not return HTTPS 200 HTML without redirects.")
        document = PolicyDocument()
        document.feed(body)
        document.close()
        if not document.matches(expected):
            raise ValueError(f"Public policy {path} differs from the independently approved text.")
    # No document content or customer data is printed.


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--web-host", required=True)
    parser.add_argument("--links-host")
    parser.add_argument("--business")
    parser.add_argument("--service")
    parser.add_argument("--policies-only", action="store_true",
                        help="Check four public pages against independently approved text in the environment.")
    args = parser.parse_args()
    if args.policies_only:
        if any((args.links_host, args.business, args.service)):
            parser.error("Policy verification needs only the approved customer web host.")
        try:
            verify_policies(args.web_host, os.environ)
        except (OSError, ValueError, TypeError):
            # Do not echo response bodies, environment text or unexpected URLs.
            parser.exit(1, "Policy verification failed. Check the approved texts and public HTTPS pages.\n")
        print("PASS four public HTTPS policy documents match the supplied approved texts.")
    else:
        if not all((args.links_host, args.business, args.service)):
            parser.error("Catalog verification requires --links-host, --business and --service.")
        verify(args.web_host, args.links_host, args.business, args.service)
        print("PASS published catalog, public service page, iPhone association and API isolation.")
