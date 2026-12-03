"""Small account and session store for the limited classroom prototype."""
from __future__ import annotations

import hashlib
import hmac
import os
import re
import secrets
import sqlite3
import time
import uuid
from contextlib import contextmanager
from datetime import date, timedelta
from typing import Iterable
from pathlib import Path

from .core import CHECKPOINT, ROOT

AUTH_DB = ROOT / "artifacts" / "auth.sqlite3"
USER_ROOT = ROOT / "artifacts" / "users"
USERNAME_RE = re.compile(r"[A-Za-z0-9_]{3,24}\Z")
SESSION_SECONDS = 7 * 24 * 60 * 60


class AuthError(ValueError):
    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.status = status


class AuthStore:
    def __init__(self, path: Path = AUTH_DB, max_users: int = 12, invite_code: str = "",
                 admin_usernames: str | Iterable[str] = (),
                 teacher_usernames: str | Iterable[str] = ()):
        if not 1 <= max_users <= 200:
            raise ValueError("NLP_MAX_USERS 须在 1–200 之间")
        self.path = Path(path)
        self.max_users = max_users
        self.invite_code = invite_code
        if isinstance(admin_usernames, str):
            admin_usernames = admin_usernames.split(",")
        self.admin_usernames = {item.strip().casefold() for item in admin_usernames
                                if isinstance(item, str) and item.strip()}
        if isinstance(teacher_usernames, str):
            teacher_usernames = teacher_usernames.split(",")
        self.teacher_usernames = {item.strip().casefold() for item in teacher_usernames
                                 if isinstance(item, str) and item.strip()}
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self.connect() as db:
            db.execute("CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE, salt BLOB NOT NULL, password_hash BLOB NOT NULL, created_at INTEGER NOT NULL, role TEXT NOT NULL DEFAULT 'student', status TEXT NOT NULL DEFAULT 'active', last_login_at INTEGER)")
            db.execute("CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL, FOREIGN KEY(user_id) REFERENCES users(id))")
            db.execute("CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions(user_id)")
            db.execute("CREATE TABLE IF NOT EXISTS agent_usage (user_id TEXT NOT NULL, day TEXT NOT NULL, requests INTEGER NOT NULL, PRIMARY KEY(user_id, day), FOREIGN KEY(user_id) REFERENCES users(id))")
            db.execute("CREATE TABLE IF NOT EXISTS audit_events (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT, event TEXT NOT NULL, occurred_at INTEGER NOT NULL, metadata TEXT, FOREIGN KEY(user_id) REFERENCES users(id))")
            db.execute("CREATE INDEX IF NOT EXISTS audit_events_time_idx ON audit_events(occurred_at)")
            db.execute("""
                CREATE TABLE IF NOT EXISTS experiment_pages (
                    id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id),
                    scope TEXT NOT NULL CHECK(scope IN ('personal', 'class')),
                    title TEXT NOT NULL, body TEXT NOT NULL, course TEXT NOT NULL,
                    version INTEGER NOT NULL DEFAULT 1
                )
            """)
            db.execute("""
                CREATE TABLE IF NOT EXISTS course_catalog_settings (
                    audience TEXT NOT NULL, course TEXT NOT NULL,
                    title TEXT NOT NULL, body TEXT NOT NULL,
                    hidden INTEGER NOT NULL CHECK(hidden IN (0, 1)),
                    version INTEGER NOT NULL,
                    PRIMARY KEY(audience, course)
                )
            """)
            # Existing classroom databases predate account administration fields.
            columns = {row["name"] for row in db.execute("PRAGMA table_info(users)")}
            if "role" not in columns:
                db.execute("ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'student'")
            if "status" not in columns:
                db.execute("ALTER TABLE users ADD COLUMN status TEXT NOT NULL DEFAULT 'active'")
            if "last_login_at" not in columns:
                db.execute("ALTER TABLE users ADD COLUMN last_login_at INTEGER")
            if self.admin_usernames:
                placeholders = ",".join("?" for _ in self.admin_usernames)
                db.execute(f"UPDATE users SET role = 'admin' WHERE username COLLATE NOCASE IN ({placeholders})",
                           tuple(self.admin_usernames))
            teacher_names = self.teacher_usernames - self.admin_usernames
            if teacher_names:
                placeholders = ",".join("?" for _ in teacher_names)
                db.execute(f"UPDATE users SET role = 'teacher' WHERE role = 'student' AND username COLLATE NOCASE IN ({placeholders})",
                           tuple(teacher_names))

    @contextmanager
    def connect(self):
        db = sqlite3.connect(self.path, timeout=10)
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys=ON")
        try:
            yield db
            db.commit()
        except Exception:
            db.rollback()
            raise
        finally:
            db.close()

    @staticmethod
    def password_digest(password: str, salt: bytes) -> bytes:
        return hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, 310_000)

    def register(self, username: str, password: str, invite_code: str) -> dict:
        if not self.invite_code:
            raise AuthError("注册尚未开放，请联系课程管理员。", 403)
        if not isinstance(invite_code, str) or not hmac.compare_digest(invite_code, self.invite_code):
            raise AuthError("邀请码不正确。", 403)
        if not isinstance(username, str) or not USERNAME_RE.fullmatch(username):
            raise AuthError("账号需为 3–24 位英文字母、数字或下划线。")
        if not isinstance(password, str) or not 8 <= len(password) <= 128:
            raise AuthError("密码需为 8–128 个字符。")
        salt = os.urandom(16)
        digest = self.password_digest(password, salt)
        user_id = uuid.uuid4().hex
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            count = db.execute("SELECT COUNT(*) FROM users").fetchone()[0]
            if count >= self.max_users:
                raise AuthError("账号名额已满，请联系课程管理员。", 409)
            try:
                # The configured bootstrap list is server-side policy, not user input.
                normalized_username = username.casefold()
                role = ("admin" if normalized_username in self.admin_usernames else
                        "teacher" if normalized_username in self.teacher_usernames else "student")
                db.execute("INSERT INTO users (id, username, salt, password_hash, created_at, role) VALUES (?, ?, ?, ?, ?, ?)",
                           (user_id, username, salt, digest, int(time.time()), role))
                db.execute("INSERT INTO audit_events (user_id, event, occurred_at, metadata) VALUES (?, ?, ?, ?)",
                           (user_id, "register", int(time.time()), None))
            except sqlite3.IntegrityError as exc:
                raise AuthError("该账号名已被使用。", 409) from exc
        return {"id": user_id, "username": username}

    def login(self, username: str, password: str) -> tuple[dict, str]:
        if not isinstance(username, str) or not isinstance(password, str):
            raise AuthError("账号或密码错误。", 401)
        with self.connect() as db:
            row = db.execute("SELECT id, username, salt, password_hash, status FROM users WHERE username = ?", (username,)).fetchone()
        if row is None or row["status"] != "active" or not hmac.compare_digest(self.password_digest(password, row["salt"]), row["password_hash"]):
            raise AuthError("账号或密码错误。", 401)
        user = {"id": row["id"], "username": row["username"]}
        token = secrets.token_urlsafe(32)
        with self.connect() as db:
            db.execute("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)",
                       (hashlib.sha256(token.encode()).hexdigest(), user["id"], int(time.time()) + SESSION_SECONDS))
            now = int(time.time())
            db.execute("UPDATE users SET last_login_at = ? WHERE id = ?", (now, user["id"]))
            db.execute("INSERT INTO audit_events (user_id, event, occurred_at, metadata) VALUES (?, ?, ?, ?)",
                       (user["id"], "login", now, None))
        return user, token

    def current_user(self, token: str | None) -> dict | None:
        profile = self.current_user_profile(token)
        return {"id": profile["id"], "username": profile["username"]} if profile else None

    def current_user_profile(self, token: str | None) -> dict | None:
        """Return the authenticated account with administration fields."""
        if not token or len(token) > 128:
            return None
        token_hash = hashlib.sha256(token.encode()).hexdigest()
        with self.connect() as db:
            row = db.execute("SELECT users.id, users.username, users.role, users.status, users.created_at, users.last_login_at, sessions.expires_at FROM sessions JOIN users ON users.id = sessions.user_id WHERE sessions.token_hash = ?", (token_hash,)).fetchone()
            if row is None:
                return None
            if row["expires_at"] <= int(time.time()):
                db.execute("DELETE FROM sessions WHERE token_hash = ?", (token_hash,))
                return None
            if row["status"] != "active":
                return None
            return {"id": row["id"], "username": row["username"], "role": row["role"],
                    "status": row["status"], "created_at": row["created_at"],
                    "last_login_at": row["last_login_at"]}

    def logout(self, token: str | None) -> None:
        if token:
            with self.connect() as db:
                row = db.execute("SELECT user_id FROM sessions WHERE token_hash = ?", (hashlib.sha256(token.encode()).hexdigest(),)).fetchone()
                db.execute("DELETE FROM sessions WHERE token_hash = ?", (hashlib.sha256(token.encode()).hexdigest(),))
                if row:
                    db.execute("INSERT INTO audit_events (user_id, event, occurred_at, metadata) VALUES (?, ?, ?, ?)",
                               (row["user_id"], "logout", int(time.time()), None))

    def user_profile(self, user_id: str) -> dict | None:
        with self.connect() as db:
            row = db.execute("SELECT id, username, role, status, created_at, last_login_at FROM users WHERE id = ?", (user_id,)).fetchone()
        return dict(row) if row else None

    def is_admin(self, user_id: str) -> bool:
        profile = self.user_profile(user_id)
        return bool(profile and profile["role"] in {"admin", "teacher"} and profile["status"] == "active")

    def is_admin_user(self, user: dict) -> bool:
        """Honor role-bearing auth adapters used by deployments and tests."""
        return user.get("role") in {"admin", "teacher"} and user.get("status", "active") == "active"

    def count_users(self) -> int:
        with self.connect() as db:
            return int(db.execute("SELECT COUNT(*) FROM users").fetchone()[0])

    def remaining_agent_requests(self, user_id: str, limit: int) -> int:
        with self.connect() as db:
            row = db.execute("SELECT requests FROM agent_usage WHERE user_id = ? AND day = ?",
                             (user_id, date.today().isoformat())).fetchone()
        return max(0, limit - (row["requests"] if row else 0))

    def consume_agent_request(self, user_id: str, limit: int) -> int:
        today = date.today().isoformat()
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            row = db.execute("SELECT requests FROM agent_usage WHERE user_id = ? AND day = ?", (user_id, today)).fetchone()
            used = row["requests"] if row else 0
            if used >= limit:
                raise AuthError("今日 WhyLab 提问次数已达上限，请明天再试。", 429)
            db.execute("INSERT INTO agent_usage (user_id, day, requests) VALUES (?, ?, 1) ON CONFLICT(user_id, day) DO UPDATE SET requests = requests + 1", (user_id, today))
            db.execute("INSERT INTO audit_events (user_id, event, occurred_at, metadata) VALUES (?, ?, ?, ?)",
                       (user_id, "agent_request", int(time.time()), today))
        return limit - used - 1

    def admin_overview(self) -> dict:
        """Summarize account, session, and current-day quota activity."""
        today = date.today().isoformat()
        with self.connect() as db:
            counts = db.execute("SELECT COUNT(*) AS total, SUM(status = 'active') AS active, SUM(status = 'disabled') AS disabled, SUM(role IN ('admin', 'teacher')) AS staff, SUM(role = 'student') AS students FROM users").fetchone()
            usage = db.execute("SELECT COALESCE(SUM(a.requests), 0) AS requests, COUNT(DISTINCT a.user_id) AS users FROM agent_usage a JOIN users u ON u.id = a.user_id WHERE a.day = ? AND u.role = 'student'", (today,)).fetchone()
            sessions = db.execute("SELECT COUNT(*) FROM sessions WHERE expires_at > ?", (int(time.time()),)).fetchone()[0]
            activity = db.execute("SELECT a.event, a.occurred_at, a.metadata, u.username FROM audit_events a LEFT JOIN users u ON u.id = a.user_id WHERE u.role = 'student' ORDER BY a.id DESC LIMIT 20").fetchall()
        model_breakdown = [{"model": "WhyLab 实验导师", "count": int(usage["requests"] or 0)}] if usage["requests"] else []
        recent_activity = [{"event": row["event"], "occurred_at": row["occurred_at"],
                            "metadata": row["metadata"], "username": row["username"]}
                           for row in activity]
        students = int(counts["students"] or 0)
        return {"users": {"total": int(counts["total"] or 0), "active": int(counts["active"] or 0),
                           "disabled": int(counts["disabled"] or 0), "staff": int(counts["staff"] or 0)},
                "today": {"day": today, "agent_requests": int(usage["requests"] or 0),
                          "active_users": int(usage["users"] or 0)},
                "active_sessions": int(sessions), "role": "teacher",
                "students": students,
                "active_today": int(usage["users"] or 0), "completed_experiments": 0,
                "runs": 0, "attention": 0, "model_breakdown": model_breakdown,
                "recent_activity": recent_activity}

    def admin_users(self, limit: int = 100, offset: int = 0, query: str = "", status: str = "", course: str = "") -> list[dict]:
        limit = max(1, min(int(limit), 500))
        offset = max(0, int(offset))
        today = date.today().isoformat()
        with self.connect() as db:
            sql = "SELECT u.id, u.username, u.role, u.status, u.created_at, u.last_login_at, COALESCE(a.requests, 0) AS requests_today FROM users u LEFT JOIN agent_usage a ON a.user_id = u.id AND a.day = ? WHERE u.role = 'student'"
            params: list[object] = [today]
            if query:
                sql += " AND u.username LIKE ?"
                params.append(f"%{query}%")
            if status:
                sql += " AND u.status = ?"
                params.append(status)
            sql += " ORDER BY u.created_at ASC LIMIT ? OFFSET ?"
            params.extend((limit, offset))
            rows = db.execute(sql, params).fetchall()
        return [dict(row) for row in rows]

    def admin_user_count(self, query: str = "", status: str = "", course: str = "") -> int:
        sql = "SELECT COUNT(*) FROM users WHERE role = 'student'"
        params: list[object] = []
        if query:
            sql += " AND username LIKE ?"
            params.append(f"%{query}%")
        if status:
            sql += " AND status = ?"
            params.append(status)
        with self.connect() as db:
            return int(db.execute(sql, params).fetchone()[0])

    def admin_user_detail(self, user_id: str) -> dict | None:
        profile = self.user_profile(user_id)
        if profile is None:
            return None
        with self.connect() as db:
            usage = db.execute("SELECT day, requests FROM agent_usage WHERE user_id = ? ORDER BY day DESC LIMIT 90", (user_id,)).fetchall()
            sessions = db.execute("SELECT COUNT(*) FROM sessions WHERE user_id = ? AND expires_at > ?", (user_id, int(time.time()))).fetchone()[0]
        profile["usage"] = [dict(row) for row in usage]
        profile["active_sessions"] = int(sessions)
        return profile

    def admin_usage(self, days: int = 30, user_id: str | None = None) -> list[dict]:
        days = max(1, min(int(days), 365))
        start = (date.today() - timedelta(days=days - 1)).isoformat()
        query = "SELECT a.day, a.user_id, u.username, a.requests FROM agent_usage a JOIN users u ON u.id = a.user_id WHERE a.day >= ?"
        params: list[object] = [start]
        if user_id:
            query += " AND a.user_id = ?"
            params.append(user_id)
        query += " ORDER BY a.day DESC, u.username ASC"
        with self.connect() as db:
            return [dict(row) for row in db.execute(query, params).fetchall()]

    def admin_audit(self, limit: int = 100, user_id: str | None = None) -> list[dict]:
        limit = max(1, min(int(limit), 500))
        query = "SELECT a.id, a.user_id, u.username, a.event, a.occurred_at, a.metadata FROM audit_events a LEFT JOIN users u ON u.id = a.user_id"
        params: list[object] = []
        if user_id:
            query += " WHERE a.user_id = ?"
            params.append(user_id)
        query += " ORDER BY a.id DESC LIMIT ?"
        params.append(limit)
        with self.connect() as db:
            return [dict(row) for row in db.execute(query, params).fetchall()]


def user_paths(user_id: str, root: Path = USER_ROOT) -> tuple[Path, Path]:
    if not re.fullmatch(r"[0-9a-f]{32}", user_id):
        raise ValueError("无效用户标识")
    folder = Path(root) / user_id
    return folder / "model.pt", folder / "experiments.json"


def user_run_checkpoint(user_id: str, run: int, root: Path = USER_ROOT) -> Path:
    if isinstance(run, bool) or not isinstance(run, int) or run < 1:
        raise ValueError("训练版本编号无效")
    checkpoint, _ = user_paths(user_id, root)
    return checkpoint.parent / "runs" / f"{run}.pt"


def ensure_user_checkpoint(user_id: str, root: Path = USER_ROOT, base: Path = CHECKPOINT) -> tuple[Path, Path]:
    checkpoint, experiments = user_paths(user_id, root)
    checkpoint.parent.mkdir(parents=True, exist_ok=True)
    if not checkpoint.exists():
        temporary = checkpoint.with_suffix(".tmp")
        temporary.write_bytes(base.read_bytes())
        temporary.replace(checkpoint)
    return checkpoint, experiments
