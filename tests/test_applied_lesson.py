import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from lab.applied_lesson import LESSONS, advance_lesson, load_lesson


class AppliedLessonTest(unittest.TestCase):
    def test_full_course_persists_replayable_evidence_for_every_model(self):
        for model in LESSONS:
            with self.subTest(model=model), TemporaryDirectory() as temporary:
                root = Path(temporary)

                def advance(action, **fields):
                    return advance_lesson(root, "student-one", model, {"action": action, **fields})

                self.assertEqual(load_lesson(root, "student-one", model)["stage"], 0)
                with self.assertRaises(ValueError):
                    advance("baseline")
                with self.assertRaises(ValueError):
                    advance("view", source="baseline")
                advance("predict", prediction="不确定")
                first = advance("baseline")
                second = advance("compare")
                self.assertEqual(first["baseline"]["text"], second["comparison"]["text"])
                self.assertNotEqual(first["baseline"]["run_id"], second["comparison"]["run_id"])
                self.assertEqual(advance("view", source="baseline")["trace"], first["trace"])
                with self.assertRaises(ValueError):
                    advance("evidence", baseline_value="bad", comparison_value="bad")
                self.assertEqual(load_lesson(root, "student-one", model)["stage"], 3)
                first_value = first["baseline"]["value"]
                second_value = second["comparison"]["value"]
                if model == "text-classifier":
                    first_value, second_value = f"{first_value:.4f}", f"{second_value:.4f}"
                advance("evidence", baseline_value=first_value, comparison_value=second_value)
                advance("explain", explanation="我用同一句和两组条件的轨迹说明观察结果。")
                advance("transfer_predict", prediction="不确定")
                transferred = advance("transfer_run")
                self.assertEqual(transferred["transfer"]["comparison"]["text"],
                                 LESSONS[model]["transfer_text"])
                self.assertEqual(advance("view", source="transfer_comparison")["trace"],
                                 transferred["comparison_trace"])
                completed = advance("report", report="我把本次实验的对照条件和迁移结果记录下来。",
                                    limitations="结论仅限于这次实验的输入和模型。")
                self.assertEqual(completed["stage"], 8)
                saved = load_lesson(root, "student-one", model)
                self.assertEqual(saved["stage"], 8)
                self.assertEqual(saved["report"], completed["report"])
                self.assertNotIn("trace", saved)
                self.assertEqual(load_lesson(root, "another-student", model)["stage"], 0)

    def test_decoder_and_hmm_evidence_refer_to_actual_selected_strategy(self):
        with TemporaryDirectory() as temporary:
            root = Path(temporary)
            expected = {"hmm": ("NOUN", "VERB"), "decoder": (1, 5), "pcfg": ("vp", "np")}
            for model, values in expected.items():
                advance_lesson(root, "student", model, {"action": "predict", "prediction": "不确定"})
                state1 = advance_lesson(root, "student", model, {"action": "baseline"})
                state2 = advance_lesson(root, "student", model, {"action": "compare"})
                self.assertEqual((state1["baseline"]["value"], state2["comparison"]["value"]), values)

    def test_hmm_accepts_visible_labels_and_keeps_canonical_evidence(self):
        with TemporaryDirectory() as temporary:
            root = Path(temporary)

            def advance(action, **fields):
                return advance_lesson(root, "student", "hmm", {"action": action, **fields})

            advance("predict", prediction="不确定")
            advance("baseline")
            state = advance("compare")
            labels = state["lesson"]["tag_labels"]
            baseline = labels[state["baseline"]["value"]]
            comparison = labels[state["comparison"]["value"]]
            with self.assertRaisesRegex(ValueError, "对照证据与本次运行不符"):
                advance("evidence", baseline_value=baseline, comparison_value=baseline)
            self.assertEqual(load_lesson(root, "student", "hmm")["stage"], 3)
            verified = advance("evidence", baseline_value=baseline, comparison_value=comparison)
            self.assertEqual(verified["stage"], 4)
            self.assertEqual(verified["evidence"], {"baseline_value": "NOUN", "comparison_value": "VERB"})


if __name__ == "__main__":
    unittest.main()
