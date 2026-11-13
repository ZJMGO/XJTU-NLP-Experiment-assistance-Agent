"""HTTP contracts for the RNN workbench, using temporary accounts and weights."""
import copy
import json
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import HTTPRedirectHandler, Request, build_opener

import torch

from lab import rnn_workbench as workbench
from lab import server as app
from lab.auth import AuthStore
from lab.rnn import HIDDEN_DIM, TinyRNN


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, request, fp, code, message, headers, newurl):
        return None


class EvidenceClient:
    configured = True

    def __init__(self):
        self.requests = []

    def complete(self, messages, tools):
        self.requests.append((copy.deepcopy(messages), tools))
        return {"role": "assistant", "content": "请比较本次 RNN 的前状态与新状态，再解释数值变化。"}


class RNNWorkbenchEndpointTest(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.users = self.root / "users"
        self.initial = self.root / "initial-rnn.pt"
        self.vocab = {"<PAD>": 0, "<UNK>": 1,
                      **{token: i + 2 for i, token in enumerate("这家店很好差。")}}
        with torch.random.fork_rng():
            torch.manual_seed(71)
            model = TinyRNN(len(self.vocab))
        self.bundle = {
            "state_dict": model.state_dict(), "vocab": self.vocab,
            "config": {"epochs": 5, "seed": 2026, "hidden_dim": HIDDEN_DIM},
            "history": [{"epoch": 5, "train_loss": 1.1, "valid_accuracy": .6667,
                         "confusion": [[2, 0, 0], [0, 1, 1], [0, 1, 1]]}],
        }
        torch.save(self.bundle, self.initial)
        self.trained = copy.deepcopy(self.bundle)
        self.trained["state_dict"]["classifier.bias"][2] += 5
        self.trained["config"] = {"model": "rnn", "epochs": 1, "learning_rate": .003,
                                  "batch_size": 32, "init_seed": 2026, "hidden_dim": HIDDEN_DIM}
        self.trained["history"] = [{"epoch": 1, "train_loss": .7, "train_accuracy": .8,
                                    "valid_accuracy": .8333, "macro_f1": .8222,
                                    "confusion": [[2, 0, 0], [0, 1, 1], [0, 0, 2]]}]
        self.store = AuthStore(self.root / "auth.sqlite3", max_users=2, invite_code="rnn-course")
        self.alice = self.store.register("alice", "password-123", "rnn-course")
        self.bob = self.store.register("bob", "password-123", "rnn-course")
        _, self.alice_token = self.store.login("alice", "password-123")
        _, self.bob_token = self.store.login("bob", "password-123")
        self.client = EvidenceClient()
        self.slot = threading.BoundedSemaphore(1)
        for target, name, value in (
            (app, "AUTH", self.store), (app, "USER_ROOT", self.users),
            (app, "PROVIDER", self.client), (app, "RNN_AGENTS", {}),
            (app, "AGENTS", {}), (app, "USER_LOCKS", {}), (app, "TRAINING_SLOT", self.slot),
            (workbench, "CHECKPOINT", self.initial),
        ):
            patcher = patch.object(target, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), app.Handler)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.addCleanup(self.stop_server)
        self.base = f"http://127.0.0.1:{self.server.server_port}"
        self.opener = build_opener(NoRedirect())

    def stop_server(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=10)
        self.assertFalse(self.thread.is_alive())

    def request(self, path, payload=None, *, token=None, status=200):
        headers = {}
        if token is None:
            token = self.alice_token
        if token:
            headers["Cookie"] = f"nlp_session={token}"
        data = None
        if payload is not None:
            headers["Content-Type"] = "application/json"
            data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        request = Request(self.base + path, data=data, headers=headers,
                          method="POST" if payload is not None else "GET")
        try:
            response = self.opener.open(request, timeout=15)
        except HTTPError as error:
            response = error
        with response:
            body = response.read()
            self.assertEqual(response.status, status, body.decode("utf-8", errors="replace")[:500])
            if "application/json" in response.headers.get("Content-Type", ""):
                return json.loads(body)
            return body

    def train(self):
        # Exercise the real publish/versioning path without running optimization.
        with patch.object(workbench, "_train_bundle", return_value=copy.deepcopy(self.trained)) as train:
            result = self.request("/api/rnn/train", {"epochs": 1, "learning_rate": .003,
                                                     "batch_size": 32, "init_seed": 2026})
        train.assert_called_once_with(1, .003, 32, 2026)
        return result

    def test_new_endpoints_require_login_and_page_assets_are_served(self):
        for path in ("/api/rnn/meta", "/api/rnn/training-history"):
            with self.subTest(path=path):
                self.assertIn("error", self.request(path, token=False, status=401))
        for path in ("trace", "evidence", "agent", "train", "compare", "practice/check"):
            with self.subTest(path=path):
                self.assertIn("error", self.request("/api/rnn/" + path, {}, token=False, status=401))
        self.request("/rnn.html", token=False, status=302)
        html = self.request("/rnn.html").decode("utf-8")
        self.assertIn("rnn-lab.js", html)
        self.assertIn("rnn-lab.css", html)
        self.request("/rnn-explainer.html", token=False, status=302)
        explainer = self.request("/rnn-explainer.html").decode("utf-8")
        self.assertIn("RNN 原理讲解", explainer)
        self.assertIn("/rnn.html", explainer)
        for path in ("/rnn-workbench.js?v=1", "/rnn-workbench.css?v=1",
                     "/rnn-lab.js?v=1", "/rnn-lab.css?v=1"):
            with self.subTest(path=path):
                self.assertGreater(len(self.request(path, token=False)), 100)

    def test_meta_reports_unavailable_or_corrupt_records_as_json_errors(self):
        for error, status in [(FileNotFoundError("missing"), 404),
                              (ValueError("corrupt manifest"), 400)]:
            with patch.object(app, "current_rnn_meta", side_effect=error):
                for path in ("/api/rnn/meta", "/api/rnn/training-history"):
                    with self.subTest(path=path, status=status):
                        self.assertIn("error", self.request(path, status=status))

    def test_step_evidence_matches_trace_and_rejects_invalid_positions(self):
        text = "这家店很好"
        trace = self.request("/api/rnn/trace", {"text": text})
        evidence = self.request("/api/rnn/evidence", {"text": text, "query_index": 2})
        self.assertEqual(evidence["model"]["id"], "rnn")
        self.assertEqual(evidence["run"], trace["run"])
        self.assertEqual(evidence["run"]["id"], 0)
        self.assertEqual(evidence["selection"]["query_token"], "店")
        self.assertEqual(evidence["selection"]["query_index"], 2)
        self.assertEqual(evidence["input"]["text"], text)
        self.assertEqual(evidence["vectors"]["hidden"], trace["steps"][2]["hidden"])
        self.assertEqual(evidence["vectors"]["previous_hidden"], trace["steps"][1]["hidden"])
        self.assertEqual(list(evidence["prediction"]["probabilities"].values()), trace["probabilities"])
        self.assertEqual(evidence["prediction"]["readout_index"], 4)
        for index in (-1, True, 1.5, 5):
            with self.subTest(index=index):
                self.request("/api/rnn/evidence", {"text": text, "query_index": index}, status=400)
        self.request("/api/rnn/evidence", {"text": text, "lesson": "padding"}, status=400)

    def test_practice_grades_correct_and_wrong_answers_without_provider(self):
        with patch.object(app.PROVIDER, "configured", False):
            for module, expression in {
                "input": "x @ w_ih.transpose(-2, -1) + b_ih",
                "recurrence": "torch.tanh(input_linear + state_linear)",
                "readout": "states[batch_indices, lengths - 1]",
            }.items():
                with self.subTest(module=module):
                    correct = self.request("/api/rnn/practice/check", {"module": module, "expression": expression})
                    self.assertTrue(correct["correct"], correct)
                    self.assertEqual(len(correct["evidence"]), 2)
            incorrect = self.request("/api/rnn/practice/check", {"module": "recurrence", "expression": "input_linear + state_linear"})
            self.assertFalse(incorrect["correct"])
            self.assertEqual(incorrect["error_kind"], "value")
            self.request("/api/rnn/practice/check", {"module": "mask", "expression": "x"}, status=400)

    def test_invalid_training_and_busy_slot_do_not_publish_runs(self):
        with patch.object(workbench, "_train_bundle") as train:
            for parameters in ({"epochs": 0}, {"epochs": True}, {"learning_rate": float("nan")},
                               {"batch_size": 31}, {"init_seed": 0}):
                with self.subTest(parameters=parameters):
                    self.request("/api/rnn/train", parameters, status=400)
                    self.assertTrue(self.slot.acquire(blocking=False))
                    self.slot.release()
            self.assertTrue(self.slot.acquire(blocking=False))
            try:
                self.request("/api/rnn/train", {"epochs": 1}, status=429)
            finally:
                self.slot.release()
            train.assert_not_called()
        self.assertEqual(self.request("/api/rnn/meta")["current_run"], 0)
        self.assertFalse((self.users / self.alice["id"] / "rnn").exists())

    def test_training_switches_current_trace_agent_and_saved_replay_consistently(self):
        initial_bytes = self.initial.read_bytes()
        text = "这家店很好"
        before = self.request("/api/rnn/trace", {"text": text})
        prior_chat = self.request("/api/rnn/agent", {"text": text, "message": "看看当前状态"})
        trained = self.train()
        self.assertEqual(trained["run"], 1)
        self.assertEqual(trained["current_run"], 1)
        self.assertEqual([run["run"] for run in trained["experiments"]], [0, 1])
        after = self.request("/api/rnn/trace", {"text": text})
        evidence = self.request("/api/rnn/evidence", {"text": text, "query_index": 1})
        chat = self.request("/api/rnn/agent", {"text": text, "message": "现在呢？",
                                               "session_id": prior_chat["session_id"], "query_index": 1})
        self.assertEqual(after["model_run"], 1)
        self.assertEqual(after["run"]["id"], 1)
        self.assertNotEqual(before["probabilities"], after["probabilities"])
        self.assertEqual(evidence["run"], after["run"])
        self.assertEqual(chat["evidence"][0]["result"], evidence)
        self.assertNotEqual(chat["session_id"], prior_chat["session_id"])
        verified = json.loads(self.client.requests[-1][0][-1]["content"])["verified_current_evidence"]
        self.assertEqual(verified["run"]["id"], 1)
        self.assertEqual(verified["vectors"]["hidden"], after["steps"][1]["hidden"])
        comparison = self.request("/api/rnn/compare", {"run_a": 0, "run_b": 1, "text": text})
        self.assertFalse(comparison["controlled"])
        self.assertTrue(comparison["baseline_included"])
        self.assertEqual(comparison["changed_parameters"], ["epochs"])
        self.assertEqual(comparison["replay"]["a"]["probabilities"], before["probabilities"])
        self.assertEqual(comparison["replay"]["b"]["probabilities"], after["probabilities"])
        self.assertIsNone(comparison["delta_b_minus_a"]["train_accuracy"])
        bob = self.request("/api/rnn/trace", {"text": text}, token=self.bob_token)
        self.assertEqual(bob["model_run"], 0)
        self.assertEqual(bob["probabilities"], before["probabilities"])
        self.assertEqual(self.request("/api/rnn/meta", token=self.bob_token)["current_run"], 0)
        self.request("/api/rnn/compare", {"run_a": 0, "run_b": 1}, token=self.bob_token, status=400)
        self.assertFalse((self.users / self.bob["id"] / "rnn").exists())
        self.assertEqual(self.initial.read_bytes(), initial_bytes)

    def test_missing_provider_disables_chat_but_preserves_local_evidence(self):
        with patch.object(app.PROVIDER, "configured", False):
            status = self.request("/api/agent/status")
            self.assertFalse(status["configured"])
            self.assertIn("recurrence", status["models"]["rnn"]["lessons"])
            missing = self.request("/api/rnn/agent", {"text": "这家店很好", "message": "看看状态"}, status=503)
            self.assertIn("本地 RNN 证据", missing["error"])
            self.assertEqual(self.request("/api/rnn/evidence", {"text": "这家店很好"})["run"]["id"], 0)
            self.assertEqual(self.store.remaining_agent_requests(self.alice["id"], app.AGENT_DAILY_LIMIT), app.AGENT_DAILY_LIMIT)

    def test_transformer_routes_keep_their_original_contracts(self):
        text = "这家店很好"
        transformer = self.request("/api/trace", {"text": text})
        self.assertEqual(transformer["model"]["id"], "transformer")
        self.assertIn("attention", transformer["masked"])
        before = transformer["masked"]["probabilities"]
        self.train()
        after = self.request("/api/trace", {"text": text})
        self.assertEqual(after["masked"]["probabilities"], before)
        encoding = self.request("/api/experiment/encoding", {"text": text, "query_index": 1})
        self.assertEqual(encoding["experiment"], "input_encoding")
        self.assertEqual(encoding["selection"]["query_token"], "家")
        practice = self.request("/api/practice/check", {"module": "embedding", "expression": "token_vectors + position_vectors"})
        self.assertTrue(practice["correct"])
        self.assertIn("compare_padding", self.request("/api/agent/status")["tools"])


if __name__ == "__main__":
    unittest.main()
