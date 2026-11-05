"""Bounded derivation traces for the CFG/CSG course visualizer."""
from __future__ import annotations

MAX_TEXT_CHARS = 24
MAX_CSG_N = 4

_GRAMMARS = {
    "cfg": {
        "name": "上下文无关文法（CFG）",
        "language": "aⁿbⁿ（n ≥ 0）",
        "alphabet": "ab",
        "productions": (
            {"id": "cfg-expand", "lhs": "S", "rhs": "aSb", "display": "S → aSb"},
            {"id": "cfg-empty", "lhs": "S", "rhs": "", "display": "S → ε"},
        ),
        "scope": "本教学文法生成 aⁿbⁿ。每条产生式左部只有一个非终结符 S，替换时无需检查相邻符号。",
    },
    "csg": {
        "name": "上下文有关文法（CSG）",
        "language": "aⁿbⁿcⁿ（n ≥ 1）",
        "alphabet": "abc",
        "productions": (
            {"id": "csg-recursive", "lhs": "S", "rhs": "aSBC", "display": "S → aSBC"},
            {"id": "csg-base", "lhs": "S", "rhs": "aBC", "display": "S → aBC"},
            {"id": "csg-order", "lhs": "CB", "rhs": "BC", "display": "CB → BC"},
            {"id": "csg-aB", "lhs": "aB", "rhs": "ab", "display": "aB → ab"},
            {"id": "csg-bB", "lhs": "bB", "rhs": "bb", "display": "bB → bb"},
            {"id": "csg-bC", "lhs": "bC", "rhs": "bc", "display": "bC → bc"},
            {"id": "csg-cC", "lhs": "cC", "rhs": "cc", "display": "cC → cc"},
        ),
        "scope": "本页用非收缩 Type-1 规则和有限推导展示 aⁿbⁿcⁿ；每条规则右部长度不短于左部，CB → BC 会重排相邻符号。这不是通用自然语言句法分析器。",
    },
}


def _rewrite_once(value: str, lhs: str, rhs: str, occurrence: int = 0) -> tuple[str, int]:
    position = -1
    start = 0
    for _ in range(occurrence + 1):
        position = value.find(lhs, start)
        if position < 0:
            raise RuntimeError(f"推导串中不存在产生式左部 {lhs!r}")
        start = position + 1
    if value[position:position + len(lhs)] != lhs:
        raise RuntimeError("产生式应用校验失败")
    result = value[:position] + rhs + value[position + len(lhs):]
    if (result[:position] != value[:position] or
            result[position + len(rhs):] != value[position + len(lhs):]):
        raise RuntimeError("产生式替换意外改变了上下文")
    return result, position


def _step(value: str, production: dict, occurrence: int = 0) -> tuple[str, dict]:
    after, position = _rewrite_once(value, production["lhs"], production["rhs"], occurrence)
    return after, {
        "before": value,
        "rule_id": production["id"],
        "rule": production["display"],
        "position": position,
        "after": after,
    }


def _cfg_trace(n: int) -> list[dict]:
    rules = {rule["id"]: rule for rule in _GRAMMARS["cfg"]["productions"]}
    current = "S"
    steps = []
    for _ in range(n):
        current, step = _step(current, rules["cfg-expand"])
        steps.append(step)
    current, step = _step(current, rules["cfg-empty"])
    steps.append(step)
    return steps


def _csg_trace(n: int) -> list[dict]:
    rules = {rule["id"]: rule for rule in _GRAMMARS["csg"]["productions"]}
    current = "S"
    steps = []

    def apply(rule_id: str, occurrence: int = 0) -> None:
        nonlocal current
        current, step = _step(current, rules[rule_id], occurrence)
        steps.append(step)

    for _ in range(n - 1):
        apply("csg-recursive")
    apply("csg-base")

    # Bubble every C past the B to its right, applying CB -> BC each time.
    while "CB" in current:
        apply("csg-order")

    # Introduce terminals from left to right while preserving the sentential form.
    apply("csg-aB")
    for _ in range(n - 1):
        apply("csg-bB")
    apply("csg-bC")
    for _ in range(n - 1):
        apply("csg-cC")
    return steps


def trace_grammar(grammar: str, text: str) -> dict:
    """Return membership and a production-by-production derivation for a preset grammar."""
    if not isinstance(grammar, str) or grammar not in _GRAMMARS:
        raise ValueError("grammar 须为 cfg 或 csg")
    if not isinstance(text, str):
        raise ValueError("输入必须是字符串")
    if len(text) > MAX_TEXT_CHARS:
        raise ValueError(f"输入长度不得超过 {MAX_TEXT_CHARS} 个字符")
    config = _GRAMMARS[grammar]
    if any(symbol not in "abc" for symbol in text):
        raise ValueError("演示输入只允许使用字母 a、b、c；请勿输入空格")

    if grammar == "cfg":
        n = len(text) // 2
        accepted = len(text) % 2 == 0 and text == "a" * n + "b" * n
        steps = _cfg_trace(n) if accepted else []
        reason = None if accepted else "CFG 文法要求串只含 a、b，所有 a 在 b 之前，且两者数量相等。"
    else:
        accepted = bool(text) and len(text) % 3 == 0
        n = len(text) // 3 if accepted else 0
        accepted = accepted and n <= MAX_CSG_N and text == "a" * n + "b" * n + "c" * n
        if text == "a" * n + "b" * n + "c" * n and n > MAX_CSG_N:
            raise ValueError(f"CSG 教学推导限制为 1–{MAX_CSG_N} 组 aⁿbⁿcⁿ")
        steps = _csg_trace(n) if accepted else []
        reason = None if accepted else f"CSG 示例语言要求 a、b、c 分别成段且数量相同（1–{MAX_CSG_N}）。"

    counts = {symbol: text.count(symbol) for symbol in "abc"}
    forms = [steps[0]["before"]] + [step["after"] for step in steps] if steps else [text]
    display_steps = ([{**step, "form": step["after"]} for step in steps] if accepted else [{
        "form": text,
        "rule_id": None,
        "rule": None,
        "position": None,
        "replaced_index": None,
        "before": text,
        "after": text,
        "evidence_only": True,
        "reason": reason,
        "counts": counts,
    }])
    return {
        "grammar": grammar,
        "name": config["name"],
        "language": config["language"],
        "alphabet": list(config["alphabet"]),
        "text": text,
        "counts": counts,
        "n": n,
        "accepted": bool(accepted),
        "reason": reason,
        "productions": [dict(rule) for rule in config["productions"]],
        "steps": display_steps,
        "derivation": [{"form": step["after"], "rule": step["rule"],
                        "replaced_index": step["position"]} for step in steps],
        "sentential_forms": forms,
        "scope": config["scope"],
    }
