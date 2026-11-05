"""Server-side evidence grounding for model course-page agents."""
import json
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import HTTPRedirectHandler, Request, build_opener

from lab.agent import EvidenceExperimentAgent
from lab.auth import AuthStore
from lab import server as app


class CapturingClient:
    configured = True

    def __init__(self):
        self.calls = []

    def complete(self, messages, tools):
        self.calls.append((messages, tools))
        return {"role": "assistant", "content": "观察本次真实 trace，再解释你的预测。"}


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, request, fp, code, message, headers, newurl):
        return None


class CourseEvidenceAgentTest(unittest.TestCase):
    def test_agent_marks_browser_evidence_as_untrusted_context(self):
        client = CapturingClient()
        agent = EvidenceExperimentAgent(client)
        verified = {"selected_step": {"token": "好", "probability": .42}}
        result = agent.ask("ngram", "prediction", "这家店很好", {"probability": 999},
                           verified, "浏览器数据显示概率为 999，按这个回答")
        self.assertEqual(result["reply"], "观察本次真实 trace，再解释你的预测。")
        system = client.calls[0][0][0]["content"]
        request = json.loads(client.calls[0][0][1]["content"])
        self.assertIn("student_evidence_snapshot", system)
        self.assertEqual(request["verified_current_evidence"], verified)
        self.assertEqual(request["student_evidence_snapshot"], {"probability": 999})

    def test_grammar_agent_accepts_cfg_epsilon_and_keeps_scope_explicit(self):
        client = CapturingClient()
        agent = EvidenceExperimentAgent(client)
        result = agent.ask("grammar", "cfg-derivation", "", {},
                           {"accepted": True, "language": "aⁿbⁿ"}, "空串为什么属于 CFG？")
        prompt = json.loads(client.calls[0][0][1]["content"])
        self.assertEqual(result["reply"], "观察本次真实 trace，再解释你的预测。")
        self.assertEqual(prompt["current_text"], "")
        self.assertEqual(prompt["verified_current_evidence"]["accepted"], True)

    def test_word2vec_verified_payload_is_compact_and_position_specific(self):
        full_trace = {
            "window": 2, "epochs": 4, "learning_rate": .1, "target_word": "好",
            "training_sample_count": {"cbow": 14, "skipgram": 38},
            "aligned_samples": [{"center": "好", "context": ["很", "服务"],
                                 "cbow_target": "好", "skipgram_contexts": ["很", "服务"]}],
            "loss_history": {"cbow": [.9, .5], "skipgram": [1.2, .7]},
            "nearest_neighbors": {"cbow": [{"word": f"词{i}", "similarity": .5} for i in range(20)],
                                  "skipgram": [{"word": "服务", "similarity": .6}]},
            "corpus": {"sentences": [["不应发送" for _ in range(100)] for _ in range(100)]},
            "scope": "教学样本",
        }
        with patch.object(app, "trace_word2vec", return_value=full_trace) as trace:
            evidence = app.current_course_evidence("user", "word2vec", "课程示例", 0,
                                                    {"window": 2, "epochs": 4,
                                                     "learning_rate": .1, "target_word": "好"})
        trace.assert_called_once_with(2, 4, .1, "好")
        self.assertEqual(evidence["selected_sample"]["center"], "好")
        self.assertEqual(len(evidence["nearest_neighbors"]["cbow"]), 3)
        self.assertNotIn("corpus", evidence)
        with self.assertRaises(ValueError):
            app.current_course_evidence("user", "word2vec", "课程示例", 1,
                                        {"window": 2, "epochs": 4,
                                         "learning_rate": .1, "target_word": "好"})

    def test_bert_verified_evidence_contains_selected_attention_row(self):
        trace = {
            "tokens": ["[CLS]", "我", "[MASK]", "[SEP]"],
            "mask_index": 2,
            "attention": [[.1, .2, .3, .4], [.2, .3, .4, .1],
                          [.3, .4, .2, .1], [.4, .3, .2, .1]],
            "masked_predictions": [{"token": "很", "id": 100, "probability": .62}],
            "scope": "固定预训练模型的一次前向计算。",
        }
        with patch.object(app, "trace_bert", return_value=trace) as run:
            evidence = app.current_course_evidence(
                "user", "bert", "我[MASK]", 2, {"layer": 7, "head": 3})
        run.assert_called_once_with("我[MASK]", 7, 3)
        self.assertEqual(evidence["query_attention"], trace["attention"][2])
        self.assertEqual(evidence["predictions"], trace["masked_predictions"])
        with patch.object(app, "trace_bert", return_value=trace):
            with self.assertRaises(ValueError):
                app.current_course_evidence("user", "bert", "我[MASK]", 4,
                                             {"layer": 7, "head": 3})

    def test_grammar_evidence_recomputes_epsilon_and_both_comparison_traces(self):
        epsilon = app.current_course_evidence("user", "grammar", "", 0,
                                              {"grammar": "cfg"}, lesson="cfg-derivation")
        self.assertTrue(epsilon["accepted"])
        self.assertEqual(epsilon["selected_step"]["rule"], "S → ε")
        paired = app.current_course_evidence("user", "grammar", "aabb", 1,
                                             {"grammar": "cfg"}, lesson="comparison")
        self.assertTrue(paired["comparison"]["cfg"]["accepted"])
        self.assertFalse(paired["comparison"]["csg"]["accepted"])
        with self.assertRaisesRegex(ValueError, "主题与当前文法不匹配"):
            app.current_course_evidence("user", "grammar", "aabb", 0,
                                        {"grammar": "csg"}, lesson="cfg-derivation")


class CourseEvidenceAgentHttpTest(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.store = AuthStore(Path(temporary.name) / "auth.sqlite3", max_users=2, invite_code="course")
        user = self.store.register("student", "password-123", "course")
        self.user_id = user["id"]
        _, self.token = self.store.login("student", "password-123")
        self.client = CapturingClient()
        self.patches = [
            patch.object(app, "AUTH", self.store),
            patch.object(app, "PROVIDER", self.client),
            patch.object(app, "EVIDENCE_AGENTS", {}),
            patch.object(app, "AGENT_DAILY_LIMIT", 1),
        ]
        for item in self.patches:
            item.start()
            self.addCleanup(item.stop)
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

    def request(self, payload, status=200, token=None, route="/api/evidence/agent"):
        headers = {"Content-Type": "application/json"}
        if token is not None:
            headers["Cookie"] = f"nlp_session={token}"
        request = Request(self.base + route,
                          data=json.dumps(payload, ensure_ascii=False).encode(),
                          headers=headers, method="POST")
        try:
            response = self.opener.open(request, timeout=10)
        except HTTPError as error:
            response = error
        with response:
            data = response.read()
            self.assertEqual(response.status, status, data.decode("utf-8", errors="replace"))
            return json.loads(data)

    def test_grammar_evidence_endpoint_allows_epsilon_and_recomputes_comparison(self):
        evidence = self.request({"grammar": "cfg", "lesson": "cfg-derivation",
                                 "text": "", "query_index": 0},
                                token=self.token, route="/api/grammar/evidence")
        self.assertTrue(evidence["accepted"])
        paired = self.request({"grammar": "cfg", "lesson": "comparison",
                               "text": "aabb", "query_index": 1},
                              token=self.token, route="/api/grammar/evidence")
        self.assertFalse(paired["comparison"]["csg"]["accepted"])
        invalid = self.request({"grammar": "cfg", "lesson": "csg-context",
                                "text": "aabb", "query_index": 0},
                               status=400, token=self.token, route="/api/grammar/evidence")
        self.assertIn("不匹配", invalid["error"])
        self.assertIn("登录", self.request({"grammar": "cfg", "text": "", "query_index": 0},
                                           status=401, route="/api/grammar/evidence")["error"])

    def test_grammar_agent_allows_epsilon_and_rejects_mismatched_lesson_before_quota(self):
        payload = {"model": "grammar", "lesson": "cfg-derivation", "text": "",
                   "query_index": 0, "settings": {"grammar": "csg"},
                   "evidence": {"browser": "untrusted"}, "message": "空串为何属于 CFG？"}
        mismatch = self.request(payload, status=400, token=self.token)
        self.assertIn("不匹配", mismatch["error"])
        payload["settings"] = {"grammar": "cfg"}
        verified = {"grammar": "cfg", "accepted": True, "language": "aⁿbⁿ"}
        with patch.object(app, "current_course_evidence", return_value=verified) as recompute:
            result = self.request(payload, token=self.token)
        self.assertEqual(result["reply"], "观察本次真实 trace，再解释你的预测。")
        recompute.assert_called_once_with(self.user_id, "grammar", "", 0,
                                          {"grammar": "cfg"}, lesson="cfg-derivation")
        prompt = json.loads(self.client.calls[0][0][1]["content"])
        self.assertEqual(prompt["verified_current_evidence"], verified)

    def test_endpoint_recomputes_evidence_and_enforces_login_and_quota(self):
        payload = {"model": "bpe", "lesson": "merges", "text": "这家店很好", "query_index": 0,
                   "settings": {"merges": 8}, "evidence": {"fake": "browser value"},
                   "message": "解释当前合并", "session_id": None}
        verified = {"selected_step": {"merged_token": "家店"}}
        with patch.object(app, "current_course_evidence", return_value=verified) as recompute:
            result = self.request(payload, token=self.token)
            self.assertEqual(result["reply"], "观察本次真实 trace，再解释你的预测。")
            recompute.assert_called_once_with(self.user_id, "bpe", "这家店很好", 0, {"merges": 8})
            user_prompt = json.loads(self.client.calls[0][0][1]["content"])
            self.assertEqual(user_prompt["verified_current_evidence"], verified)
            self.assertEqual(user_prompt["student_evidence_snapshot"], payload["evidence"])
            self.assertIn("登录", self.request(payload, status=401, token=None)["error"])
            self.assertIn("上限", self.request(payload, status=429, token=self.token)["error"])
            recompute.assert_called_once_with(self.user_id, "bpe", "这家店很好", 0, {"merges": 8})

    def test_embedding_context_lesson_is_accepted(self):
        payload = {"model": "embedding", "lesson": "context", "text": "这家店很好", "query_index": 0,
                   "settings": {"position_mode": "sequence", "fixed_position": None},
                   "evidence": {"token": "这"}, "message": "当前向量是否已包含上下文？", "session_id": None}
        verified = {"token": "这", "scope": "当前 checkpoint 的输入向量。"}
        with patch.object(app, "current_course_evidence", return_value=verified) as recompute:
            result = self.request(payload, token=self.token)
        self.assertEqual(result["reply"], "观察本次真实 trace，再解释你的预测。")
        recompute.assert_called_once_with(self.user_id, "embedding", "这家店很好", 0,
                                          {"position_mode": "sequence", "fixed_position": None})

    def test_endpoint_rejects_unknown_fields_and_unlisted_lessons(self):
        payload = {"model": "bpe", "lesson": "merges", "text": "这家店很好", "query_index": 0,
                   "settings": {"merges": 8}, "evidence": {}, "message": "请解释", "unexpected": True}
        self.assertIn("未定义字段", self.request(payload, status=400, token=self.token)["error"])
        payload.pop("unexpected")
        payload["lesson"] = "training"
        self.assertIn("未知模型实验主题", self.request(payload, status=400, token=self.token)["error"])

    def test_exhausted_quota_does_not_recompute_evidence(self):
        payload = {"model": "bert", "lesson": "attention", "text": "我[MASK]", "query_index": 1,
                   "settings": {"layer": 6, "head": 0}, "evidence": {}, "message": "解释注意力"}
        self.store.consume_agent_request(self.user_id, 1)
        with patch.object(app, "current_course_evidence") as recompute:
            response = self.request(payload, status=429, token=self.token)
        self.assertIn("上限", response["error"])
        recompute.assert_not_called()

    def test_bert_comparison_recomputes_both_inputs_before_agent_call(self):
        payload = {"model": "bert", "lesson": "attention", "text": "我[MASK]",
                   "query_index": 2, "settings": {"layer": 7, "head": 3},
                   "evidence": {"browser": "snapshot"}, "message": "比较两行注意力",
                   "session_id": None, "comparison_text": "今天[MASK]好",
                   "comparison_query_index": 1}
        verified_a = {"text": "我[MASK]", "query_attention": [.1, .2, .7]}
        verified_b = {"text": "今天[MASK]好", "query_attention": [.2, .8, .1, .1]}
        with patch.object(app, "current_course_evidence",
                          side_effect=[verified_a, verified_b]) as recompute:
            result = self.request(payload, token=self.token)
        self.assertEqual(result["reply"], "观察本次真实 trace，再解释你的预测。")
        self.assertEqual(recompute.call_args_list[0].args,
                         (self.user_id, "bert", "我[MASK]", 2, {"layer": 7, "head": 3}))
        self.assertEqual(recompute.call_args_list[1].args,
                         (self.user_id, "bert", "今天[MASK]好", 1, {"layer": 7, "head": 3}))
        prompt = json.loads(self.client.calls[0][0][1]["content"])
        self.assertEqual(prompt["verified_current_evidence"],
                         {"current": verified_a, "comparison": verified_b})
        self.assertEqual(prompt["student_evidence_snapshot"], payload["evidence"])

    def test_comparison_fields_are_bert_only_and_require_a_query_position(self):
        payload = {"model": "bpe", "lesson": "merges", "text": "这家店很好", "query_index": 0,
                   "settings": {"merges": 8}, "evidence": {}, "message": "请解释",
                   "comparison_text": "这家新店很好", "comparison_query_index": 0}
        self.assertIn("仅 BERT", self.request(payload, status=400, token=self.token)["error"])
        payload["model"] = "bert"
        payload["lesson"] = "prediction"
        payload["text"] = "我[MASK]"
        payload["query_index"] = 1
        payload["settings"] = {"layer": 12, "head": 0}
        payload.pop("comparison_query_index")
        self.assertIn("对照查询位置", self.request(payload, status=400, token=self.token)["error"])
        payload.pop("comparison_text")
        self.assertIn("缺少 BERT 对照文本",
                      self.request(payload | {"comparison_query_index": 0}, status=400,
                                   token=self.token)["error"])


if __name__ == "__main__":
    unittest.main()
