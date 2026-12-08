"""Serve the toolbox on a fixed loopback address for browser storage."""

import argparse
import socket
import webbrowser
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import URLError
from urllib.request import urlopen


ROOT = Path(__file__).resolve().parent
HOST = '127.0.0.1'
PORT = 8765
HEALTH = b'daily-tools-v0.1.0'


class Handler(SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path == '/toolbox-health':
            self.send_response(200)
            self.send_header('Content-Type', 'text/plain')
            self.send_header('Content-Length', str(len(HEALTH)))
            self.end_headers()
            self.wfile.write(HEALTH)
        else:
            super().do_GET()

    def end_headers(self):
        self.send_header('Cross-Origin-Resource-Policy', 'same-origin')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header(
            'Content-Security-Policy',
            "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; "
            "img-src 'self' data: blob:; worker-src 'self'; object-src 'none'; "
            "base-uri 'none'; frame-ancestors 'none'",
        )
        super().end_headers()

    extensions_map = {**SimpleHTTPRequestHandler.extensions_map,
                      '.js': 'text/javascript', '.wasm': 'application/wasm'}


class LocalServer(ThreadingHTTPServer):
    allow_reuse_address = not hasattr(socket, 'SO_EXCLUSIVEADDRUSE')

    def server_bind(self):
        if hasattr(socket, 'SO_EXCLUSIVEADDRUSE'):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


def running_here(url):
    try:
        with urlopen(f'{url}toolbox-health', timeout=1) as response:
            return response.read(len(HEALTH) + 1) == HEALTH
    except (OSError, URLError):
        return False


def main():
    parser = argparse.ArgumentParser(description='Start Daily Tools on localhost.')
    parser.add_argument('--no-browser', action='store_true', help='Print the URL without opening it')
    parser.add_argument('--port', type=int, default=PORT, help='Use a different local port')
    args = parser.parse_args()
    if not 1 <= args.port <= 65535:
        parser.error('Choose a port between 1 and 65535.')
    url = f'http://{HOST}:{args.port}/'
    try:
        server = LocalServer((HOST, args.port), partial(Handler, directory=ROOT))
    except OSError as error:
        if not running_here(url):
            parser.exit(2, f'Could not start {url} ({error}).\n')
        print(f'Daily Tools is already available at {url}', flush=True)
        if not args.no_browser:
            webbrowser.open(url)
        return

    with server:
        print(f'Daily Tools is available at {url}', flush=True)
        if not args.no_browser:
            webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == '__main__':
    main()
