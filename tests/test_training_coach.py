import json
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from lab import server as app
from lab.auth import AuthStore, user_paths
from lab.training_coach import critique_training_plan
from lab.training_compare import class_diagnostics, compare_training_runs


def run(number, rate, f1):
    confusion = [[120, 20, 20], [20, 110, 30], [15, 20, 125]]
    return {"run": number, "epochs": 3, "batch_size": 32, "learning_rate": rate,
            "final": {"train_loss": .7, "train_accuracy": .82, "valid_accuracy": .73,
                      "macro_f1": f1, "confusion": confusion}}


SUBMISSION = {
    "plan": {"hypothesis": "降低学习率可能提高验证集表现", "prediction": "验证集 Macro-F1 将上升并且各类更稳定",
             "falsifier": "如果验证分数下降则重新考虑假设"},
    "reflection": {"observation": "B 版验证分数增加了约四个百分点", "alternative": "可能只是同一次初始化带来的差异",
                   "next_test": "固定数据和批量只改学习率再做对照"},
}


class FakeProvider:
    configured = True

    def __init__(self):
        self.calls = []

    def complete(self, messages, tools):
        self.calls.append((messages, tools))
        return {"content": "B 的验证 Macro-F1 较高，但你怎样检查中性类是否也改善？"}


class TrainingCoachTest(unittest.TestCase):
    def test_class_metrics_and_evidence_bound_prompt(self):
        self.assertEqual(class_diagnostics([[2, 1, 0], [0, 1, 1], [0, 0, 3]])[0]["support"], 3)
        self.assertIsNone(class_diagnostics(None))
        comparison = compare_training_runs([run(1, .002, .52), run(2, .001, .56)], 1, 2)
        self.assertEqual(len(comparison["a"]["class_diagnostics"]), 3)
        provider = FakeProvider()
        answer = critique_training_plan(provider, comparison, SUBMISSION)
        self.assertIn("中性类", answer)
        submitted = json.loads(provider.calls[0][0][1]["content"])
        self.assertEqual(submitted["verified_evidence"]["changed_parameters"], ["learning_rate"])
        self.assertEqual(submitted["verified_evidence"]["repeats"]["paired_seeds"], [2026])
        self.assertEqual(submitted["student_work"]["hypothesis"], SUBMISSION["plan"]["hypothesis"])
        self.assertEqual(provider.calls[0][1], [])

    def test_http_coach_uses_logged_in_users_runs(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            store = AuthStore(root / "auth.sqlite3", max_users=2, invite_code="course")
            alice = store.register("alice", "password-123", "course")
            store.register("bob", "password-123", "course")
            _, token = store.login("alice", "password-123")
            _, path = user_paths(alice["id"], root / "users")
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(json.dumps([run(1, .002, .52), run(2, .001, .56)]), encoding="utf-8")
            provider = FakeProvider()
            with patch.object(app, "AUTH", store), patch.object(app, "USER_ROOT", root / "users"), \
                 patch.object(app, "PROVIDER", provider), patch.object(app, "USER_LOCKS", {}):
                server = ThreadingHTTPServer(("127.0.0.1", 0), app.Handler)
                thread = threading.Thread(target=server.serve_forever, daemon=True)
                thread.start()
                try:
                    url = f"http://127.0.0.1:{server.server_port}/api/experiment/training/coach"
                    body = json.dumps({"run_a": 1, "run_b": 2, **SUBMISSION}).encode("utf-8")
                    def ask(cookie=True, content=body):
                        headers = {"Content-Type": "application/json"}
                        if cookie:
                            headers["Cookie"] = f"nlp_session={token}"
                        return urlopen(Request(url, content, headers=headers, method="POST"), timeout=10)
                    with ask() as response:
                        result = json.load(response)
                    self.assertIn("中性类", result["feedback"])
                    self.assertEqual(result["changed_parameters"], ["learning_rate"])
                    with self.assertRaises(HTTPError) as unauthenticated:
                        ask(cookie=False)
                    self.assertEqual(unauthenticated.exception.code, 401)
                    invalid = json.dumps({"run_a": 1, "run_b": 99, **SUBMISSION}).encode("utf-8")
                    with self.assertRaises(HTTPError) as missing:
                        ask(content=invalid)
                    self.assertEqual(missing.exception.code, 400)
                    self.assertEqual(len(provider.calls), 1)
                finally:
                    server.shutdown()
                    server.server_close()
                    thread.join(timeout=10)


if __name__ == "__main__":
    unittest.main()
