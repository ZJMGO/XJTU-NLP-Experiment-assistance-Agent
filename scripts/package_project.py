"""Build the NLP WhyLab project ZIP from the current Git commit."""
import argparse
from pathlib import Path
import subprocess
import tempfile


ROOT = Path(__file__).resolve().parents[1]
PATHS = (
    "README.md", "LICENSE", ".gitignore", ".gitattributes", ".github/workflows/checks.yml",
    "start.ps1", "config.example.ps1", "requirements-*.txt",
    "lab", "web", "tests", "scripts",
    "data/chinese_sentiment_2400.jsonl", "data/LICENSE-CCSD.txt",
    "artifacts/chinese_transformer.pt", "artifacts/chinese_rnn.pt",
    "artifacts/chinese_lstm.pt", "artifacts/chinese_gru.pt",
    "docs/README.md", "docs/报告附件", "docs/验收记录",
    "docs/开发路线图.md", "docs/课程实验地图.md", "docs/课程实验学生试用方案.md",
    "docs/交付与密钥方案.md", "docs/可视化视觉规范.md", "docs/BERT课程实验指导书.md",
    "docs/循环模型课程实验指导书.md", "docs/Transformer课程实验指导书.md",
    "docs/Word2Vec课程实验指导书.md", "docs/经典实验指导书设计.md",
    "presentations/README.md", "presentations/课程大作业报告.md", "presentations/课程大作业报告.pdf",
    "presentations/生成报告.py", "presentations/开题汇报提纲.md",
    "presentations/NLP_WhyLab_课程大作业答辩.pptx", "presentations/NLP_WhyLab_课程大作业答辩.pdf",
    "presentations/NLP_WhyLab_课程大作业答辩_优化版.pptx", "presentations/NLP_WhyLab_课程大作业答辩_优化版.pdf",
    "presentations/提交介绍素材",
)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, help="ZIP path (default: ../output, named by commit)")
    args = parser.parse_args()
    commit = subprocess.check_output(
        ["git", "rev-parse", "--verify", "HEAD"], cwd=ROOT, text=True,
    ).strip()
    archive = args.output or ROOT.parent / "output" / f"NLP-WhyLab-{commit[:7]}.zip"
    if archive.suffix.lower() != ".zip":
        parser.error("--output must name a .zip file")
    archive.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=archive.parent) as temporary:
        partial = Path(temporary).resolve() / "project.zip"
        subprocess.run(["git", "archive", "-o", str(partial), commit, "--", *PATHS],
                       cwd=ROOT, check=True)
        partial.replace(archive)
    print(archive.resolve())


if __name__ == "__main__":
    main()
