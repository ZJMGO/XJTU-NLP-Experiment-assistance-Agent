import math
import unittest
from itertools import product

from lab.hmm import MAX_TEXT_CHARS, MAX_TOKENS, START, TRAINING_SENTENCES, build_hmm, trace_hmm


class HmmTraceTest(unittest.TestCase):
    def test_add_one_probabilities_are_normalized(self):
        model = build_hmm()
        self.assertAlmostEqual(sum(model["initial"].values()), 1.0)
        self.assertEqual(model["transitions"][START], model["initial"])
        for probabilities in model["transitions"].values():
            self.assertAlmostEqual(sum(probabilities.values()), 1.0)
        for probabilities in model["emissions"].values():
            self.assertAlmostEqual(sum(probabilities.values()), 1.0)

    def test_viterbi_uses_future_evidence_where_greedy_does_not(self):
        result = trace_hmm("学生 研究 模型")
        self.assertEqual(len(TRAINING_SENTENCES), result["training_sentence_count"])
        self.assertEqual(result["tokens"], ["学生", "研究", "模型"])
        self.assertEqual(result["greedy_tags"], ["NOUN", "NOUN", "NOUN"])
        self.assertEqual(result["viterbi_tags"], ["NOUN", "VERB", "NOUN"])
        self.assertTrue(result["path_difference"])
        self.assertGreater(result["viterbi_log_probability"], result["greedy_log_probability"])

        # The selected predecessor at every Viterbi step must reconstruct the path.
        for index, (step, selected_tag) in enumerate(zip(result["steps"], result["viterbi_tags"])):
            candidate = next(row for row in step["candidates"] if row["tag"] == selected_tag)
            if index == 0:
                self.assertIsNone(candidate["best_previous_tag"])
            else:
                self.assertEqual(candidate["best_previous_tag"], result["viterbi_tags"][index - 1])
        # The best prefix at an intermediate position need not lie on the
        # globally best path once later transitions and EOS are considered.
        self.assertNotEqual(result["steps"][1]["best_prefix_tag"], result["viterbi_tags"][1])

    def test_step_probabilities_and_final_eos_evidence_are_exposed(self):
        result = trace_hmm("学生 研究 模型")
        self.assertEqual(len(result["steps"]), 3)
        for step in result["steps"]:
            self.assertEqual(len(step["candidates"]), len(result["tags"]))
            for candidate in step["candidates"]:
                self.assertGreater(candidate["emission_probability"], 0)
                self.assertTrue(candidate["predecessor_scores"])
        self.assertEqual(set(result["steps"][-1]["final_scores_including_eos"]), set(result["tags"]))
        self.assertTrue(math.isfinite(result["viterbi_log_probability"]))

    def test_viterbi_score_matches_exhaustive_path_search(self):
        model = build_hmm()
        for text in ("研究", "学生 研究 模型", "研究 成果"):
            with self.subTest(text=text):
                trace = trace_hmm(text)
                tokens = trace["tokens"]

                def probability(path):
                    return (model["initial"][path[0]] *
                            math.prod(model["transitions"][left][right]
                                      for left, right in zip(path, path[1:])) *
                            math.prod(model["emissions"][tag][token]
                                      for tag, token in zip(path, tokens)) *
                            model["transitions"][path[-1]]["<EOS>"])

                best = max(probability(path)
                           for path in product(model["tags"], repeat=len(tokens)))
                self.assertAlmostEqual(trace["viterbi_log_probability"], math.log(best))
                self.assertAlmostEqual(probability(trace["viterbi_tags"]), best)

    def test_unknown_words_are_reported_instead_of_silently_tagged(self):
        with self.assertRaisesRegex(ValueError, "词表中没有"):
            trace_hmm("学生 未知词 模型")

    def test_rejects_empty_overlong_and_too_many_tokens(self):
        for text in ("", "   ", "x" * (MAX_TEXT_CHARS + 1)):
            with self.subTest(text=text[:8]), self.assertRaises(ValueError):
                trace_hmm(text)
        long_text = " ".join(["研究"] * (MAX_TOKENS + 1))
        with self.assertRaisesRegex(ValueError, str(MAX_TOKENS)):
            trace_hmm(long_text)

    def test_rejects_malformed_training_examples(self):
        with self.assertRaisesRegex(ValueError, "至少需要"):
            build_hmm([])
        with self.assertRaisesRegex(ValueError, "非空"):
            build_hmm([[("词", "")]])
        with self.assertRaisesRegex(ValueError, "非空"):
            build_hmm([["malformed"]])


if __name__ == "__main__":
    unittest.main()
