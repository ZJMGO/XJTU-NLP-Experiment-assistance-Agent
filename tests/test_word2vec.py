import json
import threading
import tempfile
import urllib.error
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch
from urllib.request import Request, urlopen

from lab import word2vec
from lab import server as app
from lab.auth import AuthStore


SENTENCES = (
    ("自然", "语言", "模型"),
    ("语言", "处理", "模型"),
    ("自然", "语言", "处理"),
    ("机器", "学习", "模型"),
    ("机器", "学习", "数据"),
    ("数据", "模型", "训练"),
)


class Word2VecTraceTest(unittest.TestCase):
    def test_cbow_and_skipgram_use_the_same_word_level_contexts(self):
        with patch.object(word2vec, "load_training_sentences", return_value=SENTENCES):
            result = word2vec.trace_word2vec(window=1, epochs=3, target_word="模型")
            repeated = word2vec.trace_word2vec(window=1, epochs=3, target_word="模型")
        vocabulary = result["vocabulary"]
        cbow, skipgram = word2vec._make_examples(SENTENCES, vocabulary, 1)
        self.assertEqual(result["training_sample_count"]["cbow"], len(cbow))
        self.assertEqual(result["training_sample_count"]["skipgram"], len(skipgram))
        self.assertGreater(len(skipgram), len(cbow))
        first_cbow = result["training_samples"]["cbow"][0]
        self.assertEqual(first_cbow["context"], ["语言"])
        self.assertEqual(first_cbow["target"], "自然")
        paired_skipgrams = [sample for sample in result["training_samples"]["skipgram"]
                            if (sample["sentence_index"], sample["center_index"])
                            == (first_cbow["sentence_index"], first_cbow["center_index"])]
        self.assertEqual([sample["context"] for sample in paired_skipgrams], ["语言"])
        self.assertEqual([sample["center"] for sample in paired_skipgrams], ["自然"])
        aligned = result["aligned_samples"][0]
        self.assertEqual(aligned["center"], "自然")
        self.assertEqual(aligned["context"], ["语言"])
        self.assertEqual(aligned["cbow_target"], "自然")
        self.assertEqual(aligned["skipgram_contexts"], ["语言"])
        self.assertEqual(result["window"], 1)
        self.assertEqual(result["loss_history"], repeated["loss_history"])
        self.assertEqual(result["nearest_neighbors"], repeated["nearest_neighbors"])

    def test_filtered_rare_tokens_do_not_shrink_context_distance(self):
        cbow, skipgram = word2vec._make_examples((("甲", "rare", "乙"),), ["甲", "乙"], 1)
        self.assertEqual(cbow, [])
        self.assertEqual(skipgram, [])

    def test_loss_history_and_neighbors_have_expected_shapes(self):
        with patch.object(word2vec, "load_training_sentences", return_value=SENTENCES):
            result = word2vec.trace_word2vec(window=2, epochs=4, target_word="语言")
        self.assertEqual(result["corpus"]["token_count"], sum(map(len, SENTENCES)))
        self.assertIn("CCSD", result["corpus"]["source"])
        for objective in ("cbow", "skipgram"):
            losses = result["loss_history"][objective]
            neighbors = result["nearest_neighbors"][objective]
            self.assertEqual(len(losses), 4)
            self.assertTrue(all(value > 0 for value in losses))
            self.assertTrue(all(-1 <= item["similarity"] <= 1 for item in neighbors))
            self.assertNotIn("语言", [item["word"] for item in neighbors])

    def test_ccsd_sample_is_seeded_and_balanced(self):
        rows = [{"text": f"情感{label} 评论 {index}", "label": label}
                for label in range(3) for index in range(4)]
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "reviews.jsonl"
            path.write_text("\n".join(json.dumps(row, ensure_ascii=False) for row in rows),
                            encoding="utf-8")
            with patch.object(word2vec, "DATA", path), \
                    patch.object(word2vec, "SENTENCES_PER_LABEL", 2), \
                    patch.object(word2vec, "segment_text", side_effect=lambda text: text.split()):
                word2vec.load_training_sentences.cache_clear()
                first = word2vec.load_training_sentences()
                second = word2vec.load_training_sentences()
                self.assertEqual(first, second)
                self.assertEqual(len(first), 6)
            word2vec.load_training_sentences.cache_clear()

    def test_rejects_invalid_options_and_missing_jieba(self):
        for kwargs in (
            {"window": 0},
            {"window": True},
            {"epochs": 0},
            {"epochs": 41},
            {"learning_rate": 0},
            {"learning_rate": float("nan")},
        ):
            with self.subTest(kwargs=kwargs), self.assertRaises(ValueError):
                word2vec.trace_word2vec(**kwargs)
        with patch.object(word2vec, "jieba", None), self.assertRaisesRegex(RuntimeError, "jieba"):
            word2vec.segment_text("自然语言处理")


class Word2VecEndpointTest(unittest.TestCase):
    def test_trace_requires_login_and_returns_shared_envelope(self):
        with tempfile.TemporaryDirectory() as temp:
            store = AuthStore(Path(temp) / "auth.sqlite3", max_users=1, invite_code="lesson")
            mock_result = {
                "tokens": ["模型", "语言"],
                "vocabulary": ["模型", "语言"],
                "loss_history": {"cbow": [1.2], "skipgram": [1.3]},
                "steps": [],
            }
            with patch.object(app, "AUTH", store), patch.object(
                app, "trace_word2vec", return_value=mock_result
            ) as trace:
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

                    with self.assertRaises(urllib.error.HTTPError) as anonymous:
                        post("/api/word2vec/trace", {"window": 3})
                    self.assertEqual(anonymous.exception.code, 401)
                    with post("/api/auth/register", {"username": "student",
                                                     "password": "password-123",
                                                     "invite_code": "lesson"}) as response:
                        token = response.headers["Set-Cookie"].split(";", 1)[0].split("=", 1)[1]
                    request_body = {"window": 3, "epochs": 5, "learning_rate": 0.2,
                                    "target_word": "模型"}
                    with post("/api/word2vec/trace", request_body, token) as response:
                        result = json.load(response)

                    trace.assert_called_once_with(window=3, epochs=5, learning_rate=0.2,
                                                  target_word="模型")
                    self.assertEqual(result["trace_version"], 1)
                    self.assertEqual(result["model"]["id"], "word2vec")
                    self.assertEqual(result["input"]["tokens"], ["模型", "语言"])
                    self.assertEqual(result["loss_history"]["cbow"], [1.2])
                finally:
                    server.shutdown()
                    server.server_close()
                    thread.join(timeout=10)


if __name__ == "__main__":
    unittest.main()
