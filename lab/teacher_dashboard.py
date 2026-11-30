"""Bounded, read-only teaching summaries; never serialize raw lesson records."""
from __future__ import annotations

from datetime import date, timedelta
import math
from pathlib import Path
import re
import time

from .learning_portfolio import COURSES, APPLIED_COURSES

FORMAL_IDS = tuple(row[0] for row in (*COURSES, *APPLIED_COURSES))
COURSE_FILES = {course: f"{course}_lesson.json" for course in (*FORMAL_IDS, "bert")}
COURSE_FILES.update({course: f"applied_{course}_lesson.json" for course in
                     ("hmm", "text-classifier", "decoder", "pcfg")})
TEXT_LIMIT = 600
REDACTED = "[已隐藏凭据]"


def display_text(value: object, limit: int = TEXT_LIMIT) -> str | None:
    """Accept text only, hide accidental credentials, and cap the visible copy."""
    if not isinstance(value, str) or not value.strip():
        return None
    # Redact before truncation, including a PEM whose footer is missing.
    value = re.sub(r"-----BEGIN [^-\r\n]*PRIVATE KEY-----.*?(?:-----END [^-\r\n]*PRIVATE KEY-----|$)",
                   REDACTED, value, flags=re.DOTALL)
    value = re.sub(r"\b(?:sk|ghp|github_pat|hf)[-_][A-Za-z0-9_-]{12,}", REDACTED, value)
    value = re.sub(r"(?i)\bbearer\s+[A-Za-z0-9._~+/-]{8,}=*", REDACTED, value)
    value = re.sub(r"(?i)((?:api[_ -]?key|access[_ -]?token|password|secret|私钥|密钥)\s*[:=：]\s*)[^\s,;，；]+",
                   lambda match: match.group(1) + REDACTED, value)
    value = value.strip()
    return value if len(value) <= limit else value[:limit] + "…（摘要截取）"


def _rows(value: object, fields: tuple[tuple[str, str], ...], limit: int = TEXT_LIMIT) -> list[dict]:
    if not isinstance(value, dict):
        return []
    return [{"label": label, "text": text} for key, label in fields
            if (text := display_text(value.get(key), limit))]


def _timestamp(value: object) -> int | None:
    if type(value) not in (int, float) or not math.isfinite(value) or not 0 < value <= time.time() + 300:
        return None
    return int(value)


def _saved_time(root: Path, user_id: str, lesson: dict, context: dict) -> dict:
    timestamp = _timestamp(context.get("updated_at"))
    if timestamp:
        return {"at": timestamp, "basis": "saved_record", "label": "课程记录保存时间"}
    # A legacy file's modification time is an observation, not the moment the
    # student submitted a particular step. Name that weaker basis explicitly.
    path = root / user_id / COURSE_FILES[lesson["id"]]
    try:
        modified = _timestamp(path.stat().st_mtime)
    except OSError:
        modified = None
    if modified:
        return {"at": modified, "basis": "file_modified", "label": "旧记录文件修改时间，仅供参考"}
    return {"at": None, "basis": "not_recorded", "label": "尚无课程保存时间"}


def _lesson(root: Path, user_id: str, record: dict) -> dict:
    course = record["id"]
    available = record.get("available", True) is True
    stage = record.get("stage", 0)
    completed = available and record.get("flow_complete") is True
    status = ("unavailable" if not available else "completed" if completed else
              "in_progress" if stage > 0 else "not_started")
    context = record.get("teacher_context") or {}
    student = record.get("student") or {}
    text = _rows(student, (("prediction", "运行前预测"), ("transfer_prediction", "迁移前预测"),
                           ("boundary_prediction", "负对照预测")))
    explanation = student.get("explanation")
    if isinstance(explanation, str):
        text.extend(_rows(student, (("explanation", "结果解释"),)))
    else:
        text.extend(_rows(explanation, (("unseen", "未见组合解释"), ("seen", "已见组合解释"),
                                        ("observation", "观察结果"), ("mechanism", "机制解释"),
                                        ("reason", "规则命中解释"), ("sample_change", "样本变化"),
                                        ("training_unit", "训练样本单位"), ("limit", "结论边界"))))
    text.extend(_rows(student, (("reflection", "实验记录与反思"), ("limitations", "结论边界"))))
    verified = []
    for item in record.get("verified", [])[:6]:
        if not isinstance(item, dict):
            continue
        value = item.get("value")
        # An old or damaged record must not smuggle an arbitrary nested object
        # through str(dict). Only the compact scalar evidence contract is shown.
        if isinstance(value, str) or type(value) in (int, float):
            label = display_text(item.get("label"), 90)
            rendered = display_text(str(value), 350)
            if label and rendered:
                verified.append({"label": label, "value": rendered})
    errors = [{"stage": item.get("stage") if type(item.get("stage")) is int else None,
               "message": display_text(item.get("message"), 260),
               "current": item.get("stage") == stage}
              for item in context.get("recent_errors", [])[-3:] if isinstance(item, dict)]
    coaching = [{"stage": item.get("stage") if type(item.get("stage")) is int else None,
                 "student_text": display_text(item.get("student_text"), 300),
                 "feedback": display_text(item.get("feedback"), 360)}
                for item in context.get("coach_history", [])[-2:] if isinstance(item, dict)]
    next_step = record.get("next_step") or {}
    return {"id": course, "title": display_text(record.get("title"), 100),
            "kind": "formal" if course in FORMAL_IDS else "preview",
            "stage": stage, "final_stage": record.get("final_stage", 0),
            "stage_name": display_text(record.get("stage_name"), 90) or f"步骤 {stage + 1}",
            "status": status, "available": available, "flow_complete": completed,
            "saved_time": _saved_time(root, user_id, record, context),
            "verified": verified, "evidence_submitted": context.get("evidence_submitted") is True,
            "student_text": text[:10],
            "next_test": _rows(student.get("next_test"), (("question", "研究问题"),
                ("change", "唯一改动"), ("controls", "固定条件"), ("measure", "观察或评价量")), 300),
            "next_step": {"title": display_text(next_step.get("title"), 90),
                          "instruction": display_text(next_step.get("instruction"), 300)},
            "current_step_error": display_text(record.get("current_step_error"), 260),
            "recent_errors": [item for item in errors if item["message"]],
            "coach_history": [item for item in coaching if item["student_text"] or item["feedback"]],
            "storage_warning": display_text(record.get("storage_warning"), 260),
            "error": display_text(record.get("error"), 260)}


def build_teacher_learning(root: Path, user_id: str, portfolio: dict) -> dict:
    if not re.fullmatch(r"[0-9a-f]{32}", user_id):
        raise ValueError("无效用户标识")
    lessons = [_lesson(root, user_id, record) for record in portfolio.get("lessons", [])
               if isinstance(record, dict) and record.get("id") in COURSE_FILES]
    formal = [item for item in lessons if item["kind"] == "formal"]
    counts = {status: sum(item["status"] == status for item in formal)
              for status in ("completed", "in_progress", "not_started", "unavailable")}
    latest = max((item["saved_time"] for item in lessons if item["saved_time"]["at"]),
                 key=lambda item: item["at"], default={"at": None, "basis": "not_recorded",
                                                     "label": "尚无课程保存时间"})
    return {"progress": {**counts, "total": len(FORMAL_IDS),
                         "preview_completed": sum(item["flow_complete"] for item in lessons if item["kind"] == "preview")},
            "lessons": lessons, "latest_learning": latest,
            "current_error_courses": sum(bool(item["current_step_error"]) for item in lessons if item["available"]),
            "recovery_warnings": sum(bool(item["storage_warning"]) for item in lessons),
            "note": "正式课程按九项统计；BERT 预览单列。流程完成与程序数值核验不代表教师已认可学生的解释。文字按保存内容展示，过长时截取摘要；原始 trace 不在此视图返回。"}


def student_activity(profile: dict, learning: dict) -> dict:
    latest = learning["latest_learning"]
    last_login = _timestamp(profile.get("last_login_at"))
    alert = learning["current_error_courses"] or learning["progress"]["unavailable"]
    last = max((value for value in (latest["at"], last_login) if value), default=None)
    inactive = last is None or time.time() - last > 14 * 86400
    return {"last_active": last, "activity_status": "attention" if alert else "inactive" if inactive else "active",
            "last_learning_at": latest["at"], "last_learning_basis": latest["basis"],
            "last_learning_label": latest["label"],
            "attention_reason": ("存在当前步骤错误或不可读的正式课程记录" if alert else
                                 "超过 14 天没有登录或课程保存记录" if inactive else None)}


def safe_training_summary(training: dict) -> dict:
    rows = training.get("runs", [])
    runs = []
    for item in rows[:20]:
        if (not isinstance(item, dict) or item.get("model") not in ("rnn", "transformer")
                or type(item.get("run")) is not int or item["run"] < 1):
            continue
        runs.append({"model": item["model"], "model_name": display_text(item.get("model_name"), 100),
                     "run": item.get("run"), "status": "训练完成",
                     "created_at": _timestamp(item.get("created_at")),
                     "summary": display_text(item.get("summary"), 120)})
    return {"recent_runs": runs, "training_run_count": len(rows),
            "unavailable_models": [item for item in training.get("unavailable_models", [])
                                   if item in ("rnn", "transformer")]}


def safe_account_detail(profile: dict) -> dict:
    account = {key: profile.get(key) for key in ("id", "username", "role", "status", "created_at", "last_login_at")}
    start = (date.today() - timedelta(days=29)).isoformat()
    usage = [row for row in profile.get("usage", []) if isinstance(row, dict)
             and isinstance(row.get("day"), str) and start <= row["day"] <= date.today().isoformat()
             and type(row.get("requests")) is int and row["requests"] >= 0]
    account["agent_usage"] = {"days": 30, "requests": sum(row["requests"] for row in usage),
                              "requests_today": sum(row["requests"] for row in usage if row["day"] == date.today().isoformat()),
                              "scope": "仅课程服务计入额度的调用，不含个人 key 调用"}
    return account
