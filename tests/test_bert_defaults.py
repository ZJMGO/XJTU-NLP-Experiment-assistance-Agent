"""Keep the initial model-page comparison on the real-tokenizer-accepted pair."""
from pathlib import Path
import unittest

from lab.bert_lesson import MAIN_A, MAIN_B
from scripts.check_bert_real import DefaultInputs


class BertDefaultPairTest(unittest.TestCase):
    def test_initial_comparison_uses_the_accepted_equal_length_pair(self):
        parser = DefaultInputs()
        parser.feed((Path(__file__).resolve().parents[1] / "web" / "bert.html").read_text(encoding="utf-8"))
        self.assertEqual(parser.values, {"bert-text": MAIN_A, "bert-experiment-text": MAIN_B},
                         "A and B must start with the pair verified by check_bert_real.py")


if __name__ == "__main__":
    unittest.main()
