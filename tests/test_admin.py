"""Authorization and read-only contract tests for the admin API."""
from __future__ import annotations

import json
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from lab import server as app
from lab.auth import AuthStore


SECRET_FIELD_NAMES = {
    "password",
    "password_hash",
    "salt",
    "session_token",
    "token_hash",
    "api_key",
    "secret",
    "credential",
    "credentials",
}


class AdminRoleStoreTest(unittest.TestCase):
    def test_configured_admin_username_is_promoted_without_returning_password_material(self):
        with tempfile.TemporaryDirectory() as temp:
            store = AuthStore(Path(temp) / "auth.sqlite3", max_users=2,
                              invite_code="admin-test", admin_usernames="teacher")
            student = store.register("student", "test-password-123", "admin-test")
            teacher = store.register("teacher", "test-password-123", "admin-test")
            self.assertEqual(store.user_profile(student["id"])["role"], "student")
            self.assertEqual(store.user_profile(teacher["id"])["role"], "admin")
            _, token = store.login("teacher", "test-password-123")
            profile = store.current_user_profile(token)
            self.assertEqual(profile["role"], "admin")
            self.assertTrue(store.is_admin(teacher["id"]))
            for field in ("salt", "password_hash", "password", "token", "token_hash"):
                self.assertNotIn(field, profile)

    def test_configured_teacher_username_is_promoted_and_admin_list_excludes_staff(self):
        with tempfile.TemporaryDirectory() as temp:
            store = AuthStore(Path(temp) / "auth.sqlite3", max_users=3,
                              invite_code="admin-test", teacher_usernames=" Course_Teacher ")
            student = store.register("student", "test-password-123", "admin-test")
            teacher = store.register("course_teacher", "test-password-123", "admin-test")
            self.assertEqual(store.user_profile(student["id"])["role"], "student")
            self.assertEqual(store.user_profile(teacher["id"])["role"], "teacher")
            self.assertEqual([row["username"] for row in store.admin_users()], ["student"])


class AdminApiAuthorizationTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        temporary = tempfile.TemporaryDirectory()
        cls.addClassCleanup(temporary.cleanup)
        root = Path(temporary.name)
        store = AuthStore(root / "auth.sqlite3", max_users=3,
                          invite_code="admin-test", admin_usernames="admin")
        roles = {"student": "student", "teacher": "teacher", "admin": "admin"}
        tokens = {}
        for username in roles:
            store.register(username, "test-password-123", "admin-test")
            _, tokens[username] = store.login(username, "test-password-123")
        # The public constructor intentionally only promotes configured admin
        # usernames. Set the planned teacher role directly in this isolated
        # fixture so the authorization matrix remains explicit.
        with store.connect() as db:
            db.execute("UPDATE users SET role = 'teacher' WHERE username = 'teacher'")
        cls.tokens = tokens

        patcher = patch.object(app, "AUTH", store)
        patcher.start()
        cls.addClassCleanup(patcher.stop)
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), app.Handler)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.addClassCleanup(cls.stop_server)
        cls.base = f"http://127.0.0.1:{cls.server.server_port}"
        cls.student_id = store.current_user(tokens["student"])["id"]

    @classmethod
    def stop_server(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join(timeout=10)

    def request(self, method: str, path: str, *, role: str | None = None,
                payload: dict | None = None):
        headers = {"Accept": "application/json"}
        if role:
            headers["Cookie"] = f"nlp_session={self.tokens[role]}"
        data = None
        if payload is not None:
            headers["Content-Type"] = "application/json"
            data = json.dumps(payload).encode("utf-8")
        request = Request(self.base + path, data=data, headers=headers, method=method)
        try:
            response = urlopen(request, timeout=10)
        except HTTPError as error:
            response = error
        with response:
            raw = response.read()
            content_type = response.headers.get("Content-Type", "")
            body = json.loads(raw) if "application/json" in content_type else raw
            return response.status, body

    def admin_paths(self):
        student = self.student_id
        return [
            "/api/admin/overview",
            "/api/admin/students?page=1&size=10&q=student&status=active&course=nlp",
            f"/api/admin/students/{student}",
            f"/api/admin/students/{student}/progress",
            f"/api/admin/students/{student}/runs",
            "/api/admin/usage",
            "/api/admin/audit",
        ]

    def test_admin_routes_require_login(self):
        for path in self.admin_paths():
            with self.subTest(path=path):
                status, body = self.request("GET", path)
                self.assertEqual(status, 401, body)

    def test_student_cannot_read_admin_routes(self):
        for path in self.admin_paths():
            with self.subTest(path=path):
                status, body = self.request("GET", path, role="student")
                self.assertEqual(status, 403, body)

    def test_teacher_and_admin_can_read_admin_routes(self):
        for role in ("teacher", "admin"):
            for path in self.admin_paths():
                with self.subTest(role=role, path=path):
                    status, body = self.request("GET", path, role=role)
                    self.assertEqual(status, 200, body)
                    self.assertIsInstance(body, (dict, list))

    def test_read_routes_have_stable_top_level_containers(self):
        expected = {
            "/api/admin/overview": (dict, None),
            "/api/admin/students?page=1&size=10&q=student&status=active&course=nlp": (dict, "students"),
            "/api/admin/usage": (dict, "usage"),
            "/api/admin/audit": (dict, "events"),
        }
        for path, (kind, collection) in expected.items():
            with self.subTest(path=path):
                status, body = self.request("GET", path, role="admin")
                self.assertEqual(status, 200, body)
                self.assertIsInstance(body, kind)
                if collection:
                    self.assertIn(collection, body)
                    self.assertIsInstance(body[collection], list)
        for path in self.admin_paths()[2:5]:
            with self.subTest(path=path):
                status, body = self.request("GET", path, role="admin")
                self.assertEqual(status, 200, body)
                self.assertIsInstance(body, dict)

    def test_admin_responses_do_not_expose_credentials_or_session_material(self):
        for path in self.admin_paths():
            with self.subTest(path=path):
                status, body = self.request("GET", path, role="admin")
                self.assertEqual(status, 200, body)
                self.assert_no_secret_fields(body)
                serialized = json.dumps(body, ensure_ascii=False).lower()
                self.assertNotIn(self.tokens["admin"].lower(), serialized)
                self.assertNotIn(self.tokens["student"].lower(), serialized)

    def test_admin_api_has_no_write_routes(self):
        for path in self.admin_paths():
            with self.subTest(path=path):
                status, body = self.request("POST", path, role="admin", payload={})
                self.assertIn(status, (404, 405), body)

    def test_admin_gets_are_read_only(self):
        auth = app.AUTH
        with auth.connect() as db:
            before = {
                "users": db.execute("SELECT COUNT(*) FROM users").fetchone()[0],
                "audit": db.execute("SELECT COUNT(*) FROM audit_events").fetchone()[0],
            }
        for path in self.admin_paths():
            with self.subTest(path=path):
                status, body = self.request("GET", path, role="admin")
                self.assertIn(status, (200, 404), body)
        with auth.connect() as db:
            after = {
                "users": db.execute("SELECT COUNT(*) FROM users").fetchone()[0],
                "audit": db.execute("SELECT COUNT(*) FROM audit_events").fetchone()[0],
            }
        self.assertEqual(after, before)

    @classmethod
    def assert_no_secret_fields(cls, value):
        if isinstance(value, dict):
            for key, child in value.items():
                normalized = str(key).strip().lower()
                if normalized in SECRET_FIELD_NAMES or normalized.endswith("_api_key"):
                    raise AssertionError(f"sensitive field exposed: {key}")
                cls.assert_no_secret_fields(child)
        elif isinstance(value, list):
            for child in value:
                cls.assert_no_secret_fields(child)


if __name__ == "__main__":
    unittest.main()
