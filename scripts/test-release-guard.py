"""Exercise release decisions with synthetic traffic and no external writes."""
import importlib.util
import json
import os
from pathlib import Path
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("guard", Path(__file__).with_name("release-guard.py"))
guard = importlib.util.module_from_spec(spec)
spec.loader.exec_module(guard)
SHA = "a" * 40
SERVICE = {"status": {"url": "https://stable.invalid", "traffic": [
    {"revisionName": "previous", "percent": 100},
    {"revisionName": "new", "tag": "candidate", "url": "https://new.invalid"}]}}
REVISION = {"metadata": {"labels": {"replay-sha": SHA, "serving.knative.dev/service": "replay"}}}


@patch.dict(os.environ, GITHUB_SHA=SHA, GITHUB_ACTOR="author", GITHUB_RUN_ID="3",
            DATA_COMPATIBLE="true", SERVICE="replay", REGION="us-east1", REVISION="new")
class ReleaseTests(unittest.TestCase):
    def test_approval(self):
        run = dict(head_sha=SHA, conclusion="success", event="workflow_dispatch", head_branch="main")
        review = dict(state="approved", user=dict(login="reviewer"), environments=[dict(name="production")])
        for person, environment, sha, result, allowed in (
            ("author", "production", SHA, "success", False),
            ("reviewer", "desktop", SHA, "success", False),
            ("reviewer", "production", SHA, "failure", False),
            ("reviewer", "production", "b"*40, "success", False),
            ("reviewer", "production", SHA, "success", True),
        ):
            run.update(head_sha=sha, conclusion=result)
            review["user"]["login"] = person
            with patch.object(guard, "github", side_effect=[{"workflow_runs": [run]}, [review]]):
                if allowed:
                    guard.gate(environment)
                else:
                    self.assertRaises(RuntimeError, guard.gate, environment)

    @patch.object(guard, "probe")
    @patch.object(guard, "traffic")
    @patch.object(guard, "observe")
    def test_progress_and_rollback(self, observe, traffic, probe):
        with patch.object(guard, "output", side_effect=[json.dumps(SERVICE), json.dumps(REVISION)]):
            guard.rollout()
        self.assertEqual([c.args[-1] for c in traffic.call_args_list], [5, 25, 50, 100])
        traffic.reset_mock()
        observe.side_effect = [None, RuntimeError("regression")]
        with patch.object(guard, "output", side_effect=[json.dumps(SERVICE), json.dumps(REVISION)]):
            self.assertRaises(RuntimeError, guard.rollout)
        self.assertEqual([c.args[-1] for c in traffic.call_args_list], [5, 25, 0])
        traffic.assert_called_with("replay", "us-east1", "new", "previous", 0)

    @patch.object(guard, "traffic")
    def test_block_unsafe_change(self, traffic):
        with patch.dict(os.environ, DATA_COMPATIBLE="false"):
            self.assertRaises(RuntimeError, guard.rollout)
        with patch.dict(os.environ, GITHUB_SHA="b"*40), patch.object(
            guard, "output", side_effect=[json.dumps(SERVICE), json.dumps(REVISION)]
        ):
            self.assertRaises(RuntimeError, guard.rollout)
        traffic.assert_not_called()

    @patch.object(guard.time, "sleep")
    @patch.object(guard, "probe")
    def test_no_signal_or_server_error(self, probe, sleep):
        for codes in ("", "200 200 200 200 503"):
            with patch.object(guard, "output", return_value=codes):
                self.assertRaises(RuntimeError, guard.observe, "https://new.invalid", "region", "app", "new")


if __name__ == "__main__":
    unittest.main()
