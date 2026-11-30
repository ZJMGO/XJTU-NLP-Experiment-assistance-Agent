"""Deterministic CBOW and Skip-gram comparison over a word-level CCSD sample."""
from __future__ import annotations

import json
import math
import random
import threading
from collections import Counter
from functools import lru_cache
from pathlib import Path

from .resources import TRAINING_SLOT, TrainingBusy

try:
    import jieba
except ImportError:  # The rest of the application can still start without this lesson's extra.
    jieba = None

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data" / "chinese_sentiment_2400.jsonl"
CORPUS_SEED = 2026
SENTENCES_PER_LABEL = 12
MIN_COUNT = 2
MAX_WINDOW = 4
MAX_EPOCHS = 40
VECTOR_SIZE = 12
DEFAULT_LEARNING_RATE = 0.1
_TRAINING_LOCK = threading.RLock()


def _require_jieba():
    if jieba is None:
        raise RuntimeError(
            "Word2Vec 词级分词依赖 jieba；请在运行服务的 Python 环境执行 "
            "python -m pip install -r requirements-word2vec.txt"
        )
    return jieba


def segment_text(text: str) -> list[str]:
    """Segment one CCSD review with jieba and discard punctuation-only tokens."""
    tokenizer = _require_jieba()
    return [token.lower() for raw in tokenizer.lcut(text, cut_all=False)
            if (token := raw.strip()) and any(char.isalnum() for char in token)]


@lru_cache(maxsize=1)
def load_training_sentences() -> tuple[tuple[str, ...], ...]:
    """Return a deterministic, class-balanced sample from the checked-in CCSD data."""
    if not DATA.exists():
        raise FileNotFoundError("缺少语料，请先运行 python scripts/prepare_data.py")
    rows = [json.loads(line) for line in DATA.read_text(encoding="utf-8").splitlines() if line]
    by_label: dict[int, list[str]] = {0: [], 1: [], 2: []}
    for row in rows:
        label = row.get("label")
        if label in by_label and isinstance(row.get("text"), str):
            by_label[label].append(row["text"])

    rng = random.Random(CORPUS_SEED)
    selected: list[str] = []
    for label in sorted(by_label):
        texts = by_label[label]
        if len(texts) < SENTENCES_PER_LABEL:
            raise ValueError(f"CCSD 标签 {label} 的语料不足以构成 Word2Vec 教学样本")
        selected.extend(rng.sample(texts, SENTENCES_PER_LABEL))

    sentences = tuple(tuple(segment_text(text)) for text in selected)
    return tuple(sentence for sentence in sentences if len(sentence) >= 2)


def _validate(window: int, epochs: int, learning_rate: float) -> None:
    if isinstance(window, bool) or not isinstance(window, int) or not 1 <= window <= MAX_WINDOW:
        raise ValueError(f"上下文窗口须为 1–{MAX_WINDOW}")
    if isinstance(epochs, bool) or not isinstance(epochs, int) or not 1 <= epochs <= MAX_EPOCHS:
        raise ValueError(f"训练轮数须为 1–{MAX_EPOCHS}")
    if (isinstance(learning_rate, bool) or not isinstance(learning_rate, (int, float))
            or not math.isfinite(learning_rate) or not 0.01 <= learning_rate <= 0.5):
        raise ValueError("学习率须为 0.01–0.5")


def _make_examples(sentences: tuple[tuple[str, ...], ...], vocabulary: list[str], window: int):
    word_to_id = {word: index for index, word in enumerate(vocabulary)}
    cbow: list[tuple[list[int], int, int, int]] = []
    skipgram: list[tuple[list[int], int, int, int]] = []
    for sentence_index, sentence in enumerate(sentences):
        ids = [word_to_id.get(word) for word in sentence]
        for center, target in enumerate(ids):
            if target is None:
                continue
            positions = range(max(0, center - window), min(len(ids), center + window + 1))
            context = [ids[position] for position in positions
                       if position != center and ids[position] is not None]
            if not context:
                continue
            cbow.append((context, target, sentence_index, center))
            skipgram.extend(([target], context_id, sentence_index, center) for context_id in context)
    return cbow, skipgram


def _softmax(logits: list[float]) -> list[float]:
    peak = max(logits)
    exp_values = [math.exp(value - peak) for value in logits]
    denominator = sum(exp_values)
    return [value / denominator for value in exp_values]


def _train(examples: list[tuple[list[int], int]], vocabulary_size: int,
           epochs: int, learning_rate: float) -> tuple[list[list[float]], list[float]]:
    rng = random.Random(2026)
    scale = 0.5 / VECTOR_SIZE
    input_vectors = [[rng.uniform(-scale, scale) for _ in range(VECTOR_SIZE)]
                     for _ in range(vocabulary_size)]
    output_vectors = [[rng.uniform(-scale, scale) for _ in range(VECTOR_SIZE)]
                      for _ in range(vocabulary_size)]
    losses: list[float] = []
    order = list(range(len(examples)))

    for _ in range(epochs):
        rng.shuffle(order)
        total_loss = 0.0
        for sample_index in order:
            input_ids, target_id = examples[sample_index][:2]
            divisor = len(input_ids)
            hidden = [sum(input_vectors[word_id][dimension] for word_id in input_ids) / divisor
                      for dimension in range(VECTOR_SIZE)]
            logits = [sum(hidden[dimension] * vector[dimension]
                          for dimension in range(VECTOR_SIZE))
                      for vector in output_vectors]
            probabilities = _softmax(logits)
            total_loss -= math.log(max(probabilities[target_id], 1e-12))

            hidden_gradient = [
                sum((probabilities[word_id] - (word_id == target_id))
                    * output_vectors[word_id][dimension] for word_id in range(vocabulary_size))
                for dimension in range(VECTOR_SIZE)
            ]
            for word_id, probability in enumerate(probabilities):
                error = probability - (word_id == target_id)
                for dimension in range(VECTOR_SIZE):
                    output_vectors[word_id][dimension] -= learning_rate * error * hidden[dimension]
            for input_id in input_ids:
                for dimension in range(VECTOR_SIZE):
                    input_vectors[input_id][dimension] -= (
                        learning_rate * hidden_gradient[dimension] / divisor
                    )
        losses.append(round(total_loss / len(examples), 6))
    return input_vectors, losses


def _nearest_neighbors(target: str, vocabulary: list[str], vectors: list[list[float]]) -> list[dict]:
    target_id = vocabulary.index(target)
    target_vector = vectors[target_id]
    target_norm = math.sqrt(sum(value * value for value in target_vector))
    neighbors = []
    for word_id, word in enumerate(vocabulary):
        if word_id == target_id:
            continue
        vector = vectors[word_id]
        norm = math.sqrt(sum(value * value for value in vector))
        similarity = (sum(left * right for left, right in zip(target_vector, vector))
                      / (target_norm * norm)) if target_norm and norm else 0.0
        neighbors.append({"word": word, "similarity": round(similarity, 4)})
    return sorted(neighbors, key=lambda item: (-item["similarity"], item["word"]))[:6]


@lru_cache(maxsize=8)
def _fit_cached(sentences: tuple, vocabulary: tuple, window: int, epochs: int,
                learning_rate: float) -> tuple:
    """Cache training independently of the observed target word."""
    cbow, skipgram = _make_examples(sentences, vocabulary, window)
    if not TRAINING_SLOT.acquire(blocking=False):
        raise TrainingBusy("已有训练正在运行，请稍后重试。")
    try:
        first = _train(cbow, len(vocabulary), epochs, learning_rate)
        second = _train(skipgram, len(vocabulary), epochs, learning_rate)
    finally:
        TRAINING_SLOT.release()
    return tuple((tuple(tuple(row) for row in vectors), tuple(losses))
                 for vectors, losses in (first, second))


def trace_word2vec(window: int = 2, epochs: int = 20,
                   learning_rate: float = DEFAULT_LEARNING_RATE,
                   target_word: str | None = None) -> dict:
    """Train both objectives using the same segmented corpus and context window."""
    _validate(window, epochs, learning_rate)
    sentences = load_training_sentences()
    counts = Counter(word for sentence in sentences for word in sentence)
    vocabulary = sorted(word for word, count in counts.items() if count >= MIN_COUNT)
    if not vocabulary:
        raise ValueError("当前语料没有达到 min_count 的词，请检查 jieba 分词结果")
    if target_word is None:
        target_word = min(vocabulary, key=lambda word: (-counts[word], word))
    if not isinstance(target_word, str) or target_word not in vocabulary:
        raise ValueError("目标词必须来自当前 CCSD 语料的词表")

    cbow_examples, skipgram_examples = _make_examples(sentences, vocabulary, window)
    if not cbow_examples or not skipgram_examples:
        raise ValueError("当前上下文窗口没有生成有效训练样本")
    # Serialize cache misses as lru_cache alone may evaluate concurrent misses twice.
    with _TRAINING_LOCK:
        (cbow_vectors, cbow_losses), (skipgram_vectors, skipgram_losses) = _fit_cached(
            tuple(tuple(sentence) for sentence in sentences), tuple(vocabulary),
            window, epochs, float(learning_rate))
    visible_centers = {(sentence_index, center_index)
                       for _, _, sentence_index, center_index in cbow_examples[:12]}
    visible_skipgram = [sample for sample in skipgram_examples
                        if (sample[2], sample[3]) in visible_centers]
    aligned_samples = []
    for context, target, sentence_index, center_index in cbow_examples[:12]:
        skipgram_contexts = [vocabulary[skipgram_target]
                             for center, skipgram_target, sample_sentence, sample_center
                             in visible_skipgram
                             if (sample_sentence, sample_center) == (sentence_index, center_index)]
        aligned_samples.append({
            "sentence_index": sentence_index,
            "center_index": center_index,
            "center": vocabulary[target],
            "context": [vocabulary[word_id] for word_id in context],
            "cbow_target": vocabulary[target],
            "skipgram_contexts": skipgram_contexts,
        })
    return {
        "window": window,
        "epochs": epochs,
        "learning_rate": float(learning_rate),
        "vector_size": VECTOR_SIZE,
        "min_count": MIN_COUNT,
        "target_word": target_word,
        "corpus": {
            "sentences": [list(sentence) for sentence in sentences],
            "sentence_count": len(sentences),
            "token_count": sum(map(len, sentences)),
            "source": "CCSD 中文情感评论数据集；按标签 0/1/2 各固定抽样 12 条，仅用于教学演示。",
            "segmentation": "jieba 精确模式分词；去除纯标点 token。",
        },
        "vocabulary": vocabulary,
        "vocabulary_size": len(vocabulary),
        "word_frequencies": [{"word": word, "count": counts[word]} for word in vocabulary],
        "training_sample_count": {
            "cbow": len(cbow_examples),
            "skipgram": len(skipgram_examples),
        },
        "training_samples": {
            "cbow": [
                {"context": [vocabulary[word_id] for word_id in context],
                 "target": vocabulary[target], "sentence_index": sentence_index,
                 "center_index": center_index}
                for context, target, sentence_index, center_index in cbow_examples[:12]
            ],
            "skipgram": [
                {"center": vocabulary[center[0]], "context": vocabulary[context],
                 "sentence_index": sentence_index, "center_index": center_index}
                for center, context, sentence_index, center_index in visible_skipgram
            ],
        },
        "aligned_samples": aligned_samples,
        "loss_history": {"cbow": list(cbow_losses), "skipgram": list(skipgram_losses)},
        "nearest_neighbors": {
            "cbow": _nearest_neighbors(target_word, vocabulary, cbow_vectors),
            "skipgram": _nearest_neighbors(target_word, vocabulary, skipgram_vectors),
        },
        "objective": {
            "cbow": "平均上下文词向量 -> 预测中心词",
            "skipgram": "中心词向量 -> 分别预测每个上下文词",
        },
        "scope": "固定 CCSD 小样本、min_count=2 和全词表 softmax 的教学实现；不用于评估词向量质量，也不代表大型预训练 Word2Vec。",
    }
