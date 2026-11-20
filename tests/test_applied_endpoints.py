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


if __name__ == "__main__":
    unittest.main()
