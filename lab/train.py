from __future__ import annotations

import json
import io
import random
import warnings
from pathlib import Path

import torch
from torch import nn

from .core import CHECKPOINT, EXPERIMENTS, LABELS, TinyTransformer, encode, load_rows, make_vocab
from .checkpoint_store import resolve_transformer_checkpoint, training_records
from .state_store import atomic_write


def train(epochs: int = 4, learning_rate: float = 0.002, batch_size: int = 32,
          checkpoint_path: Path = CHECKPOINT, experiments_path: Path = EXPERIMENTS,
          init_seed: int = 2026) -> list[dict]:
    if init_seed not in (2026, 2027, 2028):
        raise ValueError("初始化种子须为 2026、2027 或 2028")
    torch.manual_seed(init_seed)
    torch.set_num_threads(min(torch.get_num_threads(), 4))
    rows = load_rows()
    rng = random.Random(2026)
    by_label = {label: [row for row in rows if row["label"] == label] for label in range(len(LABELS))}
    for values in by_label.values():
        rng.shuffle(values)
    train_rows = sum((by_label[label][:640] for label in range(len(LABELS))), [])
    valid_rows = sum((by_label[label][640:] for label in range(len(LABELS))), [])
    rng.shuffle(train_rows)
    vocab = make_vocab(train_rows)
    model = TinyTransformer(len(vocab))
    optimizer = torch.optim.AdamW(model.parameters(), lr=learning_rate)
    criterion = nn.CrossEntropyLoss()

    def batches(items: list[dict]):
        for start in range(0, len(items), batch_size):
            group = items[start:start + batch_size]
            encoded = [encode(row["text"][:240], vocab) for row in group]
            yield (torch.cat([item[0] for item in encoded]),
                   torch.cat([item[1] for item in encoded]),
                   torch.tensor([row["label"] for row in group]))

    history = []
    for epoch in range(1, epochs + 1):
        model.train()
        rng.shuffle(train_rows)
        total_loss = 0.0
        gradient_norm = 0.0
        batch_count = 0
        for ids, valid, labels in batches(train_rows):
            optimizer.zero_grad()
            logits, _ = model(ids, valid)
            loss = criterion(logits, labels)
            loss.backward()
            gradient_norm += float(torch.linalg.vector_norm(model.attention.qkv.weight.grad).item())
            batch_count += 1
            optimizer.step()
            total_loss += float(loss.item()) * len(labels)
        model.eval()
        train_correct = 0
        confusion = [[0] * len(LABELS) for _ in LABELS]
        with torch.no_grad():
            for ids, valid, labels in batches(train_rows):
                logits, _ = model(ids, valid)
                train_correct += int((logits.argmax(dim=-1) == labels).sum().item())
            for ids, valid, labels in batches(valid_rows):
                logits, _ = model(ids, valid)
                for true, predicted in zip(labels.tolist(), logits.argmax(dim=-1).tolist()):
                    confusion[true][predicted] += 1
        correct = sum(confusion[i][i] for i in range(len(LABELS)))
        f1_scores = []
        for label in range(len(LABELS)):
            tp = confusion[label][label]
            fp = sum(confusion[other][label] for other in range(len(LABELS)) if other != label)
            fn = sum(confusion[label][other] for other in range(len(LABELS)) if other != label)
            f1_scores.append(2 * tp / max(1, 2 * tp + fp + fn))
        row = {"epoch": epoch, "train_loss": round(total_loss / len(train_rows), 4),
               "train_accuracy": round(train_correct / len(train_rows), 4),
               "valid_accuracy": round(correct / len(valid_rows), 4),
               "macro_f1": round(sum(f1_scores) / len(f1_scores), 4),
               "attention_gradient_norm": round(gradient_norm / max(1, batch_count), 4),
               "confusion": confusion}
        history.append(row)
        print(row, flush=True)
    publish_training_result(
        {"state_dict": model.state_dict(), "vocab": vocab, "history": history,
         "config": {"epochs": epochs, "learning_rate": learning_rate,
                    "batch_size": batch_size, "init_seed": init_seed}},
        {"epochs": epochs, "learning_rate": learning_rate, "batch_size": batch_size,
         "init_seed": init_seed, "final": history[-1], "history": history},
        checkpoint_path, experiments_path)
    return history


def publish_training_result(bundle: dict, record: dict, checkpoint_path: Path,
                            experiments_path: Path) -> None:
    """Publish immutable weights, then commit their record in one replacement."""
    experiments = training_records(experiments_path)
    checkpoint_path.parent.mkdir(parents=True, exist_ok=True)
    runs_dir = checkpoint_path.parent / "runs"
    runs_dir.mkdir(parents=True, exist_ok=True)
    if experiments and checkpoint_path.exists():
        previous = runs_dir / f"{max(item['run'] for item in experiments)}.pt"
        if not previous.exists():
            atomic_write(previous, resolve_transformer_checkpoint(checkpoint_path, experiments_path).read_bytes())
    # A failed publication may leave an uncommitted immutable file. Do not
    # overwrite it on the next attempt; only the manifest exposes a new run.
    existing_runs = [int(path.stem) for path in runs_dir.glob("*.pt") if path.stem.isdecimal()]
    run_number = max([item["run"] for item in experiments] + existing_runs, default=0) + 1
    run_checkpoint = runs_dir / f"{run_number}.pt"
    buffer = io.BytesIO()
    torch.save(bundle, buffer)
    atomic_write(run_checkpoint, buffer.getvalue())
    experiments.append({**record, "run": run_number, "checkpoint": f"runs/{run_number}.pt"})
    # This atomic manifest replacement is the publication point. All readers
    # resolve the immutable file named by its run, never the convenience copy.
    atomic_write(experiments_path, json.dumps(experiments, ensure_ascii=False, indent=2).encode("utf-8"))
    try:
        atomic_write(checkpoint_path, run_checkpoint.read_bytes())
    except OSError:
        # The committed run remains usable; a stale convenience copy must not
        # make a successful training response look like a failed publication.
        warnings.warn("训练版本已发布，当前权重副本未更新；推理仍使用已提交的版本。", RuntimeWarning)


if __name__ == "__main__":
    train()
