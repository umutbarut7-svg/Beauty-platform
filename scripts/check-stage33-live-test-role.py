#!/usr/bin/env python3
"""Read-only owner-side Stage 33 AWS role/metadata acceptance.

No GetParameter, decryption, object access, policy mutation or provider call.
An exact role match does not certify job-wide OIDC isolation or live runtime.
"""
import json
import subprocess
import sys

ACCOUNT = "926642724499"
REGION = "eu-north-1"
ROLE = "BeautyPlatformLiveAdapterTest"
POLICY = "Stage33AdapterTestOnly"
NAME = "/beauty-platform/dev/openai-api-key"
PARAMETER = f"arn:aws:ssm:{REGION}:{ACCOUNT}:parameter{NAME}"
BUCKET = "beautyplatform-private-photos-dev"
PREFIX = "private/mvp/f33f33f3-*"
SUBJECT = "repo:umutbarut7-svg@327211068/Beauty-platform@1363270994:ref:refs/heads/main"
BLOCKS = (
    "BlockPublicAcls", "IgnorePublicAcls",
    "BlockPublicPolicy", "RestrictPublicBuckets",
)


def aws(*args):
    result = subprocess.run(
        ["aws", *args, "--output", "json", "--no-cli-pager",
         "--cli-connect-timeout", "5", "--cli-read-timeout", "15"],
        capture_output=True, text=True, timeout=45,
    )
    if result.returncode:
        raise RuntimeError("Read-only AWS check failed: " + " ".join(args[:2]))
    # An unversioned bucket may yield no JSON on a successful CLI call.
    # Do not accept empty output for other operations or failed commands.
    if args[:2] == ("s3api", "get-bucket-versioning") and not result.stdout.strip():
        return {}
    return json.loads(result.stdout)


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def expected_trust():
    return {
        "Version": "2012-10-17",
        "Statement": [{
            "Effect": "Allow",
            "Principal": {
                "Federated": f"arn:aws:iam::{ACCOUNT}:oidc-provider/token.actions.githubusercontent.com",
            },
            "Action": "sts:AssumeRoleWithWebIdentity",
            "Condition": {"StringEquals": {
                "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
                "token.actions.githubusercontent.com:sub": SUBJECT,
            }},
        }],
    }


def expected_policy(key_arn):
    bucket = f"arn:aws:s3:::{BUCKET}"
    return {
        "Version": "2012-10-17",
        "Statement": [
            {"Effect": "Allow", "Action": "ssm:GetParameter", "Resource": PARAMETER},
            {"Effect": "Allow", "Action": "kms:Decrypt", "Resource": key_arn,
             "Condition": {"StringEquals": {
                 "kms:ViaService": f"ssm.{REGION}.amazonaws.com",
                 "kms:EncryptionContext:PARAMETER_ARN": PARAMETER,
             }}},
            {"Effect": "Allow", "Action": ["s3:GetBucketVersioning", "s3:GetBucketPublicAccessBlock"],
             "Resource": bucket},
            {"Effect": "Allow", "Action": "s3:ListBucket", "Resource": bucket,
             "Condition": {"StringLike": {"s3:prefix": PREFIX}}},
            {"Effect": "Allow", "Action": ["s3:PutObject", "s3:GetObject", "s3:DeleteObject"],
             "Resource": f"{bucket}/{PREFIX}"},
        ],
    }


def check(read=aws):
    require(read("sts", "get-caller-identity")["Account"] == ACCOUNT,
            "Wrong AWS account")
    role = read("iam", "get-role", "--role-name", ROLE)["Role"]
    require(role["AssumeRolePolicyDocument"] == expected_trust(),
            "Role trust differs from reviewed main-only subject")
    require(not role.get("PermissionsBoundary"), "Unexpected role boundary")
    require(role["MaxSessionDuration"] == 3600, "Unexpected role session duration")
    attached = read("iam", "list-attached-role-policies", "--role-name", ROLE)
    require(attached["AttachedPolicies"] == [], "Unexpected managed role policies")
    inline = read("iam", "list-role-policies", "--role-name", ROLE)
    require(inline["PolicyNames"] == [POLICY], "Unexpected inline role policies")
    key = read("kms", "describe-key", "--key-id", "alias/aws/ssm",
               "--region", REGION)["KeyMetadata"]
    require(key["AWSAccountId"] == ACCOUNT and key["Enabled"] is True,
            "SSM key unavailable or wrong account")
    policy = read("iam", "get-role-policy", "--role-name", ROLE,
                  "--policy-name", POLICY)["PolicyDocument"]
    require(policy == expected_policy(key["Arn"]), "Role permissions differ")
    metadata = read("ssm", "describe-parameters", "--region", REGION,
                    "--parameter-filters", f"Key=Name,Option=Equals,Values={NAME}")
    parameters = metadata["Parameters"]
    require(len(parameters) == 1 and parameters[0]["Name"] == NAME
            and parameters[0]["Type"] == "SecureString"
            and parameters[0]["Tier"] == "Standard",
            "Expected encrypted standard parameter metadata missing")
    require(parameters[0].get("KeyId") in ("alias/aws/ssm", key["Arn"], key["KeyId"]),
            "Unexpected parameter encryption key")
    bucket = ("--bucket", BUCKET, "--expected-bucket-owner", ACCOUNT,
              "--region", REGION)
    access = read("s3api", "get-public-access-block", *bucket)
    require(all(access["PublicAccessBlockConfiguration"].get(k) is True
                for k in BLOCKS), "Bucket public-access protection incomplete")
    version = read("s3api", "get-bucket-versioning", *bucket)
    require("Status" not in version, "Bucket versioning enabled or suspended")
    encryption = read("s3api", "get-bucket-encryption", *bucket)
    rules = encryption["ServerSideEncryptionConfiguration"]["Rules"]
    require(len(rules) == 1 and
            rules[0]["ApplyServerSideEncryptionByDefault"]["SSEAlgorithm"] == "AES256",
            "Unexpected bucket default encryption")
    return {
        "status": "PASS",
        "scope": "read-only configuration metadata",
        "roleTrustAndPermissions": True,
        "encryptedParameterMetadata": True,
        "privateBucketMetadata": True,
        "liveProviderAcceptance": False,
        "jobWideOidcIsolationVerified": False,
        "realCustomerUseAuthorized": False,
    }


def main():
    try:
        print(json.dumps(check(), indent=2))
    except Exception as error:
        print("FAIL: " + (str(error) if isinstance(error, RuntimeError)
                         else "Missing or invalid metadata"))
        sys.exit(1)


if __name__ == "__main__":
    main()
