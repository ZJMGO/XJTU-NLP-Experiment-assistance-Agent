"""Guided MLM experiment contracts without downloading optional model weights."""
from __future__ import annotations

import json
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from unittest.mock import Mock, patch

from lab import server as app
from lab.auth import AuthStore
from lab.bert import BertUnavailable
from lab.bert_lesson import (MAIN_A, MAIN_B, TRANSFER_A, TRANSFER_B,
                             advance_bert_lesson, load_bert_lesson)
from lab.learning_portfolio import build_learning_portfolio


def fake_trace(text: str, candidate_ids: list[int] | None) -> dict:
    before, after = text.split("[MASK]")
    tokens = ["[CLS]", *before, "[MASK]", *after, "[SEP]"]
    index = len(before) + 1
    if text in (MAIN_A, MAIN_B):
        candidate_id, token = 11, "好"
        probability = 0.7 if text == MAIN_A else 0.2
    else:
        candidate_id, token = 13, "香"
        probability = 0.6 if text == TRANSFER_A else 0.3
    return {"text": text, "tokens": tokens, "mask_index": index,
            "model": {"checkpoint": "fixed-bert"},
            "attention": [[1 / len(tokens)] * len(tokens) for _ in tokens],
            "masked_predictions": [{"id": candidate_id if text in (MAIN_A, TRANSFER_A) else candidate_id + 1,
                                    "token": token if text in (MAIN_A, TRANSFER_A) else "别的词",
                                    "probability": probability}],
            "candidate_probabilities": ([{"id": value, "token": token, "probability": probability}
                                         for value in candidate_ids] if candidate_ids is not None else [])}


class BertLessonTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)

    def advance(self, payload, user="student", runner=fake_trace):
        return advance_bert_lesson(self.root, user, payload, runner)

    def test_prediction_controlled_evidence_transfer_and_report(self):
        self.advance({"action": "predict", "prediction": "我预计同一候选的概率会变化。"})
        run = self.advance({"action": "run"})["main"]
        self.assertEqual(run["tokens_a"][:run["mask_index"]+1], run["tokens_b"][:run["mask_index"]+1])
        self.assertEqual(run["candidate"]["probability_b"], 0.2)
        self.assertEqual(run["top_b"], "别的词")
        with self.assertRaisesRegex(ValueError, "候选 ID"):
            self.advance({"action": "evidence", "mask_index": run["mask_index"],
                          "token_count": run["token_count"], "candidate_id": 12})
        self.advance({"action": "evidence", "mask_index": run["mask_index"],
                      "token_count": run["token_count"], "candidate_id": 11,
                      "probability_a": 0.7, "probability_b": 0.2})
        self.advance({"action": "explain", "observation": "同一候选概率从 0.7 变为 0.2。",
                      "mechanism": "双向编码可读取掩码右侧的不同上下文。",
                      "limit": "这只是一组固定权重前向，不能说明泛化。"})
        self.advance({"action": "transfer_predict", "prediction": "新句可能改变候选的概率。"})
        second = self.advance({"action": "transfer_run"})["transfer"]
        self.assertEqual(second["candidate"]["id"], 13)
        self.advance({"action": "transfer_evidence", "candidate_id": 13,
                      "probability_a": 0.6, "probability_b": 0.3})
        done = self.advance({"action": "finish", "reflection": "两组实验都用同一候选 ID 对照概率；右侧文本变化时概率不同，但不能从单一注意力头推出因果，也没有独立评价集。",
                             "next_question": "不同右侧情境下同一候选概率怎样变化？",
                             "next_change": "只改变右侧一处等长短语",
                             "next_controls": "固定左侧、掩码位置、词元长度和 checkpoint",
                             "next_measure": "记录同一候选在独立句子中的概率差"})
        self.assertEqual(done["stage"], 8)
        self.assertEqual(load_bert_lesson(self.root, "other")["stage"], 0)
        portfolio = build_learning_portfolio(self.root, "student")
        bert_record = next(item for item in portfolio["lessons"] if item["id"] == "bert")
        self.assertEqual(len(bert_record["verified"]), 2)
        self.assertTrue(bert_record["flow_complete"])

    def test_inconsistent_tokenization_rejected_without_advancing(self):
        self.advance({"action": "predict", "prediction": "我预计候选会变化。"})
        def bad_runner(text, ids):
            result = fake_trace(text, ids)
            if text == MAIN_B:
                result["tokens"].insert(-1, "多")
            return result
        with self.assertRaisesRegex(ValueError, "等长输入"):
            self.advance({"action": "run"}, runner=bad_runner)
        self.assertEqual(load_bert_lesson(self.root, "student")["stage"], 1)

    def test_missing_runtime_preserves_prediction_and_endpoint_explains_it(self):
        store = AuthStore(self.root / "auth.sqlite3", max_users=1, invite_code="lesson")
        with patch.object(app, "AUTH", store), patch.object(app, "USER_ROOT", self.root / "users"), \
             patch.object(app, "trace_bert", side_effect=BertUnavailable("请安装 BERT 依赖")):
            server = ThreadingHTTPServer(("127.0.0.1", 0), app.Handler)
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                base = f"http://127.0.0.1:{server.server_port}"
                def post(path, data, cookie=""):
                    request = Request(base + path, data=json.dumps(data).encode(),
                                      headers={"Content-Type": "application/json", "Cookie": cookie}, method="POST")
                    return urlopen(request, timeout=10)
                with post("/api/auth/register", {"username": "student", "password": "password123", "invite_code": "lesson"}) as response:
                    cookie = response.headers["Set-Cookie"].split(";", 1)[0]
                for path in ("/bert-experiment.html", "/bert-experiment.js", "/bert-experiment.css"):
                    with urlopen(Request(base + path, headers={"Cookie": cookie}), timeout=10) as response:
                        self.assertEqual(response.status, 200)
                with post("/api/lesson/bert", {"action": "predict", "prediction": "不确定"}, cookie) as response:
                    self.assertEqual(json.load(response)["stage"], 1)
                with self.assertRaises(HTTPError) as unavailable:
                    post("/api/lesson/bert", {"action": "run"}, cookie)
                self.assertEqual(unavailable.exception.code, 503)
                self.assertIn("BERT 依赖", json.load(unavailable.exception)["error"])
                user, _ = store.login("student", "password123")
                saved = load_bert_lesson(self.root / "users", user["id"])
                self.assertEqual(saved["stage"], 1)
                self.assertIn("BERT 依赖", saved["recent_errors"][-1]["message"])
                portfolio = build_learning_portfolio(self.root / "users", user["id"])
                self.assertEqual(portfolio["formal_progress"]["total"], 9)
                preview = next(item for item in portfolio["lessons"] if item["kind"] == "preview")
                self.assertEqual(preview["student"]["prediction"], "不确定")
                self.assertIn("BERT 依赖", preview["current_step_error"])
                self.assertEqual(preview["verified"], [])
            finally:
                server.shutdown(); server.server_close(); thread.join(timeout=3)


if __name__ == "__main__":
    unittest.main()
