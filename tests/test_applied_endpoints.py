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
from lab.agent import AgentProviderError
from lab.applied_lesson import LESSONS
from lab.auth import AuthStore


class AppliedEndpointTest(unittest.TestCase):
    def setUp(self):
        temp = self.enterContext(TemporaryDirectory())
        root = Path(temp)
        auth = AuthStore(root / "accounts.sqlite3", max_users=2, invite_code="course")
        self.enterContext(patch.object(app, "AUTH", auth))
        self.enterContext(patch.object(app, "USER_ROOT", root / "users"))
        self.enterContext(patch.object(app, "PROVIDER", Mock(configured=False)))
        server = ThreadingHTTPServer(("127.0.0.1", 0), app.Handler)
        self.addCleanup(server.server_close)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(server.shutdown)
        self.base = f"http://127.0.0.1:{server.server_port}"
        self.student, self.cookie = self.register("student")
        _, self.other_cookie = self.register("another")

    def register(self, name):
        app.AUTH.register(name, "password-123", "course")
        student, token = app.AUTH.login(name, "password-123")
        return student, "nlp_session=" + token

    def request(self, path, body=None, cookie=None, status=200):
        headers = {"Cookie": cookie} if cookie else {}
        data = None
        if body is not None:
            headers["Content-Type"] = "application/json"
            data = json.dumps(body, ensure_ascii=False).encode("utf-8")
        request = Request(self.base + path, data=data, headers=headers)
        if status >= 400:
            with self.assertRaises(HTTPError) as raised:
                urlopen(request, timeout=15)
            with raised.exception as response:
                self.assertEqual(response.code, status)
                return json.load(response)
        with urlopen(request, timeout=15) as response:
            self.assertEqual(response.status, status)
            return json.load(response) if response.headers.get_content_type() == "application/json" else response.read()

    def test_each_trace_is_authenticated_and_contains_model_evidence(self):
        expected = {"hmm": "viterbi_tags", "text-classifier": "evaluation",
                    "decoder": "generated_tokens", "pcfg": "parses"}
        for model, evidence in expected.items():
            with self.subTest(model=model):
                path = f"/api/{model}/trace"
                logging_path = f"/api/lesson/{model}"
                lesson = LESSONS[model]
                body = {"text": lesson["text"], "settings": lesson["baseline"]}
                self.request(path, body, status=401)
                self.request(logging_path, status=401)
                result = self.request(path, body, self.cookie)
                self.assertEqual(result["model"]["id"], model)
                self.assertEqual(result["trace_version"], 1)
                self.assertTrue(result[evidence])
                self.assertEqual(self.request(logging_path, cookie=self.cookie)["stage"], 0)
                self.request(path, {**body, "settings": []}, self.cookie, status=400)
                self.assertIn(b"/applied-experiment.js", self.request(f"/{model}.html", cookie=self.cookie))
        guide = self.request("/applied-experiment.html?model=hmm", cookie=self.cookie)
        self.assertIn(b"/applied-experiment.js", guide)

    def test_hmm_progress_verification_and_isolation(self):
        path = "/api/lesson/hmm"
        self.request(path, {"action": "baseline"}, self.cookie, status=400)
        self.assertEqual(self.request(path, {"action": "predict", "prediction": "不确定"}, self.cookie)["stage"], 1)
        baseline = self.request(path, {"action": "baseline"}, self.cookie)
        comparison = self.request(path, {"action": "compare"}, self.cookie)
        self.assertEqual(baseline["trace"]["strategy"], "greedy")
        self.assertEqual(comparison["trace"]["strategy"], "viterbi")
        self.assertEqual(baseline["trace"]["tokens"], comparison["trace"]["tokens"])
        self.request(path, {"action": "evidence", "baseline_value": "invalid", "comparison_value": "invalid"},
                     self.cookie, status=400)
        evidence = {"action": "evidence", "baseline_value": baseline["baseline"]["value"],
                    "comparison_value": comparison["comparison"]["value"]}
        self.assertEqual(self.request(path, evidence, self.cookie)["stage"], 4)
        result = self.request(path, {"action": "view", "source": "baseline"}, self.cookie)
        self.assertEqual(result["trace"], baseline["trace"])
        self.assertEqual(self.request(path, cookie=self.other_cookie)["stage"], 0)

    def test_coach_grounding_quota_and_fallback(self):
        path = "/api/lesson/pcfg"
        body = {"question": "怎么找 PP 的父节点？"}
        self.request(path + "/coach", body, status=401)
        self.request(path + "/coach", {"question": ["bad"]}, self.cookie, status=400)
        self.request(path, {"action": "predict", "prediction": "不确定"}, self.cookie)
        baseline = self.request(path, {"action": "baseline"}, self.cookie)
        self.assertEqual(self.request(path + "/coach", body, self.cookie)["source"], "rule")
        provider = Mock(configured=True)
        provider.complete.return_value = {"content": "从介词短语的分割点向上查父节点。"}
        user_id = self.student["id"]
        remaining = app.AUTH.remaining_agent_requests(user_id, app.AGENT_DAILY_LIMIT)
        with patch.object(app, "PROVIDER", provider):
            result = self.request(path + "/coach", body, self.cookie)
        self.assertEqual(result["source"], "model")
        self.assertEqual(app.AUTH.remaining_agent_requests(user_id, app.AGENT_DAILY_LIMIT), remaining - 1)
        messages = provider.complete.call_args.args[0]
        context = json.loads(messages[-1]["content"])
        self.assertEqual(context["runs"]["baseline"]["value"], baseline["baseline"]["value"])
        self.assertNotIn("steps", context["runs"]["baseline"])
        provider.complete.side_effect = AgentProviderError("temporarily unavailable")
        with patch.object(app, "agent_provider", return_value=(provider, True)):
            self.assertEqual(self.request(path + "/coach", body, self.cookie)["source"], "rule")
        self.assertEqual(app.AUTH.remaining_agent_requests(user_id, app.AGENT_DAILY_LIMIT), remaining - 1)

    def test_explainer_coach_uses_server_recomputed_model_evidence(self):
        focus = {"hmm": 1, "text-classifier": 2, "decoder": 1, "pcfg": 4}
        for model, lesson in LESSONS.items():
            with self.subTest(model=model):
                result = self.request(f"/api/lesson/{model}/coach", {
                    "question": "请结合当前步骤解释这条证据。",
                    "text": lesson["text"], "settings": lesson["comparison"],
                    "focus_index": focus[model], "trace": {"forged": True},
                }, self.cookie)
                self.assertEqual(result["source"], "rule")
                self.assertNotEqual(result["evidence"], {"forged": True})
                if model == "hmm":
                    self.assertEqual(result["evidence"]["focus"]["token"], "研究")
                elif model == "text-classifier":
                    self.assertEqual(result["evidence"]["focus"], "留出集评估")
                    self.assertIn("macro_f1", result["evidence"]["evaluation"])
                elif model == "decoder":
                    self.assertEqual(result["evidence"]["focus"]["step"], 2)
                    self.assertIn("未训练", result["evidence"]["training_status"])
                else:
                    self.assertTrue(result["evidence"]["focus"]["span"])

        self.request("/api/lesson/hmm/coach", {
            "question": "解释", "text": LESSONS["hmm"]["text"],
            "settings": LESSONS["hmm"]["baseline"], "focus_index": 99,
        }, self.cookie, status=400)

    def test_explainer_coach_prompt_receives_verified_focus_and_recent_dialog(self):
        provider = Mock(configured=True)
        provider.complete.return_value = {"content": "当前步的 Top-k 候选确实缩小到五个字符。"}
        history = [{"role": "user", "content": "Top-k 是什么？"},
                   {"role": "assistant", "content": "它限制候选集合大小。"}]
        lesson = LESSONS["decoder"]
        trace_input = {"text": lesson["text"], "settings": lesson["comparison"]}
        trace = self.request("/api/decoder/trace", trace_input, self.cookie)
        with patch.object(app, "PROVIDER", provider):
            result = self.request("/api/lesson/decoder/coach", {
                **trace_input, "question": "请解释当前候选。", "focus_index": 1,
                "history": history,
            }, self.cookie)
        self.assertEqual(result["source"], "model")
        self.assertEqual(result["evidence"]["focus"]["step"], 2)
        messages = provider.complete.call_args.args[0]
        context = json.loads(messages[1]["content"])
        self.assertEqual(context["trace"]["focus"]["selected_token"],
                         result["evidence"]["focus"]["selected_token"])
        for index, summary in enumerate(context["trace"]["steps"]):
            step = trace["steps"][index]
            for candidate in summary["candidates"]:
                token_id = trace["vocabulary"].index(candidate["token"])
                self.assertEqual(candidate["logit"], step["next_token_logits"][token_id])
                self.assertEqual(candidate["probability"], step["next_token_probabilities"][token_id])
        self.assertEqual(context["trace"]["focus"]["candidates"], context["trace"]["steps"][1]["candidates"])
        self.assertEqual(context["conversation_history"], history)
        self.assertEqual(context["current_question"], "请解释当前候选。")
        self.assertEqual(len(messages), 2)


if __name__ == "__main__":
    unittest.main()
