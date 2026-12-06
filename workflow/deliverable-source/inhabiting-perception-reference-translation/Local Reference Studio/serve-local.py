from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import sys
import webbrowser

root = Path(__file__).resolve().parent / "dist"
with ThreadingHTTPServer(("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory=str(root))) as server:
    url = f"http://127.0.0.1:{server.server_port}/studio/"
    print("Spatial Studio is running at " + url, flush=True)
    if "--no-open" not in sys.argv:
        webbrowser.open(url)
    print("Keep this window open while you use the studio.", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
