import unittest
import json
import threading
from http.server import ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from unittest.mock import Mock, patch

from lab import server as app
from lab.auth import AuthStore
from lab.ngram_lesson import FIRST_TEXT, TRANSFER_TEXT, advance_lesson, load_lesson, record_lesson_coach_turn, record_lesson_error


class GuidedNgramLessonTest(unittest.TestCase):
    def test_steps_are_ordered_and_account_scoped(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            user = "student-a"
            self.assertEqual(load_lesson(root, user)["stage"], 0)
            hinted = advance_lesson(root, user, {"action": "hint"})
            self.assertEqual(hinted["hints"]["0"], 1)
            self.assertEqual(load_lesson(root, user)["hints"]["0"], 1)
            with self.assertRaises(ValueError):
                advance_lesson(root, user, {"action": "baseline"})
            advance_lesson(root, user, {"action": "predict", "prediction": "未见组合为零；我想查计数。"})
            self.assertEqual(load_lesson(root, "student-b")["stage"], 0)
            baseline = advance_lesson(root, user, {"action": "baseline"})
            self.assertEqual(baseline["text"], FIRST_TEXT)
            self.assertFalse(baseline["baseline"]["trace"]["smoothing"])
            with self.assertRaises(ValueError):
                advance_lesson(root, user, {"action": "compare", "baseline_index": 3})
            self.assertEqual(load_lesson(root, user)["stage"], 2)
            compared = advance_lesson(root, user, {"action": "compare", "baseline_index": 4})
            self.assertEqual(compared["baseline_observation"]["index"], 4)
            self.assertEqual(compared["baseline"]["trace"]["text"], compared["comparison"]["trace"]["text"])
            self.assertEqual(compared["baseline"]["trace"]["order"], 2)
            self.assertTrue(compared["comparison"]["trace"]["smoothing"])
            with self.assertRaises(ValueError):
                advance_lesson(root, user, {"action": "evidence", "unseen_index": 4,
                                            "seen_index": 3, "probability": 0.5})
            self.assertEqual(load_lesson(root, user)["stage"], 3)
            probability = 1 / (1647 + compared["baseline"]["trace"]["vocabulary_size"])
            evidence = advance_lesson(root, user, {"action": "evidence", "unseen_index": 4,
                                                  "seen_index": 3, "probability": probability})
            self.assertEqual(evidence["evidence"]["unseen"]["count"], 0)
            self.assertGreater(evidence["evidence"]["seen"]["count"], 0)
            advance_lesson(root, user, {"action": "explain", "unseen": "未见组合从零变成了非零概率。",
                                        "seen": "已见组合也受到新分母影响。", "limit": "单句结果不能证明泛化能力。"})
            with self.assertRaises(ValueError):
                advance_lesson(root, user, {"action": "transfer_predict", "text": "🪐",
                                            "prediction": "可能出现零频。"})
            advance_lesson(root, user, {"action": "transfer_predict", "text": TRANSFER_TEXT,
                                        "prediction": "我预测仍会出现零频。"})
            transferred = advance_lesson(root, user, {"action": "transfer_run"})
            self.assertGreater(transferred["transfer"]["before"]["zero_probability_steps"], 0)
            with self.assertRaises(ValueError):
                advance_lesson(root, user, {"action": "finish", "reflection":
                               "我比较了两组结果，但还没有定位新句里的具体位置。这个结论仍有局限。"})
            with self.assertRaisesRegex(ValueError, "下一次研究问题"):
                advance_lesson(root, user, {"action": "finish", "transfer_index": 4,
                                           "reflection": "我比较了两句的真实概率，记录了未见组合和已见组合的变化，也知道单句结果不能证明泛化能力。"})
            self.assertEqual(load_lesson(root, user)["stage"], 7)
            finished = advance_lesson(root, user, {"action": "finish", "reflection":
                                                 "我只改变了平滑开关。第一句的未见组合从零变为非零；已见组合的概率也变化。第二句再次出现零频。单句不能证明泛化能力。",
                                                 "transfer_index": 4,
                                                 "next_question": "平滑对独立验证文本的困惑度有什么影响？",
                                                 "next_change": "只切换 Add-One 平滑开关。",
                                                 "next_controls": "固定训练语料、词表、Bigram 阶数和验证文本。",
                                                 "next_measure": "在未参与训练的多句文本上计算困惑度。"})
            self.assertEqual(finished["stage"], 8)
            self.assertEqual(finished["transfer_observation"]["index"], 4)
            self.assertIn("独立验证", finished["next_test"]["question"])
            self.assertEqual(load_lesson(root, user)["stage"], 8)

    def test_reset_removes_previous_progress(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            advance_lesson(root, "student", {"action": "predict", "prediction": "我想先看计数。"})
            reset = advance_lesson(root, "student", {"action": "reset"})
            self.assertEqual(reset["stage"], 0)
            self.assertNotIn("prediction", reset)

    def test_coach_history_is_account_scoped_and_keeps_current_stage(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            advance_lesson(root, "student-a", {"action": "predict", "prediction": "我要检查计数变化。"})
            record_lesson_coach_turn(root, "student-a", 1, "为什么要先跑基线？", "先看零概率位置。", "model")
            self.assertEqual(load_lesson(root, "student-a")["coach_history"][-1]["feedback"], "先看零概率位置。")
            self.assertNotIn("coach_history", load_lesson(root, "student-b"))
            record_lesson_coach_turn(root, "student-a", 2, "错误步骤", "不应保存。", "rule")
            self.assertEqual(len(load_lesson(root, "student-a")["coach_history"]), 1)

    def test_error_context_uses_verified_selected_position_and_deduplicates(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            advance_lesson(root, "student-a", {"action": "predict", "prediction": "我要先检查计数。"})
            advance_lesson(root, "student-a", {"action": "baseline"})
            for _ in range(2):
                state = record_lesson_error(root, "student-a", "compare", "所选位置不是组合零频",
                                            {"baseline_index": 3})
            event = state["recent_errors"][-1]
            self.assertEqual(event["attempted_positions"]["baseline_index"]["index"], 3)
            self.assertGreater(event["attempted_positions"]["baseline_index"]["count"], 0)
            self.assertEqual(event["count"], 2)
            self.assertNotIn("recent_errors", load_lesson(root, "student-b"))

    def test_lesson_api_requires_login_and_restores_progress(self):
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
                        request("/api/lesson/ngram")
                    self.assertEqual(anonymous.exception.code, 401)
                    with request("/api/auth/register", {"username": "student", "password": "password-123",
                                                         "invite_code": "lesson"}) as response:
                        token = response.headers["Set-Cookie"].split(";", 1)[0].split("=", 1)[1]
                    with request("/experiments.html", token=token) as response:
                        page = response.read()
                        self.assertIn(b"experiment-list", page)
                        self.assertIn(b"learning-route", page)
                        self.assertIn(b"experiments.js?v=6", page)
                    with request("/experiment.html", token=token) as response:
                        self.assertIn(b"ngram-guide.js", response.read())
                    with request("/ngram-guide.html", token=token) as response:
                        self.assertIn(b"experiment-workbench.js", response.read())
                    with request("/api/lesson/ngram", {"action": "predict",
                                                       "prediction": "我想看未见组合的计数。"}, token) as response:
                        self.assertEqual(json.load(response)["stage"], 1)
                    with request("/api/lesson/ngram", token=token) as response:
                        self.assertEqual(json.load(response)["stage"], 1)
                    with request("/api/lesson/ngram", {"action": "baseline"}, token) as response:
                        self.assertEqual(json.load(response)["stage"], 2)
                    with self.assertRaises(HTTPError) as wrong_position:
                        request("/api/lesson/ngram", {"action": "compare", "baseline_index": 3}, token)
                    self.assertEqual(wrong_position.exception.code, 400)
                    with request("/api/lesson/ngram", token=token) as response:
                        saved = json.load(response)
                    self.assertEqual(saved["stage"], 2)
                    self.assertEqual(saved["recent_errors"][-1]["action"], "compare")
                    self.assertIn("组合计数", saved["recent_errors"][-1]["message"])
                    self.assertEqual(saved["recent_errors"][-1]["attempted_positions"]["baseline_index"]["index"], 3)
                    with patch.object(app, "PROVIDER", Mock(configured=False)):
                        with request("/api/lesson/ngram/coach", {"question": "我为什么选错了位置？"}, token) as response:
                            coaching = json.load(response)
                    self.assertEqual(coaching["source"], "rule")
                    self.assertIn("计数", coaching["feedback"])
                    with request("/api/lesson/ngram", token=token) as response:
                        saved = json.load(response)
                    self.assertEqual(saved["coach_history"][-1]["student_text"], "我为什么选错了位置？")
                finally:
                    server.shutdown()
                    server.server_close()
                    thread.join(timeout=10)

    def test_agent_feedback_uses_verified_evidence_without_grading(self):
        state = {"stage": 4, "evidence": {"unseen": {"count": 0, "before": 0, "after": 0.001},
                                           "seen": {"count": 3, "before": 0.3, "after": 0.1}}}
        draft = {"unseen": "未见组合获得概率", "seen": "已见组合概率变化", "limit": "单句不证明泛化"}
        provider = Mock(configured=True)
        provider.complete.return_value = {"content": "请指出已见组合的分母如何变化。"}
        with patch.object(app, "PROVIDER", provider), patch.object(app.AUTH, "consume_agent_request"):
            response = app.ngram_lesson_feedback("student", state, draft)
        self.assertIn("分母", response["feedback"])
        prompt = provider.complete.call_args.args[0][1]["content"]
        self.assertIn('"count": 0', prompt)
        self.assertNotIn("correct", response)

    def test_coach_uses_student_question_and_recent_verified_error(self):
        state = {"stage": 3, "prediction": "我想观察概率变化。",
                 "recent_errors": [{"stage": 3, "action": "evidence", "message": "概率与本次计数不符。"}],
                 "coach_history": [{"stage": 3, "student_text": "我按公式算了", "feedback": "请核对分母", "source": "model"}],
                 "evidence": None}
        provider = Mock(configured=True)
        provider.complete.return_value = {"content": "先看所选位置的分母。你把词表大小加到哪里了？再换一个位置计算。"}
        with patch.object(app, "PROVIDER", provider), patch.object(app.AUTH, "consume_agent_request"):
            response = app.ngram_lesson_feedback("student", state, {"question": "我为什么算不对？"})
        prompt = provider.complete.call_args.args[0][1]["content"]
        self.assertIn("我为什么算不对", prompt)
        self.assertIn("概率与本次计数不符", prompt)
        self.assertIn("请核对分母", prompt)
        self.assertEqual(response["source"], "model")
        with patch.object(app, "PROVIDER", Mock(configured=False)):
            fallback = app.ngram_lesson_feedback("student", state, {"question": "我为什么算不对？"})
        self.assertEqual(fallback["source"], "rule")
        self.assertIn("分母", fallback["feedback"])

    def test_coach_does_not_treat_previous_step_error_as_current(self):
        state = {"stage": 4, "evidence": {"unseen": {"count": 0}, "seen": {"count": 3}},
                 "recent_errors": [{"stage": 3, "action": "evidence", "message": "旧步骤的概率计算错误"}]}
        provider = Mock(configured=True)
        provider.complete.return_value = {"content": "请解释已见组合的分母变化。"}
        with patch.object(app, "PROVIDER", provider), patch.object(app.AUTH, "consume_agent_request"):
            app.ngram_lesson_feedback("student", state, {"question": "现在如何解释分母？"})
        prompt = provider.complete.call_args.args[0][1]["content"]
        self.assertNotIn("旧步骤的概率计算错误", prompt)


if __name__ == "__main__":
    unittest.main()
