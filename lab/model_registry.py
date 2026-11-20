"""Single source of truth for model pages, APIs, and teaching metadata."""
from __future__ import annotations

MODEL_REGISTRY = {
    "transformer": {
        "id": "transformer",
        "name": "Transformer Encoder",
        "kind": "attention",
        "page": "/",
        "api": "/api/trace",
        "ready": True,
        "mark": "T",
        "assets": [],
        "description": "Embedding、Q/K/V、Mask、Encoder、训练与 Agent。",
    },
    "embedding": {
        "id": "embedding",
        "name": "Embedding",
        "kind": "representation",
        "page": "/embedding.html",
        "api": "/api/embedding/trace",
        "ready": True,
        "mark": "E",
        "assets": ["/embedding.css", "/embedding.js"],
        "description": "查看账号 Transformer checkpoint 的 token ID、词向量、位置向量与逐维相加。",
    },
    "rnn": {
        "id": "rnn",
        "name": "RNN",
        "kind": "recurrent",
        "page": "/rnn.html",
        "api": "/api/rnn/trace",
        "ready": True,
        "mark": "R",
        "assets": ["/rnn.css", "/rnn.js", "/rnn-lab.css", "/rnn-lab.js"],
        "description": "按实验指导完成环境检查、顺序对照、状态取证、解释与归档；原理页保留自由探索。",
    },
    "lstm": {
        "id": "lstm",
        "name": "LSTM",
        "kind": "gated-recurrent",
        "page": "/lstm.html",
        "api": "/api/lstm/trace",
        "ready": True,
        "mark": "L",
        "assets": ["/lstm.css", "/lstm.js"],
        "description": "观察遗忘门、输入门、输出门和细胞状态。",
    },
    "gru": {
        "id": "gru",
        "name": "GRU",
        "kind": "gated-recurrent",
        "page": "/gru.html",
        "api": "/api/gru/trace",
        "ready": True,
        "mark": "G",
        "assets": ["/gru.css", "/gru.js"],
        "description": "比较重置门、更新门、候选状态与最终隐藏状态。",
    },
    "ngram": {
        "id": "ngram",
        "name": "N-gram + Add-One",
        "kind": "statistical",
        "page": "/ngram.html",
        "api": "/api/ngram/trace",
        "ready": True,
        "mark": "N",
        "assets": ["/ngram.css", "/ngram.js"],
        "description": "查看上下文计数、条件概率、零频和困惑度。",
    },
    "bpe": {
        "id": "bpe",
        "name": "BPE",
        "kind": "segmentation",
        "page": "/bpe.html",
        "api": "/api/bpe/trace",
        "ready": True,
        "mark": "B",
        "assets": ["/bpe.css", "/bpe.js"],
        "description": "逐步合并高频相邻符号，比较词表与序列长度。",
    },
    "word2vec": {
        "id": "word2vec",
        "name": "Word2Vec · CBOW / Skip-gram",
        "kind": "word-embeddings",
        "page": "/word2vec.html",
        "api": "/api/word2vec/trace",
        "ready": True,
        "mark": "W",
        "assets": ["/word2vec.css", "/word2vec.js"],
        "description": "在同一词级语料和窗口上训练 CBOW 与 Skip-gram，对照样本、损失和邻近词。",
    },
    "bert": {
        "id": "bert",
        "name": "BERT · Masked Language Model",
        "kind": "pretrained-encoder",
        "page": "/bert.html",
        "api": "/api/bert/trace",
        "ready": True,
        "mark": "B",
        "assets": ["/bert.css", "/bert.js"],
        "description": "追踪中文 BERT 的 WordPiece、输入表示、双向注意力与遮盖词预测。",
    },
    "grammar": {
        "id": "grammar", "name": "句法文法 · CFG / CSG", "kind": "formal-grammar",
        "page": "/grammar.html", "api": "/api/grammar/trace", "ready": True,
        "mark": "G", "assets": ["/grammar.css", "/grammar.js"],
        "description": "逐步查看上下文无关与上下文有关文法的产生式、推导和语言边界。",
    },
    "hmm": {
        "id": "hmm", "name": "HMM · Viterbi", "kind": "sequence-tagging",
        "page": "/hmm.html", "api": "/api/hmm/trace", "ready": True,
        "mark": "H", "assets": ["/applied-classification.js"],
        "description": "对照逐词贪心与 Viterbi 全句回溯，核对词性标签的转移和发射概率。",
    },
    "text-classifier": {
        "id": "text-classifier", "name": "TF-IDF · 朴素贝叶斯", "kind": "text-classification",
        "page": "/text-classifier.html", "api": "/api/text-classifier/trace", "ready": True,
        "mark": "NB", "assets": ["/applied-classification.js"],
        "description": "从字符词频追踪到 TF-IDF 与分类得分，再用固定留出集比较平滑。",
    },
    "decoder": {
        "id": "decoder", "name": "Transformer Decoder", "kind": "causal-language-model",
        "page": "/decoder.html", "api": "/api/decoder/trace", "ready": True,
        "mark": "D", "assets": ["/applied-generation.js"],
        "description": "观察因果遮罩和下一词元分布，通过固定参数的教学模型比较 Top-k。",
    },
    "pcfg": {
        "id": "pcfg", "name": "PCFG · CKY", "kind": "constituency-parsing",
        "page": "/pcfg.html", "api": "/api/pcfg/trace", "ready": True,
        "mark": "P", "assets": ["/applied-generation.js"],
        "description": "查看 CKY 表与概率句法树，比较介词短语附着到名词短语或动词短语。",
    },
}


def ready_models() -> list[dict]:
    return [dict(item) for item in MODEL_REGISTRY.values() if item["ready"]]


def model_for_api(route: str) -> str | None:
    for item in MODEL_REGISTRY.values():
        if item["api"] == route:
            return item["id"]
    return None


def model_pages() -> set[str]:
    return {item["page"] for item in MODEL_REGISTRY.values()
            if item["ready"] and item["page"] != "/"}


def model_static_assets() -> set[str]:
    return {asset for item in MODEL_REGISTRY.values() if item["ready"]
            for asset in item.get("assets", [])}
