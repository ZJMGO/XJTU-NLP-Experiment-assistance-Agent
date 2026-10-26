from __future__ import annotations

import json
import random
import shutil
from pathlib import Path

import torch
from torch import nn

from .core import CHECKPOINT, EXPERIMENTS, LABELS, TinyTransformer, encode, load_rows, make_vocab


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
    experiments = json.loads(experiments_path.read_text(encoding="utf-8")) if experiments_path.exists() else []
    checkpoint_path.parent.mkdir(parents=True, exist_ok=True)
    runs_dir = checkpoint_path.parent / "runs"
    runs_dir.mkdir(parents=True, exist_ok=True)
    if experiments and checkpoint_path.exists():
        previous = runs_dir / f"{experiments[-1]['run']}.pt"
        if not previous.exists():
            temporary_previous = previous.with_suffix(".tmp")
            shutil.copyfile(checkpoint_path, temporary_previous)
            temporary_previous.replace(previous)
    run_number = max((item["run"] for item in experiments), default=0) + 1
    run_checkpoint = runs_dir / f"{run_number}.pt"
    temporary_run = run_checkpoint.with_suffix(".tmp")
    torch.save({"state_dict": model.state_dict(), "vocab": vocab, "history": history,
                "config": {"epochs": epochs, "learning_rate": learning_rate,
                           "batch_size": batch_size, "init_seed": init_seed}}, temporary_run)
    temporary_run.replace(run_checkpoint)
    temporary_checkpoint = checkpoint_path.with_suffix(".tmp")
    shutil.copyfile(run_checkpoint, temporary_checkpoint)
    temporary_checkpoint.replace(checkpoint_path)
    experiments.append({"run": run_number,
                        "epochs": epochs, "learning_rate": learning_rate,
                        "batch_size": batch_size, "init_seed": init_seed,
                        "final": history[-1], "history": history})
    experiments_path.parent.mkdir(parents=True, exist_ok=True)
    temporary_experiments = experiments_path.with_suffix(".tmp")
    temporary_experiments.write_text(json.dumps(experiments, ensure_ascii=False, indent=2), encoding="utf-8")
    temporary_experiments.replace(experiments_path)
    return history


if __name__ == "__main__":
    train()
