#!/usr/bin/env python3
"""Read-only production check for a published ORZELL service link."""

import argparse
import html
import json
import re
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


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--web-host", required=True)
    parser.add_argument("--links-host", required=True)
    parser.add_argument("--business", required=True)
    parser.add_argument("--service", required=True)
    args = parser.parse_args()
    verify(args.web_host, args.links_host, args.business, args.service)
    print("PASS published catalog, public service page, iPhone association and API isolation.")
