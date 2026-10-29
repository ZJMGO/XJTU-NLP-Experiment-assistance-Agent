import unittest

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
from lab.rnn import encode_rnn, load_rnn_checkpoint, trace_rnn


class RNNTraceTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.model, cls.vocab = load_rnn_checkpoint()

    def test_trace_states_match_recurrent_forward(self):
        text = "虽然外观很好看但是电池不耐用"
        result = trace_rnn(self.model, self.vocab, text)
        ids, length, _ = encode_rnn(text, self.vocab)
        with torch.no_grad():
            logits, _, states = self.model(ids, torch.tensor([length]))
        for index, step in enumerate(result["steps"]):
            self.assertEqual(step["hidden"], [round(value, 4) for value in states[0, index].tolist()])
            self.assertAlmostEqual(
                step["candidate_hidden"][0], step["hidden"][0], places=4)
        self.assertEqual(len(result["steps"]), length)
        self.assertAlmostEqual(sum(result["probabilities"]), 1.0, places=4)
        self.assertAlmostEqual(result["logits"][0], round(logits[0, 0].item(), 4), places=4)

    def test_padding_does_not_change_final_valid_state(self):
        text = "这家店很好"
        ids, length, _ = encode_rnn(text, self.vocab)
        altered = ids.clone()
        altered[:, length:] = 1
        with torch.no_grad():
            original = self.model(ids, torch.tensor([length]))[0]
            changed = self.model(altered, torch.tensor([length]))[0]
        torch.testing.assert_close(original, changed)

    def test_trace_uses_only_valid_tokens_and_flags_truncation(self):
        result = trace_rnn(self.model, self.vocab, "很好" * 30)
        self.assertEqual(len(result["steps"]), 48)
        self.assertTrue(result["truncated"])
        self.assertEqual(result["original_tokens"], 60)


class RNNEndpointTest(unittest.TestCase):
    def test_trace_requires_login_and_returns_recurrent_steps(self):
        with tempfile.TemporaryDirectory() as temp:
            store = AuthStore(Path(temp) / "auth.sqlite3", max_users=1, invite_code="lesson")
            with patch.object(app, "AUTH", store), patch.object(app, "RNN_MODEL", None), \
                    patch.object(app, "RNN_VOCAB", None):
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
                        post("/api/rnn/trace", {"text": "这家店很好"})
                    self.assertEqual(anonymous.exception.code, 401)

                    with post("/api/auth/register", {"username": "student", "password": "password-123",
                                                       "invite_code": "lesson"}) as response:
                        token = response.headers["Set-Cookie"].split(";", 1)[0].split("=", 1)[1]
                    with post("/api/rnn/trace", {"text": "这家店很好"}, token) as response:
                        result = json.load(response)

                    self.assertEqual([step["token"] for step in result["steps"]], list("这家店很好"))
                    self.assertEqual(len(result["steps"][-1]["hidden"]), result["hidden_dim"])
                    self.assertAlmostEqual(sum(result["probabilities"]), 1.0, places=4)
                finally:
                    server.shutdown()
                    server.server_close()
                    thread.join(timeout=10)


if __name__ == "__main__":
    unittest.main()
