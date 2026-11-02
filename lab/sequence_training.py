"""Read-only training records for the bundled recurrent checkpoints."""
from __future__ import annotations

import torch

from .gru import CHECKPOINT as GRU_CHECKPOINT
from .lstm import CHECKPOINT as LSTM_CHECKPOINT
from .rnn import CHECKPOINT as RNN_CHECKPOINT

CHECKPOINTS = {
    "rnn": RNN_CHECKPOINT,
    "lstm": LSTM_CHECKPOINT,
    "gru": GRU_CHECKPOINT,
}


def training_history(model_id: str) -> dict:
    path = CHECKPOINTS.get(model_id)
    if path is None:
        raise ValueError("未知循环模型")
    if not path.exists():
        raise FileNotFoundError("当前模型缺少 checkpoint 训练记录")

    bundle = torch.load(path, map_location="cpu", weights_only=False)
    config = bundle.get("config", {})
    history = bundle.get("history", [])
    if not isinstance(config, dict) or not isinstance(history, list):
        raise ValueError("checkpoint 训练记录格式无效")

    rows = []
    for item in history:
        if not isinstance(item, dict):
            continue
        try:
            rows.append({
                "epoch": int(item["epoch"]),
                "train_loss": float(item["train_loss"]),
                "valid_accuracy": float(item["valid_accuracy"]),
            })
        except (KeyError, TypeError, ValueError):
            continue

    return {
        "model": model_id,
        "checkpoint": {
            "epochs": int(config["epochs"]),
            "hidden_dim": int(config["hidden_dim"]),
            "seed": int(config["seed"]),
            "model": config.get("model", model_id),
        },
        "recipe": {
            "optimizer": "AdamW",
            "learning_rate": 0.003,
            "batch_size": 32,
            "loss": "CrossEntropyLoss",
            "train_rows": 1920,
            "valid_rows": 480,
            "max_tokens": 48,
            "validation_batch_size": 64,
        },
        "history": rows,
    }
