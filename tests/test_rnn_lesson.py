"""Guided RNN lesson state, evidence, and account-scoped HTTP contracts."""
import copy
import json
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import HTTPRedirectHandler, Request, build_opener
from unittest.mock import patch

from lab import rnn_lesson
from lab import server as app
from lab.auth import AuthStore
from lab.core import LABELS


def fake_meta(user_id):
    return {"current_run": 2, "model_config": {"name": "单层 RNN · tanh", "embedding_dim": 24,
                                                  "hidden_dim": 24, "max_tokens": 48},
            "dataset": {"name": "CCSD 中文口语情感数据集"}}


def fake_trace(user_id, text):
    tokens = list(text)
    offset = 0.1 if user_id.endswith("a") else 0.2
    if text == "服务很好，但是菜品很差。":
        offset += 0.1
    p = [round(.2 + offset, 2), .3, round(.5 - offset, 2)]
    if text == "服务很好，但是菜品很差。":
        p = [.25, .25, .5]
    elif text == "菜品很差，但是服务很好。":
        p = [.5, .25, .25]
    steps = []
    for index, token in enumerate(tokens):
        steps.append({"index": index, "token": token, "token_id": index + 2,
                      "embedding": [0.1, 0.2], "previous_hidden": [0.0, 0.0] if index == 0 else [.1, .1],
                      "input_linear": [.2, .3], "state_linear": [.0, .1], "hidden": [.2, .3]})
    return {"text": text, "tokens": tokens, "steps": steps, "probabilities": p,
            "labels": LABELS, "unknown_tokens": 0, "truncated": False,
            "run": {"id": 2, "label": "训练版本 2"}, "model_run": 2}


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, request, fp, code, message, headers, newurl):
        return None


class RNNLessonStateTest(unittest.TestCase):
    def test_environment_has_actionable_status_and_compact_lesson(self):
        with tempfile.TemporaryDirectory() as temp:
            with patch.object(rnn_lesson, "DATA", Path(temp) / "missing.jsonl"), \
                 patch.object(rnn_lesson, "CHECKPOINT", Path(temp) / "missing.pt"):
                result = rnn_lesson.lesson_status(Path(temp) / "users", "student-a", fake_trace, fake_meta)
        env = result["environment"]
        self.assertEqual(set(("python", "torch", "dataset", "checkpoint", "inference_ready", "install_command")) - env.keys(), set())
        self.assertFalse(env["inference_ready"])
        self.assertIn("prepare_data.py", env["install_command"])
        self.assertEqual(result["lesson"]["stage"], 0)

    def test_complete_lesson_is_ordered_recomputed_and_archived(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp) / "users"
            calls = []

            def trace(user_id, text):
                calls.append((user_id, text))
                return fake_trace(user_id, text)

            user = "student-a"
            with self.assertRaises(ValueError):
                rnn_lesson.advance_lesson(root, user, {"action": "predict", "hypothesis": "我猜句末不同"}, trace, fake_meta)
            prepared = rnn_lesson.advance_lesson(root, user, {"action": "prepare"}, trace, fake_meta)
            self.assertEqual(prepared["stage"], 1)
            predicted = rnn_lesson.advance_lesson(root, user, {"action": "predict", "hypothesis": "语序会改变概率", "reason": "最后状态会读到不同末尾"}, trace, fake_meta)
            self.assertEqual(predicted["stage"], 2)
            with self.assertRaises(ValueError):
                rnn_lesson.advance_lesson(root, user, {"action": "record", "text_a": "同一句", "text_b": "同一句"}, trace, fake_meta)
            result = rnn_lesson.advance_lesson(root, user, {"action": "record"}, trace, fake_meta)
            self.assertEqual(calls[-2:], [(user, rnn_lesson.SEED_TEXTS[0]),
                                           (user, rnn_lesson.SEED_TEXTS[1])])
            self.assertEqual(result["runs"]["a"]["run"]["id"], 2)
            self.assertEqual(result["saved_run"]["run_a"]["label"], "负向")
            self.assertNotIn("steps", result["lesson"]["record"]["run_a"])
            with self.assertRaises(ValueError):
                rnn_lesson.advance_lesson(root, user, {"action": "reflect", "reflection": "充分说明结果", "limitation": "还有边界"}, trace, fake_meta)
            evidence = rnn_lesson.advance_lesson(root, user, {"action": "evidence", "query_index": 2}, trace, fake_meta)
            expected_token = fake_trace(user, rnn_lesson.SEED_TEXTS[0])["steps"][2]["token"]
            self.assertEqual(evidence["evidence"]["selection"]["query_token"], expected_token)
            self.assertEqual(rnn_lesson.load_lesson(root, user)["evidence"],
                             {"query_index": 2, "token": expected_token, "run_id": 2, "lesson": "recurrence"})
            reflected = rnn_lesson.advance_lesson(root, user, {"action": "reflect", "reflection": "A 与 B 的概率不同，说明当前 RNN 对这两种顺序产生了不同输出。", "limitation": "这只是固定权重的一组输入对照，不能证明普遍的因果贡献。"}, trace, fake_meta)
            self.assertEqual(reflected["stage"], 5)
            transferred = rnn_lesson.advance_lesson(root, user, {"action": "transfer", "text": "外观好看但是电池不耐用。", "prediction": "我预计负向概率会高于正向，因为包含耐用性否定。"}, trace, fake_meta)
            self.assertEqual(transferred["run"]["run"]["id"], 2)
            self.assertEqual(transferred["saved_run"]["prediction"], "我预计负向概率会高于正向，因为包含耐用性否定。")
            self.assertIn((user, "外观好看但是电池不耐用。"), calls)
            archived = rnn_lesson.advance_lesson(root, user, {"action": "archive"}, trace, fake_meta)
            self.assertEqual(archived["stage"], 7)
            self.assertEqual(archived["report"]["conditions"]["run"], 2)
            self.assertEqual(len(archived["reports"]), 1)
            self.assertEqual(rnn_lesson.load_lesson(root, "student-b")["stage"], 0)

    def test_changed_run_blocks_record_and_transfer(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp) / "users"
            run = [2]
            meta = lambda _user: {**fake_meta(_user), "current_run": run[0]}
            rnn_lesson.advance_lesson(root, "student-a", {"action": "prepare"}, fake_trace, meta)
            rnn_lesson.advance_lesson(root, "student-a", {"action": "predict", "hypothesis": "概率会改变", "reason": "末状态不同"}, fake_trace, meta)
            run[0] = 3
            with self.assertRaisesRegex(ValueError, "版本在实验过程中发生变化"):
                rnn_lesson.advance_lesson(root, "student-a", {"action": "record"}, fake_trace, meta)

    def test_lesson_api_requires_login_and_restores_per_user_state(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            store = AuthStore(root / "auth.sqlite3", max_users=2, invite_code="lesson")
            users_root = root / "users"
            server_patchers = [patch.object(app, "AUTH", store), patch.object(app, "USER_ROOT", users_root),
                               patch.object(app, "current_rnn_trace", fake_trace),
                               patch.object(app, "current_rnn_meta", fake_meta)]
            for patcher in server_patchers:
                patcher.start()
                self.addCleanup(patcher.stop)
            server = ThreadingHTTPServer(("127.0.0.1", 0), app.Handler)
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            self.addCleanup(lambda: (server.shutdown(), server.server_close(), thread.join(timeout=10)))
            base = f"http://127.0.0.1:{server.server_port}"
            opener = build_opener(NoRedirect())

            def request(path, payload=None, token=None, status=200):
                headers = {}
                data = None
                if token:
                    headers["Cookie"] = f"nlp_session={token}"
                if payload is not None:
                    headers["Content-Type"] = "application/json"
                    data = json.dumps(payload).encode()
                request_obj = Request(base + path, data=data, headers=headers,
                                      method="POST" if payload is not None else "GET")
                try:
                    response = opener.open(request_obj, timeout=15)
                except HTTPError as error:
                    response = error
                with response:
                    body = response.read()
                    self.assertEqual(response.status, status, body.decode(errors="replace"))
                    return json.loads(body) if body else None

            with self.assertRaises(HTTPError) as anonymous:
                opener.open(base + "/api/rnn/lesson")
            self.assertEqual(anonymous.exception.code, 401)
            tokens = []
            for username in ("student", "other"):
                request("/api/auth/register", {"username": username,
                        "password": "password-123", "invite_code": "lesson"}, status=201)
            # Registration returns a cookie only via the raw response headers.
            # Sign in to keep account creation and state testing separate.
            tokens = [store.login(name, "password-123")[1] for name in ("student", "other")]
            status = request("/api/rnn/lesson", token=tokens[0])
            self.assertIn("environment", status)
            self.assertEqual(status["lesson"]["stage"], 0)
            prepared = request("/api/rnn/lesson", {"action": "prepare"}, tokens[0])
            self.assertEqual(prepared["stage"], 1)
            self.assertEqual(request("/api/rnn/lesson", token=tokens[1])["lesson"]["stage"], 0)
            restored = request("/api/rnn/lesson", token=tokens[0])
            self.assertEqual(restored["lesson"]["stage"], 1)


if __name__ == "__main__":
    unittest.main()
