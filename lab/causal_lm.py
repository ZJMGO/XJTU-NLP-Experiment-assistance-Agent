"""Causal-attention traces from a deterministic, untrained character decoder."""
from __future__ import annotations

import math
import random

MAX_INPUT_CHARS = 24
MAX_NEW_TOKENS = 8
DIM = 8
FF_DIM = 12
TRAINING_STATUS = "未训练，参数按固定公式生成，仅用于演示计算过程"

_VOCABULARY_EXAMPLES = (
    "我喜欢自然语言处理。",
    "自然语言模型根据上下文预测下一个字符。",
    "学生通过实验理解模型。",
    "模型会根据上下文预测字符。",
)
VOCAB = tuple(sorted(set("".join(_VOCABULARY_EXAMPLES))))
_TOKEN_TO_ID = {token: index for index, token in enumerate(VOCAB)}
_UNKNOWN_ID = len(VOCAB)


def _dot(left: list[float], right: list[float]) -> float:
    return sum(a * b for a, b in zip(left, right))


def _matrix(rows: int, columns: int, phase: float) -> list[list[float]]:
    # Store each projection column as one output dimension.
    return [[0.24 * math.sin((row + 1) * (column + 1) * 0.37 + phase)
             for row in range(rows)] for column in range(columns)]


def _project(vector: list[float], columns: list[list[float]]) -> list[float]:
    return [_dot(vector, column) for column in columns]


_WQ = _matrix(DIM, DIM, 0.13)
_WK = _matrix(DIM, DIM, 0.47)
_WV = _matrix(DIM, DIM, 0.91)
_WO = _matrix(DIM, DIM, 1.31)
_W1 = _matrix(DIM, FF_DIM, 0.29)
_W2 = _matrix(FF_DIM, DIM, 0.73)
_EMBEDDINGS = [[0.6 * math.sin((token_id + 1) * (index + 1) * 0.43)
                for index in range(DIM)] for token_id in range(len(VOCAB) + 1)]


def _position(position: int) -> list[float]:
    encoding = []
    for index in range(0, DIM, 2):
        angle = position / (10000 ** (index / DIM))
        encoding.extend((math.sin(angle), math.cos(angle)))
    return encoding


def _softmax(values: list[float]) -> list[float]:
    maximum = max(values)
    exponentials = [math.exp(value - maximum) for value in values]
    denominator = sum(exponentials)
    return [value / denominator for value in exponentials]


def _forward(tokens: list[str], ids: list[int]) -> list[dict]:
    embeddings = [_EMBEDDINGS[token_id][:] for token_id in ids]
    positions = [_position(index) for index in range(len(tokens))]
    inputs = [[value + position_value for value, position_value in zip(embedding, position)]
              for embedding, position in zip(embeddings, positions)]
    queries = [_project(value, _WQ) for value in inputs]
    keys = [_project(value, _WK) for value in inputs]
    values = [_project(value, _WV) for value in inputs]

    trace = []
    for query_index, query in enumerate(queries):
        raw_scores = [_dot(query, key) / math.sqrt(DIM) for key in keys]
        # The inclusive prefix is the only portion that reaches softmax and context.
        prefix_length = query_index + 1
        future_count = len(tokens) - prefix_length
        visible_scores = raw_scores[:prefix_length]
        visible_weights = _softmax(visible_scores)
        context = [_dot(visible_weights, list(dimension)) for dimension in zip(*values[:prefix_length])]
        attention_output = _project(context, _WO)
        residual = [left + right for left, right in zip(inputs[query_index], attention_output)]
        feed_forward = _project([max(0.0, item) for item in _project(residual, _W1)], _W2)
        hidden = [left + right for left, right in zip(residual, feed_forward)]
        logits = _project(hidden, _EMBEDDINGS[:-1])
        trace.append({
            "index": query_index,
            "token": tokens[query_index],
            "token_id": ids[query_index],
            "unknown": ids[query_index] == _UNKNOWN_ID,
            "embedding": embeddings[query_index],
            "position_embedding": positions[query_index],
            "input": inputs[query_index],
            "query": query,
            "key": keys[query_index],
            "value": values[query_index],
            "raw_attention_scores": raw_scores,
            "attention_scores": visible_scores + [None] * future_count,
            "attention_weights": visible_weights + [0.0] * future_count,
            "context": context,
            "attention_output": attention_output,
            "residual": residual,
            "feed_forward": feed_forward,
            "hidden": hidden,
            "logits": logits,
        })
    return trace


def _sample(logits: list[float], temperature: float, top_k: int,
            draw: float) -> tuple[int, list[float], list[int]]:
    ranked = sorted(range(len(VOCAB)), key=lambda index: (-logits[index], index))
    allowed = ranked[:top_k]
    probabilities = _softmax([logits[index] / temperature for index in allowed])
    full_probabilities = [0.0] * len(VOCAB)
    for index, probability in zip(allowed, probabilities):
        full_probabilities[index] = probability

    remaining = draw
    for index, probability in zip(allowed, probabilities):
        remaining -= probability
        if remaining < 0:
            return index, full_probabilities, allowed
    # Account for round-off near the upper bound of the unit interval.
    return allowed[-1], full_probabilities, allowed


def trace_causal_lm(text: str, max_new_tokens: int = 4, temperature: float = 1.0,
                    top_k: int = 5, seed: int = 7) -> dict:
    """Trace each generation step and every query position in its current prefix."""
    if not isinstance(text, str) or not 1 <= len(text) <= MAX_INPUT_CHARS:
        raise ValueError(f"请输入 1–{MAX_INPUT_CHARS} 个字符的上下文")
    if not text.isprintable() or any(character.isspace() for character in text):
        raise ValueError("请输入不含空白的可见字符")
    if (not isinstance(max_new_tokens, int) or isinstance(max_new_tokens, bool)
            or not 1 <= max_new_tokens <= MAX_NEW_TOKENS):
        raise ValueError(f"生成步数须为 1–{MAX_NEW_TOKENS} 的整数")
    if (not isinstance(temperature, (int, float)) or isinstance(temperature, bool)
            or not 0.1 <= temperature <= 2.0):
        raise ValueError("温度须为 0.1–2.0 之间的有限数值")
    if not isinstance(top_k, int) or isinstance(top_k, bool) or not 1 <= top_k <= len(VOCAB):
        raise ValueError(f"Top-k 须为 1–{len(VOCAB)} 的整数")
    if not isinstance(seed, int) or isinstance(seed, bool) or not 0 <= seed <= 2**31 - 1:
        raise ValueError("随机种子须为 0–2147483647 的整数")

    tokens = list(text)
    ids = [_TOKEN_TO_ID.get(token, _UNKNOWN_ID) for token in tokens]
    context = tokens[:]
    context_ids = ids[:]
    generated = []
    steps = []
    generator = random.Random(seed)
    temperature = float(temperature)
    for step_index in range(max_new_tokens):
        positions = _forward(context, context_ids)
        logits = positions[-1]["logits"]
        draw = generator.random()
        selected, probabilities, allowed = _sample(logits, temperature, top_k, draw)
        token = VOCAB[selected]
        generated.append(token)
        steps.append({
            "step": step_index + 1,
            "context_tokens": context[:],
            "positions": positions,
            "next_token_logits": logits,
            "candidate_tokens": [VOCAB[index] for index in allowed],
            "next_token_probabilities": probabilities,
            "selected_token": token,
            "selected_token_id": selected,
            "sampling_draw": draw,
            "temperature": temperature,
            "top_k": top_k,
        })
        context.append(token)
        context_ids.append(selected)
    return {
        "text": text,
        "tokens": tokens,
        "ids": ids,
        "unknown_tokens": ids.count(_UNKNOWN_ID),
        "generated_tokens": generated,
        "generated_text": "".join(generated),
        "max_new_tokens": max_new_tokens,
        "temperature": temperature,
        "top_k": top_k,
        "seed": seed,
        "vocabulary": list(VOCAB),
        "vocabulary_size": len(VOCAB),
        "dimension": DIM,
        "training_status": TRAINING_STATUS,
        "steps": steps,
        "scope": ("教学 Decoder 只有一层、一个注意力头。字符词表来自四条示例句，未见字符共用未知字向量。"
                  "模型参数按固定公式生成。生成结果用于观察因果遮罩、注意力计算与采样，"
                  "不适合评价生成质量。"),
    }
