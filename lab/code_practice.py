"""Small, deterministic PyTorch expression exercises with restricted evaluation."""
from __future__ import annotations

import ast

import torch
from torch import nn

from .core import HEADS, LABELS, TinyTransformer, encode


TASKS = {
    "embedding": {
        "title": "输入表示",
        "hint": "词向量和位置向量形状相同，要逐元素相加，不能把位置编号直接加到词表 ID 上。",
        "search_terms": ["PyTorch Embedding 位置编码 相加", "Transformer 输入表示"],
        "question": "我写的输入表示表达式与固定张量结果不同。如何检查词向量和位置向量的形状与逐元素相加？",
    },
    "attention": {
        "title": "注意力分数",
        "hint": "先把 K 的最后两维转置，再做 QKᵀ，最后除以每头维度的平方根。",
        "search_terms": ["scaled dot product attention Q K transpose", "PyTorch torch.matmul 张量维度"],
        "question": "我计算 QK 注意力分数时结果不对。怎样逐步检查转置、矩阵乘法和缩放？",
    },
    "mask": {
        "title": "Padding Mask",
        "hint": "valid 为 True 的位置是真字；应选出 False 的 PAD，并在 key 列方向增加两个广播维度。",
        "search_terms": ["PyTorch masked_fill padding mask 广播", "attention key padding mask shape"],
        "question": "我的 padding mask 条件没有准确选中 key 方向的 PAD 列。如何核对广播形状和 True/False 含义？",
    },
    "encoder": {
        "title": "Encoder 残差",
        "hint": "注意力输出先与原输入相加，再把这个和送入 norm1；顺序会改变结果。",
        "search_terms": ["Transformer Encoder residual LayerNorm 顺序", "PyTorch LayerNorm 残差连接"],
        "question": "我的 Encoder 残差与归一化输出不同。怎样检查相加和 LayerNorm 的先后顺序？",
    },
    "pooling": {
        "title": "分类前汇总",
        "hint": "先用 valid 排除 PAD 位置，再按序列维求和，最后除以有效词元数；分母至少为 1。",
        "search_terms": ["PyTorch masked mean pooling padding", "Transformer 文本分类 mean pooling valid mask"],
        "question": "我的句向量与参考结果不同。怎样检查 PAD 是否被排除，以及平均时的分母？",
    },
}


def _cases(module: str):
    if module == "embedding":
        for shift in (0.0, 1.0):
            tokens = torch.tensor([[[1., 2., 3., 4.], [2., 1., 0., 3.]]]) + shift
            positions = torch.tensor([[[0.5, -0.5, 1., 0.], [1., 2., -1., 0.5]]])
            yield {"token_vectors": tokens, "position_vectors": positions}, tokens + positions
    elif module == "attention":
        for head_dim in (2, 4):
            q = torch.arange(1, 1 + 2 * head_dim, dtype=torch.float32).reshape(1, 1, 2, head_dim) / 4
            k = torch.flip(q, dims=[-2])
            yield {"q": q, "k": k, "head_dim": head_dim}, q @ k.transpose(-2, -1) / (head_dim ** 0.5)
    elif module == "mask":
        for valid in (torch.tensor([[True, True, False, False], [True, False, False, False]]),
                      torch.tensor([[True, False, True, False], [True, True, True, False]])):
            yield {"valid": valid, "padding_mask": valid}, valid[:, None, None, :] == 0
    elif module == "encoder":
        norm1 = nn.LayerNorm(4, elementwise_affine=False)
        for shift in (0.0, 0.5):
            embedding = torch.tensor([[[1., 2., 0., 1.], [0., -1., 2., 3.]]]) + shift
            attention_out = torch.tensor([[[0.5, 0., 1., -0.5], [1., 0.5, -1., 0.]]]) * (1 + shift)
            yield {"embedding": embedding, "attention_out": attention_out, "norm1": norm1}, norm1(embedding + attention_out)
    elif module == "pooling":
        hidden = torch.tensor([[[1., 2.], [3., 4.], [100., 100.], [50., 50.]]])
        for valid in (torch.tensor([[1, 1, 0, 0]]), torch.tensor([[1, 1, 1, 0]])):
            expected = (hidden * valid.unsqueeze(-1)).sum(dim=1) / valid.sum(dim=1, keepdim=True).clamp(min=1)
            yield {"hidden": hidden, "valid": valid}, expected


def _evaluate(node: ast.AST, values: dict):
    if isinstance(node, ast.Expression):
        return _evaluate(node.body, values)
    if isinstance(node, ast.Name) and node.id in values:
        return values[node.id]
    if isinstance(node, ast.Constant) and (node.value is None or
                                          type(node.value) in (int, float, bool) and abs(node.value) <= 1024):
        return node.value
    if isinstance(node, ast.Tuple):
        return tuple(_evaluate(item, values) for item in node.elts)
    if isinstance(node, ast.Slice):
        return slice(*(_evaluate(part, values) if part is not None else None
                       for part in (node.lower, node.upper, node.step)))
    if isinstance(node, ast.Subscript):
        target = _evaluate(node.value, values)
        if not isinstance(target, torch.Tensor):
            raise ValueError("只能对题目给出的张量做索引")
        return target[_evaluate(node.slice, values)]
    if isinstance(node, ast.UnaryOp) and isinstance(node.op, (ast.USub, ast.Invert)):
        value = _evaluate(node.operand, values)
        if isinstance(node.op, ast.USub):
            return -value
        if isinstance(value, torch.Tensor) and value.dtype == torch.bool:
            return ~value
    if isinstance(node, ast.BinOp):
        left, right = _evaluate(node.left, values), _evaluate(node.right, values)
        if isinstance(node.op, ast.Add): return left + right
        if isinstance(node.op, ast.Sub): return left - right
        if isinstance(node.op, ast.Mult): return left * right
        if isinstance(node.op, ast.Div): return left / right
        if isinstance(node.op, ast.MatMult) and isinstance(left, torch.Tensor) and isinstance(right, torch.Tensor):
            return left @ right
        if isinstance(node.op, ast.Pow) and type(left) in (int, float) and type(right) in (int, float) and abs(right) <= 4:
            return left ** right
    if isinstance(node, ast.Compare) and len(node.ops) == 1 and isinstance(node.ops[0], ast.Eq):
        return _evaluate(node.left, values) == _evaluate(node.comparators[0], values)
    if isinstance(node, ast.Call):
        args = [_evaluate(arg, values) for arg in node.args]
        kwargs = {}
        for keyword in node.keywords:
            if keyword.arg not in ("dim", "keepdim", "min"):
                raise ValueError("这里只允许 dim、keepdim、min 参数")
            kwargs[keyword.arg] = _evaluate(keyword.value, values)
        if isinstance(node.func, ast.Name) and node.func.id == "norm1" and node.func.id in values:
            return values["norm1"](*args, **kwargs)
        if isinstance(node.func, ast.Attribute):
            target = _evaluate(node.func.value, values)
            if isinstance(target, torch.Tensor) and node.func.attr in ("transpose", "unsqueeze", "sum", "clamp"):
                return getattr(target, node.func.attr)(*args, **kwargs)
    raise ValueError("只填写当前代码行需要的 PyTorch 表达式；不支持导入、赋值或其他函数")


def grade_exercise(module: str, expression: str) -> dict:
    if module not in TASKS:
        raise ValueError("未知代码练习模块")
    if not isinstance(expression, str):
        raise ValueError("答案须为文本")
    info = TASKS[module]
    base = {"module": module, "title": info["title"], "hint": info["hint"],
            "search_terms": info["search_terms"], "next_question": info["question"]}
    if not expression.strip():
        return {**base, "correct": False, "error_kind": "empty", "message": "还没有填写表达式。先看题目的输入、空白位置和目标形状。", "diagnostic": "未运行固定张量检查。", "evidence": []}
    if len(expression) > 180:
        return {**base, "correct": False, "error_kind": "length", "message": "表达式过长。这里只补全一个计算步骤。", "diagnostic": "请删去完整函数或多余语句。", "evidence": []}
    try:
        tree = ast.parse(expression, mode="eval")
        if sum(1 for _ in ast.walk(tree)) > 45:
            raise ValueError("表达式包含过多步骤")
        evidence = []
        for number, (values, expected) in enumerate(_cases(module), 1):
            actual = _evaluate(tree, values)
            if not isinstance(actual, torch.Tensor):
                return {**base, "correct": False, "error_kind": "type", "message": "表达式没有产生张量。",
                        "diagnostic": f"第 {number} 组输入需要输出张量，当前得到 {type(actual).__name__}。", "evidence": evidence}
            if tuple(actual.shape) != tuple(expected.shape):
                return {**base, "correct": False, "error_kind": "shape", "message": "输出形状与目标不一致。",
                        "diagnostic": f"第 {number} 组输入：你的形状 {list(actual.shape)}，目标形状 {list(expected.shape)}。",
                        "evidence": evidence}
            same_cells = actual == expected if expected.dtype == torch.bool else torch.isclose(
                actual.float(), expected.float(), atol=1e-5, rtol=1e-5)
            matches = bool(same_cells.all())
            if not matches:
                position = tuple((~same_cells).nonzero()[0].tolist())
                actual_sample = actual[position].item()
                expected_sample = expected[position].item()
                return {**base, "correct": False, "error_kind": "value", "message": "输出形状正确，但数值或遮挡位置不一致。",
                        "diagnostic": f"第 {number} 组输入，位置 {list(position)}：你的值 {actual_sample:.4g}，参考值 {expected_sample:.4g}。" if module != "mask" else
                                      f"第 {number} 组输入，位置 {list(position)}：你的遮挡值 {bool(actual_sample)}，参考值 {bool(expected_sample)}。True 应只对应 PAD 列。",
                        "evidence": evidence}
            evidence.append({"case": number, "shape": list(actual.shape), "matched": True})
        return {**base, "correct": True, "error_kind": None,
                "message": f"通过 {len(evidence)} 组固定张量检查。", "diagnostic": "形状与数值均与本项目该步骤的参考计算一致。",
                "evidence": evidence}
    except SyntaxError:
        return {**base, "correct": False, "error_kind": "syntax", "message": "表达式语法有误。",
                "diagnostic": "这里只填写等号右侧或函数括号内的表达式，不要重复写整行代码。", "evidence": []}
    except (ValueError, TypeError, IndexError, RuntimeError, AttributeError, ZeroDivisionError, OverflowError) as exc:
        return {**base, "correct": False, "error_kind": "execution", "message": "表达式无法完成固定张量计算。",
                "diagnostic": str(exc)[:180], "evidence": []}


def trace_student_expression(model: TinyTransformer, vocab: dict[str, int], text: str,
                             module: str, expression: str, query_index: int = 0,
                             head_index: int = 0) -> dict:
    """Replay one student expression at its real forward step without changing weights."""
    if not isinstance(text, str):
        raise ValueError("请提供当前要运行的中文文本")
    result = grade_exercise(module, expression)
    if result["error_kind"] not in (None, "value"):
        raise ValueError("请先让表达式通过语法和形状检查，再用于真实文本的前向对照。")
    ids, valid, info = encode(text, vocab)
    valid_count = int(valid.sum().item())
    if isinstance(query_index, bool) or not isinstance(query_index, int) or not 0 <= query_index < valid_count:
        raise ValueError("选中的查询位置超出当前文本的有效词元范围")
    if isinstance(head_index, bool) or not isinstance(head_index, int) or not 0 <= head_index < HEADS:
        raise ValueError("注意力头编号无效")
    tree = ast.parse(expression, mode="eval")
    stage = {}

    def intervene(name: str, variables: dict, expected: torch.Tensor) -> torch.Tensor:
        if name != module:
            return expected
        try:
            candidate = _evaluate(tree, variables)
        except (ValueError, TypeError, IndexError, RuntimeError, AttributeError, ZeroDivisionError, OverflowError) as exc:
            raise ValueError(f"这段表达式无法用于当前文本：{str(exc)[:120]}") from exc
        if not isinstance(candidate, torch.Tensor) or candidate.shape != expected.shape:
            actual_shape = list(candidate.shape) if isinstance(candidate, torch.Tensor) else type(candidate).__name__
            raise ValueError(f"当前文本上的输出形状为 {actual_shape}；目标形状为 {list(expected.shape)}。")
        if module == "mask":
            if candidate.dtype != torch.bool:
                raise ValueError("Mask 条件必须得到布尔张量")
        elif candidate.dtype != expected.dtype or not bool(torch.isfinite(candidate).all()):
            raise ValueError("当前文本的输出须与参考张量类型相同，且所有数值有限")
        stage["reference"] = expected.detach().clone()
        stage["student"] = candidate.detach().clone()
        return candidate

    model.eval()
    with torch.no_grad():
        _, baseline = model(ids, valid, True, True)
        _, student = model(ids, valid, True, True, intervention=intervene)
    if not stage:
        raise ValueError("没有找到可以替换的模型计算步骤")
    reference, candidate = stage["reference"], stage["student"]
    if module == "mask":
        stage_delta = {"shape": list(reference.shape), "changed_positions": int((reference != candidate).sum().item()),
                       "reference_masked": int(reference.sum().item()), "student_masked": int(candidate.sum().item())}
    else:
        diff = (candidate - reference).abs()
        mismatch = (diff > 1e-5).nonzero()
        index = tuple(mismatch[0].tolist()) if mismatch.numel() else tuple(0 for _ in reference.shape)
        stage_delta = {"shape": list(reference.shape), "mean_abs_delta": round(float(diff.mean().item()), 5),
                       "max_abs_delta": round(float(diff.max().item()), 5), "sample_index": list(index),
                       "reference_sample": round(float(reference[index].item()), 5),
                       "student_sample": round(float(candidate[index].item()), 5)}

    def prediction(record: dict) -> dict:
        probabilities = record["probabilities"]
        return {"label": LABELS[max(range(len(probabilities)), key=probabilities.__getitem__)],
                "probabilities": probabilities}

    base_weights = baseline["attention"]["weights"][head_index][query_index]
    student_weights = student["attention"]["weights"][head_index][query_index]
    attention_delta = max(abs(a - b) for a, b in zip(base_weights, student_weights))
    pooled_delta = sum((a - b) ** 2 for a, b in zip(baseline["pooled"], student["pooled"])) ** 0.5
    return {"module": module, "text": text, "tokens": info["tokens"][:valid_count],
            "truncated": info["truncated"], "fixed_test_correct": result["correct"],
            "stage": stage_delta, "baseline": prediction(baseline), "student": prediction(student),
            "probability_delta": [round(b - a, 4) for a, b in zip(baseline["probabilities"], student["probabilities"])],
            "attention": {"query_index": query_index, "query_token": info["tokens"][query_index],
                          "head_index": head_index, "baseline_weights": base_weights[:valid_count],
                          "student_weights": student_weights[:valid_count],
                          "baseline_pad_mass": round(sum(base_weights[valid_count:]), 4),
                          "student_pad_mass": round(sum(student_weights[valid_count:]), 4),
                          "max_abs_delta": round(attention_delta, 4)},
            "pooled_l2_delta": round(pooled_delta, 4),
            "label_changed": prediction(baseline)["label"] != prediction(student)["label"],
            "scope": "只在当前文本的一次前向推理中替换这一处表达式；模型权重和训练版本不会改变。上方主结构图仍显示参考模型，本卡展示替换后的对照。"}
