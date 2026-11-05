import unittest

from lab.grammar import MAX_CSG_N, MAX_TEXT_CHARS, trace_grammar


class GrammarTraceTest(unittest.TestCase):
    def assert_trace_is_replayable(self, result):
        self.assertTrue(result["accepted"])
        current = "S"
        productions = {rule["id"]: rule for rule in result["productions"]}
        self.assertEqual(result["sentential_forms"][0], current)
        for index, step in enumerate(result["steps"]):
            self.assertEqual(step["before"], current)
            rule = productions[step["rule_id"]]
            position = step["position"]
            self.assertEqual(current[position:position + len(rule["lhs"])], rule["lhs"])
            current = (current[:position] + rule["rhs"] +
                       current[position + len(rule["lhs"]):])
            self.assertEqual(step["after"], current)
            self.assertEqual(result["sentential_forms"][index + 1], current)
            self.assertEqual(result["derivation"][index], {
                "form": current,
                "rule": rule["display"],
                "replaced_index": position,
            })
        self.assertEqual(current, result["text"])

    def test_cfg_accepts_balanced_blocks_including_epsilon(self):
        for n in range(9):
            with self.subTest(n=n):
                text = "a" * n + "b" * n
                result = trace_grammar("cfg", text)
                self.assertTrue(result["accepted"])
                self.assertEqual(result["language"], "aⁿbⁿ（n ≥ 0）")
                self.assertEqual(result["counts"], {"a": n, "b": n, "c": 0})
                self.assert_trace_is_replayable(result)
        self.assertEqual(trace_grammar("cfg", "")["derivation"][-1]["form"], "")

    def test_cfg_rejects_wrong_order_or_unequal_counts_without_trace(self):
        for text in ("aab", "abb", "ba", "abab", "aaabbbx"):
            if "x" in text:
                with self.assertRaises(ValueError):
                    trace_grammar("cfg", text)
                continue
            with self.subTest(text=text):
                result = trace_grammar("cfg", text)
                self.assertFalse(result["accepted"])
                self.assertEqual(result["derivation"], [])
                self.assertEqual(len(result["steps"]), 1)
                self.assertTrue(result["steps"][0]["evidence_only"])
                self.assertEqual(result["steps"][0]["form"], text)
                self.assertTrue(result["reason"])

    def test_csg_productions_replay_for_bounded_language(self):
        for n in range(1, MAX_CSG_N + 1):
            with self.subTest(n=n):
                text = "a" * n + "b" * n + "c" * n
                result = trace_grammar("csg", text)
                self.assertTrue(result["accepted"])
                self.assertEqual(result["counts"], {"a": n, "b": n, "c": n})
                self.assertGreater(len(result["steps"]), n)
                self.assert_trace_is_replayable(result)

    def test_csg_rejects_strings_outside_its_language_with_counts_only(self):
        for text in ("", "abcabc", "aabb", "aabcc", "abcc", "aabbccc"):
            with self.subTest(text=text):
                result = trace_grammar("csg", text)
                self.assertFalse(result["accepted"])
                self.assertEqual(result["derivation"], [])
                self.assertTrue(result["steps"][0]["evidence_only"])
                self.assertEqual(result["steps"][0]["form"], text)
                self.assertEqual(result["counts"], {
                    "a": text.count("a"), "b": text.count("b"), "c": text.count("c")})
                self.assertTrue(result["reason"])

    def test_cfg_and_csg_expose_different_membership(self):
        self.assertTrue(trace_grammar("cfg", "aabb")["accepted"])
        self.assertFalse(trace_grammar("csg", "aabb")["accepted"])
        self.assertFalse(trace_grammar("cfg", "aabbcc")["accepted"])
        self.assertTrue(trace_grammar("csg", "aabbcc")["accepted"])

    def test_rejects_invalid_grammar_symbols_and_limits(self):
        for grammar in ("", "other", [], None):
            with self.subTest(grammar=grammar), self.assertRaises(ValueError):
                trace_grammar(grammar, "ab")
        for grammar, text in (("cfg", "ax"), ("csg", "ab "), ("csg", "a-b")):
            with self.subTest(grammar=grammar, text=text), self.assertRaises(ValueError):
                trace_grammar(grammar, text)
        with self.assertRaises(ValueError):
            trace_grammar("cfg", "a" * (MAX_TEXT_CHARS + 1))
        with self.assertRaisesRegex(ValueError, "1–4"):
            trace_grammar("csg", "a" * (MAX_CSG_N + 1) + "b" * (MAX_CSG_N + 1) +
                          "c" * (MAX_CSG_N + 1))


if __name__ == "__main__":
    unittest.main()
