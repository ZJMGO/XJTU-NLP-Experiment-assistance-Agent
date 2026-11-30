"""Download a reproducible 2400-row Chinese sentiment subset."""
from __future__ import annotations

import csv
import io
import json
import random
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data" / "chinese_sentiment_2400.jsonl"
CCSD_REVISION = "f6318214d20f88f8e60636d822abc8107ab5e3a8"
URL = f"https://raw.githubusercontent.com/Xu-913/CCSD/{CCSD_REVISION}/ccsd_v1.csv"


def main() -> None:
    if OUT.exists():
        print(f"Already present: {OUT}")
        return
    with urllib.request.urlopen(URL, timeout=30) as response:
        content = response.read().decode("utf-8-sig")
    rows = list(csv.DictReader(io.StringIO(content)))
    rng = random.Random(2026)
    selected = []
    for label in (0, 1, 2):
        group = [{"text": row["text"].strip(), "label": label} for row in rows if row["label"] == str(label)]
        rng.shuffle(group)
        selected.extend(group[:800])
    rng.shuffle(selected)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text("\n".join(json.dumps(row, ensure_ascii=False) for row in selected) + "\n", encoding="utf-8")
    print(f"Saved {len(selected)} rows to {OUT}")


if __name__ == "__main__":
    main()
