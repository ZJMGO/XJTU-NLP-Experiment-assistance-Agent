"""Run Python and Node regressions; HTTP fixtures only listen on port 8000."""
from __future__ import annotations

import argparse
import http.server
import os
import re
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
TEST_PORT = 8000


def check_asset_versions() -> None:
    """Catch cache-version drift between pages and shared dynamic loaders."""
    versions = {}
    for path in (ROOT / "web").glob("*"):
        if path.suffix not in (".html", ".js"):
            continue
        source = path.read_text(encoding="utf-8")
        references = re.findall(r'/(\w[\w-]*\.(?:js|css))(?:\?v=(\d+))?[\"\']', source)
        references += re.findall(r"load(?:Style|Script)\('([\w-]+\.(?:js|css))',(\d+)", source)
        for name, version in references:
            versions.setdefault(name, set()).add(version or "unversioned")
    drift = sorted(name for name, values in versions.items() if len(values) > 1)
    if drift:
        raise RuntimeError("Inconsistent static resource versions: " + ", ".join(drift))


class SinglePortHTTPServer(http.server.ThreadingHTTPServer):
    """Map historical ephemeral HTTP fixtures to the project's one test port."""

    def __init__(self, server_address, handler, *args, **kwargs):
        host, port = server_address
        if host != "127.0.0.1" or port not in (0, TEST_PORT):
            raise ValueError("HTTP tests must use 127.0.0.1:8000")
        super().__init__((host, TEST_PORT), handler, *args, **kwargs)


def require_free_test_port() -> None:
    try:
        # Windows may delay the refusal for a closed loopback port beyond 0.5s.
        connection = socket.create_connection(("127.0.0.1", TEST_PORT), timeout=3)
    except ConnectionRefusedError:
        return
    except OSError as error:
        # A timeout or another network error does not establish that the port is free.
        raise RuntimeError(f"Cannot verify port {TEST_PORT}: {error}") from error
    connection.close()
    raise RuntimeError("Port 8000 is in use. Stop the project service before Python HTTP tests; no process was stopped.")


def run_python(pattern: str) -> bool:
    require_free_test_port()
    sys.path.insert(0, str(ROOT))
    from lab import auth

    # This CLI runs in its own process. Redirect account and model storage
    # before discovery imports lab.server and initializes its account store.
    with (
        tempfile.TemporaryDirectory() as temporary,
        patch.multiple(auth, AUTH_DB=Path(temporary) / "auth.sqlite3", USER_ROOT=Path(temporary) / "users"),
        patch.object(http.server, "ThreadingHTTPServer", SinglePortHTTPServer),
    ):
        suite = unittest.defaultTestLoader.discover(str(ROOT / "tests"), pattern=pattern)
        if not suite.countTestCases():
            raise RuntimeError(f"No Python tests match {pattern!r}")
        return unittest.TextTestRunner(verbosity=2).run(suite).wasSuccessful()


def resolve_node(explicit: str | None) -> str:
    executable = explicit or os.getenv("NODE_BINARY") or shutil.which("node")
    if not executable or not shutil.which(executable):
        raise RuntimeError("Node.js is required. Install Node 22 or set NODE_BINARY to its executable.")
    return str(executable)


def run_node(executable: str) -> bool:
    checks = [[executable, "--check", str(path)] for path in sorted((ROOT / "web").glob("*.js"))]
    checks.extend([executable, str(path)] for path in sorted((ROOT / "tests").glob("test_*.cjs")))
    # This regression file exercises both shared lesson implementations.
    checks.append([executable, str(ROOT / "tests" / "test_bpe_experiment.cjs"), "--word2vec"])
    successful = True
    for command in checks:
        print("Checking " + " ".join(command[1:]), flush=True)
        if subprocess.run(command, cwd=ROOT, check=False).returncode:
            successful = False
    return successful


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--node-only", action="store_true", help="Run JavaScript syntax and regressions without using a server port")
    group.add_argument("--python-only", action="store_true", help="Run Python unit/interface tests on port 8000")
    parser.add_argument("--pattern", default="test_*.py", help="Python unittest discovery pattern")
    parser.add_argument("--node", help="Node executable (also configurable with NODE_BINARY)")
    args = parser.parse_args(argv)
    os.chdir(ROOT)
    try:
        check_asset_versions()
        executable = None if args.python_only else resolve_node(args.node)
        python_ok = True if args.node_only else run_python(args.pattern)
        node_ok = True if args.python_only else run_node(executable)
        return 0 if python_ok and node_ok else 1
    except (OSError, RuntimeError) as error:
        print(f"Check failed: {error}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
