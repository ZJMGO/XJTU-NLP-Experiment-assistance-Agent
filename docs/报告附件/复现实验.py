r"""Reproduce the report's deterministic experiments without starting the server.

From the repository root:
    .\.venv\Scripts\python.exe -X utf8 docs/报告附件/复现实验.py
Only the adjacent JSON result is written. No account, key or checkpoint is read.
"""
from __future__ import annotations

import hashlib
import json
import math
import platform
import sys
from itertools import product
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from lab.hmm import END, build_hmm, trace_hmm
from lab.ngram import build_counts, load_training_texts, trace_ngram


def digest(path: Path) -> str:
    # Git may check out UTF-8 text as CRLF on Windows. Normalize to LF so
    # the same content in git archive has the same provenance fingerprint.
    content = path.read_text(encoding="utf-8").replace("\r\n", "\n").replace("\r", "\n")
    return hashlib.sha256(content.encode("utf-8")).hexdigest()


def main() -> None:
    text = "这家店的服务很贴心，菜也很好吃。"
    raw = trace_ngram(text, order=2, smoothing=False)
    smooth = trace_ngram(text, order=2, smoothing=True)
    vocabulary = set(build_counts(load_training_texts(), 2)["vocabulary"])
    assert set(raw["tokens"]) <= vocabulary, "The controlled text must not contain OOV."
    assert raw["zero_probability_steps"] > 0 and smooth["zero_probability_steps"] == 0
    for a, b in zip(raw["steps"], smooth["steps"]):
        assert a["count"] == b["count"] and a["context_count"] == b["context_count"]
        expected = (b["count"] + 1) / (b["context_count"] + smooth["vocabulary_size"])
        assert abs(b["probability"] - expected) <= 0.00000051
    selected = [next(s for s in smooth["steps"] if s["count"] == 0),
                next(s for s in smooth["steps"] if s["count"] > 0 and s["context_count"] > 0)]

    hmm = trace_hmm("学生 研究 模型")
    model = build_hmm()
    def joint(tags: tuple[str, ...] | list[str]) -> float:
        return (model["initial"][tags[0]] *
                math.prod(model["emissions"][tag][token] for tag, token in zip(tags, hmm["tokens"])) *
                math.prod(model["transitions"][a][b] for a, b in zip(tags, tags[1:])) *
                model["transitions"][tags[-1]][END])
    paths = list(product(model["tags"], repeat=len(hmm["tokens"])))
    best = max(joint(tags) for tags in paths)
    assert math.isclose(joint(hmm["viterbi_tags"]), best, rel_tol=1e-12)
    assert hmm["viterbi_log_probability"] > hmm["greedy_log_probability"]
    assert all(math.isclose(sum(row.values()), 1.0) for row in model["transitions"].values())
    assert all(math.isclose(sum(row.values()), 1.0) for row in model["emissions"].values())
    result = {
        "baseline_commit": "536111a",
        "python": platform.python_version(),
        "hash_convention": "UTF-8 text with CRLF/CR normalized to LF",
        "inputs_sha256_lf": {str(path.relative_to(ROOT)).replace("\\", "/"): digest(path) for path in
                          [ROOT / "data/chinese_sentiment_2400.jsonl", ROOT / "lab/ngram.py", ROOT / "lab/hmm.py"]},
        "checks": {"ngram_no_oov": True, "ngram_formula_all_steps": True,
                   "hmm_probability_normalization": True, "hmm_exhaustive_paths": len(paths),
                   "hmm_matches_exhaustive_optimum": True},
        "ngram": {"without_smoothing": raw, "with_add_one": smooth,
                  "selected_evidence": selected},
        "hmm": {"trace": hmm, "greedy_joint_probability": joint(hmm["greedy_tags"]),
                "viterbi_joint_probability": joint(hmm["viterbi_tags"]),
                "joint_probability_ratio": joint(hmm["viterbi_tags"]) / joint(hmm["greedy_tags"]),
                "log_probability_gain": hmm["viterbi_log_probability"] - hmm["greedy_log_probability"]},
    }
    output = Path(__file__).with_name("实验结果.json")
    output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"saved": str(output), "checks": result["checks"],
                      "ngram": {"sentences": raw["training_sentences"], "vocabulary": raw["vocabulary_size"],
                                "tokens": len(raw["tokens"]), "steps": len(raw["steps"]),
                                "zeros_raw": raw["zero_probability_steps"],
                                "perplexity_smooth": smooth["perplexity"], "selected": selected},
                      "hmm": {"sentences": hmm["training_sentence_count"], "tags": hmm["tags"],
                              "vocabulary": len(hmm["vocabulary"]), "greedy": hmm["greedy_tags"],
                              "viterbi": hmm["viterbi_tags"], "greedy_log": hmm["greedy_log_probability"],
                              "viterbi_log": hmm["viterbi_log_probability"],
                              "ratio": result["hmm"]["joint_probability_ratio"]}}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
