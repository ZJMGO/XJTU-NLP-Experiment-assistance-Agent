import json
import math
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from unittest.mock import patch

from lab import server as app
from lab.applied_lesson import advance_lesson as advance_applied_lesson
from lab.auth import AuthStore
from lab.learning_portfolio import build_learning_portfolio
from lab.ngram_lesson import advance_lesson
from lab.bpe_lesson import advance_bpe_lesson


class LearningPortfolioTest(unittest.TestCase):
    def test_ngram_null_from_zero_probability_is_infinite_but_missing_fields_stay_unrecorded(self):
        cases = (
            ({"zero_probability_steps": 2, "perplexity": None}, "∞ → 120.5"),
            ({"zero_probability_steps": 2, "perplexity": math.inf}, "∞ → 120.5"),
            ({"zero_probability_steps": 2}, "未记录 → 120.5"),
            ({"zero_probability_steps": 0, "perplexity": None}, "未记录 → 120.5"),
            ({}, "未记录 → 120.5"),
        )
        with TemporaryDirectory() as temporary:
            root = Path(temporary)
            (root / "student").mkdir()
            for before, expected in cases:
                with self.subTest(before=before):
                    (root / "student" / "ngram_lesson.json").write_text(json.dumps({
                        "stage": 3, "prediction": "对照概率可能变化", "text": "测试句子",
                        "baseline": {"trace": before or {"legacy": True}},
                        "comparison": {"trace": {"zero_probability_steps": 0, "perplexity": 120.5}},
                    }), encoding="utf-8")
                    record = build_learning_portfolio(root, "student")["lessons"][0]
                    self.assertTrue(record["available"])
                    self.assertEqual(record["verified"][1]["value"], expected)
                    self.assertNotIn("None", json.dumps(record["verified"]))

    def test_portfolio_separates_verified_values_from_student_text(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            user_dir = root / "student-a"
            user_dir.mkdir()
            (user_dir / "ngram_lesson.json").write_text(json.dumps({
                "stage": 4, "stage_name": "解释", "prediction": "我猜会改变。", "text": "这家店很好。",
                "baseline": {"trace": {"zero_probability_steps": 2, "perplexity": math.inf}},
                "comparison": {"trace": {"zero_probability_steps": 0, "perplexity": 120.5}},
                "evidence": {"unseen": {"context": ["这"], "token": "家", "count": 0,
                                         "context_count": 3, "before": 0, "after": 0.01}},
                "explanation": {"unseen": "这是我自己的推断"},
            }, ensure_ascii=False), encoding="utf-8")
            portfolio = build_learning_portfolio(root, "student-a")
            ngram = portfolio["lessons"][0]
            self.assertEqual(ngram["student"]["explanation"]["unseen"], "这是我自己的推断")
            self.assertNotIn("这是我自己的推断", json.dumps(ngram["verified"], ensure_ascii=False))
            self.assertIn("∞", json.dumps(ngram["verified"], ensure_ascii=False))
            json.dumps(portfolio, ensure_ascii=False, allow_nan=False)
            self.assertIsNone(build_learning_portfolio(root, "student-b")["lessons"][0]["student"]["prediction"])

    def test_next_step_uses_saved_stage_and_current_error_without_grading_text(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            user_dir = root / "student"
            user_dir.mkdir()
            (user_dir / "transformer_lesson.json").write_text(json.dumps({
                "stage": 2, "stage_name": "引用注意力与预测证据",
                "recent_errors": [
                    {"stage": 1, "message": "旧步骤错误"},
                    {"stage": 2, "message": "PAD 列数值不符"},
                ],
                "prediction": "类别一定改变",
                "main": {"checkpoint_digest": "fixture-checkpoint", "result": {
                    "input": {"valid_token_count": 5},
                    "attention": {"masked": {"pad_attention_mass": 0},
                                  "unmasked": {"pad_attention_mass": .25}},
                    "prediction": {"masked": {"label": "正向"}, "unmasked": {"label": "正向"}},
                }},
            }, ensure_ascii=False), encoding="utf-8")
            lesson = next(item for item in build_learning_portfolio(root, "student")["lessons"]
                          if item["id"] == "transformer")
            self.assertEqual(lesson["next_step"]["basis"], "program_error")
            self.assertIn("PAD 键列", lesson["next_step"]["instruction"])
            self.assertEqual(lesson["current_step_error"], "PAD 列数值不符")
            self.assertNotIn("类别一定改变", lesson["next_step"]["instruction"])
            untouched = next(item for item in build_learning_portfolio(root, "student")["lessons"]
                             if item["id"] == "bpe")
            self.assertEqual(untouched["next_step"]["basis"], "saved_stage")
            self.assertIn("预测", untouched["next_step"]["instruction"])

    def test_older_completed_record_without_next_plan_remains_readable(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            user_dir = root / "student"
            user_dir.mkdir()
            (user_dir / "ngram_lesson.json").write_text(
                json.dumps({"stage": 8, "stage_name": "已完成", "reflection": "旧版记录，没有下一次计划。"}, ensure_ascii=False),
                encoding="utf-8")
            record = build_learning_portfolio(root, "student")["lessons"][0]
            self.assertTrue(record["flow_complete"])
            self.assertIsNone(record["student"]["next_test"])

    def test_applied_courses_count_in_progress_and_keep_verified_runs_separate(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)

            def apply(action, **fields):
                return advance_applied_lesson(root, "student", "decoder", {"action": action, **fields})

            apply("predict", prediction="首步候选会变多。")
            baseline = apply("baseline")["baseline"]
            comparison = apply("compare")["comparison"]
            apply("evidence", baseline_value=1, comparison_value=5)
            explanation = "首步 logits 相同，候选筛选范围因此由配置决定。"
            apply("explain", explanation=explanation)
            apply("transfer_predict", prediction="不确定")
            apply("transfer_run")
            report = "我从两次对照读到了候选数量由一个增加到五个。"
            limitations = "固定教学参数，不能评价生成质量。"
            apply("report", report=report, limitations=limitations)

            portfolio = build_learning_portfolio(root, "student")
            self.assertEqual([item["id"] for item in portfolio["lessons"][-4:]],
                             ["hmm", "text-classifier", "decoder", "pcfg"])
            self.assertEqual(len(portfolio["lessons"]), 9)
            self.assertEqual(portfolio["completed_flows"], 1)
            record = portfolio["lessons"][-2]
            self.assertTrue(record["flow_complete"])
            self.assertEqual(record["student"]["explanation"], explanation)
            self.assertEqual(record["student"]["reflection"], report)
            self.assertEqual(record["student"]["limitations"], limitations)
            self.assertEqual(record["student"]["transfer_prediction"], "不确定")
            self.assertEqual(len(record["verified"]), 2)
            self.assertIn(f"1 → 5（运行 {baseline['run_id']} → {comparison['run_id']}）",
                          record["verified"][0]["value"])
            self.assertEqual(build_learning_portfolio(root, "other")["lessons"][-2]["stage"], 0)

    def test_portfolio_page_and_api_require_login_and_isolate_accounts(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            store = AuthStore(root / "auth.sqlite3", max_users=2, invite_code="lesson")
            with patch.object(app, "AUTH", store), patch.object(app, "USER_ROOT", root / "users"):
                server = ThreadingHTTPServer(("127.0.0.1", 0), app.Handler)
                thread = threading.Thread(target=server.serve_forever, daemon=True)
                thread.start()
                try:
                    base = f"http://127.0.0.1:{server.server_port}"

                    def request(path, data=None, token=None):
                        headers = {"Content-Type": "application/json"}
                        if token:
                            headers["Cookie"] = f"nlp_session={token}"
                        body = json.dumps(data).encode() if data is not None else None
                        return urlopen(Request(base + path, data=body, headers=headers,
                                               method="POST" if body is not None else "GET"), timeout=15)

                    with self.assertRaises(HTTPError) as anonymous:
                        request("/api/lesson/portfolio")
                    self.assertEqual(anonymous.exception.code, 401)
                    tokens = []
                    for name in ("student_a", "student_b"):
                        with request("/api/auth/register", {"username": name, "password": "password-123",
                                                             "invite_code": "lesson"}) as response:
                            tokens.append(response.headers["Set-Cookie"].split(";", 1)[0].split("=", 1)[1])
                    with request("/api/lesson/ngram", {"action": "predict", "prediction": "我只想先看计数变化。"}, tokens[0]):
                        pass
                    with request("/api/lesson/bpe", {"action": "predict", "prediction": "我猜长度会缩短。"}, tokens[0]):
                        pass
                    with request("/portfolio.html", token=tokens[0]) as response:
                        self.assertIn(b"portfolio.js", response.read())
                    with request("/api/lesson/portfolio", token=tokens[0]) as response:
                        first = json.load(response)
                    with request("/api/lesson/portfolio", token=tokens[1]) as response:
                        second = json.load(response)
                    self.assertEqual(first["lessons"][0]["student"]["prediction"], "我只想先看计数变化。")
                    self.assertIsNone(second["lessons"][0]["student"]["prediction"])
                    self.assertEqual(first["lessons"][1]["stage"], 1)
                    self.assertEqual(second["lessons"][1]["stage"], 0)
                finally:
                    server.shutdown()
                    server.server_close()
                    thread.join(timeout=10)


if __name__ == "__main__":
    unittest.main()
