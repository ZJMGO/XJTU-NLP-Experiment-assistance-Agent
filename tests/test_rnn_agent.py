import copy
import json
import math
import threading
import unittest

import torch

from lab.agent import AgentProviderError, AgentUnavailable, RNNExperimentAgent
from lab.rnn import TinyRNN, trace_rnn


class FakeClient:
    configured = True

    def __init__(self, replies):
        self.replies = iter(replies)
        self.requests = []

    def complete(self, messages, tools):
        self.requests.append((copy.deepcopy(messages), tools))
        return next(self.replies)


def tool_reply(name, arguments):
    return {"role": "assistant", "content": None, "tool_calls": [{
        "id": "rnn-tool", "type": "function",
        "function": {"name": name, "arguments": json.dumps(arguments)},
    }]}


class RNNEvidenceTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.vocab = {"<PAD>": 0, "<UNK>": 1, **{c: i + 2 for i, c in enumerate("这家店很好差")}}
        with torch.random.fork_rng():
            torch.manual_seed(17)
            cls.model = TinyRNN(len(cls.vocab))

    def run_trace(self, text):
        result = trace_rnn(self.model, self.vocab, text)
        result["run"] = {"id": "rnn-17", "source": "test"}
        return result

    def agent(self, client=None, **kwargs):
        return RNNExperimentAgent(self.run_trace, client=client, **kwargs)

    def test_evidence_uses_real_state_update_and_final_valid_readout(self):
        raw = self.run_trace("这家店很好")
        result = self.agent().inspect_step("这家店很好", 1)
        vectors = result["vectors"]
        self.assertEqual(vectors["previous_hidden"], raw["steps"][0]["hidden"])
        self.assertEqual(vectors["hidden"], raw["steps"][1]["hidden"])
        self.assertAlmostEqual(vectors["hidden_norm"], math.sqrt(sum(v * v for v in vectors["hidden"])), places=4)
        for observed, linear in zip(vectors["hidden"], vectors["preactivation"]):
            self.assertAlmostEqual(observed, math.tanh(linear), delta=0.0002)
        self.assertEqual(result["selection"]["step_number"], 2)
        self.assertFalse(result["selection"]["is_classifier_readout"])
        self.assertEqual(result["prediction"]["readout_index"], 4)
        self.assertEqual(list(result["prediction"]["probabilities"].values()), raw["probabilities"])
        self.assertEqual(result["input"]["text"], "这家店很好")
        self.assertEqual(result["model"]["id"], "rnn")
        self.assertEqual(result["run"]["id"], "rnn-17")

    def test_evidence_is_available_without_provider(self):
        class Missing:
            configured = False
        agent = self.agent(Missing())
        first = agent.inspect_step("这家店很好", 0)
        self.assertTrue(all(value == 0 for value in first["vectors"]["previous_hidden"]))
        self.assertTrue(agent.inspect_step("这家店很好", 4)["selection"]["is_classifier_readout"])
        with self.assertRaises(AgentUnavailable):
            agent.ask("隐藏状态是什么？", "这家店很好")

    def test_same_prefix_comparison_preserves_earlier_state(self):
        result = self.agent().compare_inputs("这家店很好", "这家店很差", 2)
        self.assertEqual(result["comparison"]["embedding_distance"], 0)
        self.assertEqual(result["comparison"]["previous_hidden_distance"], 0)
        self.assertEqual(result["comparison"]["hidden_distance"], 0)
        first = result["first"]["prediction"]["probabilities"]
        second = result["second"]["prediction"]["probabilities"]
        for label, delta in result["comparison"]["probability_delta_second_minus_first"].items():
            self.assertAlmostEqual(delta, second[label] - first[label], places=4)

    def test_comparison_rejects_changed_checkpoint(self):
        counter = 0
        def changing_trace(text):
            nonlocal counter
            counter += 1
            result = self.run_trace(text)
            result["run"]["id"] = str(counter)
            return result
        agent = RNNExperimentAgent(changing_trace)
        with self.assertRaisesRegex(ValueError, "版本发生变化"):
            agent.compare_inputs("这家店很好", "这家店很差")

    def test_invalid_selection_and_transformer_lesson_are_rejected(self):
        for index in (True, -1, 1.0, 5):
            with self.subTest(index=index), self.assertRaises(ValueError):
                self.agent().inspect_step("这家店很好", index)
        with self.assertRaisesRegex(ValueError, "RNN 实验主题"):
            self.agent().inspect_step("这家店很好", lesson="padding")

    def test_agent_reads_real_step_and_offers_only_rnn_tools(self):
        client = FakeClient([
            tool_reply("inspect_rnn_step", {"query_index": 2}),
            {"role": "assistant", "content": "先比较第 3 步的旧状态和新状态，再解释你看到的变化。"},
        ])
        result = self.agent(client).ask("状态如何更新？", "这家店很好", 1)
        tool_names = {tool["function"]["name"] for tool in client.requests[0][1]}
        self.assertEqual(tool_names, {"inspect_rnn_step", "compare_rnn_inputs", "inspect_rnn_training"})
        self.assertEqual(result["evidence"][-1]["result"]["selection"]["query_token"], "店")
        context = json.loads(client.requests[0][0][-1]["content"])
        self.assertEqual(context["verified_current_evidence"]["vectors"]["hidden"], self.run_trace("这家店很好")["steps"][1]["hidden"])
        self.assertEqual(json.loads(client.requests[1][0][-1]["content"])["selection"]["query_index"], 2)

    def test_agent_refuses_transformer_tool_and_boolean_index(self):
        for name, arguments in [("compare_padding", {}), ("inspect_rnn_step", {"query_index": True})]:
            with self.subTest(name=name):
                client = FakeClient([tool_reply(name, arguments), {"role": "assistant", "content": "请核对 RNN 的有效词元位置。"}])
                result = self.agent(client).ask("看看状态", "这家店很好", 1)
                self.assertEqual(len(result["evidence"]), 1)
                self.assertIn("error", json.loads(client.requests[1][0][-1]["content"]))

    def test_agent_fetches_actual_training_records(self):
        records = {"model": "rnn", "run": {"id": "rnn-17"}, "history": [{"epoch": 1, "train_loss": 1.1, "valid_accuracy": 0.4}]}
        client = FakeClient([
            tool_reply("inspect_rnn_training", {}),
            {"role": "assistant", "content": "第 1 轮验证准确率为 40%，你预期它与训练损失如何变化？"},
        ])
        calls = []
        agent = self.agent(client, training_history=lambda: calls.append(True) or records)
        result = agent.ask("现在训练得怎样？", "这家店很好", lesson="training")
        self.assertEqual(calls, [True])
        self.assertEqual(result["evidence"][-1]["result"], records)

    def test_session_resets_when_model_version_changes(self):
        run = {"id": "a"}
        def traced(text):
            result = self.run_trace(text)
            result["run"] = dict(run)
            return result
        client = FakeClient([{"role": "assistant", "content": "先看这次状态。"}] * 3)
        agent = RNNExperimentAgent(traced, client=client)
        first = agent.ask("看看状态", "这家店很好")
        second = agent.ask("再看看", "这家店很好", session_id=first["session_id"])
        self.assertEqual(first["session_id"], second["session_id"])
        run["id"] = "b"
        third = agent.ask("再看看", "这家店很好", session_id=second["session_id"])
        self.assertNotEqual(second["session_id"], third["session_id"])
        self.assertEqual(len(client.requests[-1][0]), 2)

    def test_step_and_comparison_tools_cannot_mix_new_run_into_initial_evidence(self):
        cases = [
            ("inspect_rnn_step", {"query_index": 2}, 3),
            ("compare_rnn_inputs", {"comparison_text": "这家店很差", "query_index": 1}, 3),
            # Switching between the two comparison traces must also abort the
            # entire turn, rather than becoming a recoverable tool error.
            ("compare_rnn_inputs", {"comparison_text": "这家店很差", "query_index": 1}, 4),
        ]
        for name, arguments, changed_at in cases:
            with self.subTest(tool=name, changed_at=changed_at):
                calls = 0
                def traced(text):
                    nonlocal calls
                    calls += 1
                    result = self.run_trace(text)
                    result["run"] = {"id": 0 if calls < changed_at else 1}
                    return result
                client = FakeClient([tool_reply(name, arguments)])
                agent = RNNExperimentAgent(traced, client=client)
                with self.assertRaisesRegex(AgentProviderError, "本轮问答已中止.*重新运行"):
                    agent.ask("比较这次状态", "这家店很好", 1)
                self.assertEqual(len(client.requests), 1)
                self.assertFalse(agent.sessions)
                initial = json.loads(client.requests[0][0][-1]["content"])["verified_current_evidence"]
                self.assertEqual(initial["run"]["id"], 0)

    def test_training_tool_requires_initial_run_and_aborts_before_sending_mixed_data(self):
        for records in (
            {"current_run": 1, "history": [{"epoch": 1}]},
            {"run": {"id": "new"}, "history": [{"epoch": 1}]},
            {"history": [{"epoch": 1}]},
        ):
            with self.subTest(records=records):
                client = FakeClient([tool_reply("inspect_rnn_training", {})])
                agent = self.agent(client, training_history=lambda: records)
                with self.assertRaisesRegex(AgentProviderError, "版本.*本轮问答已中止.*重新运行"):
                    agent.ask("看看训练", "这家店很好", lesson="training")
                self.assertEqual(len(client.requests), 1)
                self.assertFalse(agent.sessions)

    def test_provider_wait_does_not_hold_inference_lock_and_changed_run_aborts_final_answer(self):
        model_lock = threading.Lock()
        run = {"id": 0}
        def traced(text):
            with model_lock:
                result = self.run_trace(text)
                result["run"] = dict(run)
                return result
        class TrainingDuringProvider:
            configured = True
            def complete(self, messages, tools):
                completed = threading.Event()
                def publish():
                    with model_lock:
                        run["id"] = 1
                    completed.set()
                trainer = threading.Thread(target=publish, daemon=True)
                trainer.start()
                self.completed = completed.wait(timeout=2)
                trainer.join(timeout=2)
                return {"role": "assistant", "content": "这是一条尚未检查版本的回答。"}
        client = TrainingDuringProvider()
        agent = RNNExperimentAgent(traced, client=client)
        with self.assertRaisesRegex(AgentProviderError, "本轮问答已中止.*重新运行"):
            agent.ask("看看状态", "这家店很好")
        self.assertTrue(client.completed, "The inference lock must be free while waiting on the provider")
        self.assertFalse(agent.sessions)


if __name__ == "__main__":
    unittest.main()
