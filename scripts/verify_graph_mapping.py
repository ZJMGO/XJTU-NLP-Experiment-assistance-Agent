"""One-off browser regression check for attention cell-to-network mapping."""
from __future__ import annotations

import json
import re
import subprocess
import tempfile
from pathlib import Path

from lab.core import load_checkpoint, trace


ROOT = Path(__file__).resolve().parents[1]
EDGE = Path(r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe")
TEXT = "这家店很好但是服务态度差"


def main() -> None:
    model, vocab, _ = load_checkpoint()
    result = trace(model, vocab, TEXT)
    last = sum(result["valid"]) - 1
    assert last >= 9
    page = (ROOT / "web" / "graph.html").read_text(encoding="utf-8")
    page = page.replace('<script src="/graph.js?v=2"></script>',
                        f'<script>window.fetch=async()=>({{ok:true,json:async()=>({json.dumps(result, ensure_ascii=False)})}});</script>'
                        f'<script>{(ROOT / "web" / "graph.js").read_text(encoding="utf-8")}</script>')
    page = page.replace('<script src="/session.js"></script>', f'''<script>
      setTimeout(() => {{
        document.querySelector('[data-cell="0,{last}"]')?.click();
        const selected = document.querySelector('.edge.attn.running');
        const mini = document.querySelector('.mini-cell.selected');
        const query = document.querySelector('.input-node.query');
        const source = document.querySelector('.input-node.tagged');
        const ok = selected?.querySelector('title')?.textContent.includes('查询「这」读取「差」')
          && mini?.dataset.mini === '0,{last}'
          && query?.dataset.tag === '0' && source?.dataset.tag === '{last}'
          && document.querySelectorAll('.edge.attn.running').length === 1;
        document.documentElement.dataset.mappingCheck = ok ? 'PASS' : 'FAIL';
      }}, 900);
    </script>''')
    with tempfile.TemporaryDirectory() as temp:
        path = Path(temp) / "graph-harness.html"
        path.write_text(page, encoding="utf-8")
        command = [str(EDGE), "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
                   f"--user-data-dir={Path(temp) / 'profile'}", "--virtual-time-budget=2200", "--dump-dom",
                   path.as_uri() + "?text=" + TEXT]
        run = subprocess.run(command, capture_output=True, timeout=35, text=True, encoding="utf-8", errors="replace")
        match = re.search(r'data-mapping-check="(PASS|FAIL)"', run.stdout)
        if not match or match.group(1) != "PASS":
            raise AssertionError(f"browser mapping check failed: {match and match.group(1)}; {run.stderr[-700:]}")
    print("attention cell 0,last -> query Q, source K/V, selected edge and mini matrix: PASS")


if __name__ == "__main__":
    main()
