import unittest
import json
import threading
from http.server import ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from unittest.mock import Mock, patch

from lab import server as app
from lab.auth import AuthStore
from lab.ngram_lesson import FIRST_TEXT, TRANSFER_TEXT, advance_lesson, load_lesson


class GuidedNgramLessonTest(unittest.TestCase):
    def test_steps_are_ordered_and_account_scoped(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            user = "student-a"
            self.assertEqual(load_lesson(root, user)["stage"], 0)
            hinted = advance_lesson(root, user, {"action": "hint"})
            self.assertEqual(hinted["hints"]["0"], 1)
            self.assertEqual(load_lesson(root, user)["hints"]["0"], 1)
            with self.assertRaises(ValueError):
                advance_lesson(root, user, {"action": "baseline"})
            advance_lesson(root, user, {"action": "predict", "prediction": "未见组合为零；我想查计数。"})
            self.assertEqual(load_lesson(root, "student-b")["stage"], 0)
            baseline = advance_lesson(root, user, {"action": "baseline"})
            self.assertEqual(baseline["text"], FIRST_TEXT)
            self.assertFalse(baseline["baseline"]["trace"]["smoothing"])
            compared = advance_lesson(root, user, {"action": "compare"})
            self.assertEqual(compared["baseline"]["trace"]["text"], compared["comparison"]["trace"]["text"])
            self.assertEqual(compared["baseline"]["trace"]["order"], 2)
            self.assertTrue(compared["comparison"]["trace"]["smoothing"])
            with self.assertRaises(ValueError):
                advance_lesson(root, user, {"action": "evidence", "unseen_index": 4,
                                            "seen_index": 3, "probability": 0.5})
            self.assertEqual(load_lesson(root, user)["stage"], 3)
            probability = 1 / (1647 + compared["baseline"]["trace"]["vocabulary_size"])
            evidence = advance_lesson(root, user, {"action": "evidence", "unseen_index": 4,
                                                  "seen_index": 3, "probability": probability})
            self.assertEqual(evidence["evidence"]["unseen"]["count"], 0)
            self.assertGreater(evidence["evidence"]["seen"]["count"], 0)
            advance_lesson(root, user, {"action": "explain", "unseen": "未见组合从零变成了非零概率。",
                                        "seen": "已见组合也受到新分母影响。", "limit": "单句结果不能证明泛化能力。"})
            with self.assertRaises(ValueError):
                advance_lesson(root, user, {"action": "transfer_predict", "text": "🪐",
                                            "prediction": "可能出现零频。"})
            advance_lesson(root, user, {"action": "transfer_predict", "text": TRANSFER_TEXT,
                                        "prediction": "我预测仍会出现零频。"})
            transferred = advance_lesson(root, user, {"action": "transfer_run"})
            self.assertGreater(transferred["transfer"]["before"]["zero_probability_steps"], 0)
            finished = advance_lesson(root, user, {"action": "finish", "reflection":
                                                 "我只改变了平滑开关。第一句的未见组合从零变为非零；已见组合的概率也变化。第二句再次出现零频。单句不能证明泛化能力。"})
            self.assertEqual(finished["stage"], 8)
            self.assertEqual(load_lesson(root, user)["stage"], 8)

    def test_reset_removes_previous_progress(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            advance_lesson(root, "student", {"action": "predict", "prediction": "我想先看计数。"})
            reset = advance_lesson(root, "student", {"action": "reset"})
            self.assertEqual(reset["stage"], 0)
            self.assertNotIn("prediction", reset)

    def test_lesson_api_requires_login_and_restores_progress(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            store = AuthStore(root / "auth.sqlite3", max_users=2, invite_code="lesson")
            with patch.object(app, "AUTH", store), patch.object(app, "USER_ROOT", root / "users"):
                server = ThreadingHTTPServer(("127.0.0.1", 0), app.Handler)
                thread = threading.Thread(target=server.serve_forever, daemon=True)
                thread.start()
                try:
                    base = f"http://127.0.0.1:{server.server_port}"

                    def request(path, data=None, token=None):
                        headers = {"Content-Type": "application/json"}
                        if token:
                            headers["Cookie"] = f"nlp_session={token}"
                        payload = json.dumps(data).encode() if data is not None else None
                        return urlopen(Request(base + path, data=payload, headers=headers,
                                               method="POST" if data is not None else "GET"), timeout=15)

                    with self.assertRaises(HTTPError) as anonymous:
                        request("/api/lesson/ngram")
                    self.assertEqual(anonymous.exception.code, 401)
                    with request("/api/auth/register", {"username": "student", "password": "password-123",
                                                         "invite_code": "lesson"}) as response:
                        token = response.headers["Set-Cookie"].split(";", 1)[0].split("=", 1)[1]
                    with request("/experiments.html", token=token) as response:
                        self.assertIn(b"experiment-list", response.read())
                    with request("/experiment.html", token=token) as response:
                        self.assertIn(b"ngram-guide.js", response.read())
                    with request("/ngram-guide.html", token=token) as response:
                        self.assertIn(b"experiment-workbench.js", response.read())
                    with request("/api/lesson/ngram", {"action": "predict",
                                                       "prediction": "我想看未见组合的计数。"}, token) as response:
                        self.assertEqual(json.load(response)["stage"], 1)
                    with request("/api/lesson/ngram", token=token) as response:
                        self.assertEqual(json.load(response)["stage"], 1)
                finally:
                    server.shutdown()
                    server.server_close()
                    thread.join(timeout=10)

    def test_agent_feedback_uses_verified_evidence_without_grading(self):
        state = {"stage": 4, "evidence": {"unseen": {"count": 0, "before": 0, "after": 0.001},
                                           "seen": {"count": 3, "before": 0.3, "after": 0.1}}}
        draft = {"unseen": "未见组合获得概率", "seen": "已见组合概率变化", "limit": "单句不证明泛化"}
        provider = Mock(configured=True)
        provider.complete.return_value = {"content": "请指出已见组合的分母如何变化。"}
        with patch.object(app, "PROVIDER", provider), patch.object(app.AUTH, "consume_agent_request"):
            response = app.ngram_lesson_feedback("student", state, draft)
        self.assertIn("分母", response["feedback"])
        prompt = provider.complete.call_args.args[0][1]["content"]
        self.assertIn('"count": 0', prompt)
        self.assertNotIn("correct", response)


if __name__ == "__main__":
    unittest.main()
