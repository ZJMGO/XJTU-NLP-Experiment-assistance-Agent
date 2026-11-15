"""Meaningful checks for the guided experiment's evidence and controls."""
from __future__ import annotations

import tempfile
import json
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from unittest.mock import Mock, patch

from lab.core import check_mask_answer, load_checkpoint
from lab.experiment import compare_padding
from lab.transformer_lesson import advance_transformer_lesson, load_transformer_lesson
from lab.learning_portfolio import build_learning_portfolio
from lab import server as app
from lab.auth import AuthStore


class TransformerLessonTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.model, cls.vocab, _ = load_checkpoint()

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.digest = "one-checkpoint"

    def advance(self, payload, user="student"):
        return advance_transformer_lesson(
            self.root, user, payload,
            lambda text, query, head: compare_padding(self.model, self.vocab, text, query, head),
            lambda: self.digest, check_mask_answer)

    def test_complete_flow_uses_actual_evidence_and_transfer(self):
        for level in (1, 2, 3):
            hinted = self.advance({"action": "hint"})
            self.assertEqual(hinted["hints"]["0"], level)
            self.assertEqual(hinted["stage"], 0)
        self.advance({"action": "predict", "prediction": "我预计 PAD 权重会减小，类别未必变化。"})
        state = self.advance({"action": "run"})
        first = state["main"]["result"]
        self.assertGreater(first["input"]["pad_token_count"], 0)
        self.assertEqual(first["attention"]["masked"]["pad_attention_mass"], 0)
        with self.assertRaisesRegex(ValueError, "有效词元数"):
            self.advance({"action": "evidence", "valid_count": 1})
        self.assertEqual(load_transformer_lesson(self.root, "student")["stage"], 2)
        with self.assertRaisesRegex(ValueError, "概率差"):
            self.advance({"action": "evidence", "valid_count": first["input"]["valid_token_count"],
                          "first_pad": first["input"]["first_pad_index"], "pad_count": first["input"]["pad_token_count"],
                          "masked_mass": first["attention"]["masked"]["pad_attention_mass"],
                          "unmasked_mass": first["attention"]["unmasked"]["pad_attention_mass"],
                          "label_changed": first["prediction"]["label_changed"], "probability_delta": 99})
        self.advance({"action": "evidence", "valid_count": first["input"]["valid_token_count"],
                      "first_pad": first["input"]["first_pad_index"], "pad_count": first["input"]["pad_token_count"],
                      "masked_mass": first["attention"]["masked"]["pad_attention_mass"],
                      "unmasked_mass": first["attention"]["unmasked"]["pad_attention_mass"],
                      "label_changed": first["prediction"]["label_changed"],
                      "probability_delta": first["prediction"]["probability_delta_masked_minus_unmasked"][first["prediction"]["masked"]["label"]]})
        with self.assertRaises(ValueError):
            self.advance({"action": "code", "expression": "padding_mask[:, None, None, :]"})
        self.advance({"action": "code", "expression": "padding_mask[:, None, None, :] == 0"})
        self.advance({"action": "explain", "attention": "有 mask 时 PAD 列被排除，权重为零。",
                      "prediction": "分类需要另看类别和概率，不能由注意力推出。",
                      "limit": "只检验一份模型的一次前向，不代表泛化。"})
        self.advance({"action": "transfer_predict", "prediction": "换句后 PAD 会更多，我先检查权重。"})
        self.digest = "another-checkpoint"
        with self.assertRaisesRegex(ValueError, "权重已改变"):
            self.advance({"action": "transfer_run"})
        self.digest = "one-checkpoint"
        second_state = self.advance({"action": "transfer_run"})
        second = second_state["transfer"]["result"]
        self.assertNotEqual(first["input"]["first_pad_index"], second["input"]["first_pad_index"])
        self.advance({"action": "transfer_evidence", "transfer_first_pad": second["input"]["first_pad_index"],
                      "transfer_unmasked_mass": second["attention"]["unmasked"]["pad_attention_mass"],
                      "transfer_label_changed": second["prediction"]["label_changed"],
                      "transfer_probability_delta": second["prediction"]["probability_delta_masked_minus_unmasked"][second["prediction"]["masked"]["label"]]})
        with self.assertRaisesRegex(ValueError, "先完成无 PAD"):
            self.advance({"action": "finish", "reflection": "完成"})
        self.advance({"action": "boundary_predict", "prediction": "没有 PAD 键时，我预测两次结果相同。"})
        self.digest = "another-checkpoint"
        with self.assertRaisesRegex(ValueError, "权重已改变"):
            self.advance({"action": "boundary_run"})
        self.digest = "one-checkpoint"
        boundary_state = self.advance({"action": "boundary_run"})
        boundary = boundary_state["boundary"]["result"]
        self.assertEqual(boundary["input"]["pad_token_count"], 0)
        self.assertEqual(boundary["input"]["valid_token_count"], 48)
        self.assertFalse(boundary["prediction"]["label_changed"])
        self.assertEqual(boundary["prediction"]["masked"]["probabilities"],
                         boundary["prediction"]["unmasked"]["probabilities"])
        self.advance({"action": "boundary_evidence", "boundary_valid_count": 48,
                      "boundary_top_key": boundary["attention"]["masked"]["top_valid_keys"][0]["index"],
                      "boundary_max_delta": 0.0, "boundary_label_changed": False})
        done = self.advance({"action": "finish", "reflection": "原句与新句都显示 PAD 列在遮挡后为零，但分类要单独查看；两句不能代表总体泛化能力。",
                             "next_question": "输入长度变化对无 mask 的 PAD 权重影响多大？",
                             "next_change": "只改变输入文本的有效词元长度",
                             "next_controls": "固定模型权重、注意力头和查询位置",
                             "next_measure": "记录 PAD 列总权重和类别概率"})
        self.assertEqual(done["stage"], 9)
        self.assertEqual(load_transformer_lesson(self.root, "other")["stage"], 0)
        portfolio = build_learning_portfolio(self.root, "student")
        lesson = next(item for item in portfolio["lessons"] if item["id"] == "transformer")
        self.assertEqual(lesson["student"]["boundary_prediction"], "没有 PAD 键时，我预测两次结果相同。")
        self.assertEqual(len([row for row in lesson["verified"] if "对照" in row["label"] or "复验" in row["label"]]), 3)

    def test_account_route_serves_assets_and_real_run(self):
        auth = AuthStore(self.root / "auth.sqlite3", max_users=2, invite_code="course")
        with patch.object(app, "AUTH", auth), patch.object(app, "USER_ROOT", self.root / "users"), \
             patch.object(app, "PROVIDER", Mock(configured=False)):
            server = ThreadingHTTPServer(("127.0.0.1", 0), app.Handler)
            worker = threading.Thread(target=server.serve_forever, daemon=True)
            worker.start()
            try:
                base = f"http://127.0.0.1:{server.server_port}"

                def post(path, body, cookie=""):
                    request = Request(base + path, data=json.dumps(body).encode("utf-8"),
                                      headers={"Content-Type": "application/json", "Cookie": cookie}, method="POST")
                    with urlopen(request, timeout=10) as response:
                        return json.load(response), response.headers

                with self.assertRaises(HTTPError) as anonymous:
                    urlopen(base + "/api/lesson/transformer", timeout=10)
                self.assertEqual(anonymous.exception.code, 401)
                _, headers = post("/api/auth/register", {"username": "student", "password": "password123", "invite_code": "course"})
                cookie = headers.get("Set-Cookie").split(";", 1)[0]
                for path in ("/transformer-experiment.html", "/transformer-experiment.js", "/transformer-experiment.css"):
                    with urlopen(Request(base + path, headers={"Cookie": cookie}), timeout=10) as response:
                        self.assertEqual(response.status, 200)
                prediction, _ = post("/api/lesson/transformer", {"action": "predict", "prediction": "不确定"}, cookie)
                self.assertEqual(prediction["stage"], 1)
                run, _ = post("/api/lesson/transformer", {"action": "run"}, cookie)
                self.assertEqual(run["stage"], 2)
                self.assertGreater(run["main"]["result"]["attention"]["unmasked"]["pad_attention_mass"], 0)
                with urlopen(Request(base + "/api/lesson/transformer", headers={"Cookie": cookie}), timeout=10) as response:
                    self.assertEqual(json.load(response)["stage"], 2)
            finally:
                server.shutdown()
                server.server_close()
                worker.join(timeout=3)


if __name__ == "__main__":
    unittest.main()
