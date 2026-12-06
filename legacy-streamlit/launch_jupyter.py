from __future__ import annotations

import importlib.util
import os
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
import webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent
APP = ROOT / "app.py"
YOLO = ROOT / "yoloe_service.py"
LOGS = ROOT / "logs"
MODEL_URL = "http://127.0.0.1:8765/health"


def get_status(url: str, timeout: float = 0.8) -> bool:
    try:
        with urllib.request.urlopen(url, timeout=timeout) as response:
            return response.status == 200
    except Exception:
        return False


def port_is_free(port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        try:
            sock.bind(("127.0.0.1", port))
            return True
        except OSError:
            return False


def start_hidden(args: list[str], cwd: Path, log_path: Path) -> subprocess.Popen:
    LOGS.mkdir(exist_ok=True)
    log_file = open(log_path, "ab")
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0) | getattr(subprocess, "DETACHED_PROCESS", 0)
    try:
        return subprocess.Popen(
            args,
            cwd=str(cwd),
            stdin=subprocess.DEVNULL,
            stdout=log_file,
            stderr=subprocess.STDOUT,
            creationflags=flags,
            close_fds=True,
        )
    finally:
        log_file.close()


def wait_for(url: str, seconds: float = 20.0) -> bool:
    deadline = time.time() + seconds
    while time.time() < deadline:
        if get_status(url):
            return True
        time.sleep(0.25)
    return False


def check_python_packages() -> list[str]:
    packages = {"streamlit": "streamlit", "PIL": "Pillow", "ultralytics": "Ultralytics"}
    return [label for module, label in packages.items() if importlib.util.find_spec(module) is None]


def ensure_yolo_service() -> None:
    if get_status(MODEL_URL):
        print("YOLOE service is already running on port 8765.")
        return
    if not port_is_free(8765):
        raise RuntimeError("Port 8765 is occupied by another program. Close that program and launch again.")
    proc = start_hidden([sys.executable, str(YOLO)], ROOT, LOGS / "yoloe.log")
    if not wait_for(MODEL_URL, 30):
        raise RuntimeError(
            "YOLOE service did not start. Open logs\\yoloe.log for details. "
            f"Service process id: {proc.pid}"
        )
    print(f"YOLOE service ready (PID {proc.pid}) at http://127.0.0.1:8765.")


def choose_site_port() -> tuple[int, bool]:
    ports = [8502, 8501, *range(8503, 8600)]
    for port in ports:
        if get_status(f"http://127.0.0.1:{port}/_stcore/health"):
            return port, False
    for port in ports:
        if port_is_free(port):
            return port, True
    raise RuntimeError("No free local port between 8501 and 8599. Close an old Streamlit window and try again.")


def log_tail(path: Path, limit: int = 18) -> str:
    try:
        return "\n".join(path.read_text(encoding="utf-8", errors="replace").splitlines()[-limit:])
    except OSError:
        return "(no log output yet)"


def main() -> int:
    missing = check_python_packages()
    if missing:
        print("Missing Python packages: " + ", ".join(missing))
        print("Run setup_environment.bat once, then open this launcher again.")
        return 2
    if not APP.exists() or not YOLO.exists() or not (ROOT / "static" / "artwork_manifest.json").exists():
        print("The website files or painting library are missing from this folder.")
        return 2

    try:
        ensure_yolo_service()
        port, needs_start = choose_site_port()
        url = f"http://127.0.0.1:{port}/"
        if needs_start:
            proc = start_hidden(
                [
                    sys.executable,
                    "-m",
                    "streamlit",
                    "run",
                    str(APP),
                    "--server.address=127.0.0.1",
                    f"--server.port={port}",
                    "--server.headless=true",
                    "--browser.gatherUsageStats=false",
                ],
                ROOT,
                LOGS / "website.log",
            )
            if not wait_for(f"http://127.0.0.1:{port}/_stcore/health", 30):
                raise RuntimeError(
                    "The website did not start. Open logs\\website.log for details. "
                    f"Website process id: {proc.pid}"
                )
            print(f"Website ready (PID {proc.pid}) at {url}.")
        else:
            print(f"Website is already running at {url}; reusing the existing instance.")

        webbrowser.open(url)
        print("Both the website and YOLOE segmentation service are ready.")
        print("Keep this folder as the project source of truth; edits here are used on every launch.")
        return 0
    except Exception as exc:
        print(f"Startup failed: {exc}")
        return 1


if __name__ == "__main__":
    raise SystemExit(main())



