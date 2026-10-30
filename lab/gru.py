"""A small GRU classifier and gate-level evidence trace for the GRU lesson."""
from __future__ import annotations

import re
from pathlib import Path

import torch
from torch import nn

from .core import LABELS, MAX_LEN, ROOT, tokenize

CHECKPOINT = ROOT / "artifacts" / "chinese_gru.pt"
EMBED_DIM = 24
HIDDEN_DIM = 24


class TinyGRUCell(nn.Module):
    """GRU cell with explicit reset/update/candidate projections for inspection."""

    def __init__(self, input_dim: int = EMBED_DIM, hidden_dim: int = HIDDEN_DIM):
        super().__init__()
        self.input_projection = nn.Linear(input_dim, hidden_dim * 3)
        self.hidden_projection = nn.Linear(hidden_dim, hidden_dim * 3)

    def forward(self, x: torch.Tensor, previous: torch.Tensor):
        input_reset, input_update, input_candidate = self.input_projection(x).chunk(3, dim=-1)
        hidden_reset, hidden_update, hidden_candidate = self.hidden_projection(previous).chunk(3, dim=-1)
        reset_gate = torch.sigmoid(input_reset + hidden_reset)
        update_gate = torch.sigmoid(input_update + hidden_update)
        candidate_hidden = torch.tanh(input_candidate + reset_gate * hidden_candidate)
        hidden = (1 - update_gate) * candidate_hidden + update_gate * previous
        return hidden, reset_gate, update_gate, candidate_hidden


class TinyGRU(nn.Module):
    """A compact one-layer GRU classifier used by the interactive lesson."""

    def __init__(self, vocab_size: int):
        super().__init__()
        self.embedding = nn.Embedding(vocab_size, EMBED_DIM, padding_idx=0)
        self.gru_cell = TinyGRUCell()
        self.classifier = nn.Linear(HIDDEN_DIM, len(LABELS))

    def forward(self, ids: torch.Tensor, lengths: torch.Tensor):
        embedded = self.embedding(ids)
        hidden = embedded.new_zeros((ids.shape[0], HIDDEN_DIM))
        states = []
        for index in range(ids.shape[1]):
            proposed, _, _, _ = self.gru_cell(embedded[:, index], hidden)
            active = (lengths > index).unsqueeze(-1)
            hidden = torch.where(active, proposed, hidden)
            states.append(hidden)
        states = torch.stack(states, dim=1)
        last = states[torch.arange(ids.shape[0], device=ids.device), lengths - 1]
        return self.classifier(last), embedded, states


def encode_gru(text: str, vocab: dict[str, int]) -> tuple[torch.Tensor, int, dict]:
    """Encode user text with the same token and truncation contract as RNN/LSTM."""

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


def trace_gru(model: TinyGRU, vocab: dict[str, int], text: str) -> dict:
    """Return a forward trace with both gates and state values for each token."""

    ids, length, token_info = encode_gru(text, vocab)
    model.eval()
    with torch.no_grad():
        logits, embeddings, states = model(ids, torch.tensor([length]))
        x = embeddings[0, :length]
        hidden = states[0, :length]
        previous = torch.cat((torch.zeros_like(hidden[:1]), hidden[:-1]), dim=0)
        input_reset, input_update, input_candidate = model.gru_cell.input_projection(x).chunk(3, dim=-1)
        hidden_reset, hidden_update, hidden_candidate = model.gru_cell.hidden_projection(previous).chunk(3, dim=-1)
        reset_gate = torch.sigmoid(input_reset + hidden_reset)
        update_gate = torch.sigmoid(input_update + hidden_update)
        candidate_hidden = torch.tanh(input_candidate + reset_gate * hidden_candidate)
        reconstructed_hidden = (1 - update_gate) * candidate_hidden + update_gate * previous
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
            "previous_hidden": _values(previous[index]),
            "reset_gate": _values(reset_gate[index]),
            "update_gate": _values(update_gate[index]),
            "candidate_hidden": _values(candidate_hidden[index]),
            "hidden": _values(hidden[index]),
            "reconstructed_hidden": _values(reconstructed_hidden[index]),
        } for index in range(length)],
        "hidden_dim": HIDDEN_DIM,
        "parameter_count": sum(parameter.numel() for parameter in model.parameters()),
        "logits": _values(logits),
        "probabilities": _values(probabilities),
        "labels": LABELS,
    }


def load_gru_checkpoint(path: Path = CHECKPOINT) -> tuple[TinyGRU, dict]:
    if not path.exists():
        raise FileNotFoundError("缺少 GRU 模型权重，请运行 python -m lab.gru_train")
    bundle = torch.load(path, map_location="cpu", weights_only=False)
    model = TinyGRU(len(bundle["vocab"]))
    model.load_state_dict(bundle["state_dict"])
    model.eval()
    return model, bundle["vocab"]
