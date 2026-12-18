"""Serve a built game on a free loopback port."""
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import threading


class Files(SimpleHTTPRequestHandler):
    extensions_map = {'.js': 'text/javascript', '.css': 'text/css', '.glb': 'model/gltf-binary',
                      '.woff2': 'font/woff2', **SimpleHTTPRequestHandler.extensions_map}

    def log_message(self, *_):
        pass

    def list_directory(self, _):
        self.send_error(404)


@contextmanager
def site(directory):
    factory = partial(Files, directory=str(directory))
    with ThreadingHTTPServer(('127.0.0.1', 0), factory) as server:
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield f'http://127.0.0.1:{server.server_port}/'
        finally:
            server.shutdown()
            thread.join(timeout=2)
