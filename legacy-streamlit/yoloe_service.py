"""Local YOLOE-26 text-prompt segmentation service for Gesture Score."""
from __future__ import annotations

import hashlib
import json
import re
import threading
import time
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

from PIL import Image

ROOT = Path(__file__).resolve().parent
STATIC = ROOT / "static"
MANIFEST = STATIC / "artwork_manifest.json"
GENERATED = STATIC / "generated"
HOST, PORT = "127.0.0.1", 8765
MODEL_NAME = "yoloe-26n-seg.pt"
CACHE_VERSION = "conf025-img640-v2"
_model = None
_model_lock = threading.Lock()
_jobs_lock = threading.Lock()
_jobs: dict[str, dict] = {}
_active_job: str | None = None
_inference_lock = threading.Lock()
PROMPT_CATEGORIES = {
    "person": "人物", "woman": "人物", "man": "人物", "people": "人物",
    "flower": "花卉", "flowers": "花卉", "rose": "花卉", "peony": "花卉",
    "water": "水景", "river": "水景", "boat": "水景", "sea": "水景",
    "tree": "植物", "plant": "植物", "plants": "植物", "leaf": "植物",
    "building": "建筑", "house": "建筑", "church": "建筑",
    "animal": "动物", "bird": "动物", "horse": "动物", "dog": "动物",
    "still life": "静物", "fruit": "静物", "vase": "静物",
    "sky": "天空", "cloud": "天空", "clouds": "天空",
    "landscape": "风景", "mountain": "风景", "field": "风景",
}


def manifest_records():
    return json.loads(MANIFEST.read_text(encoding="utf-8"))


def load_model():
    global _model
    if _model is None:
        with _model_lock:
            if _model is None:
                try:
                    from ultralytics import YOLOE
                except ImportError as exc:
                    raise RuntimeError("YOLOE is not installed. Install the project requirements.txt dependencies first.") from exc
                try:
                    _model = YOLOE(MODEL_NAME)
                except Exception as exc:
                    raise RuntimeError(f"Could not load YOLOE-26-seg weights: {str(exc)[:300]}") from exc
    return _model


def health():
    try:
        import torch
        torch_ok = True
        device = "CUDA" if torch.cuda.is_available() else "CPU"
    except ImportError:
        torch_ok, device = False, "not installed"
    try:
        import importlib.util
        ultralytics_ok = importlib.util.find_spec("ultralytics") is not None
    except (ImportError, ValueError):
        ultralytics_ok = False
    return {"service": "Gesture Score YOLOE-26-seg", "torch_installed": torch_ok,
            "ultralytics_installed": ultralytics_ok, "device": device,
            "model_loaded": _model is not None, "model": MODEL_NAME}


def run_job(job_id: str, query: str, records: list[dict], folder: Path):
    global _active_job
    try:
        model = load_model()
        with _inference_lock:
            model.set_classes([query])
        results = []
        index_path = folder / "index.json"
        for position, record in enumerate(records, start=1):
            with _jobs_lock:
                job = _jobs.get(job_id)
                if not job or job.get("cancelled"):
                    return
                job["progress"] = position - 1
                job["total"] = len(records)
            name = Path(record.get("image", "")).name
            image_path = STATIC / "artworks" / name
            try:
                with Image.open(image_path) as opened:
                    original = opened.convert("RGB")
                with _inference_lock:
                    prediction = model.predict(original, verbose=False, conf=0.25,
                                               imgsz=640, retina_masks=True, max_det=4)
                result = prediction[0]
                if result.masks is not None and len(result.masks.data):
                    scores = result.boxes.conf.detach().float().cpu().numpy() if result.boxes is not None else None
                    choice = int(scores.argmax()) if scores is not None and len(scores) else 0
                    mask_data = result.masks.data[choice].detach().float().cpu().numpy()
                    binary = Image.fromarray((mask_data > 0.5).astype("uint8") * 255, mode="L")
                    if binary.size != original.size:
                        binary = binary.resize(original.size, Image.Resampling.NEAREST)
                    bounds = binary.getbbox()
                    if bounds:
                        rgba = original.convert("RGBA")
                        rgba.putalpha(binary)
                        cutout = rgba.crop(bounds)
                        slug = re.sub(r"[^a-zA-Z0-9_-]+", "_", record["id"])[:120]
                        cut_name = f"{slug}.png"
                        preview_name = f"{slug}.webp"
                        cutout.save(folder / cut_name, format="PNG", optimize=True)
                        overlay = Image.new("RGB", original.size, (255, 104, 72))
                        tinted = Image.composite(overlay, original, binary.point(lambda p: int(p * 0.48)))
                        tinted.thumbnail((420, 420), Image.Resampling.LANCZOS)
                        tinted.save(folder / preview_name, "WEBP", quality=78, method=4)
                        categories = record.get("categories", [])
                        prompt_category = PROMPT_CATEGORIES.get(query.casefold(), categories[0] if categories else "元素")
                        score = float(scores[choice]) if scores is not None and len(scores) else 0.0
                        item = {"id": f"yolo-{job_id}-{slug}", "name": f"{record['title']} · {query}",
                                "cat": prompt_category, "tags": f"{query} {record['title']} {record.get('artist','')}",
                                "image": f"/app/static/generated/{folder.name}/{cut_name}",
                                "preview": f"/app/static/generated/{folder.name}/{preview_name}",
                                "sourceArtwork": record["title"], "artist": record.get("artist", ""),
                                "institution": record.get("institution", ""), "source": record.get("source", ""),
                                "license": record.get("license", ""), "prompt": query,
                                "score": round(score, 3), "segmentation": "YOLOE-26-seg"}
                        results.append(item)
            except Exception as exc:
                with _jobs_lock:
                    job = _jobs.get(job_id)
                    if job:
                        job["last_error"] = str(exc)[:180]
            with _jobs_lock:
                job = _jobs.get(job_id)
                if job:
                    job["progress"] = position
                    job["items"] = results.copy()
            # Yield briefly so status requests remain responsive on CPU-only systems.
            time.sleep(0.003)
        temp_index = folder / "index.tmp"
        temp_index.write_text(json.dumps(results, ensure_ascii=False), encoding="utf-8")
        temp_index.replace(index_path)
        with _jobs_lock:
            if job_id in _jobs:
                _jobs[job_id].update(status="complete", items=results, progress=len(records))
    except Exception as exc:
        with _jobs_lock:
            if job_id in _jobs:
                _jobs[job_id].update(status="error", error=str(exc)[:500])
    finally:
        with _jobs_lock:
            if _active_job == job_id:
                _active_job = None


def start_job(query: str):
    global _active_job
    records = manifest_records()
    query = query.strip()[:100]
    if not query:
        raise ValueError("Enter an element in the search field.")
    digest = hashlib.sha1((query.casefold() + "|" + str(len(records)) + "|" + CACHE_VERSION).encode()).hexdigest()[:12]
    folder = GENERATED / digest
    folder.mkdir(parents=True, exist_ok=True)
    with _jobs_lock:
        if _active_job and _active_job in _jobs:
            _jobs[_active_job]["cancelled"] = True
            _jobs[_active_job]["status"] = "cancelled"
    cached = folder / "index.json"
    if cached.is_file():
        items = json.loads(cached.read_text(encoding="utf-8"))
        with _jobs_lock:
            _jobs[digest] = {"query": query, "status": "complete", "progress": len(records),
                             "total": len(records), "items": items, "created": time.time()}
        return digest, True
    with _jobs_lock:
        _jobs[digest] = {"query": query, "status": "loading", "progress": 0,
                         "total": len(records), "items": [], "created": time.time()}
        _active_job = digest
    thread = threading.Thread(target=run_job, args=(digest, query, records, folder), daemon=True)
    thread.start()
    return digest, False


class Handler(BaseHTTPRequestHandler):
    def _send(self, status, payload):
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        origin = self.headers.get("Origin", "")
        # Streamlit automatically moves to the next open port (for example
        # 8502) when 8501 is already occupied. Allow only the local origins
        # used by this app, so the browser can call the adjacent model service.
        parsed_origin = urlparse(origin)
        local_origin = (
            parsed_origin.scheme == "http"
            and parsed_origin.hostname in {"localhost", "127.0.0.1"}
            and parsed_origin.port is not None
            and 8501 <= parsed_origin.port <= 8599
            and not parsed_origin.path
        )
        if local_origin:
            self.send_header("Access-Control-Allow-Origin", origin)
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.end_headers()
        self.wfile.write(data)

    def do_OPTIONS(self):
        self._send(204, {})

    def do_GET(self):
        if self.path == "/health":
            self._send(200, health())
            return
        if self.path.startswith("/job/"):
            parts = self.path.split("?")[0].split("/")
            job_id = parts[-1]
            try:
                since = int(self.path.split("since=", 1)[1].split("&", 1)[0]) if "since=" in self.path else 0
            except ValueError:
                since = 0
            with _jobs_lock:
                job = _jobs.get(job_id)
                if job:
                    payload = {k: v for k, v in job.items() if k not in ("cancelled", "items")}
                    payload["items"] = job.get("items", [])[since:]
                    payload["next"] = len(job.get("items", []))
                else:
                    payload = None
            self._send(200 if payload else 404, payload or {"detail": "Job not found"})
            return
        self._send(404, {"detail": "Not found"})

    def do_POST(self):
        if self.path != "/segment-library":
            self._send(404, {"detail": "Not found"})
            return
        try:
            body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", "0"))))
            job_id, cached = start_job(str(body.get("query", "")))
            with _jobs_lock:
                job = _jobs[job_id]
                payload = {k: v for k, v in job.items() if k not in ("items", "cancelled")}
                payload.update(job_id=job_id, cached=cached)
            self._send(200, payload)
        except Exception as exc:
            self._send(400, {"detail": str(exc)[:400]})

    def log_message(self, fmt, *args):
        print("[YOLOE-26] " + fmt % args)


if __name__ == "__main__":
    print(f"YOLOE-26 local service: http://{HOST}:{PORT}", flush=True)
    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()




