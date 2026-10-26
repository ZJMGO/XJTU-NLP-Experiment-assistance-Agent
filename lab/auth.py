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
from datetime import date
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
    def __init__(self, path: Path = AUTH_DB, max_users: int = 12, invite_code: str = ""):
        if not 1 <= max_users <= 200:
            raise ValueError("NLP_MAX_USERS 须在 1–200 之间")
        self.path = Path(path)
        self.max_users = max_users
        self.invite_code = invite_code
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self.connect() as db:
            db.execute("CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE, salt BLOB NOT NULL, password_hash BLOB NOT NULL, created_at INTEGER NOT NULL)")
            db.execute("CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL, FOREIGN KEY(user_id) REFERENCES users(id))")
            db.execute("CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions(user_id)")
            db.execute("CREATE TABLE IF NOT EXISTS agent_usage (user_id TEXT NOT NULL, day TEXT NOT NULL, requests INTEGER NOT NULL, PRIMARY KEY(user_id, day), FOREIGN KEY(user_id) REFERENCES users(id))")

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
                db.execute("INSERT INTO users (id, username, salt, password_hash, created_at) VALUES (?, ?, ?, ?, ?)",
                           (user_id, username, salt, digest, int(time.time())))
            except sqlite3.IntegrityError as exc:
                raise AuthError("该账号名已被使用。", 409) from exc
        return {"id": user_id, "username": username}

    def login(self, username: str, password: str) -> tuple[dict, str]:
        if not isinstance(username, str) or not isinstance(password, str):
            raise AuthError("账号或密码错误。", 401)
        with self.connect() as db:
            row = db.execute("SELECT id, username, salt, password_hash FROM users WHERE username = ?", (username,)).fetchone()
        if row is None or not hmac.compare_digest(self.password_digest(password, row["salt"]), row["password_hash"]):
            raise AuthError("账号或密码错误。", 401)
        user = {"id": row["id"], "username": row["username"]}
        token = secrets.token_urlsafe(32)
        with self.connect() as db:
            db.execute("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)",
                       (hashlib.sha256(token.encode()).hexdigest(), user["id"], int(time.time()) + SESSION_SECONDS))
        return user, token

    def current_user(self, token: str | None) -> dict | None:
        if not token or len(token) > 128:
            return None
        token_hash = hashlib.sha256(token.encode()).hexdigest()
        with self.connect() as db:
            row = db.execute("SELECT users.id, users.username, sessions.expires_at FROM sessions JOIN users ON users.id = sessions.user_id WHERE sessions.token_hash = ?", (token_hash,)).fetchone()
            if row is None:
                return None
            if row["expires_at"] <= int(time.time()):
                db.execute("DELETE FROM sessions WHERE token_hash = ?", (token_hash,))
                return None
            return {"id": row["id"], "username": row["username"]}

    def logout(self, token: str | None) -> None:
        if token:
            with self.connect() as db:
                db.execute("DELETE FROM sessions WHERE token_hash = ?", (hashlib.sha256(token.encode()).hexdigest(),))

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
                raise AuthError("今日 Agent 提问次数已达上限，请明天再试。", 429)
            db.execute("INSERT INTO agent_usage (user_id, day, requests) VALUES (?, ?, 1) ON CONFLICT(user_id, day) DO UPDATE SET requests = requests + 1", (user_id, today))
        return limit - used - 1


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
