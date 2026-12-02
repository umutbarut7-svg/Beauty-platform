import base64
import importlib.util
import json
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location(
    "crm_recovery_binding", Path(__file__).with_name("crm-recovery-binding.py")
)
binding = importlib.util.module_from_spec(spec)
spec.loader.exec_module(binding)
spec = importlib.util.spec_from_file_location(
    "crm_recovery_host", Path(__file__).with_name("prepare-crm-recovery-host.py")
)
host = importlib.util.module_from_spec(spec)
spec.loader.exec_module(host)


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


class RecoveryPriceTests(unittest.TestCase):
    def setUp(self):
        _, self.base = host.modules()

    def test_catalogue_ambiguity_requires_single_az_storage(self):
        single = dict(regionCode="eu-north-1", volumeApiName="gp3", ebsAzConfiguration="single-az",
                      usagetype="EUN1-EBS:VolumeUsage.gp3")
        multi = dict(single, ebsAzConfiguration="multi-az-1", usagetype="EUN1-EBS:VolumeUsage.MULTI_AZ_1.gp3")
        def pricing(service, operation, *args):
            self.assertEqual((service, operation), ("pricing", "get-products"))
            filters = json.loads(args[args.index("--filters") + 1])
            products = []
            for attributes, usd in [(single, "0.0836"), (multi, "0.1672")]:
                metadata = dict(attributes, productFamily="Storage")
                if all(metadata.get(f["Field"]) == f["Value"] for f in filters):
                    products.append(json.dumps({"product": {"productFamily": "Storage", "attributes": attributes},
                        "terms": {"OnDemand": {"term": {"priceDimensions": {"rate": {
                            "unit": "GB-Mo", "beginRange": "0", "endRange": "Inf", "pricePerUnit": {"USD": usd}}}}}}}))
            return {"PriceList": products}

        old = dict(regionCode="eu-north-1", productFamily="Storage", volumeApiName="gp3")
        with self.assertRaisesRegex(ValueError, "UNAMBIGUOUS_REGIONAL_PRICE_REQUIRED"):
            self.base.rate.args[0](pricing, old, "GB-Mo")
        self.assertEqual(str(self.base.rate(pricing, old, "GB-Mo")), "0.0836")

    def test_ambiguous_results_still_fail_closed(self):
        for response in [{"PriceList": []}, {"PriceList": ["{}", "{}"]},
                         {"PriceList": ["{}"], "NextToken": "more"}]:
            with self.subTest(response=response), self.assertRaisesRegex(ValueError, "UNAMBIGUOUS_REGIONAL_PRICE_REQUIRED"):
                host.price_only(lambda *_: response, self.base)

    def test_price_only_enforces_budget(self):
        self.base.rate = lambda _call, _attributes, unit: host.Decimal("0.025" if unit == "Hrs" else "0.0836")
        with self.assertRaisesRegex(ValueError, "NEW_SCOPE_ESTIMATE_LIMIT_EXCEEDED"):
            host.price_only(None, self.base)
