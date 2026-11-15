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
from lab.ngram_lesson import advance_lesson
from lab.bpe_lesson import advance_bpe_lesson
from lab.guided_coach import guided_lesson_feedback
from lab.word2vec_lesson import (advance_word2vec_lesson, load_word2vec_lesson,
                                 record_word2vec_lesson_error, record_word2vec_coach_turn)
from lab.recurrent_lesson import (advance_recurrent_lesson, load_recurrent_lesson,
                                  record_recurrent_lesson_error, record_recurrent_coach_turn)
from lab.transformer_lesson import advance_transformer_lesson


class GuidedCoachTest(unittest.TestCase):
    def test_guided_coach_uses_selected_personal_provider(self):
        provider = Mock(configured=True)
        provider.complete.return_value = {"content": "请先核对同一候选的概率。"}
        with patch.object(app, "agent_provider", return_value=(provider, True)), \
             patch.object(app, "consume_agent_request") as consume:
            result = app.guided_feedback_for_user(
                "student", "bert", {"stage": 0}, {"question": "先看什么证据？"})
        self.assertEqual(result["source"], "model")
        provider.complete.assert_called_once()
        consume.assert_called_once_with("student", True)

    def test_ngram_and_bpe_final_plan_drafts_get_specific_questions(self):
        with patch.object(app, "PROVIDER", Mock(configured=False)):
            ngram = app.ngram_lesson_feedback("student", {"stage": 7},
                {"next_question": "平滑在独立验证集上有什么效果？"})
            bpe = app.bpe_lesson_feedback("student", {"stage": 7},
                {"next_measure": "用独立测试集的分类指标检验。"})
        self.assertIn("独立文本", ngram["feedback"])
        self.assertIn("独立任务", bpe["feedback"])

    def test_authenticated_routes_record_error_and_return_coaching(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            store = AuthStore(root / "auth.sqlite3", max_users=2, invite_code="lesson")
            with patch.object(app, "AUTH", store), patch.object(app, "USER_ROOT", root / "users"), patch.object(app, "PROVIDER", Mock(configured=False)):
                server = ThreadingHTTPServer(("127.0.0.1", 0), app.Handler)
                thread = threading.Thread(target=server.serve_forever, daemon=True)
                thread.start()
                try:
                    base = f"http://127.0.0.1:{server.server_port}"

                    def post(path, data, token=None):
                        headers = {"Content-Type": "application/json"}
                        if token:
                            headers["Cookie"] = f"nlp_session={token}"
                        request = Request(base + path, data=json.dumps(data).encode(), headers=headers, method="POST")
                        with urlopen(request, timeout=10) as response:
                            return json.load(response), response.headers

                    with self.assertRaises(HTTPError) as anonymous:
                        post("/api/lesson/word2vec/coach", {"question": "哪里看？"})
                    self.assertEqual(anonymous.exception.code, 401)
                    _, headers = post("/api/auth/register", {"username": "student", "password": "password123", "invite_code": "lesson"})
                    token = headers.get("Set-Cookie").split("nlp_session=", 1)[1].split(";", 1)[0]
                    for kind in ("word2vec", "recurrent", "transformer", "bert"):
                        with self.assertRaises(HTTPError) as wrong:
                            post(f"/api/lesson/{kind}", {"action": "baseline"}, token)
                        self.assertEqual(wrong.exception.code, 400)
                        answer, _ = post(f"/api/lesson/{kind}/coach", {"question": "我应该先观察哪里？"}, token)
                        self.assertEqual(answer["source"], "rule")
                        self.assertIn("当前步骤", answer["status"])
                finally:
                    server.shutdown()
                    server.server_close()
                    thread.join(timeout=3)

    def test_uncertainty_is_a_valid_prediction_in_all_five_lessons(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            self.assertEqual(advance_lesson(root, "a", {"action": "predict", "prediction": "不确定"})["prediction"], "不确定")
            self.assertEqual(advance_bpe_lesson(root, "a", {"action": "predict", "prediction": "不确定"})["prediction"], "不确定")
            self.assertEqual(advance_word2vec_lesson(root, "a", {"action": "predict", "prediction": "不确定"})["prediction"], "不确定")
            self.assertEqual(advance_recurrent_lesson(root, "a", {"action": "predict", "prediction": "不确定"})["prediction"], "不确定")
            self.assertEqual(advance_transformer_lesson(root, "a", {"action": "predict", "prediction": "不确定"},
                None, None, None)["prediction"], "不确定")

    def test_errors_and_coach_turns_are_scoped_and_bounded(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            record_word2vec_lesson_error(root, "a", "baseline_evidence", "计数不符", {"context_count": 2})
            record_word2vec_lesson_error(root, "a", "baseline_evidence", "计数不符", {"context_count": 2})
            self.assertEqual(load_word2vec_lesson(root, "a")["recent_errors"][0]["count"], 2)
            self.assertNotIn("recent_errors", load_word2vec_lesson(root, "b"))
            record_recurrent_lesson_error(root, "a", "rnn_evidence", "位置错误", {"first_index": 2})
            record_recurrent_coach_turn(root, "a", 0, "哪里错了", "先核对输入位置", "rule")
            self.assertEqual(load_recurrent_lesson(root, "a")["coach_history"][0]["source"], "rule")
            self.assertNotIn("coach_history", load_recurrent_lesson(root, "b"))

    def test_fallback_uses_current_error_and_model_receives_verified_evidence(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            state = advance_word2vec_lesson(root, "a", {"action": "predict", "prediction": "不确定"})
            record_word2vec_lesson_error(root, "a", "baseline", "请先核对窗口", {})
            state = load_word2vec_lesson(root, "a")
            provider = Mock(configured=False)
            auth = Mock()
            result = guided_lesson_feedback("a", "word2vec", state, {"question": "这一步我该看什么？"}, provider, auth, 10)
            self.assertIn("请先核对窗口", result["feedback"])
            self.assertEqual(result["source"], "rule")
            auth.consume_agent_request.assert_not_called()

            state["baseline"] = {"window": 1, "training_sample_count": {"cbow": 10, "skipgram": 20},
                                 "aligned_samples": [{"sentence_index": state["preview"]["sentence_index"],
                                                       "center_index": state["preview"]["center_index"],
                                                       "center": state["preview"]["center"], "context": ["词"]}]}
            provider = Mock(configured=True)
            provider.complete.return_value = {"content": "先看这个位置的上下文数量，再核对全语料样本数。"}
            result = guided_lesson_feedback("a", "word2vec", state, {"question": "为什么总数变化？"}, provider, auth, 10)
            self.assertEqual(result["source"], "model")
            self.assertIn('"skipgram": 20', provider.complete.call_args.args[0][1]["content"])

    def test_final_stage_coach_uses_experiment_plan_draft(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            provider = Mock(configured=False)
            auth = Mock()
            word_state = load_word2vec_lesson(root, "a")
            word_state["stage"] = 8
            answer = guided_lesson_feedback("a", "word2vec", word_state,
                                            {"next_change": "只改变窗口半径"}, provider, auth, 10)
            self.assertIn("独立于训练语料", answer["feedback"])
            recurrent_state = load_recurrent_lesson(root, "a")
            recurrent_state["stage"] = 9
            answer = guided_lesson_feedback("a", "recurrent", recurrent_state,
                                            {"next_controls": "固定同一份权重"}, provider, auth, 10)
            self.assertIn("同一份权重", answer["feedback"])


if __name__ == "__main__":
    unittest.main()
