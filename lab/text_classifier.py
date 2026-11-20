"""Traceable TF-IDF and multinomial Naive Bayes for Chinese sentiment."""
from __future__ import annotations

import json
import math
import random
import re
from collections import Counter, defaultdict
from functools import lru_cache
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data" / "chinese_sentiment_2400.jsonl"
LABELS = ("正向", "中性", "负向")
LABEL_IDS = (0, 1, 2)
SPLIT_SEED = 2026
TEST_FRACTION = 0.2
MAX_CHARS = 400
MIN_ALPHA = 0.05
MAX_ALPHA = 5.0
TRACE_TERMS = 12
TOKEN_RE = re.compile(r"[\u4e00-\u9fff]|[a-z]+|[0-9]+")


def tokenize(text: str) -> list[str]:
    return TOKEN_RE.findall(text.lower())


def _validate_alpha(alpha: float) -> float:
    if (isinstance(alpha, bool) or not isinstance(alpha, (int, float))
            or not MIN_ALPHA <= alpha <= MAX_ALPHA):
        raise ValueError(f"平滑参数 alpha 须为 {MIN_ALPHA}–{MAX_ALPHA}")
    return float(alpha)


@lru_cache(maxsize=1)
def load_dataset() -> tuple[tuple[str, int], ...]:
    if not DATA.exists():
        raise FileNotFoundError("缺少语料，请先运行 python scripts/prepare_data.py")
    rows = []
    for line_number, line in enumerate(DATA.read_text(encoding="utf-8").splitlines(), 1):
        if not line.strip():
            continue
        try:
            row = json.loads(line)
        except json.JSONDecodeError as exc:
            raise ValueError(f"语料第 {line_number} 行不是有效 JSON") from exc
        if not isinstance(row, dict):
            raise ValueError(f"语料第 {line_number} 行不是 JSON 对象")
        text, label = row.get("text"), row.get("label")
        if not isinstance(text, str) or not tokenize(text) or type(label) is not int or label not in LABEL_IDS:
            raise ValueError(f"语料第 {line_number} 行缺少有效 text 或 label")
        rows.append((text, label))
    if not rows:
        raise ValueError("中文情感语料为空")
    return tuple(rows)


def split_dataset(rows: tuple[tuple[str, int], ...],
                  seed: int = SPLIT_SEED) -> tuple[tuple[tuple[str, int], ...], tuple[tuple[str, int], ...]]:
    """Make one deterministic, stratified split with no duplicate token sequences."""
    by_label: dict[int, list[tuple[str, int]]] = defaultdict(list)
    seen: dict[str, int] = {}
    for text, label in rows:
        if type(label) is not int or label not in LABEL_IDS:
            raise ValueError("语料标签必须是 0、1 或 2")
        normalized = " ".join(tokenize(text))
        if normalized in seen:
            raise ValueError("语料存在重复文本，不能让重复样本跨训练集与测试集")
        seen[normalized] = label
        by_label[label].append((text, label))

    rng = random.Random(seed)
    training: list[tuple[str, int]] = []
    testing: list[tuple[str, int]] = []
    for label in LABEL_IDS:
        examples = list(by_label[label])
        if len(examples) < 2:
            raise ValueError("每个标签至少需要两条样本才能分层划分")
        rng.shuffle(examples)
        test_count = max(1, round(len(examples) * TEST_FRACTION))
        testing.extend(examples[:test_count])
        training.extend(examples[test_count:])
    rng.shuffle(training)
    rng.shuffle(testing)
    return tuple(training), tuple(testing)


@lru_cache(maxsize=1)
def load_split() -> tuple[tuple[tuple[str, int], ...], tuple[tuple[str, int], ...]]:
    return split_dataset(load_dataset())


def _vectorize(tokens: list[str], vocabulary: dict[str, int],
               idf: list[float]) -> tuple[Counter[str], dict[int, float], float]:
    counts = Counter(token for token in tokens if token in vocabulary)
    weighted = {vocabulary[token]: count * idf[vocabulary[token]] for token, count in counts.items()}
    norm = math.sqrt(sum(value * value for value in weighted.values()))
    if norm:
        weighted = {index: value / norm for index, value in weighted.items()}
    return counts, weighted, norm


def _fit(training: tuple[tuple[str, int], ...], alpha: float) -> dict:
    tokenized = [(tokenize(text), label) for text, label in training]
    document_frequency_counter: Counter[str] = Counter()
    for tokens, _ in tokenized:
        document_frequency_counter.update(set(tokens))
    terms = sorted(document_frequency_counter)
    vocabulary = {term: index for index, term in enumerate(terms)}
    document_frequency = [document_frequency_counter[term] for term in terms]
    idf = [math.log((1 + len(training)) / (1 + frequency)) + 1 for frequency in document_frequency]
    class_document_counts = Counter(label for _, label in tokenized)
    feature_counts = {label: [0.0] * len(terms) for label in LABEL_IDS}
    for tokens, label in tokenized:
        _, vector, _ = _vectorize(tokens, vocabulary, idf)
        for index, value in vector.items():
            feature_counts[label][index] += value
    class_feature_totals = {label: sum(feature_counts[label]) for label in LABEL_IDS}
    feature_log_probabilities = {
        label: [math.log((count + alpha) / (class_feature_totals[label] + alpha * len(terms)))
                for count in feature_counts[label]]
        for label in LABEL_IDS
    }
    return {
        "vocabulary": vocabulary,
        "document_frequency": document_frequency,
        "idf": idf,
        "feature_counts": feature_counts,
        "class_feature_totals": class_feature_totals,
        "feature_log_probabilities": feature_log_probabilities,
        "class_document_counts": class_document_counts,
        "class_log_priors": {
            label: math.log(class_document_counts[label] / len(training)) for label in LABEL_IDS
        },
        "terms": terms,
    }


def _class_scores(model: dict, vector: dict[int, float]) -> list[float]:
    return [
        model["class_log_priors"][label]
        + sum(value * model["feature_log_probabilities"][label][index] for index, value in vector.items())
        for label in LABEL_IDS
    ]


def _prediction_index(scores: list[float]) -> int:
    return max(LABEL_IDS, key=lambda label: scores[label])


def _predict(model: dict, text: str) -> dict:
    tokens = tokenize(text)
    vocabulary = model["vocabulary"]
    counts, vector, norm = _vectorize(tokens, vocabulary, model["idf"])
    scores = _class_scores(model, vector)
    contributions = {}
    for label in LABEL_IDS:
        terms = [(index, value * model["feature_log_probabilities"][label][index])
                 for index, value in vector.items()]
        contributions[label] = sorted(
            ({"token": model["terms"][index], "tfidf": vector[index],
              "class_feature_sum": model["feature_counts"][label][index],
              "feature_log_probability": model["feature_log_probabilities"][label][index],
              "log_contribution": contribution}
             for index, contribution in terms),
            key=lambda item: (-abs(item["log_contribution"]), item["token"]),
        )[:TRACE_TERMS]
    maximum = max(scores)
    exponentials = [math.exp(score - maximum) for score in scores]
    normalizer = sum(exponentials)
    probabilities = [value / normalizer for value in exponentials]
    prediction = _prediction_index(scores)
    known_tokens = [token for token in tokens if token in vocabulary]
    sorted_probabilities = sorted(probabilities, reverse=True)
    features = []
    for token, count in counts.items():
        index = vocabulary[token]
        features.append({
            "token": token, "term_frequency": count,
            "document_frequency": model["document_frequency"][index], "idf": model["idf"][index],
            "unnormalized_tfidf": count * model["idf"][index], "tfidf": vector[index],
        })
    features.sort(key=lambda item: (-item["tfidf"], item["token"]))
    return {
        "tokens": tokens,
        "known_tokens": known_tokens,
        "unknown_tokens": len(tokens) - len(known_tokens),
        "unknown_terms": sorted(set(tokens) - vocabulary.keys()),
        "vocabulary_coverage": len(known_tokens) / len(tokens) if tokens else 0.0,
        "features": features,
        "steps": features,
        "feature_norm": norm,
        "labels": list(LABELS),
        "logits": scores,
        "probabilities": probabilities,
        "class_scores": [
            {"label_id": label, "label": LABELS[label], "document_count": model["class_document_counts"][label],
             "prior": math.exp(model["class_log_priors"][label]), "log_prior": model["class_log_priors"][label],
             "class_feature_total": model["class_feature_totals"][label], "log_score": scores[label],
             "omitted_terms": max(0, len(vector) - TRACE_TERMS),
             "probability": probabilities[label], "top_contributions": contributions[label]}
            for label in LABEL_IDS
        ],
        "prediction_id": prediction,
        "prediction": LABELS[prediction],
        "score_margin": sorted_probabilities[0] - sorted_probabilities[1],
    }


def _evaluate(model: dict, testing: tuple[tuple[str, int], ...]) -> dict:
    matrix = [[0 for _ in LABEL_IDS] for _ in LABEL_IDS]
    zero_feature_samples = 0
    for text, gold in testing:
        _, vector, _ = _vectorize(tokenize(text), model["vocabulary"], model["idf"])
        zero_feature_samples += not vector
        predicted = _prediction_index(_class_scores(model, vector))
        matrix[gold][predicted] += 1
    per_class = []
    f1_values = []
    for label in LABEL_IDS:
        true_positive = matrix[label][label]
        predicted_count = sum(matrix[row][label] for row in LABEL_IDS)
        actual_count = sum(matrix[label])
        precision = true_positive / predicted_count if predicted_count else 0.0
        recall = true_positive / actual_count if actual_count else 0.0
        f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0
        f1_values.append(f1)
        per_class.append({"label_id": label, "label": LABELS[label], "precision": precision,
                          "recall": recall, "f1": f1, "support": actual_count})
    correct = sum(matrix[label][label] for label in LABEL_IDS)
    total = len(testing)
    return {
        "labels": list(LABELS),
        "confusion_matrix": matrix,
        "per_class": per_class,
        "accuracy": correct / total if total else 0.0,
        "macro_f1": sum(f1_values) / len(f1_values),
        "sample_count": total,
        "zero_feature_samples": zero_feature_samples,
        "warning": "把留出集指标用作本次课堂观察。若反复据此选择 alpha，应另留独立测试集评估。",
    }


def trace_text_classifier(text: str, alpha: float = 1.0) -> dict:
    if not isinstance(text, str) or not text.strip() or len(text) > MAX_CHARS:
        raise ValueError(f"请输入 1–{MAX_CHARS} 个字符的文本")
    tokens = tokenize(text)
    if not tokens:
        raise ValueError("文本中没有可分类的词元")
    alpha = _validate_alpha(alpha)
    training, testing = load_split()
    model = _fit(training, alpha)
    prediction = _predict(model, text)
    if not prediction["known_tokens"]:
        raise ValueError("输入词元均未出现在训练词表中，无法用词袋特征分类")
    class_counts_train = Counter(label for _, label in training)
    class_counts_test = Counter(label for _, label in testing)
    return {
        "text": text,
        **prediction,
        "alpha": alpha,
        "dataset": {
            "name": "CCSD 中文口语情感数据集",
            "source": "data/chinese_sentiment_2400.jsonl",
            "total_count": len(training) + len(testing),
            "train_count": len(training),
            "test_count": len(testing),
            "split_seed": SPLIT_SEED,
            "test_fraction": TEST_FRACTION,
            "labels": [
                {"id": label, "name": LABELS[label], "train_count": class_counts_train[label],
                 "test_count": class_counts_test[label]}
                for label in LABEL_IDS
            ],
            "duplicate_texts_across_split": 0,
        },
        "vectorizer": {
            "name": "字符级 TF-IDF",
            "tokenization": "中文逐字切分，连续英文或数字各作为一个词元，忽略标点并保留停用词。",
            "document_frequency_fit_on": "训练集",
            "idf_formula": "log((1 + N_train) / (1 + df)) + 1",
            "normalization": "L2",
            "vocabulary_size": len(model["vocabulary"]),
        },
        "model": {
            "name": "Multinomial Naive Bayes",
            "feature_input": "L2 归一化 TF-IDF",
            "class_prior_formula": "N_class / N_train",
            "feature_probability_formula": "(class_feature_sum + alpha) / (class_feature_total + alpha * vocabulary_size)",
            "alpha": alpha,
        },
        "evaluation": _evaluate(model, testing),
        "scope": "固定 CCSD 中文口语情感数据的教学基线。词袋模型忽略词序，留出集指标只反映当前数据和划分。",
    }
