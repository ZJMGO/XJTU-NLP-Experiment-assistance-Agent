"""Guided, account-scoped Word2Vec window experiment."""
from __future__ import annotations

from collections import Counter
from pathlib import Path

from .word2vec import MIN_COUNT, _make_examples, load_training_sentences, trace_word2vec
from .state_store import lesson_validator, load_lesson_state, save_lesson_state

WINDOWS = (1, 2, 3)
EPOCHS = 4
LEARNING_RATE = 0.1
STAGES = ("运行前预测", "运行基线", "核对训练目标", "运行窗口对照", "引用样本证据",
          "解释与边界", "迁移预测", "迁移运行", "写实验记录", "已完成")
STATE_VALIDATOR = lesson_validator(STAGES, {
    0: {"preview": dict}, 1: {"prediction": str}, 2: {"baseline": dict},
    3: {"baseline_evidence": dict}, 4: {"comparison": dict},
    5: {"comparison_evidence": dict}, 6: {"explanation": dict},
    7: {"transfer_prediction": str}, 8: {"transfer": dict},
}, {"reflection": str})


def _path(root: Path, user_id: str) -> Path:
    return root / user_id / "word2vec_lesson.json"


def _preview() -> dict:
    sentences = load_training_sentences()
    counts = Counter(word for sentence in sentences for word in sentence)
    vocabulary = sorted(word for word, count in counts.items() if count >= MIN_COUNT)
    base, _ = _make_examples(sentences, vocabulary, WINDOWS[0])
    wider, _ = _make_examples(sentences, vocabulary, WINDOWS[1])
    widest, _ = _make_examples(sentences, vocabulary, WINDOWS[2])
    wider_positions = {(sentence, center): context for context, _, sentence, center in wider[:12]}
    widest_positions = {(sentence, center): context for context, _, sentence, center in widest[:12]}
    for context, target, sentence, center in base[:12]:
        later = wider_positions.get((sentence, center))
        final = widest_positions.get((sentence, center))
        if later and final and len(context) >= 2 and len(later) > len(context) and len(final) > len(later):
            return {"sentence_index": sentence, "center_index": center,
                    "center": vocabulary[target], "sentence": list(sentences[sentence]),
                    "sample_key": f"{sentence}:{center}"}
    raise ValueError("当前语料前 12 个样本未找到适合三档窗口对照的中心词")


def load_word2vec_lesson(root: Path, user_id: str) -> dict:
    return load_lesson_state(_path(root, user_id), STAGES,
                             lambda: {"stage": 0, "stage_name": STAGES[0], "version": 1,
                                      "preview": _preview()}, STATE_VALIDATOR)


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


def _run(window: int) -> dict:
    result = trace_word2vec(window=window, epochs=EPOCHS, learning_rate=LEARNING_RATE)
    return {"window": window, "epochs": EPOCHS, "learning_rate": LEARNING_RATE,
            "vocabulary": result["vocabulary"], "vocabulary_size": result["vocabulary_size"],
            "vector_size": result["vector_size"],
            "training_sample_count": result["training_sample_count"],
            "aligned_samples": result["aligned_samples"],
            "loss_history": result["loss_history"],
            "sentence_count": result["corpus"]["sentence_count"]}


def _sample(run: dict, preview: dict) -> dict:
    return next(item for item in run["aligned_samples"]
                if item["sentence_index"] == preview["sentence_index"]
                and item["center_index"] == preview["center_index"])


def record_word2vec_lesson_error(root: Path, user_id: str, action: str, message: str, payload: dict) -> dict:
    state = load_word2vec_lesson(root, user_id)
    event = {"stage": state["stage"], "action": str(action)[:40], "message": message[:260]}
    for key in ("center_id", "context_count", "cbow_count", "skipgram_count"):
        value = payload.get(key)
        if type(value) is int and 0 <= value <= 100000:
            event[key] = value
    history = state.setdefault("recent_errors", [])
    if history and all(history[-1].get(key) == value for key, value in event.items()):
        history[-1]["count"] = min(20, history[-1].get("count", 1) + 1)
    else:
        history.append(event)
    state["recent_errors"] = history[-8:]
    return _save(root, user_id, state)


def record_word2vec_coach_turn(root: Path, user_id: str, stage: int, student_text: str,
                               feedback: str, source: str) -> dict:
    state = load_word2vec_lesson(root, user_id)
    if state["stage"] != stage:
        return state
    history = state.setdefault("coach_history", [])
    history.append({"stage": stage, "student_text": student_text[:500],
                    "feedback": feedback[:600], "source": source})
    state["coach_history"] = history[-6:]
    return _save(root, user_id, state)


def advance_word2vec_lesson(root: Path, user_id: str, payload: dict) -> dict:
    action = payload.get("action")
    if action == "reset":
        return _save(root, user_id, {"stage": 0, "version": 1, "preview": _preview()})
    state = load_word2vec_lesson(root, user_id)
    stage = state["stage"]
    if action == "hint" and stage < 9:
        hints = state.setdefault("hints", {})
        key = str(stage)
        hints[key] = min(3, hints.get(key, 0) + 1)
        return _save(root, user_id, state)
    if action == "predict" and stage == 0:
        state["prediction"] = _prediction(payload.get("prediction"), "运行前预测")
        state["stage"] = 1
    elif action == "baseline" and stage == 1:
        state["baseline"] = _run(WINDOWS[0])
        state["stage"] = 2
    elif action == "baseline_evidence" and stage == 2:
        sample = _sample(state["baseline"], state["preview"])
        center = _text(payload.get("center"), "中心词", 1, 30)
        center_id = _integer(payload.get("center_id"), "中心词 ID")
        contexts = _integer(payload.get("context_count"), "上下文词数")
        if center != sample["center"] or center_id != state["baseline"]["vocabulary"].index(sample["center"]) or contexts != len(sample["context"]):
            raise ValueError("请核对中心词、词表 ID 与有效上下文词数。ID 是查向量表的编号；CBOW 和 Skip-gram 的目标方向不同")
        state["baseline_evidence"] = {"center": center, "center_id": center_id,
                                      "vector_size": state["baseline"]["vector_size"], "context": sample["context"],
                                      "cbow_examples_here": 1, "skipgram_examples_here": contexts}
        state["stage"] = 3
    elif action == "compare" and stage == 3:
        state["comparison"] = _run(WINDOWS[1])
        state["stage"] = 4
    elif action == "compare_evidence" and stage == 4:
        before = _sample(state["baseline"], state["preview"])
        after = _sample(state["comparison"], state["preview"])
        added = list((Counter(after["context"]) - Counter(before["context"])).elements())
        word = _text(payload.get("added_word"), "新增上下文词", 1, 30)
        cbow_count = _integer(payload.get("cbow_count"), "CBOW 样本数")
        skipgram_count = _integer(payload.get("skipgram_count"), "Skip-gram 样本数")
        totals = state["comparison"]["training_sample_count"]
        if word not in added:
            raise ValueError("所选词不是这个中心位置从窗口 ±1 扩大到 ±2 后新增的上下文；请对照同一位置的两组词列表")
        if cbow_count != totals["cbow"] or skipgram_count != totals["skipgram"]:
            raise ValueError("样本总数不符。CBOW 每个有效中心位置对应一个目标；Skip-gram 为每个可用上下文词分别生成目标")
        state["comparison_evidence"] = {"added_word": word, "baseline_context": before["context"],
                                        "comparison_context": after["context"],
                                        "baseline_totals": state["baseline"]["training_sample_count"],
                                        "comparison_totals": totals}
        state["stage"] = 5
    elif action == "explain" and stage == 5:
        state["explanation"] = {"sample_change": _text(payload.get("sample_change"), "同一位置变化"),
                                "training_unit": _text(payload.get("training_unit"), "两种样本单位"),
                                "limit": _text(payload.get("limit"), "结论边界")}
        state["stage"] = 6
    elif action == "transfer_predict" and stage == 6:
        state["transfer_prediction"] = _prediction(payload.get("prediction"), "迁移预测")
        state["stage"] = 7
    elif action == "transfer_run" and stage == 7:
        state["transfer"] = _run(WINDOWS[2])
        state["stage"] = 8
    elif action == "finish" and stage == 8:
        before = _sample(state["comparison"], state["preview"])
        after = _sample(state["transfer"], state["preview"])
        added = list((Counter(after["context"]) - Counter(before["context"])).elements())
        word = _text(payload.get("transfer_word"), "迁移新增词", 1, 30)
        if word not in added:
            raise ValueError("请选择同一中心位置从窗口 ±2 扩到 ±3 后真正新增的上下文词")
        reflection = _text(payload.get("reflection"), "实验记录", 40, 1200)
        next_test = {
            "question": _text(payload.get("next_question"), "下一次研究问题", 8, 300),
            "change": _text(payload.get("next_change"), "下一次唯一改动", 8, 300),
            "controls": _text(payload.get("next_controls"), "下一次固定条件", 8, 300),
            "measure": _text(payload.get("next_measure"), "下一次观察或评价量", 8, 300),
        }
        state["transfer_evidence"] = {"added_word": word, "before_context": before["context"],
                                      "after_context": after["context"],
                                      "before_totals": state["comparison"]["training_sample_count"],
                                      "after_totals": state["transfer"]["training_sample_count"]}
        state["reflection"] = reflection
        state["next_test"] = next_test
        state["stage"] = 9
    else:
        raise ValueError("当前步骤不能执行此操作；请刷新页面查看已保存进度")
    return _save(root, user_id, state)
