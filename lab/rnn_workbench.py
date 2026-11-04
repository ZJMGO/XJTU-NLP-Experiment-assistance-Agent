"""Small, account-scoped RNN training runs and reproducible saved-weight replay.

The HTTP caller holds the account lock and the shared training semaphore. Saved
run files are immutable; publishing the manifest is the transaction commit, so
an interrupted save never changes which weights inference considers current.
"""
from __future__ import annotations

import json
import math
import random
import shutil
from pathlib import Path

import torch
from torch import nn

from .auth import USER_ROOT, user_paths
from .core import LABELS, MAX_LEN, load_rows, make_vocab, tokenize
from .rnn import CHECKPOINT, EMBED_DIM, HIDDEN_DIM, TinyRNN, load_rnn_checkpoint, trace_rnn

PARAMETERS = ("epochs", "learning_rate", "batch_size", "init_seed")
METRICS = (("train_loss", "训练损失"), ("train_accuracy", "训练准确率"),
           ("valid_accuracy", "验证准确率"), ("macro_f1", "验证 Macro-F1"))
RECIPE = {"optimizer": "AdamW", "loss": "CrossEntropyLoss", "train_rows": 1920,
          "valid_rows": 480, "max_tokens": MAX_LEN, "split_seed": 2026,
          "validation_batch_size": 64, "cpu_threads": 2}


def _folder(user_id: str, root: Path) -> Path:
    checkpoint, _ = user_paths(user_id, root)
    return checkpoint.parent / "rnn"


def _read_state(folder: Path) -> dict | None:
    path = folder / "experiments.json"
    if not path.exists():
        return None
    state = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(state, dict) or not isinstance(state.get("experiments"), list):
        raise ValueError("RNN 实验记录格式无效")
    return state


def _macro_f1(confusion: list[list[int]]) -> float:
    scores = []
    for label in range(len(LABELS)):
        denominator = sum(confusion[label]) + sum(row[label] for row in confusion)
        scores.append(2 * confusion[label][label] / denominator if denominator else 0.0)
    return sum(scores) / len(scores)


def _record(bundle: dict, run: int) -> dict:
    config = bundle["config"]
    history = []
    for source in bundle.get("history", []):
        row = dict(source)
        # Older bundled weights have a confusion matrix, but no train accuracy.
        # Keep missing evidence explicit rather than substituting validation data.
        row.setdefault("train_accuracy", None)
        if "macro_f1" not in row:
            row["macro_f1"] = round(_macro_f1(row["confusion"]), 4) if row.get("confusion") else None
        history.append(row)
    return {"run": run, "name": "初始模型" if run == 0 else f"训练版本 {run}",
            "source": "bundled" if run == 0 else "account",
            "epochs": config["epochs"], "learning_rate": config.get("learning_rate", 0.003),
            "batch_size": config.get("batch_size", 32),
            "init_seed": config.get("init_seed", config.get("seed", 2026)),
            "hidden_dim": config.get("hidden_dim", HIDDEN_DIM),
            "history": history, "final": history[-1] if history else {},
            "replay_available": True}


def _bundle(path: Path) -> dict:
    if not path.exists():
        raise ValueError("此 RNN 版本没有可用的权重")
    return torch.load(path, map_location="cpu", weights_only=False)


def _resolve(user_id: str, run: int | None, root: Path) -> tuple[Path, int]:
    folder = _folder(user_id, root)
    state = _read_state(folder)
    selected = state["current_run"] if run is None and state else (0 if run is None else run)
    if isinstance(selected, bool) or not isinstance(selected, int) or selected < 0:
        raise ValueError("请选择有效的 RNN 训练版本")
    if state is None:
        if selected != 0:
            raise ValueError("此账号没有该 RNN 训练版本")
        return CHECKPOINT, 0
    if selected not in {item["run"] for item in state["experiments"]}:
        raise ValueError("此账号没有该 RNN 训练版本")
    return folder / "runs" / f"{selected}.pt", selected


def current_rnn(user_id: str, root: Path = USER_ROOT) -> tuple[TinyRNN, dict, dict]:
    path, run = _resolve(user_id, None, root)
    model, vocab = load_rnn_checkpoint(path)
    return model, vocab, _record(_bundle(path), run)


def rnn_meta(user_id: str, root: Path = USER_ROOT) -> dict:
    folder = _folder(user_id, root)
    path, run = _resolve(user_id, None, root)
    state = _read_state(folder)
    bundle = _bundle(path)
    current = _record(bundle, run)
    experiments = state["experiments"] if state else [current]
    return {"model": "rnn", "current_run": run, "checkpoint": {**bundle["config"], "run": run},
            "recipe": {**RECIPE, "learning_rate": current["learning_rate"],
                       "batch_size": current["batch_size"], "init_seed": current["init_seed"]},
            "history": current["history"], "experiments": experiments, "labels": LABELS,
            "dataset": {"name": "CCSD 中文口语情感数据集", "train_rows": 1920, "valid_rows": 480},
            "model_config": {"name": "单层 RNN · tanh", "embedding_dim": EMBED_DIM,
                             "hidden_dim": HIDDEN_DIM, "max_tokens": MAX_LEN}}


def trace_user_rnn(user_id: str, text: str, run: int | None = None,
                   root: Path = USER_ROOT) -> dict:
    path, selected = _resolve(user_id, run, root)
    model, vocab = load_rnn_checkpoint(path)
    return {**trace_rnn(model, vocab, text), "model_run": selected}


def validate_training_parameters(epochs: int, learning_rate: float, batch_size: int,
                                 init_seed: int) -> None:
    if isinstance(epochs, bool) or not isinstance(epochs, int) or not 1 <= epochs <= 6:
        raise ValueError("RNN 训练轮数须在 1–6 之间")
    if (isinstance(learning_rate, bool) or not isinstance(learning_rate, (int, float))
            or not math.isfinite(learning_rate) or not 0.0005 <= learning_rate <= 0.01):
        raise ValueError("RNN 学习率须在 0.0005–0.01 之间")
    if isinstance(batch_size, bool) or not isinstance(batch_size, int) or batch_size not in (16, 32, 64):
        raise ValueError("RNN batch size 须为 16、32 或 64")
    if isinstance(init_seed, bool) or not isinstance(init_seed, int) or init_seed not in (2026, 2027, 2028):
        raise ValueError("RNN 初始化种子须为 2026、2027 或 2028")


def _fixed_split(rng: random.Random | None = None) -> tuple[list[dict], list[dict]]:
    rows = load_rows()
    rng = rng or random.Random(2026)
    by_label = {label: [row for row in rows if row["label"] == label] for label in range(len(LABELS))}
    for items in by_label.values():
        if len(items) < 800:
            raise ValueError("RNN 固定划分需要每类至少 800 条 CCSD 样本")
        rng.shuffle(items)
    return (sum((by_label[label][:640] for label in range(len(LABELS))), []),
            sum((by_label[label][640:800] for label in range(len(LABELS))), []))


def _initialized_model(vocab_size: int, init_seed: int) -> TinyRNN:
    # Meta construction skips the constructors' global RNG draws. Initialize
    # real CPU storage with a private generator using the same distributions
    # and parameter order as Embedding, RNN and Linear's default initializers.
    # Concurrent inference can load other models without changing this seed.
    with torch.device("meta"):
        model = TinyRNN(vocab_size)
    model.to_empty(device="cpu")
    generator = torch.Generator(device="cpu").manual_seed(init_seed)
    with torch.no_grad():
        nn.init.normal_(model.embedding.weight, generator=generator)
        model.embedding.weight[model.embedding.padding_idx].zero_()
        recurrent_bound = 1 / math.sqrt(model.rnn.hidden_size)
        for parameter in model.rnn.parameters():
            nn.init.uniform_(parameter, -recurrent_bound, recurrent_bound, generator=generator)
        nn.init.kaiming_uniform_(model.classifier.weight, a=math.sqrt(5), generator=generator)
        classifier_bound = 1 / math.sqrt(model.classifier.in_features)
        nn.init.uniform_(model.classifier.bias, -classifier_bound, classifier_bound, generator=generator)
    return model


def _train_bundle(epochs: int, learning_rate: float, batch_size: int, init_seed: int) -> dict:
    torch.set_num_threads(min(torch.get_num_threads(), 2))
    rng = random.Random(2026)
    train_rows, valid_rows = _fixed_split(rng)
    vocab = make_vocab(train_rows)
    model = _initialized_model(len(vocab), init_seed)
    optimizer = torch.optim.AdamW(model.parameters(), lr=learning_rate)
    criterion = nn.CrossEntropyLoss()

    def batches(items: list[dict], size: int):
        for start in range(0, len(items), size):
            group = items[start:start + size]
            groups = [tokenize(row["text"][:240])[:MAX_LEN] for row in group]
            if any(not tokens for tokens in groups):
                raise ValueError("训练语料包含无有效词元的文本")
            ids = torch.tensor([[vocab.get(token, 1) for token in tokens] + [0] * (MAX_LEN - len(tokens))
                                for tokens in groups])
            yield ids, torch.tensor([len(tokens) for tokens in groups]), torch.tensor([row["label"] for row in group])

    history = []
    for epoch in range(1, epochs + 1):
        model.train()
        rng.shuffle(train_rows)
        total_loss = 0.0
        for ids, lengths, targets in batches(train_rows, batch_size):
            optimizer.zero_grad()
            logits = model(ids, lengths)[0]
            loss = criterion(logits, targets)
            loss.backward()
            optimizer.step()
            total_loss += float(loss.item()) * len(targets)
        model.eval()
        correct_train = 0
        confusion = [[0] * len(LABELS) for _ in LABELS]
        with torch.no_grad():
            for ids, lengths, targets in batches(train_rows, 64):
                correct_train += int((model(ids, lengths)[0].argmax(-1) == targets).sum().item())
            for ids, lengths, targets in batches(valid_rows, 64):
                for target, predicted in zip(targets.tolist(), model(ids, lengths)[0].argmax(-1).tolist()):
                    confusion[target][predicted] += 1
        history.append({"epoch": epoch, "train_loss": round(total_loss / len(train_rows), 4),
                        "train_accuracy": round(correct_train / len(train_rows), 4),
                        "valid_accuracy": round(sum(confusion[i][i] for i in range(len(LABELS))) / len(valid_rows), 4),
                        "macro_f1": round(_macro_f1(confusion), 4), "confusion": confusion})
    return {"state_dict": model.state_dict(), "vocab": vocab, "history": history,
            "config": {"model": "rnn", "epochs": epochs, "learning_rate": learning_rate,
                       "batch_size": batch_size, "init_seed": init_seed, "seed": init_seed,
                       "hidden_dim": HIDDEN_DIM}}


def _atomic_json(path: Path, data: dict) -> None:
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(data, ensure_ascii=False, indent=2, allow_nan=False), encoding="utf-8")
    temporary.replace(path)


def train_user_rnn(user_id: str, epochs: int = 2, learning_rate: float = 0.003,
                   batch_size: int = 32, init_seed: int = 2026,
                   root: Path = USER_ROOT) -> dict:
    validate_training_parameters(epochs, learning_rate, batch_size, init_seed)
    folder = _folder(user_id, root)
    state = _read_state(folder)
    bundle = _train_bundle(epochs, learning_rate, batch_size, init_seed)
    runs = folder / "runs"
    runs.mkdir(parents=True, exist_ok=True)
    if state is None:
        baseline = _record(_bundle(CHECKPOINT), 0)
        baseline_temp = runs / "0.tmp"
        shutil.copyfile(CHECKPOINT, baseline_temp)
        baseline_temp.replace(runs / "0.pt")
        records = [baseline]
    else:
        records = list(state["experiments"])
    run = max(item["run"] for item in records) + 1
    temporary = runs / f"{run}.tmp"
    torch.save(bundle, temporary)
    temporary.replace(runs / f"{run}.pt")
    # Convenience current copy; inference resolves the manifest's immutable run.
    temporary_current = folder / "model.tmp"
    shutil.copyfile(runs / f"{run}.pt", temporary_current)
    temporary_current.replace(folder / "model.pt")
    records.append(_record(bundle, run))
    _atomic_json(folder / "experiments.json", {"current_run": run, "experiments": records})
    return {**rnn_meta(user_id, root), "run": run}


def compare_user_rnn_runs(user_id: str, run_a: int, run_b: int, text: str | None = None,
                           root: Path = USER_ROOT) -> dict:
    if any(isinstance(value, bool) or not isinstance(value, int) for value in (run_a, run_b)):
        raise ValueError("请选择两个有效的 RNN 训练版本")
    if run_a == run_b:
        raise ValueError("请选择两个不同的 RNN 训练版本")
    path_a, _ = _resolve(user_id, run_a, root)
    path_b, _ = _resolve(user_id, run_b, root)
    a, b = _record(_bundle(path_a), run_a), _record(_bundle(path_b), run_b)
    changed = [name for name in PARAMETERS if a[name] != b[name]]
    baseline_included = 0 in (run_a, run_b)
    scope = (
        "包含初始版本 0；旧 checkpoint 未完整保存训练配置，其学习率与 batch size 按旧训练脚本约定展示。"
        "缺失训练准确率显示为未记录，不能将这组比较视为严格单变量实验；可对照真实指标与保存权重回放。"
        if baseline_included else
        "同一固定训练/验证划分；每次从头初始化 RNN。只有一个记录参数改变时才标记为单变量对照。"
    ) + "一次对照不能证明模型的一般优劣。"
    metrics = []
    for key, label in METRICS:
        first, second = a["final"].get(key), b["final"].get(key)
        metrics.append({"key": key, "label": label, "a": first, "b": second,
                        "delta": round(second - first, 4) if first is not None and second is not None else None})
    result = {"model": "rnn", "experiment": "rnn_training_comparison", "run_a": run_a, "run_b": run_b,
              "a": a, "b": b, "changed_parameters": changed,
              "baseline_included": baseline_included, "controlled": not baseline_included and len(changed) == 1,
              "metrics": metrics, "delta_b_minus_a": {item["key"]: item["delta"] for item in metrics},
              "scope": scope}
    if text is not None:
        if not isinstance(text, str):
            raise ValueError("请提供要回放的中文文本")
        traces = [trace_user_rnn(user_id, text, run, root) for run in (run_a, run_b)]

        def prediction(trace: dict, run: int) -> dict:
            values = trace["probabilities"]
            return {"run": run, "label": trace["labels"][max(range(len(values)), key=values.__getitem__)],
                    "probabilities": values, "final_hidden": trace["steps"][-1]["hidden"],
                    "unknown_tokens": trace["unknown_tokens"]}

        first, second = prediction(traces[0], run_a), prediction(traces[1], run_b)
        result["replay"] = {"text": text, "labels": LABELS, "a": first, "b": second,
                            "probability_delta_b_minus_a": [round(y - x, 4) for x, y in zip(first["probabilities"], second["probabilities"])],
                            "final_hidden_l2_delta": round(sum((x - y) ** 2 for x, y in zip(first["final_hidden"], second["final_hidden"])) ** 0.5, 4),
                            "truncated": traces[0]["truncated"], "tokens": traces[0]["tokens"]}
    return result
