from __future__ import annotations

import ast
import json
import math
import re
from pathlib import Path

import torch
from torch import nn
from .checkpoint_store import resolve_transformer_checkpoint

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data" / "chinese_sentiment_2400.jsonl"
CHECKPOINT = ROOT / "artifacts" / "chinese_transformer.pt"
EXPERIMENTS = ROOT / "artifacts" / "experiments.json"
MAX_LEN = 48
DIM = 32
HEADS = 2
LABELS = ["正向", "中性", "负向"]
EXAMPLES = [
    {"title": "短评：观察 padding", "text": "这家店的服务很贴心，菜也很好吃。"},
    {"title": "转折表达", "text": "虽然外观很好看，但是电池不耐用，用了两天就想退货。"},
    {"title": "较长评论：观察截断", "text": "我原本很期待这家新开的餐厅，环境确实不错，服务员态度也很好，但是等菜的时间太久，主菜端上来已经凉了，价格也比周围的店高出不少，下次应该不会再来了。"},
]
TOKEN_RE = re.compile(r"[\u4e00-\u9fff]|[a-z]+|[0-9]+|[^\s]", re.I)


def tokenize(text: str) -> list[str]:
    return TOKEN_RE.findall(text.lower())


def load_rows() -> list[dict]:
    if not DATA.exists():
        raise FileNotFoundError("缺少语料，请先运行 python scripts/prepare_data.py")
    return [json.loads(line) for line in DATA.read_text(encoding="utf-8").splitlines() if line]


def make_vocab(rows: list[dict]) -> dict[str, int]:
    counts: dict[str, int] = {}
    for row in rows:
        for token in tokenize(row["text"]):
            counts[token] = counts.get(token, 0) + 1
    vocab = {"<PAD>": 0, "<UNK>": 1}
    for token, count in sorted(counts.items(), key=lambda item: (-item[1], item[0])):
        if count >= 2:
            vocab[token] = len(vocab)
    return vocab


def encode(text: str, vocab: dict[str, int]) -> tuple[torch.Tensor, torch.Tensor, dict]:
    if not text.strip() or len(text) > 240:
        raise ValueError("请输入 1–240 个字符的中文文本")
    if not re.search(r"[\u4e00-\u9fff]", text):
        raise ValueError("当前原型主打中文评论，请输入包含汉字的文本")
    raw = tokenize(text)
    if not raw:
        raise ValueError("未识别到可用 token")
    tokens = raw[:MAX_LEN]
    length = len(tokens)
    ids = [vocab.get(token, 1) for token in tokens] + [0] * (MAX_LEN - length)
    valid = [1] * length + [0] * (MAX_LEN - length)
    display = tokens + ["<PAD>"] * (MAX_LEN - length)
    return torch.tensor([ids]), torch.tensor([valid], dtype=torch.bool), {
        "tokens": display,
        "ids": ids,
        "valid": valid,
        "truncated": len(raw) > MAX_LEN,
        "original_tokens": len(raw),
        "unknown_tokens": sum(vocab.get(token, 1) == 1 for token in tokens),
    }


class Attention(nn.Module):
    def __init__(self, dim: int = DIM, heads: int = HEADS):
        super().__init__()
        self.heads = heads
        self.head_dim = dim // heads
        self.qkv = nn.Linear(dim, dim * 3)
        self.out = nn.Linear(dim, dim)

    def forward(self, x: torch.Tensor, valid: torch.Tensor, use_mask: bool, capture: bool,
                intervention=None):
        batch, seq, dim = x.shape
        qkv = self.qkv(x).reshape(batch, seq, 3, self.heads, self.head_dim)
        q, k, v = (qkv[:, :, i].transpose(1, 2) for i in range(3))
        scores = q @ k.transpose(-2, -1) / math.sqrt(self.head_dim)
        if intervention is not None:
            scores = intervention("attention", {"q": q, "k": k, "head_dim": self.head_dim}, scores)
        raw_scores = scores
        if use_mask:
            padding_condition = valid[:, None, None, :] == 0
            if intervention is not None:
                padding_condition = intervention("mask", {"padding_mask": valid, "valid": valid}, padding_condition)
            scores = scores.masked_fill(padding_condition, -1e9)
        weights = torch.softmax(scores, dim=-1)
        output = self.out((weights @ v).transpose(1, 2).reshape(batch, seq, dim))
        record = None
        if capture:
            record = {
                "q_shape": list(q.shape), "k_shape": list(k.shape), "v_shape": list(v.shape),
                "scores_shape": list(scores.shape),
                "q": q[0].detach().cpu().round(decimals=4).tolist(),
                "k": k[0].detach().cpu().round(decimals=4).tolist(),
                "v": v[0].detach().cpu().round(decimals=4).tolist(),
                "raw_scores": raw_scores[0].detach().cpu().round(decimals=4).tolist(),
                "weights": weights[0].detach().cpu().round(decimals=4).tolist(),
                "context": (weights @ v)[0].detach().cpu().round(decimals=4).tolist(),
                "projected": output[0].detach().cpu().round(decimals=4).tolist(),
            }
        return output, record


class TinyTransformer(nn.Module):
    def __init__(self, vocab_size: int):
        super().__init__()
        self.token_embedding = nn.Embedding(vocab_size, DIM, padding_idx=0)
        self.position_embedding = nn.Embedding(MAX_LEN, DIM)
        self.attention = Attention()
        self.norm1 = nn.LayerNorm(DIM)
        self.ffn = nn.Sequential(nn.Linear(DIM, DIM * 2), nn.GELU(), nn.Linear(DIM * 2, DIM))
        self.norm2 = nn.LayerNorm(DIM)
        self.classifier = nn.Linear(DIM, len(LABELS))

    def forward(self, ids: torch.Tensor, valid: torch.Tensor, use_mask: bool = True,
                capture: bool = False, intervention=None):
        positions = torch.arange(ids.shape[1], device=ids.device)[None, :]
        token_vectors = self.token_embedding(ids)
        position_vectors = self.position_embedding(positions)
        embedding = token_vectors + position_vectors
        if intervention is not None:
            embedding = intervention("embedding", {"token_vectors": token_vectors,
                                                   "position_vectors": position_vectors}, embedding)
        attention_out, attention_record = self.attention(embedding, valid, use_mask, capture, intervention)
        after_attention = self.norm1(embedding + attention_out)
        if intervention is not None:
            after_attention = intervention("encoder", {"embedding": embedding,
                                                       "attention_out": attention_out,
                                                       "norm1": self.norm1}, after_attention)
        ffn_out = self.ffn(after_attention)
        hidden = self.norm2(after_attention + ffn_out)
        pooled = (hidden * valid.unsqueeze(-1)).sum(dim=1) / valid.sum(dim=1, keepdim=True).clamp(min=1)
        if intervention is not None:
            pooled = intervention("pooling", {"hidden": hidden, "valid": valid}, pooled)
        logits = self.classifier(pooled)
        record = None
        if capture:
            record = {
                "token_embedding": token_vectors[0].detach().cpu().round(decimals=4).tolist(),
                "position_embedding": position_vectors[0].detach().cpu().round(decimals=4).tolist(),
                "embedding": embedding[0].detach().cpu().round(decimals=4).tolist(),
                "after_attention": after_attention[0].detach().cpu().round(decimals=4).tolist(),
                "ffn_output": ffn_out[0].detach().cpu().round(decimals=4).tolist(),
                "encoder_output": hidden[0].detach().cpu().round(decimals=4).tolist(),
                "pooled": pooled[0].detach().cpu().round(decimals=4).tolist(),
                "embedding_shape": list(embedding.shape),
                "encoder_shape": list(hidden.shape),
                "pooled_shape": list(pooled.shape),
                "attention": attention_record,
                "logits": logits[0].detach().cpu().round(decimals=4).tolist(),
                "probabilities": torch.softmax(logits, dim=-1)[0].detach().cpu().round(decimals=4).tolist(),
            }
        return logits, record


def trace(model: TinyTransformer, vocab: dict[str, int], text: str) -> dict:
    ids, valid, tokens = encode(text, vocab)
    model.eval()
    with torch.no_grad():
        _, masked = model(ids, valid, True, True)
        _, unmasked = model(ids, valid, False, True)
    def weight_stats(weight: torch.Tensor) -> dict:
        values = weight.detach().float().reshape(-1)
        return {"shape": list(weight.shape), "count": weight.numel(),
                "mean_abs": round(values.abs().mean().item(), 4),
                "sample": [round(value, 4) for value in values[:4].tolist()]}

    parameters = {
        "token_embedding": weight_stats(model.token_embedding.weight),
        "position_embedding": weight_stats(model.position_embedding.weight),
        "qkv": weight_stats(model.attention.qkv.weight),
        "attention_out": weight_stats(model.attention.out.weight),
        "norm1": weight_stats(model.norm1.weight),
        "ffn_in": weight_stats(model.ffn[0].weight),
        "ffn_out": weight_stats(model.ffn[2].weight),
        "norm2": weight_stats(model.norm2.weight),
        "classifier": weight_stats(model.classifier.weight),
    }
    return {"text": text, **tokens, "masked": masked, "unmasked": unmasked,
            "labels": LABELS, "parameters": parameters,
            "classifier_bias": [round(value, 4) for value in model.classifier.bias.detach().tolist()],
            "model": {"layers": 1, "heads": HEADS, "dimension": DIM, "max_length": MAX_LEN,
                      "vocab_size": len(vocab), "ffn_dimension": DIM * 2,
                      "total_parameters": sum(param.numel() for param in model.parameters()),
                      "tokenizer": "中文按字切分"}}


ALLOWED_AST = (ast.Expression, ast.Compare, ast.Eq, ast.Subscript, ast.Name, ast.Load,
               ast.Tuple, ast.Constant, ast.Slice, ast.UnaryOp, ast.Invert)


def check_mask_answer(expression: str) -> dict:
    if len(expression) > 100:
        return {"correct": False, "message": "表达式过长；这里只需要填写一个布尔条件。"}
    try:
        tree = ast.parse(expression, mode="eval")
        if any(not isinstance(node, ALLOWED_AST) or isinstance(node, ast.Name) and node.id != "padding_mask"
               for node in ast.walk(tree)):
            raise ValueError("只允许使用 padding_mask 的索引、比较或按位取反")
        result = eval(compile(tree, "<mask-answer>", "eval"), {"__builtins__": {}},
                      {"padding_mask": torch.tensor([[True, True, False, False], [True, False, False, False]])})
        expected = torch.tensor([[True, True, False, False], [True, False, False, False]])[:, None, None, :] == 0
        correct = isinstance(result, torch.Tensor) and result.dtype == torch.bool and result.shape == expected.shape and torch.equal(result, expected)
    except (SyntaxError, ValueError, TypeError, IndexError, RuntimeError) as exc:
        return {"correct": False, "message": f"表达式无法形成正确的布尔掩码：{exc}"}
    return {"correct": bool(correct), "message": "正确！现在比较同一模型有无 mask 的注意力矩阵。" if correct else "结果的形状或被遮挡的位置不对。提示：只遮挡 key 方向的 <PAD> 列。"}


def load_checkpoint(path: Path = CHECKPOINT) -> tuple[TinyTransformer, dict, list[dict]]:
    path = resolve_transformer_checkpoint(path)
    if not path.exists():
        raise FileNotFoundError("缺少模型权重，请先运行 python -m lab.train")
    bundle = torch.load(path, map_location="cpu", weights_only=False)
    model = TinyTransformer(len(bundle["vocab"]))
    model.load_state_dict(bundle["state_dict"])
    model.eval()
    return model, bundle["vocab"], bundle["history"]
