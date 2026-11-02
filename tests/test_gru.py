import tempfile
import unittest
from pathlib import Path

import torch

from lab.gru import TinyGRU, encode_gru, load_gru_checkpoint, trace_gru


class GRUTraceTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.model, cls.vocab = load_gru_checkpoint()

    def test_trace_matches_forward_and_gate_equations(self):
        text = "虽然外观很好看但是电池不耐用"
        result = trace_gru(self.model, self.vocab, text)
        ids, length, _ = encode_gru(text, self.vocab)
        with torch.no_grad():
            logits, _, states = self.model(ids, torch.tensor([length]))
        self.assertEqual(len(result["steps"]), length)
        for index, step in enumerate(result["steps"]):
            expected = [round(float(value), 4) for value in states[0, index].tolist()]
            self.assertEqual(step["hidden"], expected)
            # Batched and per-step projections can straddle a four-decimal
            # rounding boundary despite agreeing at float32 precision.
            torch.testing.assert_close(
                torch.tensor(step["hidden"], dtype=torch.float64),
                torch.tensor(step["reconstructed_hidden"], dtype=torch.float64),
                rtol=0, atol=1e-4 + 1e-12,
            )
            if index:
                self.assertEqual(step["previous_hidden"], result["steps"][index - 1]["hidden"])
        self.assertAlmostEqual(sum(result["probabilities"]), 1.0, places=4)
        self.assertAlmostEqual(result["logits"][0], round(float(logits[0, 0]), 4), places=4)

    def test_trace_exposes_gate_and_state_vectors(self):
        result = trace_gru(self.model, self.vocab, "这家店很好")
        step = result["steps"][0]
        for name in ("reset_gate", "update_gate", "candidate_hidden", "hidden"):
            self.assertEqual(len(step[name]), result["hidden_dim"])
        for name in ("reset_gate", "update_gate"):
            self.assertTrue(all(0 <= value <= 1 for value in step[name]))

    def test_padding_does_not_change_final_valid_state(self):
        ids, length, _ = encode_gru("这家店很好", self.vocab)
        altered = ids.clone()
        altered[:, length:] = 1
        with torch.no_grad():
            original = self.model(ids, torch.tensor([length]))[0]
            changed = self.model(altered, torch.tensor([length]))[0]
        torch.testing.assert_close(original, changed)

    def test_trace_uses_only_valid_tokens_and_flags_truncation(self):
        result = trace_gru(self.model, self.vocab, "很好" * 30)
        self.assertEqual(len(result["steps"]), 48)
        self.assertTrue(result["truncated"])
        self.assertEqual(result["original_tokens"], 60)


if __name__ == "__main__":
    unittest.main()
