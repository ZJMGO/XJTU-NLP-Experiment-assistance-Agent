"""Account-scoped, evidence-checked first guided N-gram experiment."""
from __future__ import annotations

import math
import uuid
from pathlib import Path

from .ngram import build_counts, load_training_texts, tokenize, trace_ngram
from .state_store import lesson_validator, load_lesson_state, save_lesson_state

FIRST_TEXT = "这家店的服务很贴心，菜也很好吃。"
TRANSFER_TEXT = "外观好看但是电池不耐用"
STAGE_NAMES = ("预测", "基线", "对照", "取证", "解释", "迁移预测", "迁移运行", "归档", "已完成")
STATE_VALIDATOR = lesson_validator(STAGE_NAMES, {
    1: {"prediction": str}, 2: {"text": str, "baseline.trace": dict},
    3: {"comparison.trace": dict}, 4: {"evidence": dict}, 5: {"explanation": dict},
    6: {"transfer.text": str, "transfer.prediction": str},
    7: {"transfer.before": dict, "transfer.after": dict},
}, {"reflection": str})


def _path(root: Path, user_id: str) -> Path:
    return root / user_id / "ngram_lesson.json"


def load_lesson(root: Path, user_id: str) -> dict:
    return load_lesson_state(_path(root, user_id), STAGE_NAMES,
                             lambda: {"stage": 0, "stage_name": STAGE_NAMES[0], "version": 1}, STATE_VALIDATOR)


def _save(root: Path, user_id: str, state: dict) -> dict:
    return save_lesson_state(_path(root, user_id), state, STAGE_NAMES, STATE_VALIDATOR)


def _text(value: object, label: str, minimum: int = 2, maximum: int = 500) -> str:
    if not isinstance(value, str) or not minimum <= len(value.strip()) <= maximum:
        raise ValueError(f"{label}须为 {minimum}–{maximum} 个字符")
    return value.strip()


def _prediction(value: object, label: str, minimum: int = 4) -> str:
    if isinstance(value, str) and value.strip() == "不确定":
        return "不确定"
    return _text(value, label, minimum, 400)


def _in_vocabulary(value: str) -> None:
    vocab = set(build_counts(load_training_texts(), 2)["vocabulary"])
    missing = sorted(set(tokenize(value)) - vocab)
    if missing:
        raise ValueError("输入含训练词表外词元：" + "、".join(missing[:8]) + "。请换成词表内的文本；本节不把 OOV 困惑度当作有效证据。")


def _trace(text: str, smoothing: bool) -> dict:
    result = trace_ngram(text, 2, smoothing)
    fields = ("index", "token", "context", "count", "context_count", "probability", "raw_probability")
    return {key: result[key] for key in ("text", "tokens", "order", "smoothing", "vocabulary_size",
                                          "zero_probability_steps", "perplexity")} | {
        "steps": [{key: step[key] for key in fields} for step in result["steps"]],
    }


def _index(value: object, steps: list, label: str) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or not 0 <= value < len(steps):
        raise ValueError(f"{label}位置不在本次文本中")
    return value


def record_lesson_error(root: Path, user_id: str, action: str, message: str,
                        payload: dict | None = None) -> dict:
    """Keep only recent, program-verified failures for step-specific coaching."""
    state = load_lesson(root, user_id)
    event = {"stage": state["stage"], "action": str(action)[:40], "message": str(message)[:200]}
    payload = payload or {}
    trace = state.get("baseline", {}).get("trace", {})
    steps = trace.get("steps", [])
    attempted = {}
    fields = ("baseline_index",) if action == "compare" else ("unseen_index", "seen_index") if action == "evidence" else ()
    for field in fields:
        index = payload.get(field)
        if isinstance(index, int) and not isinstance(index, bool) and 0 <= index < len(steps):
            step = steps[index]
            attempted[field] = {"index": index, "context": step["context"], "token": step["token"],
                                "count": step["count"], "context_count": step["context_count"]}
    if attempted:
        event["attempted_positions"] = attempted
    if action == "evidence":
        try:
            submitted_probability = float(payload.get("probability"))
        except (TypeError, ValueError):
            pass
        else:
            if math.isfinite(submitted_probability) and 0 <= submitted_probability <= 1:
                event["submitted_probability"] = submitted_probability
    history = state.setdefault("recent_errors", [])
    if history and all(history[-1].get(key) == value for key, value in event.items()):
        history[-1]["count"] = min(20, history[-1].get("count", 1) + 1)
    else:
        history.append(event)
    state["recent_errors"] = history[-8:]
    return _save(root, user_id, state)


def record_lesson_coach_turn(root: Path, user_id: str, stage: int, student_text: str,
                             feedback: str, source: str) -> dict:
    state = load_lesson(root, user_id)
    if state["stage"] != stage:
        return state
    history = state.setdefault("coach_history", [])
    history.append({"stage": stage, "student_text": student_text[:500],
                    "feedback": feedback[:600], "source": source})
    state["coach_history"] = history[-6:]
    return _save(root, user_id, state)


def advance_lesson(root: Path, user_id: str, payload: dict) -> dict:
    action = payload.get("action")
    if action == "reset":
        return _save(root, user_id, {"stage": 0, "version": 1})
    state = load_lesson(root, user_id)
    stage = state["stage"]
    if action == "hint" and stage < 8:
        levels = state.setdefault("hints", {})
        key = str(stage)
        levels[key] = min(3, levels.get(key, 0) + 1)
        return _save(root, user_id, state)
    if action == "predict" and stage == 0:
        state["prediction"] = _prediction(payload.get("prediction"), "运行前预测")
        state["stage"] = 1
    elif action == "baseline" and stage == 1:
        _in_vocabulary(FIRST_TEXT)
        state["text"] = FIRST_TEXT
        state["baseline"] = {"id": uuid.uuid4().hex[:12], "trace": _trace(FIRST_TEXT, False)}
        state["stage"] = 2
    elif action == "compare" and stage == 2:
        before = state["baseline"]["trace"]
        baseline_index = _index(payload.get("baseline_index"), before["steps"], "基线零频")
        observed = before["steps"][baseline_index]
        if observed["count"] != 0 or observed["context_count"] <= 0:
            raise ValueError("请先选一个组合计数为 0、上下文计数大于 0 的基线位置；上下文也未见过是另一种情况")
        state["baseline_observation"] = {"index": baseline_index, "context": observed["context"],
                                         "token": observed["token"], "count": observed["count"],
                                         "context_count": observed["context_count"]}
        state["comparison"] = {"id": uuid.uuid4().hex[:12], "trace": _trace(state["text"], True)}
        state["stage"] = 3
    elif action == "evidence" and stage == 3:
        before = state["baseline"]["trace"]
        after = state["comparison"]["trace"]
        unseen = _index(payload.get("unseen_index"), before["steps"], "未见组合")
        seen = _index(payload.get("seen_index"), before["steps"], "已见组合")
        u, s = before["steps"][unseen], before["steps"][seen]
        if u["count"] != 0 or u["context_count"] == 0:
            raise ValueError("未见组合须满足组合计数为 0、上下文计数大于 0；未见上下文是另一种情况")
        if s["count"] <= 0:
            raise ValueError("已见组合须在训练语料里出现过")
        try:
            student_probability = float(payload.get("probability"))
        except (TypeError, ValueError) as exc:
            raise ValueError("请填写未见组合的 Add-One 概率") from exc
        expected = 1 / (u["context_count"] + before["vocabulary_size"])
        if not math.isfinite(student_probability) or abs(student_probability - expected) > max(0.000001, expected * 0.02):
            raise ValueError("概率与本次计数不符。请用 1 / (上下文计数 + 词表大小) 核对，至少保留 6 位小数")
        state["evidence"] = {
            "unseen_index": unseen, "seen_index": seen,
            "unseen": {"context": u["context"], "token": u["token"], "count": u["count"],
                       "context_count": u["context_count"], "before": u["probability"],
                       "after": after["steps"][unseen]["probability"]},
            "seen": {"context": s["context"], "token": s["token"], "count": s["count"],
                     "context_count": s["context_count"], "before": s["probability"],
                     "after": after["steps"][seen]["probability"]},
            "vocabulary_size": before["vocabulary_size"], "student_probability": student_probability,
        }
        state["stage"] = 4
    elif action == "explain" and stage == 4:
        state["explanation"] = {
            "unseen": _text(payload.get("unseen"), "未见组合解释", 8, 500),
            "seen": _text(payload.get("seen"), "已见组合解释", 8, 500),
            "limit": _text(payload.get("limit"), "结论边界", 8, 500),
        }
        state["stage"] = 5
    elif action == "transfer_predict" and stage == 5:
        candidate = _text(payload.get("text"), "迁移文本", 1, 240)
        _in_vocabulary(candidate)
        if candidate == FIRST_TEXT:
            raise ValueError("迁移文本要与第一条不同")
        state["transfer"] = {"text": candidate, "prediction": _prediction(payload.get("prediction"), "迁移预测")}
        state["stage"] = 6
    elif action == "transfer_run" and stage == 6:
        candidate = state["transfer"]["text"]
        _in_vocabulary(candidate)
        state["transfer"]["before"] = _trace(candidate, False)
        state["transfer"]["after"] = _trace(candidate, True)
        state["stage"] = 7
    elif action == "finish" and stage == 7:
        transfer = state["transfer"]
        before = transfer["before"]
        after = transfer["after"]
        chosen = _index(payload.get("transfer_index"), before["steps"], "迁移证据")
        first = before["steps"][chosen]
        second = after["steps"][chosen]
        reflection = _text(payload.get("reflection"), "实验记录", 30, 1200)
        next_test = {
            "question": _text(payload.get("next_question"), "下一次研究问题", 8, 300),
            "change": _text(payload.get("next_change"), "下一次唯一改动", 8, 300),
            "controls": _text(payload.get("next_controls"), "下一次固定条件", 8, 300),
            "measure": _text(payload.get("next_measure"), "下一次观察或评价量", 8, 300),
        }
        state["transfer_observation"] = {
            "index": chosen, "context": first["context"], "token": first["token"],
            "count": first["count"], "context_count": first["context_count"],
            "before": first["probability"], "after": second["probability"],
        }
        state["reflection"] = reflection
        state["next_test"] = next_test
        state["stage"] = 8
    else:
        raise ValueError("请按当前教学步骤操作，或重新开始本节实验")
    return _save(root, user_id, state)
