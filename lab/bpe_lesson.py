"""Account-scoped, evidence-checked BPE course experiment."""
from __future__ import annotations

from pathlib import Path

from .bpe import trace_bpe
from .state_store import lesson_validator, load_lesson_state, save_lesson_state

FIRST_TEXT = "我买的，但是很好。"
TRANSFER_TEXT = "外观好看但电池不耐用"
BASE_MERGES = 2
COMPARE_MERGES = 6
STAGES = ("运行前预测", "运行基线", "运行对照", "引用规则证据", "解释与局限",
          "迁移预测", "迁移运行", "实验记录", "已完成")
STATE_VALIDATOR = lesson_validator(STAGES, {
    1: {"prediction": str}, 2: {"text": str, "baseline": dict},
    3: {"comparison": dict}, 4: {"evidence": dict}, 5: {"explanation": dict},
    6: {"transfer.text": str, "transfer.prediction": str},
    7: {"transfer.baseline": dict, "transfer.comparison": dict},
}, {"reflection": str})


def _path(root: Path, user_id: str) -> Path:
    return root / user_id / "bpe_lesson.json"


def load_bpe_lesson(root: Path, user_id: str) -> dict:
    return load_lesson_state(_path(root, user_id), STAGES,
                             lambda: {"stage": 0, "stage_name": STAGES[0], "version": 1}, STATE_VALIDATOR)


def _save(root: Path, user_id: str, state: dict) -> dict:
    return save_lesson_state(_path(root, user_id), state, STAGES, STATE_VALIDATOR)


def _text(value: object, label: str, minimum: int = 6, maximum: int = 500) -> str:
    if not isinstance(value, str) or not minimum <= len(value.strip()) <= maximum:
        raise ValueError(f"{label}须为 {minimum}–{maximum} 个字符")
    return value.strip()


def _prediction(value: object, label: str) -> str:
    if isinstance(value, str) and value.strip() == "不确定":
        return "不确定"
    return _text(value, label, 8, 400)


def _rank(value: object, rules: list[dict]) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or value not in {item["rank"] for item in rules}:
        raise ValueError("请选择本次训练得到的规则编号")
    return value


def _run(text: str, merges: int) -> dict:
    result = trace_bpe(text, merges)
    fields = ("text", "initial_tokens", "tokens", "merges", "learned_merges", "applied_merges",
              "skipped_merges", "steps", "vocabulary_size", "unknown_input_symbols",
              "initial_sequence_length", "final_sequence_length", "training_sentences")
    return {key: result[key] for key in fields}


def record_bpe_lesson_error(root: Path, user_id: str, action: str, message: str, payload: dict) -> dict:
    """Keep bounded, safe evidence about a failed program check for coaching."""
    state = load_bpe_lesson(root, user_id)
    event = {"stage": state["stage"], "action": str(action)[:40], "message": message[:260]}
    for key in ("hit_rank", "skip_rank", "transfer_rank"):
        value = payload.get(key)
        if type(value) is int and 0 <= value <= COMPARE_MERGES:
            event[key] = value
    history = state.setdefault("recent_errors", [])
    if history and all(history[-1].get(key) == value for key, value in event.items()):
        history[-1]["count"] = min(20, history[-1].get("count", 1) + 1)
    else:
        history.append(event)
    state["recent_errors"] = history[-8:]
    return _save(root, user_id, state)


def record_bpe_coach_turn(root: Path, user_id: str, stage: int, student_text: str,
                          feedback: str, source: str) -> dict:
    state = load_bpe_lesson(root, user_id)
    if state["stage"] != stage:
        return state
    history = state.setdefault("coach_history", [])
    history.append({"stage": stage, "student_text": student_text[:500],
                    "feedback": feedback[:600], "source": source})
    state["coach_history"] = history[-6:]
    return _save(root, user_id, state)


def advance_bpe_lesson(root: Path, user_id: str, payload: dict) -> dict:
    action = payload.get("action")
    if action == "reset":
        return _save(root, user_id, {"stage": 0, "version": 1})
    state = load_bpe_lesson(root, user_id)
    stage = state["stage"]
    if action == "hint" and stage < 8:
        hints = state.setdefault("hints", {})
        key = str(stage)
        hints[key] = min(3, hints.get(key, 0) + 1)
        return _save(root, user_id, state)
    if action == "predict" and stage == 0:
        state["prediction"] = _prediction(payload.get("prediction"), "运行前预测")
        state["stage"] = 1
    elif action == "baseline" and stage == 1:
        state["text"] = FIRST_TEXT
        state["baseline"] = _run(FIRST_TEXT, BASE_MERGES)
        state["stage"] = 2
    elif action == "compare" and stage == 2:
        state["comparison"] = _run(state["text"], COMPARE_MERGES)
        state["stage"] = 3
    elif action == "evidence" and stage == 3:
        comparison = state["comparison"]
        rules = comparison["learned_merges"]
        hit_rank = _rank(payload.get("hit_rank"), rules)
        skip_rank = _rank(payload.get("skip_rank"), rules)
        if hit_rank <= BASE_MERGES or skip_rank <= BASE_MERGES:
            raise ValueError("请选基线尚未学习、对照新增的规则（编号大于 2）")
        hit = next((item for item in comparison["applied_merges"] if item["rank"] == hit_rank), None)
        skipped = next((item for item in comparison["skipped_merges"] if item["rank"] == skip_rank), None)
        if not hit or not skipped:
            applied_ranks = {item["rank"] for item in comparison["applied_merges"]}
            hit_status = "命中且发生替换" if hit_rank in applied_ranks else "未在当前输入命中"
            skip_status = "命中且发生替换" if skip_rank in applied_ranks else "未在当前输入命中"
            raise ValueError(f"本次运行中，#{hit_rank} {hit_status}，#{skip_rank} {skip_status}。请回看对照表的“输入命中”和“实际替换”两列，再各选一条。")
        state["evidence"] = {"hit": hit, "skipped": skipped,
                             "baseline_length": state["baseline"]["final_sequence_length"],
                             "comparison_length": comparison["final_sequence_length"]}
        state["stage"] = 4
    elif action == "explain" and stage == 4:
        state["explanation"] = {
            "observation": _text(payload.get("observation"), "观察结果", 8),
            "reason": _text(payload.get("reason"), "规则命中解释", 8),
            "limit": _text(payload.get("limit"), "结论边界", 8),
        }
        state["stage"] = 5
    elif action == "transfer_predict" and stage == 5:
        text = _text(payload.get("text"), "迁移文本", 2, 80)
        if text == FIRST_TEXT:
            raise ValueError("请换一条与原句不同的文本")
        state["transfer"] = {"text": text, "prediction": _prediction(payload.get("prediction"), "迁移预测")}
        state["stage"] = 6
    elif action == "transfer_run" and stage == 6:
        text = state["transfer"]["text"]
        state["transfer"]["baseline"] = _run(text, BASE_MERGES)
        state["transfer"]["comparison"] = _run(text, COMPARE_MERGES)
        state["stage"] = 7
    elif action == "finish" and stage == 7:
        comparison = state["transfer"]["comparison"]
        rank = _rank(payload.get("transfer_rank"), comparison["learned_merges"])
        item = next((item for item in comparison["applied_merges"] if item["rank"] == rank), None)
        status = "命中" if item else "跳过"
        item = item or next(item for item in comparison["skipped_merges"] if item["rank"] == rank)
        reflection = _text(payload.get("reflection"), "实验记录", 40, 1200)
        next_test = {
            "question": _text(payload.get("next_question"), "下一次研究问题", 8, 300),
            "change": _text(payload.get("next_change"), "下一次唯一改动", 8, 300),
            "controls": _text(payload.get("next_controls"), "下一次固定条件", 8, 300),
            "measure": _text(payload.get("next_measure"), "下一次观察或评价量", 8, 300),
        }
        state["transfer_evidence"] = {"rank": rank, "pair": item["pair"], "training_count": item["training_count"],
                                      "input_count": item["input_count"], "replacement_count": item["replacement_count"],
                                      "status": status}
        state["reflection"] = reflection
        state["next_test"] = next_test
        state["stage"] = 8
    else:
        raise ValueError("当前步骤不能执行此操作；请刷新页面查看已保存进度")
    return _save(root, user_id, state)
