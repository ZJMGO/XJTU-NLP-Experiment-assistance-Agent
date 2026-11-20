import math
import unittest

from lab.pcfg import DEFAULT_SENTENCE, MAX_TOKENS, grammar_rules, trace_pcfg


class PcfgTraceTest(unittest.TestCase):
    def test_attachment_ranking_flips_with_only_np_group_changed(self):
        baseline = trace_pcfg(DEFAULT_SENTENCE, 0.2)
        contrast = trace_pcfg(DEFAULT_SENTENCE, 0.8)
        self.assertEqual(baseline["tokens"], contrast["tokens"])
        self.assertEqual([row["attachment"] for row in baseline["parses"]], ["vp", "np"])
        self.assertEqual([row["attachment"] for row in contrast["parses"]], ["np", "vp"])
        first = {rule["id"]: rule["probability"] for rule in baseline["grammar_rules"]}
        second = {rule["id"]: rule["probability"] for rule in contrast["grammar_rules"]}
        self.assertEqual({key for key in first if first[key] != second[key]}, {"np-base", "np-attach"})
        for probability in (0.05, 0.2, 0.8, 0.95):
            totals = {}
            for rule in grammar_rules(probability):
                totals[rule.lhs] = totals.get(rule.lhs, 0) + rule.probability
            for total in totals.values():
                self.assertAlmostEqual(total, 1)

    def test_chart_backpointers_replay_both_parse_trees(self):
        result = trace_pcfg(DEFAULT_SENTENCE)
        rules = {rule["id"]: rule for rule in result["grammar_rules"]}
        chart = {(cell["start"], cell["end"]): {
            (row["symbol"], row["rank"]): row for row in cell["entries"]
        } for cell in result["steps"]}
        tokens = result["tokens"]

        def replay(node):
            start, end = node["start"], node["end"]
            row = chart[start, end][node["symbol"], node["rank"]]
            rule = rules[row["rule_id"]]
            self.assertEqual(rule["lhs"], node["symbol"])
            self.assertEqual(row["rule_id"], node["rule_id"])
            probability = rule["probability"]
            if "token" in node:
                self.assertEqual(end - start, 1)
                self.assertEqual([node["token"]], rule["rhs"])
                self.assertEqual(node["token"], tokens[start])
                self.assertIsNone(row["split"])
            else:
                left, right = node["children"]
                self.assertEqual([left["symbol"], right["symbol"]], rule["rhs"])
                self.assertEqual((left["start"], left["end"]), (start, row["split"]))
                self.assertEqual((right["start"], right["end"]), (row["split"], end))
                self.assertEqual((left["rank"], right["rank"]), (row["left_rank"], row["right_rank"]))
                probability *= replay(left) * replay(right)
            self.assertTrue(math.isclose(probability, row["probability"]))
            return probability

        self.assertEqual(len(chart), len(tokens) * (len(tokens) + 1) // 2)
        for parse in result["parses"]:
            self.assertTrue(math.isclose(replay(parse["tree"]), parse["probability"]))
            self.assertEqual(parse["rank"], parse["tree"]["rank"])
        self.assertGreater(result["parses"][0]["probability"], result["parses"][1]["probability"])

    def test_known_but_unparseable_words_return_an_empty_root(self):
        result = trace_pcfg("saw the dog")
        self.assertFalse(result["accepted"])
        self.assertEqual(result["parses"], [])
        self.assertTrue(result["reason"])
        self.assertFalse(any(entry["symbol"] == "S" for entry in result["steps"][-1]["entries"]))

    def test_unambiguous_sentence_has_one_tree_without_attachment(self):
        result = trace_pcfg("The boy watched the cat")
        self.assertTrue(result["accepted"])
        self.assertEqual(len(result["parses"]), 1)
        self.assertIsNone(result["parses"][0]["attachment"])

    def test_rejects_invalid_input_without_coercion(self):
        for text in ("", None, "the person watched a dog", " ".join(["the"] * (MAX_TOKENS + 1))):
            with self.subTest(text=text), self.assertRaises(ValueError):
                trace_pcfg(text)
        for probability in (0, 1, True, "0.2", float("nan"), float("inf"), 10 ** 500):
            with self.subTest(probability=probability), self.assertRaises(ValueError):
                trace_pcfg(DEFAULT_SENTENCE, probability)


if __name__ == "__main__":
    unittest.main()
