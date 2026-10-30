"""Shared text-to-sequence contract for recurrent model lessons."""
from __future__ import annotations

import re

import torch

from .core import MAX_LEN, tokenize


def encode_sequence(text: str, vocab: dict[str, int]) -> tuple[torch.Tensor, int, dict]:
    if not isinstance(text, str) or not text.strip() or len(text) > 240:
        raise ValueError("请输入 1–240 个字符的中文文本")
    if not re.search(r"[\u4e00-\u9fff]", text):
        raise ValueError("当前原型主打中文评论，请输入包含汉字的文本")
    raw = tokenize(text)
    if not raw:
        raise ValueError("未识别到可用 token")
    tokens = raw[:MAX_LEN]
    ids = [vocab.get(token, 1) for token in tokens] + [0] * (MAX_LEN - len(tokens))
    return torch.tensor([ids]), len(tokens), {
        "tokens": tokens,
        "ids": ids[:len(tokens)],
        "truncated": len(raw) > MAX_LEN,
        "original_tokens": len(raw),
        "unknown_tokens": sum(vocab.get(token, 1) == 1 for token in tokens),
    }
