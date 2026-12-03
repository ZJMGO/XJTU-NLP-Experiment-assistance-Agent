"""Editable task pages that link to existing course experiments."""
from __future__ import annotations

from uuid import uuid4

from .auth import AuthError, AuthStore
from .learning_portfolio import APPLIED_COURSES, COURSES


COURSE_IDS = {row[0] for row in (*COURSES, *APPLIED_COURSES)} | {"bert"}


def _view(row, user_id: str, staff: bool) -> dict:
    page = dict(row)
    owner = page.pop("owner_id")
    page["editable"] = staff if page["scope"] == "class" else owner == user_id
    return page


def list_pages(store: AuthStore, user: dict) -> dict:
    staff = store.is_admin_user(user)
    with store.connect() as db:
        rows = db.execute("""
            SELECT * FROM experiment_pages
            WHERE scope = 'class' OR owner_id = ?
            ORDER BY rowid DESC
        """, (user["id"],)).fetchall()
    return {"pages": [_view(row, user["id"], staff) for row in rows],
            "can_manage_class": staff}


def _text(payload: dict, key: str, label: str, limit: int) -> str:
    value = payload.get(key)
    if not isinstance(value, str) or not 1 <= len(value.strip()) <= limit:
        raise ValueError(f"{label}须为 1–{limit} 个字符。")
    return value.strip()


def change_page(store: AuthStore, user: dict, payload: dict) -> dict:
    action = payload.get("action")
    if action not in ("create", "update", "delete"):
        raise ValueError("请选择新增、修改或删除实验页面。")
    user_id = user["id"]
    staff = store.is_admin_user(user)
    with store.connect() as db:
        # The version check and mutation must see one snapshot across all editors.
        db.execute("BEGIN IMMEDIATE")
        if action == "create":
            page_id = uuid4().hex
            scope = payload.get("scope", "personal")
            if scope not in ("personal", "class"):
                raise ValueError("请选择个人或班级页面。")
            if scope == "class" and not staff:
                raise AuthError("只有教师可以发布班级实验页面。", 403)
        else:
            page_id = payload.get("id")
            if not isinstance(page_id, str):
                raise ValueError("缺少实验页面编号。")
            row = db.execute("""
                SELECT * FROM experiment_pages
                WHERE id = ? AND (scope = 'class' OR owner_id = ?)
            """, (page_id, user_id)).fetchone()
            if row is None:
                raise AuthError("实验页面不存在，或你没有查看权限。", 404)
            scope = row["scope"]
            if scope == "class" and not staff:
                raise AuthError("只有教师可以修改或删除班级实验页面。", 403)
            version = payload.get("version")
            if type(version) is not int or version < 1:
                raise ValueError("缺少有效的页面版本，请重新打开页面。")
            if version != row["version"]:
                raise AuthError("此页面已有新版本，请重新读取后再操作。", 409)
            if action == "delete":
                db.execute("DELETE FROM experiment_pages WHERE id = ?", (page_id,))
                return {"deleted": True}
            if payload.get("scope", scope) != scope:
                raise ValueError("已有页面的可见范围不能在编辑时更换。")

        title = _text(payload, "title", "标题", 80)
        body = _text(payload, "body", "实验内容", 4000)
        course = payload.get("course")
        if not isinstance(course, str) or course not in COURSE_IDS:
            raise ValueError("请选择已有的课程实验。")
        if action == "create":
            db.execute("""
                INSERT INTO experiment_pages (id, owner_id, scope, title, body, course)
                VALUES (?, ?, ?, ?, ?, ?)
            """, (page_id, user_id, scope, title, body, course))
        else:
            db.execute("""
                UPDATE experiment_pages SET title = ?, body = ?, course = ?, version = version + 1
                WHERE id = ?
            """, (title, body, course, page_id))
        page = db.execute("SELECT * FROM experiment_pages WHERE id = ?", (page_id,)).fetchone()
        return {"page": _view(page, user_id, staff)}

def read_catalog(store: AuthStore, user: dict) -> dict:
    result = {"can_manage_class": store.is_admin_user(user), "class_settings": {}, "personal_settings": {}}
    # Account IDs are UUIDs. The shared directory has a distinct fixed key.
    with store.connect() as db:
        rows = db.execute("SELECT * FROM course_catalog_settings WHERE audience IN (?, 'class')", (user["id"],))
        for row in rows:
            settings = result["class_settings" if row["audience"] == "class" else "personal_settings"]
            settings[row["course"]] = {"title": row["title"], "body": row["body"],
                                       "hidden": bool(row["hidden"]), "version": row["version"]}
    return result


def update_catalog(store: AuthStore, user: dict, payload: dict) -> dict:
    course, scope = payload.get("course"), payload.get("scope")
    if not isinstance(course, str) or course not in COURSE_IDS or scope not in ("personal", "class"):
        raise ValueError("请选择有效的课程和目录范围。")
    if scope == "class" and not store.is_admin_user(user):
        raise AuthError("只有教师可以修改班级课程目录。", 403)
    title, body = payload.get("title"), payload.get("body")
    if not isinstance(title, str) or len(title.strip()) > 80 or not isinstance(body, str) or len(body.strip()) > 4000:
        raise ValueError("标题最多 80 个字符，说明最多 4000 个字符。")
    hidden, version = payload.get("hidden"), payload.get("version")
    if type(hidden) is not bool or type(version) is not int or version < 0:
        raise ValueError("目录显示状态或版本无效，请重新读取。")
    audience = "class" if scope == "class" else user["id"]
    with store.connect() as db:
        db.execute("BEGIN IMMEDIATE")
        current = db.execute("SELECT version FROM course_catalog_settings WHERE audience=? AND course=?",
                             (audience, course)).fetchone()
        if (current["version"] if current else 0) != version:
            raise AuthError("课程目录已被更新，请重新读取再保存。", 409)
        # Resets retain their revision so that a stale tab cannot recreate an old setting.
        db.execute("""
            INSERT INTO course_catalog_settings (audience, course, title, body, hidden, version)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(audience, course) DO UPDATE SET
                title=excluded.title, body=excluded.body, hidden=excluded.hidden, version=excluded.version
        """, (audience, course, title.strip(), body.strip(), hidden, version + 1))
    return {"version": version + 1}
