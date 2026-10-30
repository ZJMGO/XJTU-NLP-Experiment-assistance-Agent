"""Single source of truth for model pages, APIs, and teaching metadata."""
from __future__ import annotations

MODEL_REGISTRY = {
    "transformer": {
        "id": "transformer",
        "name": "Transformer Encoder",
        "kind": "attention",
        "page": "/",
        "api": "/api/trace",
        "ready": True,
        "mark": "T",
        "assets": [],
        "description": "Embedding、Q/K/V、Mask、Encoder、训练与 Agent。",
    },
    "rnn": {
        "id": "rnn",
        "name": "RNN",
        "kind": "recurrent",
        "page": "/rnn.html",
        "api": "/api/rnn/trace",
        "ready": True,
        "mark": "R",
        "assets": ["/rnn.css", "/rnn.js"],
        "description": "逐词元追踪输入向量、前一状态和新隐藏状态。",
    },
    "lstm": {
        "id": "lstm",
        "name": "LSTM",
        "kind": "gated-recurrent",
        "page": "/lstm.html",
        "api": "/api/lstm/trace",
        "ready": True,
        "mark": "L",
        "assets": ["/lstm.css", "/lstm.js"],
        "description": "观察遗忘门、输入门、输出门和细胞状态。",
    },
    "gru": {
        "id": "gru",
        "name": "GRU",
        "kind": "gated-recurrent",
        "page": "/gru.html",
        "api": "/api/gru/trace",
        "ready": True,
        "mark": "G",
        "assets": ["/gru.css", "/gru.js"],
        "description": "比较重置门、更新门、候选状态与最终隐藏状态。",
    },
    "ngram": {
        "id": "ngram",
        "name": "N-gram + Add-One",
        "kind": "statistical",
        "page": "/ngram.html",
        "api": "/api/ngram/trace",
        "ready": True,
        "mark": "N",
        "assets": ["/ngram.css", "/ngram.js"],
        "description": "查看上下文计数、条件概率、零频和困惑度。",
    },
}


def ready_models() -> list[dict]:
    return [dict(item) for item in MODEL_REGISTRY.values() if item["ready"]]


def model_for_api(route: str) -> str | None:
    for item in MODEL_REGISTRY.values():
        if item["api"] == route:
            return item["id"]
    return None


def model_pages() -> set[str]:
    return {item["page"] for item in MODEL_REGISTRY.values()
            if item["ready"] and item["page"] != "/"}


def model_static_assets() -> set[str]:
    return {asset for item in MODEL_REGISTRY.values() if item["ready"]
            for asset in item.get("assets", [])}
