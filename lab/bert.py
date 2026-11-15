"""Pretrained Chinese BERT evidence for the course visualizer."""
from __future__ import annotations

from collections import OrderedDict
from copy import deepcopy
import threading
from typing import Any

MODEL_ID = "google-bert/bert-base-chinese"
HIDDEN_SIZE = 768
LAYERS = 12
HEADS = 12
MAX_LENGTH = 48
MAX_TOKENS = MAX_LENGTH
VECTOR_SAMPLE = 16
TOP_K = 8
TRACE_CACHE_SIZE = 2


class BertUnavailable(RuntimeError):
    """Raised when the optional BERT runtime or its checkpoint is unavailable."""


_MODEL: Any = None
_TOKENIZER: Any = None
_MODEL_LOCK = threading.RLock()
# Only the fixed pretrained runtime is cached. At 48 tokens, retained float32
# attention tensors occupy at most ~1.3 MB per input, plus small JSON summaries.
_TRACE_CACHE: OrderedDict[tuple[int, int, str], tuple[dict, tuple[Any, ...], Any]] = OrderedDict()


def load_bert() -> tuple[Any, Any]:
    """Load BERT once on CPU, preferring a complete local checkpoint.

    A normal ``from_pretrained`` call may contact the Hub even when all files
    are cached. Avoid that lookup for a working cache, but retain the usual
    download behaviour when the tokenizer or model files are missing.
    """
    global _MODEL, _TOKENIZER
    with _MODEL_LOCK:
        if _MODEL is not None and _TOKENIZER is not None:
            return _MODEL, _TOKENIZER
        try:
            from transformers import AutoModelForMaskedLM, AutoTokenizer
        except ImportError as error:
            raise BertUnavailable(
                "BERT 实验需要安装依赖：python -m pip install -r requirements-bert.txt"
            ) from error
        def read_checkpoint(local_files_only: bool) -> tuple[Any, Any]:
            tokenizer = AutoTokenizer.from_pretrained(
                MODEL_ID, local_files_only=local_files_only
            )
            model = AutoModelForMaskedLM.from_pretrained(
                MODEL_ID, use_safetensors=True, attn_implementation="eager",
                local_files_only=local_files_only,
            )
            return model, tokenizer

        try:
            try:
                model, tokenizer = read_checkpoint(local_files_only=True)
            except OSError:
                # Transformers reports absent/incomplete cached files with
                # OSError. Only that case warrants a network-enabled retry;
                # other runtime/configuration errors should remain visible.
                model, tokenizer = read_checkpoint(local_files_only=False)
            model.to("cpu")
            model.eval()
        except Exception as error:
            raise BertUnavailable(
                "无法加载 bert-base-chinese。请检查网络连接，或确认 Hugging Face 缓存中已有模型。"
            ) from error
        _MODEL, _TOKENIZER = model, tokenizer
        return _MODEL, _TOKENIZER


def _validate_options(text: str, layer: int, head: int) -> None:
    if not isinstance(text, str) or not text.strip() or len(text) > 240:
        raise ValueError("请输入 1–240 个字符的文本，并包含一个 [MASK]")
    if text.count("[MASK]") != 1:
        raise ValueError("文本中必须恰好包含一个 [MASK]")
    if isinstance(layer, bool) or not isinstance(layer, int) or not 1 <= layer <= LAYERS:
        raise ValueError(f"BERT 层编号须为 1–{LAYERS}")
    if isinstance(head, bool) or not isinstance(head, int) or not 0 <= head < HEADS:
        raise ValueError(f"注意力头编号须为 0–{HEADS - 1}")


def _round_vector(tensor: Any) -> list[float]:
    return [round(float(value), 4) for value in tensor.detach().float().cpu().tolist()]


def trace_bert(text: str, layer: int = 6, head: int = 0,
               model: Any | None = None, tokenizer: Any | None = None,
               candidate_ids: list[int] | None = None) -> dict:
    """Trace one masked prediction using the real pretrained BERT weights.

    Optional model/tokenizer arguments make the data contract testable without
    downloading the checkpoint. Runtime callers should leave them unset.
    """
    _validate_options(text, layer, head)
    if candidate_ids is not None and (not isinstance(candidate_ids, list) or len(candidate_ids) > 8
                                      or any(type(value) is not int or value < 0 for value in candidate_ids)):
        raise ValueError("指定候选须为最多 8 个非负词表 ID")
    use_cache = model is None and tokenizer is None
    with _MODEL_LOCK:
        if model is None or tokenizer is None:
            loaded_model, loaded_tokenizer = load_bert()
            model = loaded_model if model is None else model
            tokenizer = loaded_tokenizer if tokenizer is None else tokenizer
        key = (id(model), id(tokenizer), text)
        cached = _TRACE_CACHE.get(key) if use_cache else None
        if cached is None:
            cached = _inference_evidence(text, model, tokenizer)
            if use_cache:
                _TRACE_CACHE[key] = cached
                while len(_TRACE_CACHE) > TRACE_CACHE_SIZE:
                    _TRACE_CACHE.popitem(last=False)
        elif use_cache:
            _TRACE_CACHE.move_to_end(key)

        evidence, attentions, probabilities = cached
        # The response is enriched and may be mutated by callers; it must never
        # share lists or dictionaries with the retained inference evidence.
        result = deepcopy(evidence)
        selected_attention = attentions[layer - 1][0, head]
        result["attention"] = [[round(float(value), 4) for value in row]
                               for row in selected_attention.tolist()]
        result["selected_layer"] = layer
        result["selected_head"] = head
        if candidate_ids is not None:
            if any(value >= probabilities.numel() for value in candidate_ids):
                raise ValueError("指定候选的词表 ID 超出当前 BERT 词表")
            result["candidate_probabilities"] = [
                {"id": value, "token": tokenizer.convert_ids_to_tokens([value])[0],
                 "probability": float(probabilities[value].item())}
                for value in dict.fromkeys(candidate_ids)
            ]
        return result


def _inference_evidence(text: str, model: Any, tokenizer: Any) -> tuple[dict, tuple[Any, ...], Any]:
    """Compute selection-independent evidence; caller holds the model lock."""

    encoded = tokenizer(text, return_tensors="pt", add_special_tokens=True,
                        truncation=False, padding=False)
    input_ids = encoded["input_ids"].to("cpu")
    sequence_length = int(input_ids.shape[1])
    if sequence_length > MAX_TOKENS:
        raise ValueError(f"含 [CLS] 与 [SEP] 的输入最多 {MAX_TOKENS} 个 token")

    mask_token_id = getattr(tokenizer, "mask_token_id", None)
    if mask_token_id is None:
        raise BertUnavailable("当前 tokenizer 没有 [MASK] token")
    mask_positions = (input_ids[0] == mask_token_id).nonzero(as_tuple=True)[0]
    if mask_positions.numel() != 1:
        raise ValueError("分词后必须恰好保留一个 [MASK] token")
    mask_index = int(mask_positions.item())

    token_type_ids = encoded.get("token_type_ids")
    if token_type_ids is None:
        token_type_ids = input_ids.new_zeros(input_ids.shape)
    else:
        token_type_ids = token_type_ids.to("cpu")
    attention_mask = encoded.get("attention_mask")
    if attention_mask is None:
        attention_mask = input_ids.new_ones(input_ids.shape)
    else:
        attention_mask = attention_mask.to("cpu")

    tokens = tokenizer.convert_ids_to_tokens(input_ids[0].tolist())
    core = getattr(model, "bert", None)
    if core is None:
        raise BertUnavailable("已加载的模型不包含预期的 BERT 编码器")
    position_ids = core.embeddings.position_ids[:, :sequence_length].to("cpu")
    with _MODEL_LOCK:
        import torch

        model.eval()
        with torch.inference_mode():
            word = core.embeddings.word_embeddings(input_ids)[0, mask_index]
            position = core.embeddings.position_embeddings(position_ids)[0, mask_index]
            token_type = core.embeddings.token_type_embeddings(token_type_ids)[0, mask_index]
            output = model(input_ids=input_ids, token_type_ids=token_type_ids,
                           attention_mask=attention_mask, output_hidden_states=True,
                           output_attentions=True, return_dict=True)
            hidden_states = output.hidden_states
            attentions = output.attentions
            logits = output.logits[0, mask_index]
            probabilities = torch.softmax(logits.float(), dim=-1)
            values, indices = torch.topk(probabilities, k=TOP_K)

    hidden_by_layer = []
    for index, state in enumerate(hidden_states):
        vector = state[0, mask_index].detach().float().cpu()
        hidden_by_layer.append({
            "layer": index,
            "vector": _round_vector(vector[:VECTOR_SAMPLE]),
            "norm": round(float(torch.linalg.vector_norm(vector).item()), 4),
        })

    predictions = [{
        "token": tokenizer.convert_ids_to_tokens([int(token_id)])[0],
        "id": int(token_id),
        "probability": round(float(probability), 6),
    } for token_id, probability in zip(indices.tolist(), values.tolist())]
    vector = lambda tensor: _round_vector(tensor[:VECTOR_SAMPLE])

    evidence = {
        "text": text,
        "tokens": tokens,
        "ids": [int(value) for value in input_ids[0].tolist()],
        "token_type_ids": [int(value) for value in token_type_ids[0].tolist()],
        "attention_mask": [int(value) for value in attention_mask[0].tolist()],
        "mask_index": mask_index,
        "model": {
            "id": MODEL_ID,
            "checkpoint": MODEL_ID,
            "hidden_size": HIDDEN_SIZE,
            "layers": LAYERS,
            "heads": HEADS,
            "max_length": MAX_LENGTH,
        },
        "embedding": {
            "word": vector(word),
            "position": vector(position),
            "token_type": vector(token_type),
            "combined": vector(word + position + token_type),
        },
        "hidden_by_layer": hidden_by_layer,
        "masked_predictions": predictions,
        "steps": [
            {"id": "tokenize", "title": "WordPiece 分词", "detail": "文本先映射到词片段和 token ID。"},
            {"id": "embedding", "title": "构造输入表示", "detail": "词、位置与句段向量逐维相加，再经 LayerNorm 得到 hidden_states[0]；推理时 Dropout 关闭。"},
            {"id": "encoder", "title": "逐层双向编码", "detail": "每层可读取左右上下文；切换层与头只选择本次推理中的注意力切片，不改变遮盖预测。"},
            {"id": "prediction", "title": "预测掩码词元", "detail": "掩码位置的词表 logits 经 softmax 得到候选概率。"},
        ],
        "scope": "数值来自 google-bert/bert-base-chinese 预训练 checkpoint 的一次 masked language modeling 前向推理；候选词概率不是微调分类准确率。",
    }
    return (evidence, tuple(value.detach().float().cpu() for value in attentions),
            probabilities.detach().float().cpu())
