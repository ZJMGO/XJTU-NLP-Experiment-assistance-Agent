"""Atomic course records with a previous valid copy for interrupted writes."""
from __future__ import annotations

import json
import os
import time
from pathlib import Path
from tempfile import NamedTemporaryFile
from typing import Callable


class LessonStateError(ValueError):
    """The record and its recovery copy cannot be read safely."""


def validate_lesson_state(value: object, stages: tuple[str, ...]) -> dict:
    if (not isinstance(value, dict) or type(value.get("stage")) is not int
            or not 0 <= value["stage"] < len(stages)
            or type(value.get("version", 1)) is not int or value.get("version", 1) != 1):
        raise LessonStateError("实验记录格式无效，原记录已保留，请联系课程管理员恢复。")
    for key in ("recent_errors", "coach_history"):
        if key in value and (not isinstance(value[key], list)
                             or any(not isinstance(row, dict) for row in value[key])):
            raise LessonStateError("实验记录格式无效，原记录已保留，请联系课程管理员恢复。")
    if "history" in value and not isinstance(value["history"], list):
        raise LessonStateError("实验记录格式无效，原记录已保留，请联系课程管理员恢复。")
    if "transfer" in value and value["transfer"] is not None and not isinstance(value["transfer"], dict):
        raise LessonStateError("实验记录格式无效，原记录已保留，请联系课程管理员恢复。")
    return value


def lesson_validator(stages: tuple[str, ...], milestones: dict[int, dict[str, type | tuple]],
                     completed_fields: dict[str, type] | None = None) -> Callable[[dict], dict]:
    """Check the minimum saved evidence implied by a course's current stage.

    Older archived reports can contain only their student's written record.
    They stay readable, but must explicitly identify missing runtime evidence.
    """
    def present(state: dict, path: str, expected: type | tuple) -> bool:
        value = state
        for key in path.split("."):
            if not isinstance(value, dict) or key not in value:
                return False
            value = value[key]
        return isinstance(value, expected) and bool(value.strip() if isinstance(value, str) else value)

    def validate(state: dict) -> dict:
        final = state["stage"] == len(stages) - 1
        if final and completed_fields and not any(present(state, key, expected)
                                                  for key, expected in completed_fields.items()):
            raise LessonStateError("归档步骤缺少实验记录，原文件已保留，请联系课程管理员恢复。")
        missing = any(not present(state, key, expected)
                      for stage, fields in milestones.items() if state["stage"] >= stage
                      for key, expected in fields.items())
        if missing:
            if final and completed_fields:
                state["storage_warning"] = "旧版归档仅保留部分文字或证据；缺失运行字段不能作为已核验结果，原记录仍可回看。"
            else:
                raise LessonStateError("实验步骤与已保存的预测或证据不一致，原文件已保留，请联系课程管理员恢复。")
        return state
    return validate


def _read(path: Path, stages: tuple[str, ...], validator: Callable[[dict], dict] | None = None) -> dict:
    state = validate_lesson_state(json.loads(path.read_text(encoding="utf-8")), stages)
    return validator(state) if validator else state


def load_lesson_state(path: Path, stages: tuple[str, ...], default: Callable[[], dict],
                       validator: Callable[[dict], dict] | None = None) -> dict:
    """Read without rewriting a damaged original; recover only a valid backup."""
    backup = path.with_name(path.name + ".bak")
    if not path.exists() and not backup.exists():
        state = validate_lesson_state(default(), stages)
        return validator(state) if validator else state
    try:
        return _read(path, stages, validator)
    except (OSError, ValueError, UnicodeError):
        try:
            state = _read(backup, stages, validator)
        except (OSError, ValueError, UnicodeError) as error:
            raise LessonStateError("实验记录暂时无法读取，原文件已保留，请联系课程管理员恢复。") from error
        return {**state, "storage_warning": "本次从上一份有效备份恢复，最近一步可能需要重新完成；原文件已保留。"}


def atomic_write(path: Path, content: bytes) -> None:
    """Flush a unique temporary file beside the target, then replace it."""
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = None
    try:
        with NamedTemporaryFile(mode="wb", dir=path.parent, prefix=f".{path.name}-",
                                suffix=".tmp", delete=False) as output:
            temporary = Path(output.name)
            output.write(content)
            output.flush()
            os.fsync(output.fileno())
        os.replace(temporary, path)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


def save_lesson_state(path: Path, state: dict, stages: tuple[str, ...],
                       validator: Callable[[dict], dict] | None = None) -> dict:
    validate_lesson_state(state, stages)
    if validator:
        validator(state)
    state.pop("storage_warning", None)
    state["stage_name"] = stages[state["stage"]]
    # Old records remain untimed until their next real save. A dashboard read
    # must never turn a file's age or the last login into a learning timestamp.
    state["updated_at"] = int(time.time())
    # N-gram records legitimately contain infinite perplexity from zero events.
    content = json.dumps(state, ensure_ascii=False).encode("utf-8")
    backup = path.with_name(path.name + ".bak")
    try:
        previous = _read(path, stages, validator)
    except (OSError, ValueError, UnicodeError):
        # Never replace a good backup with a damaged primary record.
        try:
            _read(backup, stages, validator)
        except (OSError, ValueError, UnicodeError):
            atomic_write(backup, content)
    else:
        atomic_write(backup, json.dumps(previous, ensure_ascii=False).encode("utf-8"))
    atomic_write(path, content)
    return state
