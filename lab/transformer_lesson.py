"""Guided Transformer key-padding-mask experiment with one-checkpoint controls."""
from __future__ import annotations

import math
from pathlib import Path
from .state_store import lesson_validator, load_lesson_state, save_lesson_state

FIRST_TEXT = "这家店的服务很贴心，菜也很好吃。"
TRANSFER_TEXT = "这家店很好"
# Deliberately constructed boundary input: 16 known character tokens × 3 = 48.
# It is a negative control, not a natural review or a generalization sample.
NO_PAD_TEXT = FIRST_TEXT * 3
QUERY_INDEX = 0
HEAD_INDEX = 0
STAGES = ("运行前预测", "运行同句对照", "引用注意力与预测证据", "补全核心 Mask 条件",
          "解释现象与边界", "换句前预测", "运行第二句对照", "核对迁移证据",
          "实验记录与下一次计划", "已完成")
STATE_VALIDATOR = lesson_validator(STAGES, {
    1: {"prediction": str}, 2: {"main.result": dict, "main.checkpoint_digest": str},
    3: {"main_evidence": dict}, 4: {"code_expression": str},
    5: {"explanation": dict}, 6: {"transfer_prediction": str},
    7: {"transfer.result": dict, "transfer.checkpoint_digest": str},
    8: {"transfer_evidence": dict},
}, {"reflection": str})


def _path(root: Path, user_id: str) -> Path:
    return root / user_id / "transformer_lesson.json"


def load_transformer_lesson(root: Path, user_id: str) -> dict:
    return load_lesson_state(_path(root, user_id), STAGES,
                             lambda: {"version": 1, "stage": 0, "stage_name": STAGES[0]}, STATE_VALIDATOR)


def _save(root: Path, user_id: str, state: dict) -> dict:
    return save_lesson_state(_path(root, user_id), state, STAGES, STATE_VALIDATOR)


def _text(value: object, label: str, minimum: int = 8, maximum: int = 500) -> str:
    if not isinstance(value, str) or not minimum <= len(value.strip()) <= maximum:
        raise ValueError(f"{label}须为 {minimum}–{maximum} 个字符")
    return value.strip()


def _prediction(value: object, label: str) -> str:
    return "不确定" if isinstance(value, str) and value.strip() == "不确定" else _text(value, label, 8, 400)


def _integer(value: object, label: str) -> int:
    if type(value) is not int or value < 0:
        raise ValueError(f"{label}须为非负整数")
    return value


def _near(value: object, expected: float, label: str) -> None:
    if type(value) not in (int, float) or not math.isfinite(value) or abs(value - expected) > 0.002:
        raise ValueError(f"{label}与本次运行不符；请读同一查询行、同一注意力头，保留至少三位小数")


def _checked_run(text: str, run_compare, checkpoint_digest, require_pad: bool = True) -> dict:
    before = checkpoint_digest()
    result = run_compare(text, QUERY_INDEX, HEAD_INDEX)
    if checkpoint_digest() != before:
        raise ValueError("运行期间模型权重发生变化，请重新运行本步骤")
    item = result["input"]
    if item["truncated"] or item["unknown_token_count"] or (item["pad_token_count"] <= 0) == require_pad:
        expected = "含 PAD" if require_pad else "恰好填满长度且没有 PAD"
        raise ValueError(f"本节固定句须完整、都在词表内并{expected}；请检查课程权重和分词设置")
    return {"checkpoint_digest": before, "result": result}


def record_transformer_lesson_error(root: Path, user_id: str, action: str, message: str, payload: dict) -> dict:
    state = load_transformer_lesson(root, user_id)
    event = {"stage": state["stage"], "action": str(action)[:40], "message": message[:260]}
    for key in ("valid_count", "first_pad", "unmasked_mass", "probability_delta", "transfer_first_pad", "transfer_probability_delta", "boundary_valid_count", "boundary_top_key", "boundary_max_delta"):
        value = payload.get(key)
        if type(value) in (int, float) and math.isfinite(value) and 0 <= value <= 100000:
            event[key] = value
    history = state.setdefault("recent_errors", [])
    if history and all(history[-1].get(key) == value for key, value in event.items()):
        history[-1]["count"] = min(20, history[-1].get("count", 1) + 1)
    else:
        history.append(event)
    state["recent_errors"] = history[-8:]
    return _save(root, user_id, state)


def record_transformer_coach_turn(root: Path, user_id: str, stage: int, student_text: str,
                                  feedback: str, source: str) -> dict:
    state = load_transformer_lesson(root, user_id)
    if state["stage"] != stage:
        return state
    history = state.setdefault("coach_history", [])
    history.append({"stage": stage, "student_text": student_text[:500],
                    "feedback": feedback[:600], "source": source})
    state["coach_history"] = history[-6:]
    return _save(root, user_id, state)


def advance_transformer_lesson(root: Path, user_id: str, payload: dict,
                               run_compare, checkpoint_digest, check_expression) -> dict:
    action = payload.get("action")
    if action == "reset":
        return _save(root, user_id, {"version": 1, "stage": 0})
    state = load_transformer_lesson(root, user_id)
    stage = state["stage"]
    if action == "hint" and stage < 9:
        hints = state.setdefault("hints", {})
        hints[str(stage)] = min(3, hints.get(str(stage), 0) + 1)
        return _save(root, user_id, state)
    if action == "predict" and stage == 0:
        state["prediction"] = _prediction(payload.get("prediction"), "运行前预测")
        state["stage"] = 1
    elif action == "run" and stage == 1:
        state["main"] = _checked_run(FIRST_TEXT, run_compare, checkpoint_digest)
        state["stage"] = 2
    elif action == "evidence" and stage == 2:
        run = state["main"]["result"]
        input_row = run["input"]
        if _integer(payload.get("valid_count"), "有效词元数") != input_row["valid_token_count"]:
            raise ValueError("有效词元数不符；先在输入序列中找第一个 PAD 的位置")
        if _integer(payload.get("first_pad"), "首个 PAD 索引") != input_row["first_pad_index"]:
            raise ValueError("首个 PAD 索引不符；有效词元索引从 0 开始，首个 PAD 索引等于有效词元数")
        if _integer(payload.get("pad_count"), "PAD 数量") != input_row["pad_token_count"]:
            raise ValueError("PAD 数量不符；最大长度减去有效词元数")
        masked = run["attention"]["masked"]["pad_attention_mass"]
        unmasked = run["attention"]["unmasked"]["pad_attention_mass"]
        _near(payload.get("masked_mass"), masked, "有 mask 时 PAD 列总权重")
        _near(payload.get("unmasked_mass"), unmasked, "无 mask 时 PAD 列总权重")
        if type(payload.get("label_changed")) is not bool or payload["label_changed"] != run["prediction"]["label_changed"]:
            raise ValueError("分类是否改变的判断不符；请分别读取有无 mask 的预测类别，不要只凭注意力权重猜测")
        class_label = run["prediction"]["masked"]["label"]
        probability_delta = run["prediction"]["probability_delta_masked_minus_unmasked"][class_label]
        _near(payload.get("probability_delta"), probability_delta, f"{class_label}类的概率差")
        state["main_evidence"] = {"valid_count": input_row["valid_token_count"],
                                  "first_pad": input_row["first_pad_index"], "pad_count": input_row["pad_token_count"],
                                  "masked_mass": masked, "unmasked_mass": unmasked,
                                  "label_changed": run["prediction"]["label_changed"],
                                  "probability_class": class_label, "probability_delta": probability_delta}
        state["stage"] = 3
    elif action == "code" and stage == 3:
        expression = _text(payload.get("expression"), "Mask 条件", 1, 100)
        checked = check_expression(expression)
        if not checked["correct"]:
            raise ValueError(checked["message"])
        state["code_expression"] = expression
        state["stage"] = 4
    elif action == "explain" and stage == 4:
        state["explanation"] = {
            "attention": _text(payload.get("attention"), "注意力变化解释"),
            "prediction": _text(payload.get("prediction"), "分类变化解释"),
            "limit": _text(payload.get("limit"), "结论边界"),
        }
        state["stage"] = 5
    elif action == "transfer_predict" and stage == 5:
        state["transfer_prediction"] = _prediction(payload.get("prediction"), "迁移预测")
        state["stage"] = 6
    elif action == "transfer_run" and stage == 6:
        if checkpoint_digest() != state["main"]["checkpoint_digest"]:
            raise ValueError("模型权重已改变；请重新开始本节，以免把两版 checkpoint 混作同一次实验")
        state["transfer"] = _checked_run(TRANSFER_TEXT, run_compare, checkpoint_digest)
        state["stage"] = 7
    elif action == "transfer_evidence" and stage == 7:
        run = state["transfer"]["result"]
        if _integer(payload.get("transfer_first_pad"), "新句首个 PAD 索引") != run["input"]["first_pad_index"]:
            raise ValueError("请重新数新句的有效词元；不要沿用第一句的 PAD 起点")
        _near(payload.get("transfer_unmasked_mass"), run["attention"]["unmasked"]["pad_attention_mass"],
              "新句无 mask 的 PAD 列总权重")
        if type(payload.get("transfer_label_changed")) is not bool or payload["transfer_label_changed"] != run["prediction"]["label_changed"]:
            raise ValueError("请对照新句自己的两组预测类别；换句结果不能直接沿用原句")
        class_label = run["prediction"]["masked"]["label"]
        probability_delta = run["prediction"]["probability_delta_masked_minus_unmasked"][class_label]
        _near(payload.get("transfer_probability_delta"), probability_delta, f"新句{class_label}类的概率差")
        state["transfer_evidence"] = {"first_pad": run["input"]["first_pad_index"],
                                      "masked_mass": run["attention"]["masked"]["pad_attention_mass"],
                                      "unmasked_mass": run["attention"]["unmasked"]["pad_attention_mass"],
                                      "label_changed": run["prediction"]["label_changed"],
                                      "probability_class": class_label, "probability_delta": probability_delta}
        state["stage"] = 8
    elif action == "boundary_predict" and stage == 8 and not state.get("boundary_prediction"):
        state["boundary_prediction"] = _prediction(payload.get("prediction"), "无 PAD 负对照预测")
    elif action == "boundary_run" and stage == 8 and state.get("boundary_prediction") and not state.get("boundary"):
        if checkpoint_digest() != state["main"]["checkpoint_digest"]:
            raise ValueError("模型权重已改变；请重新开始本节，负对照必须沿用原 checkpoint")
        state["boundary"] = _checked_run(NO_PAD_TEXT, run_compare, checkpoint_digest, require_pad=False)
    elif action == "boundary_evidence" and stage == 8 and state.get("boundary") and not state.get("boundary_evidence"):
        run = state["boundary"]["result"]
        if _integer(payload.get("boundary_valid_count"), "负对照有效词元数") != run["input"]["valid_token_count"]:
            raise ValueError("请核对负对照的有效长度；这条人为构造的文本应填满模型输入")
        top_key = run["attention"]["masked"]["top_valid_keys"][0]["index"]
        if _integer(payload.get("boundary_top_key"), "负对照最强键位置") != top_key:
            raise ValueError("请看查询位置 0、头 0 的 top valid key；不要把它误写成 PAD 位置")
        max_delta = max(abs(value) for value in run["prediction"]["probability_delta_masked_minus_unmasked"].values())
        _near(payload.get("boundary_max_delta"), max_delta, "负对照最大类别概率差")
        if type(payload.get("boundary_label_changed")) is not bool or payload["boundary_label_changed"] != run["prediction"]["label_changed"]:
            raise ValueError("请对照负对照的两组类别；没有 PAD 时遮挡条件不应改变本次预测")
        state["boundary_evidence"] = {"valid_count": run["input"]["valid_token_count"],
                                       "top_key": top_key, "max_probability_delta": max_delta,
                                       "label_changed": run["prediction"]["label_changed"]}
    elif action == "finish" and stage == 8:
        if not state.get("boundary_evidence"):
            raise ValueError("先完成无 PAD 的负对照并核对证据，再写最终实验记录")
        reflection = _text(payload.get("reflection"), "实验记录", 40, 1200)
        next_test = {"question": _text(payload.get("next_question"), "下一次研究问题", 8, 300),
                     "change": _text(payload.get("next_change"), "下一次唯一改动", 8, 300),
                     "controls": _text(payload.get("next_controls"), "下一次固定条件", 8, 300),
                     "measure": _text(payload.get("next_measure"), "下一次观察或评价量", 8, 300)}
        state["reflection"] = reflection
        state["next_test"] = next_test
        state["stage"] = 9
    else:
        raise ValueError("请按当前实验步骤操作，或刷新页面读取已保存进度")
    return _save(root, user_id, state)
