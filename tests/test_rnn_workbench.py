import copy
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import torch

from lab import rnn_workbench as workbench
from lab.rnn import HIDDEN_DIM, TinyRNN, load_rnn_checkpoint, trace_rnn


ALICE = "a" * 32
BOB = "b" * 32


class RNNWorkbenchTest(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name) / "users"
        self.base = Path(self.temporary.name) / "initial.pt"
        self.vocab = {"<PAD>": 0, "<UNK>": 1, "好": 2, "中": 3, "差": 4, "。": 5}
        model = TinyRNN(len(self.vocab))
        self.bundle = {
            "state_dict": model.state_dict(), "vocab": self.vocab,
            "history": [{"epoch": 5, "train_loss": 1.1, "valid_accuracy": 0.5,
                         "confusion": [[2, 0, 0], [1, 1, 0], [1, 1, 0]]}],
            "config": {"epochs": 5, "hidden_dim": HIDDEN_DIM, "seed": 2026},
        }
        torch.save(self.bundle, self.base)
        patcher = patch.object(workbench, "CHECKPOINT", self.base)
        patcher.start()
        self.addCleanup(patcher.stop)
        # This test performs real optimization, on 12 training and 6 validation
        # examples only. Production's fixed 1,920 / 480 split is checked below.
        self.train_rows = [{"text": token * 3 + "。", "label": label}
                           for label, token in enumerate(("好", "中", "差")) for _ in range(4)]
        self.valid_rows = [{"text": token * 2 + "。", "label": label}
                           for label, token in enumerate(("好", "中", "差")) for _ in range(2)]

    def train(self, user=ALICE, **parameters):
        with patch.object(workbench, "_fixed_split", return_value=(list(self.train_rows), list(self.valid_rows))):
            return workbench.train_user_rnn(user, root=self.root, epochs=1, **parameters)

    def test_default_is_bundled_version_and_missing_metric_stays_missing(self):
        meta = workbench.rnn_meta(ALICE, self.root)
        self.assertEqual(meta["current_run"], 0)
        self.assertEqual([run["run"] for run in meta["experiments"]], [0])
        self.assertIsNone(meta["history"][-1]["train_accuracy"])
        self.assertAlmostEqual(meta["history"][-1]["macro_f1"], 0.3889, places=4)
        self.assertFalse(self.root.exists())
        _, vocab, record = workbench.current_rnn(ALICE, self.root)
        self.assertEqual(vocab, self.vocab)
        self.assertEqual(record["run"], 0)

    def test_real_training_persists_metrics_weights_and_account_isolation(self):
        original = self.base.read_bytes()
        result = self.train()
        self.assertEqual(result["run"], 1)
        self.assertEqual(result["current_run"], 1)
        self.assertEqual([run["run"] for run in result["experiments"]], [0, 1])
        last = result["history"][-1]
        self.assertEqual(sum(map(sum, last["confusion"])), len(self.valid_rows))
        self.assertTrue(0 <= last["train_accuracy"] <= 1)
        self.assertTrue(0 <= last["macro_f1"] <= 1)
        self.assertGreater(last["train_loss"], 0)
        self.assertLessEqual(torch.get_num_threads(), 2)
        self.assertEqual(self.base.read_bytes(), original)
        self.assertEqual(workbench.rnn_meta(BOB, self.root)["current_run"], 0)
        self.assertFalse((self.root / BOB).exists())
        folder = self.root / ALICE / "rnn"
        self.assertTrue((folder / "runs" / "0.pt").exists())
        self.assertTrue((folder / "runs" / "1.pt").exists())
        self.assertTrue((folder / "model.pt").exists())
        self.assertFalse((self.root / ALICE / "model.pt").exists())
        with self.assertRaisesRegex(ValueError, "此账号"):
            workbench.trace_user_rnn(BOB, "好。", 1, self.root)

    def test_replay_uses_selected_weights_and_baseline_snapshot(self):
        self.train()
        # Updating the shared initial checkpoint later must not alter this
        # account's saved run zero or its controlled comparisons.
        changed = copy.deepcopy(self.bundle)
        changed["state_dict"]["classifier.bias"][2] += 10
        torch.save(changed, self.base)
        comparison = workbench.compare_user_rnn_runs(ALICE, 0, 1, "好。", self.root)
        self.assertEqual(comparison["changed_parameters"], ["epochs"])
        self.assertFalse(comparison["controlled"])
        self.assertTrue(comparison["baseline_included"])
        self.assertIn("旧 checkpoint 未完整保存训练配置", comparison["scope"])
        self.assertIn("不能将这组比较视为严格单变量实验", comparison["scope"])
        self.assertIsNone(comparison["delta_b_minus_a"]["train_accuracy"])
        for number, key in ((0, "a"), (1, "b")):
            path = self.root / ALICE / "rnn" / "runs" / f"{number}.pt"
            model, vocab = load_rnn_checkpoint(path)
            expected = trace_rnn(model, vocab, "好。")
            self.assertEqual(comparison["replay"][key]["probabilities"], expected["probabilities"])
            actual = workbench.trace_user_rnn(ALICE, "好。", number, self.root)
            self.assertEqual(actual["model_run"], number)
            self.assertEqual(actual["steps"][-1]["hidden"], expected["steps"][-1]["hidden"])
        a, b = comparison["replay"]["a"], comparison["replay"]["b"]
        self.assertEqual(comparison["replay"]["probability_delta_b_minus_a"],
                         [round(y - x, 4) for x, y in zip(a["probabilities"], b["probabilities"])])

    def test_publish_failure_keeps_previous_current_and_hides_incomplete_run(self):
        self.train()
        before = workbench.trace_user_rnn(ALICE, "好。", root=self.root)
        state_path = self.root / ALICE / "rnn" / "experiments.json"
        state_before = state_path.read_bytes()
        candidate = copy.deepcopy(self.bundle)
        candidate["state_dict"]["classifier.bias"][2] += 10
        with patch.object(workbench, "_train_bundle", return_value=candidate), \
                patch.object(workbench, "_atomic_json", side_effect=OSError("disk failure")):
            with self.assertRaisesRegex(OSError, "disk failure"):
                workbench.train_user_rnn(ALICE, root=self.root)
        self.assertEqual(state_path.read_bytes(), state_before)
        after = workbench.trace_user_rnn(ALICE, "好。", root=self.root)
        self.assertEqual(after["model_run"], 1)
        self.assertEqual(after["probabilities"], before["probabilities"])
        with self.assertRaisesRegex(ValueError, "此账号"):
            workbench.trace_user_rnn(ALICE, "好。", 2, self.root)

    def test_same_seed_repeats_weights_and_new_seed_changes_initialization(self):
        self.train(init_seed=2026)
        self.train(init_seed=2026)
        result = self.train(init_seed=2027)
        folder = self.root / ALICE / "rnn" / "runs"
        first = torch.load(folder / "1.pt", weights_only=False, map_location="cpu")
        second = torch.load(folder / "2.pt", weights_only=False, map_location="cpu")
        third = torch.load(folder / "3.pt", weights_only=False, map_location="cpu")
        self.assertEqual(first["history"], second["history"])
        for key, value in first["state_dict"].items():
            torch.testing.assert_close(value, second["state_dict"][key], rtol=0, atol=0)
        self.assertFalse(torch.equal(first["state_dict"]["embedding.weight"], third["state_dict"]["embedding.weight"]))
        comparison = workbench.compare_user_rnn_runs(ALICE, 2, 3, root=self.root)
        self.assertEqual(comparison["changed_parameters"], ["init_seed"])
        self.assertTrue(comparison["controlled"])
        self.assertFalse(comparison["baseline_included"])
        self.assertEqual(result["current_run"], 3)

    def test_private_initialization_matches_torch_defaults_without_touching_global_rng(self):
        for seed in (2026, 2027, 2028):
            with self.subTest(seed=seed):
                with torch.random.fork_rng(devices=[]):
                    torch.manual_seed(seed)
                    reference = TinyRNN(len(self.vocab))
                before = torch.random.get_rng_state().clone()
                actual = workbench._initialized_model(len(self.vocab), seed)
                self.assertTrue(torch.equal(before, torch.random.get_rng_state()))
                for name, value in reference.state_dict().items():
                    torch.testing.assert_close(value, actual.state_dict()[name], rtol=0, atol=0)
                self.assertEqual(actual.embedding.weight.device.type, "cpu")
                self.assertTrue(bool((actual.embedding.weight[0] == 0).all()))

    def test_global_rng_activity_during_initialization_does_not_change_saved_training(self):
        self.train(init_seed=2026)
        original_normal = torch.nn.init.normal_

        def competing_initialization(tensor, *args, **kwargs):
            # Model loading in another HTTP thread can consume the default CPU
            # generator at any point, including between initialization steps.
            torch.rand(113, device="cpu")
            return original_normal(tensor, *args, **kwargs)

        with patch.object(torch.nn.init, "normal_", side_effect=competing_initialization):
            self.train(init_seed=2026)
        folder = self.root / ALICE / "rnn" / "runs"
        first = torch.load(folder / "1.pt", weights_only=False, map_location="cpu")
        second = torch.load(folder / "2.pt", weights_only=False, map_location="cpu")
        self.assertEqual(first["history"], second["history"])
        for name, value in first["state_dict"].items():
            torch.testing.assert_close(value, second["state_dict"][name], rtol=0, atol=0)

    def test_validation_rejects_nonfinite_bool_and_path_traversal_before_training(self):
        defaults = {"epochs": 2, "learning_rate": 0.003, "batch_size": 32, "init_seed": 2026}
        invalid = [("epochs", True), ("epochs", 1.5), ("epochs", 7),
                   ("learning_rate", float("nan")), ("learning_rate", float("inf")),
                   ("learning_rate", True), ("learning_rate", 0.0001),
                   ("batch_size", 31), ("batch_size", True), ("init_seed", 1)]
        with patch.object(workbench, "_train_bundle") as train:
            for name, value in invalid:
                with self.subTest(parameter=name, value=value), self.assertRaises(ValueError):
                    workbench.train_user_rnn(ALICE, root=self.root, **{**defaults, name: value})
            with self.assertRaisesRegex(ValueError, "用户标识"):
                workbench.train_user_rnn("../other", root=self.root)
            train.assert_not_called()
        self.assertFalse(self.root.exists())
        for a, b in ((0, 0), (False, 1), (0, 1.0), (0, -1)):
            with self.subTest(a=a, b=b), self.assertRaises(ValueError):
                workbench.compare_user_rnn_runs(ALICE, a, b, root=self.root)

    def test_fixed_split_is_deterministic_disjoint_and_stratified(self):
        rows = [{"text": f"样本{label}-{index}", "label": label}
                for label in range(3) for index in range(800)]
        with patch.object(workbench, "load_rows", return_value=rows):
            a_train, a_valid = workbench._fixed_split()
            b_train, b_valid = workbench._fixed_split()
        self.assertEqual((len(a_train), len(a_valid)), (1920, 480))
        self.assertEqual(a_train, b_train)
        self.assertEqual(a_valid, b_valid)
        self.assertTrue({row["text"] for row in a_train}.isdisjoint(row["text"] for row in a_valid))
        self.assertEqual([sum(row["label"] == label for row in a_valid) for label in range(3)], [160] * 3)


if __name__ == "__main__":
    unittest.main()
