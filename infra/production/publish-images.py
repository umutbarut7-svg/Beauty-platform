#!/usr/bin/env python3
"""Publish a reviewed ORZELL image package using the pre-authorized ECR publisher role."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import time

REGION = "eu-north-1"
REPO = "orzell/production"
SERVICES = ("api", "migration", "admin", "gateway")


def run(*args, input_bytes=None):
    return subprocess.run(
        args, input=input_bytes, capture_output=True, check=True, timeout=600,
    ).stdout


def aws(*args):
    return run("aws", "--no-cli-pager", "--region", REGION, "--output", "json", *args)


def verify_archive(path, sha):
    if not re.fullmatch(r"[a-f0-9]{64}", sha):
        raise ValueError("Expected the independently recorded package SHA-256.")
    with path.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != sha:
            raise ValueError("The image package checksum differs from the reviewed artifact.")


def approved_origin(host):
    if not re.fullmatch(r"(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*orzell\.app", host):
        raise ValueError("Expected an ORZELL production DNS name.")
    return host


def validate_image(inspect, service, sha, hosts):
    if len(inspect) != 1:
        raise ValueError("Expected exactly one image for each service.")
    image = inspect[0]
    labels = image["Config"]["Labels"]
    if (
        image["Os"] != "linux" or image["Architecture"] != "amd64"
        or labels.get("org.opencontainers.image.revision") != sha
        or labels.get("app.orzell.release-service") != service
        or labels.get("app.orzell.public-web-host") != hosts["web"]
        or labels.get("app.orzell.admin-host") != hosts["admin"]
        or not re.fullmatch(r"sha256:[a-f0-9]{64}", image["Id"])
    ):
        raise ValueError(f"The {service} image does not match the reviewed release inputs.")
    return image["Id"]


def registry_digest(account, tag, image_id, read=aws):
    response = json.loads(read(
        "ecr", "batch-get-image", "--registry-id", account,
        "--repository-name", REPO, "--image-ids", f"imageTag={tag}",
    ))
    images = response["images"]
    failures = response.get("failures", [])
    if not images and len(failures) == 1 and failures[0]["failureCode"] == "ImageNotFound":
        return None
    if len(images) != 1 or failures:
        raise ValueError("The existing registry tag could not be verified.")
    existing = images[0]
    digest = existing["imageId"]["imageDigest"]
    if (
        existing["imageId"].get("imageTag") != tag
        or not re.fullmatch(r"sha256:[a-f0-9]{64}", digest)
        or json.loads(existing["imageManifest"])["config"]["digest"] != image_id
    ):
        raise ValueError("The immutable ECR tag is occupied by a different image.")
    return digest


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--archive-sha256", required=True)
    parser.add_argument("--application-sha", required=True)
    parser.add_argument("--account", required=True)
    parser.add_argument("--web-host", required=True)
    parser.add_argument("--admin-host", required=True)
    parser.add_argument("--links-host", required=True)
    parser.add_argument("--approved-publish", action="store_true")
    args = parser.parse_args()
    if not args.approved_publish:
        parser.error("This charges AWS storage; separate publishing approval is required.")
    if not re.fullmatch(r"\d{12}", args.account) or not re.fullmatch(r"[a-f0-9]{40}", args.application_sha):
        parser.error("Supply the exact approved account and application SHA.")
    hosts = {k: approved_origin(getattr(args, f"{k}_host")) for k in ("web", "admin", "links")}
    if len(set(hosts.values())) != 3:
        parser.error("Choose separate approved web, admin and links hosts.")
    verify_archive(args.archive, args.archive_sha256)
    identity = json.loads(aws("sts", "get-caller-identity"))
    if identity["Account"] != args.account or not identity["Arn"].startswith(
        f"arn:aws:sts::{args.account}:assumed-role/OrzellProductionPublisher/"
    ):
        raise ValueError("Use the authorized production publisher role.")
    run("docker", "load", "--input", str(args.archive.resolve()))
    images = {}
    digests = {}
    for service in SERVICES:
        tag = f"{service}-{args.application_sha}"
        local = f"orzell-release-{service}:{args.application_sha}"
        inspected = json.loads(run("docker", "image", "inspect", local))
        image_id = validate_image(inspected, service, args.application_sha, hosts)
        images[service] = (local, tag, image_id)
        digests[service] = registry_digest(args.account, tag, image_id)

    registry = f"{args.account}.dkr.ecr.{REGION}.amazonaws.com"
    if not all(digests.values()):
        os.umask(0o077)
        with tempfile.TemporaryDirectory(prefix="orzell-ecr-publish-") as config:
            docker = ("docker", "--config", config)
            token = aws("ecr", "get-login-password")
            run(*docker, "login", "--username", "AWS", "--password-stdin", registry, input_bytes=token)
            for service, (local, tag, image_id) in images.items():
                if digests[service]:
                    continue
                remote = f"{registry}/{REPO}:{tag}"
                run(*docker, "tag", local, remote)
                run(*docker, "push", remote)
                for attempt in range(5):
                    digests[service] = registry_digest(args.account, tag, image_id)
                    if digests[service]:
                        break
                    if attempt < 4:
                        time.sleep(2)
                if not digests[service]:
                    raise ValueError("Pushed image digest is unconfirmed; inspect ECR before retrying.")

    print(json.dumps({
        "applicationSha": args.application_sha,
        "origins": hosts,
        "images": {
            service: f"{registry}/{REPO}@{digest}" for service, digest in digests.items()
        },
    }, indent=2))


if __name__ == "__main__":
    try:
        main()
    except (ValueError, KeyError, TypeError, OSError, subprocess.SubprocessError) as error:
        if isinstance(error, ValueError) and not isinstance(error, json.JSONDecodeError):
            raise SystemExit(str(error))
        raise SystemExit("Image publication stopped. Inspect authorized Docker/ECR logs.")
