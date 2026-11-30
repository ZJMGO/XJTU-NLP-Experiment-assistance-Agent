"""Resolve Transformer weights from the committed training record."""
from __future__ import annotations

import json
from pathlib import Path


def training_records(path: Path) -> list[dict]:
    if not path.exists():
        return []
    records = json.loads(path.read_text(encoding="utf-8"))
    if (not isinstance(records, list)
            or any(not isinstance(item, dict) or type(item.get("run")) is not int
                   or item["run"] < 1 for item in records)
            or len({item["run"] for item in records}) != len(records)):
        raise ValueError("Transformer 训练记录格式无效，请联系课程管理员恢复。")
    return records


def resolve_transformer_checkpoint(checkpoint: Path, experiments_path: Path | None = None) -> Path:
    checkpoint = Path(checkpoint)
    # Historical replay paths already select a particular immutable version.
    if checkpoint.parent.name == "runs":
        return checkpoint
    records = training_records(experiments_path or checkpoint.parent / "experiments.json")
    if not records:
        return checkpoint
    current = max(records, key=lambda item: item["run"])
    committed = checkpoint.parent / "runs" / f"{current['run']}.pt"
    if committed.is_file():
        return committed
    # Older installations did not keep immutable run files. Preserve their
    # current copy until the first version using the new publication protocol.
    if current.get("checkpoint") is None:
        return checkpoint
    raise ValueError("当前训练版本的权重缺失，请联系课程管理员恢复。")
