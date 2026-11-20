import unittest

from lab.model_registry import (MODEL_REGISTRY, model_for_api, model_pages,
                                model_static_assets, ready_models)
from lab.trace_contract import enrich_trace


class ArchitectureContractTest(unittest.TestCase):
    def test_registry_covers_current_model_pages_and_apis(self):
        self.assertEqual(len(ready_models()), 14)
        self.assertIn("/rnn.html", model_pages())
        self.assertEqual(model_for_api("/api/ngram/trace"), "ngram")
        self.assertEqual(model_for_api("/api/word2vec/trace"), "word2vec")
        self.assertEqual(model_for_api("/api/embedding/trace"), "embedding")
        self.assertEqual(model_for_api("/api/bert/trace"), "bert")
        self.assertEqual(model_for_api("/api/grammar/trace"), "grammar")
        for model in ("hmm", "text-classifier", "decoder", "pcfg"):
            with self.subTest(model=model):
                self.assertEqual(model_for_api(f"/api/{model}/trace"), model)
                self.assertIn(f"/{model}.html", model_pages())
        self.assertIn("/bert.html", model_pages())
        self.assertEqual({item["id"] for item in ready_models()}, set(MODEL_REGISTRY))

    def test_registry_declares_all_ready_pages_and_assets(self):
        self.assertEqual(model_static_assets(), {
            "/rnn.css", "/rnn.js", "/rnn-lab.css", "/rnn-lab.js", "/lstm.css", "/lstm.js",
            "/gru.css", "/gru.js", "/ngram.css", "/ngram.js", "/bpe.css", "/bpe.js",
            "/word2vec.css", "/word2vec.js", "/embedding.css", "/embedding.js",
            "/bert.css", "/bert.js",
            "/grammar.css", "/grammar.js", "/applied-classification.js", "/applied-generation.js",
        })
        self.assertEqual(model_pages(), {
            "/rnn.html", "/lstm.html", "/gru.html", "/ngram.html", "/bpe.html", "/word2vec.html",
            "/embedding.html", "/bert.html", "/grammar.html", "/hmm.html", "/text-classifier.html",
            "/decoder.html", "/pcfg.html",
        })

    def test_envelope_is_additive_for_recurrent_trace(self):
        result = enrich_trace({
            "text": "甲乙", "tokens": ["甲", "乙"], "ids": [2, 3],
            "truncated": False, "original_tokens": 2, "unknown_tokens": 0,
            "steps": [{"index": 0, "token": "甲"}],
            "labels": ["正向", "中性", "负向"], "logits": [1.0, 0.0, -1.0],
            "probabilities": [0.7, 0.2, 0.1], "hidden_dim": 4,
        }, "rnn")
        self.assertEqual(result["trace_version"], 1)
        self.assertEqual(result["model"]["id"], "rnn")
        self.assertEqual(result["input"]["valid_length"], 2)
        self.assertEqual(result["output"]["prediction"], "正向")
        self.assertEqual(result["hidden_dim"], 4)
        self.assertEqual(result["steps"][0]["token"], "甲")

    def test_envelope_handles_ngram_without_neural_output(self):
        result = enrich_trace({
            "text": "甲", "tokens": ["甲", "<EOS>"], "steps": [],
            "perplexity": 2.0, "scope": "统计证据",
        }, "ngram")
        self.assertEqual(result["model"]["kind"], "statistical")
        self.assertEqual(result["input"]["valid_length"], 2)
        self.assertIsNone(result["output"]["prediction"])
        self.assertEqual(result["scope"], "统计证据")

    def test_envelope_handles_bpe_tokens_and_steps(self):
        result = enrich_trace({
            "text": "甲乙", "tokens": ["甲乙"], "initial_tokens": ["甲", "乙"],
            "steps": [{"index": 0, "tokens": ["甲", "乙"]}],
            "scope": "切分证据",
        }, "bpe")
        self.assertEqual(result["model"]["id"], "bpe")
        self.assertEqual(result["input"]["tokens"], ["甲乙"])
        self.assertEqual(result["input"]["valid_length"], 1)
        self.assertIsNone(result["output"]["prediction"])


if __name__ == "__main__":
    unittest.main()
