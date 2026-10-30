import json
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import Request, urlopen

import torch

from lab import server as app
from lab.auth import AuthStore
from lab.lstm import encode_lstm, load_lstm_checkpoint, trace_lstm


class LSTMTraceTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.model, cls.vocab = load_lstm_checkpoint()

    def test_trace_reconstructs_hidden_and_probability(self):
        text = "虽然外观很好看但是电池不耐用"
        result = trace_lstm(self.model, self.vocab, text)
        ids, length, _ = encode_lstm(text, self.vocab)
        with torch.no_grad():
            logits, _, states = self.model(ids, torch.tensor([length]))
        self.assertEqual(len(result["steps"]), length)
        for index, step in enumerate(result["steps"]):
            self.assertEqual(step["hidden"], [round(float(value), 4) for value in states[0, index].tolist()])
            self.assertAlmostEqual(step["reconstructed_hidden"][0], step["hidden"][0], places=4)
            if index == 0:
                self.assertAlmostEqual(step["cell"][0],
                                       step["input_gate"][0] * step["candidate_cell"][0], places=3)
            else:
                self.assertAlmostEqual(step["previous_cell"][0], result["steps"][index - 1]["cell"][0], places=4)
        self.assertAlmostEqual(sum(result["probabilities"]), 1.0, places=4)
        self.assertAlmostEqual(result["logits"][0], round(float(logits[0, 0]), 4), places=4)

    def test_trace_exposes_four_gates_and_cell_state(self):
        result = trace_lstm(self.model, self.vocab, "这家店很好")
        step = result["steps"][0]
        for name in ("input_gate", "forget_gate", "candidate_cell", "output_gate", "cell", "hidden"):
            self.assertEqual(len(step[name]), result["hidden_dim"])
        self.assertTrue(all(0.0 <= value <= 1.0 for value in step["input_gate"]))
        self.assertTrue(all(0.0 <= value <= 1.0 for value in step["forget_gate"]))
        self.assertTrue(all(0.0 <= value <= 1.0 for value in step["output_gate"]))

    def test_trace_uses_only_valid_tokens_and_flags_truncation(self):
        result = trace_lstm(self.model, self.vocab, "很好" * 30)
        self.assertEqual(len(result["steps"]), 48)
        self.assertTrue(result["truncated"])
        self.assertEqual(result["original_tokens"], 60)


class LSTMEndpointTest(unittest.TestCase):
    def test_trace_requires_login_and_returns_gate_trace(self):
        with tempfile.TemporaryDirectory() as temp:
            store = AuthStore(Path(temp) / "auth.sqlite3", max_users=1, invite_code="lesson")
            with patch.object(app, "AUTH", store), patch.object(app, "LSTM_MODEL", None), \
                    patch.object(app, "LSTM_VOCAB", None):
                server = ThreadingHTTPServer(("127.0.0.1", 0), app.Handler)
                thread = threading.Thread(target=server.serve_forever, daemon=True)
                thread.start()
                try:
                    base = f"http://127.0.0.1:{server.server_port}"

                    def post(path, body, token=None):
                        headers = {"Content-Type": "application/json"}
                        if token:
                            headers["Cookie"] = f"nlp_session={token}"
                        request = Request(base + path, data=json.dumps(body).encode(),
                                          headers=headers, method="POST")
                        return urlopen(request, timeout=15)

                    with self.assertRaises(HTTPError) as anonymous:
                        post("/api/lstm/trace", {"text": "这家店很好"})
                    self.assertEqual(anonymous.exception.code, 401)

                    with post("/api/auth/register", {"username": "student", "password": "password-123",
                                                       "invite_code": "lesson"}) as response:
                        token = response.headers["Set-Cookie"].split(";", 1)[0].split("=", 1)[1]
                    with post("/api/lstm/trace", {"text": "这家店很好"}, token) as response:
                        result = json.load(response)

                    self.assertEqual([step["token"] for step in result["steps"]], list("这家店很好"))
                    self.assertEqual(len(result["steps"][-1]["forget_gate"]), result["hidden_dim"])
                    self.assertAlmostEqual(sum(result["probabilities"]), 1.0, places=4)
                finally:
                    server.shutdown()
                    server.server_close()
                    thread.join(timeout=10)


if __name__ == "__main__":
    unittest.main()
