"""Interrupted publication and damaged records must preserve usable evidence."""
import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import torch

from lab import learning_portfolio
from lab.checkpoint_store import resolve_transformer_checkpoint
from lab.state_store import LessonStateError, load_lesson_state, save_lesson_state
from lab.train import publish_training_result
from lab.bpe_lesson import advance_bpe_lesson, load_bpe_lesson


STAGES = ("预测", "运行", "完成")


class LessonStorageTest(unittest.TestCase):
    def test_forged_stage_with_missing_evidence_falls_back_to_valid_backup(self):
        with TemporaryDirectory() as temporary:
            root = Path(temporary)
            advance_bpe_lesson(root, "student", {"action": "predict", "prediction": "不确定"})
            path = root / "student" / "bpe_lesson.json"
            for stage in (3, 8):
                with self.subTest(stage=stage):
                    path.write_text(json.dumps({"stage": stage}), encoding="utf-8")
                    recovered = load_bpe_lesson(root, "student")
                    self.assertEqual(recovered["stage"], 1)
                    self.assertEqual(recovered["prediction"], "不确定")
                    self.assertIn("备份", recovered["storage_warning"])
                    self.assertEqual(json.loads(path.read_text(encoding="utf-8")), {"stage": stage})

    def test_forged_completion_without_backup_is_unavailable_not_completed(self):
        with TemporaryDirectory() as temporary:
            root = Path(temporary)
            path = root / "student" / "bpe_lesson.json"
            path.parent.mkdir()
            path.write_text(json.dumps({"stage": 8}), encoding="utf-8")
            with self.assertRaises(LessonStateError):
                load_bpe_lesson(root, "student")
            record = next(item for item in learning_portfolio.build_learning_portfolio(root, "student")["lessons"]
                          if item["id"] == "bpe")
            self.assertFalse(record["available"])
            self.assertFalse(record["flow_complete"])

    def test_legacy_written_report_remains_readable_with_explicit_evidence_warning(self):
        with TemporaryDirectory() as temporary:
            root = Path(temporary)
            path = root / "student" / "bpe_lesson.json"
            path.parent.mkdir()
            path.write_text(json.dumps({"stage": 8, "reflection": "旧版实验记录，没有单独保留运行字段。"}), encoding="utf-8")
            record = load_bpe_lesson(root, "student")
            self.assertEqual(record["stage"], 8)
            self.assertIn("旧版归档", record["storage_warning"])

    def test_legacy_report_id_history_remains_readable(self):
        with TemporaryDirectory() as temporary:
            path = Path(temporary) / "lesson.json"
            save_lesson_state(path, {"stage": 1, "history": ["run-1", "run-2"]}, STAGES)
            self.assertEqual(load_lesson_state(path, STAGES, dict)["history"], ["run-1", "run-2"])

    def test_interrupted_replace_preserves_previous_record_and_cleans_temporary(self):
        with TemporaryDirectory() as temporary:
            path = Path(temporary) / "lesson.json"
            save_lesson_state(path, {"stage": 1}, STAGES)
            original = path.read_bytes()
            from lab import state_store
            replace = state_store.os.replace

            def interrupt(source, target):
                if target == path:
                    raise OSError("simulated interrupted publication")
                return replace(source, target)

            with patch.object(state_store.os, "replace", side_effect=interrupt):
                with self.assertRaises(OSError):
                    save_lesson_state(path, {"stage": 2}, STAGES)
            self.assertEqual(path.read_bytes(), original)
            self.assertEqual(load_lesson_state(path, STAGES, dict)["stage"], 1)
            self.assertEqual(list(path.parent.glob("*.tmp")), [])

    def test_damaged_primary_recovers_valid_backup_without_rewriting_original(self):
        with TemporaryDirectory() as temporary:
            path = Path(temporary) / "lesson.json"
            save_lesson_state(path, {"stage": 1, "prediction": "我自己的预测"}, STAGES)
            save_lesson_state(path, {"stage": 2}, STAGES)
            path.write_text('{"stage":', encoding="utf-8")
            recovered = load_lesson_state(path, STAGES, dict)
            self.assertEqual(recovered["stage"], 1)
            self.assertEqual(recovered["prediction"], "我自己的预测")
            self.assertIn("备份", recovered["storage_warning"])
            self.assertEqual(path.read_text(encoding="utf-8"), '{"stage":')
            recovered["stage"] = 2
            save_lesson_state(path, recovered, STAGES)
            self.assertNotIn("storage_warning", load_lesson_state(path, STAGES, dict))
            self.assertEqual(json.loads(path.with_name("lesson.json.bak").read_text(encoding="utf-8"))["stage"], 1)

    def test_bad_schema_is_never_treated_as_an_unstarted_course(self):
        with TemporaryDirectory() as temporary:
            path = Path(temporary) / "lesson.json"
            for invalid in ([1], {"stage": True}, {"stage": 99}, {"stage": 0, "recent_errors": "bad"}):
                with self.subTest(invalid=invalid):
                    path.write_text(json.dumps(invalid), encoding="utf-8")
                    with self.assertRaises(LessonStateError):
                        load_lesson_state(path, STAGES, lambda: {"stage": 0})


class PortfolioRecoveryTest(unittest.TestCase):
    def test_bad_course_does_not_hide_other_courses_or_count_as_completed(self):
        with TemporaryDirectory() as temporary:
            root = Path(temporary)
            folder = root / "student"
            folder.mkdir()
            (folder / "bpe_lesson.json").write_text("broken", encoding="utf-8")
            portfolio = learning_portfolio.build_learning_portfolio(root, "student")
            record = next(item for item in portfolio["lessons"] if item["id"] == "bpe")
            self.assertFalse(record["available"])
            self.assertFalse(record["flow_complete"])
            self.assertEqual(record["next_step"]["basis"], "storage_error")
            self.assertIn("bpe", portfolio["unavailable_lessons"])
            self.assertTrue(next(item for item in portfolio["lessons"] if item["id"] == "decoder")["available"])

    def test_optional_dependency_failure_only_disables_affected_record(self):
        def missing_dependency(*_):
            raise ImportError("jieba not installed")

        courses = (("word2vec", "Word2Vec", 9, missing_dependency),
                   ("bpe", "BPE", 8, lambda *_: {"stage": 0}))
        with TemporaryDirectory() as temporary, patch.object(learning_portfolio, "COURSES", courses):
            portfolio = learning_portfolio.build_learning_portfolio(Path(temporary), "student")
            self.assertEqual(portfolio["unavailable_lessons"], ["word2vec"])
            self.assertEqual(portfolio["available_lessons"], 5)

    def test_bad_preview_record_does_not_block_formal_courses(self):
        with TemporaryDirectory() as temporary:
            root = Path(temporary)
            (root / "student").mkdir()
            (root / "student" / "bert_lesson.json").write_text("[]", encoding="utf-8")
            portfolio = learning_portfolio.build_learning_portfolio(root, "student")
            self.assertIn("bert", portfolio["unavailable_lessons"])
            self.assertEqual(len([item for item in portfolio["lessons"] if item["id"] == "decoder"]), 1)


class TrainingPublicationTest(unittest.TestCase):
    def _initial(self, root):
        checkpoint = root / "model.pt"
        checkpoint.write_bytes(b"legacy weights")
        manifest = root / "experiments.json"
        manifest.write_text(json.dumps([{"run": 1}]), encoding="utf-8")
        return checkpoint, manifest

    def test_failed_manifest_commit_keeps_old_model_and_history(self):
        from lab import train
        with TemporaryDirectory() as temporary:
            root = Path(temporary)
            checkpoint, manifest = self._initial(root)
            write = train.atomic_write

            def interrupt(path, content):
                if path == manifest:
                    raise OSError("simulated manifest failure")
                return write(path, content)

            with patch.object(train, "atomic_write", side_effect=interrupt):
                with self.assertRaises(OSError):
                    publish_training_result({"version": "new weights"}, {"history": []}, checkpoint, manifest)
            self.assertEqual(json.loads(manifest.read_text(encoding="utf-8")), [{"run": 1}])
            self.assertEqual(resolve_transformer_checkpoint(checkpoint).read_bytes(), b"legacy weights")
            self.assertEqual(checkpoint.read_bytes(), b"legacy weights")
            publish_training_result({"version": "retry weights"}, {"history": []}, checkpoint, manifest)
            self.assertEqual(json.loads(manifest.read_text(encoding="utf-8"))[-1]["run"], 3)
            self.assertEqual(torch.load(resolve_transformer_checkpoint(checkpoint), weights_only=False)["version"], "retry weights")

    def test_stale_convenience_copy_does_not_override_committed_run(self):
        from lab import train
        with TemporaryDirectory() as temporary:
            checkpoint, manifest = self._initial(Path(temporary))
            write = train.atomic_write

            def interrupt(path, content):
                if path == checkpoint:
                    raise OSError("simulated current-copy failure")
                return write(path, content)

            with patch.object(train, "atomic_write", side_effect=interrupt), self.assertWarns(RuntimeWarning):
                publish_training_result({"version": "committed weights"}, {}, checkpoint, manifest)
            self.assertEqual(checkpoint.read_bytes(), b"legacy weights")
            committed = resolve_transformer_checkpoint(checkpoint)
            self.assertEqual(committed.name, "2.pt")
            self.assertEqual(torch.load(committed, weights_only=False)["version"], "committed weights")

    def test_missing_committed_weights_are_reported_instead_of_loading_stale_copy(self):
        with TemporaryDirectory() as temporary:
            checkpoint, manifest = self._initial(Path(temporary))
            manifest.write_text(json.dumps([{"run": 2, "checkpoint": "runs/2.pt"}]), encoding="utf-8")
            with self.assertRaises(ValueError):
                resolve_transformer_checkpoint(checkpoint)


if __name__ == "__main__":
    unittest.main()
