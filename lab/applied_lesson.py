"""Shared evidence-checked course workflow for the four applied NLP labs."""
from __future__ import annotations

import hashlib
import json
import math
import os
from pathlib import Path
from tempfile import NamedTemporaryFile

from .hmm import trace_hmm
from .pcfg import DEFAULT_SENTENCE, trace_pcfg
from .text_classifier import trace_text_classifier

STAGES = (
    "运行前预测", "运行基线", "运行对照", "核对证据", "解释结果",
    "迁移前预测", "运行迁移对照", "记录结论", "已完成",
)

LESSONS = {
    "hmm": {
        "text": "学生 研究 模型",
        "transfer_text": "研究 成果",
        "baseline": {"strategy": "greedy"},
        "comparison": {"strategy": "viterbi"},
        "question": "逐词决定词性会错过更好的全句路径吗？",
        "variable": "固定句子、概率表和平滑设置，对照逐步贪心与 Viterbi 两种解码策略。",
        "hint": "先找第二个词。分别读两种策略的标签，再沿 Viterbi 回溯指针检查它的前驱。",
        "evidence_label": "第 2 个词的词性标签",
        "unit": "标签",
    },
    "text-classifier": {
        "text": "这家店服务很贴心",
        "transfer_text": "外观好看但是电池不耐用",
        "baseline": {"alpha": 0.2},
        "comparison": {"alpha": 2.0},
        "question": "只改变平滑强度，分类分数和留出集表现会怎样变化？",
        "variable": "固定训练及留出数据、特征和输入，只改变加法平滑系数 alpha。",
        "hint": "从留出集评估读取 Macro-F1，保留四位小数。换句复验时比较新句的分类分数，留出集仍是原来的固定集合。",
        "evidence_label": "固定留出集的 Macro-F1（四位小数）",
        "unit": "小数",
    },
    "decoder": {
        "text": "自然语言",
        "transfer_text": "模型会根据",
        "baseline": {"top_k": 1, "temperature": 1.0, "seed": 7, "max_new_tokens": 4},
        "comparison": {"top_k": 5, "temperature": 1.0, "seed": 7, "max_new_tokens": 4},
        "question": "固定模型时，Top-k 如何改变下一词元的可选范围？",
        "variable": "固定模型、提示词、温度、随机种子与生成上限，只改变 Top-k。",
        "hint": "在同一个首步核对筛选前 logits 和筛选后候选数，观察采样策略从哪里开始影响结果。",
        "evidence_label": "生成第 1 步保留的候选数",
        "unit": "个",
    },
    "pcfg": {
        "text": DEFAULT_SENTENCE,
        "transfer_text": "the boy watched a cat with a camera",
        "baseline": {"np_attach_probability": 0.2},
        "comparison": {"np_attach_probability": 0.8},
        "question": "改变名词短语的规则概率，介词短语的最佳归属会变化吗？",
        "variable": "固定句子和其余规则组，调整 NP→NP PP 的概率，NP→Det N 的概率随之补足到 1。",
        "hint": "读排名第一的树，沿介词短语 PP 向上找直接父节点，再检查它在 CKY 表中的分割点。",
        "evidence_label": "最高概率解析树的 PP 归属（vp / np / none）",
        "unit": "附着类型",
    },
}


def _lesson(model: str) -> dict:
    if model not in LESSONS:
        raise ValueError("找不到该课程实验")
    return LESSONS[model]


def run_trace(model: str, text: str, settings: dict) -> dict:
    """Run a model using the experiment's named settings."""
    if model == "hmm":
        strategy = settings.get("strategy", "viterbi")
        if strategy not in ("viterbi", "greedy"):
            raise ValueError("解码策略须为 viterbi 或 greedy")
        trace = trace_hmm(text)
        return {**trace, "strategy": strategy,
                "selected_tags": trace[f"{strategy}_tags"]}
    if model == "text-classifier":
        return trace_text_classifier(text, alpha=settings.get("alpha", 1.0))
    if model == "decoder":
        from .causal_lm import trace_causal_lm

        return trace_causal_lm(
            text, max_new_tokens=settings.get("max_new_tokens", 4),
            temperature=settings.get("temperature", 1.0),
            top_k=settings.get("top_k", 5), seed=settings.get("seed", 7),
        )
    if model == "pcfg":
        return trace_pcfg(text, np_attach_probability=settings.get("np_attach_probability", 0.2))
    raise ValueError("找不到该模型实验")


def _value(model: str, trace: dict) -> str | int | float:
    if model == "hmm":
        return trace["selected_tags"][1]
    if model == "text-classifier":
        return trace["evaluation"]["macro_f1"]
    if model == "decoder":
        return len(trace["steps"][0]["candidate_tokens"])
    parses = trace["parses"]
    return (parses[0]["attachment"] or "none") if parses else "none"


def _path(root: Path, user_id: str, model: str) -> Path:
    _lesson(model)
    return root / user_id / f"applied_{model}_lesson.json"


def _read(root: Path, user_id: str, model: str) -> dict:
    path = _path(root, user_id, model)
    if not path.exists():
        return {"version": 1, "stage": 0}
    return json.loads(path.read_text(encoding="utf-8"))


def _save(root: Path, user_id: str, model: str, state: dict) -> None:
    path = _path(root, user_id, model)
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = None
    try:
        with NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent,
                                prefix=f".{path.stem}-", suffix=".tmp", delete=False) as output:
            temporary = Path(output.name)
            json.dump(state, output, ensure_ascii=False)
        os.replace(temporary, path)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


def _public(model: str, state: dict) -> dict:
    return {**state, "stage_name": STAGES[state["stage"]], "lesson": _lesson(model)}


def load_lesson(root: Path, user_id: str, model: str) -> dict:
    return _public(model, _read(root, user_id, model))


def _text(value: object, label: str, minimum: int = 6, maximum: int = 600) -> str:
    if not isinstance(value, str) or not minimum <= len(value.strip()) <= maximum:
        raise ValueError(f"{label}须为 {minimum}–{maximum} 个字符")
    return value.strip()


def _prediction(value: object, label: str) -> str:
    if isinstance(value, str) and value.strip() == "不确定":
        return "不确定"
    return _text(value, label)


def _digest(trace: dict) -> str:
    encoded = json.dumps(trace, ensure_ascii=False, sort_keys=True, allow_nan=False).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def _run(model: str, text: str, settings: dict) -> tuple[dict, dict]:
    trace = run_trace(model, text, settings)
    digest = _digest(trace)
    summary = {"text": text, "settings": settings, "value": _value(model, trace),
               "run_id": digest[:12], "trace_digest": digest}
    return summary, trace


def _check_value(value: object, expected: str | int | float, label: str) -> None:
    if isinstance(expected, str):
        correct = isinstance(value, str) and value.strip().casefold() == expected.casefold()
    elif type(value) in (int, float, str):
        try:
            number = float(value)
            tolerance = 0 if isinstance(expected, int) else 0.00005 + 1e-10
            correct = math.isfinite(number) and abs(number - expected) <= tolerance
        except (OverflowError, ValueError):
            correct = False
    else:
        correct = False
    if not correct:
        raise ValueError(f"{label}与本次运行不符，请回到轨迹重新核对")


def _view(model: str, state: dict, source: object) -> dict:
    candidates = {
        "baseline": state.get("baseline"),
        "comparison": state.get("comparison"),
        "transfer_baseline": state.get("transfer", {}).get("baseline"),
        "transfer_comparison": state.get("transfer", {}).get("comparison"),
    }
    record = candidates.get(source) if isinstance(source, str) else None
    if record is None:
        raise ValueError("该运行还未完成")
    summary, trace = _run(model, record["text"], record["settings"])
    if summary["trace_digest"] != record["trace_digest"]:
        raise ValueError("模型轨迹与原记录已发生变化，原结论仍保存在实验记录中")
    return {**_public(model, state), "trace": trace}


def advance_lesson(root: Path, user_id: str, model: str, payload: dict) -> dict:
    lesson = _lesson(model)
    state = _read(root, user_id, model)
    action = payload.get("action")
    if action == "view":
        return _view(model, state, payload.get("source"))

    stage = state["stage"]
    traces = {}
    if action == "predict" and stage == 0:
        state["prediction"] = _prediction(payload.get("prediction"), "运行前预测")
    elif action == "baseline" and stage == 1:
        state["baseline"], traces["trace"] = _run(model, lesson["text"], lesson["baseline"])
    elif action == "compare" and stage == 2:
        state["comparison"], traces["trace"] = _run(model, lesson["text"], lesson["comparison"])
    elif action == "evidence" and stage == 3:
        first, second = state["baseline"]["value"], state["comparison"]["value"]
        _check_value(payload.get("baseline_value"), first, "基线证据")
        _check_value(payload.get("comparison_value"), second, "对照证据")
        state["evidence"] = {"baseline_value": first, "comparison_value": second}
    elif action == "explain" and stage == 4:
        state["explanation"] = _text(payload.get("explanation"), "证据解释", 10)
    elif action == "transfer_predict" and stage == 5:
        state["transfer_prediction"] = _prediction(payload.get("prediction"), "迁移前预测")
    elif action == "transfer_run" and stage == 6:
        first, traces["trace"] = _run(model, lesson["transfer_text"], lesson["baseline"])
        second, traces["comparison_trace"] = _run(model, lesson["transfer_text"], lesson["comparison"])
        state["transfer"] = {"baseline": first, "comparison": second}
    elif action == "report" and stage == 7:
        state["report"] = _text(payload.get("report"), "实验记录", 15, 1200)
        state["limitations"] = _text(payload.get("limitations"), "结论边界", 8)
    else:
        raise ValueError("请按当前实验步骤操作，或刷新页面读取已保存进度")

    state["stage"] = stage + 1
    _save(root, user_id, model, state)
    return {**_public(model, state), **traces}
