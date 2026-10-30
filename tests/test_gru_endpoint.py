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
from lab.gru import TinyGRU
from lab.core import tokenize


class GRUEndpointTest(unittest.TestCase):
    def test_trace_requires_login_and_returns_gate_evidence(self):
        text = "这家店很好"
        vocab = {"<PAD>": 0, "<UNK>": 1}
        vocab.update({token: index + 2 for index, token in enumerate(tokenize(text))})
        model = TinyGRU(len(vocab))

        with TemporaryDirectory() as temp:
            store = AuthStore(Path(temp) / "auth.sqlite3", max_users=1, invite_code="lesson")
            with patch.object(app, "AUTH", store), patch.object(app, "GRU_MODEL", None), \
                    patch.object(app, "GRU_VOCAB", None), \
                    patch.object(app, "load_gru_checkpoint", return_value=(model, vocab)):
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
                        post("/api/gru/trace", {"text": text})
                    self.assertEqual(anonymous.exception.code, 401)

                    with post("/api/auth/register", {"username": "student", "password": "password-123",
                                                       "invite_code": "lesson"}) as response:
                        token = response.headers["Set-Cookie"].split(";", 1)[0].split("=", 1)[1]
                    with post("/api/gru/trace", {"text": text}, token) as response:
                        result = json.load(response)

                    self.assertEqual([step["token"] for step in result["steps"]], tokenize(text))
                    self.assertEqual(len(result["steps"][0]["reset_gate"]), result["hidden_dim"])
                    self.assertEqual(len(result["steps"][0]["update_gate"]), result["hidden_dim"])
                    self.assertAlmostEqual(sum(result["probabilities"]), 1.0, places=4)
                finally:
                    server.shutdown()
                    server.server_close()
                    thread.join(timeout=10)


if __name__ == "__main__":
    unittest.main()
