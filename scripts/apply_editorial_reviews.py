#!/usr/bin/env python3
"""Reapply independently reviewed editorial events after the local snapshot build."""

import argparse
import hashlib
import json
import os
import re
import subprocess
from pathlib import Path


def encode(value):
    return json.dumps(value, ensure_ascii=False, indent=2) + "\n"


def digest(value):
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def main():
    script = Path(__file__).resolve()
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--docs", type=Path, default=script.parents[1] / "docs")
    parser.add_argument("--check", action="store_true", help="Fail if editorial snapshots are stale")
    args = parser.parse_args()

    docs = args.docs
    if os.name == "posix" and ".." in docs.parts:
        try:
            # Check native traversal before the bridge can fold away the parent components.
            os.stat(f"{docs}/")
            docs = docs.resolve(strict=True)
        except OSError as error:
            raise SystemExit(str(error)) from None

    command = ["node", str(script.with_suffix(".ts")), f"--docs={docs}"]
    if args.check:
        command.append("--check")
    node_required = "Node.js 22.18 or newer is required. Install it and make sure node is on PATH."
    try:
        version = subprocess.run(["node", "--version"], check=False, capture_output=True, text=True)
        match = re.fullmatch(r"v(\d+)\.(\d+)\.(\d+)", version.stdout.strip())
        if version.returncode or not match or tuple(map(int, match.groups())) < (22, 18, 0):
            raise SystemExit(node_required)
        status = subprocess.run(command, check=False).returncode
    except OSError as error:
        raise SystemExit(f"{node_required} {error}") from None
    return 128 - status if status < 0 else status


if __name__ == "__main__":
    raise SystemExit(main())
