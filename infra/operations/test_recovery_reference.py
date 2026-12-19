from pathlib import Path
import json
import subprocess
import sys
import tempfile
import unittest

import recovery_reference as check


class SourceEvidence(unittest.TestCase):
    def test_current_rehearsal_pins_agree(self):
        root = Path(__file__).resolve().parents[2]
        pin = check.reference(
            (root / check.WORKFLOW).read_bytes(),
            (root / "infra/operations/check-isolated-restore-ci.py").read_bytes(),
        )
        self.assertEqual(len(pin), 40)

    def test_ambiguous_or_mismatched_pins_stop_comparison(self):
        a, b = b"a"*40, b"b"*40
        controller = b'APPLICATION = "' + a + b'"'
        workflow = b"  ref: " + a + b"\n  ISOLATED_RESTORE_APPLICATION: " + a
        for other in [b"", workflow + b"\n" + workflow, workflow.replace(a, b),
                      workflow.replace(a, b, 1)]:
            with self.assertRaises(ValueError):
                check.reference(other, controller)

    def test_real_git_tree_comparison_is_offline_and_read_only(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)

            def write(path, value):
                file = root / path
                file.parent.mkdir(exist_ok=True, parents=True)
                file.write_text(value, encoding="utf8")

            def git(*args):
                return subprocess.check_output(
                    ["git", "-c", "user.name=Fixture", "-c", "user.email=test@example.test",
                     "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", *args],
                    cwd=root,
                ).decode().strip()

            def commit():
                git("add", ".")
                git("commit", "-qm", "fixture")
                return git("rev-parse", "HEAD")

            def run(code):
                result = subprocess.run(
                    [sys.executable, str(Path(check.__file__).resolve())],
                    cwd=root, capture_output=True,
                )
                self.assertEqual(result.returncode, code, result.stderr)
                self.assertEqual(git("status", "--porcelain"), "")
                if code == 2:
                    self.assertEqual(result.stdout, b"")
                    return
                report = json.loads(result.stdout)
                self.assertFalse(report["productionBackupVerified"])
                self.assertFalse(report["restoreAuthorized"])
                return report

            git("init", "-q")
            sql = check.MIGRATIONS + "001/migration.sql"
            write(check.SCHEMA, "fixture")
            write(sql, "SELECT 1;")
            pin = commit()
            run(2)
            write(check.WORKFLOW, f"  ref: {pin}\n  ISOLATED_RESTORE_APPLICATION: {pin}\n")
            write("infra/operations/check-isolated-restore-ci.py", f'APPLICATION = "{pin}"\n')
            commit()
            self.assertTrue(run(0)["sourceInputsMatch"])
            write(sql, "SELECT 2;")
            commit()
            self.assertEqual(run(1)["modifiedMigrationFiles"], 1)
            (root / sql).unlink()
            write(check.MIGRATIONS + "002/migration.sql", "SELECT 2;")
            write(check.SCHEMA, "changed")
            commit()
            report = run(1)
            self.assertTrue(report["schemaChanged"])
            self.assertEqual(report["addedMigrationFiles"], 1)
            self.assertEqual(report["removedMigrationFiles"], 1)
