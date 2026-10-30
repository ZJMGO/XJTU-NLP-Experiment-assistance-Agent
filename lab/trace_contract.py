"""Additive trace envelope shared by all model APIs.

Legacy top-level fields remain in place so existing lessons can migrate gradually.
"""
from __future__ import annotations

from .model_registry import MODEL_REGISTRY

TRACE_VERSION = 1


def _prediction(labels: list | None, probabilities: list | None) -> str | None:
    if not labels or not probabilities or len(labels) != len(probabilities):
        return None
    return str(labels[max(range(len(probabilities)), key=lambda index: probabilities[index])])


def enrich_trace(result: dict, model_id: str) -> dict:
    metadata = MODEL_REGISTRY[model_id]
    tokens = list(result.get("tokens") or [])
    valid = result.get("valid")
    valid_length = sum(valid) if isinstance(valid, list) else len(tokens)
    if model_id == "transformer" and isinstance(valid, list):
        tokens = tokens[:valid_length]
    labels = result.get("labels")
    probabilities = result.get("probabilities")
    if model_id == "transformer" and isinstance(result.get("masked"), dict):
        probabilities = result["masked"].get("probabilities")
    model = dict(result.get("model") or {})
    model.update({"id": metadata["id"], "name": metadata["name"], "kind": metadata["kind"]})
    result["trace_version"] = TRACE_VERSION
    result["model"] = model
    result["input"] = {
        "text": result.get("text", ""),
        "tokens": tokens,
        "ids": result.get("ids"),
        "valid_length": valid_length,
        "truncated": bool(result.get("truncated", False)),
        "original_tokens": result.get("original_tokens", len(tokens)),
        "unknown_tokens": result.get("unknown_tokens", 0),
    }
    result["output"] = {
        "labels": labels,
        "logits": result.get("logits"),
        "probabilities": probabilities,
        "prediction": _prediction(labels, probabilities),
    }
    result.setdefault("scope", metadata["description"])
    result["steps"] = result.get("steps", [])
    return result
