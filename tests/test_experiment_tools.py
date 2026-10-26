import json
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from lab.core import load_checkpoint, trace
from lab.auth import AuthStore
from lab.experiment import compare_encoding_positions, compare_padding, inspect_encoder, inspect_encoding
from lab import server as app
from lab.server import Handler


class PaddingEvidenceTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.model, cls.vocab, _ = load_checkpoint()

    def test_evidence_matches_real_trace_for_selected_row(self):
        text = "外观好看但电池不耐用"
        raw = trace(self.model, self.vocab, text)
        evidence = compare_padding(self.model, self.vocab, text, query_index=4, head_index=1)
        first_pad = evidence["input"]["first_pad_index"]
        self.assertEqual(first_pad, 10)
        self.assertEqual(evidence["selection"], {"query_index": 4, "query_token": "但", "head_index": 1})
        self.assertEqual(evidence["evidence_refs"]["mask"]["key_index"], first_pad)
        for branch in ("masked", "unmasked"):
            row = raw[branch]["attention"]["weights"][1][4]
            self.assertAlmostEqual(evidence["attention"][branch]["pad_attention_mass"],
                                   round(sum(row[first_pad:]), 4), places=4)
            self.assertEqual(evidence["attention"][branch]["first_pad_weight"], row[first_pad])
            for label, probability in evidence["prediction"][branch]["probabilities"].items():
                self.assertAlmostEqual(probability, raw[branch]["probabilities"][raw["labels"].index(label)])
        self.assertEqual(evidence["attention"]["masked"]["pad_attention_mass"], 0)
        self.assertGreater(evidence["attention"]["unmasked"]["pad_attention_mass"], 0)
        self.assertNotIn("q", evidence)

    def test_no_padding_is_reported_without_fake_evidence(self):
        evidence = compare_padding(self.model, self.vocab, "很" * 48)
        self.assertEqual(evidence["input"]["pad_token_count"], 0)
        self.assertIsNone(evidence["input"]["first_pad_index"])
        self.assertIsNone(evidence["attention"]["masked"]["first_pad_weight"])
        self.assertEqual(evidence["attention"]["masked"]["pad_attention_mass"], 0)
        self.assertEqual(evidence["attention"]["unmasked"]["pad_attention_mass"], 0)

    def test_invalid_selection_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "查询位置"):
            compare_padding(self.model, self.vocab, "很好", query_index=2)
        with self.assertRaisesRegex(ValueError, "注意力头"):
            compare_padding(self.model, self.vocab, "很好", head_index=2)

    def test_encoding_and_encoder_evidence_match_trace(self):
        text = "这家店很好"
        raw = trace(self.model, self.vocab, text)
        encoding = inspect_encoding(self.model, self.vocab, text, query_index=1)
        self.assertEqual(encoding["selection"]["query_token"], "家")
        self.assertEqual(encoding["selection"]["token_id"], raw["ids"][1])
        self.assertEqual(encoding["vectors"]["combined_sample"], raw["masked"]["embedding"][1][:6])
        self.assertEqual(len(encoding["tokens"]), sum(raw["valid"]))
        encoder = inspect_encoder(self.model, self.vocab, text, query_index=1)
        self.assertEqual(encoder["vectors"]["encoder_sample"], raw["masked"]["encoder_output"][1][:6])
        self.assertEqual(encoder["prediction"]["probabilities"],
                         dict(zip(raw["labels"], raw["masked"]["probabilities"])))
        with self.assertRaisesRegex(ValueError, "查询位置"):
            inspect_encoding(self.model, self.vocab, text, query_index=99)

    def test_encoding_lesson_compares_same_token_at_two_positions(self):
        for phase, token in (("demo", "店"), ("transfer", "好")):
            lesson = compare_encoding_positions(self.model, self.vocab, phase)
            self.assertEqual(lesson["target_token"], token)
            self.assertEqual(lesson["second"]["selection"]["position_id"],
                             lesson["first"]["selection"]["position_id"] + 1)
            self.assertTrue(lesson["comparison"]["same_token_id"])
            self.assertEqual(lesson["comparison"]["token_vector_distance"], 0)
            self.assertGreater(lesson["comparison"]["position_vector_distance"], 0)
            self.assertGreater(lesson["comparison"]["input_vector_distance"], 0)
        with self.assertRaisesRegex(ValueError, "任务阶段"):
            compare_encoding_positions(self.model, self.vocab, "other")


class PaddingEvidenceHttpTest(unittest.TestCase):
    def test_endpoint_and_validation(self):
        with tempfile.TemporaryDirectory() as temp:
            store = AuthStore(Path(temp) / "auth.sqlite3", max_users=2, invite_code="course")
            user = store.register("student1", "password-123", "course")
            _, token = store.login(user["username"], "password-123")
            with patch.object(app, "AUTH", store), patch.object(app, "USER_ROOT", Path(temp) / "users"), \
                 patch.object(app, "USER_LOCKS", {}):
                server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
                thread = threading.Thread(target=server.serve_forever, daemon=True)
                thread.start()
                try:
                    url = f"http://127.0.0.1:{server.server_port}/api/experiment/padding"
                    def post(payload):
                        request = Request(url, data=json.dumps(payload).encode(),
                                          headers={"Content-Type": "application/json", "Cookie": f"nlp_session={token}"}, method="POST")
                        return urlopen(request, timeout=10)
                    with post({"text": "这家店很好", "query_index": 1, "head_index": 0}) as response:
                        result = json.load(response)
                    self.assertEqual(result["selection"]["query_token"], "家")
                    self.assertIn("attention", result)
                    for lesson, expected in (("encoding", "input_encoding"),
                                             ("encoder", "encoder_representation")):
                        lesson_url = url.rsplit("/", 1)[0] + "/" + lesson
                        lesson_request = Request(lesson_url,
                            data=json.dumps({"text": "这家店很好", "query_index": 1}).encode(),
                            headers={"Content-Type": "application/json", "Cookie": f"nlp_session={token}"},
                            method="POST")
                        with urlopen(lesson_request, timeout=10) as response:
                            self.assertEqual(json.load(response)["experiment"], expected)
                    guided_request = Request(url.rsplit("/", 1)[0] + "/encoding/lesson",
                        data=json.dumps({"phase": "demo"}).encode(),
                        headers={"Content-Type": "application/json", "Cookie": f"nlp_session={token}"},
                        method="POST")
                    with urlopen(guided_request, timeout=10) as response:
                        self.assertEqual(json.load(response)["experiment"], "encoding_position_comparison")
                    with self.assertRaises(HTTPError) as error:
                        post({"text": "这家店很好", "query_index": 99})
                    self.assertEqual(error.exception.code, 400)
                finally:
                    server.shutdown()
                    server.server_close()
                    thread.join(timeout=10)


if __name__ == "__main__":
    unittest.main()
