import json
import threading
import unittest
from collections import Counter
from http.server import ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from unittest.mock import patch

from lab import server as app
from lab.auth import AuthStore
from lab.word2vec_lesson import advance_word2vec_lesson, load_word2vec_lesson


def same_sample(run, preview):
    return next(item for item in run["aligned_samples"]
                if item["sentence_index"] == preview["sentence_index"]
                and item["center_index"] == preview["center_index"])


class Word2VecCourseLessonTest(unittest.TestCase):
    def test_three_windows_keep_conditions_and_verify_evidence(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            user = "student-a"
            initial = load_word2vec_lesson(root, user)
            self.assertEqual(initial["stage"], 0)
            self.assertEqual(load_word2vec_lesson(root, "student-b")["stage"], 0)
            with self.assertRaises(ValueError):
                advance_word2vec_lesson(root, user, {"action": "baseline"})
            advance_word2vec_lesson(root, user, {"action": "predict",
                                                "prediction": "窗口扩大可能增加有效上下文，我要核对同一位置。"})
            baseline = advance_word2vec_lesson(root, user, {"action": "baseline"})
            preview = baseline["preview"]
            first = same_sample(baseline["baseline"], preview)
            self.assertEqual(first["center"], preview["center"])
            center_id = baseline["baseline"]["vocabulary"].index(first["center"])
            with self.assertRaises(ValueError):
                advance_word2vec_lesson(root, user, {"action": "baseline_evidence",
                                                    "center": first["center"], "center_id": center_id,
                                                    "context_count": 0})
            advance_word2vec_lesson(root, user, {"action": "baseline_evidence",
                                                "center": first["center"], "center_id": center_id,
                                                "context_count": len(first["context"])})
            compared = advance_word2vec_lesson(root, user, {"action": "compare"})
            second = same_sample(compared["comparison"], preview)
            self.assertGreater(len(second["context"]), len(first["context"]))
            self.assertEqual(compared["comparison"]["vocabulary_size"], baseline["baseline"]["vocabulary_size"])
            self.assertEqual(compared["comparison"]["epochs"], baseline["baseline"]["epochs"])
            self.assertEqual(compared["comparison"]["learning_rate"], baseline["baseline"]["learning_rate"])
            counts = compared["comparison"]["training_sample_count"]
            with self.assertRaises(ValueError):
                advance_word2vec_lesson(root, user, {"action": "compare_evidence", "added_word": first["context"][0],
                                                    "cbow_count": counts["cbow"], "skipgram_count": counts["skipgram"]})
            added = list((Counter(second["context"]) - Counter(first["context"])).elements())
            advance_word2vec_lesson(root, user, {"action": "compare_evidence", "added_word": added[0],
                                                "cbow_count": counts["cbow"], "skipgram_count": counts["skipgram"]})
            advance_word2vec_lesson(root, user, {"action": "explain",
                                                "sample_change": "同一中心位置新增一个有效上下文。",
                                                "training_unit": "CBOW 一个中心位置一条，Skip-gram 每个上下文一条。",
                                                "limit": "样本数不能证明语义质量更好。"})
            advance_word2vec_lesson(root, user, {"action": "transfer_predict",
                                                "prediction": "我预测窗口继续增加会引入新的有效上下文词。"})
            transferred = advance_word2vec_lesson(root, user, {"action": "transfer_run"})
            third = same_sample(transferred["transfer"], preview)
            added_again = list((Counter(third["context"]) - Counter(second["context"])).elements())
            self.assertTrue(added_again)
            self.assertGreaterEqual(transferred["transfer"]["training_sample_count"]["skipgram"], counts["skipgram"])
            with self.assertRaises(ValueError):
                advance_word2vec_lesson(root, user, {"action": "finish", "transfer_word": "不存在",
                    "reflection": "我检查了同一中心位置在三档窗口下的有效上下文，并核对全语料样本数，但不能由此证明模型质量。"})
            with self.assertRaisesRegex(ValueError, "下一次研究问题"):
                advance_word2vec_lesson(root, user, {"action": "finish", "transfer_word": added_again[0],
                    "reflection": "我检查了同一中心位置在三档窗口下的有效上下文，并核对全语料样本数，但不能由此证明模型质量。"})
            finished = advance_word2vec_lesson(root, user, {"action": "finish", "transfer_word": added_again[0],
                "reflection": "我先预测窗口扩大可能增加上下文。实际在同一位置，窗口 ±1、±2、±3 逐次加入有效词；全语料 Skip-gram 样本数也增加。CBOW 与 Skip-gram 的样本单位不同，这些计数不能证明词向量语义质量。",
                "next_question": "窗口变化是否影响保留词的语义近邻质量？",
                "next_change": "只把窗口半径从一改为二。",
                "next_controls": "固定语料、词表、训练目标、轮数和随机种子。",
                "next_measure": "用独立词对相似度标注计算相关性，并查看每组近邻词。"})
            self.assertEqual(finished["stage"], 9)
            self.assertIn("独立词对", finished["next_test"]["measure"])
            self.assertEqual(load_word2vec_lesson(root, user)["stage"], 9)
            self.assertEqual(load_word2vec_lesson(root, "student-b")["stage"], 0)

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
                        request("/api/lesson/word2vec")
                    self.assertEqual(anonymous.exception.code, 401)
                    with request("/api/auth/register", {"username": "student", "password": "password-123",
                                                         "invite_code": "lesson"}) as response:
                        token = response.headers["Set-Cookie"].split(";", 1)[0].split("=", 1)[1]
                    with request("/word2vec-experiment.html", token=token) as response:
                        self.assertIn(b"word2vec-experiment.js", response.read())
                    for asset in ("/word2vec-experiment.js", "/word2vec-experiment.css"):
                        with request(asset, token=token) as response:
                            self.assertEqual(response.status, 200)
                    with request("/api/lesson/word2vec", {"action": "predict",
                        "prediction": "我想核对窗口扩大后新增哪些有效上下文。"}, token) as response:
                        self.assertEqual(json.load(response)["stage"], 1)
                    with request("/api/lesson/word2vec", token=token) as response:
                        self.assertEqual(json.load(response)["stage"], 1)
                finally:
                    server.shutdown()
                    server.server_close()
                    thread.join(timeout=10)


if __name__ == "__main__":
    unittest.main()
