"""Compare two saved runs from one student's controlled training experiments."""
from __future__ import annotations

from statistics import mean, stdev

from .core import HEADS, trace

PARAMETERS = ("epochs", "batch_size", "learning_rate", "init_seed")
METRICS = ("train_loss", "train_accuracy", "valid_accuracy", "macro_f1")


def class_diagnostics(confusion: list[list[int]] | None) -> list[dict] | None:
    if not isinstance(confusion, list) or len(confusion) != 3 or any(
        not isinstance(row, list) or len(row) != 3 or any(not isinstance(value, int) or value < 0 for value in row)
        for row in confusion
    ):
        return None
    result = []
    for index in range(3):
        tp = confusion[index][index]
        support = sum(confusion[index])
        predicted = sum(row[index] for row in confusion)
        precision = tp / predicted if predicted else 0.0
        recall = tp / support if support else 0.0
        f1 = 2 * tp / (support + predicted) if support + predicted else 0.0
        result.append({"support": support, "precision": round(precision, 4),
                       "recall": round(recall, 4), "f1": round(f1, 4)})
    return result


def repeat_diagnostics(runs: list[dict], first: dict, second: dict) -> dict:
    def setting(item: dict) -> tuple:
        return tuple(item[name] for name in PARAMETERS if name != "init_seed")

    def same_setting(reference: dict) -> dict[int, dict]:
        by_seed = {}
        for item in sorted(runs, key=lambda row: row["run"]):
            if setting(item) == setting(reference):
                by_seed[item.get("init_seed", 2026)] = item
        return by_seed

    groups = [same_setting(first), same_setting(second)]
    def summary(group: dict[int, dict]) -> dict:
        values = [item["final"]["macro_f1"] for item in group.values()]
        return {"runs": [{"seed": seed, "run": item["run"], "macro_f1": item["final"]["macro_f1"]}
                         for seed, item in sorted(group.items())],
                "count": len(values), "mean_macro_f1": round(mean(values), 4),
                "std_macro_f1": round(stdev(values), 4) if len(values) > 1 else None,
                "min_macro_f1": min(values), "max_macro_f1": max(values)}
    shared = sorted(set(groups[0]) & set(groups[1])) if setting(first) != setting(second) else []
    paired = [round(groups[1][seed]["final"]["macro_f1"] - groups[0][seed]["final"]["macro_f1"], 4)
              for seed in shared]
    return {"same_setting": setting(first) == setting(second), "a": summary(groups[0]),
            "b": summary(groups[1]), "paired_seeds": shared,
            "paired_deltas_b_minus_a": paired,
            "mean_paired_delta": round(mean(paired), 4) if paired else None}


def compare_training_runs(runs: list[dict], run_a: int, run_b: int) -> dict:
    if any(isinstance(value, bool) or not isinstance(value, int) for value in (run_a, run_b)):
        raise ValueError("请选择两次有效的训练版本")
    if run_a == run_b:
        raise ValueError("请选择两个不同的训练版本")
    by_number = {item["run"]: item for item in runs}
    if run_a not in by_number or run_b not in by_number:
        raise ValueError("训练版本不存在")
    first, second = by_number[run_a], by_number[run_b]
    value = lambda item, name: item.get(name, 2026) if name == "init_seed" else item[name]
    changed = [name for name in PARAMETERS if value(first, name) != value(second, name)]

    def summary(item: dict) -> dict:
        return {"run": item["run"], "config": {name: value(item, name) for name in PARAMETERS},
                "final": {name: item["final"][name] for name in METRICS},
                "history": item.get("history") if isinstance(item.get("history"), list) else None,
                "class_diagnostics": class_diagnostics(item["final"].get("confusion"))}

    return {"experiment": "training_run_comparison", "a": summary(first), "b": summary(second),
            "changed_parameters": changed, "controlled": len(changed) == 1,
            "repeats": repeat_diagnostics(runs, first, second),
            "delta_b_minus_a": {name: round(second["final"][name] - first["final"][name], 4)
                                for name in METRICS},
            "scope": f"训练/验证划分固定；初始化种子{'相同' if value(first, 'init_seed') == value(second, 'init_seed') else '不同'}；每次从头初始化小型 Transformer。一次对照不能证明参数在其他数据或模型上也更好。"}


def replay_training_runs(first: tuple, second: tuple, text: str, run_a: int, run_b: int,
                         query_index: int = 0, head_index: int = 0) -> dict:
    """Compare two saved weights on the same sentence and attention selection."""
    if not isinstance(text, str):
        raise ValueError("请提供要回放的中文文本")
    a = trace(first[0], first[1], text)
    b = trace(second[0], second[1], text)
    valid_count = sum(a["valid"])
    if isinstance(query_index, bool) or not isinstance(query_index, int) or not 0 <= query_index < valid_count:
        raise ValueError("查询位置超出当前文本有效词元范围")
    if isinstance(head_index, bool) or not isinstance(head_index, int) or not 0 <= head_index < HEADS:
        raise ValueError("注意力头编号无效")
    if a["tokens"][:valid_count] != b["tokens"][:valid_count]:
        raise ValueError("两版分词结果不同，暂不能逐位置对照")

    def summary(item: dict, run: int) -> dict:
        record = item["masked"]
        probabilities = record["probabilities"]
        weights = record["attention"]["weights"][head_index][query_index]
        return {"run": run, "label": item["labels"][max(range(len(probabilities)), key=probabilities.__getitem__)],
                "probabilities": probabilities, "attention_weights": weights[:valid_count],
                "pad_attention_mass": round(sum(weights[valid_count:]), 4),
                "query_embedding": record["embedding"][query_index],
                "query_encoder_output": record["encoder_output"][query_index]}

    first_summary, second_summary = summary(a, run_a), summary(b, run_b)
    def distance(name: str) -> float:
        return round(sum((x - y) ** 2 for x, y in zip(first_summary[name], second_summary[name])) ** 0.5, 4)
    return {"experiment": "saved_version_replay", "text": text, "tokens": a["tokens"][:valid_count],
            "truncated": a["truncated"], "query_index": query_index,
            "query_token": a["tokens"][query_index], "head_index": head_index,
            "a": first_summary, "b": second_summary,
            "embedding_l2_delta": distance("query_embedding"),
            "encoder_l2_delta": distance("query_encoder_output"),
            "probability_delta_b_minus_a": [round(y - x, 4) for x, y in zip(first_summary["probabilities"], second_summary["probabilities"])],
            "attention_max_abs_delta": round(max(abs(x - y) for x, y in zip(first_summary["attention_weights"],
                                                                             second_summary["attention_weights"])), 4),
            "scope": "同一文本分别经过两份保存的模型权重。注意力差异显示计算变化，不能单独证明最终分类的因果原因。"}
