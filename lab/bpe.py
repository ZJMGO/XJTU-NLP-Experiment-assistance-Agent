"""Small deterministic byte-pair encoding trace for the course visualizer.

The experiment uses character symbols so that the Chinese teaching corpus can be
shown without an external tokenizer.  The learned merge list is computed from
the fixed CCSD text and then replayed on the submitted text.
"""
from __future__ import annotations

import json
import re
from collections import Counter
from functools import lru_cache
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data" / "chinese_sentiment_2400.jsonl"
MAX_CHARS = 240
MAX_MERGES = 24
SYMBOL_RE = re.compile(r"[\u4e00-\u9fff]|[a-z]+|[0-9]+|[^\s]", re.I)


def tokenize(text: str) -> list[str]:
    """Return display symbols; ASCII runs are split into characters for merges."""
    symbols: list[str] = []
    for token in SYMBOL_RE.findall(text.lower()):
        symbols.extend(token if token.isascii() and len(token) > 1 else [token])
    return symbols


@lru_cache(maxsize=1)
def load_training_texts() -> tuple[str, ...]:
    if not DATA.exists():
        raise FileNotFoundError("缺少语料，请先运行 python scripts/prepare_data.py")
    rows = [json.loads(line) for line in DATA.read_text(encoding="utf-8").splitlines() if line]
    return tuple(str(row["text"]) for row in rows)


def _pairs(symbols: list[str]) -> Counter[tuple[str, str]]:
    return Counter(zip(symbols, symbols[1:]))


def _merge_once(symbols: list[str], pair: tuple[str, str]) -> list[str]:
    merged: list[str] = []
    index = 0
    while index < len(symbols):
        if index + 1 < len(symbols) and (symbols[index], symbols[index + 1]) == pair:
            merged.append(symbols[index] + symbols[index + 1])
            index += 2
        else:
            merged.append(symbols[index])
            index += 1
    return merged


def _merge_with_positions(symbols: list[str], pair: tuple[str, str]) -> tuple[list[str], list[int], list[int]]:
    """Replay one rule and record the exact non-overlapping merge locations."""
    merged: list[str] = []
    before_positions: list[int] = []
    after_positions: list[int] = []
    index = 0
    while index < len(symbols):
        if index + 1 < len(symbols) and (symbols[index], symbols[index + 1]) == pair:
            before_positions.append(index)
            after_positions.append(len(merged))
            merged.append(symbols[index] + symbols[index + 1])
            index += 2
        else:
            merged.append(symbols[index])
            index += 1
    return merged, before_positions, after_positions


def _vocabulary(sequences: list[list[str]]) -> set[str]:
    return {symbol for sequence in sequences for symbol in sequence}


def learn_merges(texts: tuple[str, ...], limit: int) -> tuple[list[dict], set[str]]:
    """Learn ordered corpus rules and retain the cumulative tokenizer vocabulary."""
    sequences = [tokenize(text) for text in texts]
    sequences = [sequence for sequence in sequences if sequence]
    # A tokenizer retains its base symbols and all learned merged symbols,
    # even when a symbol disappears from the final training sequences.
    vocabulary = _vocabulary(sequences)
    merges: list[dict] = []
    for rank in range(limit):
        counts: Counter[tuple[str, str]] = Counter()
        for sequence in sequences:
            counts.update(_pairs(sequence))
        if not counts:
            break
        pair, count = sorted(counts.items(), key=lambda item: (-item[1], item[0]))[0]
        before_vocab = len(vocabulary)
        sequences = [_merge_once(sequence, pair) for sequence in sequences]
        vocabulary.add("".join(pair))
        after_vocab = len(vocabulary)
        merges.append({
            "rank": rank + 1,
            "pair": list(pair),
            "count": count,
            "training_count": count,
            "merged_token": "".join(pair),
            "vocabulary_before": before_vocab,
            "vocabulary_after": after_vocab,
        })
    return merges, vocabulary


def trace_bpe(text: str, merges: int = 8) -> dict:
    if not isinstance(text, str) or not text.strip() or len(text) > MAX_CHARS:
        raise ValueError(f"请输入 1–{MAX_CHARS} 个字符的文本")
    if isinstance(merges, bool) or not isinstance(merges, int) or not 0 <= merges <= MAX_MERGES:
        raise ValueError(f"BPE 合并次数须为 0–{MAX_MERGES}")
    initial = tokenize(text)
    if not initial:
        raise ValueError("未识别到可用 token")
    training_texts = load_training_texts()
    learned, learned_vocab = learn_merges(training_texts, merges)
    unknown_input_symbols = sorted(set(initial) - learned_vocab)
    current = list(initial)
    steps = [{
        "index": 0,
        "rank": 0,
        "pair": None,
        "count": None,
        "training_count": None,
        "input_count": None,
        "replacement_count": 0,
        "tokens": list(current),
        "sequence_length": len(current),
        "vocabulary_size": len(set(current)),
        "input_vocabulary_size": len(set(current)),
    }]
    applied: list[dict] = []
    skipped: list[dict] = []
    for item in learned:
        pair = tuple(item["pair"])
        count = _pairs(current).get(pair, 0)
        if count <= 0:
            skipped.append({**item, "input_count": 0, "replacement_count": 0})
            continue
        before = list(current)
        current, before_positions, after_positions = _merge_with_positions(current, pair)
        replacements = len(after_positions)
        applied.append({**item, "input_count": count, "replacement_count": replacements})
        steps.append({
            "index": len(applied),
            "rank": item["rank"],
            "pair": list(pair),
            "merged_token": "".join(pair),
            "count": count,
            "training_count": item["training_count"],
            "input_count": count,
            "replacement_count": replacements,
            "tokens_before": before,
            "merge_positions_before": before_positions,
            "merge_positions_after": after_positions,
            "tokens": list(current),
            "sequence_length": len(current),
            "vocabulary_size": len(set(current)),
            "input_vocabulary_size": len(set(current)),
        })
    initial_pairs = [{"pair": list(pair), "count": count}
                     for pair, count in sorted(_pairs(initial).items(),
                                               key=lambda item: (-item[1], item[0]))[:12]]
    return {
        "text": text,
        "tokens": current,
        "initial_tokens": initial,
        "merges": merges,
        "learned_merges": learned,
        "applied_merges": applied,
        "skipped_merges": skipped,
        "steps": steps,
        "initial_pairs": initial_pairs,
        "vocabulary_size": len(learned_vocab),
        "initial_training_vocabulary_size": learned[0]["vocabulary_before"] if learned else len(learned_vocab),
        "input_vocabulary_size": len(set(current)),
        "unknown_input_symbols": unknown_input_symbols,
        "initial_sequence_length": len(initial),
        "final_sequence_length": len(current),
        "training_sentences": len(training_texts),
        "scope": "BPE 在固定 CCSD 中文口语评论语料上学习高频相邻符号合并；本页只展示切分证据，不代表词元语义。",
    }
