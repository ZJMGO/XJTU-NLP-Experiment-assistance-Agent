"""A small tool-using tutor for the Transformer data-flow lessons.

The LLM chooses tools and explains evidence; local Python owns all calculations.
"""
from __future__ import annotations

import json
import os
import threading
import uuid
from urllib.error import HTTPError, URLError
from urllib.parse import urlparse
from urllib.request import Request, urlopen


class AgentUnavailable(RuntimeError):
    pass


class AgentProviderError(RuntimeError):
    pass


SYSTEM_PROMPT = """你是“欲证”NLP 课程的实验指导 Agent，指导中文 Transformer Encoder 的输入编码、注意力、padding mask、Encoder、分类汇总及核心代码练习。
按学生当前主题和问题选择 inspect_encoding、compare_encoding_positions、compare_padding、inspect_encoder、check_mask_expression 或 check_code_exercise。输入编码的双句任务应调用 compare_encoding_positions；涉及本次模型的数值、预测或位置时，必须先调用相应工具；询问五个模块的代码正误时必须调用 check_code_exercise；只根据工具返回的数据说话，不编造实验结果。若学生跨主题提问，也可选择更合适的工具。
每次回答简短，按“观察 → 具体数值证据 → 一个待验证的问题或下一步”组织。请用自然中文，不输出 Markdown 符号、反引号、JSON 字段名或多余引号；把字段含义翻译给学生。先请学生提出假设或解释，再逐步给提示；学生明确要求时可以讲解原理，但不要代写整份实验报告、整段实验结论或直接替学生完成代码练习。
词表 ID 是查找行号，不是情感分数；向量范数与距离描述变化，不是语义或因果解释；注意力权重不是最终分类的因果归因；有无 mask 时类别可能不变；无 PAD 时不能假称观察到了遮挡效果。代码正误只依据程序判题工具的结果。不要主动调用训练，不声称自己修改了模型。"""

TOOLS = [
    {"type": "function", "function": {
        "name": "compare_encoding_positions",
        "description": "读取输入编码引导任务中的双句对照。demo 比较「这家店很好」和「这家新店很好」的「店」；transfer 比较「这家店好」和「这家店真好」的「好」。比较两次运行的词表 ID 与完整词向量、位置向量和相加向量的距离。",
        "parameters": {"type": "object", "properties": {
            "phase": {"type": "string", "enum": ["demo", "transfer"], "description": "任务阶段，默认 demo"},
        }, "additionalProperties": False},
    }},
    {"type": "function", "function": {
        "name": "inspect_encoding",
        "description": "读取当前输入的真实分词、词表 ID、未知词、选中位置的词向量、位置向量与相加结果。学生问 token、ID、Embedding 或位置编码时调用。",
        "parameters": {"type": "object", "properties": {
            "query_index": {"type": "integer", "description": "要观察的有效词元位置；缺省用界面当前选中的位置"},
        }, "additionalProperties": False},
    }},
    {"type": "function", "function": {
        "name": "compare_padding",
        "description": "在当前中文输入、同一模型权重下比较有无 key padding mask 的真实注意力与预测；学生问运行结果、PAD 权重或想设计对照时调用。",
        "parameters": {"type": "object", "properties": {
            "query_index": {"type": "integer", "description": "要观察的有效词元位置；缺省用界面当前选中的位置"},
            "head_index": {"type": "integer", "description": "零基注意力头编号；缺省用界面当前选中的头"},
        }, "additionalProperties": False},
    }},
    {"type": "function", "function": {
        "name": "check_mask_expression",
        "description": "学生提交 masked_fill 的布尔条件后，用固定张量检查形状和遮挡位置；代码正确性必须通过此工具验证。",
        "parameters": {"type": "object", "properties": {
            "expression": {"type": "string", "description": "学生实际提交的 PyTorch 布尔表达式"},
        }, "required": ["expression"], "additionalProperties": False},
    }},
    {"type": "function", "function": {
        "name": "check_code_exercise",
        "description": "用两组固定张量检查首页 07 的核心代码练习，返回形状、数值差异和下一条排查线索。学生问练习答案是否正确或为什么错时调用。",
        "parameters": {"type": "object", "properties": {
            "module": {"type": "string", "enum": ["embedding", "attention", "mask", "encoder", "pooling"]},
            "expression": {"type": "string", "description": "学生实际填写的表达式，不含等号左侧"},
        }, "required": ["module", "expression"], "additionalProperties": False},
    }},
    {"type": "function", "function": {
        "name": "inspect_encoder",
        "description": "读取本次真实前向推理中选中位置的 Embedding、注意力后表示、FFN 输出和 Encoder 输出，并给出范数、距离与预测。学生问 Encoder、残差、FFN 或表示如何变化时调用。",
        "parameters": {"type": "object", "properties": {
            "query_index": {"type": "integer", "description": "要观察的有效词元位置；缺省用界面当前选中的位置"},
        }, "additionalProperties": False},
    }},
]


class CompatibleChatClient:
    """Minimal OpenAI-compatible chat-completions adapter; secrets stay server-side."""

    def __init__(self):
        self.api_key = os.getenv("NLP_AGENT_API_KEY", "").strip()
        self.base_url = os.getenv("NLP_AGENT_BASE_URL", "https://api.deepseek.com").strip().rstrip("/")
        self.model = os.getenv("NLP_AGENT_MODEL", "deepseek-flash").strip()

    @property
    def configured(self) -> bool:
        return bool(self.api_key and self.base_url and self.model)

    def complete(self, messages: list[dict], tools: list[dict]) -> dict:
        if not self.configured:
            raise AgentUnavailable("欲证 Agent 尚未接入模型。请由服务端管理员设置 NLP_AGENT_API_KEY。")
        body = {"model": self.model, "messages": messages, "stream": False}
        if tools:
            body.update({"tools": tools, "tool_choice": "auto"})
        if urlparse(self.base_url).hostname == "api.deepseek.com":
            body["thinking"] = {"type": "disabled"}
        payload = json.dumps(body, ensure_ascii=False).encode("utf-8")
        request = Request(f"{self.base_url}/chat/completions", data=payload, method="POST",
                          headers={"Authorization": f"Bearer {self.api_key}", "Content-Type": "application/json"})
        try:
            with urlopen(request, timeout=45) as response:
                result = json.load(response)
            return result["choices"][0]["message"]
        except HTTPError as exc:
            raise AgentProviderError(f"模型接口返回 HTTP {exc.code}；请检查模型名称、密钥和接口地址。") from exc
        except (URLError, TimeoutError, KeyError, IndexError, ValueError) as exc:
            raise AgentProviderError("无法取得有效的模型回复；请检查网络或模型接口。") from exc


class ExperimentAgent:
    def __init__(self, compare, check, client=None, inspect_encoding=None, inspect_encoder=None,
                 compare_encoding_positions=None, practice_check=None):
        self.compare = compare
        self.check = check
        self.inspect_encoding = inspect_encoding
        self.inspect_encoder = inspect_encoder
        self.compare_encoding_positions = compare_encoding_positions
        self.practice_check = practice_check
        self.client = client or CompatibleChatClient()
        self.sessions: dict[str, dict] = {}
        self.lock = threading.RLock()

    @property
    def configured(self) -> bool:
        return self.client.configured

    def ask(self, message: str, text: str, query_index: int = 0, head_index: int = 0,
            session_id: str | None = None, lesson: str = "padding") -> dict:
        if not isinstance(message, str) or not 1 <= len(message.strip()) <= 1000:
            raise ValueError("问题须为 1–1000 个字符")
        if lesson not in ("encoding", "padding", "encoder"):
            raise ValueError("未知实验主题")
        if not self.configured:
            raise AgentUnavailable("欲证 Agent 尚未接入模型。请由服务端管理员设置 NLP_AGENT_API_KEY。")
        with self.lock:
            previous = self.sessions.get(session_id or "")
            if previous and previous["text"] == text and previous.get("lesson", "padding") == lesson:
                sid = session_id
                messages = list(previous["messages"])
            else:
                sid = uuid.uuid4().hex
                messages = [{"role": "system", "content": SYSTEM_PROMPT}]
            context = {"current_text": text, "lesson": lesson, "selected_query_index": query_index,
                       "selected_head_index": head_index, "student_message": message.strip()}
            messages.append({"role": "user", "content": json.dumps(context, ensure_ascii=False)})
            evidence = []
            tool_count = 0
            for _ in range(5):
                reply = self.client.complete(messages, TOOLS)
                calls = reply.get("tool_calls") or []
                if not calls:
                    answer = reply.get("content")
                    if not isinstance(answer, str) or not answer.strip():
                        raise AgentProviderError("模型没有返回可展示的回答。")
                    messages.append({"role": "assistant", "content": answer})
                    carry = [entry for entry in messages if entry.get("role") in ("system", "user") or
                             entry.get("role") == "assistant" and not entry.get("tool_calls")]
                    self.sessions[sid] = {"text": text, "lesson": lesson,
                                          "messages": [carry[0], *carry[1:][-16:]]}
                    if len(self.sessions) > 100:
                        self.sessions.pop(next(iter(self.sessions)))
                    return {"session_id": sid, "reply": answer, "evidence": evidence}
                if tool_count + len(calls) > 3:
                    raise AgentProviderError("模型连续调用工具过多，请缩小问题范围后重试。")
                messages.append(reply)
                for call in calls:
                    tool_count += 1
                    name = call.get("function", {}).get("name", "")
                    try:
                        arguments = json.loads(call.get("function", {}).get("arguments") or "{}")
                        if not isinstance(arguments, dict):
                            raise ValueError("工具参数必须是对象")
                        if name == "compare_padding":
                            allowed = {"query_index", "head_index"}
                            if set(arguments) - allowed:
                                raise ValueError("比较工具收到未定义参数")
                            result = self.compare(text, arguments.get("query_index", query_index),
                                                  arguments.get("head_index", head_index))
                            evidence.append({"tool": name, "result": result})
                        elif name in ("inspect_encoding", "inspect_encoder"):
                            if set(arguments) - {"query_index"}:
                                raise ValueError("观察工具收到未定义参数")
                            observe = self.inspect_encoding if name == "inspect_encoding" else self.inspect_encoder
                            if observe is None:
                                raise ValueError("当前服务尚未接入这个实验主题")
                            result = observe(text, arguments.get("query_index", query_index))
                            evidence.append({"tool": name, "result": result})
                        elif name == "compare_encoding_positions":
                            if set(arguments) - {"phase"}:
                                raise ValueError("双句对照收到未定义参数")
                            phase = arguments.get("phase", "demo")
                            if phase not in ("demo", "transfer"):
                                raise ValueError("未知输入编码任务阶段")
                            if self.compare_encoding_positions is None:
                                raise ValueError("当前服务尚未接入双句对照")
                            result = self.compare_encoding_positions(phase)
                            evidence.append({"tool": name, "result": result})
                        elif name == "check_mask_expression":
                            if set(arguments) != {"expression"} or not isinstance(arguments["expression"], str):
                                raise ValueError("代码检查需要 expression 字符串")
                            result = self.check(arguments["expression"])
                            evidence.append({"tool": name, "result": result})
                        elif name == "check_code_exercise":
                            if set(arguments) != {"module", "expression"} or not isinstance(arguments["expression"], str):
                                raise ValueError("代码检查需要 module 和 expression")
                            if self.practice_check is None:
                                raise ValueError("当前服务尚未接入代码练习检查")
                            result = self.practice_check(arguments["module"], arguments["expression"])
                            evidence.append({"tool": name, "result": result})
                        else:
                            raise ValueError("未知实验工具")
                    except (ValueError, TypeError) as exc:
                        result = {"error": str(exc)}
                    messages.append({"role": "tool", "tool_call_id": call.get("id", ""),
                                     "name": name, "content": json.dumps(result, ensure_ascii=False)})
            raise AgentProviderError("模型未能在限定步骤内完成回答。")
