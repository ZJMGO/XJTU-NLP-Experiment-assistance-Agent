"""Opt-in real BERT numerical/lesson acceptance; no HTTP or account data access."""
from __future__ import annotations

import argparse
from datetime import datetime, timezone
from html.parser import HTMLParser
from importlib.metadata import version
import json
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from time import perf_counter

ROOT = Path(__file__).resolve().parents[1]


class DefaultInputs(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.current = None
        self.values: dict[str, str] = {}

    def handle_starttag(self, tag, attrs):
        element_id = dict(attrs).get("id")
        if tag == "textarea" and element_id in ("bert-text", "bert-experiment-text"):
            self.current = element_id
            self.values[element_id] = ""

    def handle_data(self, data):
        if self.current:
            self.values[self.current] += data

    def handle_endtag(self, tag):
        if tag == "textarea":
            self.current = None


def require(condition: bool, message: str) -> None:
    if not condition:
        raise AssertionError(message)


def verify_trace(text, model, tokenizer, bert, torch) -> dict:
    """Recompute from the actual tensors, independently of trace serialization."""
    calls = []
    hook = model.register_forward_hook(lambda *_: calls.append(1))
    try:
        trace = bert.trace_bert(text, candidate_ids=[model.config.vocab_size - 1])
        selected = bert.trace_bert(text, layer=12, head=11)
    finally:
        hook.remove()
    require(len(calls) == 1, "Changing layer/head unexpectedly reran inference")
    encoded = tokenizer(text, return_tensors="pt", add_special_tokens=True,
                        truncation=False, padding=False)
    ids = encoded["input_ids"]
    index, count = trace["mask_index"], len(trace["tokens"])
    require(trace["ids"] == ids[0].tolist(), "Token IDs differ from the real tokenizer")
    require(trace["tokens"] == tokenizer.convert_ids_to_tokens(ids[0].tolist()),
            "Token strings differ from WordPiece")
    require(tokenizer.unk_token_id not in trace["ids"], "A preset contains an unknown token")
    require(count <= bert.MAX_TOKENS and trace["ids"][index] == tokenizer.mask_token_id,
            "Invalid mask position or input length")
    with torch.inference_mode():
        output = model(**encoded, output_hidden_states=True, output_attentions=True,
                       return_dict=True)
        embeddings = model.bert.embeddings
        word = embeddings.word_embeddings(ids)[0, index]
        position = embeddings.position_embeddings(embeddings.position_ids[:, :count])[0, index]
        token_type = embeddings.token_type_embeddings(encoded["token_type_ids"])[0, index]
        combined = word + position + token_type
        normalized = embeddings.LayerNorm(combined)
        probabilities = torch.softmax(output.logits[0, index].float(), dim=-1)
        reference_probabilities = torch.softmax(output.logits[0, index].double(), dim=-1)

    def error(actual, expected) -> float:
        return float((torch.tensor(actual) - expected.detach().float().cpu()).abs().max())

    vector_errors = [error(trace["embedding"][name], tensor[:bert.VECTOR_SAMPLE])
                     for name, tensor in (("word", word), ("position", position),
                                          ("token_type", token_type), ("combined", combined))]
    require(torch.allclose(normalized, output.hidden_states[0][0, index], atol=1e-6),
            "LayerNorm input does not reproduce hidden_states[0]")
    for layer, state in enumerate(output.hidden_states):
        vector = state[0, index].float()
        vector_errors.append(error(trace["hidden_by_layer"][layer]["vector"],
                                   vector[:bert.VECTOR_SAMPLE]))
        require(abs(trace["hidden_by_layer"][layer]["norm"] - float(vector.norm())) <= 0.000051,
                "A hidden-state norm differs beyond its four-decimal display precision")
    require(max(vector_errors) <= 0.000051, "Embedding/hidden vector differs beyond rounding")
    attention_errors = [error(result["attention"], output.attentions[layer - 1][0, head])
                        for result, layer, head in ((trace, 6, 0), (selected, 12, 11))]
    require(max(attention_errors) <= 0.000051, "Attention slice differs beyond rounding")
    require(all(abs(sum(row) - 1) <= count * 0.00005 + 1e-6 for row in trace["attention"]),
            "Rounded attention rows no longer sum to one within rounding tolerance")
    probability_sum_error = abs(float(probabilities.double().sum()) - 1)
    # The 21k-way softmax itself runs in float32. Measure its accumulated
    # rounding in float64, and independently compare against float64 softmax.
    reference_probability_error = float((probabilities.double() - reference_probabilities).abs().max())
    require(bool(torch.isfinite(probabilities).all()) and probability_sum_error < 0.0001
            and reference_probability_error < 0.00005,
            f"The real MLM probability distribution is invalid (sum error {probability_sum_error})")
    top = torch.topk(probabilities, bert.TOP_K)
    require([row["id"] for row in trace["masked_predictions"]] == top.indices.tolist(),
            "Trace top-k differs from real MLM logits")
    probability_error = max(abs(row["probability"] - float(probabilities[row["id"]]))
                            for row in trace["masked_predictions"])
    require(probability_error <= 0.00000051, "Top-k probabilities differ beyond rounding")
    candidate = trace["candidate_probabilities"][0]
    require(candidate["id"] not in top.indices.tolist(), "Exact-probability probe must be outside top-k")
    require(candidate["probability"] == float(probabilities[candidate["id"]]),
            "An outside-top-k candidate probability differs from the full distribution")
    require(trace["masked_predictions"] == selected["masked_predictions"],
            "Changing the displayed layer/head changed MLM predictions")
    return {"text": text, "tokens": trace["tokens"], "token_count": count,
            "mask_index": index, "top_1": trace["masked_predictions"][0],
            "max_vector_error": max(vector_errors), "max_attention_error": max(attention_errors),
            "max_probability_error": probability_error, "probability_sum_error": probability_sum_error,
            "max_probability_error_against_float64": reference_probability_error,
            "outside_top_k_candidate": candidate, "layer_head_switch_forward_calls": len(calls)}


def verify_lesson(bert, lesson) -> dict:
    with TemporaryDirectory(prefix="whylab-bert-acceptance-") as temporary:
        root = Path(temporary)
        user_id = "real-bert-acceptance"
        stages = [lesson.load_bert_lesson(root, user_id)["stage"]]

        def advance(payload):
            state = lesson.advance_bert_lesson(root, user_id, payload,
                lambda text, candidate_ids: bert.trace_bert(
                    text, lesson.LAYER, lesson.HEAD, candidate_ids=candidate_ids))
            stages.append(state["stage"])
            require(lesson.load_bert_lesson(root, user_id)["stage"] == state["stage"],
                    "The saved lesson stage differs from the response")
            return state

        advance({"action": "predict", "prediction": "不确定"})
        main = advance({"action": "run"})["main"]
        candidate = main["candidate"]
        try:
            advance({"action": "evidence", "mask_index": main["mask_index"],
                     "token_count": main["token_count"], "candidate_id": candidate["id"] + 1})
        except ValueError:
            pass
        else:
            raise AssertionError("Forged candidate evidence was accepted")
        require(lesson.load_bert_lesson(root, user_id)["stage"] == 2,
                "Rejected evidence advanced the saved stage")
        advance({"action": "evidence", "mask_index": main["mask_index"],
                 "token_count": main["token_count"], "candidate_id": candidate["id"],
                 "probability_a": candidate["probability_a"], "probability_b": candidate["probability_b"]})
        advance({"action": "explain", "observation": "本次按同一词表 ID 核对两条输入的候选概率。",
                 "mechanism": "固定模型可以通过双向注意力读取不同的右侧上下文。",
                 "limit": "本验收只验证计算与流程，不判定学生文字理解程度。"})
        advance({"action": "transfer_predict", "prediction": "不确定"})
        transfer = advance({"action": "transfer_run"})["transfer"]
        candidate = transfer["candidate"]
        advance({"action": "transfer_evidence", "candidate_id": candidate["id"],
                 "probability_a": candidate["probability_a"], "probability_b": candidate["probability_b"]})
        advance({"action": "finish", "reflection": "这是自动验收用的文字记录：两组输入使用固定 checkpoint 和同一候选 ID 核对概率；检查归档可读性，不把流程完成解释为学生已经理解，也不把注意力解释为因果贡献。",
                 "next_question": "右侧不同情境如何改变同一候选的概率？",
                 "next_change": "只改变右侧一处等长文字",
                 "next_controls": "固定模型、左侧、掩码索引和词元长度",
                 "next_measure": "在新的句子中读取同一候选的概率差"})
        require(stages == list(range(9)), "The full lesson did not advance through stages 0–8")
        require(lesson.load_bert_lesson(root, "other-account")["stage"] == 0,
                "A second account inherited the acceptance lesson")
        require((root / user_id / "bert_lesson.json.bak").is_file(), "No recovery record was saved")
        from lab.learning_portfolio import build_learning_portfolio
        record = next(row for row in build_learning_portfolio(root, user_id)["lessons"] if row["id"] == "bert")
        require(record["flow_complete"] and len(record["verified"]) == 2,
                "The completed portfolio lacks both verified BERT runs")
        return {"main": main, "transfer": transfer, "persisted_stages": stages,
                "forged_evidence_rejected": True, "account_isolation": True,
                "portfolio_verified_runs": len(record["verified"]),
                "student_understanding_assessed": False, "temporary_records_removed": True}


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--allow-download", action="store_true", help="Allow missing checkpoint files to download; default is strictly offline")
    parser.add_argument("--threads", type=int, default=2, choices=range(1, 9), metavar="1-8")
    parser.add_argument("--output", type=Path, help="Optional JSON acceptance report path")
    args = parser.parse_args(argv)
    os.environ["HF_HUB_OFFLINE"] = "0" if args.allow_download else "1"
    os.environ["TRANSFORMERS_OFFLINE"] = "0" if args.allow_download else "1"
    sys.path.insert(0, str(ROOT))
    started = perf_counter()
    try:
        import torch
        from lab import bert, bert_lesson as lesson
        torch.set_num_threads(args.threads)
        model, tokenizer = bert.load_bert()
        load_seconds = perf_counter() - started
        require((model.config.hidden_size, model.config.num_hidden_layers, model.config.num_attention_heads)
                == (bert.HIDDEN_SIZE, bert.LAYERS, bert.HEADS), "Unexpected BERT architecture")
        require(not model.training and next(model.parameters()).device.type == "cpu", "BERT must use CPU eval mode")
        defaults = DefaultInputs()
        defaults.feed((ROOT / "web" / "bert.html").read_text(encoding="utf-8"))
        require(defaults.values == {"bert-text": lesson.MAIN_A, "bert-experiment-text": lesson.MAIN_B},
                "The model page's default pair must match the accepted equal-length main pair")
        presets = [verify_trace(text, model, tokenizer, bert, torch)
                   for text in (lesson.MAIN_A, lesson.MAIN_B, lesson.TRANSFER_A, lesson.TRANSFER_B)]
        course = verify_lesson(bert, lesson)
        report = {"status": "passed", "checked_at_utc": datetime.now(timezone.utc).isoformat(),
                  "checkpoint": bert.MODEL_ID, "revision": getattr(model.config, "_commit_hash", None),
                  "offline": not args.allow_download, "cpu_threads": args.threads,
                  "runtime": {name: version(name) for name in ("torch", "transformers", "safetensors", "tokenizers")},
                  "load_seconds": round(load_seconds, 3), "elapsed_seconds": round(perf_counter() - started, 3),
                  "presets": presets, "lesson": course}
        if args.output:
            args.output.parent.mkdir(parents=True, exist_ok=True)
            args.output.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(json.dumps(report, ensure_ascii=False, indent=2))
        return 0
    except Exception as error:
        print(f"Real BERT acceptance failed: {type(error).__name__}: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
