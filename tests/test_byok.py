import io
import json
import unittest
from unittest.mock import patch

from lab import server as app
from lab.agent import CompatibleChatClient


class ByokProviderConfigTest(unittest.TestCase):
    def setUp(self):
        self.patches = []

    def tearDown(self):
        for patcher in reversed(self.patches):
            patcher.stop()

    def patch_global(self, name, value):
        patcher = patch.object(app, name, value)
        self.patches.append(patcher)
        return patcher.start()

    def test_provider_is_process_memory_only_and_clear_restores_server_quota(self):
        calls = []

        class AuthStub:
            def remaining_agent_requests(self, user_id, limit):
                return 7

            def consume_agent_request(self, user_id, limit):
                calls.append((user_id, limit))

        self.patch_global("AUTH", AuthStub())
        self.patch_global("BYOK_PROVIDERS", {})
        self.patch_global("AGENTS", {"student": object()})
        self.patch_global("RNN_AGENTS", {"student": object()})
        self.patch_global("EVIDENCE_AGENTS", {"student": object()})
        status = app.configure_agent_provider(
            "student", {"api_key": "sk-test-key-123", "base_url": "https://example.test/v1",
                         "model": "custom-model"})
        self.assertEqual(status["source"], "byok")
        self.assertEqual(status["model"], "custom-model")
        self.assertEqual(status["base_url"], "https://example.test/v1")
        self.assertIsNone(status["remaining"])
        self.assertNotIn("api_key", status)
        self.assertNotIn("sk-test-key-123", json.dumps(status))
        self.assertEqual(app.AGENTS, {})
        self.assertEqual(app.RNN_AGENTS, {})
        self.assertEqual(app.EVIDENCE_AGENTS, {})
        provider, byok = app.agent_provider("student")
        self.assertTrue(byok)
        self.assertEqual(provider.api_key, "sk-test-key-123")
        app.consume_agent_request("student", byok)
        self.assertEqual(calls, [])

        restored = app.configure_agent_provider("student", {"clear": True})
        self.assertEqual(restored["source"], "server")
        self.assertEqual(restored["remaining"], 7)
        self.assertFalse(app.agent_provider("student")[1])

    def test_provider_rejects_invalid_key_url_and_payload(self):
        cases = [
            ({"api_key": "short"}, "API key"),
            ({"api_key": "sk-test-key-123", "base_url": "ftp://example.test"}, "Base URL"),
            ({"api_key": "sk-test-key-123", "base_url": "https://name:secret@example.test/v1"}, "不含账号密码"),
            ({"api_key": "sk-test-key-123", "base_url": "https://"}, "Base URL"),
            ({"api_key": "sk-test-key-123", "model": ""}, "模型名称"),
        ]
        for payload, message in cases:
            with self.subTest(payload=payload):
                with self.assertRaisesRegex(ValueError, message):
                    app.configure_agent_provider("student", payload)
        with self.assertRaisesRegex(ValueError, "不能附带"):
            app.configure_agent_provider("student", {"clear": True, "model": "other"})
        with self.assertRaisesRegex(ValueError, "未定义字段"):
            app.configure_agent_provider("student", {"api_key": "sk-test-key-123", "unexpected": True})

    def test_server_provider_consumes_daily_quota(self):
        calls = []

        class AuthStub:
            def remaining_agent_requests(self, user_id, limit):
                return 3

            def consume_agent_request(self, user_id, limit):
                calls.append((user_id, limit))

        self.patch_global("AUTH", AuthStub())
        self.patch_global("BYOK_PROVIDERS", {})
        provider, byok = app.agent_provider("student")
        self.assertFalse(byok)
        app.consume_agent_request("student", byok)
        self.assertEqual(calls, [("student", app.AGENT_DAILY_LIMIT)])
        status = app.provider_status("student")
        self.assertEqual(status["source"], "server")
        self.assertEqual(status["remaining"], 3)

    def test_explicit_compatible_provider_uses_supplied_endpoint_and_model(self):
        captured = []

        def fake_urlopen(request, timeout):
            captured.append(request)
            return io.BytesIO(json.dumps({"choices": [{"message": {"role": "assistant", "content": "收到"}}]}).encode())

        client = CompatibleChatClient("sk-byok-secret", "https://example.test/v1/", "local-model")
        with patch("lab.agent.urlopen", fake_urlopen):
            result = client.complete([{"role": "user", "content": "测试"}], [])
        self.assertEqual(result["content"], "收到")
        self.assertEqual(captured[0].full_url, "https://example.test/v1/chat/completions")
        self.assertEqual(captured[0].get_header("Authorization"), "Bearer sk-byok-secret")
        self.assertEqual(json.loads(captured[0].data)["model"], "local-model")


if __name__ == "__main__":
    unittest.main()
