from contextlib import redirect_stderr, redirect_stdout
import fcntl
import importlib.util
import io
import json
import os
from pathlib import Path
import unittest
from unittest.mock import patch
import zipfile

import test_backup_manifest


spec = importlib.util.spec_from_file_location(
    "local_rehearsal", Path(__file__).with_name("restore-local-rehearsal.py")
)
LOCAL = importlib.util.module_from_spec(spec)
spec.loader.exec_module(LOCAL)


class LocalRehearsalTests(unittest.TestCase):
    fixtures = test_backup_manifest.BackupManifestTests

    @classmethod
    def setUpClass(cls):
        cls.fixtures.setUpClass()
        cls.root = cls.fixtures.root

    @classmethod
    def tearDownClass(cls):
        cls.fixtures.tearDownClass()

    def setUp(self):
        self.fixtures.setUp(self)
        self.addCleanup(self.work.cleanup)
        self.archive = self.path / "package.zip"
        with zipfile.ZipFile(self.archive, "w") as package:
            package.write(self.ciphertext, "backup.cms")
            package.write(self.manifest, "manifest.json")
        self.args = [
            "--package", str(self.archive), "--public-key", str(self.context["public_key"]),
            "--certificate", str(self.root / "recipient.crt"),
            "--private-key", str(self.root / "recipient.key"),
            "--expected-signer", self.context["expected_signer"],
            "--expected-recipient", self.context["expected_recipient"],
            "--backup-id", "synthetic-local-fixture",
            "--application-sha", self.context["application_sha"],
            "--not-before", self.context["not_before"], "--not-after", self.context["not_after"],
            "--expected-schema", "a" * 64, "--acknowledge-access-invalidation",
        ]

    def sign(self):
        return LOCAL.RESTORE.MEMORY.MANIFEST.sign(
            self.ciphertext, self.manifest, self.root / "signer.pub", self.root / "signer.key",
            self.root / "recipient.crt", "synthetic-local-fixture", "a" * 40,
            "SYNTHETIC_ONLY", "2026-11-05T08:30:00Z",
        )

    def test_real_cms_reaches_controller_only_as_a_closed_after_use_sealed_dump(self):
        def check_dump(_docker, fd, schema, timeout):
            descriptors.append(fd)
            self.assertEqual(os.pread(fd, 1024, 0), self.source.read_bytes())
            self.assertEqual(fcntl.fcntl(fd, 1034), LOCAL.RESTORE.MEMORY.SEALS)
            self.assertEqual(schema, "a" * 64)
            self.assertEqual(timeout, 180)
            return {"temporaryDatabaseRemoved": True, "domainIntegrityChecked": True}

        descriptors = []
        output = io.StringIO()
        with patch.object(LOCAL.RESTORE, "_restore_sealed_dump", side_effect=check_dump), redirect_stdout(output):
            self.assertEqual(LOCAL.main(self.args), 0)
        self.assertEqual(len(descriptors), 1)
        with self.assertRaises(OSError):
            os.fstat(descriptors[0])
        self.assertEqual(json.loads(output.getvalue()), {
            "status": "LOCAL_SYNTHETIC_RESTORE_PASSED",
            "temporaryDatabaseRemoved": True, "domainIntegrityChecked": True,
            "productionRestoreVerified": False,
        })

    def test_wrong_signer_never_reaches_private_key_or_database(self):
        self.args[self.args.index("--expected-signer") + 1] = "0" * 64
        verified = LOCAL.RESTORE.MEMORY.VERIFIED
        error = io.StringIO()
        with patch.object(verified, "snapshot", wraps=verified.snapshot) as snapshot, \
                patch.object(LOCAL.RESTORE, "_restore_sealed_dump") as restore, redirect_stderr(error):
            self.assertEqual(LOCAL.main(self.args), 1)
        self.assertFalse(any(call.kwargs.get("private") for call in snapshot.call_args_list))
        restore.assert_not_called()
        self.assertEqual(json.loads(error.getvalue()), {"status": "LOCAL_SYNTHETIC_RESTORE_FAILED"})

    def test_production_identifier_is_rejected_before_opening_inputs(self):
        self.args[self.args.index("--backup-id") + 1] = "production-backup"
        with patch.object(LOCAL.RESTORE, "recover_and_restore") as restore, redirect_stderr(io.StringIO()):
            with self.assertRaises(SystemExit) as result:
                LOCAL.main(self.args)
        self.assertEqual(result.exception.code, 2)
        restore.assert_not_called()
