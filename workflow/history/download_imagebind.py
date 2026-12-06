from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import hashlib
import shutil
import time
from urllib.request import Request, urlopen

ROOT = Path(r"D:\桌面\skills\workflow demo\ImageBind")
URL = "https://dl.fbaipublicfiles.com/imagebind/imagebind_huge.pth"
SIZE = 4803584173
ETAG = '"61ff84d71483cae36cd442bdfd9d160f-573"'
CHUNK = 32 * 1024**2


def fetch(index):
    first = index * CHUNK
    last = min(first + CHUNK, SIZE) - 1
    path = ROOT / f"ranges/{index:04d}.bin"
    if path.exists() and path.stat().st_size == last-first+1:
        return path
    for attempt in range(4):
        try:
            request = Request(URL, headers={"Range": f"bytes={first}-{last}", "If-Match": ETAG})
            temporary = path.with_suffix(".part")
            with urlopen(request, timeout=30) as response, temporary.open("wb") as handle:
                if response.headers.get("Content-Range") != f"bytes {first}-{last}/{SIZE}" or response.headers.get("ETag") != ETAG:
                    raise IOError("Unexpected ranged response from the official checkpoint server")
                shutil.copyfileobj(response, handle, 1024**2)
            if temporary.stat().st_size != last-first+1:
                raise IOError("Incomplete checkpoint range")
            temporary.replace(path)
            return path
        except OSError:
            if attempt == 3:
                raise
            time.sleep(attempt+1)


if __name__ == "__main__":
    final = ROOT / "imagebind_huge.pth"
    if final.exists() and final.stat().st_size == SIZE:
        print("Official checkpoint already downloaded.")
    else:
        (ROOT / "ranges").mkdir(parents=True, exist_ok=True)
        count = (SIZE+CHUNK-1)//CHUNK
        assembly = ROOT / "imagebind_huge.assembling"
        sha256 = hashlib.sha256()
        with ThreadPoolExecutor(max_workers=8) as workers, assembly.open("wb") as stream:
            for i, path in enumerate(workers.map(fetch, range(count)), 1):
                chunk = path.read_bytes()
                stream.write(chunk)
                sha256.update(chunk)
                if i % 16 == 0 or i == count:
                    print(f"Verified and assembled {i}/{count} ranges", flush=True)
        assert assembly.stat().st_size == SIZE
        assembly.replace(final)
        (ROOT/"checkpoint.sha256").write_text(sha256.hexdigest() + "\n", encoding="ascii")
