"""Local-only scene generation bridge for the Gesture Score web app.

Accepts a scene ZIP, optionally expands/inpaints it through a local ComfyUI API,
then runs Apple's SHARP CLI to create a Gaussian PLY. Depth Anything V2 is used
when the Transformers package is installed. No remote generation API is called.
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import threading
import time
import uuid
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path, PurePosixPath
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, urlencode, urlparse
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "static" / "generated_scenes"
OUT.mkdir(parents=True, exist_ok=True)
os.environ.setdefault("TORCH_HOME", str(ROOT / "local_models" / "torch"))
os.environ.setdefault("HF_HOME", str(ROOT / "local_models" / "huggingface"))
PORT = int(os.environ.get("GESTURE_SCENE_PORT", "8766"))
COMFY = os.environ.get("COMFYUI_URL", "http://127.0.0.1:8188").rstrip("/")
JOBS: dict[str, dict] = {}
LOCK = threading.Lock()


def _json(url: str, payload=None, timeout=20):
    body = None if payload is None else json.dumps(payload).encode("utf-8")
    req = Request(url, data=body, headers={"Content-Type": "application/json"} if body else {})
    with urlopen(req, timeout=timeout) as response:
        return json.loads(response.read().decode("utf-8"))


def _comfy_check():
    try:
        info = _json(f"{COMFY}/object_info/CheckpointLoaderSimple", timeout=3)
        node = info.get("CheckpointLoaderSimple", {})
        checkpoints = node.get("input", {}).get("required", {}).get("ckpt_name", [[]])[0]
        return {"online": True, "checkpoints": checkpoints}
    except Exception as exc:
        return {"online": False, "error": str(exc)}


def _sharp_exe():
    configured = os.environ.get("GESTURE_SHARP_EXE")
    candidates = [Path(configured)] if configured else []
    candidates += [ROOT / ".venv" / "Scripts" / "sharp.exe", ROOT / ".venv" / "Scripts" / "sharp"]
    for candidate in candidates:
        if candidate and candidate.exists():
            return str(candidate)
    return shutil.which("sharp")


def _upload_comfy(path: Path) -> str:
    boundary = "----GestureScore" + uuid.uuid4().hex
    data = path.read_bytes()
    filename = f"gesture-score-{uuid.uuid4().hex[:10]}-{path.name}"
    body = (f"--{boundary}\r\nContent-Disposition: form-data; name=\"image\"; filename=\"{filename}\"\r\n"
            f"Content-Type: image/png\r\n\r\n").encode() + data + f"\r\n--{boundary}--\r\n".encode()
    req = Request(f"{COMFY}/upload/image?{urlencode({'overwrite': 'true'})}", data=body,
                  headers={"Content-Type": f"multipart/form-data; boundary={boundary}"})
    with urlopen(req, timeout=120) as response:
        result = json.loads(response.read().decode("utf-8"))
    return result["name"]


def _run_comfy_outpaint(folder: Path, image: Path, mask: Path, checkpoint: str, job: dict) -> Path:
    image_name = _upload_comfy(image)
    mask_name = _upload_comfy(mask)
    workflow = {
        "1": {"class_type": "CheckpointLoaderSimple", "inputs": {"ckpt_name": checkpoint}},
        "2": {"class_type": "LoadImage", "inputs": {"image": image_name}},
        "3": {"class_type": "LoadImage", "inputs": {"image": mask_name}},
        "4": {"class_type": "CLIPTextEncode", "inputs": {"text": "Continue this Impressionist painting as one coherent scene. Extend the visible brushwork, palette, lighting and perspective into the masked regions. Reconstruct a natural painterly background behind the cutout elements. No text, no frame, no new foreground collage objects.", "clip": ["1", 1]}},
        "5": {"class_type": "CLIPTextEncode", "inputs": {"text": "photorealistic, sharp digital vector art, text, watermark, border, duplicate foreground figures, collage fragments", "clip": ["1", 1]}},
        "6": {"class_type": "VAEEncodeForInpaint", "inputs": {"pixels": ["2", 0], "vae": ["1", 2], "mask": ["3", 1], "grow_mask_by": 8}},
        "7": {"class_type": "KSampler", "inputs": {"seed": int(time.time()) % 2_147_483_647, "steps": 24, "cfg": 6.0, "sampler_name": "dpmpp_2m", "scheduler": "karras", "denoise": 1.0, "model": ["1", 0], "positive": ["4", 0], "negative": ["5", 0], "latent_image": ["6", 0]}},
        "8": {"class_type": "VAEDecode", "inputs": {"samples": ["7", 0], "vae": ["1", 2]}},
        "9": {"class_type": "SaveImage", "inputs": {"images": ["8", 0], "filename_prefix": "gesture_score/expanded"}},
    }
    prompt_id = _json(f"{COMFY}/prompt", {"prompt": workflow, "client_id": "gesture-score-local"}, timeout=30)["prompt_id"]
    job["status"] = "expanding"
    job["message"] = "ComfyUI is locally inpainting the cutout gaps and expanding the scene margin."
    end = time.time() + 1800
    while time.time() < end:
        try:
            hist = _json(f"{COMFY}/history/{prompt_id}", timeout=10).get(prompt_id, {})
            outputs = hist.get("outputs", {})
            for node in outputs.values():
                images = node.get("images", [])
                if images:
                    item = images[0]
                    query = urlencode({"filename": item["filename"], "subfolder": item.get("subfolder", ""), "type": item.get("type", "output")})
                    with urlopen(f"{COMFY}/view?{query}", timeout=120) as response:
                        destination = folder / "expanded-background.png"
                        destination.write_bytes(response.read())
                    return destination
            if hist.get("status", {}).get("status_str") == "error":
                raise RuntimeError("ComfyUI reported a workflow error")
        except (HTTPError, URLError, TimeoutError):
            pass
        time.sleep(2)
    raise TimeoutError("Timed out waiting for local ComfyUI")


def _prepare_outpaint(job_id: str, folder: Path):
    from PIL import Image, ImageDraw, ImageStat

    job = JOBS[job_id]
    collage = Image.open(folder / "package" / "collage.png").convert("RGB")
    src_mask_path = folder / "package" / "comfyui-inpaint-mask.png"
    if not src_mask_path.exists():
        src_mask_path = folder / "package" / "inpaint-mask.png"
    src_mask = Image.open(src_mask_path).convert("RGBA")
    width, height = collage.size
    # Keep the output on a 64px grid so common diffusion VAEs preserve exact dimensions.
    new_w = ((round(width * 1.28) + 63) // 64) * 64
    new_h = ((round(height * 1.28) + 63) // 64) * 64
    pad_x, pad_y = (new_w - width) // 2, (new_h - height) // 2
    new_size = (new_w, new_h)
    border = Image.new("RGB", (max(2, width), max(2, height)), (226, 223, 211))
    edge_colors = []
    for x in range(width):
        edge_colors.append(collage.getpixel((x, 0)))
        edge_colors.append(collage.getpixel((x, height - 1)))
    for y in range(height):
        edge_colors.append(collage.getpixel((0, y)))
        edge_colors.append(collage.getpixel((width - 1, y)))
    mean = tuple(round(sum(c[i] for c in edge_colors) / len(edge_colors)) for i in range(3))
    canvas = Image.new("RGB", new_size, mean)
    canvas.paste(collage, (pad_x, pad_y))
    # ComfyUI's LoadImage output MASK is derived from inverse alpha: transparent = regenerate.
    mask = Image.new("RGBA", new_size, (0, 0, 0, 0))
    opaque = Image.new("RGBA", collage.size, (255, 255, 255, 255))
    # Keep only the original transparent cutout holes from the exported alpha mask.
    alpha = src_mask.getchannel("A")
    opaque.putalpha(alpha)
    mask.alpha_composite(opaque, (pad_x, pad_y))
    input_path, mask_path = folder / "outpaint-input.png", folder / "outpaint-mask.png"
    canvas.save(input_path)
    mask.save(mask_path)
    manifest_path = folder / "package" / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    for layer in manifest.get("layers", []):
        layer["quad"] = [[(q[0] * width + pad_x) / new_size[0], (q[1] * height + pad_y) / new_size[1]] for q in layer["quad"]]
    manifest["sourceCanvas"] = manifest.get("canvas", {"width": width, "height": height})
    manifest["canvas"] = {"width": new_size[0], "height": new_size[1]}
    manifest["outpaintPadding"] = {"x": pad_x, "y": pad_y}
    (folder / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    job["outpaint_input"] = str(input_path)
    job["outpaint_mask"] = str(mask_path)
    job["expanded_size"] = new_size
    return input_path, mask_path, manifest


def _run_depth(image_path: Path, output_path: Path, job: dict):
    try:
        import torch
        from transformers import pipeline
        job["message"] = "Running local Depth Anything V2 Small for a relative depth map."
        model = "depth-anything/Depth-Anything-V2-Small-hf"
        device = 0 if torch.cuda.is_available() else -1
        estimator = pipeline(task="depth-estimation", model=model, device=device)
        result = estimator(str(image_path))
        prediction = (result[0] if isinstance(result, list) else result)["depth"]
        prediction.save(output_path)
        return True
    except Exception as exc:
        job["depth_error"] = str(exc)
        return False


def _run_job(job_id: str, zip_path: Path):
    job = JOBS[job_id]
    folder = OUT / job_id
    package = folder / "package"
    try:
        job["status"] = "preparing"
        package.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(zip_path) as archive:
            for item in archive.infolist():
                name = PurePosixPath(item.filename.replace("\\", "/"))
                if name.is_absolute() or ".." in name.parts:
                    raise ValueError("Scene package contains an unsafe path")
            archive.extractall(package)
        if not (package / "collage.png").exists() or not (package / "manifest.json").exists():
            raise ValueError("This ZIP is not a Gesture Score scene package")
        input_path, mask_path, manifest = _prepare_outpaint(job_id, folder)
        comfy = _comfy_check()
        expanded = None
        if comfy["online"] and comfy["checkpoints"]:
            sharp_like = next((x for x in comfy["checkpoints"] if "inpaint" in x.lower()), comfy["checkpoints"][0])
            try:
                expanded = _run_comfy_outpaint(folder, input_path, mask_path, sharp_like, job)
                job["background_source"] = "ComfyUI local inpainting/outpainting"
            except Exception as exc:
                job["comfy_error"] = str(exc)
        else:
            job["comfy_error"] = "ComfyUI is not running on 127.0.0.1:8188 or has no checkpoint. Using the source collage as the scene image."
        if expanded is None:
            job["background_source"] = "Padded source collage (ComfyUI extension was skipped)"
        scene_image = expanded or input_path
        if expanded is None:
            # Save the padded source so the viewer still gets the original separate cutout layers.
            shutil.copy2(input_path, folder / "expanded-background.png")
        job["status"] = "depth"
        depth_ok = _run_depth(scene_image, folder / "depth.png", job)
        sharp = _sharp_exe()
        if not sharp:
            raise RuntimeError("Apple SHARP is not installed. Run setup_local_scene_ai.ps1, then restart this local service.")
        job["status"] = "gaussian"
        job["message"] = "Generating the local Gaussian PLY from the expanded scene image."
        sharp_in = folder / "sharp_input"
        sharp_out = folder / "sharp_output"
        sharp_in.mkdir(exist_ok=True)
        shutil.copy2(scene_image, sharp_in / "scene.png")
        env = os.environ.copy()
        env.setdefault("PYTHONUTF8", "1")
        env["TORCH_HOME"] = str(ROOT / "local_models" / "torch")
        env["HF_HOME"] = str(ROOT / "local_models" / "huggingface")
        proc = subprocess.run([sharp, "predict", "-i", str(sharp_in), "-o", str(sharp_out)],
                              cwd=ROOT, env=env, capture_output=True, text=True, timeout=1800)
        job["sharp_log"] = (proc.stdout + "\n" + proc.stderr)[-6000:]
        ply = next(iter(sharp_out.rglob("*.ply")), None) if sharp_out.exists() else None
        if proc.returncode or ply is None:
            raise RuntimeError("SHARP did not produce a PLY. " + job["sharp_log"][-1200:])
        result_ply = folder / "scene.ply"
        shutil.copy2(ply, result_ply)
        job["manifest"] = manifest
        job["status"] = "complete"
        job["message"] = f"Local scene ready. Background: {job['background_source']}. Depth estimate, Gaussian PLY and original cutout layers are available."
        job["files"] = {
            "background": f"/app/static/generated_scenes/{job_id}/expanded-background.png",
            "depth": f"/app/static/generated_scenes/{job_id}/depth.png" if depth_ok else None,
            "ply": f"/app/static/generated_scenes/{job_id}/scene.ply",
            "manifest": f"/app/static/generated_scenes/{job_id}/manifest.json",
        }
        (folder / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    except Exception as exc:
        job["status"] = "error"
        job["message"] = str(exc)
        job["trace"] = repr(exc)
    finally:
        try:
            zip_path.unlink(missing_ok=True)
        except Exception:
            pass


class Handler(BaseHTTPRequestHandler):
    def _send(self, status, obj):
        data = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        origin = self.headers.get("Origin", "")
        if origin in {"http://127.0.0.1:8501", "http://localhost:8501"}:
            self.send_header("Access-Control-Allow-Origin", origin)
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_OPTIONS(self):
        self._send(204, {})

    def do_GET(self):
        path = urlparse(self.path).path
        if path == "/health":
            comfy = _comfy_check()
            self._send(200, {"ok": True, "sharp": bool(_sharp_exe()), "sharp_exe": _sharp_exe(),
                             "depth_model_lib": __import__("importlib.util").util.find_spec("transformers") is not None,
                             "comfy": comfy, "port": PORT})
        elif path.startswith("/jobs/"):
            job_id = path.rsplit("/", 1)[-1]
            job = JOBS.get(job_id)
            self._send(200 if job else 404, job or {"error": "Job not found"})
        else:
            self._send(404, {"error": "Not found"})

    def do_POST(self):
        if urlparse(self.path).path != "/generate":
            self._send(404, {"error": "Not found"})
            return
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0 or length > 500 * 1024 * 1024:
            self._send(413, {"error": "Package must be under 500 MB"})
            return
        job_id = uuid.uuid4().hex[:12]
        folder = OUT / job_id
        folder.mkdir(parents=True, exist_ok=True)
        archive_path = folder / "scene-package.zip"
        archive_path.write_bytes(self.rfile.read(length))
        JOBS[job_id] = {"id": job_id, "status": "queued", "message": "Scene generation queued locally.", "created": time.time()}
        threading.Thread(target=_run_job, args=(job_id, archive_path), daemon=True).start()
        self._send(202, {"id": job_id, "status": "queued"})

    def log_message(self, fmt, *args):
        print(f"[scene-service] {self.address_string()} {fmt % args}")


if __name__ == "__main__":
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    print(f"Gesture Score local scene service running at http://127.0.0.1:{PORT}")
    server.serve_forever()
