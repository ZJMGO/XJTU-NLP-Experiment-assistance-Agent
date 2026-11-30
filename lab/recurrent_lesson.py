"""Guided recurrent-state experiment using fixed, model-specific checkpoints."""
from __future__ import annotations

import hashlib
import math
from pathlib import Path

from .rnn import CHECKPOINT as RNN_CHECKPOINT, load_rnn_checkpoint, trace_rnn
from .lstm import CHECKPOINT as LSTM_CHECKPOINT, load_lstm_checkpoint, trace_lstm
from .gru import CHECKPOINT as GRU_CHECKPOINT, load_gru_checkpoint, trace_gru
from .state_store import lesson_validator, load_lesson_state, save_lesson_state

BASE_TEXT = "这家店很好"
FIRST_CHANGE_TEXT = "那家店很好"
TRANSFER_CHANGE_TEXT = "这家店挺好"
MODELS = {
    "rnn": (RNN_CHECKPOINT, load_rnn_checkpoint, trace_rnn),
    "lstm": (LSTM_CHECKPOINT, load_lstm_checkpoint, trace_lstm),
    "gru": (GRU_CHECKPOINT, load_gru_checkpoint, trace_gru),
}
STAGES = ("运行前预测", "运行 RNN 对照", "引用 RNN 状态证据", "运行门控模型",
          "引用细胞与门值", "解释传播与局限", "迁移预测", "迁移运行",
          "核对新位置", "实验记录", "已完成")
STATE_VALIDATOR = lesson_validator(STAGES, {
    1: {"prediction": str}, 2: {"rnn": dict}, 3: {"rnn_evidence": dict},
    4: {"lstm": dict, "gru": dict}, 5: {"gate_evidence": dict},
    6: {"explanation": dict}, 7: {"transfer_prediction": str},
    8: {"transfer.rnn": dict, "transfer.lstm": dict, "transfer.gru": dict},
    9: {"transfer_evidence": dict},
}, {"reflection": str})


def _path(root: Path, user_id: str) -> Path:
    return root / user_id / "recurrent_lesson.json"


def load_recurrent_lesson(root: Path, user_id: str) -> dict:
    return load_lesson_state(_path(root, user_id), STAGES,
                             lambda: {"stage": 0, "stage_name": STAGES[0], "version": 1}, STATE_VALIDATOR)


def _save(root: Path, user_id: str, state: dict) -> dict:
    return save_lesson_state(_path(root, user_id), state, STAGES, STATE_VALIDATOR)


def _text(value: object, label: str, minimum: int = 8, maximum: int = 500) -> str:
    if not isinstance(value, str) or not minimum <= len(value.strip()) <= maximum:
        raise ValueError(f"{label}须为 {minimum}–{maximum} 个字符")
    return value.strip()


def _prediction(value: object, label: str) -> str:
    if isinstance(value, str) and value.strip() == "不确定":
        return "不确定"
    return _text(value, label, 8, 400)


def _integer(value: object, label: str) -> int:
    if type(value) is not int or value < 0:
        raise ValueError(f"{label}须为非负整数")
    return value


def _number(value: object, label: str) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or value < 0:
        raise ValueError(f"{label}须为非负数值")
    return float(value)


def _digest(path: Path) -> str:
    if not path.exists():
        raise FileNotFoundError(f"缺少课程固定权重 {path.name}；请先生成相应模型权重")
    return hashlib.sha256(path.read_bytes()).hexdigest()[:16]


def _trace_pair(model_id: str, change_text: str, expected_digest: str | None = None) -> dict:
    checkpoint, loader, tracer = MODELS[model_id]
    digest = _digest(checkpoint)
    if expected_digest is not None and digest != expected_digest:
        raise ValueError(f"{model_id.upper()} 课程权重已变化，请重新开始本节，以免混用两版 checkpoint")
    model, vocab = loader()
    before = tracer(model, vocab, BASE_TEXT)
    after = tracer(model, vocab, change_text)
    if before["truncated"] or after["truncated"] or before["unknown_tokens"] or after["unknown_tokens"]:
        raise ValueError("固定例句必须长度完整且无未知词元；请检查课程权重词表")
    if len(before["tokens"]) != len(after["tokens"]):
        raise ValueError("对照句必须具有相同的有效 token 数")
    changed = [index for index, (left, right) in enumerate(zip(before["tokens"], after["tokens"]))
               if left != right]
    if len(changed) != 1:
        raise ValueError("对照句必须只改变一个词元")

    def differences(key: str) -> list[float]:
        return [round(math.dist(left[key], right[key]), 4)
                for left, right in zip(before["steps"], after["steps"])]

    result = {"model": model_id, "checkpoint": checkpoint.name, "checkpoint_digest": digest,
              "base_text": BASE_TEXT, "change_text": change_text, "tokens_before": before["tokens"],
              "tokens_after": after["tokens"], "ids_before": before["ids"], "ids_after": after["ids"],
              "changed_index": changed[0], "hidden_deltas": differences("hidden"),
              "probabilities_before": before["probabilities"],
              "probabilities_after": after["probabilities"], "labels": before["labels"],
              "hidden_dim": before["hidden_dim"]}
    if model_id == "lstm":
        result["cell_deltas"] = differences("cell")
        result["input_gate_deltas"] = differences("input_gate")
        result["forget_gate_deltas"] = differences("forget_gate")
    elif model_id == "gru":
        result["update_gate_deltas"] = differences("update_gate")
        result["reset_gate_deltas"] = differences("reset_gate")
    return result


def _near(value: object, expected: float, label: str) -> None:
    if abs(_number(value, label) - expected) > 0.002:
        raise ValueError(f"{label}与本次运行记录不符；请在相同模型、相同位置读取数值，保留至少三位小数")


def record_recurrent_lesson_error(root: Path, user_id: str, action: str, message: str, payload: dict) -> dict:
    state = load_recurrent_lesson(root, user_id)
    event = {"stage": state["stage"], "action": str(action)[:40], "message": message[:260]}
    for key in ("first_index", "last_delta", "cell_delta", "update_delta", "rnn_last_delta"):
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


def record_recurrent_coach_turn(root: Path, user_id: str, stage: int, student_text: str,
                                feedback: str, source: str) -> dict:
    state = load_recurrent_lesson(root, user_id)
    if state["stage"] != stage:
        return state
    history = state.setdefault("coach_history", [])
    history.append({"stage": stage, "student_text": student_text[:500],
                    "feedback": feedback[:600], "source": source})
    state["coach_history"] = history[-6:]
    return _save(root, user_id, state)


def advance_recurrent_lesson(root: Path, user_id: str, payload: dict) -> dict:
    action = payload.get("action")
    if action == "reset":
        return _save(root, user_id, {"stage": 0, "version": 1})
    state = load_recurrent_lesson(root, user_id)
    stage = state["stage"]
    if action == "hint" and stage < 10:
        hints = state.setdefault("hints", {})
        key = str(stage)
        hints[key] = min(3, hints.get(key, 0) + 1)
        return _save(root, user_id, state)
    if action == "predict" and stage == 0:
        state["prediction"] = _prediction(payload.get("prediction"), "运行前预测")
        state["stage"] = 1
    elif action == "run_rnn" and stage == 1:
        state["rnn"] = _trace_pair("rnn", FIRST_CHANGE_TEXT)
        state["stage"] = 2
    elif action == "rnn_evidence" and stage == 2:
        run = state["rnn"]
        if _integer(payload.get("first_index"), "首个改变位置") != run["changed_index"]:
            raise ValueError("先找两句唯一不同的词元位置；该位置之前输入及隐藏状态应相同")
        _near(payload.get("last_delta"), run["hidden_deltas"][-1], "末位置隐藏状态距离")
        state["rnn_evidence"] = {"first_index": run["changed_index"],
                                 "last_delta": run["hidden_deltas"][-1]}
        state["stage"] = 3
    elif action == "run_gated" and stage == 3:
        state["lstm"] = _trace_pair("lstm", FIRST_CHANGE_TEXT)
        state["gru"] = _trace_pair("gru", FIRST_CHANGE_TEXT)
        state["stage"] = 4
    elif action == "gate_evidence" and stage == 4:
        lstm, gru = state["lstm"], state["gru"]
        index = lstm["changed_index"]
        _near(payload.get("cell_delta"), lstm["cell_deltas"][index], "LSTM 改动位置细胞状态距离")
        _near(payload.get("update_delta"), gru["update_gate_deltas"][index], "GRU 改动位置更新门距离")
        state["gate_evidence"] = {"index": index, "lstm_cell_delta": lstm["cell_deltas"][index],
                                  "gru_update_delta": gru["update_gate_deltas"][index]}
        state["stage"] = 5
    elif action == "explain" and stage == 5:
        state["explanation"] = {"observation": _text(payload.get("observation"), "状态观察"),
                                "mechanism": _text(payload.get("mechanism"), "递推解释"),
                                "limit": _text(payload.get("limit"), "结论边界")}
        state["stage"] = 6
    elif action == "transfer_predict" and stage == 6:
        state["transfer_prediction"] = _prediction(payload.get("prediction"), "迁移预测")
        state["stage"] = 7
    elif action == "transfer_run" and stage == 7:
        state["transfer"] = {model_id: _trace_pair(model_id, TRANSFER_CHANGE_TEXT,
                                                    state[model_id]["checkpoint_digest"])
                             for model_id in MODELS}
        state["stage"] = 8
    elif action == "transfer_evidence" and stage == 8:
        first = _integer(payload.get("first_index"), "迁移首次改变位置")
        if any(run["changed_index"] != first for run in state["transfer"].values()):
            raise ValueError("核对迁移句唯一改变的词元位置，别把原句的首字位置带到新对照")
        _near(payload.get("rnn_last_delta"), state["transfer"]["rnn"]["hidden_deltas"][-1],
              "迁移 RNN 末位置距离")
        state["transfer_evidence"] = {"first_index": first,
                                      "rnn_last_delta": state["transfer"]["rnn"]["hidden_deltas"][-1]}
        state["stage"] = 9
    elif action == "finish" and stage == 9:
        reflection = _text(payload.get("reflection"), "实验记录", 40, 1200)
        next_test = {
            "question": _text(payload.get("next_question"), "下一次研究问题", 8, 300),
            "change": _text(payload.get("next_change"), "下一次唯一改动", 8, 300),
            "controls": _text(payload.get("next_controls"), "下一次固定条件", 8, 300),
            "measure": _text(payload.get("next_measure"), "下一次观察或评价量", 8, 300),
        }
        state["reflection"] = reflection
        state["next_test"] = next_test
        state["stage"] = 10
    else:
        raise ValueError("当前步骤不能执行此操作；请刷新页面查看已保存进度")
    return _save(root, user_id, state)
