"""Install-free smoke check of the submission ZIP using the Windows launcher.

Run with a Python environment containing requirements-core.lock.txt. The check
uses a temporary copy of Git HEAD, fresh accounts and an unoccupied port 8000.
"""
from __future__ import annotations

import hashlib
import http.cookiejar
import json
import os
import re
from pathlib import Path
import secrets
import socket
import subprocess
import sys
import tempfile
from urllib.parse import parse_qs, urlsplit
from urllib.request import build_opener, HTTPCookieProcessor, Request, urlopen
import zipfile


BASE = "http://127.0.0.1:8000"
ROOT = Path(__file__).resolve().parents[1]


def api(client, route, payload=None):
    body = None if payload is None else json.dumps(payload).encode("utf-8")
    request = Request(BASE + route, data=body, headers={"Content-Type": "application/json"})
    with client.open(request, timeout=30) as response:
        return json.load(response)


def verify(condition, message):
    if not condition:
        raise RuntimeError(message)


def exercise(checkout, env, invite):
    def start(*args):
        subprocess.run(["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass",
                        "-File", str(checkout / "start.ps1"), *args],
                       cwd=checkout, env=env, check=True, timeout=100)

    def health():
        with urlopen(BASE + "/api/health", timeout=3) as response:
            return json.load(response)

    teacher = build_opener(HTTPCookieProcessor(http.cookiejar.CookieJar()))
    student = build_opener(HTTPCookieProcessor(http.cookiejar.CookieJar()))
    identity = hashlib.sha256(str(checkout.resolve()).lower().encode()).hexdigest()[:16]
    try:
        start()
        first = health()
        verify(first["instance"] == identity and first["status"] == "ok", "Wrong health identity")
        canonical = "/model-lab.html?topic=ibm"
        with student.open(BASE + "/review.html?topic=ibm", timeout=10) as page:
            login = page.geturl()
            verify(urlsplit(login).path == "/login.html" and
                   parse_qs(urlsplit(login).query).get("next") == [canonical],
                   "Old model link lost its destination at login")
        for client, username in [(student, "demo_student"), (teacher, "demo_teacher")]:
            api(client, "/api/auth/register", {"username": username, "password": secrets.token_urlsafe(18),
                                               "invite_code": invite})
        with student.open(BASE + "/experiments.html", timeout=10) as page:
            verify("课程实验" in page.read().decode(), "Course catalog not available")
        with student.open(login, timeout=10) as lab:
            verify(lab.geturl() == BASE + canonical, "Login did not return to the model lab")
            html = lab.read().decode("utf-8")
        verify('id="review-controls"' in html, "Model lab controls missing")
        for asset in re.findall(r'(?:src|href)="(/review[\w.-]*\.(?:js|css)\?v=\d+)"', html):
            with student.open(BASE + asset, timeout=10) as response:
                verify(response.status == 200 and response.read(1), "Missing model lab asset " + asset)
        for route, destination, client in [
            ("/review.html", "/models.html", student),
            ("/model-lab.html?topic=missing", "/models.html", student),
            ("/login.html?review=ibm", canonical, student),
            ("/admin.html", "/experiments.html", student),
            ("/login.html", "/admin.html", teacher),
        ]:
            with client.open(BASE + route, timeout=10) as page:
                verify(page.geturl() == BASE + destination, "Unexpected destination for " + route)
        trace = api(student, "/api/trace", {"text": "服务很好"})
        verify(trace["model"]["id"] == "transformer" and len(trace["output"]["probabilities"]) == 3,
               "Bundled Transformer checkpoint did not produce a prediction")
        prediction = "我要核对这句话中未见组合的计数。"
        stage = api(student, "/api/lesson/ngram", {"action": "predict", "prediction": prediction})
        verify(stage["stage"] == 1, "Student prediction was not saved")
        baseline = api(student, "/api/lesson/ngram", {"action": "baseline"})
        verify(baseline["baseline"]["trace"]["zero_probability_steps"] > 0, "Missing corpus evidence")
        task = api(teacher, "/api/experiment-pages", {"action": "create", "scope": "class", "title": "未见词对",
                                                      "body": "比较平滑前后的概率。", "course": "ngram"})["page"]
        custom_title = "我的平滑实验"
        api(student, "/api/course-catalog", {"scope": "personal", "course": "ngram", "title": custom_title,
                                             "body": "", "hidden": False, "version": 0})
        start("-Restart")
        second = health()
        verify(second["instance"] == identity and second["pid"] != first["pid"], "Restart not observed")
        saved = api(student, "/api/lesson/ngram")
        verify(saved["stage"] == 2 and saved["prediction"] == prediction, "Progress lost at restart")
        shared = api(student, "/api/experiment-pages")["pages"]
        verify(any(row["id"] == task["id"] and not row["editable"] for row in shared),
               "Published task unavailable to student after restart")
        settings = api(student, "/api/course-catalog")["personal_settings"]
        verify(settings["ngram"]["title"] == custom_title, "Personal course title lost at restart")
        api(teacher, "/api/experiment-pages", {"action": "delete", "id": task["id"], "version": task["version"]})
        verify(api(student, "/api/lesson/ngram")["stage"] == 2, "Task deletion affected course progress")
        students = api(teacher, "/api/admin/students")["students"]
        record = next(s for s in students if s["username"] == "demo_student")
        detail = api(teacher, "/api/admin/students/" + record["id"])
        verify("demo_student" in json.dumps(detail), "Teacher could not read the student detail")
    finally:
        try:
            owned = health()
        except OSError:
            owned = {}
        if owned.get("service") == "nlp-whylab" and owned.get("instance") == identity:
            pid = int(owned["pid"])
            # Only the listener belonging to this temporary project can be stopped.
            command = (f"$listener=Get-NetTCPConnection -LocalPort 8000 -State Listen; "
                       f"if ($listener.OwningProcess -eq {pid}) {{ "
                       f"$p=Get-Process -Id {pid}; $p.Kill(); $p.WaitForExit() }}")
            subprocess.run(["powershell.exe", "-NoProfile", "-Command", command], check=True)


def main():
    verify(os.name == "nt", "This check exercises the Windows PowerShell launcher")
    try:
        connection = socket.create_connection(("127.0.0.1", 8000), timeout=3)
    except ConnectionRefusedError:
        pass
    else:
        connection.close()
        raise RuntimeError("Port 8000 is occupied. Run this check on an idle machine.")
    with tempfile.TemporaryDirectory(prefix="WhyLab ZIP ") as directory:
        work = Path(directory)
        archive = work / "submission.zip"
        checkout = work / "课程 提交"
        subprocess.run([sys.executable, str(ROOT / "scripts/package_submission.py"), "--output", str(archive)],
                       cwd=ROOT, check=True)
        with zipfile.ZipFile(archive) as source:
            source.extractall(checkout)
        config = checkout / "config.local.ps1"
        verify(not config.exists() and not (checkout / "artifacts/auth.sqlite3").exists(),
               "Archive contains local runtime data")
        invite = secrets.token_urlsafe(18)
        config.write_text((checkout / "config.example.ps1").read_text(encoding="utf-8")
                          + f'\n$env:NLP_INVITE_CODE = "{invite}"\n'
                          + '$env:NLP_TEACHER_USERNAMES = "demo_teacher"\n', encoding="utf-8-sig")
        env = os.environ.copy()
        env["PATH"] = str(Path(sys.executable).parent) + os.pathsep + env["PATH"]
        exercise(checkout, env, invite)
    print("ZIP deployment passed: startup, teacher and student registration, local inference, "
          "saved progress, restart and teacher detail.")


if __name__ == "__main__":
    main()
