import json
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import Request, urlopen

import torch

from lab import server as app
from lab.auth import AuthStore, ensure_user_checkpoint, user_paths, user_run_checkpoint
from lab.training_compare import compare_training_runs


def run(number, learning_rate=0.002, f1=0.5, history=True):
    record = {"run": number, "epochs": 2, "batch_size": 32, "learning_rate": learning_rate,
              "final": {"train_loss": 0.8, "train_accuracy": 0.7,
                        "valid_accuracy": 0.6, "macro_f1": f1}}
    if history:
        record["history"] = [{"epoch": 1, "macro_f1": f1 - 0.1},
                             {"epoch": 2, "macro_f1": f1}]
    return record


class TrainingComparisonTest(unittest.TestCase):
    def test_saved_weight_replay_is_scoped_to_current_account(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            user_root = root / "users"
            store = AuthStore(root / "auth.sqlite3", max_users=2, invite_code="course")
            alice = store.register("alice", "password-123", "course")
            bob = store.register("bob", "password-123", "course")
            _, alice_token = store.login("alice", "password-123")
            _, bob_token = store.login("bob", "password-123")
            checkpoint, path = ensure_user_checkpoint(alice["id"], user_root)
            first = user_run_checkpoint(alice["id"], 1, user_root)
            second = user_run_checkpoint(alice["id"], 2, user_root)
            first.parent.mkdir(parents=True, exist_ok=True)
            first.write_bytes(checkpoint.read_bytes())
            bundle = torch.load(checkpoint, map_location="cpu", weights_only=False)
            bundle["state_dict"]["classifier.bias"][0] += 10
            bundle["state_dict"]["attention.qkv.weight"] *= 0.5
            torch.save(bundle, second)
            path.write_text(json.dumps([run(1), run(2, 0.005, 0.55)]), encoding="utf-8")
            bob_checkpoint, bob_path = ensure_user_checkpoint(bob["id"], user_root)
            self.assertTrue(bob_checkpoint.exists())
            bob_path.write_text(json.dumps([run(1), run(2, 0.005, 0.55)]), encoding="utf-8")
            with patch.object(app, "AUTH", store), patch.object(app, "USER_ROOT", user_root), \
                 patch.object(app, "USER_LOCKS", {}):
                server = ThreadingHTTPServer(("127.0.0.1", 0), app.Handler)
                thread = threading.Thread(target=server.serve_forever, daemon=True)
                thread.start()
                try:
                    base = f"http://127.0.0.1:{server.server_port}"

                    def replay(token):
                        request = Request(base + "/api/experiment/training/replay",
                                          json.dumps({"run_a": 1, "run_b": 2,
                                                      "text": "这家店很好", "query_index": 0, "head_index": 0}).encode(),
                                          headers={"Content-Type": "application/json",
                                                   "Cookie": f"nlp_session={token}"}, method="POST")
                        return urlopen(request, timeout=10)

                    with replay(alice_token) as response:
                        data = json.load(response)
                    self.assertEqual(data["experiment"], "saved_version_replay")
                    self.assertEqual(len(data["a"]["attention_weights"]), len(data["tokens"]))
                    self.assertGreater(sum(abs(x) for x in data["probability_delta_b_minus_a"]), 0)
                    with self.assertRaises(HTTPError) as missing:
                        replay(bob_token)
                    self.assertEqual(missing.exception.code, 400)
                    request = Request(base + "/api/meta", headers={"Cookie": f"nlp_session={alice_token}"})
                    with urlopen(request, timeout=10) as response:
                        self.assertEqual([row["replay_available"] for row in json.load(response)["experiments"]],
                                         [True, True])
                finally:
                    server.shutdown()
                    server.server_close()
                    thread.join(timeout=10)

    def test_one_parameter_and_legacy_history(self):
        result = compare_training_runs([run(1, history=False), run(2, 0.005, 0.55)], 1, 2)
        self.assertEqual(result["changed_parameters"], ["learning_rate"])
        self.assertTrue(result["controlled"])
        self.assertEqual(result["delta_b_minus_a"]["macro_f1"], 0.05)
        self.assertIsNone(result["a"]["history"])
        self.assertEqual(len(result["b"]["history"]), 2)

    def test_seed_change_is_visible_and_legacy_runs_default_to_2026(self):
        first = run(1)
        second = {**run(2), "init_seed": 2027}
        result = compare_training_runs([first, second], 1, 2)
        self.assertEqual(result["changed_parameters"], ["init_seed"])
        self.assertTrue(result["controlled"])
        self.assertEqual(result["a"]["config"]["init_seed"], 2026)
        self.assertEqual(result["b"]["config"]["init_seed"], 2027)

    def test_repeated_settings_report_paired_seed_differences(self):
        records = [run(1, .002, .50), run(2, .004, .56),
                   {**run(3, .002, .53), "init_seed": 2027},
                   {**run(4, .004, .52), "init_seed": 2027}]
        result = compare_training_runs(records, 1, 2)
        repeated = result["repeats"]
        self.assertFalse(repeated["same_setting"])
        self.assertEqual(repeated["a"]["count"], 2)
        self.assertEqual(repeated["b"]["count"], 2)
        self.assertEqual(repeated["paired_seeds"], [2026, 2027])
        self.assertEqual(repeated["paired_deltas_b_minus_a"], [.06, -.01])
        self.assertEqual(repeated["mean_paired_delta"], .025)

    def test_rejects_missing_same_and_boolean_versions(self):
        for a, b in [(1, 1), (1, 3), (True, 2)]:
            with self.subTest(a=a, b=b), self.assertRaises(ValueError):
                compare_training_runs([run(1), run(2)], a, b)

    def test_http_reads_only_current_account_runs(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            store = AuthStore(root / "auth.sqlite3", max_users=2, invite_code="course")
            alice = store.register("alice", "password-123", "course")
            bob = store.register("bob", "password-123", "course")
            _, alice_token = store.login("alice", "password-123")
            _, bob_token = store.login("bob", "password-123")
            for user, records in [(alice, [run(1), run(2, 0.005, 0.55)]),
                                  (bob, [run(9), run(10, 0.005, 0.9)])]:
                _, path = user_paths(user["id"], root / "users")
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(json.dumps(records), encoding="utf-8")
            with patch.object(app, "AUTH", store), patch.object(app, "USER_ROOT", root / "users"), \
                 patch.object(app, "USER_LOCKS", {}):
                server = ThreadingHTTPServer(("127.0.0.1", 0), app.Handler)
                thread = threading.Thread(target=server.serve_forever, daemon=True)
                thread.start()
                try:
                    url = f"http://127.0.0.1:{server.server_port}/api/experiment/training/compare"

                    def request(a, b, token=None):
                        headers = {"Content-Type": "application/json"}
                        if token:
                            headers["Cookie"] = f"nlp_session={token}"
                        return urlopen(Request(url, json.dumps({"run_a": a, "run_b": b}).encode(),
                                               headers=headers, method="POST"), timeout=10)

                    with request(1, 2, alice_token) as response:
                        self.assertEqual(json.load(response)["b"]["final"]["macro_f1"], 0.55)
                    with self.assertRaises(HTTPError) as forbidden:
                        request(9, 10, alice_token)
                    self.assertEqual(forbidden.exception.code, 400)
                    with request(9, 10, bob_token) as response:
                        self.assertEqual(json.load(response)["b"]["final"]["macro_f1"], 0.9)
                    with self.assertRaises(HTTPError) as unauthenticated:
                        request(1, 2)
                    self.assertEqual(unauthenticated.exception.code, 401)
                finally:
                    server.shutdown()
                    server.server_close()
                    thread.join(timeout=10)


if __name__ == "__main__":
    unittest.main()
