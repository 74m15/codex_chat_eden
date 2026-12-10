"""Bundle local runtime resources and generate the offline precache manifest."""
import hashlib
import json
import re
from pathlib import Path
from shutil import copy2, copytree


def copy_ort_loader(source, target):
    """Use a static Emscripten invoker for the pinned ORT build's WebNN calls."""
    # This matches _emval_create_invoker in onnxruntime-web 1.31.0-dev.20260914.
    # Emscripten's DYNAMIC_EXECUTION=0 path uses the same WASM32 argument
    # layout (8 bytes per argument) and invokes the decoded values directly.
    dynamic_invoker = re.compile(
        r"a--;var k=\{toValue:R\};a=f\.map\(\(l,p\)=>\{var q=`argFromPtr\$\{p\}`;"
        r".*?c=\(new Function\(Object\.keys\(k\),h\)\)\(\.\.\.Object\.values\(k\)\);",
        re.DOTALL,
    )
    static_invoker = """
    const kind = c;
    c = (handle, methodName, destructorsRef, argv) => {
        const receiver = kind === 3 ? undefined : R(handle);
        const args = f.map((readArgument, index) => readArgument(argv + index * 8));
        let result;
        switch (kind) {
            case 0: result = Reflect.apply(receiver, undefined, args); break;
            case 1: result = Reflect.apply(receiver[Yg(methodName)], receiver, args); break;
            case 2: result = Reflect.construct(receiver, args); break;
            case 3: result = args[0]; break;
        }
        if (!d.we) return Wg(b, destructorsRef, result);
    };
    let h;
    """
    loader, replacements = dynamic_invoker.subn(static_invoker, source.read_text(encoding="utf-8"))
    if replacements != 1:
        raise RuntimeError("The ONNX Runtime Web loader has changed. Check its WebNN CSP compatibility.")
    target.write_text(loader, encoding="utf-8")


root = Path(__file__).resolve().parents[1]
dist = root / "dist"
runtime = root / "node_modules" / "onnxruntime-web" / "dist"
wasm = dist / "runtime"
wasm.mkdir(exist_ok=True)
loader = runtime / "ort-wasm-simd-threaded.asyncify.mjs"
copy_ort_loader(loader, wasm / loader.name)
binary = loader.with_suffix(".wasm")
copy2(binary, wasm / binary.name)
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
