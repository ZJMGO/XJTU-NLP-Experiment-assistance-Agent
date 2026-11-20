"""A small English PCFG and top-two CKY chart for attachment experiments."""
from __future__ import annotations

import math
from collections import defaultdict
from dataclasses import dataclass
from itertools import product

MAX_TOKENS = 12
MAX_TEXT_CHARS = 160
DEFAULT_SENTENCE = "the man saw a dog with a telescope"
DEFAULT_NP_ATTACH = 0.2
VP_ATTACH = 0.35
TOP_K = 2


@dataclass(frozen=True)
class Rule:
    id: str
    lhs: str
    rhs: tuple[str, ...]
    probability: float

    def as_dict(self) -> dict:
        return {"id": self.id, "lhs": self.lhs, "rhs": list(self.rhs),
                "probability": self.probability}


@dataclass(frozen=True)
class Candidate:
    rule: Rule
    log_probability: float
    split: int | None = None
    left_rank: int | None = None
    right_rank: int | None = None

    def as_dict(self, rank: int) -> dict:
        return {
            "symbol": self.rule.lhs,
            "rank": rank,
            "probability": math.exp(self.log_probability),
            "log_probability": self.log_probability,
            "rule_id": self.rule.id,
            "split": self.split,
            "left_rank": self.left_rank,
            "right_rank": self.right_rank,
        }


Chart = dict[tuple[int, int], dict[str, list[Candidate]]]


def grammar_rules(np_attach_probability: float) -> list[Rule]:
    if (not isinstance(np_attach_probability, (int, float)) or
            isinstance(np_attach_probability, bool) or
            not 0 < np_attach_probability < 1):
        raise ValueError("NP 附着规则概率须在 0 和 1 之间")
    p = float(np_attach_probability)
    rules = [
        Rule("sentence", "S", ("NP", "VP"), 1.0),
        Rule("np-base", "NP", ("Det", "N"), 1 - p),
        Rule("np-attach", "NP", ("NP", "PP"), p),
        Rule("vp-base", "VP", ("V", "NP"), 1 - VP_ATTACH),
        Rule("vp-attach", "VP", ("VP", "PP"), VP_ATTACH),
        # Keep the PP's object noun phrase nonrecursive. Recursion via NP/VP
        # attachment is then a single branch rather than two recursive NPs.
        Rule("pp", "PP", ("P", "NPobj"), 1.0),
        Rule("pp-object", "NPobj", ("Det", "N"), 1.0),
    ]
    for symbol, words in (
        ("Det", ("the", "a")),
        ("N", ("man", "dog", "telescope", "boy", "cat", "camera")),
        ("V", ("saw", "watched")),
        ("P", ("with",)),
    ):
        for word in words:
            rules.append(Rule(f"{symbol}-{word}", symbol, (word,), 1 / len(words)))
    return rules


def _build_chart(tokens: list[str], rules: list[Rule]) -> Chart:
    lexical = defaultdict(list)
    binary = []
    for rule in rules:
        if len(rule.rhs) == 1:
            lexical[rule.rhs[0]].append(rule)
        else:
            binary.append(rule)

    chart: Chart = {}
    for span_length in range(1, len(tokens) + 1):
        for start in range(len(tokens) - span_length + 1):
            end = start + span_length
            candidates = defaultdict(list)
            if span_length == 1:
                for rule in lexical[tokens[start]]:
                    candidates[rule.lhs].append(Candidate(rule, math.log(rule.probability)))
            else:
                for split in range(start + 1, end):
                    left_cell = chart[start, split]
                    right_cell = chart[split, end]
                    for rule in binary:
                        left, right = rule.rhs
                        children = product(enumerate(left_cell.get(left, ()), 1),
                                           enumerate(right_cell.get(right, ()), 1))
                        for (left_rank, first), (right_rank, second) in children:
                            score = math.log(rule.probability) + first.log_probability + second.log_probability
                            candidates[rule.lhs].append(Candidate(rule, score, split, left_rank, right_rank))
            chart[start, end] = {
                symbol: sorted(options, key=lambda option: -option.log_probability)[:TOP_K]
                for symbol, options in sorted(candidates.items())
            }
    return chart


def _tree(chart: Chart, start: int, end: int, symbol: str, rank: int) -> dict:
    candidate = chart[start, end][symbol][rank - 1]
    node = {"symbol": symbol, "start": start, "end": end, "rule_id": candidate.rule.id,
            "rank": rank, "children": []}
    if candidate.split is None:
        node["token"] = candidate.rule.rhs[0]
    else:
        left, right = candidate.rule.rhs
        node["children"] = [
            _tree(chart, start, candidate.split, left, candidate.left_rank),
            _tree(chart, candidate.split, end, right, candidate.right_rank),
        ]
    return node


def _bracketed(tree: dict) -> str:
    body = tree["token"] if "token" in tree else " ".join(_bracketed(child) for child in tree["children"])
    return f"({tree['symbol']} {body})"


def _attachments(tree: dict) -> list[dict]:
    children = tree["children"]
    attachments = [item for child in children for item in _attachments(child)]
    if tree["rule_id"] in {"np-attach", "vp-attach"}:
        pp = children[1]
        attachments.append({"start": pp["start"], "end": pp["end"], "parent": tree["symbol"].lower()})
    return sorted(attachments, key=lambda item: item["start"])


def trace_pcfg(text: str, np_attach_probability: float = DEFAULT_NP_ATTACH) -> dict:
    """Return ranked CKY cells and the best two complete parses under one grammar."""
    if not isinstance(text, str) or not text.strip() or len(text) > MAX_TEXT_CHARS:
        raise ValueError(f"请输入 1–{MAX_TEXT_CHARS} 个字符的英文教学句子")
    tokens = text.lower().split()
    if len(tokens) > MAX_TOKENS:
        raise ValueError(f"CKY 教学实验最多支持 {MAX_TOKENS} 个以空格分隔的词")
    rules = grammar_rules(np_attach_probability)
    lexicon = sorted({rule.rhs[0] for rule in rules if len(rule.rhs) == 1})
    known = set(lexicon)
    unknown = list(dict.fromkeys(token for token in tokens if token not in known))
    if unknown:
        raise ValueError("词表中没有 " + "、".join(unknown) + "。请使用词表内单词并以空格分隔。")

    chart = _build_chart(tokens, rules)
    parses = []
    for rank, candidate in enumerate(chart[0, len(tokens)].get("S", ()), 1):
        tree = _tree(chart, 0, len(tokens), "S", rank)
        attachments = _attachments(tree)
        parses.append({
            "rank": rank,
            "probability": math.exp(candidate.log_probability),
            "log_probability": candidate.log_probability,
            "attachment": attachments[0]["parent"] if attachments else None,
            "attachments": attachments,
            "tree": tree,
            "bracketed": _bracketed(tree),
        })
    return {
        "text": text,
        "tokens": tokens,
        "accepted": bool(parses),
        "reason": None if parses else "所有单词均在词表中，但 CKY 的整句单元格中没有 S。",
        "np_attach_probability": float(np_attach_probability),
        "grammar_rules": [rule.as_dict() for rule in rules],
        "vocabulary": lexicon,
        "steps": [
            {
                "start": start, "end": end, "length": end - start,
                "tokens": tokens[start:end],
                "entries": [candidate.as_dict(rank)
                            for options in cell.values()
                            for rank, candidate in enumerate(options, 1)],
            }
            for (start, end), cell in chart.items()
        ],
        "parses": parses,
        "scope": "使用固定的小型英文二范式文法。每个单元格的同一非终结符最多保留两个候选。"
                 "树概率是本示例文法中所用规则概率的乘积。句法分析限于给定词表和句型。",
    }
