import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from lab.auth import AuthError, AuthStore
from lab.experiment_pages import change_page, list_pages, read_catalog, update_catalog


class ExperimentPageTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.store = AuthStore(Path(temp.name) / "auth.sqlite3", invite_code="class",
                               teacher_usernames="teacher", admin_usernames="admin")
        self.users = {}
        for name in ("student", "other", "teacher", "admin"):
            account = self.store.register(name, "password-123", "class")
            self.users[name] = self.store.user_profile(account["id"])

    def create(self, name, scope="personal", **fields):
        payload = {"action": "create", "title": "窗口对照", "body": "固定输入，记录两次结果。",
                   "course": "word2vec", "scope": scope, **fields}
        return change_page(self.store, self.users[name], payload)["page"]

    def change(self, name, page, action="update", **fields):
        payload = {"action": action, "id": page["id"], "version": page["version"]}
        if action == "update":
            payload.update({key: page[key] for key in ("title", "body", "course")})
        return change_page(self.store, self.users[name], {**payload, **fields})

    def assert_status(self, status, function, *args, **kwargs):
        with self.assertRaises(AuthError) as caught:
            function(*args, **kwargs)
        self.assertEqual(caught.exception.status, status)

    def test_personal_page_stays_private_and_survives_reopening(self):
        original = self.create("student")
        page = self.change("student", original, title="新的标题", course="bert")["page"]
        self.assertEqual(page["version"], 2)
        self.assertTrue(page["editable"])
        reopened = AuthStore(self.store.path)
        self.assertEqual(list_pages(reopened, self.users["student"]),
                         {"pages": [page], "can_manage_class": False})
        for name in ("other", "teacher", "admin"):
            self.assertEqual(list_pages(reopened, self.users[name])["pages"], [])
            self.assert_status(404, self.change, name, page, "delete")
        self.assertEqual(self.change("student", page, "delete"), {"deleted": True})
        self.assert_status(404, self.change, "student", page)

    def test_class_page_is_readable_by_students_and_editable_by_staff(self):
        self.assert_status(403, self.create, "student", "class")
        page = self.create("teacher", "class")
        for name in ("teacher", "admin"):
            self.assertEqual(list_pages(self.store, self.users[name]),
                             {"can_manage_class": True, "pages": [page]})
        self.assertEqual(list_pages(self.store, self.users["student"])["pages"],
                         [{**page, "editable": False}])
        self.assert_status(403, self.change, "student", page, scope="personal")
        self.assert_status(403, self.change, "student", page, "delete")
        changed = self.change("admin", page, course="hmm")["page"]
        self.assertEqual(changed["course"], "hmm")
        self.assert_status(409, self.change, "teacher", page, "delete")
        self.change("teacher", changed, "delete")
        self.assertEqual(list_pages(self.store, self.users["student"])["pages"], [])

    def test_concurrent_edits_require_current_version(self):
        page = self.create("student")

        def save(title):
            try:
                self.change("student", page, title=title)
            except AuthError as exc:
                return exc.status
            return 200

        with ThreadPoolExecutor(max_workers=2) as workers:
            self.assertCountEqual(workers.map(save, ("甲", "乙")), [200, 409])
        saved = list_pages(self.store, self.users["student"])["pages"][0]
        self.assertIn(saved["title"], ("甲", "乙"))
        self.assertEqual(saved["version"], 2)

    def test_invalid_fields_do_not_change_page(self):
        page = self.create("student")
        for fields in ({"body": "  "}, {"title": "a" * 81}, {"body": "中" * 4001},
                       {"course": "unknown"}, {"scope": "class"}, {"version": True}):
            with self.subTest(fields=tuple(fields)), self.assertRaises(ValueError):
                self.change("student", page, **fields)
        self.assertEqual(list_pages(self.store, self.users["student"])["pages"], [page])

    def test_catalog_permissions_reset_and_private_layer(self):
        teacher, student, other = (self.users[k] for k in ("teacher", "student", "other"))
        shared = dict(course="bert", scope="class", title="遮盖实验", body="", hidden=True, version=0)
        self.assert_status(403, update_catalog, self.store, student, shared)
        update_catalog(self.store, teacher, shared)
        personal = {**shared, "scope": "personal", "title": "我的预测", "hidden": False}
        update_catalog(self.store, student, personal)
        data = read_catalog(AuthStore(self.store.path), student)
        self.assertTrue(data["class_settings"]["bert"]["hidden"])
        self.assertEqual(data["personal_settings"]["bert"]["title"], "我的预测")
        self.assertEqual(read_catalog(self.store, other)["personal_settings"], {})
        self.assertEqual(read_catalog(self.store, teacher)["personal_settings"], {})
        self.assertTrue(read_catalog(self.store, teacher)["can_manage_class"])
        update_catalog(self.store, teacher, {**shared, "version": 1, "title": "", "hidden": False})
        self.assert_status(409, update_catalog, self.store, teacher, shared)
        self.assertEqual(read_catalog(self.store, other)["class_settings"]["bert"],
                         {"title": "", "body": "", "hidden": False, "version": 2})

    def test_catalog_concurrent_first_write_and_validation(self):
        student = self.users["student"]
        payload = dict(course="hmm", scope="personal", title="", body="", hidden=True, version=0)
        def change(_):
            try:
                update_catalog(self.store, student, payload)
                return 200
            except AuthError as error:
                return error.status
        with ThreadPoolExecutor(max_workers=2) as workers:
            self.assertCountEqual(workers.map(change, range(2)), [200, 409])
        for invalid in ({"course": []}, {"course": "missing"}, {"version": True}, {"version": -1},
                        {"hidden": "false"}, {"title": "长" * 81}, {"body": "长" * 4001}, {"scope": "other"}):
            with self.subTest(invalid=next(iter(invalid))), self.assertRaises(ValueError):
                update_catalog(self.store, student, {**payload, "version": 1, **invalid})
        self.assertEqual(read_catalog(self.store, student)["personal_settings"]["hmm"]["version"], 1)
