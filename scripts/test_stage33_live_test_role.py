"""Offline checks for the read-only AWS acceptance script."""
import importlib.util
from pathlib import Path
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location(
    "preflight", Path(__file__).with_name("check-stage33-live-test-role.py")
)
preflight = importlib.util.module_from_spec(spec)
spec.loader.exec_module(preflight)


class PreflightTest(unittest.TestCase):
    def fixture(self, override=None):
        p = preflight
        arn = f"arn:aws:kms:{p.REGION}:{p.ACCOUNT}:key/synthetic"
        responses = {
            ("sts", "get-caller-identity"): {"Account": p.ACCOUNT},
            ("iam", "get-role"): {"Role": {
                "AssumeRolePolicyDocument": p.expected_trust(),
                "MaxSessionDuration": 3600,
            }},
            ("iam", "list-attached-role-policies"): {"AttachedPolicies": []},
            ("iam", "list-role-policies"): {"PolicyNames": [p.POLICY]},
            ("kms", "describe-key"): {"KeyMetadata": {
                "Arn": arn, "AWSAccountId": p.ACCOUNT,
                "Enabled": True, "KeyId": "synthetic",
            }},
            ("iam", "get-role-policy"): {"PolicyDocument": p.expected_policy(arn)},
            ("ssm", "describe-parameters"): {"Parameters": [{
                "Name": p.NAME, "Type": "SecureString",
                "Tier": "Standard", "KeyId": "alias/aws/ssm",
            }]},
            ("s3api", "get-public-access-block"): {
                "PublicAccessBlockConfiguration": dict.fromkeys(p.BLOCKS, True),
            },
            ("s3api", "get-bucket-versioning"): {},
            ("s3api", "get-bucket-encryption"): {
                "ServerSideEncryptionConfiguration": {"Rules": [{
                    "ApplyServerSideEncryptionByDefault": {"SSEAlgorithm": "AES256"},
                }]},
            },
        }
        responses.update(override or {})
        calls = []

        def read(*args):
            calls.append(args[:2])
            return responses[args[:2]]
        return read, calls

    def test_expected_metadata_only(self):
        read, calls = self.fixture()
        result = preflight.check(read)
        self.assertEqual(result["status"], "PASS")
        self.assertFalse(result["liveProviderAcceptance"])
        self.assertFalse(result["jobWideOidcIsolationVerified"])
        self.assertFalse(result["realCustomerUseAuthorized"])
        self.assertEqual(len(calls), 10)
        self.assertNotIn(("ssm", "get-parameter"), calls)
        self.assertNotIn(("kms", "decrypt"), calls)

    def test_wrong_account_stops_before_other_reads(self):
        read, calls = self.fixture({
            ("sts", "get-caller-identity"): {"Account": "wrong"},
        })
        with self.assertRaisesRegex(RuntimeError, "Wrong AWS account"):
            preflight.check(read)
        self.assertEqual(len(calls), 1)

    def test_extra_policy_blocks(self):
        read, _ = self.fixture({
            ("iam", "list-role-policies"): {
                "PolicyNames": [preflight.POLICY, "unexpected"],
            },
        })
        with self.assertRaisesRegex(RuntimeError, "Unexpected inline"):
            preflight.check(read)

    def test_suspended_versioning_blocks(self):
        read, _ = self.fixture({
            ("s3api", "get-bucket-versioning"): {"Status": "Suspended"},
        })
        with self.assertRaisesRegex(RuntimeError, "versioning"):
            preflight.check(read)


    @patch.object(preflight.subprocess, "run")
    def test_successful_empty_versioning_response(self, run):
        run.return_value = preflight.subprocess.CompletedProcess(
            [], 0, stdout="", stderr=""
        )
        self.assertEqual(preflight.aws("s3api", "get-bucket-versioning"), {})
        with self.assertRaises(ValueError):
            preflight.aws("s3api", "get-bucket-encryption")

    @patch.object(preflight.subprocess, "run")
    def test_failed_versioning_response_is_not_empty_success(self, run):
        run.return_value = preflight.subprocess.CompletedProcess(
            [], 1, stdout="", stderr="AccessDenied"
        )
        with self.assertRaisesRegex(RuntimeError, "Read-only AWS check failed"):
            preflight.aws("s3api", "get-bucket-versioning")


if __name__ == "__main__":
    unittest.main()
