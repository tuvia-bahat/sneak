"""Local dev server for SNEAK: python tools/serve.py [port]"""
import functools
import json
import re
import urllib.parse
import http.server
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript",
        ".css": "text/css",
        ".webmanifest": "application/manifest+json",
    }

    def do_POST(self):
        """The level editor saves levels here: POST /save?name=... with a JSON body."""
        url = urllib.parse.urlparse(self.path)
        length = int(self.headers.get("Content-Length") or 0)
        ok = (url.path == "/save" and self.headers.get("X-Sneak") == "editor" and 0 < length < 200_000)
        if not ok:
            self.send_error(403)
            return
        try:
            body = self.rfile.read(length)
            json.loads(body)
            name = urllib.parse.parse_qs(url.query).get("name", ["level"])[0]
            name = re.sub(r"[^A-Za-z0-9 _-]", "", name).strip()[:40] or "level"
            folder = ROOT / "tools" / "saved"
            folder.mkdir(exist_ok=True)
            (folder / f"{name}.json").write_bytes(body)
        except (ValueError, OSError):
            self.send_error(400)
            return
        self.send_response(200)
        self.send_header("Content-Type", "text/plain")
        self.end_headers()
        self.wfile.write(f"tools/saved/{name}.json".encode())

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8123
    handler = functools.partial(Handler, directory=str(ROOT))
    with http.server.ThreadingHTTPServer(("127.0.0.1", port), handler) as server:
        print(f"SNEAK on http://localhost:{port}")
        server.serve_forever()
