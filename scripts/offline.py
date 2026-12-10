"""Bundle local runtime resources and generate the offline precache manifest."""
import hashlib
import json
from pathlib import Path
from shutil import copy2, copytree

root = Path(__file__).resolve().parents[1]
dist = root / "dist"
runtime = root / "node_modules" / "onnxruntime-web" / "dist"
wasm = dist / "runtime"
wasm.mkdir(exist_ok=True)
for path in runtime.glob("ort-wasm-simd-threaded*"):
    if path.suffix in {".wasm", ".mjs"}:
        copy2(path, wasm / path.name)
for folder in ("cmaps", "standard_fonts", "wasm"):
    source = root / "node_modules" / "pdfjs-dist" / folder
    if source.is_dir():
        copytree(source, dist / "pdf" / folder, dirs_exist_ok=True)

files = sorted(path for path in dist.rglob("*") if path.is_file() and path.name != "sw.js")
version = hashlib.sha256()
for path in files:
    version.update(path.relative_to(dist).as_posix().encode())
    with path.open("rb") as stream:
        version.update(hashlib.file_digest(stream, "sha256").digest())
urls = ["/" + path.relative_to(dist).as_posix() for path in files]
worker = (root / "scripts" / "sw.js").read_text(encoding="utf-8")
(dist / "sw.js").write_text(
    f"const CACHE = 'eden-shell-{version.hexdigest()[:16]}';\n"
    f"const ASSETS = {json.dumps(urls)};\n{worker}",
    encoding="utf-8",
)
