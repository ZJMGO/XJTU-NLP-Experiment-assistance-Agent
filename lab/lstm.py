"""A small LSTM classifier and gate-level evidence trace for the LSTM lesson."""
from __future__ import annotations

import re
from pathlib import Path

import torch
from torch import nn

from .core import LABELS, MAX_LEN, ROOT, tokenize

CHECKPOINT = ROOT / "artifacts" / "chinese_lstm.pt"
EMBED_DIM = 24
HIDDEN_DIM = 24


class TinyLSTM(nn.Module):
    """A compact one-layer LSTM classifier used by the interactive lesson."""

    def __init__(self, vocab_size: int):
        super().__init__()
        self.embedding = nn.Embedding(vocab_size, EMBED_DIM, padding_idx=0)
        self.lstm = nn.LSTM(EMBED_DIM, HIDDEN_DIM, batch_first=True)
        self.classifier = nn.Linear(HIDDEN_DIM, len(LABELS))

    def forward(self, ids: torch.Tensor, lengths: torch.Tensor):
        embedded = self.embedding(ids)
        states, _ = self.lstm(embedded)
        last = states[torch.arange(ids.shape[0], device=ids.device), lengths - 1]
        return self.classifier(last), embedded, states


def encode_lstm(text: str, vocab: dict[str, int]) -> tuple[torch.Tensor, int, dict]:
    """Encode user text with the same token and truncation contract as the RNN lesson."""

    if not text.strip() or len(text) > 240:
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


def _values(tensor: torch.Tensor) -> list[float]:
    return [round(float(value), 4) for value in tensor.detach().cpu().tolist()]


def trace_lstm(model: TinyLSTM, vocab: dict[str, int], text: str) -> dict:
    """Return one forward trace with the four LSTM gates and cell state per token."""

    ids, length, token_info = encode_lstm(text, vocab)
    model.eval()
    with torch.no_grad():
        logits, embeddings, states = model(ids, torch.tensor([length]))
        x = embeddings[0, :length]
        recorded_hidden = states[0, :length]

        # PyTorch stores gates in input, forget, cell-candidate, output order.
        cell = model.lstm
        previous_hidden = torch.cat((torch.zeros_like(recorded_hidden[:1]),
                                     recorded_hidden[:-1]), dim=0)
        previous_cell = torch.zeros_like(recorded_hidden)
        input_linear = x @ cell.weight_ih_l0.T + cell.bias_ih_l0
        state_linear = previous_hidden @ cell.weight_hh_l0.T + cell.bias_hh_l0
        gates = input_linear + state_linear
        input_gate, forget_gate, candidate_gate, output_gate = gates.chunk(4, dim=-1)
        input_gate = torch.sigmoid(input_gate)
        forget_gate = torch.sigmoid(forget_gate)
        candidate_gate = torch.tanh(candidate_gate)
        output_gate = torch.sigmoid(output_gate)
        recorded_cell = torch.zeros_like(recorded_hidden)
        for index in range(length):
            prior = recorded_cell[index - 1] if index else torch.zeros_like(recorded_cell[index])
            previous_cell[index] = prior
            recorded_cell[index] = (forget_gate[index] * prior
                                     + input_gate[index] * candidate_gate[index])
        reconstructed_hidden = output_gate * torch.tanh(recorded_cell)
        logits = logits[0]
        probabilities = torch.softmax(logits, dim=-1)

    return {
        "text": text,
        **token_info,
        "steps": [{
            "index": index,
            "token": token_info["tokens"][index],
            "token_id": token_info["ids"][index],
            "embedding": _values(x[index]),
            "previous_hidden": _values(previous_hidden[index]),
            "previous_cell": _values(previous_cell[index]),
            "input_gate": _values(input_gate[index]),
            "forget_gate": _values(forget_gate[index]),
            "candidate_cell": _values(candidate_gate[index]),
            "output_gate": _values(output_gate[index]),
            "cell": _values(recorded_cell[index]),
            "hidden": _values(recorded_hidden[index]),
            "reconstructed_hidden": _values(reconstructed_hidden[index]),
        } for index in range(length)],
        "hidden_dim": HIDDEN_DIM,
        "parameter_count": sum(parameter.numel() for parameter in model.parameters()),
        "logits": _values(logits),
        "probabilities": _values(probabilities),
        "labels": LABELS,
    }


def load_lstm_checkpoint(path: Path = CHECKPOINT) -> tuple[TinyLSTM, dict]:
    if not path.exists():
        raise FileNotFoundError("缺少 LSTM 模型权重，请运行 python -m lab.lstm_train")
    bundle = torch.load(path, map_location="cpu", weights_only=False)
    model = TinyLSTM(len(bundle["vocab"]))
    model.load_state_dict(bundle["state_dict"])
    model.eval()
    return model, bundle["vocab"]
