"""Serve Eden's static build locally. All inference runs in the browser."""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit


class EdenHandler(SimpleHTTPRequestHandler):
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript",
        ".mjs": "text/javascript",
        ".wasm": "application/wasm",
    }

    def list_directory(self, path):
        self.send_error(404)
        return None

    def end_headers(self):
        path = urlsplit(self.path).path
        if path in {"/", "/index.html", "/sw.js"}:
            self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy", (
            "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; "
            "style-src 'self'; img-src 'self' blob: data:; "
            "connect-src 'self' https://huggingface.co https://*.huggingface.co "
            "https://*.hf.co; worker-src 'self' blob:; object-src 'none'; "
            "base-uri 'none'; frame-ancestors 'none'"
        ))
        super().end_headers()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=3000)
    args = parser.parse_args()
    dist = Path(__file__).resolve().parent / "dist"
    if not (dist / "index.html").is_file():
        parser.exit(1, "Build assente. Esegui npm run build prima di avviare Eden.\n")
    with ThreadingHTTPServer((args.host, args.port), partial(EdenHandler, directory=dist)) as server:
        print(f"Eden disponibile su http://{args.host}:{server.server_port}", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
