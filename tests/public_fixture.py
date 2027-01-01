"""Export the pinned public tree and use its Python publisher as the reference."""

import functools
import io
import subprocess
import sys
import tarfile
import threading
import urllib.request
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
MEASUREMENT_REV = "87949d7e2c0bf844ecac4434c351a5222fdab771"


def git(*args):
    return subprocess.check_output(["git", *args], cwd=REPO)


def command(script, *args):
    return subprocess.check_output([sys.executable, "-B", script, *args], encoding="utf-8").strip()


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def preview(checkout, paths):
    handler = functools.partial(QuietHandler, directory=checkout.parent)
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        thread = threading.Thread(target=server.serve_forever)
        thread.start()
        try:
            for path in paths:
                url = f"http://127.0.0.1:{server.server_port}/{checkout.name}/{path}"
                with urllib.request.urlopen(url, timeout=10) as response:
                    assert response.status == 200 and response.read(), url
        finally:
            server.shutdown()
            thread.join()


def main(revision, checkout):
    with tarfile.open(fileobj=io.BytesIO(git("-c", "core.autocrlf=false", "archive", revision))) as archive:
        archive.extractall(checkout)

    sys.path.insert(0, str(checkout / "scripts"))
    from apply_editorial_reviews import build

    docs = checkout / "docs"
    editorial = checkout / "scripts/apply_editorial_reviews.py"
    files = build(docs)
    assert len(files) == 26
    for path, content in files.items():
        assert path.read_bytes() == content.encode("utf-8"), path.relative_to(checkout)
    assert command(editorial, "--check") == "Editorial snapshot: 26 files checked; 0 stale"

    # Serve under the project path, using docs as the web root for that path.
    site = checkout.parent / "AI-Actuarial-CaseStudy"
    docs.rename(site)
    try:
        preview(
            site,
            [
                "?range=all",
                "sources/",
                "radar/",
                "contributions/",
                "contributions/two-stage-tabpfn.html",
                "contributions/non-life-pricing-agent.html",
                "contributions/review-2026-12-10.md",
                "contributions/iaa-candidate-entries-2026-12-10.md",
            ],
        )
    finally:
        site.rename(docs)
    print("R20.2: clean public preview HTTP 200; Python editorial check 26 files, 0 stale.")

    brief = docs / "data/iaa-brief.md"
    original = brief.read_bytes()
    start = original.index(b"<!-- BEGIN EDITORIAL REVIEWS -->")
    end_marker = b"<!-- END EDITORIAL REVIEWS -->"
    end = original.index(end_marker) + len(end_marker)
    stripped = original[:start] + original[end:]
    brief.write_bytes(stripped)
    try:
        assert command(editorial, "--check") == "Editorial snapshot: 26 files checked; 0 stale"
        assert command(editorial) == "Editorial snapshot: 26 files checked; 0 updated"
        assert brief.read_bytes() == stripped
    finally:
        brief.write_bytes(original)
    print("R10.1 baseline gap: check and apply exit 0 with the approved block removed; apply restores no links.")

    measure = checkout / "scripts/measure_indexes.py"
    measure.write_bytes(git("show", f"{MEASUREMENT_REV}:scripts/measure_indexes.py"))
    before = {path: path.read_bytes() for path in docs.rglob("*") if path.is_file()}
    first = command(measure)
    assert first == command(measure), "index sizes changed between runs"
    assert before == {path: path.read_bytes() for path in docs.rglob("*") if path.is_file()}
    for expected in (
        "11,402 bytes, 23 rows, 25 sources",
        "8,716 bytes, 23 rows",
        "10,000 rows: filter 1,945,227 bytes, search 3,788,667 bytes",
        "50,000 rows: filter 9,698,260 bytes, search 18,941,487 bytes",
        "100,000 rows: filter 19,389,569 bytes, search 37,882,987 bytes",
    ):
        assert expected in first, expected
    print("R22.1: two identical read-only measurements.")
    print(first)


if __name__ == "__main__":
    main(sys.argv[1], Path(sys.argv[2]))
