"""Train the bundled LSTM lesson checkpoint on the fixed CCSD split."""
from __future__ import annotations

import random

import torch
from torch import nn

from .core import LABELS, load_rows, make_vocab, tokenize
from .lstm import CHECKPOINT, HIDDEN_DIM, TinyLSTM


def train_lstm(epochs: int = 5, checkpoint_path=CHECKPOINT) -> dict:
    torch.manual_seed(2026)
    torch.set_num_threads(min(torch.get_num_threads(), 4))
    rows = load_rows()
    rng = random.Random(2026)
    by_label = {label: [row for row in rows if row["label"] == label] for label in range(len(LABELS))}
    for items in by_label.values():
        rng.shuffle(items)
    train_rows = sum((by_label[label][:640] for label in range(len(LABELS))), [])
    valid_rows = sum((by_label[label][640:] for label in range(len(LABELS))), [])
    vocab = make_vocab(train_rows)
    model = TinyLSTM(len(vocab))
    optimizer = torch.optim.AdamW(model.parameters(), lr=0.003)
    criterion = nn.CrossEntropyLoss()

    def batch(items):
        token_groups = [tokenize(row["text"][:240])[:48] for row in items]
        lengths = torch.tensor([len(tokens) for tokens in token_groups])
        ids = torch.tensor([[vocab.get(token, 1) for token in tokens] + [0] * (48 - len(tokens))
                            for tokens in token_groups])
        labels = torch.tensor([row["label"] for row in items])
        return ids, lengths, labels

    history = []
    for epoch in range(1, epochs + 1):
        model.train()
        rng.shuffle(train_rows)
        loss_sum = 0.0
        for start in range(0, len(train_rows), 32):
            ids, lengths, labels = batch(train_rows[start:start + 32])
            optimizer.zero_grad()
            logits, _, _ = model(ids, lengths)
            loss = criterion(logits, labels)
            loss.backward()
            optimizer.step()
            loss_sum += loss.item() * len(labels)
        model.eval()
        confusion = [[0] * len(LABELS) for _ in LABELS]
        with torch.no_grad():
            for start in range(0, len(valid_rows), 64):
                ids, lengths, labels = batch(valid_rows[start:start + 64])
                predictions = model(ids, lengths)[0].argmax(dim=-1)
                for target, predicted in zip(labels.tolist(), predictions.tolist()):
                    confusion[target][predicted] += 1
        correct = sum(confusion[i][i] for i in range(len(LABELS)))
        history.append({
            "epoch": epoch,
            "train_loss": round(loss_sum / len(train_rows), 4),
            "valid_accuracy": round(correct / len(valid_rows), 4),
            "confusion": confusion,
        })
    checkpoint_path.parent.mkdir(parents=True, exist_ok=True)
    torch.save({
        "state_dict": model.state_dict(),
        "vocab": vocab,
        "history": history,
        "config": {"epochs": epochs, "hidden_dim": HIDDEN_DIM, "seed": 2026, "model": "lstm"},
    }, checkpoint_path)
    return {"history": history, "checkpoint": checkpoint_path}


if __name__ == "__main__":
    result = train_lstm()
    print(result["history"][-1], flush=True)
