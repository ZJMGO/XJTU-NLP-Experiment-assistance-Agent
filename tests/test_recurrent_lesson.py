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
from lab.recurrent_lesson import advance_recurrent_lesson, load_recurrent_lesson


class RecurrentCourseLessonTest(unittest.TestCase):
    def test_two_text_pairs_keep_checkpoint_and_verify_positions(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            user = "student-a"
            self.assertEqual(load_recurrent_lesson(root, user)["stage"], 0)
            with self.assertRaises(ValueError):
                advance_recurrent_lesson(root, user, {"action": "run_rnn"})
            advance_recurrent_lesson(root, user, {"action": "predict",
                                                  "prediction": "我预计改首字后从位置零开始变化，后续状态仍可能不同。"})
            self.assertEqual(load_recurrent_lesson(root, "student-b")["stage"], 0)
            rnn_state = advance_recurrent_lesson(root, user, {"action": "run_rnn"})
            rnn = rnn_state["rnn"]
            self.assertEqual(rnn["changed_index"], 0)
            self.assertEqual(rnn["tokens_before"][1:], rnn["tokens_after"][1:])
            self.assertTrue(all(delta > 0 for delta in rnn["hidden_deltas"]))
            with self.assertRaises(ValueError):
                advance_recurrent_lesson(root, user, {"action": "rnn_evidence", "first_index": 1,
                                                      "last_delta": rnn["hidden_deltas"][-1]})
            advance_recurrent_lesson(root, user, {"action": "rnn_evidence", "first_index": 0,
                                                  "last_delta": rnn["hidden_deltas"][-1]})
            gated = advance_recurrent_lesson(root, user, {"action": "run_gated"})
            lstm, gru = gated["lstm"], gated["gru"]
            self.assertEqual(lstm["changed_index"], 0)
            self.assertEqual(gru["changed_index"], 0)
            with self.assertRaises(ValueError):
                advance_recurrent_lesson(root, user, {"action": "gate_evidence",
                                                      "cell_delta": 999,
                                                      "update_delta": gru["update_gate_deltas"][0]})
            advance_recurrent_lesson(root, user, {"action": "gate_evidence",
                                                  "cell_delta": lstm["cell_deltas"][0],
                                                  "update_delta": gru["update_gate_deltas"][0]})
            advance_recurrent_lesson(root, user, {"action": "explain",
                                                  "observation": "改首字后，三个模型各自的后续状态也发生变化。",
                                                  "mechanism": "递推状态依赖前一状态，所以后续输入相同仍可能出现不同状态。",
                                                  "limit": "三份独立权重的距离大小不能用于直接排名。"})
            advance_recurrent_lesson(root, user, {"action": "transfer_predict",
                                                  "prediction": "把改动移到位置三后，前三处状态应该相同。"})
            moved = advance_recurrent_lesson(root, user, {"action": "transfer_run"})
            for model_id in ("rnn", "lstm", "gru"):
                transfer = moved["transfer"][model_id]
                self.assertEqual(transfer["checkpoint_digest"], moved[model_id]["checkpoint_digest"])
                self.assertEqual(transfer["changed_index"], 3)
                self.assertEqual(transfer["hidden_deltas"][:3], [0.0, 0.0, 0.0])
                self.assertGreater(transfer["hidden_deltas"][3], 0)
            with self.assertRaises(ValueError):
                advance_recurrent_lesson(root, user, {"action": "transfer_evidence", "first_index": 0,
                                                      "rnn_last_delta": moved["transfer"]["rnn"]["hidden_deltas"][-1]})
            advance_recurrent_lesson(root, user, {"action": "transfer_evidence", "first_index": 3,
                                                  "rnn_last_delta": moved["transfer"]["rnn"]["hidden_deltas"][-1]})
            finished = advance_recurrent_lesson(root, user, {"action": "finish",
                "reflection": "主对照改首字时三种模型各自的后续状态都变化；迁移对照只改第四个字时，前三处状态仍相同。LSTM 的细胞状态和 GRU 的更新门也有变化，但这些独立模型的距离不能直接比较优劣。",
                "next_question": "改动与末位置相隔更远时，状态差异怎样变化？",
                "next_change": "只改变被替换字到末位置的间隔。",
                "next_controls": "固定 RNN 权重、词表、句长和未改动的后续输入。",
                "next_measure": "逐位置记录同一模型两句的隐藏状态欧氏距离。"})
            self.assertEqual(finished["stage"], 10)
            self.assertIn("RNN", finished["next_test"]["controls"])
            self.assertEqual(load_recurrent_lesson(root, user)["stage"], 10)

    def test_changed_checkpoint_blocks_transfer(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            user = "student"
            advance_recurrent_lesson(root, user, {"action": "predict", "prediction": "我会观察首个不同位置。"})
            first = advance_recurrent_lesson(root, user, {"action": "run_rnn"})["rnn"]
            advance_recurrent_lesson(root, user, {"action": "rnn_evidence", "first_index": 0,
                                                  "last_delta": first["hidden_deltas"][-1]})
            gated = advance_recurrent_lesson(root, user, {"action": "run_gated"})
            advance_recurrent_lesson(root, user, {"action": "gate_evidence",
                                                  "cell_delta": gated["lstm"]["cell_deltas"][0],
                                                  "update_delta": gated["gru"]["update_gate_deltas"][0]})
            advance_recurrent_lesson(root, user, {"action": "explain",
                                                  "observation": "改动后状态发生变化。",
                                                  "mechanism": "递推会读取前一位置状态。",
                                                  "limit": "不能比较不同模型的性能。"})
            advance_recurrent_lesson(root, user, {"action": "transfer_predict",
                                                  "prediction": "新位置之前状态可能不变。"})
            with patch("lab.recurrent_lesson._digest", return_value="changed-checkpoint"):
                with self.assertRaisesRegex(ValueError, "权重已变化"):
                    advance_recurrent_lesson(root, user, {"action": "transfer_run"})
            self.assertEqual(load_recurrent_lesson(root, user)["stage"], 7)

    def test_page_and_api_require_login(self):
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
                        request("/api/lesson/recurrent")
                    self.assertEqual(anonymous.exception.code, 401)
                    with request("/api/auth/register", {"username": "student", "password": "password-123",
                                                         "invite_code": "lesson"}) as response:
                        token = response.headers["Set-Cookie"].split(";", 1)[0].split("=", 1)[1]
                    with request("/recurrent-experiment.html", token=token) as response:
                        self.assertIn(b"recurrent-experiment.js", response.read())
                    for asset in ("/recurrent-experiment.js", "/recurrent-experiment.css"):
                        with request(asset, token=token) as response:
                            self.assertEqual(response.status, 200)
                    with request("/api/lesson/recurrent", {"action": "predict",
                        "prediction": "我认为状态可能从改动处继续传播。"}, token) as response:
                        self.assertEqual(json.load(response)["stage"], 1)
                    with request("/api/lesson/recurrent", token=token) as response:
                        self.assertEqual(json.load(response)["stage"], 1)
                finally:
                    server.shutdown()
                    server.server_close()
                    thread.join(timeout=10)


if __name__ == "__main__":
    unittest.main()
