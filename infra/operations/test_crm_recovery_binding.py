import base64
import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location(
    "crm_recovery_binding", Path(__file__).with_name("crm-recovery-binding.py")
)
binding = importlib.util.module_from_spec(spec)
spec.loader.exec_module(binding)


class RecoveryBindingTests(unittest.TestCase):
    def setUp(self):
        self.head = {
            "VersionId": "receipt_1", "Bytes": 685000, "SHA256": base64.b64encode(bytes(32)).decode(),
            "Modified": "2026-11-29T00:00:08+00:00", "Encryption": "AES256",
        }

    def test_binds_exact_approved_context(self):
        result = binding.from_head("2026-11-29", self.head)
        self.assertEqual(result["objectKey"], "encrypted/v1/daily/2026-11-29/orzell-database-20261129.zip")
        self.assertEqual(result["packageSha256"], "0" * 64)
        self.assertEqual(result["expectedSigner"], binding.SIGNER)
        self.assertEqual(result["notAfter"], "2026-11-29T00:00:08Z")
        self.assertFalse(result["restoreVerified"])

    def test_rejects_unversioned_unencrypted_stale_and_unbounded_receipts(self):
        for field, value in [
            ("VersionId", "null"), ("Encryption", None), ("Bytes", True),
            ("Bytes", binding.MAX_BYTES + 1), ("SHA256", "dGVzdA=="),
            ("Modified", "2026-11-12T00:00:08Z"), ("Modified", "2026-11-29T00:00:08"),
        ]:
            with self.subTest(field=field, value=value), self.assertRaises(ValueError):
                binding.from_head("2026-11-29", {**self.head, field: value})
