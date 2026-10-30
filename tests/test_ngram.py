import json
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from unittest.mock import patch

from lab import server as app
from lab.auth import AuthStore
from lab.ngram import build_counts, trace_ngram


class NgramTraceTest(unittest.TestCase):
    def test_bigram_counts_and_add_one_probabilities(self):
        model = build_counts(("甲乙", "甲丙"), 2)
        self.assertEqual(model["ngram_counts"][("甲", "乙")], 1)
        self.assertEqual(model["context_counts"][("甲",)], 2)
        with patch("lab.ngram.load_training_texts", return_value=("甲乙", "甲丙")):
            result = trace_ngram("甲丁", 2, True)
        self.assertEqual(result["steps"][0]["context"], ["<BOS>"])
        self.assertEqual(result["steps"][1]["token"], "丁")
        self.assertGreater(result["steps"][1]["probability"], 0)
        self.assertIsNotNone(result["perplexity"])

    def test_without_smoothing_exposes_zero_probability(self):
        with patch("lab.ngram.load_training_texts", return_value=("甲乙",)):
            result = trace_ngram("甲丁", 2, False)
        self.assertEqual(result["zero_probability_steps"], 2)
        self.assertIsNone(result["perplexity"])
        self.assertEqual(result["steps"][1]["probability"], 0)

    def test_rejects_invalid_order_and_empty_text(self):
        with self.assertRaises(ValueError):
            trace_ngram("甲", 4)
        with self.assertRaises(ValueError):
            trace_ngram("   ")


class NgramEndpointTest(unittest.TestCase):
    def test_trace_requires_login_and_returns_steps(self):
        with TemporaryDirectory() as temp:
            store = AuthStore(Path(temp) / "auth.sqlite3", max_users=1, invite_code="lesson")
            with patch.object(app, "AUTH", store), patch.object(app, "trace_ngram",
                                                                  return_value={"steps": [{"token": "甲"}], "order": 2}):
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
                        post("/api/ngram/trace", {"text": "甲乙"})
                    self.assertEqual(anonymous.exception.code, 401)
                    with post("/api/auth/register", {"username": "student", "password": "password-123",
                                                     "invite_code": "lesson"}) as response:
                        token = response.headers["Set-Cookie"].split(";", 1)[0].split("=", 1)[1]
                    with post("/api/ngram/trace", {"text": "甲乙", "order": 2,
                                                     "smoothing": True}, token) as response:
                        result = json.load(response)
                    self.assertEqual(result["order"], 2)
                    self.assertEqual(result["steps"][0]["token"], "甲")
                finally:
                    server.shutdown()
                    server.server_close()
                    thread.join(timeout=10)


if __name__ == "__main__":
    unittest.main()
