# Python twin of webapp.myc (M9 RAM/time comparison): the same routes on the standard library's http.server.
import json, sys
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import parse_qs, urlsplit

notes = []

class App(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def send(self, status, body, ctype, extra=()):
        b = body.encode()
        self.send_response(status)
        self.send_header("content-type", ctype)
        self.send_header("content-length", str(len(b)))
        for k, v in extra: self.send_header(k, v)
        self.end_headers()
        self.wfile.write(b)
    def do_GET(self):
        path = urlsplit(self.path).path
        if path == "/": self.send(200, f"<h1>Notes</h1><p>{len(notes)} notes</p>", "text/html; charset=utf-8")
        elif path == "/api/notes": self.send(200, json.dumps({"count": len(notes), "last": notes[-1] if notes else ""}, separators=(",", ":")), "application/json")
        elif path.startswith("/hello/"): self.send(200, f"hello {path[7:]}", "text/plain; charset=utf-8")
        else: self.send(404, "not found", "text/plain; charset=utf-8")
    def do_POST(self):
        n = int(self.headers.get("content-length", 0))
        form = parse_qs(self.rfile.read(n).decode())
        if urlsplit(self.path).path == "/notes":
            notes.append(form.get("text", [""])[0])
            self.send(303, "", "text/plain", [("location", "/")])
        else: self.send(404, "not found", "text/plain; charset=utf-8")

port = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
print(f"Serving on http://127.0.0.1:{port} (Ctrl-C to stop)", flush=True)
HTTPServer(("127.0.0.1", port), App).serve_forever()
