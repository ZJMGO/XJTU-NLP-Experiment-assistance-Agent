"""Embedding lookup evidence from a user's Transformer checkpoint."""
from __future__ import annotations

from pathlib import Path
from .checkpoint_store import resolve_transformer_checkpoint

import torch

from .core import DIM, MAX_LEN, TinyTransformer, encode

ALLOWED_INIT_SEEDS = frozenset((2026, 2027, 2028))


def _rows(weight: torch.Tensor, ids: list[int]) -> list[list[float]]:
    index = torch.tensor(ids, dtype=torch.long)
    return weight.detach().index_select(0, index).float().cpu().round(decimals=4).tolist()


def _initial_token_weight(vocab_size: int, seed: int) -> torch.Tensor:
    generator = torch.Generator(device="cpu").manual_seed(seed)
    weight = torch.empty((vocab_size, DIM), dtype=torch.float32)
    weight.normal_(generator=generator)
    weight[0].zero_()
    return weight


def _trace_embedding_weights(token_weight: torch.Tensor, position_weight: torch.Tensor,
                             vocab: dict[str, int], text: str,
                             init_seed: int | None = None,
                             position_mode: str = "sequence",
                             fixed_position: int | None = None) -> dict:
    _, _, encoded = encode(text, vocab)
    length = min(encoded["original_tokens"], MAX_LEN)
    tokens = encoded["tokens"][:length]
    ids = encoded["ids"][:length]
    if position_mode == "sequence":
        positions = list(range(length))
    elif position_mode == "fixed":
        if (isinstance(fixed_position, bool) or not isinstance(fixed_position, int)
                or not 0 <= fixed_position < MAX_LEN):
            raise ValueError(f"固定位置须为 0–{MAX_LEN - 1} 之间的整数")
        positions = [fixed_position] * length
    else:
        raise ValueError("position_mode 须为 sequence 或 fixed")

    token_tensor = token_weight.detach().index_select(
        0, torch.tensor(ids, dtype=torch.long))
    position_tensor = position_weight.detach().index_select(
        0, torch.tensor(positions, dtype=torch.long))
    combined_tensor = token_tensor + position_tensor

    initialization = {
        "available": False,
        "reason": "此 checkpoint 没有可复现的训练初始化种子；不展示推测的训练前向量。",
        "seed": None,
        "vectors": None,
    }
    if isinstance(init_seed, int) and not isinstance(init_seed, bool) and init_seed in ALLOWED_INIT_SEEDS:
        initialization = {
            "available": True,
            "reason": "按 checkpoint 记录的训练种子重建训练前 token embedding。",
            "seed": init_seed,
            "vectors": _rows(_initial_token_weight(len(vocab), init_seed), ids),
        }

    return {
        "text": text,
        "tokens": tokens,
        "ids": ids,
        "positions": positions,
        "position_mode": position_mode,
        "fixed_position": fixed_position if position_mode == "fixed" else None,
        "valid_length": length,
        "truncated": encoded["truncated"],
        "original_tokens": encoded["original_tokens"],
        "unknown_tokens": encoded["unknown_tokens"],
        "token_vectors": token_tensor.float().cpu().round(decimals=4).tolist(),
        "position_vectors": position_tensor.float().cpu().round(decimals=4).tolist(),
        "combined": combined_tensor.float().cpu().round(decimals=4).tolist(),
        "vocab_size": len(vocab),
        "model": {
            "dimension": token_weight.shape[1],
            "max_length": MAX_LEN,
            "tokenizer": "中文按字切分，与 Transformer 页面相同",
        },
        "initialization": initialization,
        "scope": ("词向量来自当前账号 Transformer checkpoint；位置向量按 token 位置查表，输入向量为两者逐维相加。"
                  if position_mode == "sequence" else
                  "词向量来自当前账号 Transformer checkpoint；固定位置模式将所有 token 映射到同一位置行，用于隔离位置向量的影响。"),
    }


def trace_embedding(model: TinyTransformer, vocab: dict[str, int], text: str,
                    init_seed: int | None = None,
                    position_mode: str = "sequence",
                    fixed_position: int | None = None) -> dict:
    """Show learned lookup rows and, when reproducible, their pre-training values."""
    return _trace_embedding_weights(model.token_embedding.weight,
                                    model.position_embedding.weight,
                                    vocab, text, init_seed, position_mode, fixed_position)


def trace_embedding_checkpoint(checkpoint: Path, text: str,
                               position_mode: str = "sequence",
                               fixed_position: int | None = None) -> dict:
    """Load and trace the account checkpoint while retaining its init metadata."""
    path = resolve_transformer_checkpoint(Path(checkpoint))
    if not path.exists():
        raise FileNotFoundError("缺少模型权重，请先运行 python -m lab.train")
    bundle = torch.load(path, map_location="cpu", weights_only=False)
    vocab = bundle["vocab"]
    state_dict = bundle["state_dict"]
    token_weight = state_dict["token_embedding.weight"]
    position_weight = state_dict["position_embedding.weight"]
    if (token_weight.ndim != 2 or token_weight.shape != (len(vocab), DIM)
            or position_weight.shape != (MAX_LEN, DIM)):
        raise ValueError("Transformer checkpoint 中的 embedding 权重形状不匹配")
    config = bundle.get("config")
    init_seed = config.get("init_seed") if isinstance(config, dict) else None
    return _trace_embedding_weights(token_weight, position_weight, vocab, text, init_seed,
                                    position_mode, fixed_position)
