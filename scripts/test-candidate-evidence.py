"""Exercise the real subprocess boundary, including a deliberately failing test."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


class Evidence(unittest.TestCase):
    def run_check(self, folder, code):
        return subprocess.run([sys.executable, str(Path(__file__).with_name("candidate-evidence.py")),
                               "self-test", sys.executable, "-c", code],
                              env=dict(os.environ, EVIDENCE=folder), capture_output=True)

    def test_fail_closed(self):
        with tempfile.TemporaryDirectory() as folder:
            result = self.run_check(folder, """
import sys
print('Bearer secret-marker https://invalid.local/media?ticket=secret-marker')
print('Cookie: secret-marker', file=sys.stderr)
raise SystemExit(42)
""")
            self.assertEqual(result.returncode, 42)
            files = Path(folder)
            self.assertEqual({p.name for p in files.iterdir()}, {"report.json", "failure.png"})
            report = json.loads((files / "report.json").read_text())
            self.assertEqual(set(report), {"sha", "stage", "error", "ms"})
            self.assertEqual(report["error"], "exit 42")
            self.assertTrue((files / "failure.png").read_bytes().startswith(b"\x89PNG"))
            for data in [result.stdout, result.stderr, *(p.read_bytes() for p in files.iterdir())]:
                self.assertNotIn(b"secret-marker", data)

    def test_success(self):
        with tempfile.TemporaryDirectory() as folder:
            result = self.run_check(folder, "print('secret-marker')")
            self.assertEqual(result.returncode, 0)
            self.assertNotIn(b"secret-marker", result.stdout)
            self.assertFalse(list(Path(folder).iterdir()))


if __name__ == "__main__":
    unittest.main()
