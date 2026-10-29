"""A small recurrent classifier and evidence trace for the RNN lesson."""
from __future__ import annotations

import math
import re
from pathlib import Path

import torch
from torch import nn

from .core import LABELS, MAX_LEN, ROOT, load_rows, make_vocab, tokenize

CHECKPOINT = ROOT / "artifacts" / "chinese_rnn.pt"
EMBED_DIM = 24
HIDDEN_DIM = 24


class TinyRNN(nn.Module):
    def __init__(self, vocab_size: int):
        super().__init__()
        self.embedding = nn.Embedding(vocab_size, EMBED_DIM, padding_idx=0)
        self.rnn = nn.RNN(EMBED_DIM, HIDDEN_DIM, batch_first=True, nonlinearity="tanh")
        self.classifier = nn.Linear(HIDDEN_DIM, len(LABELS))

    def forward(self, ids: torch.Tensor, lengths: torch.Tensor):
        embedded = self.embedding(ids)
        states, _ = self.rnn(embedded)
        last = states[torch.arange(ids.shape[0], device=ids.device), lengths - 1]
        return self.classifier(last), embedded, states


def encode_rnn(text: str, vocab: dict[str, int]) -> tuple[torch.Tensor, int, dict]:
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
        "tokens": tokens, "ids": ids[:len(tokens)], "truncated": len(raw) > MAX_LEN,
        "original_tokens": len(raw), "unknown_tokens": sum(vocab.get(token, 1) == 1 for token in tokens),
    }


def trace_rnn(model: TinyRNN, vocab: dict[str, int], text: str) -> dict:
    ids, length, token_info = encode_rnn(text, vocab)
    model.eval()
    with torch.no_grad():
        logits, embeddings, states = model(ids, torch.tensor([length]))
        x = embeddings[0, :length]
        recorded_states = states[0, :length]
        previous = torch.cat((torch.zeros_like(recorded_states[:1]), recorded_states[:-1]), dim=0)
        cell = model.rnn
        input_linear = x @ cell.weight_ih_l0.T + cell.bias_ih_l0
        state_linear = previous @ cell.weight_hh_l0.T + cell.bias_hh_l0
        candidates = torch.tanh(input_linear + state_linear)
        logits = logits[0]
        probabilities = torch.softmax(logits, dim=-1)

    def values(tensor: torch.Tensor) -> list:
        return [round(value, 4) for value in tensor.detach().cpu().tolist()]

    return {
        "text": text, **token_info,
        "steps": [{"index": index, "token": token_info["tokens"][index],
                   "token_id": token_info["ids"][index],
                   "embedding": values(x[index]), "previous_hidden": values(previous[index]),
                   "input_linear": values(input_linear[index]), "state_linear": values(state_linear[index]),
                   "hidden": values(recorded_states[index]),
                   "candidate_hidden": values(candidates[index])}
                  for index in range(length)],
        "hidden_dim": HIDDEN_DIM,
        "parameter_count": sum(parameter.numel() for parameter in model.parameters()),
        "logits": values(logits), "probabilities": values(probabilities), "labels": LABELS,
    }


def load_rnn_checkpoint(path: Path = CHECKPOINT) -> tuple[TinyRNN, dict]:
    if not path.exists():
        raise FileNotFoundError("缺少 RNN 模型权重，请运行 python -m lab.rnn_train")
    bundle = torch.load(path, map_location="cpu", weights_only=False)
    model = TinyRNN(len(bundle["vocab"]))
    model.load_state_dict(bundle["state_dict"])
    model.eval()
    return model, bundle["vocab"]
