"""A tiny, deterministic HMM POS tagger with inspectable Viterbi evidence."""
from __future__ import annotations

import math
import re
from collections import Counter
from collections.abc import Iterable, Sequence

MAX_TEXT_CHARS = 120
MAX_TOKENS = 12
START = "<BOS>"
END = "<EOS>"

# Repetition is intentional: it makes the transition/emission trade-off visible
# with hand-checkable add-one probabilities rather than a pretrained tagger.
TRAINING_SENTENCES: tuple[tuple[tuple[str, str], ...], ...] = (
    *((("研究", "NOUN"),) for _ in range(18)),
    *((("模型", "NOUN"),) for _ in range(10)),
    (("学生", "NOUN"), ("研究", "VERB"), ("模型", "NOUN")),
    (("学生", "NOUN"), ("研究", "VERB"), ("模型", "NOUN")),
    (("学生", "NOUN"), ("研究", "VERB"), ("模型", "NOUN")),
    (("老师", "NOUN"), ("观察", "VERB"), ("文本", "NOUN")),
    (("我们", "PRON"), ("喜欢", "VERB"), ("语言", "NOUN")),
    (("自然语言", "NOUN"), ("很有趣", "ADJ")),
    (("研究", "NOUN"), ("成果", "NOUN")),
    (("研究", "NOUN"), ("方法", "NOUN")),
)

_TOKEN_RE = re.compile(r"\S+")


def tokenize(text: str) -> list[str]:
    """Use whitespace-delimited words so segmentation is not hidden in the demo."""
    return _TOKEN_RE.findall(text.strip())


def _validate_sentences(sentences: Iterable[Sequence[tuple[str, str]]]) -> list[tuple[tuple[str, str], ...]]:
    normalized = []
    for sentence in sentences:
        items = tuple(sentence)
        if not items:
            continue
        if any(not isinstance(pair, (tuple, list)) or len(pair) != 2 or
               not isinstance(pair[0], str) or not pair[0].strip() or
               not isinstance(pair[1], str) or not pair[1].strip()
               for pair in items):
            raise ValueError("训练样例必须由非空 (token, tag) 对组成")
        normalized.append(tuple((pair[0].strip(), pair[1].strip()) for pair in items))
    if not normalized:
        raise ValueError("至少需要一条非空词性标注样例")
    return normalized


def build_hmm(sentences: Iterable[Sequence[tuple[str, str]]] = TRAINING_SENTENCES) -> dict:
    """Count a small supervised HMM and expose add-one-smoothed probabilities."""
    rows = _validate_sentences(sentences)
    tags = tuple(sorted({tag for sentence in rows for _, tag in sentence}))
    vocabulary = tuple(sorted({token for sentence in rows for token, _ in sentence}))
    initial_counts: Counter[str] = Counter()
    transition_counts: Counter[tuple[str, str]] = Counter()
    emission_counts: Counter[tuple[str, str]] = Counter()
    tag_counts: Counter[str] = Counter()
    outgoing_counts: Counter[str] = Counter()
    for sentence in rows:
        initial_counts[sentence[0][1]] += 1
        previous = START
        for token, tag in sentence:
            transition_counts[(previous, tag)] += 1
            outgoing_counts[previous] += 1
            emission_counts[(tag, token)] += 1
            tag_counts[tag] += 1
            previous = tag
        transition_counts[(previous, END)] += 1
        outgoing_counts[previous] += 1

    initial_denominator = len(rows) + len(tags)
    initial = {tag: (initial_counts[tag] + 1) / initial_denominator for tag in tags}
    transition_targets = (*tags, END)
    transitions = {START: initial.copy()}
    for previous in tags:
        denominator = outgoing_counts[previous] + len(transition_targets)
        transitions[previous] = {
            target: (transition_counts[(previous, target)] + 1) / denominator
            for target in transition_targets
        }
    emissions = {}
    for tag in tags:
        denominator = tag_counts[tag] + len(vocabulary)
        emissions[tag] = {
            token: (emission_counts[(tag, token)] + 1) / denominator
            for token in vocabulary
        }
    return {
        "tags": tags,
        "vocabulary": vocabulary,
        "sentences": tuple(rows),
        "initial_counts": initial_counts,
        "transition_counts": transition_counts,
        "emission_counts": emission_counts,
        "tag_counts": tag_counts,
        "outgoing_counts": outgoing_counts,
        "initial": initial,
        "transitions": transitions,
        "emissions": emissions,
    }


def _argmax(scores: dict[str, float]) -> str:
    return max(scores, key=lambda key: (scores[key], key))


def _decode(tokens: list[str], model: dict) -> tuple[list[dict], list[str], list[str], float]:
    tags = model["tags"]
    initial = model["initial"]
    transitions = model["transitions"]
    emissions = model["emissions"]
    dynamic: dict[str, float] = {}
    backpointers: list[dict[str, str | None]] = []
    local_path: list[str] = []
    steps = []

    for index, token in enumerate(tokens):
        candidates = []
        pointer: dict[str, str | None] = {}
        current_scores: dict[str, float] = {}
        for tag in tags:
            emission = math.log(emissions[tag][token])
            if index == 0:
                best_previous = None
                best_prefix = math.log(initial[tag])
                candidate_scores = {START: best_prefix + emission}
            else:
                candidate_scores = {
                    previous: dynamic[previous] + math.log(transitions[previous][tag]) + emission
                    for previous in tags
                }
                best_previous = _argmax(candidate_scores)
            current_scores[tag] = max(candidate_scores.values())
            pointer[tag] = best_previous
            candidates.append({
                "tag": tag,
                "emission_probability": round(emissions[tag][token], 8),
                "best_previous_tag": best_previous,
                "best_path_log_probability": round(current_scores[tag], 8),
                "predecessor_scores": {
                    previous: round(score, 8)
                    for previous, score in candidate_scores.items()
                },
            })

        if index == 0:
            greedy_scores = {
                tag: math.log(initial[tag]) + math.log(emissions[tag][token])
                for tag in tags
            }
        else:
            previous = local_path[-1]
            greedy_scores = {
                tag: math.log(transitions[previous][tag]) + math.log(emissions[tag][token])
                for tag in tags
            }
        local_path.append(_argmax(greedy_scores))
        viterbi_tag = _argmax(current_scores)
        steps.append({
            "index": index,
            "token": token,
            "candidates": candidates,
            "best_prefix_tag": viterbi_tag,
            "greedy_tag": local_path[-1],
            "greedy_scores": {tag: round(score, 8) for tag, score in greedy_scores.items()},
        })
        dynamic = current_scores
        backpointers.append(pointer)

    final_scores = {
        tag: dynamic[tag] + math.log(transitions[tag][END])
        for tag in tags
    }
    final_tag = _argmax(final_scores)
    best_log_probability = final_scores[final_tag]
    best_path = [final_tag]
    for index in range(len(tokens) - 1, 0, -1):
        previous = backpointers[index][best_path[-1]]
        if previous is None:
            raise RuntimeError("Viterbi 回溯路径不完整")
        best_path.append(previous)
    best_path.reverse()
    steps[-1]["final_scores_including_eos"] = {
        tag: round(score, 8) for tag, score in final_scores.items()
    }
    steps[-1]["selected_final_tag"] = final_tag
    return steps, best_path, local_path, best_log_probability


def trace_hmm(text: str, sentences: Iterable[Sequence[tuple[str, str]]] = TRAINING_SENTENCES) -> dict:
    """Trace supervised HMM tagging, local greedy decisions, and Viterbi backtracking."""
    if not isinstance(text, str) or not text.strip() or len(text) > MAX_TEXT_CHARS:
        raise ValueError(f"请输入以空格分隔的 1–{MAX_TEXT_CHARS} 字符文本")
    tokens = tokenize(text)
    if not tokens:
        raise ValueError("请输入至少一个空格分隔的词元")
    if len(tokens) > MAX_TOKENS:
        raise ValueError(f"教学演示最多支持 {MAX_TOKENS} 个词元")
    model = build_hmm(sentences)
    unknown = [token for token in tokens if token not in model["vocabulary"]]
    if unknown:
        raise ValueError("训练词表中没有这些词元：" + "、".join(dict.fromkeys(unknown)) + "。请使用词表内词元并以空格分隔。")

    steps, best_path, greedy_path, best_log_probability = _decode(tokens, model)
    greedy_log_probability = (
        math.log(model["initial"][greedy_path[0]]) +
        sum(math.log(model["emissions"][tag][token]) for tag, token in zip(greedy_path, tokens)) +
        sum(math.log(model["transitions"][left][right]) for left, right in zip(greedy_path, greedy_path[1:])) +
        math.log(model["transitions"][greedy_path[-1]][END])
    )
    return {
        "text": text,
        "tokens": tokens,
        "tags": list(model["tags"]),
        "vocabulary": list(model["vocabulary"]),
        "training_sentence_count": len(model["sentences"]),
        "smoothing": "Add-One / Laplace",
        "initial_probabilities": {tag: round(value, 8) for tag, value in model["initial"].items()},
        "transition_probabilities": {
            previous: {tag: round(value, 8) for tag, value in row.items()}
            for previous, row in model["transitions"].items()
        },
        "emission_probabilities": {
            tag: {token: round(value, 8) for token, value in row.items()}
            for tag, row in model["emissions"].items()
        },
        "steps": steps,
        "viterbi_tags": best_path,
        "greedy_tags": greedy_path,
        "viterbi_log_probability": round(best_log_probability, 8),
        "greedy_log_probability": round(greedy_log_probability, 8),
        "path_difference": best_path != greedy_path,
        "scope": (
            "使用手工构造的小型词性标注样例和 Add-One 平滑，词元必须由空格分隔并全部在词表内。"
            "本实验用于观察 HMM 概率与动态规划，适用范围限于给定词表和教学词性标签。"
        ),
    }
