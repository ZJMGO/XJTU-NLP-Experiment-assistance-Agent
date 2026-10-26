"""Compact, verifiable evidence for the first guided NLP experiment."""
from __future__ import annotations

import math

from .core import TinyTransformer, tokenize, trace


def _selected_trace(model: TinyTransformer, vocab: dict[str, int], text: str, query_index: int) -> tuple[dict, int]:
    result = trace(model, vocab, text)
    valid_count = sum(result["valid"])
    if isinstance(query_index, bool) or not isinstance(query_index, int) or not 0 <= query_index < valid_count:
        raise ValueError(f"查询位置须在 0–{valid_count - 1} 之间")
    return result, valid_count


def _norm(values: list[float]) -> float:
    return round(math.sqrt(sum(value * value for value in values)), 4)


def _encoding_from_trace(result: dict, query_index: int) -> dict:
    valid_count = sum(result["valid"])
    record = result["masked"]
    token_vector = record["token_embedding"][query_index]
    position_vector = record["position_embedding"][query_index]
    combined = record["embedding"][query_index]
    return {
        "schema_version": 1, "experiment": "input_encoding",
        "input": {"text": result["text"], "valid_token_count": valid_count,
                  "pad_token_count": result["model"]["max_length"] - valid_count,
                  "unknown_token_count": result["unknown_tokens"],
                  "truncated": result["truncated"], "original_token_count": result["original_tokens"]},
        "tokens": [{"index": i, "token": result["tokens"][i], "id": result["ids"][i],
                    "known": result["ids"][i] != 1} for i in range(valid_count)],
        "selection": {"query_index": query_index, "query_token": result["tokens"][query_index],
                      "token_id": result["ids"][query_index], "position_id": query_index},
        "vectors": {"dimension": result["model"]["dimension"],
                    "token_sample": token_vector[:6], "position_sample": position_vector[:6],
                    "combined_sample": combined[:6], "token_norm": _norm(token_vector),
                    "position_norm": _norm(position_vector), "combined_norm": _norm(combined)},
        "evidence_refs": {"tokenization": {"step": 0, "query_index": query_index},
                          "embedding": {"step": 1, "query_index": query_index}},
        "scope": "词表 ID 是查找行号；词向量与位置向量逐维相加。向量样本只显示前 6 维。",
    }


def inspect_encoding(model: TinyTransformer, vocab: dict[str, int], text: str,
                     query_index: int = 0) -> dict:
    """Report the real tokenizer, lookup row, and vector addition for one position."""
    result, _ = _selected_trace(model, vocab, text, query_index)
    return _encoding_from_trace(result, query_index)


ENCODING_LESSON_PAIRS = {
    "demo": ("这家店很好", "这家新店很好", "店"),
    "transfer": ("这家店好", "这家店真好", "好"),
}


def compare_encoding_positions(model: TinyTransformer, vocab: dict[str, int], phase: str) -> dict:
    """Use one checkpoint to compare the same token before self-attention at two positions."""
    if phase not in ENCODING_LESSON_PAIRS:
        raise ValueError("未知输入编码任务阶段")
    first_text, second_text, token = ENCODING_LESSON_PAIRS[phase]
    observations = []
    records = []
    for text in (first_text, second_text):
        tokens = tokenize(text)
        position = tokens.index(token)
        result, _ = _selected_trace(model, vocab, text, position)
        observations.append(_encoding_from_trace(result, position))
        records.append(result["masked"])
    first, second = observations
    def distance(name: str) -> float:
        left = records[0][name][first["selection"]["query_index"]]
        right = records[1][name][second["selection"]["query_index"]]
        return _norm([a - b for a, b in zip(left, right)])
    return {
        "schema_version": 1, "experiment": "encoding_position_comparison", "phase": phase,
        "target_token": token,
        "first": first, "second": second,
        "comparison": {"same_token_id": first["selection"]["token_id"] == second["selection"]["token_id"],
                       "token_vector_distance": distance("token_embedding"),
                       "position_vector_distance": distance("position_embedding"),
                       "input_vector_distance": distance("embedding")},
        "scope": "同一账号模型、同一目标字；第二句在目标字前加入一个字。这里只比较注意力计算之前的输入编码。",
    }


def inspect_encoder(model: TinyTransformer, vocab: dict[str, int], text: str,
                    query_index: int = 0) -> dict:
    """Summarize observed representation changes without claiming token attribution."""
    result, valid_count = _selected_trace(model, vocab, text, query_index)
    record = result["masked"]
    before = record["embedding"][query_index]
    after_attention = record["after_attention"][query_index]
    ffn = record["ffn_output"][query_index]
    output = record["encoder_output"][query_index]
    probabilities = record["probabilities"]
    predicted = max(range(len(probabilities)), key=probabilities.__getitem__)
    return {
        "schema_version": 1, "experiment": "encoder_representation",
        "input": {"text": text, "valid_token_count": valid_count},
        "selection": {"query_index": query_index, "query_token": result["tokens"][query_index]},
        "vectors": {"dimension": result["model"]["dimension"],
                    "embedding_sample": before[:6], "after_attention_sample": after_attention[:6],
                    "ffn_sample": ffn[:6], "encoder_sample": output[:6],
                    "embedding_norm": _norm(before), "after_attention_norm": _norm(after_attention),
                    "ffn_norm": _norm(ffn), "encoder_norm": _norm(output),
                    "embedding_to_encoder_distance": _norm([b - a for a, b in zip(before, output)])},
        "prediction": {"label": result["labels"][predicted],
                       "probabilities": dict(zip(result["labels"], probabilities))},
        "evidence_refs": {"embedding": {"step": 1, "query_index": query_index},
                          "encoder": {"step": 5, "query_index": query_index},
                          "prediction": {"step": 6}},
        "scope": "范数和距离描述同一位置在本次前向计算中的变化，不能单独证明某个字导致最终分类。",
    }


def compare_padding(
    model: TinyTransformer,
    vocab: dict[str, int],
    text: str,
    query_index: int = 0,
    head_index: int = 0,
) -> dict:
    """Run both branches on one checkpoint and summarize a selected attention row.

    The full trace stays available to the visualizer; this result is small enough
    for an agent tool response and carries indices that can reopen the evidence.
    """
    result = trace(model, vocab, text)
    valid_count = sum(result["valid"])
    head_count = result["model"]["heads"]
    if isinstance(query_index, bool) or not isinstance(query_index, int) or not 0 <= query_index < valid_count:
        raise ValueError(f"查询位置须在 0–{valid_count - 1} 之间")
    if isinstance(head_index, bool) or not isinstance(head_index, int) or not 0 <= head_index < head_count:
        raise ValueError(f"注意力头须在 0–{head_count - 1} 之间")

    pad_indices = list(range(valid_count, result["model"]["max_length"]))

    def attention_branch(name: str) -> dict:
        weights = result[name]["attention"]["weights"][head_index][query_index]
        top_valid = sorted(range(valid_count), key=lambda index: weights[index], reverse=True)[:3]
        return {
            "pad_attention_mass": round(sum(weights[index] for index in pad_indices), 4),
            "first_pad_weight": weights[pad_indices[0]] if pad_indices else None,
            "top_valid_keys": [
                {"index": index, "token": result["tokens"][index], "weight": weights[index]}
                for index in top_valid
            ],
        }

    def prediction_branch(name: str) -> dict:
        probabilities = result[name]["probabilities"]
        best = max(range(len(probabilities)), key=probabilities.__getitem__)
        return {"label": result["labels"][best],
                "probabilities": dict(zip(result["labels"], probabilities))}

    masked_prediction = prediction_branch("masked")
    unmasked_prediction = prediction_branch("unmasked")
    masked_probs = result["masked"]["probabilities"]
    unmasked_probs = result["unmasked"]["probabilities"]
    return {
        "schema_version": 1,
        "experiment": "padding_mask_comparison",
        "input": {
            "text": text,
            "valid_token_count": valid_count,
            "pad_token_count": len(pad_indices),
            "first_pad_index": pad_indices[0] if pad_indices else None,
            "truncated": result["truncated"],
            "unknown_token_count": result["unknown_tokens"],
        },
        "model": {"name": "中文小型 Transformer Encoder", "heads": head_count,
                  "dimension": result["model"]["dimension"], "max_length": result["model"]["max_length"]},
        "selection": {"query_index": query_index, "query_token": result["tokens"][query_index],
                      "head_index": head_index},
        "attention": {"masked": attention_branch("masked"), "unmasked": attention_branch("unmasked")},
        "prediction": {
            "masked": masked_prediction,
            "unmasked": unmasked_prediction,
            "label_changed": masked_prediction["label"] != unmasked_prediction["label"],
            "probability_delta_masked_minus_unmasked": {
                label: round(masked_probs[index] - unmasked_probs[index], 4)
                for index, label in enumerate(result["labels"])
            },
        },
        "evidence_refs": {
            "mask": {"step": 3, "query_index": query_index, "head_index": head_index,
                     "key_index": pad_indices[0] if pad_indices else None},
            "attention": {"step": 4, "query_index": query_index, "head_index": head_index},
            "prediction": {"step": 6},
        },
        "scope": "同一模型权重、同一输入，只切换注意力的 key padding mask；池化仍排除 PAD。",
    }
