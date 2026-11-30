"""Regression checks for training reuse and read-only teacher summaries."""
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from lab import server, word2vec
from lab.resources import TRAINING_SLOT, TrainingBusy


class TrainingReuseTest(unittest.TestCase):
    def setUp(self):
        word2vec._fit_cached.cache_clear()
        self.addCleanup(word2vec._fit_cached.cache_clear)

    def test_changing_observed_word_reuses_training_without_sharing_mutable_results(self):
        sentences = (("甲", "乙", "丙"), ("甲", "乙", "丙"))
        with patch.object(word2vec, "load_training_sentences", return_value=sentences), \
                patch.object(word2vec, "_train", wraps=word2vec._train) as train:
            first = word2vec.trace_word2vec(1, 2, target_word="甲")
            first["loss_history"]["cbow"][0] = -999
            second = word2vec.trace_word2vec(1, 2, target_word="乙")
            self.assertEqual(train.call_count, 2)
            self.assertNotEqual(second["loss_history"]["cbow"][0], -999)
            self.assertEqual(second["target_word"], "乙")
            word2vec.trace_word2vec(1, 3, target_word="乙")
            self.assertEqual(train.call_count, 4)

    def test_word2vec_respects_the_shared_cpu_training_slot(self):
        with patch.object(word2vec, "load_training_sentences", return_value=(("甲", "乙"),) * 2):
            TRAINING_SLOT.acquire()
            try:
                with self.assertRaises(TrainingBusy):
                    word2vec.trace_word2vec(1, 1, target_word="甲")
            finally:
                TRAINING_SLOT.release()
            self.assertEqual(word2vec.trace_word2vec(1, 1, target_word="甲")["epochs"], 1)


class TeacherTrainingSummaryTest(unittest.TestCase):
    def test_summary_includes_both_models_and_ignores_the_bundled_rnn_version(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            account = root / ("a" * 32)
            (account / "rnn").mkdir(parents=True)
            (account / "experiments.json").write_text(json.dumps([{"run": 1, "epochs": 2}]))
            (account / "rnn" / "experiments.json").write_text(json.dumps({"experiments": [
                {"run": 0}, {"run": 1, "epochs": 3}]}))
            with patch.object(server, "USER_ROOT", root):
                result = server.account_training_runs("a" * 32)
            self.assertEqual({row["model"] for row in result["runs"]}, {"transformer", "rnn"})
            self.assertEqual(len(result["runs"]), 2)
            self.assertEqual(result["unavailable_models"], [])
            self.assertFalse((account / "model.pt").exists())

    def test_one_broken_training_manifest_does_not_hide_other_models(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            account = root / ("b" * 32)
            (account / "rnn").mkdir(parents=True)
            (account / "experiments.json").write_text('{broken')
            (account / "rnn" / "experiments.json").write_text(json.dumps({"experiments": [{"run": 2}]}))
            with patch.object(server, "USER_ROOT", root):
                result = server.account_training_runs("b" * 32)
            self.assertEqual([row["model"] for row in result["runs"]], ["rnn"])
            self.assertEqual(result["unavailable_models"], ["transformer"])
