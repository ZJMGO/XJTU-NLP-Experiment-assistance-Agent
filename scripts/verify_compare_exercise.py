"""One-off browser regression check for the A/B exercise."""
from __future__ import annotations

import json
import re
import subprocess
import tempfile
from pathlib import Path

from lab.training_compare import compare_training_runs


ROOT = Path(__file__).resolve().parents[1]
EDGE = Path(r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe")


def record(number: int, batch: int, rate: float, f1: float) -> dict:
    return {"run": number, "epochs": 3, "batch_size": batch, "learning_rate": rate,
            "final": {"train_loss": 0.8, "train_accuracy": 0.7,
                      "valid_accuracy": f1 + 0.01, "macro_f1": f1,
                      "confusion": [[80, 40, 40], [25, 95, 40], [30, 40, 90]]}}


def main() -> None:
    controlled = compare_training_runs([record(1, 32, .002, .52), record(2, 32, .004, .56)], 1, 2)
    mixed = compare_training_runs([record(1, 32, .002, .52), record(2, 16, .004, .56)], 1, 2)
    page = (ROOT / "web" / "index.html").read_text(encoding="utf-8")
    css = "\n".join((ROOT / "web" / name).read_text(encoding="utf-8") for name in
                    ("graph.css", "article.css", "course-map.css", "training-code.css", "practice.css", "agent.css", "session.css"))
    page = page.replace("</head>", f"<style>{css}</style></head>")
    page = re.sub(r'<script src="[^"]+"></script>', '', page)
    setup = f'''<script>
      window.comparisonFixture = {json.dumps(controlled, ensure_ascii=False)};
      window.fetch = async (url) => ({{ok:true,json:async()=>url.includes('/coach')
        ? {{feedback:'请核对中性类 F1 与你的假设是否一致',probe_status:'未提交单句回放'}} : window.comparisonFixture}});
    </script>'''
    check = f'''<script>
      async function verifyCase(data) {{
        window.comparisonFixture = data;
        for (const [id, value] of [['compare-hypothesis','改变学习率可能改善模型验证表现'],
          ['compare-prediction','预计验证 Macro-F1 和中性类 F1 上升'],
          ['compare-falsifier','如果验证 Macro-F1 下降则质疑假设']]) document.getElementById(id).value = value;
        document.querySelector('#compare-load').click();
        await new Promise(resolve => setTimeout(resolve, 80));
        const locked = document.querySelector('#compare-hypothesis').readOnly &&
          !document.querySelector('#compare-exercise').hidden &&
          document.querySelector('#compare-evidence').textContent.includes('各类别验证 F1');
        for (const [id, value] of [['compare-observation','B 的验证 Macro-F1 较高但仍需看类别分数'],
          ['compare-alternative','可能有其它参数差异或者中性类变差'],
          ['compare-next-test','固定其它条件仅改变学习率继续比较']]) document.getElementById(id).value = value;
        document.querySelector('#compare-check').click();
        await new Promise(resolve => setTimeout(resolve, 80));
        return locked && document.querySelector('#compare-feedback').textContent.includes('中性类 F1');
      }}
      setTimeout(async () => {{
        document.dispatchEvent(new CustomEvent('nlp-training-history', {{detail:{{experiments:[{{run:1,epochs:3,batch_size:32,learning_rate:.002}},{{run:2,epochs:3,batch_size:32,learning_rate:.004}}]}}}}));
        document.querySelector('#compare-load').click();
        const gated = document.querySelector('#compare-status').textContent.includes('先写下可检验的假设');
        const one = await verifyCase({json.dumps(controlled, ensure_ascii=False)});
        document.querySelector('#compare-reset-plan').click();
        const two = await verifyCase({json.dumps(mixed, ensure_ascii=False)});
        document.documentElement.dataset.exerciseCheck = gated && one && two ? 'PASS' : 'FAIL';
        document.querySelector('.run-compare').scrollIntoView();
        const region = document.querySelector('.run-compare').getBoundingClientRect();
        document.documentElement.dataset.layoutCheck = region.width > 500 && region.top < 900 && region.bottom > 0 ? 'PASS' : 'FAIL';
      }}, 100);
    </script>'''
    page = page.replace('</body>', setup + '<script>' + (ROOT / 'web' / 'training-code.js').read_text(encoding='utf-8') + '</script>' + check + '</body>')
    with tempfile.TemporaryDirectory() as temp:
        path = Path(temp) / "compare-harness.html"
        path.write_text(page, encoding="utf-8")
        command = [str(EDGE), "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
                   f"--user-data-dir={Path(temp) / 'profile'}", "--window-size=1440,1000",
                   "--virtual-time-budget=3200", "--dump-dom", path.as_uri()]
        run = subprocess.run(command, capture_output=True, timeout=35, text=True, encoding="utf-8", errors="replace")
        match = re.search(r'data-exercise-check="(PASS|FAIL)"', run.stdout)
        layout = re.search(r'data-layout-check="(PASS|FAIL)"', run.stdout)
        if not match or match.group(1) != "PASS" or not layout or layout.group(1) != "PASS":
            raise AssertionError(f"browser exercise or layout check failed: {match and match.group(1)}, {layout and layout.group(1)}; {run.stderr[-700:]}")
    print("precommit prediction, class evidence and Agent critique for both A/B cases: PASS")


if __name__ == "__main__":
    main()
