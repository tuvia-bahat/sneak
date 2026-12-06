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

    def reply(self, code, text="", kind="text/plain"):
        data = text.encode()
        self.send_response(code)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def saved_names(self):
        """Saved levels in the order the editor keeps them (tools/saved/_order.json)."""
        folder = ROOT / "tools" / "saved"
        have = sorted(p.stem for p in folder.glob("*.json") if not p.stem.startswith("_")) if folder.exists() else []
        try:
            order = json.loads((folder / "_order.json").read_text(encoding="utf-8"))
        except (OSError, ValueError):
            order = []
        return [n for n in order if n in have] + [n for n in have if n not in order]

    def do_GET(self):
        if urllib.parse.urlparse(self.path).path == "/levels":
            self.reply(200, json.dumps(self.saved_names()), "application/json")
        else:
            super().do_GET()

    def do_POST(self):
        """The level editor saves here: /save?name=..., /order, /delete?name=... (JSON body)."""
        url = urllib.parse.urlparse(self.path)
        length = int(self.headers.get("Content-Length") or 0)
        if self.headers.get("X-Sneak") != "editor" or not 0 <= length < 200_000:
            return self.send_error(403)
        clean = lambda n: re.sub(r"[^A-Za-z0-9 _-]", "", n).strip()[:40]
        name = clean(urllib.parse.parse_qs(url.query).get("name", ["level"])[0]) or "level"
        folder = ROOT / "tools" / "saved"
        try:
            body = self.rfile.read(length)
            folder.mkdir(exist_ok=True)
            if url.path == "/save":
                json.loads(body)
                (folder / f"{name}.json").write_bytes(body)
                order = self.saved_names()
                if name not in order:
                    order.append(name)
                (folder / "_order.json").write_text(json.dumps(order), encoding="utf-8")
                return self.reply(200, f"tools/saved/{name}.json")
            if url.path == "/order":
                names = [clean(n) for n in json.loads(body) if isinstance(n, str)]
                (folder / "_order.json").write_text(json.dumps(names), encoding="utf-8")
                return self.reply(200, "ok")
            if url.path == "/delete":
                (folder / f"{name}.json").unlink(missing_ok=True)
                return self.reply(200, "ok")
        except (ValueError, OSError):
            return self.send_error(400)
        self.send_error(404)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8123
    handler = functools.partial(Handler, directory=str(ROOT))
    with http.server.ThreadingHTTPServer(("127.0.0.1", port), handler) as server:
        print(f"SNEAK on http://localhost:{port}")
        server.serve_forever()
