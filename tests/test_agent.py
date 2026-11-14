import json
import io
import os
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError, URLError
from unittest.mock import patch
from urllib.request import Request, urlopen

from lab.agent import (AgentProviderError, AgentUnavailable, CompatibleChatClient,
                        EVIDENCE_LESSONS, EvidenceExperimentAgent, ExperimentAgent, TOOLS)
from lab.auth import AuthStore
from lab import server as app


class FakeClient:
    configured = True

    def __init__(self, replies):
        self.replies = iter(replies)
        self.requests = []

    def complete(self, messages, tools):
        self.requests.append((list(messages), tools))
        return next(self.replies)


class AgentLoopTest(unittest.TestCase):
    def test_agent_calls_local_tool_then_uses_evidence(self):
        calls = []
        def compare(text, query, head):
            calls.append((text, query, head))
            return {"experiment": "padding_mask_comparison", "input": {"text": text},
                    "selection": {"query_index": query, "head_index": head}}
        client = FakeClient([
            {"role": "assistant", "content": None, "tool_calls": [{"id": "tool-1", "type": "function",
                "function": {"name": "compare_padding", "arguments": '{"query_index": 2}'}}]},
            {"role": "assistant", "content": "先看第 2 个查询位置对应的 PAD 列，再解释权重变化。"},
        ])
        agent = ExperimentAgent(compare, lambda expression: {"correct": False}, client)
        answer = agent.ask("去掉 mask 怎样？", "这家店很好", query_index=0, head_index=1)
        self.assertEqual(calls, [("这家店很好", 2, 1)])
        self.assertEqual(answer["evidence"][0]["tool"], "compare_padding")
        self.assertIn("PAD", answer["reply"])
        tool_message = client.requests[1][0][-1]
        self.assertEqual(tool_message["role"], "tool")
        self.assertEqual(json.loads(tool_message["content"])["selection"]["query_index"], 2)
        self.assertNotIn("训练", [tool["function"]["name"] for tool in client.requests[0][1]])

    def test_code_answer_is_checked_by_program(self):
        checked = []
        client = FakeClient([
            {"role": "assistant", "content": None, "tool_calls": [{"id": "tool-2", "type": "function",
                "function": {"name": "check_mask_expression", "arguments": '{"expression": "padding_mask == 1"}'}}]},
            {"role": "assistant", "content": "程序判定不正确；先检查广播维度。"},
        ])
        agent = ExperimentAgent(lambda *args: {}, lambda expression: checked.append(expression) or
                                {"correct": False, "message": "形状不对"}, client)
        answer = agent.ask("我写了 padding_mask == 1", "这家店很好")
        self.assertEqual(checked, ["padding_mask == 1"])
        self.assertFalse(answer["evidence"][0]["result"]["correct"])

    def test_agent_can_check_new_code_exercise(self):
        checked = []
        client = FakeClient([
            {"role": "assistant", "content": None, "tool_calls": [{"id": "practice-1", "type": "function",
                "function": {"name": "check_code_exercise", "arguments": '{"module":"pooling","expression":"hidden.sum(dim=1)"}'}}]},
            {"role": "assistant", "content": "先检查 PAD 位置是否被排除。"},
        ])
        agent = ExperimentAgent(lambda *args: {}, lambda *args: {}, client,
                                practice_check=lambda module, expression: checked.append((module, expression)) or
                                {"correct": False, "error_kind": "value"})
        answer = agent.ask("07 的 pooling 写错了吗？", "这家店很好", lesson="encoder")
        self.assertEqual(checked, [("pooling", "hidden.sum(dim=1)")])
        self.assertFalse(answer["evidence"][0]["result"]["correct"])

    def test_missing_provider_is_clear(self):
        class Missing:
            configured = False
        agent = ExperimentAgent(lambda *args: {}, lambda *args: {}, Missing())
        with self.assertRaises(AgentUnavailable):
            agent.ask("为什么要 mask？", "这家店很好")

    def test_agent_can_inspect_real_encoding_tool(self):
        observed = []
        client = FakeClient([
            {"role": "assistant", "content": None, "tool_calls": [{"id": "encoding-1", "type": "function",
                "function": {"name": "inspect_encoding", "arguments": '{"query_index": 1}'}}]},
            {"role": "assistant", "content": "这个字的编号用于查找词向量；请再看位置向量。"},
        ])
        agent = ExperimentAgent(lambda *args: {}, lambda *args: {}, client,
                                inspect_encoding=lambda text, index: observed.append((text, index)) or
                                {"experiment": "input_encoding", "input": {"text": text}})
        answer = agent.ask("这个字的 ID 是什么意思？", "这家店很好", lesson="encoding")
        self.assertEqual(observed, [("这家店很好", 1)])
        self.assertEqual(answer["evidence"][0]["tool"], "inspect_encoding")

    def test_agent_can_read_guided_encoding_comparison(self):
        phases = []
        client = FakeClient([
            {"role": "assistant", "content": None, "tool_calls": [{"id": "pair-1", "type": "function",
                "function": {"name": "compare_encoding_positions", "arguments": '{"phase":"transfer"}'}}]},
            {"role": "assistant", "content": "先看两次 ID，再比较位置向量。"},
        ])
        agent = ExperimentAgent(lambda *args: {}, lambda *args: {}, client,
                                compare_encoding_positions=lambda phase: phases.append(phase) or
                                {"experiment": "encoding_position_comparison", "phase": phase})
        answer = agent.ask("迁移题中的好字发生了什么？", "这家店好", lesson="encoding")
        self.assertEqual(phases, ["transfer"])
        self.assertEqual(answer["evidence"][0]["result"]["phase"], "transfer")


class AgentHttpTest(unittest.TestCase):
    def test_chat_endpoint_returns_real_tool_evidence(self):
        client = FakeClient([
            {"role": "assistant", "content": None, "tool_calls": [{"id": "tool-http", "type": "function",
                "function": {"name": "compare_padding", "arguments": "{}"}}]},
            {"role": "assistant", "content": "先观察 PAD 列，再解释 mask 的作用。"},
        ])
        with tempfile.TemporaryDirectory() as temp:
            store = AuthStore(Path(temp) / "auth.sqlite3", max_users=2, invite_code="course")
            user = store.register("student1", "password-123", "course")
            _, token = store.login(user["username"], "password-123")
            with patch.object(app, "AUTH", store), patch.object(app, "USER_ROOT", Path(temp) / "users"), \
                 patch.object(app, "PROVIDER", client), patch.object(app, "AGENTS", {}), \
                 patch.object(app, "USER_LOCKS", {}):
                server = ThreadingHTTPServer(("127.0.0.1", 0), app.Handler)
                thread = threading.Thread(target=server.serve_forever, daemon=True)
                thread.start()
                try:
                    base = f"http://127.0.0.1:{server.server_port}"
                    with urlopen(Request(base + "/api/agent/status", headers={"Cookie": f"nlp_session={token}"}), timeout=10) as response:
                        self.assertTrue(json.load(response)["configured"])
                    body = json.dumps({"message": "去掉 mask 会怎样？", "text": "这家店很好",
                                       "query_index": 1, "head_index": 0}).encode()
                    request = Request(base + "/api/agent", data=body,
                                      headers={"Content-Type": "application/json", "Cookie": f"nlp_session={token}"}, method="POST")
                    with urlopen(request, timeout=10) as response:
                        answer = json.load(response)
                    self.assertEqual(answer["evidence"][0]["result"]["selection"]["query_token"], "家")
                    self.assertEqual(answer["evidence"][0]["result"]["attention"]["masked"]["pad_attention_mass"], 0)
                    self.assertIn("PAD", answer["reply"])
                finally:
                    server.shutdown()
                    server.server_close()
                    thread.join(timeout=10)


class DeepSeekAdapterTest(unittest.TestCase):
    def test_missing_api_key_is_reported_without_network_request(self):
        with patch.dict(os.environ, {}, clear=True):
            client = CompatibleChatClient()
            self.assertFalse(client.configured)
            with self.assertRaisesRegex(AgentUnavailable, "NLP_AGENT_API_KEY"):
                client.complete([{"role": "user", "content": "测试"}], [])

    def test_default_deepseek_tool_request_keeps_key_on_server(self):
        captured = []
        def fake_urlopen(request, timeout):
            captured.append(request)
            return io.BytesIO(json.dumps({"choices": [{"message": {"role": "assistant", "content": "先观察 PAD 列。"}}]}).encode())
        with patch.dict(os.environ, {"NLP_AGENT_API_KEY": "test-secret"}, clear=True):
            client = CompatibleChatClient()
            with patch("lab.agent.urlopen", fake_urlopen):
                reply = client.complete([{"role": "user", "content": "为什么要 mask？"}], TOOLS)
        request = captured[0]
        payload = json.loads(request.data)
        self.assertEqual(request.full_url, "https://api.deepseek.com/chat/completions")
        self.assertEqual(payload["model"], "deepseek-flash")
        self.assertEqual(payload["thinking"], {"type": "disabled"})
        self.assertEqual(reply["content"], "先观察 PAD 列。")
        self.assertNotIn("test-secret", request.data.decode())
        self.assertEqual(request.get_header("Authorization"), "Bearer test-secret")

    def test_custom_compatible_endpoint_does_not_send_deepseek_thinking_flag(self):
        captured = []

        def fake_urlopen(request, timeout):
            captured.append(json.loads(request.data))
            return io.BytesIO(json.dumps({"choices": [{"message": {"content": "收到。"}}]}).encode())

        with patch.dict(os.environ, {
            "NLP_AGENT_API_KEY": "test-secret",
            "NLP_AGENT_BASE_URL": "https://example.test/v1/",
            "NLP_AGENT_MODEL": "local-model",
        }, clear=True), patch("lab.agent.urlopen", fake_urlopen):
            client = CompatibleChatClient()
            client.complete([{"role": "user", "content": "测试"}], [])

        self.assertNotIn("thinking", captured[0])
        self.assertEqual(captured[0]["model"], "local-model")

    def test_http_error_is_sanitized(self):
        error = HTTPError("https://api.deepseek.com/chat/completions", 401, "Unauthorized", {}, io.BytesIO(b"secret provider body"))
        with patch.dict(os.environ, {"NLP_AGENT_API_KEY": "test-secret"}, clear=True), \
                patch("lab.agent.urlopen", side_effect=error):
            with self.assertRaisesRegex(AgentProviderError, "HTTP 401") as raised:
                CompatibleChatClient().complete([{"role": "user", "content": "测试"}], [])
        self.assertNotIn("secret provider body", str(raised.exception))

    def test_network_failure_is_sanitized(self):
        with patch.dict(os.environ, {"NLP_AGENT_API_KEY": "test-secret"}, clear=True), \
                patch("lab.agent.urlopen", side_effect=URLError("connection details")):
            with self.assertRaisesRegex(AgentProviderError, "无法取得有效的模型回复") as raised:
                CompatibleChatClient().complete([{"role": "user", "content": "测试"}], [])
        self.assertNotIn("connection details", str(raised.exception))

    def test_malformed_provider_response_is_rejected(self):
        def fake_urlopen(request, timeout):
            return io.BytesIO(json.dumps({"choices": []}).encode())

        with patch.dict(os.environ, {"NLP_AGENT_API_KEY": "test-secret"}, clear=True), \
                patch("lab.agent.urlopen", fake_urlopen):
            with self.assertRaisesRegex(AgentProviderError, "无法取得有效的模型回复"):
                CompatibleChatClient().complete([{"role": "user", "content": "测试"}], [])

    def test_plain_feedback_request_omits_tool_fields(self):
        captured = []
        def fake_urlopen(request, timeout):
            captured.append(json.loads(request.data))
            return io.BytesIO(json.dumps({"choices": [{"message": {"content": "先检查维度。"}}]}).encode())
        with patch.dict(os.environ, {"NLP_AGENT_API_KEY": "test-secret"}, clear=True):
            client = CompatibleChatClient()
            with patch("lab.agent.urlopen", fake_urlopen):
                client.complete([{"role": "user", "content": "如何检查？"}], [])
        self.assertNotIn("tools", captured[0])
        self.assertNotIn("tool_choice", captured[0])


class EvidenceGuidanceTest(unittest.TestCase):
    def test_each_registered_lesson_adds_model_specific_guidance(self):
        class CapturingClient:
            configured = True

            def __init__(self):
                self.messages = []

            def complete(self, messages, tools):
                self.messages.append(messages)
                return {"role": "assistant", "content": "先观察一项真实证据。"}

        for model, lessons in EVIDENCE_LESSONS.items():
            for lesson in lessons:
                with self.subTest(model=model, lesson=lesson):
                    client = CapturingClient()
                    result = EvidenceExperimentAgent(client).ask(
                        model, lesson, "aabb" if model == "grammar" else "这家店很好",
                        {"browser": "untrusted"}, {"verified": True}, "请给我一个观察提示")
                    self.assertTrue(result["reply"])
                    system = client.messages[0][0]["content"]
                    self.assertIn(f"当前模型是 {model}", system)
                    self.assertIn(f"实验主题是 {lesson}", system)


if __name__ == "__main__":
    unittest.main()
