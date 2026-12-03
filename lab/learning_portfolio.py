"""Compact, account-scoped record of the student's guided experiments."""
from __future__ import annotations

import math
from functools import partial
from pathlib import Path

from .applied_lesson import STAGES as APPLIED_STAGES, load_lesson as load_applied_lesson
from .ngram_lesson import load_lesson
from .bpe_lesson import load_bpe_lesson
from .word2vec_lesson import load_word2vec_lesson
from .recurrent_lesson import load_recurrent_lesson
from .transformer_lesson import load_transformer_lesson
from .bert_lesson import load_bert_lesson


APPLIED_COURSE_TITLES = {
    "hmm": "HMM / Viterbi",
    "text-classifier": "TF-IDF / 朴素贝叶斯",
    "decoder": "因果 Decoder / Top-k",
    "pcfg": "PCFG / CKY",
}
APPLIED_COURSES = tuple(
    (model, title, len(APPLIED_STAGES) - 1, partial(load_applied_lesson, model=model))
    for model, title in APPLIED_COURSE_TITLES.items()
)
COURSES = (
    ("ngram", "N-gram / Add-One", 8, load_lesson),
    ("bpe", "BPE", 8, load_bpe_lesson),
    ("word2vec", "Word2Vec", 9, load_word2vec_lesson),
    ("recurrent", "RNN / LSTM / GRU", 10, load_recurrent_lesson),
    ("transformer", "Transformer Padding Mask", 9, load_transformer_lesson),
)


def _display_number(value: object) -> object:
    if value is None:
        return "未记录"
    if isinstance(value, (int, float)) and not isinstance(value, bool) and not math.isfinite(value):
        return "∞" if value > 0 else "未定义"
    return value


def _ngram_perplexity(trace: dict) -> object:
    if "perplexity" not in trace:
        return "未记录"
    value = trace["perplexity"]
    zeros = trace.get("zero_probability_steps")
    # The actual trace API represents an infinite perplexity as JSON null.
    # Infer infinity only when the same saved run confirms a zero event.
    if value is None and type(zeros) is int and zeros > 0:
        return "∞"
    return _display_number(value)


def _verified_ngram(state: dict) -> list[dict]:
    evidence = state.get("evidence") or {}
    rows = []
    if state.get("baseline") and state.get("comparison"):
        before = state["baseline"]["trace"]
        after = state["comparison"]["trace"]
        rows.append({"label": "同句零概率位置（无平滑 → Add-One）",
                     "value": f"{_display_number(before.get('zero_probability_steps'))} → {_display_number(after.get('zero_probability_steps'))}"})
        rows.append({"label": "同句困惑度（无平滑 → Add-One）",
                     "value": f"{_ngram_perplexity(before)} → {_ngram_perplexity(after)}"})
    for name, label in (("unseen", "未见组合"), ("seen", "已见组合")):
        if name in evidence:
            item = evidence[name]
            rows.append({"label": label,
                         "value": f"{''.join(item['context'])} → {item['token']}；计数 {item['count']}/{item['context_count']}；概率 {item['before']} → {item['after']}"})
    if state.get("transfer_observation"):
        item = state["transfer_observation"]
        rows.append({"label": "换句复验位置",
                     "value": f"索引 {item['index']}；计数 {item['count']}/{item['context_count']}；概率 {item['before']} → {item['after']}"})
    return rows


def _ngram_checks(state: dict) -> dict:
    """Project only the choices and probability saved after student checks."""
    def index(record: object, field: str) -> int | None:
        value = record.get(field) if isinstance(record, dict) else None
        return value if type(value) is int and value >= 0 else None

    evidence = state.get("evidence")
    probability = evidence.get("student_probability") if isinstance(evidence, dict) else None
    return {
        "baseline_index": index(state.get("baseline_observation"), "index"),
        "unseen_index": index(evidence, "unseen_index"),
        "seen_index": index(evidence, "seen_index"),
        "probability": probability if type(probability) in (int, float) and 0 <= probability <= 1 else None,
        "transfer_index": index(state.get("transfer_observation"), "index"),
        "needs_retry": state["stage"] == 3 and any(
            event.get("stage") == 3 and event.get("action") == "evidence"
            for event in state.get("recent_errors", [])
        ),
    }


def _verified_bpe(state: dict) -> list[dict]:
    rows = []
    if state.get("baseline") and state.get("comparison"):
        rows.append({"label": "原句长度（2 → 6 条规则）",
                     "value": f"{state['baseline']['final_sequence_length']} → {state['comparison']['final_sequence_length']}"})
    evidence = state.get("evidence") or {}
    for key, label in (("hit", "原句命中规则"), ("skipped", "原句跳过规则")):
        if key in evidence:
            item = evidence[key]
            rows.append({"label": label,
                         "value": f"#{item['rank']} {' + '.join(item['pair'])}；输入命中 {item['input_count']}；实际替换 {item['replacement_count']}"})
    if state.get("transfer_evidence"):
        item = state["transfer_evidence"]
        rows.append({"label": "换句复验规则",
                     "value": f"#{item['rank']} {' + '.join(item['pair'])}；{item['status']}；实际替换 {item['replacement_count']}"})
    return rows


def _verified_word2vec(state: dict) -> list[dict]:
    rows = []
    for key in ("baseline", "comparison", "transfer"):
        run = state.get(key)
        if run:
            counts = run["training_sample_count"]
            rows.append({"label": f"窗口 ±{run['window']} 的全语料训练样本",
                         "value": f"CBOW {counts['cbow']}；Skip-gram {counts['skipgram']}"})
    if state.get("comparison_evidence"):
        rows.append({"label": "同一位置 ±1 → ±2 新增词",
                     "value": state["comparison_evidence"]["added_word"]})
    if state.get("transfer_evidence"):
        rows.append({"label": "同一位置 ±2 → ±3 新增词",
                     "value": state["transfer_evidence"]["added_word"]})
    return rows


def _verified_recurrent(state: dict) -> list[dict]:
    rows = []
    for key in ("rnn", "lstm", "gru"):
        run = state.get(key)
        if run:
            rows.append({"label": f"{key.upper()} 主对照（同一 checkpoint）",
                         "value": f"首变位置 {run['changed_index']}；末位置隐藏状态距离 {run['hidden_deltas'][-1]:.4f}"})
    if state.get("gate_evidence"):
        item = state["gate_evidence"]
        rows.append({"label": "改动位置的门控证据",
                     "value": f"LSTM 细胞状态距离 {item['lstm_cell_delta']:.4f}；GRU 更新门距离 {item['gru_update_delta']:.4f}"})
    if state.get("transfer_evidence"):
        item = state["transfer_evidence"]
        rows.append({"label": "换位置复验（RNN）",
                     "value": f"首变位置 {item['first_index']}；末位置距离 {item['rnn_last_delta']:.4f}"})
    return rows


def _verified_transformer(state: dict) -> list[dict]:
    rows = []
    for key, label in (("main", "原句同权重对照"), ("transfer", "换句同权重复验"),
                       ("boundary", "无 PAD 负对照")):
        wrapper = state.get(key)
        if not wrapper:
            continue
        run = wrapper["result"]
        rows.append({"label": label,
                     "value": (f"有效词元 {run['input']['valid_token_count']}；"
                               f"PAD 列权重 {run['attention']['masked']['pad_attention_mass']:.4f} → "
                               f"{run['attention']['unmasked']['pad_attention_mass']:.4f}；"
                               f"类别 {run['prediction']['masked']['label']} → {run['prediction']['unmasked']['label']}")})
    if state.get("code_expression"):
        rows.append({"label": "程序已核对的遮挡条件", "value": state["code_expression"]})
    return rows


def _verified_bert(state: dict) -> list[dict]:
    rows = []
    for key, label in (("main", "首组右侧上下文对照"), ("transfer", "换句右侧上下文复验")):
        run = state.get(key)
        if run:
            candidate = run["candidate"]
            rows.append({"label": label,
                         "value": (f"[MASK] 索引 {run['mask_index']}；固定候选 {candidate['token']} "
                                   f"(ID {candidate['id']})；概率 {candidate['probability_a']:.6f} → "
                                   f"{candidate['probability_b']:.6f}")})
    return rows


def _verified_applied(state: dict) -> list[dict]:
    def display(run: dict) -> str:
        value = run["value"]
        return f"{value:.4f}" if isinstance(value, float) else str(value)

    evidence_label = state["lesson"]["evidence_label"]
    rows = []
    for group_label, group in (("原句", state), ("换句复验", state.get("transfer") or {})):
        baseline = group.get("baseline")
        comparison = group.get("comparison")
        if baseline and comparison:
            rows.append({"label": f"{group_label} · {evidence_label}",
                         "value": (f"{display(baseline)} → {display(comparison)}"
                                   f"（运行 {baseline['run_id']} → {comparison['run_id']}）")})
        elif baseline:
            rows.append({"label": f"{group_label}基线 · {evidence_label}",
                         "value": f"{display(baseline)}（运行 {baseline['run_id']}）"})
    return rows


VERIFIED = {"ngram": _verified_ngram, "bpe": _verified_bpe,
            "word2vec": _verified_word2vec, "recurrent": _verified_recurrent,
            "transformer": _verified_transformer, "bert": _verified_bert,
            **dict.fromkeys(APPLIED_COURSE_TITLES, _verified_applied)}

# These are prompts to inspect the student's own run, not judgements of an
# open-ended answer. Keep them aligned with the action at each saved stage.
NEXT_STEP = {
    "ngram": (
        "先写下未见组合在无平滑与 Add-One 下会怎样，并说明准备查哪个计数。",
        "运行无平滑基线，找出第一个概率为零的位置。",
        "只打开 Add-One；在同一句中比较零概率位置和已见组合的概率。",
        "分别引用一个未见组合和一个已见组合的原始计数与概率。",
        "解释 Add-One 怎样重新分配概率，并说明单句困惑度的结论边界。",
        "换句前预测：原句中的现象是否会在另一句出现？",
        "运行换句复验，核对新句中的组合计数及概率。",
        "写结论与局限，设计只改变一个条件的下一次实验。",
    ),
    "bpe": (
        "先预测规则数改变后，哪些相邻片段可能合并。",
        "运行两条规则的基线，记录真实切分长度。",
        "只增加合并规则数，在同一输入上运行对照。",
        "找一条真正命中的规则和一条跳过的规则，核对替换次数。",
        "解释规则被学到与规则在当前输入命中之间的区别。",
        "换句前预测：原规则在新文本里还会命中吗？",
        "运行新句，逐条查规则在新输入中的命中情况。",
        "写结论与局限，说明合并数不等于下游任务质量。",
    ),
    "word2vec": (
        "先预测窗口改变会怎样改变同一中心词的训练上下文。",
        "运行小窗口，观察同一位置的上下文与全语料样本数。",
        "核对 CBOW 和 Skip-gram 各自把什么当成训练目标。",
        "仅扩大窗口；保持语料、中心位置和采样规则相同。",
        "引用同一位置新增的上下文词，再读全语料样本数。",
        "解释样本构造变化，避免用不同目标的损失直接排名。",
        "换窗口前预测同一位置会新增哪些上下文词。",
        "运行迁移对照，查新增词与样本数是否符合预测。",
        "写结论与局限；若要讨论语义质量，另设独立评价。",
    ),
    "recurrent": (
        "先预测改动前后的隐藏状态从哪个位置开始不同。",
        "用同一 RNN 权重运行两句，只改变指定位置的输入。",
        "引用首个改变位置及末位置的状态距离。",
        "分别运行 LSTM 和 GRU 的同模型同权重文本对照。",
        "核对门控或细胞状态，不跨模型比较距离大小。",
        "解释状态传播，并写出单次前向不能证明的结论。",
        "移动输入改动位置前，预测状态差异怎样传播。",
        "在同一模型内运行换位置复验。",
        "引用迁移证据，区分观测与机制推测。",
        "写结论和下一次只改一个条件的计划。",
    ),
    "transformer": (
        "先预测去掉 padding mask 后，PAD 键列会获得多少注意力。",
        "同一文本、同一 checkpoint 运行有无 mask 的前向对照。",
        "核对 PAD 键列总权重和预测概率；类别未变也要记录。",
        "补全布尔遮挡条件，检查它遮挡的是键列。",
        "解释注意力变化与分类变化之间不能直接推出的关系。",
        "换句前预测仍会出现什么现象。",
        "用同一权重运行换句复验。",
        "引用新句的 PAD 权重与分类概率。",
        "完成无 PAD 负对照，再写实验结论与下一次计划。",
    ),
    "bert": (
        "先预测只改右侧上下文时，A 的同一候选概率会怎样。",
        "用预训练模型运行两条文本；若环境缺依赖，先保留预测。",
        "固定 A 的候选 ID，查它在 A 和 B 中各自的准确概率。",
        "分开写实测概率、可能机制和结论边界。",
        "在新句运行前，重新预测新 A 的候选在新 B 中怎样变化。",
        "运行第二组同 checkpoint 的右侧上下文对照。",
        "核对新 A 的候选 ID 和新 B 中同一 ID 的概率。",
        "汇总两组证据，提出只改一项的下一次验证。",
    ),
}
APPLIED_NEXT_STEP = (
    "先写下只改变本节变量时，你预期看到的结果。",
    "运行固定输入与配置的基线。",
    "只改变本节变量，运行同一输入的对照。",
    "回到两次真实轨迹，核对本节要求的两条证据。",
    "用本次证据解释观测结果。",
    "换句前先写下新的预测。",
    "在新句上按相同设置运行两组对照。",
    "整理两组证据与解释，写下本次实验的结论边界。",
)


def _next_step(course_id: str, stage: int, final_stage: int, error: str | None) -> dict:
    if stage >= final_stage:
        return {"title": "复盘结论边界", "instruction":
                "回看自己的预测、实测数值和下一次计划；在新输入上复验时，记录哪些条件没有被这节实验覆盖。",
                "basis": "completed"}
    steps = APPLIED_NEXT_STEP if course_id in APPLIED_COURSE_TITLES else NEXT_STEP[course_id]
    instruction = steps[stage]
    if error:
        return {"title": "先处理当前步骤的程序提示", "instruction": instruction,
                "basis": "program_error"}
    return {"title": "当前最该做的一步", "instruction": instruction,
            "basis": "saved_stage"}


def _record(course_id: str, title: str, final_stage: int, state: dict,
            teacher_context: bool = False) -> dict:
    stage = state["stage"]
    if type(stage) is not int or not 0 <= stage <= final_stage:
        raise ValueError("实验步骤无效")
    transfer = state.get("transfer") or {}
    errors = [item for item in state.get("recent_errors", []) if item.get("stage") == stage]
    record = {"id": course_id, "title": title, "stage": stage,
                        "final_stage": final_stage, "stage_name": state.get("stage_name", ""),
                        "available": True, "error": None,
                        "storage_warning": state.get("storage_warning"),
                        "flow_complete": stage == final_stage,
                        "student": {"prediction": state.get("prediction"),
                                    "transfer_prediction": transfer.get("prediction", state.get("transfer_prediction")),
                                    "boundary_prediction": state.get("boundary_prediction"),
                                    "explanation": state.get("explanation"),
                                    "reflection": state.get("reflection", state.get("report")),
                                    "limitations": state.get("limitations"),
                                    "next_test": state.get("next_test")},
                        "verified": VERIFIED[course_id](state),
                        "current_step_error": errors[-1]["message"] if errors else None,
                        "next_step": _next_step(course_id, stage, final_stage,
                                                errors[-1]["message"] if errors else None)}
    if teacher_context:
        # This intermediate context is projected through an explicit allowlist
        # in teacher_dashboard.py; never return a raw lesson or trace to staff.
        record["teacher_context"] = {
            "updated_at": state.get("updated_at"),
            "recent_errors": state.get("recent_errors", [])[-3:],
            "coach_history": state.get("coach_history", [])[-2:],
            "evidence_submitted": any(bool(state.get(key)) for key in
                ("evidence", "baseline_observation", "transfer_observation", "baseline_evidence",
                 "main_evidence", "rnn_evidence", "gate_evidence", "comparison_evidence",
                 "transfer_evidence", "boundary_evidence")),
        }
        if course_id == "ngram":
            record["teacher_context"]["ngram_checks"] = _ngram_checks(state)
    return record


def _unavailable(course_id: str, title: str, final_stage: int) -> dict:
    message = "本节记录或运行环境暂时无法读取，原记录已保留；请联系课程管理员，其他实验可继续。"
    return {"id": course_id, "title": title, "stage": 0, "final_stage": final_stage,
            "stage_name": "暂时不可用", "available": False, "error": message,
            "flow_complete": False, "verified": [], "student": {},
            "current_step_error": message,
            "next_step": {"title": "本节暂时无法读取", "instruction": message,
                          "basis": "storage_error"}}


PORTFOLIO_ERRORS = (OSError, ValueError, TypeError, KeyError, IndexError, ImportError, RuntimeError)


def build_learning_portfolio(root: Path, user_id: str, *, teacher_context: bool = False) -> dict:
    lessons = []
    for course_id, title, final_stage, loader in (*COURSES, *APPLIED_COURSES, ("bert", "BERT MLM", 8, load_bert_lesson)):
        try:
            state = loader(root, user_id)
            record = _record(course_id, title, final_stage, state, teacher_context)
        except PORTFOLIO_ERRORS:
            record = _unavailable(course_id, title, final_stage)
        if (course_id == "bert" and not teacher_context and record["available"] and record["stage"] == 0
                and not record["current_step_error"] and not record.get("storage_warning")):
            continue
        record["kind"] = "preview" if course_id == "bert" else "formal"
        lessons.append(record)
    formal = [item for item in lessons if item["kind"] == "formal"]
    return {"lessons": lessons,
            "formal_progress": {"total": len(formal),
                                "completed": sum(item["flow_complete"] for item in formal),
                                "in_progress": sum(item["available"] and 0 < item["stage"] < item["final_stage"]
                                                   for item in formal),
                                "not_started": sum(item["available"] and item["stage"] == 0 for item in formal),
                                "unavailable": sum(not item["available"] for item in formal)},
            "completed_flows": sum(item["flow_complete"] for item in lessons),
            "available_lessons": sum(item["available"] for item in lessons),
            "unavailable_lessons": [item["id"] for item in lessons if not item["available"]],
            "note": "程序证据与学生文字分开保存；流程完成不等于科学性或掌握程度已获判定。"}
