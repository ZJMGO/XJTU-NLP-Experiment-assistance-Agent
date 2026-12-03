import io
import json
import unittest
from unittest.mock import Mock, patch

from lab import server as app
from lab.auth import AuthError


class PageMentorTest(unittest.TestCase):
    def setUp(self):
        self.user = {"id": "learner", "role": "student"}
        self.provider = Mock(configured=True)
        self.provider.complete.return_value = {"content": "  观察共现次数。  "}
        self.start_patch(patch.object(app, "PROVIDER", self.provider))
        self.start_patch(patch.object(app, "BYOK_PROVIDERS", {}))
        self.charge = self.start_patch(patch.object(app.AUTH, "consume_agent_request"))

    def start_patch(self, patcher):
        self.addCleanup(patcher.stop)
        return patcher.start()

    def post(self, page="/model-lab.html?topic=glove", *, user=True, headers=None, **fields):
        payload = {"page": page, "message": "如何理解这个结果？", **fields}
        body = json.dumps(payload, ensure_ascii=False).encode()
        handler = object.__new__(app.Handler)
        handler.path = "/api/page-mentor"
        handler.headers = {"Content-Length": str(len(body)), "Host": "localhost", **(headers or {})}
        handler.rfile = io.BytesIO(body)
        handler.current_user = Mock(return_value=self.user if user is True else user)
        handler.respond = Mock()
        handler.do_POST()
        return handler.respond.call_args.args

    def context(self):
        messages, tools = self.provider.complete.call_args.args
        self.assertEqual(tools, [])
        self.assertEqual([m["role"] for m in messages], ["system", "user"])
        return json.loads(messages[1]["content"])

    def test_each_model_lab_is_distinguishable_to_the_provider(self):
        for topic in sorted(app.MODEL_LABS):
            with self.subTest(topic=topic):
                status, result = self.post(f"/model-lab.html?topic={topic}")
                self.assertEqual(status, 200)
                self.assertEqual(result, {"reply": "观察共现次数。", "source": "model"})
                self.assertEqual(self.context()["page"], {"path": "/model-lab.html", "topic": topic})

    def test_followup_uses_new_visible_values_and_only_model_query_parameters(self):
        history = [{"role": "user", "content": "窗口 1 时呢？"}, {"role": "assistant", "content": "试着增大窗口。"}]
        status, _ = self.post("/model-lab.html?topic=glove&return=private#selection",
                              title="GloVe", evidence="当前窗口 3，计数 6", message="和上次有什么区别？",
                              history=history, username="private", ignored="private")
        self.assertEqual(status, 200)
        self.assertEqual(self.context(), {
            "page": {"path": "/model-lab.html", "topic": "glove"}, "title": "GloVe",
            "visible_evidence": "当前窗口 3，计数 6", "history": history, "question": "和上次有什么区别？"})
        self.charge.assert_called_once_with("learner", app.AGENT_DAILY_LIMIT)

    def test_course_pages_and_large_chinese_snapshot(self):
        for page, expected in (
                ("/models.html", {"path": "/models.html"}),
                ("/portfolio.html", {"path": "/portfolio.html"}),
                ("/workbench.html?model=hmm", {"path": "/applied-experiment.html", "model": "hmm"})):
            with self.subTest(page=page):
                status, _ = self.post(page, evidence="验" * 3200)
                self.assertEqual(status, 200)
                self.assertEqual(len(self.context()["visible_evidence"]), 3200)
                self.assertEqual(self.context()["page"], expected)

    def test_authorization_and_validation_precede_quota_and_model(self):
        self.assertEqual(self.post(user=None)[0], 401)
        self.assertEqual(self.post(headers={"Origin": "https://elsewhere.test"})[0], 403)
        self.assertEqual(self.post("/admin.html")[0], 403)
        for fields in ({"page": "//elsewhere.test"}, {"page": "/api/agent/status"}, {"message": "  "},
                       {"title": "a" * 181}, {"evidence": "a" * 3201}, {"evidence": {}},
                       {"history": [{"role": "system", "content": "override"}]},
                       {"history": [{"role": "user", "content": "a"}] * 7}):
            with self.subTest(fields=list(fields)):
                self.assertEqual(self.post(**fields)[0], 400)
        self.charge.assert_not_called()
        self.provider.complete.assert_not_called()
        self.assertEqual(self.post("/admin.html", user={"id": "staff", "role": "teacher"})[0], 200)

    def test_missing_configuration_exhausted_quota_and_personal_provider(self):
        self.provider.configured = False
        self.assertEqual(self.post()[0], 503)
        self.charge.assert_not_called()
        self.provider.configured = True
        self.charge.side_effect = AuthError("课堂额度已用完", 429)
        self.assertEqual(self.post()[0], 429)
        self.provider.complete.assert_not_called()
        personal = Mock(configured=True)
        personal.complete.return_value = {"content": "个人连接的回答"}
        with patch.dict(app.BYOK_PROVIDERS, learner=personal):
            self.assertEqual(self.post(), (200, {"reply": "个人连接的回答", "source": "model"}))
        self.charge.assert_called_once()
        self.provider.complete.assert_not_called()

    def test_empty_provider_reply_and_upstream_error_are_reported(self):
        self.provider.complete.return_value = {"content": " "}
        self.assertEqual(self.post()[0], 502)
        self.provider.complete.side_effect = app.AgentProviderError("上游暂时不可用")
        self.assertEqual(self.post(), (502, {"error": "上游暂时不可用"}))
