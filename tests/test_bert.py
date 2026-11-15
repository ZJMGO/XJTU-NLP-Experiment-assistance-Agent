import json
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from types import SimpleNamespace
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from unittest.mock import Mock, call, patch

import torch
from torch import nn

from lab import bert, server as app
from lab.auth import AuthStore
from lab.trace_contract import enrich_trace


class BertLoadingTest(unittest.TestCase):
    def setUp(self):
        self.tokenizer = Mock()
        self.model = Mock()
        self.auto_tokenizer = Mock()
        self.auto_model = Mock()
        self.auto_tokenizer.from_pretrained.return_value = self.tokenizer
        self.auto_model.from_pretrained.return_value = self.model
        runtime = SimpleNamespace(AutoTokenizer=self.auto_tokenizer,
                                  AutoModelForMaskedLM=self.auto_model)
        patches = (
            patch.dict("sys.modules", {"transformers": runtime}),
            patch.object(bert, "_MODEL", None),
            patch.object(bert, "_TOKENIZER", None),
        )
        for item in patches:
            item.start()
            self.addCleanup(item.stop)

    def test_complete_cache_loads_without_network_and_is_reused(self):
        result = bert.load_bert()
        self.assertEqual(result, (self.model, self.tokenizer))
        self.auto_tokenizer.from_pretrained.assert_called_once_with(
            bert.MODEL_ID, local_files_only=True)
        self.auto_model.from_pretrained.assert_called_once_with(
            bert.MODEL_ID, use_safetensors=True, attn_implementation="eager",
            local_files_only=True)
        self.model.to.assert_called_once_with("cpu")
        self.model.eval.assert_called_once_with()
        self.assertEqual(bert.load_bert(), result)
        self.assertEqual(self.auto_model.from_pretrained.call_count, 1)

    def test_missing_tokenizer_retries_with_downloads_enabled(self):
        self.auto_tokenizer.from_pretrained.side_effect = [
            OSError("tokenizer is not cached"), self.tokenizer,
        ]
        self.assertEqual(bert.load_bert(), (self.model, self.tokenizer))
        self.assertEqual(self.auto_tokenizer.from_pretrained.call_args_list, [
            call(bert.MODEL_ID, local_files_only=True),
            call(bert.MODEL_ID, local_files_only=False),
        ])
        self.auto_model.from_pretrained.assert_called_once_with(
            bert.MODEL_ID, use_safetensors=True, attn_implementation="eager",
            local_files_only=False)

    def test_incomplete_model_cache_reloads_both_components_with_downloads(self):
        self.auto_model.from_pretrained.side_effect = [
            OSError("weights are not cached"), self.model,
        ]
        self.assertEqual(bert.load_bert(), (self.model, self.tokenizer))
        self.assertEqual(self.auto_tokenizer.from_pretrained.call_args_list, [
            call(bert.MODEL_ID, local_files_only=True),
            call(bert.MODEL_ID, local_files_only=False),
        ])
        self.assertEqual(self.auto_model.from_pretrained.call_args_list, [
            call(bert.MODEL_ID, use_safetensors=True, attn_implementation="eager",
                 local_files_only=True),
            call(bert.MODEL_ID, use_safetensors=True, attn_implementation="eager",
                 local_files_only=False),
        ])

    def test_failed_download_reports_unavailable_without_caching_partial_load(self):
        error = OSError("checkpoint unavailable")
        self.auto_model.from_pretrained.side_effect = error
        with self.assertRaises(bert.BertUnavailable) as failure:
            bert.load_bert()
        self.assertIs(failure.exception.__cause__, error)
        self.assertIsNone(bert._MODEL)
        self.assertIsNone(bert._TOKENIZER)
        self.model.to.assert_not_called()

    def test_runtime_error_does_not_trigger_an_unrelated_download(self):
        error = ValueError("invalid model configuration")
        self.auto_model.from_pretrained.side_effect = error
        with self.assertRaises(bert.BertUnavailable) as failure:
            bert.load_bert()
        self.assertIs(failure.exception.__cause__, error)
        self.auto_model.from_pretrained.assert_called_once_with(
            bert.MODEL_ID, use_safetensors=True, attn_implementation="eager",
            local_files_only=True)
        self.assertIsNone(bert._MODEL)
        self.assertIsNone(bert._TOKENIZER)


class FakeTokenizer:
    mask_token_id = 103

    def __init__(self):
        self._token_ids = {}
        self._id_tokens = {}

    def __call__(self, text, **_kwargs):
        pieces = []
        remainder = text
        while "[MASK]" in remainder:
            before, remainder = remainder.split("[MASK]", 1)
            pieces.extend(before)
            pieces.append("[MASK]")
        pieces.extend(remainder)
        tokens = ["[CLS]", *pieces, "[SEP]"]
        ids = [101]
        for token in pieces:
            if token == "[MASK]":
                ids.append(self.mask_token_id)
            else:
                ids.append(self._token_ids.setdefault(token, 104 + len(self._token_ids)))
                self._id_tokens[ids[-1]] = token
        ids.append(102)
        return {
            "input_ids": torch.tensor([ids], dtype=torch.long),
            "attention_mask": torch.ones((1, len(ids)), dtype=torch.long),
            "token_type_ids": torch.zeros((1, len(ids)), dtype=torch.long),
        }

    def convert_ids_to_tokens(self, ids):
        special = {101: "[CLS]", 102: "[SEP]", 103: "[MASK]"}
        return [special.get(value, self._id_tokens.get(value, "[UNK]")) for value in ids]


class FakeEmbeddings(nn.Module):
    def __init__(self):
        super().__init__()
        self.word_embeddings = nn.Embedding(128, 24)
        self.position_embeddings = nn.Embedding(bert.MAX_LENGTH, 24)
        self.token_type_embeddings = nn.Embedding(2, 24)
        self.register_buffer("position_ids", torch.arange(bert.MAX_LENGTH).expand((1, -1)))


class FakeBert(nn.Module):
    def __init__(self):
        super().__init__()
        self.embeddings = FakeEmbeddings()


class FakeMaskedLM(nn.Module):
    def __init__(self):
        super().__init__()
        torch.manual_seed(42)
        self.bert = FakeBert()
        self.output = nn.Linear(24, 128)
        self.forward_calls = 0

    def forward(self, input_ids, token_type_ids, attention_mask, output_hidden_states,
                output_attentions, return_dict):
        self.forward_calls += 1
        positions = self.bert.embeddings.position_ids[:, :input_ids.shape[1]]
        initial = (self.bert.embeddings.word_embeddings(input_ids)
                   + self.bert.embeddings.position_embeddings(positions)
                   + self.bert.embeddings.token_type_embeddings(token_type_ids))
        hidden_states = tuple(initial + layer / 100 for layer in range(13))
        sequence_length = input_ids.shape[1]
        weights = torch.arange(1, sequence_length + 1, dtype=torch.float32)
        weights /= weights.sum()
        attentions = tuple(torch.stack([
            weights.roll(layer + head).repeat(sequence_length, 1)
            for head in range(12)
        ]).unsqueeze(0) for layer in range(12))
        return SimpleNamespace(
            hidden_states=hidden_states,
            attentions=attentions,
            logits=self.output(hidden_states[-1]),
        )


class BertTraceTest(unittest.TestCase):
    def setUp(self):
        torch.manual_seed(7)
        self.model = FakeMaskedLM()
        self.tokenizer = FakeTokenizer()

    def test_returns_token_embedding_attention_hidden_states_and_predictions(self):
        result = bert.trace_bert("我很[MASK]好", layer=4, head=3,
                                 model=self.model, tokenizer=self.tokenizer)

        self.assertEqual(result["tokens"], ["[CLS]", "我", "很", "[MASK]", "好", "[SEP]"])
        self.assertEqual(result["mask_index"], 3)
        self.assertEqual(result["selected_layer"], 4)
        self.assertEqual(result["selected_head"], 3)
        self.assertEqual(len(result["embedding"]["word"]), bert.VECTOR_SAMPLE)
        self.assertEqual(len(result["hidden_by_layer"]), 13)
        self.assertEqual(len(result["attention"]), len(result["tokens"]))
        self.assertEqual(len(result["attention"][0]), len(result["tokens"]))
        self.assertEqual(len(result["masked_predictions"]), bert.TOP_K)
        self.assertEqual(result["model"]["id"], bert.MODEL_ID)

        combined = result["embedding"]["combined"]
        expected = [round(sum(result["embedding"][key][index] for key in
                              ("word", "position", "token_type")), 4)
                    for index in range(bert.VECTOR_SAMPLE)]
        for actual_value, expected_value in zip(combined, expected):
            self.assertAlmostEqual(actual_value, expected_value, places=3)

    def test_requested_candidate_has_exact_probability_even_outside_top_k(self):
        result = bert.trace_bert("我很[MASK]好", model=self.model,
                                 tokenizer=self.tokenizer, candidate_ids=[127])
        self.assertNotIn(127, [item["id"] for item in result["masked_predictions"]])
        candidate = result["candidate_probabilities"][0]
        self.assertEqual(candidate["id"], 127)
        self.assertGreater(candidate["probability"], 0)
        self.assertLess(candidate["probability"], 1)
        encoded = self.tokenizer("我很[MASK]好")
        output = self.model(input_ids=encoded["input_ids"],
                            token_type_ids=encoded["token_type_ids"],
                            attention_mask=encoded["attention_mask"],
                            output_hidden_states=True, output_attentions=True, return_dict=True)
        expected = torch.softmax(output.logits[0, result["mask_index"]].float(), dim=-1)[127].item()
        self.assertAlmostEqual(candidate["probability"], expected, places=7)
        with self.assertRaisesRegex(ValueError, "词表 ID"):
            bert.trace_bert("我很[MASK]好", model=self.model,
                            tokenizer=self.tokenizer, candidate_ids=[128])

    def test_accepts_maximum_sequence_length_and_rejects_longer_tokenized_input(self):
        accepted = bert.trace_bert("甲" * 45 + "[MASK]", model=self.model,
                                   tokenizer=self.tokenizer)
        self.assertEqual(len(accepted["tokens"]), bert.MAX_TOKENS)

        with self.assertRaisesRegex(ValueError, "最多 48 个 token"):
            bert.trace_bert("甲" * 46 + "[MASK]", model=self.model,
                            tokenizer=self.tokenizer)

    def test_validates_mask_layer_and_head_before_loading(self):
        invalid = (
            {"text": "没有遮盖"},
            {"text": "[MASK] 和 [MASK]"},
            {"text": "[MASK]", "layer": 0},
            {"text": "[MASK]", "layer": True},
            {"text": "[MASK]", "head": 12},
            {"text": "[MASK]", "head": False},
        )
        with patch.object(bert, "load_bert", side_effect=AssertionError("must validate first")):
            for options in invalid:
                with self.subTest(options=options), self.assertRaises(ValueError):
                    bert.trace_bert(**options)


class BertInferenceCacheTest(unittest.TestCase):
    def setUp(self):
        self.model = FakeMaskedLM()
        self.tokenizer = FakeTokenizer()
        with bert._MODEL_LOCK:
            bert._TRACE_CACHE.clear()
        self.addCleanup(bert._TRACE_CACHE.clear)
        loader = patch.object(bert, "load_bert", return_value=(self.model, self.tokenizer))
        loader.start()
        self.addCleanup(loader.stop)

    def test_layer_and_head_switches_reuse_inference_with_correct_attention(self):
        first = bert.trace_bert("我很[MASK]好", layer=1, head=0)
        selected = bert.trace_bert("我很[MASK]好", layer=4, head=2)

        self.assertEqual(self.model.forward_calls, 1)
        self.assertEqual(selected["selected_layer"], 4)
        self.assertEqual(selected["selected_head"], 2)
        self.assertEqual(selected["masked_predictions"], first["masked_predictions"])
        self.assertEqual(selected["hidden_by_layer"], first["hidden_by_layer"])
        expected = [round(value, 4) for value in (torch.arange(1, 7) / 21).roll(5).tolist()]
        self.assertEqual(selected["attention"][0], expected)
        self.assertNotEqual(selected["attention"], first["attention"])

    def test_response_mutation_and_envelope_do_not_change_cached_evidence(self):
        response = bert.trace_bert("我[MASK]好", layer=2, head=1)
        original_word = list(response["embedding"]["word"])
        original_attention = [list(row) for row in response["attention"]]
        enrich_trace(response, "bert")
        self.assertEqual(response["model"]["id"], "bert")
        self.assertEqual(response["model"]["checkpoint"], bert.MODEL_ID)
        response["tokens"][1] = "changed"
        response["embedding"]["word"][0] = 999
        response["attention"][0][0] = 999

        repeated = bert.trace_bert("我[MASK]好", layer=2, head=1)
        self.assertEqual(self.model.forward_calls, 1)
        self.assertEqual(repeated["model"]["id"], bert.MODEL_ID)
        self.assertNotIn("trace_version", repeated)
        self.assertEqual(repeated["tokens"][1], "我")
        self.assertEqual(repeated["embedding"]["word"], original_word)
        self.assertEqual(repeated["attention"], original_attention)

    def test_different_texts_use_bounded_least_recently_used_cache(self):
        bert.trace_bert("甲[MASK]")
        bert.trace_bert("乙[MASK]")
        bert.trace_bert("甲[MASK]")  # Refresh A so B is the next eviction.
        self.assertEqual(self.model.forward_calls, 2)
        bert.trace_bert("丙[MASK]")
        self.assertEqual(len(bert._TRACE_CACHE), 2)
        bert.trace_bert("甲[MASK]")
        self.assertEqual(self.model.forward_calls, 3)
        bert.trace_bert("乙[MASK]")
        self.assertEqual(self.model.forward_calls, 4)
        self.assertEqual(len(bert._TRACE_CACHE), 2)

    def test_explicitly_injected_models_bypass_shared_cache(self):
        for _ in range(2):
            bert.trace_bert("我[MASK]好", model=self.model, tokenizer=self.tokenizer)
        self.assertEqual(self.model.forward_calls, 2)
        self.assertFalse(bert._TRACE_CACHE)


class BertEndpointTest(unittest.TestCase):
    def test_trace_requires_login_enriches_trace_and_maps_missing_model_to_503(self):
        mock_result = {
            "text": "我[MASK]好",
            "tokens": ["[CLS]", "我", "[MASK]", "好", "[SEP]"],
            "ids": [101, 104, 103, 105, 102],
            "mask_index": 2,
            "masked_predictions": [{"token": "很", "id": 106, "probability": 0.7}],
            "steps": [],
        }
        with tempfile.TemporaryDirectory() as temp:
            store = AuthStore(Path(temp) / "auth.sqlite3",
                              max_users=1, invite_code="lesson")
            with patch.object(app, "AUTH", store), patch.object(
                app, "trace_bert", return_value=mock_result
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

                    with self.assertRaises(HTTPError) as anonymous:
                        post("/api/bert/trace", {"text": "我[MASK]好"})
                    self.assertEqual(anonymous.exception.code, 401)

                    with post("/api/auth/register", {
                        "username": "student", "password": "password-123",
                        "invite_code": "lesson",
                    }) as response:
                        token = response.headers["Set-Cookie"].split(";", 1)[0].split("=", 1)[1]

                    body = {"text": "我[MASK]好", "layer": 8, "head": 4}
                    with post("/api/bert/trace", body, token) as response:
                        result = json.load(response)
                    trace.assert_called_once_with("我[MASK]好", 8, 4, candidate_ids=None)
                    trace.reset_mock()
                    with post("/api/bert/trace", {**body, "candidate_ids": [106]}, token) as response:
                        self.assertEqual(response.status, 200)
                    trace.assert_called_once_with("我[MASK]好", 8, 4, candidate_ids=[106])
                    trace.reset_mock()
                    self.assertEqual(result["trace_version"], 1)
                    self.assertEqual(result["model"]["id"], "bert")
                    self.assertEqual(result["input"]["tokens"], mock_result["tokens"])
                    self.assertIsNone(result["output"]["prediction"])

                    trace.side_effect = bert.BertUnavailable("请安装 BERT 依赖")
                    with self.assertRaises(HTTPError) as unavailable:
                        post("/api/bert/trace", body, token)
                    self.assertEqual(unavailable.exception.code, 503)
                    self.assertIn("BERT 依赖", json.load(unavailable.exception)["error"])

                    trace.side_effect = ValueError("文本中必须恰好包含一个 [MASK]")
                    with self.assertRaises(HTTPError) as invalid:
                        post("/api/bert/trace", {"text": "没有遮盖"}, token)
                    self.assertEqual(invalid.exception.code, 400)
                    self.assertIn("[MASK]", json.load(invalid.exception)["error"])
                finally:
                    server.shutdown()
                    server.server_close()
                    thread.join(timeout=10)


if __name__ == "__main__":
    unittest.main()
