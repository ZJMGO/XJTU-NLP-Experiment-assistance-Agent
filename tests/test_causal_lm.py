import json
import math
import unittest

from lab.causal_lm import MAX_INPUT_CHARS, MAX_NEW_TOKENS, VOCAB, trace_causal_lm


class CausalLanguageModelTraceTest(unittest.TestCase):
    def test_attention_trace_matches_scaled_dot_products_and_masked_softmax(self):
        result = trace_causal_lm("自然语言", max_new_tokens=1)
        positions = result["steps"][0]["positions"]
        for index, query in enumerate(positions):
            weights = query["attention_weights"]
            self.assertAlmostEqual(sum(weights), 1.0)
            for key_index, key in enumerate(positions):
                expected = sum(q * k for q, k in zip(query["query"], key["key"])) / math.sqrt(result["dimension"])
                self.assertAlmostEqual(query["raw_attention_scores"][key_index], expected)
                if key_index > index:
                    self.assertIsNone(query["attention_scores"][key_index])
                    self.assertEqual(weights[key_index], 0.0)
                else:
                    self.assertAlmostEqual(query["attention_scores"][key_index], expected)
                    self.assertGreater(weights[key_index], 0.0)
            for dimension, value in enumerate(query["context"]):
                self.assertAlmostEqual(value, sum(weight * key["value"][dimension]
                                                  for weight, key in zip(weights, positions)))

    def test_earlier_queries_are_unchanged_when_future_tokens_are_appended(self):
        short = trace_causal_lm("自然", max_new_tokens=1)["steps"][0]["positions"]
        long = trace_causal_lm("自然语言", max_new_tokens=1)["steps"][0]["positions"]
        for index, earlier in enumerate(short):
            later = long[index]
            for field in ("query", "key", "value", "context", "residual", "hidden", "logits"):
                self.assertEqual(earlier[field], later[field], field)
            self.assertEqual(earlier["attention_weights"], later["attention_weights"][:len(short)])

    def test_sampling_is_replayable_and_reuses_generated_tokens_as_context(self):
        options = {"max_new_tokens": 4, "temperature": 0.8, "top_k": 5, "seed": 19}
        first = trace_causal_lm("自然语言", **options)
        self.assertEqual(first, trace_causal_lm("自然语言", **options))
        self.assertEqual(len(first["steps"]), 4)
        self.assertIn("未训练", first["training_status"])
        for index, step in enumerate(first["steps"]):
            probabilities = step["next_token_probabilities"]
            self.assertAlmostEqual(sum(probabilities), 1.0)
            self.assertEqual(step["context_tokens"], first["tokens"] + first["generated_tokens"][:index])
            self.assertEqual(step["next_token_logits"], step["positions"][-1]["logits"])
            self.assertEqual(step["selected_token"], first["generated_tokens"][index])
            candidates = step["candidate_tokens"]
            self.assertEqual(len(candidates), options["top_k"])
            self.assertEqual(set(candidates), {token for token, p in zip(VOCAB, probabilities) if p > 0})
            lower_bound = sum(probabilities[VOCAB.index(token)] for token in candidates[:candidates.index(step["selected_token"])])
            self.assertGreaterEqual(step["sampling_draw"], lower_bound)
            self.assertLess(step["sampling_draw"], lower_bound + probabilities[step["selected_token_id"]])
        self.assertTrue(json.dumps(first, allow_nan=False))

    def test_temperature_changes_distribution_without_changing_model_logits(self):
        cold = trace_causal_lm("自然", max_new_tokens=1, temperature=0.3)["steps"][0]
        hot = trace_causal_lm("自然", max_new_tokens=1, temperature=1.8)["steps"][0]
        self.assertEqual(cold["next_token_logits"], hot["next_token_logits"])
        self.assertEqual(cold["candidate_tokens"], hot["candidate_tokens"])
        self.assertGreater(max(cold["next_token_probabilities"]), max(hot["next_token_probabilities"]))

    def test_top_one_is_greedy_and_unknown_characters_are_marked(self):
        result = trace_causal_lm("模🦉型", max_new_tokens=3, top_k=1, temperature=2.0)
        self.assertEqual(result["unknown_tokens"], 1)
        self.assertTrue(result["steps"][0]["positions"][1]["unknown"])
        for step in result["steps"]:
            self.assertEqual(step["candidate_tokens"], [step["selected_token"]])
            self.assertEqual(sum(step["next_token_probabilities"]), 1.0)
            self.assertEqual(step["next_token_logits"][step["selected_token_id"]], max(step["next_token_logits"]))

    def test_input_and_parameter_boundaries(self):
        for text in (None, "", " ", "自然 ", "\ud800", "自" * (MAX_INPUT_CHARS + 1)):
            with self.subTest(text=text), self.assertRaises(ValueError):
                trace_causal_lm(text)
        for kwargs in (
            {"max_new_tokens": 0}, {"max_new_tokens": MAX_NEW_TOKENS + 1},
            {"max_new_tokens": True}, {"temperature": 0}, {"temperature": float("nan")},
            {"temperature": 2.1}, {"top_k": 0}, {"top_k": len(VOCAB) + 1},
            {"top_k": True}, {"seed": -1},
        ):
            with self.subTest(kwargs=kwargs), self.assertRaises(ValueError):
                trace_causal_lm("自然语言", **kwargs)
        result = trace_causal_lm("自" * MAX_INPUT_CHARS, max_new_tokens=MAX_NEW_TOKENS)
        self.assertEqual(len(result["generated_tokens"]), MAX_NEW_TOKENS)


if __name__ == "__main__":
    unittest.main()
