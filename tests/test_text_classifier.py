import math
import unittest
from collections import Counter
from unittest.mock import patch

from lab.text_classifier import LABELS, load_dataset, load_split, split_dataset, tokenize, trace_text_classifier


class TextClassifierTest(unittest.TestCase):
    def test_checked_in_split_is_deterministic_stratified_and_disjoint(self):
        train, held_out = load_split()
        self.assertEqual((train, held_out), split_dataset(load_dataset()))
        self.assertEqual(Counter(dict.fromkeys(range(3), 640)), Counter(label for _, label in train))
        self.assertEqual(Counter(dict.fromkeys(range(3), 160)), Counter(label for _, label in held_out))
        self.assertFalse(
            {tuple(tokenize(text)) for text, _ in train}
            & {tuple(tokenize(text)) for text, _ in held_out}
        )
        with self.assertRaisesRegex(ValueError, "重复文本"):
            split_dataset((("好！", 0), ("好。", 0)))

    def test_trace_reproduces_tfidf_and_nb_score_without_test_vocabulary(self):
        train = (("好", 0), ("普通", 1), ("差", 2))
        held_out = (("好呀", 0), ("普通呢", 1), ("差嘛", 2))
        with patch("lab.text_classifier.load_split", return_value=(train, held_out)):
            result = trace_text_classifier("好好呀", 1)
        self.assertEqual(result["prediction"], LABELS[0])
        self.assertEqual(result["known_tokens"], ["好", "好"])
        self.assertEqual(result["unknown_terms"], ["呀"])
        self.assertEqual(result["vectorizer"]["vocabulary_size"], 4)
        feature = result["features"][0]
        self.assertEqual(feature["term_frequency"], 2)
        self.assertEqual(feature["document_frequency"], 1)
        self.assertAlmostEqual(feature["idf"], 1 + math.log(2))
        self.assertAlmostEqual(feature["tfidf"], 1)
        self.assertAlmostEqual(result["logits"][0], math.log(1 / 3) + math.log(2 / 5))
        self.assertAlmostEqual(result["logits"][2], math.log(1 / 3) + math.log(1 / 5))
        self.assertAlmostEqual(sum(result["probabilities"]), 1)
        self.assertEqual(result["evaluation"]["confusion_matrix"], [[1, 0, 0], [0, 1, 0], [0, 0, 1]])
        self.assertEqual(result["evaluation"]["macro_f1"], 1)

    def test_alpha_changes_likelihoods_while_preserving_features_and_split(self):
        baseline = trace_text_classifier("服务很好但价格偏高", 1)
        comparison = trace_text_classifier("服务很好但价格偏高", 0.1)
        self.assertEqual(baseline["dataset"], comparison["dataset"])
        self.assertEqual(baseline["features"], comparison["features"])
        self.assertNotEqual(baseline["logits"], comparison["logits"])
        for result in (baseline, comparison):
            evaluation = result["evaluation"]
            self.assertEqual(sum(map(sum, evaluation["confusion_matrix"])), result["dataset"]["test_count"])
            self.assertAlmostEqual(evaluation["macro_f1"], sum(row["f1"] for row in evaluation["per_class"]) / 3)
            for row in result["class_scores"]:
                self.assertAlmostEqual(row["log_score"], row["log_prior"]
                                       + sum(item["log_contribution"] for item in row["top_contributions"]))

    def test_rejects_invalid_text_invalid_alpha_and_empty_feature_vector(self):
        for text in ("", "。 ！", "好" * 401, None):
            with self.subTest(text=text), self.assertRaises(ValueError):
                trace_text_classifier(text)
        for alpha in (False, 0, 100, math.nan, math.inf, "1.0"):
            with self.subTest(alpha=alpha), self.assertRaises(ValueError):
                trace_text_classifier("好", alpha)
        with self.assertRaisesRegex(ValueError, "均未出现在训练词表"):
            trace_text_classifier("onlyoovtext")


if __name__ == "__main__":
    unittest.main()
