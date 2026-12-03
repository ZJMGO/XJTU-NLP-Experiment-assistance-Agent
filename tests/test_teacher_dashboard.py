"""Teaching detail projections and role checks without opening any HTTP port."""
from __future__ import annotations

from datetime import date
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import time
import unittest
from unittest.mock import Mock, patch

from lab import server as app
from lab.auth import AuthStore
from lab.learning_portfolio import build_learning_portfolio
from lab.ngram_lesson import (advance_lesson, record_lesson_error, record_lesson_coach_turn)
from lab.teacher_dashboard import (build_teacher_learning, display_text,
                                    safe_training_summary, student_activity)


class TeacherLearningTest(unittest.TestCase):
    def setUp(self):
        temporary = TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.user = "a" * 32

    def learning(self):
        return build_teacher_learning(self.root, self.user,
            build_learning_portfolio(self.root, self.user, teacher_context=True))

    def test_unstarted_student_has_nine_formal_courses_and_no_invented_learning_time(self):
        before = list(self.root.rglob("*"))
        result = self.learning()
        self.assertEqual(result["progress"], {"completed": 0, "in_progress": 0,
            "not_started": 9, "unavailable": 0, "total": 9, "preview_completed": 0})
        self.assertEqual(len(result["lessons"]), 10)
        self.assertIsNone(result["latest_learning"]["at"])
        self.assertTrue(all(not row["verified"] and not row["student_text"] for row in result["lessons"]))
        activity = student_activity({"last_login_at": int(time.time())}, result)
        self.assertIsNone(activity["last_learning_at"])
        self.assertEqual(activity["activity_status"], "active")
        self.assertEqual(before, list(self.root.rglob("*")))

    def test_real_ngram_evidence_self_report_current_error_and_coaching_are_separate(self):
        with patch("lab.state_store.time.time", return_value=1700000000):
            advance_lesson(self.root, self.user, {"action": "predict", "prediction": "我预计未见组合概率会变大。"})
            run = advance_lesson(self.root, self.user, {"action": "baseline"})["baseline"]["trace"]
            unseen = next(i for i, row in enumerate(run["steps"]) if row["count"] == 0 and row["context_count"] > 0)
            seen = next(i for i, row in enumerate(run["steps"]) if row["count"] > 0)
            advance_lesson(self.root, self.user, {"action": "compare", "baseline_index": unseen})
            baseline = next(row for row in self.learning()["lessons"] if row["id"] == "ngram")
            self.assertTrue(baseline["evidence_submitted"])
            self.assertEqual(baseline["ngram_checks"], {
                "baseline_index": unseen, "unseen_index": None, "seen_index": None,
                "probability": None, "transfer_index": None, "needs_retry": False,
            })
            attempt = {"action": "evidence", "unseen_index": unseen, "seen_index": seen, "probability": 0.2}
            with self.assertRaisesRegex(ValueError, "概率与本次计数不符") as failure:
                advance_lesson(self.root, self.user, attempt)
            record_lesson_error(self.root, self.user, "evidence", str(failure.exception), attempt)
            rejected = next(row for row in self.learning()["lessons"] if row["id"] == "ngram")
            self.assertEqual(rejected["ngram_checks"], {**baseline["ngram_checks"], "needs_retry": True})
            self.assertEqual(rejected["verified"], baseline["verified"])
            probability = round(1 / (run["steps"][unseen]["context_count"] + run["vocabulary_size"]), 6)
            advance_lesson(self.root, self.user, {"action": "evidence", "unseen_index": unseen,
                "seen_index": seen, "probability": probability})
            advance_lesson(self.root, self.user, {"action": "explain", "unseen": "未见组合得到非零概率。",
                "seen": "已见组合概率也会因分母改变。", "limit": "只有一条句子不能说明泛化效果。"})
            record_lesson_error(self.root, self.user, "transfer_predict", "迁移文本包含当前词表之外的词元。")
            record_lesson_coach_turn(self.root, self.user, 5, "我该如何处理迁移文本中的未知字？",
                              "先查看词表覆盖提示，再选择未运行过的新句。", "course")
        before = {path: path.read_bytes() for path in self.root.rglob("*") if path.is_file()}
        result = self.learning()
        ngram = next(row for row in result["lessons"] if row["id"] == "ngram")
        self.assertEqual(result["progress"]["in_progress"], 1)
        self.assertEqual(ngram["stage"], 5)
        self.assertTrue(ngram["evidence_submitted"])
        self.assertEqual(ngram["ngram_checks"], {**baseline["ngram_checks"],
            "unseen_index": unseen, "seen_index": seen, "probability": probability})
        self.assertEqual(len(ngram["verified"]), 4)
        self.assertIn("程序", result["note"])
        self.assertEqual(ngram["student_text"][0]["text"], "我预计未见组合概率会变大。")
        self.assertFalse(ngram["recent_errors"][0]["current"])
        self.assertTrue(ngram["recent_errors"][-1]["current"])
        self.assertIn("未知字", ngram["coach_history"][0]["student_text"])
        self.assertEqual(ngram["saved_time"], {"at": 1700000000, "basis": "saved_record", "label": "课程记录保存时间"})
        self.assertEqual(result["current_error_courses"], 1)
        self.assertEqual(student_activity({}, result)["activity_status"], "attention")
        self.assertEqual(before, {path: path.read_bytes() for path in before})
        serialized = json.dumps(result, ensure_ascii=False)
        for field in ('"trace"', '"attention"', '"teacher_context"', '"tokens"'):
            self.assertNotIn(field, serialized)

    def test_damaged_legacy_and_preview_records_do_not_distort_formal_completion(self):
        folder = self.root / self.user
        folder.mkdir()
        secret = "sk-test_" + "a" * 50
        (folder / "bpe_lesson.json").write_text(json.dumps({"stage": 8,
            "reflection": "旧文字报告，api_key=" + secret + "。" + "实验解释" * 400,
            "api_key": "never-expose-this", "trace": {"secret": "never-expose-this"}}), encoding="utf-8")
        (folder / "word2vec_lesson.json").write_text("{broken", encoding="utf-8")
        (folder / "bert_lesson.json").write_text(json.dumps({"stage": 8,
            "reflection": "旧版 BERT 文字报告，没有单独保存运行证据。"}), encoding="utf-8")
        os.utime(folder / "bpe_lesson.json", (1600000000, 1600000000))
        result = self.learning()
        portfolio = build_learning_portfolio(self.root, self.user)
        self.assertEqual(portfolio["formal_progress"],
                         {key: value for key, value in result["progress"].items() if key != "preview_completed"})
        self.assertEqual(portfolio["completed_flows"], 2)  # Legacy aggregate includes the preview.
        self.assertEqual(result["progress"]["completed"], 1)
        self.assertEqual(result["progress"]["preview_completed"], 1)
        self.assertEqual(result["progress"]["unavailable"], 1)
        self.assertEqual(sum(result["progress"][key] for key in ("completed", "in_progress", "not_started", "unavailable")), 9)
        bpe = next(row for row in result["lessons"] if row["id"] == "bpe")
        self.assertEqual(bpe["saved_time"]["at"], 1600000000)
        self.assertEqual(bpe["saved_time"]["basis"], "file_modified")
        self.assertIn("参考", bpe["saved_time"]["label"])
        self.assertIn("旧版", bpe["storage_warning"])
        self.assertEqual(bpe["verified"], [])
        serialized = json.dumps(result, ensure_ascii=False)
        self.assertNotIn(secret, serialized)
        self.assertNotIn("never-expose-this", serialized)
        self.assertIn("已隐藏凭据", serialized)
        self.assertLess(len(bpe["student_text"][0]["text"]), 620)

    def test_legacy_ngram_archive_does_not_imply_probability_check(self):
        folder = self.root / self.user
        folder.mkdir()
        (folder / "ngram_lesson.json").write_text(json.dumps({
            "stage": 8, "reflection": "旧版文字报告", "baseline_observation": {"index": 0},
        }), encoding="utf-8")
        lesson = next(row for row in self.learning()["lessons"] if row["id"] == "ngram")
        self.assertTrue(lesson["flow_complete"])
        self.assertEqual(lesson["ngram_checks"]["baseline_index"], 0)
        self.assertIsNone(lesson["ngram_checks"]["probability"])
        self.assertFalse(lesson["ngram_checks"]["needs_retry"])

    def test_transformer_explanations_are_visible_and_redacted_separately_from_run_evidence(self):
        folder = self.root / self.user
        folder.mkdir()
        (folder / "transformer_lesson.json").write_text(json.dumps({
            "stage": 9, "reflection": "旧版报告", "explanation": {
                "attention": "PAD 列被遮挡后权重为零。", "prediction": "分类未变。api_key=private_example",
                "limit": "只观察了一组输入。", "extra": "未列入摘要的字段",
            }}), encoding="utf-8")
        lesson = next(row for row in self.learning()["lessons"] if row["id"] == "transformer")
        explanation = {item["label"]: item["text"] for item in lesson["student_text"]}
        self.assertEqual(explanation["注意力变化解释"], "PAD 列被遮挡后权重为零。")
        self.assertEqual(explanation["分类变化解释"], "分类未变。api_key=[已隐藏凭据]")
        self.assertNotIn("未列入摘要的字段", explanation.values())
        self.assertEqual(lesson["verified"], [])

    def test_word2vec_baseline_check_is_visible_before_window_comparison(self):
        folder = self.root / self.user
        folder.mkdir()
        (folder / "word2vec_lesson.json").write_text(json.dumps({
            "stage": 3, "preview": {"center": "词"}, "prediction": "预计样本数会增加",
            "baseline": {"window": 1, "training_sample_count": {"cbow": 6, "skipgram": 8}},
            "baseline_evidence": {"center": "词", "center_id": 2, "context": ["上", "下"]},
        }), encoding="utf-8")
        lesson = next(row for row in self.learning()["lessons"] if row["id"] == "word2vec")
        self.assertEqual(lesson["stage"], 3)
        self.assertTrue(lesson["evidence_submitted"])

    def test_projection_hides_pem_bearer_tokens_and_caps_training_rows(self):
        text = display_text("实验草稿\n-----BEGIN RSA PRIVATE KEY-----\nPRIVATE-MATERIAL\n-----END RSA PRIVATE KEY-----\nBearer abcdefghijklmnopqrstuvwxyz\n" + "记录" * 1000)
        self.assertNotIn("PRIVATE-MATERIAL", text)
        self.assertNotIn("abcdefghijklmnopqrstuvwxyz", text)
        training = safe_training_summary({"runs": [{"model": "rnn", "run": i,
            "model_name": "RNN", "summary": "2 轮", "history": {"api_key": "not-allowed"}} for i in range(1, 41)],
            "unavailable_models": ["transformer", "unexpected"]})
        self.assertEqual(len(training["recent_runs"]), 20)
        self.assertEqual(training["training_run_count"], 40)
        self.assertEqual(training["unavailable_models"], ["transformer"])
        self.assertNotIn("history", json.dumps(training))


class TeacherRouteProjectionTest(unittest.TestCase):
    def setUp(self):
        temporary = TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.store = AuthStore(self.root / "auth.sqlite3", max_users=3, invite_code="test",
                               teacher_usernames="teacher", admin_usernames="admin")
        self.student = self.store.register("student", "testing-password", "test")
        self.teacher = self.store.register("teacher", "testing-password", "test")
        self.store.register("admin", "testing-password", "test")
        for name, value in (("AUTH", self.store), ("USER_ROOT", self.root / "users")):
            patcher = patch.object(app, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)

    def get(self, path, role="teacher", status="active"):
        handler = object.__new__(app.Handler)
        handler.path = path
        handler.current_user = Mock(return_value={"id": self.teacher["id"], "role": role, "status": status})
        handler.respond = Mock()
        handler.get_route()
        return handler.respond.call_args.args

    def test_roles_and_staff_detail_boundary_are_checked_before_reading_student_data(self):
        path = f"/api/admin/students/{self.student['id']}"
        for role, status, expected in (("student", "active", 403), ("teacher", "disabled", 403),
                                        ("teacher", "active", 200), ("admin", "active", 200)):
            with self.subTest(role=role, status=status):
                code, body = self.get(path, role, status)
                self.assertEqual(code, expected, body)
        self.assertEqual(self.get(f"/api/admin/students/{self.teacher['id']}")[0], 404)
        self.assertEqual(self.get("/api/admin/students/not-an-account")[0], 404)

    def test_detail_endpoints_are_bounded_and_read_only_and_keep_login_separate(self):
        folder = self.root / "users" / self.student["id"]
        folder.mkdir(parents=True)
        (folder / "experiments.json").write_text(json.dumps([{"run": 1, "epochs": 2,
            "history": {"api_key": "DO-NOT-RETURN"}, "trace": {"attention": [[1]]}}]), encoding="utf-8")
        with self.store.connect() as db:
            db.execute("UPDATE users SET last_login_at = ? WHERE id = ?", (int(time.time()), self.student["id"]))
            db.execute("INSERT INTO agent_usage (user_id, day, requests) VALUES (?, ?, 2)",
                       (self.student["id"], date.today().isoformat()))
        before = (folder / "experiments.json").read_bytes()
        with self.store.connect() as db:
            events = db.execute("SELECT COUNT(*) FROM audit_events").fetchone()[0]
        path = f"/api/admin/students/{self.student['id']}"
        code, detail = self.get(path)
        self.assertEqual(code, 200)
        self.assertEqual(detail["progress"]["total"], 9)
        self.assertIsNone(detail["student"]["last_learning_at"])
        self.assertEqual(detail["student"]["agent_usage"]["requests_today"], 2)
        self.assertEqual(detail["training_run_count"], 1)
        self.assertIsNone(detail["recent_runs"][0]["created_at"])
        self.assertNotIn("DO-NOT-RETURN", json.dumps(detail))
        for suffix in ("/progress", "/runs"):
            self.assertEqual(self.get(path + suffix)[0], 200)
        overview = self.get("/api/admin/overview")[1]
        self.assertEqual(overview["students"], 1)
        self.assertEqual(overview["experiment_flows"], 9)
        students = self.get("/api/admin/students")[1]["students"]
        self.assertEqual(len(students), 1)
        self.assertNotIn("lessons", students[0])
        self.assertEqual(before, (folder / "experiments.json").read_bytes())
        with self.store.connect() as db:
            self.assertEqual(events, db.execute("SELECT COUNT(*) FROM audit_events").fetchone()[0])


if __name__ == "__main__":
    unittest.main()
