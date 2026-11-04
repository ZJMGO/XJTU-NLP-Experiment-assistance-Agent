"""Deterministic RNN exercises using the shared restricted tensor evaluator."""
from __future__ import annotations

import ast

import torch

from .code_practice import _evaluate


TASKS = {
    "input": ("当前输入的线性项", "先将 W 的最后两维转置，完成矩阵乘法，再加输入偏置。"),
    "recurrence": ("递归状态更新", "两条线性路径各自包含偏置；相加后只应用一次 tanh。"),
    "readout": ("最后有效状态", "lengths 是有效长度，索引从 0 开始；为每个 batch 选出对应的时间步。"),
}


def _cases(module):
    for variant in (0, 1):
        if module == "input":
            x = torch.tensor([[.2, -.4, .8], [1., -.5, .3]]) + variant * .3
            weight = torch.tensor([[.1, .2, -.3], [-.5, .7, .2], [.3, -.1, .4], [.6, .5, -.2]])
            bias = torch.tensor([.1, -.2, .3, .4])
            yield {"x": x, "w_ih": weight, "b_ih": bias}, x @ weight.T + bias
        elif module == "recurrence":
            inputs = torch.tensor([[.5, -.3, 1.2], [.1, -.9, .7]]) + variant * .4
            previous = torch.tensor([[-.2, .7, .3], [.4, .2, -.5]]) * (variant + 1)
            yield {"input_linear": inputs, "state_linear": previous}, torch.tanh(inputs + previous)
        elif module == "readout":
            states = torch.arange(24, dtype=torch.float32).reshape(2, 4, 3) + variant * .5
            lengths = torch.tensor([1, 3]) if variant == 0 else torch.tensor([4, 2])
            indices = torch.tensor([0, 1])
            yield {"states": states, "lengths": lengths, "batch_indices": indices}, states[indices, lengths - 1]


def _expression(tree, values):
    node = tree.body
    if isinstance(node, ast.Call) and not node.keywords and isinstance(node.func, ast.Attribute):
        if isinstance(node.func.value, ast.Name) and node.func.value.id == "torch" and node.func.attr == "tanh" and len(node.args) == 1:
            return torch.tanh(_evaluate(node.args[0], values))
        if node.func.attr == "tanh" and not node.args:
            value = _evaluate(node.func.value, values)
            if isinstance(value, torch.Tensor):
                return value.tanh()
    return _evaluate(tree, values)


def grade_rnn_exercise(module: str, expression: str) -> dict:
    if not isinstance(module, str) or module not in TASKS:
        raise ValueError("未知 RNN 代码练习")
    if not isinstance(expression, str):
        raise ValueError("答案须为文本")
    title, hint = TASKS[module]
    result = {"model": "rnn", "module": module, "title": title, "hint": hint,
              "correct": False, "evidence": []}
    if not expression.strip() or len(expression) > 180:
        return {**result, "error_kind": "input", "message": "请填写 1–180 个字符的单个表达式。"}
    try:
        tree = ast.parse(expression, mode="eval")
        if sum(1 for _ in ast.walk(tree)) > 45:
            raise ValueError("表达式包含过多步骤")
        if any(isinstance(node, ast.Pow) for node in ast.walk(tree)):
            raise ValueError("这些 RNN 练习无需幂运算，请只填写题目所需的张量计算")
        for number, (values, expected) in enumerate(_cases(module), 1):
            actual = _expression(tree, values)
            if not isinstance(actual, torch.Tensor):
                return {**result, "error_kind": "type", "message": "表达式须产生张量。"}
            if actual.shape != expected.shape:
                return {**result, "error_kind": "shape", "message": f"第 {number} 组输出形状 {list(actual.shape)}；目标是 {list(expected.shape)}。"}
            matches = torch.isclose(actual.float(), expected, atol=1e-5, rtol=1e-5)
            if not bool(matches.all()):
                position = tuple((~matches).nonzero()[0].tolist())
                return {**result, "error_kind": "value", "message":
                        f"第 {number} 组位置 {list(position)}：你的值 {actual[position].item():.4g}，参考值 {expected[position].item():.4g}。"}
            result["evidence"].append({"case": number, "shape": list(expected.shape), "matched": True})
        return {**result, "correct": True, "error_kind": None,
                "message": "通过两组固定张量检查，形状与数值均正确。"}
    except SyntaxError:
        return {**result, "error_kind": "syntax", "message": "请只填写空白处的表达式，不要写赋值、导入或完整函数。"}
    except (ValueError, TypeError, RuntimeError, IndexError, AttributeError, ZeroDivisionError, OverflowError) as exc:
        return {**result, "error_kind": "execution", "message": f"无法计算：{str(exc)[:160]}"}
