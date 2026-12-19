import html
import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location(
    "verify_public_release", Path(__file__).with_name("verify-public-release.py")
)
release = importlib.util.module_from_spec(spec)
spec.loader.exec_module(release)


class PublicPolicyTest(unittest.TestCase):
    def setUp(self):
        self.expected = {
            key: f"Synthetic {path}\nTest & <plain text>"
            for path, key in release.POLICIES.items()
        }
        self.visits = []

    def valid(self, url):
        self.visits.append(url)
        path = url.removeprefix("https://orzell.app")
        text = html.escape(self.expected[release.POLICIES[path]])
        return 200, {"Content-Type": "text/html; charset=utf-8"}, (
            f'<main><div data-orzell-policy-document="">{text}</div></main>'
        )

    def test_all_four_rendered_texts_match_without_customer_ids(self):
        release.verify_policies("orzell.app", self.expected, self.valid)
        self.assertEqual(
            self.visits, ["https://orzell.app" + path for path in release.POLICIES]
        )

    def test_incomplete_approval_stops_before_network(self):
        self.expected.pop("ORZELL_PUBLIC_SUPPORT_TEXT")
        with self.assertRaises(ValueError):
            release.verify_policies("orzell.app", self.expected, self.valid)
        self.assertEqual(self.visits, [])

    def test_denies_missing_redirected_or_non_html_pages(self):
        for response in [(404, {}, ""), (302, {}, ""), (200, {"Content-Type": "application/json"}, "{}")]:
            with self.subTest(response=response):
                with self.assertRaises(ValueError):
                    release.verify_policies("orzell.app", self.expected, lambda _: response)

    def test_denies_wrong_text_spa_fallback_script_and_duplicate_document(self):
        text = html.escape(self.expected["ORZELL_PUBLIC_PRIVACY_TEXT"])
        for body in [
            "<main>Welcome to ORZELL</main>",
            '<div data-orzell-policy-document="">wrong</div>',
            f'<script>const x = {text!r}</script>',
            f'<div data-orzell-policy-document="">{text}</div><div data-orzell-policy-document="">extra</div>',
            f'<div data-orzell-policy-document=""><span>{text}</span></div>',
            f'<template><div data-orzell-policy-document="">{text}</div></template>',
            f'<div hidden data-orzell-policy-document="">{text}</div>',
        ]:
            with self.subTest(body=body):
                with self.assertRaises(ValueError):
                    release.verify_policies(
                        "orzell.app", self.expected,
                        lambda _: (200, {"Content-Type": "text/html"}, body)
                    )

    def test_unapproved_origin_is_rejected_before_network(self):
        for host in ["orzell.app.example.com", "evil.example", "orzell.app:8443"]:
            with self.subTest(host=host):
                with self.assertRaises(ValueError):
                    release.verify_policies(host, self.expected, self.valid)
        self.assertEqual(self.visits, [])


if __name__ == "__main__":
    unittest.main()
