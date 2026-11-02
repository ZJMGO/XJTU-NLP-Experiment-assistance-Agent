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
from lab.bpe import learn_merges, trace_bpe


class BpeTraceTest(unittest.TestCase):
    def test_learns_and_replays_high_frequency_pair(self):
        merges, vocabulary = learn_merges(("甲乙甲乙", "甲乙丙"), 1)
        self.assertEqual(merges[0]["pair"], ["甲", "乙"])
        self.assertIn("甲乙", vocabulary)
        with patch("lab.bpe.load_training_texts", return_value=("甲乙甲乙", "甲乙丙")):
            result = trace_bpe("甲乙丙", 1)
        self.assertEqual(result["initial_tokens"], ["甲", "乙", "丙"])
        self.assertEqual(result["tokens"], ["甲乙", "丙"])
        self.assertEqual(result["steps"][1]["pair"], ["甲", "乙"])
        self.assertEqual(result["final_sequence_length"], 2)

    def test_rejects_invalid_merge_count_and_empty_text(self):
        with self.assertRaises(ValueError):
            trace_bpe("甲", 25)
        with self.assertRaises(ValueError):
            trace_bpe("   ")


class BpeEndpointTest(unittest.TestCase):
    def test_trace_requires_login_and_returns_envelope(self):
        with TemporaryDirectory() as temp:
            store = AuthStore(Path(temp) / "auth.sqlite3", max_users=1, invite_code="lesson")
            with patch.object(app, "AUTH", store), patch.object(
                app, "trace_bpe", return_value={"text": "甲乙", "tokens": ["甲乙"], "steps": []}
            ):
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
                        post("/api/bpe/trace", {"text": "甲乙"})
                    self.assertEqual(anonymous.exception.code, 401)
                    with post("/api/auth/register", {"username": "student", "password": "password-123",
                                                     "invite_code": "lesson"}) as response:
                        token = response.headers["Set-Cookie"].split(";", 1)[0].split("=", 1)[1]
                    with post("/api/bpe/trace", {"text": "甲乙", "merges": 1}, token) as response:
                        result = json.load(response)
                    self.assertEqual(result["model"]["id"], "bpe")
                    self.assertEqual(result["input"]["tokens"], ["甲乙"])
                finally:
                    server.shutdown()
                    server.server_close()
                    thread.join(timeout=10)


if __name__ == "__main__":
    unittest.main()
