import json
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from unittest.mock import Mock, patch

from lab import server as app
from lab.auth import AuthStore
from lab.bpe_lesson import (FIRST_TEXT, advance_bpe_lesson, load_bpe_lesson,
                            record_bpe_coach_turn, record_bpe_lesson_error)


class BpeCourseLessonTest(unittest.TestCase):
    def test_evidence_checked_flow_and_account_scope(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            user = "student-a"
            self.assertEqual(load_bpe_lesson(root, user)["stage"], 0)
            with self.assertRaises(ValueError):
                advance_bpe_lesson(root, user, {"action": "baseline"})
            advance_bpe_lesson(root, user, {"action": "predict", "prediction": "规则增加可能让原句更短，我要检查命中次数。"})
            self.assertEqual(load_bpe_lesson(root, "student-b")["stage"], 0)
            baseline = advance_bpe_lesson(root, user, {"action": "baseline"})
            self.assertEqual(baseline["text"], FIRST_TEXT)
            self.assertEqual(baseline["baseline"]["merges"], 2)
            compared = advance_bpe_lesson(root, user, {"action": "compare"})
            self.assertEqual(compared["comparison"]["merges"], 6)
            self.assertEqual(compared["baseline"]["initial_tokens"], compared["comparison"]["initial_tokens"])
            new_applied = [r for r in compared["comparison"]["applied_merges"] if r["rank"] > 2]
            new_skipped = [r for r in compared["comparison"]["skipped_merges"] if r["rank"] > 2]
            self.assertTrue(new_applied)
            self.assertTrue(new_skipped)
            with self.assertRaises(ValueError):
                advance_bpe_lesson(root, user, {"action": "evidence", "hit_rank": new_skipped[0]["rank"],
                                                "skip_rank": new_applied[0]["rank"]})
            self.assertEqual(load_bpe_lesson(root, user)["stage"], 3)
            for _ in range(2):
                recorded = record_bpe_lesson_error(root, user, "evidence", "规则状态不匹配",
                                                   {"hit_rank": new_skipped[0]["rank"], "prediction": "不应存储"})
            self.assertEqual(recorded["recent_errors"][-1]["count"], 2)
            self.assertEqual(recorded["recent_errors"][-1]["hit_rank"], new_skipped[0]["rank"])
            self.assertNotIn("prediction", recorded["recent_errors"][-1])
            self.assertNotIn("recent_errors", load_bpe_lesson(root, "student-b"))
            evidence = advance_bpe_lesson(root, user, {"action": "evidence", "hit_rank": new_applied[0]["rank"],
                                                       "skip_rank": new_skipped[0]["rank"]})["evidence"]
            self.assertGreater(evidence["hit"]["replacement_count"], 0)
            self.assertEqual(evidence["skipped"]["input_count"], 0)
            advance_bpe_lesson(root, user, {"action": "explain", "observation": "原句在新规则下长度减少了。",
                                            "reason": "一条新增规则在句中出现，另一条没有出现。",
                                            "limit": "更短不能证明下游效果更好。"})
            advance_bpe_lesson(root, user, {"action": "transfer_predict", "text": "外观好看但电池不耐用",
                                            "prediction": "我预测新句中的新增规则可能都不会命中。"})
            transferred = advance_bpe_lesson(root, user, {"action": "transfer_run"})
            self.assertEqual(transferred["transfer"]["baseline"]["final_sequence_length"],
                             transferred["transfer"]["comparison"]["final_sequence_length"])
            with self.assertRaises(ValueError):
                advance_bpe_lesson(root, user, {"action": "finish", "transfer_rank": 999,
                                                "reflection": "我比较了原句和新句的变化，也检查了训练规则是否真正命中输入，但不能推广到所有句子。"})
            with self.assertRaisesRegex(ValueError, "下一次研究问题"):
                advance_bpe_lesson(root, user, {"action": "finish", "transfer_rank": 4,
                                                "reflection": "我比较了原句和新句的变化，也检查了训练规则是否真正命中输入，但不能推广到所有句子。"})
            self.assertEqual(load_bpe_lesson(root, user)["stage"], 7)
            finished = advance_bpe_lesson(root, user, {"action": "finish", "transfer_rank": 4,
                "reflection": "原句增加规则后长度减少，是因为新增规则在该输入中命中并替换。新句中相同规则没有命中，所以长度没有变化。两句的观察不能证明语义质量或下游表现。",
                "next_question": "规则数量变化是否影响独立下游任务表现？",
                "next_change": "只改变 BPE 合并规则上限。",
                "next_controls": "固定训练语料、模型结构、训练设置与测试集。",
                "next_measure": "使用独立测试集的分类 Macro-F1 与分词长度。"})
            self.assertEqual(finished["stage"], 8)
            self.assertEqual(finished["transfer_evidence"]["status"], "跳过")
            self.assertIn("Macro-F1", finished["next_test"]["measure"])
            self.assertEqual(load_bpe_lesson(root, user)["stage"], 8)

    def test_coach_history_is_account_scoped_and_stays_on_its_stage(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            advance_bpe_lesson(root, "student-a", {"action": "predict", "prediction": "我会检查原句里的规则命中。"})
            record_bpe_coach_turn(root, "student-a", 1, "为什么要跑基线？", "先看规则是否命中。", "rule")
            self.assertEqual(load_bpe_lesson(root, "student-a")["coach_history"][-1]["stage"], 1)
            self.assertNotIn("coach_history", load_bpe_lesson(root, "student-b"))
            record_bpe_coach_turn(root, "student-a", 2, "旧步骤", "不保存", "rule")
            self.assertEqual(len(load_bpe_lesson(root, "student-a")["coach_history"]), 1)

    def test_page_and_api_require_login_and_restore_progress(self):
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
                        payload = json.dumps(data).encode() if data is not None else None
                        return urlopen(Request(base + path, data=payload, headers=headers,
                                               method="POST" if data is not None else "GET"), timeout=15)

                    with self.assertRaises(HTTPError) as anonymous:
                        request("/api/lesson/bpe")
                    self.assertEqual(anonymous.exception.code, 401)
                    with request("/api/auth/register", {"username": "student", "password": "password-123",
                                                         "invite_code": "lesson"}) as response:
                        token = response.headers["Set-Cookie"].split(";", 1)[0].split("=", 1)[1]
                    with request("/bpe-experiment.html", token=token) as response:
                        page = response.read()
                        self.assertIn(b"bpe-experiment.js", page)
                        self.assertIn(b"bpe-prep-check", page)
                    for asset in ("/bpe-experiment.js", "/bpe-experiment.css", "/experiment-visual-refresh.css"):
                        with request(asset, token=token) as response:
                            self.assertEqual(response.status, 200)
                            self.assertTrue(response.read())
                    with request("/api/lesson/bpe", {"action": "predict",
                        "prediction": "我想检查规则增多后是否真的在原句中命中。"}, token) as response:
                        self.assertEqual(json.load(response)["stage"], 1)
                    with request("/api/lesson/bpe", token=token) as response:
                        self.assertEqual(json.load(response)["stage"], 1)
                    with request("/api/lesson/bpe", {"action": "baseline"}, token) as response:
                        self.assertEqual(json.load(response)["stage"], 2)
                    with self.assertRaises(HTTPError) as invalid:
                        request("/api/lesson/bpe", {"action": "evidence", "hit_rank": 3}, token)
                    self.assertEqual(invalid.exception.code, 400)
                    with request("/api/lesson/bpe", token=token) as response:
                        saved = json.load(response)
                    self.assertEqual(saved["recent_errors"][-1]["action"], "evidence")
                    with patch.object(app, "PROVIDER", Mock(configured=False)):
                        with request("/api/lesson/bpe/coach", {"question": "为什么要先跑基线？"}, token) as response:
                            coaching = json.load(response)
                    self.assertEqual(coaching["source"], "rule")
                    self.assertIn("规则", coaching["feedback"])
                    with request("/api/lesson/bpe", token=token) as response:
                        self.assertEqual(json.load(response)["coach_history"][-1]["stage"], 2)
                finally:
                    server.shutdown()
                    server.server_close()
                    thread.join(timeout=10)


if __name__ == "__main__":
    unittest.main()
