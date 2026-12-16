"""Closed-loop launcher: serves the static export (web/out), runs Playwright E2E suite, and cleans up."""

from __future__ import annotations

import functools
import http.server
import threading
import time
import urllib.request
from pathlib import Path

from verify_app import BASE_PATH, BASE_URL, run_e2e


class _PrefixHandler(http.server.SimpleHTTPRequestHandler):
    """Serves the export under BASE_PATH, like GitHub Pages serves /<repo>/."""

    def translate_path(self, path: str) -> str:
        if BASE_PATH:
            if path != BASE_PATH and not path.startswith(BASE_PATH + "/"):
                return str(Path(self.directory) / "__outside_base_path__")
            path = path[len(BASE_PATH):] or "/"
        return super().translate_path(path)

    def log_message(self, *args) -> None:  # keep test output readable
        pass


def wait_for_server(url: str, timeout_s: float = 30.0) -> None:
    deadline = time.time() + timeout_s
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=2) as r:
                if r.status == 200:
                    return
        except Exception:
            time.sleep(0.5)
    raise RuntimeError(f"Server did not respond on {url} within {timeout_s}s")


def main():
    web_dir = Path(__file__).resolve().parents[1]
    out_dir = web_dir / "out"
    if not out_dir.exists():
        raise RuntimeError(f"Static export directory not found: {out_dir}. Run `pnpm build` first.")
    handler = functools.partial(_PrefixHandler, directory=str(out_dir))
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 3000), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        wait_for_server(BASE_URL + "/", timeout_s=30.0)
        run_e2e()
    finally:
        server.shutdown()


if __name__ == "__main__":
    main()
