"""Account-scoped guided RNN experiment and compact evidence report."""
from __future__ import annotations

import json
import os
import re
import sys
import time
import uuid
from pathlib import Path
from typing import Callable

import torch

from .core import DATA, load_rows
from .rnn import CHECKPOINT, load_rnn_checkpoint
from .rnn_workbench import rnn_meta

STAGE_NAMES = ("准备环境", "提出预测", "运行并取证", "选择证据", "分析结果",
               "迁移复验", "归档", "已完成")
SEED_TEXTS = ("服务很好，但是菜品很差。", "菜品很差，但是服务很好。")
TRACE_FN = Callable[[str, str], dict]
META_FN = Callable[[str], dict]


def _path(root: Path, user_id: str) -> Path:
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", user_id):
        raise ValueError("无效用户标识")
    return Path(root) / user_id / "rnn_lesson.json"


def _save(root: Path, user_id: str, state: dict) -> dict:
    path = _path(root, user_id)
    path.parent.mkdir(parents=True, exist_ok=True)
    state["stage_name"] = STAGE_NAMES[state["stage"]]
    temporary = path.with_name(path.name + ".tmp")
    temporary.write_text(json.dumps(state, ensure_ascii=False), encoding="utf-8")
    os.replace(temporary, path)
    return state


def load_lesson(root: Path, user_id: str) -> dict:
    path = _path(root, user_id)
    if not path.exists():
        return {"version": 1, "stage": 0, "stage_name": STAGE_NAMES[0], "history": []}
    state = json.loads(path.read_text(encoding="utf-8"))
    if (not isinstance(state, dict) or state.get("version") != 1
            or isinstance(state.get("stage"), bool)
            or not isinstance(state.get("stage"), int)
            or not 0 <= state["stage"] < len(STAGE_NAMES)):
        raise ValueError("RNN 实验记录格式无效")
    return state


def _text(value: object, label: str, minimum: int, maximum: int) -> str:
    if not isinstance(value, str) or not minimum <= len(value.strip()) <= maximum:
        raise ValueError(f"{label}须为 {minimum}–{maximum} 个字符")
    return value.strip()


def _prediction(trace: dict) -> dict:
    values = trace["probabilities"]
    labels = trace["labels"]
    best = max(range(len(values)), key=values.__getitem__)
    return {"label": labels[best], "probabilities": values,
            "run": trace.get("run", {"id": trace.get("model_run", 0)}),
            "tokens": trace["tokens"], "length": len(trace["tokens"]),
            "unknown_tokens": trace.get("unknown_tokens", 0),
            "truncated": bool(trace.get("truncated"))}


def _summary(text: str, trace: dict) -> dict:
    return {"text": text, **_prediction(trace)}


def _environment(user_id: str, trace_fn: TRACE_FN, meta_fn: META_FN) -> dict:
    dataset_ready = DATA.is_file()
    dataset_rows = None
    dataset_error = None
    if dataset_ready:
        try:
            dataset_rows = len(load_rows())
        except (OSError, ValueError, json.JSONDecodeError) as error:
            dataset_error = str(error)
            dataset_ready = False

    checkpoint_ready = CHECKPOINT.is_file()
    checkpoint_error = None
    if checkpoint_ready:
        try:
            load_rnn_checkpoint(CHECKPOINT)
        except (OSError, ValueError, KeyError, RuntimeError, TypeError, EOFError) as error:
            checkpoint_error = str(error)
            checkpoint_ready = False

    inference_ready = False
    inference_error = None
    run_id = None
    if dataset_ready and checkpoint_ready:
        try:
            meta = meta_fn(user_id)
            probe = trace_fn(user_id, "这家店很好")
            inference_ready = bool(probe.get("steps"))
            run_id = probe.get("run", {}).get("id", probe.get("model_run", meta.get("current_run", 0)))
        except (OSError, ValueError, KeyError, RuntimeError, TypeError, EOFError) as error:
            inference_error = str(error)

    commands = []
    if not dataset_ready:
        commands.append(r".\.venv\Scripts\python.exe scripts\prepare_data.py")
    if not checkpoint_ready:
        commands.append(r".\.venv\Scripts\python.exe -m lab.rnn_train")
    install_command = "\n".join(commands) or "当前运行环境已就绪；本实验可在 CPU 上完成，无需 GPU。"

    return {
        "python": {"version": platform_version(), "ready": sys.version_info >= (3, 10)},
        "torch": {"version": getattr(torch, "__version__", "未知"), "ready": True},
        "dataset": {"name": "CCSD 中文口语情感数据集", "path": "data/chinese_sentiment_2400.jsonl",
                    "rows": dataset_rows, "ready": dataset_ready, "error": dataset_error},
        "checkpoint": {"path": "artifacts/chinese_rnn.pt", "ready": checkpoint_ready,
                       "error": checkpoint_error},
        "inference_ready": inference_ready,
        "current_run": run_id,
        "inference_error": inference_error,
        "install_command": install_command,
    }


def platform_version() -> str:
    return ".".join(map(str, sys.version_info[:3]))


def lesson_status(root: Path, user_id: str, trace_fn: TRACE_FN,
                  meta_fn: META_FN) -> dict:
    return {"environment": _environment(user_id, trace_fn, meta_fn),
            "lesson": load_lesson(root, user_id)}


def advance_lesson(root: Path, user_id: str, payload: dict,
                   trace_fn: TRACE_FN, meta_fn: META_FN) -> dict:
    action = payload.get("action")
    state = load_lesson(root, user_id)
    stage = state["stage"]

    if action == "reset":
        return _save(root, user_id, {"version": 1, "stage": 0, "history": [],
                                     "reports": state.get("reports", [])})

    if action == "prepare" and stage == 0:
        environment = _environment(user_id, trace_fn, meta_fn)
        if not environment["inference_ready"]:
            raise ValueError("RNN 运行环境尚未就绪，请先按环境检查中的命令补齐数据或模型权重")
        meta = meta_fn(user_id)
        run_id = environment["current_run"]
        run_config = next((item for item in meta.get("experiments", [])
                           if item.get("run") == run_id), {})
        state["prepared_at"] = int(time.time())
        state["conditions"] = {
            "model": meta.get("model_config", {}).get("name", "单层 RNN · tanh"),
            "dataset": meta.get("dataset", {}).get("name", "CCSD 中文口语情感数据集"),
            "split": "固定训练/验证划分 · seed 2026",
            "embedding_dim": meta.get("model_config", {}).get("embedding_dim", 24),
            "hidden_dim": meta.get("model_config", {}).get("hidden_dim", 24),
            "max_tokens": meta.get("model_config", {}).get("max_tokens", 48),
            "run": run_id,
            "run_config": {key: run_config.get(key) for key in
                           ("epochs", "learning_rate", "batch_size", "init_seed")},
        }
        state["stage"] = 1
    elif action == "predict" and stage == 1:
        state["hypothesis"] = {
            "text": _text(payload.get("hypothesis"), "预测", 4, 500),
            "reason": _text(payload.get("reason"), "预测依据", 4, 400),
        }
        state["stage"] = 2
    elif action == "record" and stage == 2:
        text_a = _text(payload.get("text_a", SEED_TEXTS[0]), "文本 A", 2, 240)
        text_b = _text(payload.get("text_b", SEED_TEXTS[1]), "文本 B", 2, 240)
        if text_a == text_b:
            raise ValueError("文本 A 与文本 B 必须存在差异")
        if meta_fn(user_id).get("current_run") != state["conditions"]["run"]:
            raise ValueError("RNN 版本在实验过程中发生变化，请重新准备实验以固定模型条件")
        trace_a = trace_fn(user_id, text_a)
        trace_b = trace_fn(user_id, text_b)
        run_a = trace_a.get("run", {}).get("id", trace_a.get("model_run"))
        run_b = trace_b.get("run", {}).get("id", trace_b.get("model_run"))
        if run_a != run_b or run_a != state["conditions"]["run"]:
            raise ValueError("对照运行使用了不同模型版本，请重新准备实验")
        summary_a, summary_b = _summary(text_a, trace_a), _summary(text_b, trace_b)
        delta = [round(b - a, 4) for a, b in zip(summary_a["probabilities"], summary_b["probabilities"])]
        record = {"id": uuid.uuid4().hex[:12], "conditions": dict(state["conditions"]),
                  "hypothesis": dict(state["hypothesis"]), "text_a": text_a, "text_b": text_b,
                  "run_a": summary_a, "run_b": summary_b,
                  "comparison": {"probability_delta_b_minus_a": delta,
                                 "prediction_changed": summary_a["label"] != summary_b["label"],
                                 "same_model_run": run_a == run_b}}
        state["record"] = record
        state["history"] = (state.get("history", []) + [record["id"]])[-20:]
        state["stage"] = 3
        _save(root, user_id, state)
        return {"lesson": state, "runs": {"a": trace_a, "b": trace_b},
                "comparison": record["comparison"], "saved_run": record}
    elif action == "evidence" and stage == 3:
        text_a = state["record"]["text_a"]
        trace = trace_fn(user_id, text_a)
        if trace.get("run", {}).get("id", trace.get("model_run")) != state["conditions"]["run"]:
            raise ValueError("证据运行版本与准备时的模型版本不同，请重新准备实验")
        index = payload.get("query_index", 0)
        steps = trace.get("steps", [])
        if isinstance(index, bool) or not isinstance(index, int) or not 0 <= index < len(steps):
            raise ValueError("请选择本次文本中的有效词元位置")
        step = steps[index]
        state["evidence"] = {"query_index": index, "token": step["token"],
                              "run_id": state["conditions"]["run"], "lesson": "recurrence"}
        state["stage"] = 4
        _save(root, user_id, state)
        return {"lesson": state, "evidence": {
            "run": trace.get("run", {"id": trace.get("model_run")}),
            "selection": {"query_index": index, "query_token": step["token"]},
            "vectors": {key: step[key] for key in ("embedding", "previous_hidden", "input_linear",
                                                    "state_linear", "hidden")},
            "prediction": _prediction(trace),
        }}
    elif action == "reflect" and stage == 4:
        state["reflection"] = {
            "reflection": _text(payload.get("reflection"), "结果分析", 15, 1000),
            "limitation": _text(payload.get("limitation"), "结论边界", 8, 600),
        }
        state["stage"] = 5
    elif action == "transfer" and stage == 5:
        text = _text(payload.get("text", ""), "迁移文本", 2, 240)
        transfer_prediction = _text(payload.get("prediction"), "迁移预测", 4, 500)
        previous = state["record"]
        if text in (previous["text_a"], previous["text_b"]):
            raise ValueError("迁移文本应与 A/B 文本不同")
        if meta_fn(user_id).get("current_run") != state["conditions"]["run"]:
            raise ValueError("RNN 版本在实验过程中发生变化，请重新准备实验")
        trace = trace_fn(user_id, text)
        run_id = trace.get("run", {}).get("id", trace.get("model_run"))
        if run_id != state["conditions"]["run"]:
            raise ValueError("迁移复验使用了不同模型版本，请重新准备实验")
        state["transfer"] = {"text": text, "prediction": transfer_prediction,
                              "run": _summary(text, trace), "model_run": run_id}
        state["stage"] = 6
        _save(root, user_id, state)
        return {"lesson": state, "run": trace, "saved_run": state["transfer"]}
    elif action == "archive" and stage == 6:
        state["archived_at"] = int(time.time())
        state["report"] = {
            "title": "RNN 语序与递归状态实验",
            "archived_at": state["archived_at"],
            "question": "交换分句顺序后，当前 RNN 的句末状态和类别概率如何变化？",
            "conditions": state["conditions"], "hypothesis": state["hypothesis"],
            "record": state["record"], "evidence": state["evidence"],
            "reflection": state["reflection"],
            "transfer": state["transfer"],
        }
        state["reports"] = (state.get("reports", []) + [state["report"]])[-20:]
        state["stage"] = 7
    else:
        raise ValueError("请按当前实验步骤继续，或重新开始本节实验")

    return _save(root, user_id, state)
