import unittest

from lab.rnn_practice import grade_rnn_exercise


class RNNPracticeTest(unittest.TestCase):
    def test_correct_expressions_cover_each_calculation(self):
        for module, expression in [
            ("input", "x @ w_ih.transpose(-2, -1) + b_ih"),
            ("recurrence", "torch.tanh(input_linear + state_linear)"),
            ("recurrence", "(input_linear + state_linear).tanh()"),
            ("readout", "states[batch_indices, lengths - 1]"),
        ]:
            with self.subTest(module=module, expression=expression):
                result = grade_rnn_exercise(module, expression)
                self.assertTrue(result["correct"], result)
                self.assertEqual(len(result["evidence"]), 2)

    def test_missing_bias_and_non_linearity_are_detected(self):
        for module, expression in [("input", "x @ w_ih.transpose(-2, -1)"),
                                   ("recurrence", "input_linear + state_linear"),
                                   ("readout", "states[batch_indices, lengths]"),
                                   ("readout", "states[:, -1]"),
                                   ("recurrence", "input_linear / 0")]:
            with self.subTest(expression=expression):
                self.assertFalse(grade_rnn_exercise(module, expression)["correct"])

    def test_non_expression_code_and_untrusted_access_are_rejected(self):
        for expression in ["__import__('os').getcwd()", "states.__class__", "open('test')", "torch.save(input_linear, 'test')", "x = 1"]:
            with self.subTest(expression=expression):
                self.assertFalse(grade_rnn_exercise("recurrence", expression)["correct"])
        with self.assertRaises(ValueError):
            grade_rnn_exercise("attention", "1")

    def test_exponent_chains_are_rejected_before_evaluation(self):
        from unittest.mock import patch
        with patch("lab.rnn_practice._expression") as evaluate:
            result = grade_rnn_exercise("recurrence", "(((1024 ** 4) ** 4) ** 4)")
        self.assertEqual(result["error_kind"], "execution")
        evaluate.assert_not_called()


if __name__ == "__main__":
    unittest.main()
