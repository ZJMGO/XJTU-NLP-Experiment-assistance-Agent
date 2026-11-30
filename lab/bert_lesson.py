"""Guided, controlled BERT MLM experiment; calculations remain in bert.py."""
from __future__ import annotations

import math
from pathlib import Path
from .state_store import lesson_validator, load_lesson_state, save_lesson_state

MAIN_A = "我今天心情很[MASK]，想出去走走。"
MAIN_B = "我今天心情很[MASK]，收到好消息。"
TRANSFER_A = "这道菜味道很[MASK]，我想再来一次。"
TRANSFER_B = "这道菜味道很[MASK]，我想马上离开。"
LAYER = 6
HEAD = 0
STAGES = ("运行前预测", "运行右侧上下文对照", "核对同一候选的概率", "解释机制与边界",
          "新句对照前预测", "运行新句对照", "核对迁移证据", "实验报告与下一次计划", "已完成")
STATE_VALIDATOR = lesson_validator(STAGES, {
    1: {"prediction": str}, 2: {"main": dict}, 3: {"main_evidence": dict},
    4: {"explanation": dict}, 5: {"transfer_prediction": str},
    6: {"transfer": dict}, 7: {"transfer_evidence": dict},
}, {"reflection": str})


def _path(root: Path, user_id: str) -> Path:
    return root / user_id / "bert_lesson.json"


def load_bert_lesson(root: Path, user_id: str) -> dict:
    return load_lesson_state(_path(root, user_id), STAGES,
                             lambda: {"version": 1, "stage": 0, "stage_name": STAGES[0]}, STATE_VALIDATOR)


def _save(root: Path, user_id: str, state: dict) -> dict:
    return save_lesson_state(_path(root, user_id), state, STAGES, STATE_VALIDATOR)


def _text(value: object, label: str, minimum: int = 8, maximum: int = 700) -> str:
    if not isinstance(value, str) or not minimum <= len(value.strip()) <= maximum:
        raise ValueError(f"{label}须为 {minimum}–{maximum} 个字符")
    return value.strip()


def _prediction(value: object, label: str) -> str:
    return "不确定" if isinstance(value, str) and value.strip() == "不确定" else _text(value, label)


def _integer(value: object, label: str) -> int:
    if type(value) is not int or value < 0:
        raise ValueError(f"{label}须为非负整数")
    return value


def _near(value: object, expected: float, label: str) -> None:
    if type(value) not in (int, float) or not math.isfinite(value) or abs(value - expected) > 0.0005:
        raise ValueError(f"{label}与真实运行不符；请填写 0–1 小数，保留至少四位")


def _run_pair(text_a: str, text_b: str, run_trace) -> dict:
    if text_a.split("[MASK]")[0] != text_b.split("[MASK]")[0]:
        raise ValueError("两条预置文本的左侧上下文不同")
    first = run_trace(text_a, None)
    predictions = first.get("masked_predictions") or []
    if not predictions:
        raise ValueError("BERT 没有返回遮盖候选")
    candidate = predictions[0]
    second = run_trace(text_b, [candidate["id"]])
    tokens_a, tokens_b = first["tokens"], second["tokens"]
    mask_index = first["mask_index"]
    if (first["model"]["checkpoint"] != second["model"]["checkpoint"]
            or len(tokens_a) != len(tokens_b) or mask_index != second["mask_index"]
            or tokens_a[:mask_index + 1] != tokens_b[:mask_index + 1]):
        raise ValueError("BERT 对照不满足同 checkpoint、同左侧词元、同掩码位置及等长输入")
    candidate_b = next((item for item in second.get("candidate_probabilities", [])
                        if item["id"] == candidate["id"]), None)
    if candidate_b is None:
        raise ValueError("未取得同一候选在第二句中的准确概率")
    for item in (candidate, candidate_b):
        if not 0 <= item["probability"] <= 1:
            raise ValueError("BERT 返回的候选概率无效")
    def right_mass(trace: dict) -> float:
        index = trace["mask_index"]
        return round(sum(trace["attention"][index][index + 1:-1]), 4)
    return {"text_a": text_a, "text_b": text_b, "tokens_a": tokens_a, "tokens_b": tokens_b,
            "mask_index": mask_index, "token_count": len(tokens_a), "checkpoint": first["model"]["checkpoint"],
            "layer": LAYER, "head": HEAD,
            "candidate": {"id": candidate["id"], "token": candidate["token"],
                          "probability_a": candidate["probability"],
                          "probability_b": candidate_b["probability"],
                          "delta_b_minus_a": candidate_b["probability"] - candidate["probability"]},
            "top_a": predictions[0]["token"], "top_b": second["masked_predictions"][0]["token"],
            "right_attention_mass_a": right_mass(first), "right_attention_mass_b": right_mass(second)}


def record_bert_lesson_error(root: Path, user_id: str, action: str, message: str) -> dict:
    state = load_bert_lesson(root, user_id)
    errors = state.setdefault("recent_errors", [])
    errors.append({"stage": state["stage"], "action": str(action)[:40], "message": message[:260]})
    state["recent_errors"] = errors[-8:]
    return _save(root, user_id, state)


def record_bert_coach_turn(root: Path, user_id: str, stage: int, question: str,
                           feedback: str, source: str) -> dict:
    state = load_bert_lesson(root, user_id)
    if state["stage"] != stage:
        return state
    turns = state.setdefault("coach_history", [])
    turns.append({"stage": stage, "student_text": question[:500], "feedback": feedback[:600], "source": source})
    state["coach_history"] = turns[-6:]
    return _save(root, user_id, state)


def advance_bert_lesson(root: Path, user_id: str, payload: dict, run_trace) -> dict:
    action = payload.get("action")
    if action == "reset":
        return _save(root, user_id, {"version": 1, "stage": 0})
    state = load_bert_lesson(root, user_id)
    stage = state["stage"]
    if action == "hint" and stage < 8:
        hints = state.setdefault("hints", {})
        hints[str(stage)] = min(3, hints.get(str(stage), 0) + 1)
        return _save(root, user_id, state)
    if action == "predict" and stage == 0:
        state["prediction"] = _prediction(payload.get("prediction"), "原句预测")
        state["stage"] = 1
    elif action == "run" and stage == 1:
        state["main"] = _run_pair(MAIN_A, MAIN_B, run_trace)
        state["stage"] = 2
    elif action == "evidence" and stage == 2:
        run = state["main"]
        if _integer(payload.get("mask_index"), "[MASK] 索引") != run["mask_index"]:
            raise ValueError("[MASK] 索引不符；请核对 A、B 的 WordPiece 序列")
        if _integer(payload.get("token_count"), "词元总数") != run["token_count"]:
            raise ValueError("词元总数不符；注意 [CLS] 和 [SEP] 也占位置")
        if _integer(payload.get("candidate_id"), "固定候选 ID") != run["candidate"]["id"]:
            raise ValueError("请沿用 A 的首位候选 ID，而不是把 B 的首位候选当成同一个词")
        _near(payload.get("probability_a"), run["candidate"]["probability_a"], "A 的候选概率")
        _near(payload.get("probability_b"), run["candidate"]["probability_b"], "B 中同一候选的概率")
        state["main_evidence"] = {"mask_index": run["mask_index"], "token_count": run["token_count"],
                                  "candidate_id": run["candidate"]["id"],
                                  "probability_a": run["candidate"]["probability_a"],
                                  "probability_b": run["candidate"]["probability_b"]}
        state["stage"] = 3
    elif action == "explain" and stage == 3:
        state["explanation"] = {"observation": _text(payload.get("observation"), "实测变化", 12),
                                "mechanism": _text(payload.get("mechanism"), "上下文机制", 12),
                                "limit": _text(payload.get("limit"), "结论边界", 12)}
        state["stage"] = 4
    elif action == "transfer_predict" and stage == 4:
        state["transfer_prediction"] = _prediction(payload.get("prediction"), "迁移预测")
        state["stage"] = 5
    elif action == "transfer_run" and stage == 5:
        state["transfer"] = _run_pair(TRANSFER_A, TRANSFER_B, run_trace)
        if state["transfer"]["checkpoint"] != state["main"]["checkpoint"]:
            raise ValueError("两次实验使用的 BERT checkpoint 不同，请重新开始")
        state["stage"] = 6
    elif action == "transfer_evidence" and stage == 6:
        run = state["transfer"]
        if _integer(payload.get("candidate_id"), "新句固定候选 ID") != run["candidate"]["id"]:
            raise ValueError("迁移任务应重新选择新 A 的候选，不沿用上一组的词表 ID")
        _near(payload.get("probability_a"), run["candidate"]["probability_a"], "新 A 的候选概率")
        _near(payload.get("probability_b"), run["candidate"]["probability_b"], "新 B 的候选概率")
        state["transfer_evidence"] = {"candidate_id": run["candidate"]["id"],
                                      "probability_a": run["candidate"]["probability_a"],
                                      "probability_b": run["candidate"]["probability_b"]}
        state["stage"] = 7
    elif action == "finish" and stage == 7:
        state["reflection"] = _text(payload.get("reflection"), "实验结论与局限", 40, 1200)
        state["next_test"] = {"question": _text(payload.get("next_question"), "下次研究问题"),
                              "change": _text(payload.get("next_change"), "唯一改动"),
                              "controls": _text(payload.get("next_controls"), "固定条件"),
                              "measure": _text(payload.get("next_measure"), "评价量")}
        state["stage"] = 8
    else:
        raise ValueError("请按当前 BERT 实验步骤操作，或刷新页面读取保存的进度")
    return _save(root, user_id, state)
