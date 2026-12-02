import json
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch
from urllib.request import Request, urlopen

from lab import server as app
from lab.auth import AuthStore
from lab.code_practice import grade_exercise
from lab.code_practice import trace_student_expression
from lab.core import load_checkpoint


GOOD = {
    "embedding": "token_vectors + position_vectors",
    "attention": "q @ k.transpose(-2, -1) / (head_dim ** 0.5)",
    "mask": "padding_mask[:, None, None, :] == 0",
    "encoder": "norm1(embedding + attention_out)",
    "pooling": "(hidden * valid.unsqueeze(-1)).sum(dim=1) / valid.sum(dim=1, keepdim=True).clamp(min=1)",
}


class CodePracticeTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.model, cls.vocab, _ = load_checkpoint()

    def test_every_module_checks_two_cases(self):
        for module, answer in GOOD.items():
            with self.subTest(module=module):
                result = grade_exercise(module, answer)
                self.assertTrue(result["correct"], result)
                self.assertEqual(len(result["evidence"]), 2)

    def test_wrong_mask_reports_actual_position(self):
        result = grade_exercise("mask", "padding_mask[:, None, None, :] == 1")
        self.assertFalse(result["correct"])
        self.assertEqual(result["error_kind"], "value")
        self.assertIn("你的遮挡值", result["diagnostic"])
        self.assertTrue(result["search_terms"])

    def test_common_wrong_answers_get_specific_diagnostics(self):
        wrong = {"embedding": "token_vectors", "attention": "q @ k.transpose(-2, -1)",
                 "encoder": "embedding + attention_out", "pooling": "hidden.sum(dim=1)"}
        for module, answer in wrong.items():
            with self.subTest(module=module):
                result = grade_exercise(module, answer)
                self.assertFalse(result["correct"])
                self.assertIn("位置", result["diagnostic"])
                self.assertTrue(result["hint"])

    def test_shape_and_syntax_have_distinct_feedback(self):
        shape = grade_exercise("attention", "q @ k.transpose(-2, -1)")
        self.assertEqual(shape["error_kind"], "value")
        syntax = grade_exercise("embedding", "token_vectors +")
        self.assertEqual(syntax["error_kind"], "syntax")
        wrong_shape = grade_exercise("mask", "padding_mask == 0")
        self.assertEqual(wrong_shape["error_kind"], "shape")

    def test_restricted_expression_does_not_call_arbitrary_code(self):
        result = grade_exercise("embedding", "__import__('os').system('echo bad')")
        self.assertFalse(result["correct"])
        self.assertEqual(result["error_kind"], "execution")

    def test_student_code_changes_real_forward_only_for_this_request(self):
        text = "外观好看但电池不耐用"
        original_weight = self.model.classifier.weight.detach().clone()
        for module, expression in [("embedding", "token_vectors"),
                                   ("attention", "q @ k.transpose(-2, -1)"),
                                   ("mask", "padding_mask[:, None, None, :] == 1"),
                                   ("encoder", "embedding + attention_out"),
                                   ("pooling", "hidden.sum(dim=1)")]:
            with self.subTest(module=module):
                result = trace_student_expression(self.model, self.vocab, text, module, expression)
                self.assertFalse(result["fixed_test_correct"])
                self.assertGreater(sum(abs(value) for value in result["probability_delta"]), 0)
                self.assertEqual(len(result["tokens"]), 10)
        self.assertTrue((original_weight == self.model.classifier.weight).all().item())
        correct = trace_student_expression(self.model, self.vocab, text, "mask", GOOD["mask"])
        self.assertEqual(correct["stage"]["changed_positions"], 0)
        self.assertEqual(correct["probability_delta"], [0, 0, 0])

    def test_real_trace_rejects_shape_error(self):
        with self.assertRaises(ValueError):
            trace_student_expression(self.model, self.vocab, "这家店很好", "mask", "padding_mask == 0")

    def test_http_uses_program_grading_then_model_for_wrong_answer(self):
        class FakeProvider:
            configured = True

            def __init__(self):
                self.calls = []

            def complete(self, messages, tools):
                self.calls.append((messages, tools))
                return {"content": "先检查广播维度，再看 PAD 列。"}

        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            store = AuthStore(root / "auth.sqlite3", max_users=1, invite_code="course")
            user = store.register("alice", "password-123", "course")
            _, token = store.login("alice", "password-123")
            provider = FakeProvider()
            with (patch.object(app, "AUTH", store),
                  patch.object(app, "USER_ROOT", root / "users"),
                  patch.object(app, "PROVIDER", provider)):
                server = ThreadingHTTPServer(("127.0.0.1", 0), app.Handler)
                thread = threading.Thread(target=server.serve_forever, daemon=True)
                thread.start()
                try:
                    base = f"http://127.0.0.1:{server.server_port}/api/practice"

                    def call(action, expression):
                        request = Request(base + action, json.dumps({"module": "mask", "expression": expression}).encode(),
                                          headers={"Content-Type": "application/json", "Cookie": f"nlp_session={token}"},
                                          method="POST")
                        with urlopen(request, timeout=10) as response:
                            return json.load(response)

                    correct = call("/check", GOOD["mask"])
                    self.assertTrue(correct["correct"])
                    self.assertEqual(provider.calls, [])
                    wrong = call("/check", "padding_mask[:, None, None, :] == 1")
                    self.assertFalse(wrong["correct"])
                    self.assertEqual(provider.calls, [])
                    trace_request = Request(base + "/trace", json.dumps({"module": "mask",
                        "expression": "padding_mask[:, None, None, :] == 1", "text": "这家店很好"}).encode(),
                        headers={"Content-Type": "application/json", "Cookie": f"nlp_session={token}"},
                        method="POST")
                    with urlopen(trace_request, timeout=10) as response:
                        trace = json.load(response)
                    self.assertGreater(trace["stage"]["changed_positions"], 0)
                    self.assertTrue((root / "users" / user["id"] / "model.pt").is_file())
                    explained = call("/explain", "padding_mask[:, None, None, :] == 1")
                    self.assertIn("先检查广播维度", explained["ai_feedback"])
                    self.assertEqual(provider.calls[0][1], [])
                    self.assertNotIn("api_key", json.dumps(explained))
                finally:
                    server.shutdown()
                    server.server_close()
                    thread.join(timeout=10)


if __name__ == "__main__":
    unittest.main()
