"""Count-based N-gram language-model evidence for the course visualizer."""
from __future__ import annotations

import json
import math
import re
from collections import Counter
from functools import lru_cache
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data" / "chinese_sentiment_2400.jsonl"
TOKEN_RE = re.compile(r"[\u4e00-\u9fff]|[a-z]+|[0-9]+|[^\s]", re.I)
MAX_CHARS = 240
MAX_ORDER = 3
BOS = "<BOS>"
EOS = "<EOS>"


def tokenize(text: str) -> list[str]:
    return TOKEN_RE.findall(text.lower())


@lru_cache(maxsize=1)
def load_training_texts() -> tuple[str, ...]:
    if not DATA.exists():
        raise FileNotFoundError("缺少语料，请先运行 python scripts/prepare_data.py")
    rows = [json.loads(line) for line in DATA.read_text(encoding="utf-8").splitlines() if line]
    return tuple(str(row["text"]) for row in rows)


def build_counts(texts: list[str] | tuple[str, ...], order: int) -> dict:
    if not isinstance(order, int) or isinstance(order, bool) or not 1 <= order <= MAX_ORDER:
        raise ValueError(f"N-gram 阶数须为 1–{MAX_ORDER}")
    ngram_counts: Counter[tuple[str, ...]] = Counter()
    context_counts: Counter[tuple[str, ...]] = Counter()
    vocabulary: set[str] = {EOS}
    sentence_count = 0
    for text in texts:
        tokens = tokenize(text)
        if not tokens:
            continue
        sentence_count += 1
        vocabulary.update(tokens)
        padded = [BOS] * (order - 1) + tokens + [EOS]
        for index in range(order - 1, len(padded)):
            ngram = tuple(padded[index - order + 1:index + 1])
            context = ngram[:-1]
            ngram_counts[ngram] += 1
            context_counts[context] += 1
    return {
        "order": order,
        "ngram_counts": ngram_counts,
        "context_counts": context_counts,
        "vocabulary": tuple(sorted(vocabulary)),
        "sentence_count": sentence_count,
    }


def _probability(count: int, context_count: int, vocabulary_size: int, smoothing: bool) -> tuple[float, float]:
    raw = count / context_count if context_count else 0.0
    if not smoothing:
        return raw, raw
    denominator = context_count + vocabulary_size
    return raw, (count + 1) / denominator if denominator else 0.0


def _top_predictions(context: tuple[str, ...], model: dict, smoothing: bool) -> list[dict]:
    counts = model["ngram_counts"]
    context_count = model["context_counts"].get(context, 0)
    vocabulary = model["vocabulary"]
    values = []
    for token in vocabulary:
        count = counts.get(context + (token,), 0)
        raw, probability = _probability(count, context_count, len(vocabulary), smoothing)
        values.append({"token": token, "count": count, "raw_probability": round(raw, 6),
                       "probability": round(probability, 6)})
    values.sort(key=lambda item: (-item["probability"], -item["count"], item["token"]))
    return values[:6]


def trace_ngram(text: str, order: int = 2, smoothing: bool = True) -> dict:
    if not isinstance(text, str) or not text.strip() or len(text) > MAX_CHARS:
        raise ValueError(f"请输入 1–{MAX_CHARS} 个字符的文本")
    tokens = tokenize(text)
    if not tokens:
        raise ValueError("未识别到可用 token")
    if not isinstance(smoothing, bool):
        raise ValueError("smoothing 必须是布尔值")
    model = build_counts(load_training_texts(), order)
    counts = model["ngram_counts"]
    context_counts = model["context_counts"]
    vocabulary = model["vocabulary"]
    sequence = tokens + [EOS]
    padded = [BOS] * (order - 1) + sequence
    steps = []
    surprisal_sum = 0.0
    zero_probability_steps = 0
    for index in range(order - 1, len(padded)):
        ngram = tuple(padded[index - order + 1:index + 1])
        context = ngram[:-1]
        count = counts.get(ngram, 0)
        context_count = context_counts.get(context, 0)
        raw, probability = _probability(count, context_count, len(vocabulary), smoothing)
        surprisal = round(-math.log2(probability), 4) if probability > 0 else None
        if surprisal is None:
            zero_probability_steps += 1
        else:
            surprisal_sum += surprisal
        steps.append({
            "index": index - order + 1,
            "token": ngram[-1],
            "context": list(context),
            "ngram": list(ngram),
            "count": count,
            "context_count": context_count,
            "raw_probability": round(raw, 6),
            "probability": round(probability, 6),
            "surprisal_bits": surprisal,
            "top_predictions": _top_predictions(context, model, smoothing),
        })
    top_counts = [{"ngram": list(ngram), "count": count}
                  for ngram, count in counts.most_common(24)]
    perplexity = None if zero_probability_steps else round(
        2 ** (surprisal_sum / len(steps)), 4)
    return {
        "text": text,
        "tokens": tokens,
        "sequence": sequence,
        "order": order,
        "smoothing": smoothing,
        "smoothing_label": "Add-One 平滑" if smoothing else "未平滑",
        "training_sentences": model["sentence_count"],
        "vocabulary_size": len(vocabulary),
        "steps": steps,
        "top_counts": top_counts,
        "perplexity": perplexity,
        "zero_probability_steps": zero_probability_steps,
        "scope": "统计语料来自 CCSD 中文口语评论；<BOS>/<EOS> 用于说明句首和句末上下文。",
    }
