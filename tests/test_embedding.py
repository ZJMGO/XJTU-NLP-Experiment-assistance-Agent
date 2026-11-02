import json
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from unittest.mock import patch

import torch

from lab import server as app
from lab.auth import AuthStore, ensure_user_checkpoint
from lab.core import TinyTransformer, tokenize
from lab.embedding import trace_embedding, trace_embedding_checkpoint


def fixture_model(text: str):
    tokens = tokenize(text)
    vocab = {"<PAD>": 0, "<UNK>": 1}
    for token in tokens:
        if token not in vocab:
            vocab[token] = len(vocab)
    torch.manual_seed(31)
    return TinyTransformer(len(vocab)), vocab


class EmbeddingTraceTest(unittest.TestCase):
    def test_returns_real_token_and_position_rows_and_their_sum(self):
        text = "这家店很好"
        model, vocab = fixture_model(text)
        result = trace_embedding(model, vocab, text)

        self.assertEqual(result["tokens"], tokenize(text))
        self.assertEqual(result["ids"], [vocab[token] for token in tokenize(text)])
        self.assertEqual(len(result["token_vectors"]), len(result["tokens"]))
        self.assertEqual(len(result["position_vectors"]), len(result["tokens"]))
        self.assertEqual(result["token_vectors"][0],
                         model.token_embedding.weight[vocab["这"]].detach().round(decimals=4).tolist())
        expected_sum = (model.token_embedding.weight[[vocab[token] for token in tokenize(text)]]
                        + model.position_embedding.weight[:len(tokenize(text))])
        self.assertEqual(result["combined"], expected_sum.detach().round(decimals=4).tolist())

    def test_unknown_token_uses_checkpoint_unk_row(self):
        model, vocab = fixture_model("这家店很好")
        result = trace_embedding(model, vocab, "这家真好")

        self.assertEqual(result["ids"][2], 1)
        self.assertEqual(result["unknown_tokens"], 1)
        self.assertEqual(result["token_vectors"][2],
                         model.token_embedding.weight[1].detach().round(decimals=4).tolist())

    def test_fixed_position_preserves_token_rows_and_changes_only_position_lookup(self):
        text = "这家店"
        model, vocab = fixture_model(text)
        sequence = trace_embedding(model, vocab, text)
        fixed = trace_embedding(model, vocab, text, position_mode="fixed", fixed_position=7)

        self.assertEqual(sequence["positions"], [0, 1, 2])
        self.assertEqual(fixed["positions"], [7, 7, 7])
        self.assertEqual(fixed["position_mode"], "fixed")
        self.assertEqual(fixed["fixed_position"], 7)
        self.assertEqual(fixed["token_vectors"], sequence["token_vectors"])
        self.assertEqual(fixed["position_vectors"],
                         [model.position_embedding.weight[7].detach().round(decimals=4).tolist()] * 3)
        expected = (model.token_embedding.weight[[vocab[token] for token in tokenize(text)]]
                    + model.position_embedding.weight[7])
        self.assertEqual(fixed["combined"], expected.detach().round(decimals=4).tolist())

    def test_fixed_position_requires_a_valid_index_and_known_mode(self):
        model, vocab = fixture_model("这家店")
        for position in (None, True, -1, 48, 1.5):
            with self.subTest(position=position), self.assertRaisesRegex(ValueError, "固定位置"):
                trace_embedding(model, vocab, "这家店", position_mode="fixed", fixed_position=position)
        with self.assertRaisesRegex(ValueError, "position_mode"):
            trace_embedding(model, vocab, "这家店", position_mode="other")

    def test_checkpoint_trace_does_not_construct_a_model_or_change_global_rng(self):
        model, vocab = fixture_model("这家店")
        with tempfile.TemporaryDirectory() as directory:
            checkpoint = Path(directory) / "model.pt"
            torch.save({"state_dict": model.state_dict(), "vocab": vocab,
                        "config": {"init_seed": 2026}}, checkpoint)
            rng_state = torch.random.get_rng_state().clone()
            with patch("lab.embedding.TinyTransformer", side_effect=AssertionError("model construction")):
                result = trace_embedding_checkpoint(checkpoint, "这家店")

        self.assertTrue(torch.equal(rng_state, torch.random.get_rng_state()))
        self.assertEqual(result["tokens"], tokenize("这家店"))
        self.assertEqual(len(result["initialization"]["vectors"]), len(result["tokens"]))

    def test_reconstructs_initial_rows_without_mutating_rng_state(self):
        text = "这家店"
        model, vocab = fixture_model(text)
        rng_state = torch.random.get_rng_state().clone()
        result = trace_embedding(model, vocab, text, 2026)
        self.assertTrue(torch.equal(rng_state, torch.random.get_rng_state()))

        with torch.random.fork_rng(devices=[]):
            torch.manual_seed(2026)
            initial_model = TinyTransformer(len(vocab))
        expected = initial_model.token_embedding.weight[[vocab[token] for token in tokenize(text)]]
        self.assertTrue(result["initialization"]["available"])
        self.assertEqual(result["initialization"]["seed"], 2026)
        self.assertEqual(result["initialization"]["vectors"], expected.round(decimals=4).tolist())

    def test_missing_or_unsupported_seed_is_reported_as_unavailable(self):
        model, vocab = fixture_model("这家店")
        for seed in (None, 2025, True):
            with self.subTest(seed=seed):
                initialization = trace_embedding(model, vocab, "这家店", seed)["initialization"]
                self.assertFalse(initialization["available"])
                self.assertIsNone(initialization["vectors"])
                self.assertIn("不展示", initialization["reason"])

    def test_uses_transformer_input_validation_and_truncation(self):
        model, vocab = fixture_model("甲")
        with self.assertRaisesRegex(ValueError, "包含汉字"):
            trace_embedding(model, vocab, "no hanzi")
        with self.assertRaisesRegex(ValueError, "1–240"):
            trace_embedding(model, vocab, "甲" * 241)

        result = trace_embedding(model, vocab, "甲" * 49)
        self.assertEqual(result["valid_length"], 48)
        self.assertEqual(result["original_tokens"], 49)
        self.assertTrue(result["truncated"])


class EmbeddingEndpointTest(unittest.TestCase):
    def test_endpoint_requires_login_and_reads_users_checkpoint(self):
        text = "这家店很好"
        vocab = {"<PAD>": 0, "<UNK>": 1}
        for token in tokenize(text):
            if token not in vocab:
                vocab[token] = len(vocab)
        model = TinyTransformer(len(vocab))

        with TemporaryDirectory() as temp:
            root = Path(temp)
            store = AuthStore(root / "auth.sqlite3", max_users=1, invite_code="lesson")
            with patch.object(app, "AUTH", store), patch.object(app, "USER_ROOT", root / "users"):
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
                        post("/api/embedding/trace", {"text": text})
                    self.assertEqual(getattr(anonymous.exception, "code", None), 401)

                    with post("/api/auth/register", {"username": "student", "password": "password-123",
                                                       "invite_code": "lesson"}) as response:
                        token = response.headers["Set-Cookie"].split(";", 1)[0].split("=", 1)[1]
                    user = store.current_user(token)
                    checkpoint, _ = ensure_user_checkpoint(user["id"], root / "users")
                    torch.save({"state_dict": model.state_dict(), "vocab": vocab, "history": [],
                                "config": {"init_seed": 2027}}, checkpoint)

                    with post("/api/embedding/trace", {"text": text}, token) as response:
                        result = json.load(response)
                    self.assertEqual(result["trace_version"], 1)
                    self.assertEqual(result["model"]["id"], "embedding")
                    self.assertEqual(result["tokens"], tokenize(text))
                    self.assertTrue(result["initialization"]["available"])
                    self.assertEqual(result["initialization"]["seed"], 2027)
                    self.assertEqual(len(result["combined"]), len(tokenize(text)))

                    with post("/api/embedding/trace", {
                            "text": text, "position_mode": "fixed", "fixed_position": 5,
                    }, token) as response:
                        fixed = json.load(response)
                    self.assertEqual(fixed["positions"], [5] * len(tokenize(text)))
                    self.assertEqual(fixed["position_mode"], "fixed")
                finally:
                    server.shutdown()
                    server.server_close()
                    thread.join(timeout=10)


if __name__ == "__main__":
    unittest.main()
