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
from lab.sequence_training import training_history


class SequenceTrainingTest(unittest.TestCase):
    def test_bundled_checkpoints_expose_saved_rows_and_script_recipe(self):
        for model_id in ("rnn", "lstm", "gru"):
            with self.subTest(model=model_id):
                result = training_history(model_id)
                self.assertEqual(result["model"], model_id)
                self.assertEqual(result["checkpoint"]["epochs"], 5)
                self.assertEqual(result["checkpoint"]["seed"], 2026)
                self.assertEqual(result["recipe"]["learning_rate"], 0.003)
                self.assertEqual(result["recipe"]["batch_size"], 32)
                self.assertEqual((result["recipe"]["train_rows"], result["recipe"]["valid_rows"]), (1920, 480))
                self.assertEqual(len(result["history"]), 5)
                self.assertEqual(result["history"][-1]["epoch"], 5)
                self.assertTrue(0 <= result["history"][-1]["valid_accuracy"] <= 1)

    def test_history_route_requires_login_and_returns_checkpoint_history(self):
        history = {"model": "gru", "config": {"epochs": 1},
                   "history": [{"epoch": 1, "train_loss": 0.7, "valid_accuracy": 0.6}]}
        with TemporaryDirectory() as temp:
            store = AuthStore(Path(temp) / "auth.sqlite3", max_users=1, invite_code="lesson")
            with patch.object(app, "AUTH", store), patch.object(app, "training_history", return_value=history):
                server = ThreadingHTTPServer(("127.0.0.1", 0), app.Handler)
                thread = threading.Thread(target=server.serve_forever, daemon=True)
                thread.start()
                try:
                    base = f"http://127.0.0.1:{server.server_port}"
                    with self.assertRaises(HTTPError) as anonymous:
                        urlopen(base + "/api/gru/training-history", timeout=10)
                    self.assertEqual(anonymous.exception.code, 401)

                    request = Request(base + "/api/auth/register", data=json.dumps({
                        "username": "student", "password": "password-123", "invite_code": "lesson"
                    }).encode(), headers={"Content-Type": "application/json"}, method="POST")
                    with urlopen(request, timeout=10) as response:
                        token = response.headers["Set-Cookie"].split(";", 1)[0]
                    request = Request(base + "/api/gru/training-history", headers={"Cookie": token})
                    with urlopen(request, timeout=10) as response:
                        self.assertEqual(json.load(response), history)

                    with urlopen(base + "/source/gru_train.py", timeout=10) as response:
                        self.assertTrue(response.geturl().endswith("/login.html"))
                    request = Request(base + "/source/gru_train.py", headers={"Cookie": token})
                    with urlopen(request, timeout=10) as response:
                        self.assertEqual(response.headers["Content-Type"], "text/plain; charset=utf-8")
                        self.assertIn(b"def train_gru", response.read())
                finally:
                    server.shutdown()
                    server.server_close()
                    thread.join(timeout=10)


if __name__ == "__main__":
    unittest.main()
