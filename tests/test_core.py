import math
import unittest

import torch

from lab.core import check_mask_answer, encode, load_checkpoint, load_rows, trace


class CoreTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.model, cls.vocab, _ = load_checkpoint()

    def test_corpus_balance(self):
        rows = load_rows()
        self.assertEqual(len(rows), 2400)
        self.assertEqual([sum(row["label"] == label for row in rows) for label in (0, 1, 2)], [800, 800, 800])

    def test_padding_changes_only_masked_attention(self):
        result = trace(self.model, self.vocab, "这家店的服务很贴心。")
        self.assertEqual(result["masked"]["attention"]["scores_shape"], [1, 2, 48, 48])
        for head in range(2):
            for col, valid in enumerate(result["valid"]):
                if not valid:
                    self.assertEqual(result["masked"]["attention"]["weights"][head][0][col], 0)
            self.assertGreater(sum(result["unmasked"]["attention"]["weights"][head][0][5:]), 0)
        self.assertEqual(len(result["masked"]["probabilities"]), 3)
        self.assertAlmostEqual(sum(result["masked"]["probabilities"]), 1, places=3)

    def test_replay_values_follow_the_model_calculation(self):
        result = trace(self.model, self.vocab, "这家店的服务很贴心。")
        record = result["masked"]
        attention = record["attention"]
        query, key, head = 0, 1, 0
        self.assertAlmostEqual(
            record["token_embedding"][query][0] + record["position_embedding"][query][0],
            record["embedding"][query][0], places=3)
        self.assertAlmostEqual(
            sum(x * y for x, y in zip(attention["q"][head][query], attention["k"][head][key])) / math.sqrt(16),
            attention["raw_scores"][head][query][key], places=3)
        self.assertAlmostEqual(
            sum(attention["weights"][head][query][j] * attention["v"][head][j][0] for j in range(48)),
            attention["context"][head][query][0], places=3)
        self.assertEqual(len(record["encoder_output"][query]), 32)

    def test_parameter_summary_matches_current_checkpoint(self):
        result = trace(self.model, self.vocab, "外观好看但电池不耐用")
        qkv = self.model.attention.qkv.weight
        self.assertEqual(result["parameters"]["qkv"]["shape"], list(qkv.shape))
        self.assertAlmostEqual(result["parameters"]["qkv"]["mean_abs"],
                               qkv.detach().abs().mean().item(), places=4)
        self.assertEqual(result["model"]["total_parameters"],
                         sum(parameter.numel() for parameter in self.model.parameters()))

    def test_custom_text_truncation(self):
        _, _, info = encode("很好" * 30, self.vocab)
        self.assertTrue(info["truncated"])
        self.assertEqual(len(info["tokens"]), 48)
        with self.assertRaises(ValueError):
            encode("", self.vocab)
        with self.assertRaises(ValueError):
            encode("This is English.", self.vocab)

    def test_code_exercise_checks_tensor_semantics(self):
        self.assertTrue(check_mask_answer("padding_mask[:, None, None, :] == 0")["correct"])
        self.assertFalse(check_mask_answer("padding_mask[:, None, None, :] == 1")["correct"])
        self.assertFalse(check_mask_answer("__import__('os').system('echo bad')")["correct"])

    def test_training_metrics_are_consistent(self):
        _, _, history = load_checkpoint()
        last = history[-1]
        confusion = last["confusion"]
        self.assertEqual(sum(map(sum, confusion)), 480)
        self.assertAlmostEqual(sum(confusion[i][i] for i in range(3)) / 480,
                               last["valid_accuracy"], places=4)
        f1_scores = []
        for label in range(3):
            tp = confusion[label][label]
            fp = sum(confusion[other][label] for other in range(3) if other != label)
            fn = sum(confusion[label][other] for other in range(3) if other != label)
            f1_scores.append(2 * tp / max(1, 2 * tp + fp + fn))
        self.assertAlmostEqual(sum(f1_scores) / 3, last["macro_f1"], places=4)


if __name__ == "__main__":
    unittest.main()
