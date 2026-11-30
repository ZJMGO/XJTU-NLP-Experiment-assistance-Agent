import hashlib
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
from lab.auth import AuthError, AuthStore, ensure_user_checkpoint
from lab.core import CHECKPOINT
from lab.train import train


class AccountStoreTest(unittest.TestCase):
    def test_invite_cap_password_and_logout(self):
        with tempfile.TemporaryDirectory() as temp:
            store = AuthStore(Path(temp) / "auth.sqlite3", max_users=2, invite_code="course-secret")
            with self.assertRaises(AuthError):
                store.register("alice", "password-123", "wrong")
            first = store.register("alice", "password-123", "course-secret")
            store.register("bob", "password-456", "course-secret")
            with self.assertRaises(AuthError):
                store.register("charlie", "password-789", "course-secret")
            with self.assertRaises(AuthError):
                store.login("alice", "wrong-password")
            user, token = store.login("alice", "password-123")
            self.assertEqual(user, first)
            self.assertEqual(store.current_user(token), first)
            self.assertEqual(store.consume_agent_request(first["id"], 2), 1)
            self.assertEqual(store.consume_agent_request(first["id"], 2), 0)
            with self.assertRaises(AuthError) as quota:
                store.consume_agent_request(first["id"], 2)
            self.assertEqual(quota.exception.status, 429)
            self.assertEqual(store.remaining_agent_requests(first["id"], 2), 0)
            store.logout(token)
            self.assertIsNone(store.current_user(token))


class AccountHttpTest(unittest.TestCase):
    def test_login_and_model_state_are_isolated(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            store = AuthStore(root / "auth.sqlite3", max_users=2, invite_code="course")
            with patch.object(app, "AUTH", store), patch.object(app, "USER_ROOT", root / "users"), \
                 patch.object(app, "USER_LOCKS", {}), patch.object(app, "AGENTS", {}):
                server = ThreadingHTTPServer(("127.0.0.1", 0), app.Handler)
                thread = threading.Thread(target=server.serve_forever, daemon=True)
                thread.start()
                try:
                    base = f"http://127.0.0.1:{server.server_port}"
                    with self.assertRaises(HTTPError) as unauthenticated:
                        urlopen(base + "/api/meta", timeout=10)
                    self.assertEqual(unauthenticated.exception.code, 401)

                    def post(path, body, token=None):
                        headers = {"Content-Type": "application/json"}
                        if token:
                            headers["Cookie"] = f"nlp_session={token}"
                        request = Request(base + path, data=json.dumps(body).encode(), headers=headers, method="POST")
                        return urlopen(request, timeout=30)

                    tokens = {}
                    users = {}
                    for username in ("alice", "bob"):
                        with post("/api/auth/register", {"username": username, "password": "password-123", "invite_code": "course"}) as response:
                            self.assertIn("HttpOnly", response.headers["Set-Cookie"])
                            tokens[username] = response.headers["Set-Cookie"].split(";", 1)[0].split("=", 1)[1]
                        users[username] = store.current_user(tokens[username])
                    with self.assertRaises(HTTPError) as cap:
                        post("/api/auth/register", {"username": "third", "password": "password-123", "invite_code": "course"})
                    self.assertEqual(cap.exception.code, 409)

                    def meta(username):
                        request = Request(base + "/api/meta", headers={"Cookie": f"nlp_session={tokens[username]}"})
                        with urlopen(request, timeout=10) as response:
                            return json.load(response)

                    def identity(username):
                        request = Request(base + "/api/auth/me", headers={"Cookie": f"nlp_session={tokens[username]}"})
                        with urlopen(request, timeout=10) as response:
                            return json.load(response)["user"]

                    # Browser drafts depend on the real authenticated response,
                    # not only on the internal store or a JavaScript fixture.
                    identities = {name: identity(name) for name in ("alice", "bob")}
                    for name, current in identities.items():
                        self.assertEqual(set(current), {"id", "username", "role", "status"})
                        self.assertEqual(current["id"], users[name]["id"])
                        self.assertRegex(current["id"], r"^[0-9a-f]{32}$")
                        self.assertEqual(current["username"], name)
                        self.assertEqual(identity(name)["id"], current["id"])
                    self.assertNotEqual(identities["alice"]["id"], identities["bob"]["id"])

                    original_b = meta("bob")["history"][-1]["macro_f1"]
                    meta("alice")
                    alice_path, _ = ensure_user_checkpoint(users["alice"]["id"], root / "users")
                    bob_path, _ = ensure_user_checkpoint(users["bob"]["id"], root / "users")
                    self.assertNotEqual(alice_path, bob_path)
                    bundle = torch.load(alice_path, map_location="cpu", weights_only=False)
                    bundle["history"][-1]["macro_f1"] = 0.1234
                    bundle["state_dict"]["classifier.bias"][0] += 10
                    torch.save(bundle, alice_path)
                    self.assertEqual(meta("alice")["history"][-1]["macro_f1"], 0.1234)
                    self.assertEqual(meta("bob")["history"][-1]["macro_f1"], original_b)
                    with post("/api/trace", {"text": "这家店很好"}, tokens["alice"]) as response:
                        alice_prediction = json.load(response)["masked"]["probabilities"]
                    with post("/api/trace", {"text": "这家店很好"}, tokens["bob"]) as response:
                        bob_prediction = json.load(response)["masked"]["probabilities"]
                    self.assertNotEqual(alice_prediction, bob_prediction)
                    with post("/api/auth/logout", {}, tokens["alice"]) as response:
                        self.assertTrue(json.load(response)["ok"])
                    with self.assertRaises(HTTPError) as logged_out:
                        meta("alice")
                    self.assertEqual(logged_out.exception.code, 401)
                finally:
                    server.shutdown()
                    server.server_close()
                    thread.join(timeout=10)

    def test_training_writes_only_selected_user_files(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            first = "a" * 32
            second = "b" * 32
            first_model, first_runs = ensure_user_checkpoint(first, root)
            second_model, _ = ensure_user_checkpoint(second, root)
            second_hash = hashlib.sha256(second_model.read_bytes()).hexdigest()
            base_hash = hashlib.sha256(CHECKPOINT.read_bytes()).hexdigest()
            history = train(epochs=1, checkpoint_path=first_model, experiments_path=first_runs)
            self.assertEqual(len(history), 1)
            self.assertEqual(hashlib.sha256(second_model.read_bytes()).hexdigest(), second_hash)
            self.assertEqual(hashlib.sha256(CHECKPOINT.read_bytes()).hexdigest(), base_hash)
            saved = json.loads(first_runs.read_text(encoding="utf-8"))[0]
            self.assertEqual(saved["run"], 1)
            self.assertEqual(saved["history"], history)
            self.assertEqual(saved["final"], history[-1])
            self.assertEqual(hashlib.sha256((first_runs.parent / "runs" / "1.pt").read_bytes()).hexdigest(),
                             hashlib.sha256(first_model.read_bytes()).hexdigest())

    def test_next_training_migrates_latest_legacy_weight_and_keeps_both_runs(self):
        with tempfile.TemporaryDirectory() as temp:
            checkpoint, records = ensure_user_checkpoint("c" * 32, Path(temp))
            train(epochs=1, learning_rate=0.002, checkpoint_path=checkpoint, experiments_path=records)
            first_run = records.parent / "runs" / "1.pt"
            previous_hash = hashlib.sha256(checkpoint.read_bytes()).hexdigest()
            legacy_records = json.loads(records.read_text(encoding="utf-8"))
            for record in legacy_records:
                record.pop("checkpoint", None)  # Legacy manifests did not declare immutable files.
            records.write_text(json.dumps(legacy_records), encoding="utf-8")
            first_run.unlink()  # Simulate a record created before per-run archives existed.
            train(epochs=1, learning_rate=0.005, checkpoint_path=checkpoint, experiments_path=records)
            second_run = records.parent / "runs" / "2.pt"
            self.assertEqual(hashlib.sha256(first_run.read_bytes()).hexdigest(), previous_hash)
            self.assertEqual(hashlib.sha256(second_run.read_bytes()).hexdigest(),
                             hashlib.sha256(checkpoint.read_bytes()).hexdigest())
            self.assertEqual([item["run"] for item in json.loads(records.read_text(encoding="utf-8"))], [1, 2])


if __name__ == "__main__":
    unittest.main()
