import asyncio
import base64
import json
import subprocess
import time
import urllib.request
from pathlib import Path

import websockets


async def main():
    edge = Path(r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe")
    profile = Path(__file__).parent / ".edge-cdp-profile"
    process = subprocess.Popen([
        str(edge), "--headless=new", "--disable-gpu", "--no-first-run",
        "--remote-allow-origins=*", "--remote-debugging-port=9227",
        "--window-size=1320,820", f"--user-data-dir={profile}", "http://127.0.0.1:8000/#agent",
    ], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for _ in range(40):
            try:
                tabs = json.load(urllib.request.urlopen("http://127.0.0.1:9227/json", timeout=1))
                tab = next(t for t in tabs if t.get("type") == "page")
                break
            except Exception:
                await asyncio.sleep(.25)
        else:
            raise RuntimeError("CDP did not start")
        async with websockets.connect(tab["webSocketDebuggerUrl"], origin="http://localhost") as ws:
            await asyncio.sleep(5)
            await ws.send(json.dumps({"id": 3, "method": "Runtime.evaluate", "params": {"expression": "document.getElementById('agent-inspect').click()"}}))
            await ws.send(json.dumps({"id": 8, "method": "Runtime.evaluate", "params": {"expression": "JSON.stringify({prompt:document.getElementById('agent-journal-status').textContent,links:document.querySelectorAll('.evidence-jumps button').length})", "returnByValue": True}}))
            while True:
                result = json.loads(await ws.recv())
                if result.get("id") == 8:
                    print(ascii(result))
                    break
            await ws.send(json.dumps({"id": 9, "method": "Runtime.evaluate", "params": {"expression": "document.getElementById('agent-hypothesis').value='我预计去掉 mask 后 PAD 列会获得非零注意力，预测类别可能不变。'; document.getElementById('agent-inspect').click()"}}))
            await asyncio.sleep(2)
            expression = "JSON.stringify({ready:document.readyState,hash:location.hash,status:document.getElementById('agent-status')?.textContent,evidence:document.getElementById('agent-evidence-body')?.textContent.slice(0,280),links:document.querySelectorAll('.evidence-jumps button').length,source:document.getElementById('source-text')?.textContent})"
            await ws.send(json.dumps({"id": 1, "method": "Runtime.evaluate", "params": {"expression": expression, "returnByValue": True}}))
            while True:
                result = json.loads(await ws.recv())
                if result.get("id") == 1:
                    print(ascii(result))
                    break
            await ws.send(json.dumps({"id": 10, "method": "Runtime.evaluate", "params": {"expression": "document.getElementById('agent-reflection').value='我看到使用 mask 时 PAD 总权重为 0，去掉 mask 后大于 0，但这次预测类别仍然没有变。'; document.getElementById('agent-save-reflection').click(); JSON.stringify({recorded:document.getElementById('agent-journal-result').textContent})", "returnByValue": True}}))
            while True:
                result = json.loads(await ws.recv())
                if result.get("id") == 10:
                    print(ascii(result))
                    break
            await ws.send(json.dumps({"id": 2, "method": "Page.captureScreenshot", "params": {"format": "png"}}))
            while True:
                result = json.loads(await ws.recv())
                if result.get("id") == 2:
                    (Path(__file__).parent / "agent-panel-preview.png").write_bytes(base64.b64decode(result["result"]["data"]))
                    break
            await ws.send(json.dumps({"id": 4, "method": "Runtime.evaluate", "params": {"expression": "document.querySelector('.evidence-jumps button')?.click(); JSON.stringify({step:document.getElementById('step-number')?.textContent,mode:document.getElementById('mode-focus')?.className})", "returnByValue": True}}))
            while True:
                result = json.loads(await ws.recv())
                if result.get("id") == 4:
                    print(ascii(result))
                    break
            await ws.send(json.dumps({"id": 5, "method": "Runtime.evaluate", "params": {"expression": "document.dispatchEvent(new CustomEvent('nlp-training-complete')); JSON.stringify({inspectDisabled:document.getElementById('agent-inspect').disabled,sendDisabled:document.getElementById('agent-send').disabled,evidence:document.getElementById('agent-evidence-body').textContent})", "returnByValue": True}}))
            while True:
                result = json.loads(await ws.recv())
                if result.get("id") == 5:
                    print(ascii(result))
                    break
            await ws.send(json.dumps({"id": 6, "method": "Runtime.evaluate", "params": {"expression": "document.getElementById('run-graph').click()"}}))
            await asyncio.sleep(2)
            await ws.send(json.dumps({"id": 7, "method": "Runtime.evaluate", "params": {"expression": "JSON.stringify({inspectDisabled:document.getElementById('agent-inspect').disabled,text:document.getElementById('source-text').textContent})", "returnByValue": True}}))
            while True:
                result = json.loads(await ws.recv())
                if result.get("id") == 7:
                    print(ascii(result))
                    break
    finally:
        process.terminate()


asyncio.run(main())
