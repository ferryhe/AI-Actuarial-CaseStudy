#!/usr/bin/env python3
"""Reapply independently reviewed editorial events after the local snapshot build."""
import argparse
import hashlib
import json
from pathlib import Path


def encode(value):
    return json.dumps(value, ensure_ascii=False, indent=2) + "\n"


def digest(value):
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def build(docs):
    data = docs / "data"
    feed = read(data / "updates.json")
    index = read(data / "update-index.json")
    if feed["schema_version"] != 1 or index["schema_version"] != 1:
        raise ValueError("Unsupported snapshot schema")
    sources = {s["id"] for s in feed["sources"]}
    if sources != {s["id"] for s in index["sources"]}:
        raise ValueError("Feed and index sources differ")
    events = {}
    for path in sorted((docs / "contributions").glob("review-*.json")):
        review = read(path)
        for event in review["events"]:
            if event["source"] not in sources or event["topic"] not in feed["topics"]:
                raise ValueError(f"Unknown source or topic: {event['url']}")
            events[event["url"]] = event
    if not events:
        raise ValueError("No editorial reviews found")
    # Upsert by resource URL, retaining original records that are not reviewed here.
    combined = list(events.values()) + [e for e in feed["events"] if e["url"] not in events]
    combined.sort(key=lambda e: e["observed_on"], reverse=True)
    if len({e["url"] for e in combined}) != len(combined):
        raise ValueError("Duplicate update URL")
    feed["events"] = combined
    details = {}
    search = {}
    rows = []
    for event in combined:
        body = encode(event)
        item_id = digest(body)
        details[data / "update-items" / (item_id + ".json")] = body
        search[item_id] = event["title"] + " " + event["summary"]
        rows.append({"source": event["source"], "topic": event["topic"],
                     "observed_on": event["observed_on"], "id": item_id})
    search_body = encode(search)
    index["events"] = rows
    index["search_file"] = "search-" + digest(search_body) + ".json"
    details[data / "update-items" / index["search_file"]] = search_body
    details[data / "updates.json"] = encode(feed)
    details[data / "update-index.json"] = encode(index)
    return details


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--docs", type=Path, default=Path(__file__).resolve().parents[1] / "docs")
    parser.add_argument("--check", action="store_true", help="Fail if editorial snapshots are stale")
    args = parser.parse_args()
    files = build(args.docs)
    stale = [p for p, s in files.items() if not p.exists() or p.read_text(encoding="utf-8") != s]
    if args.check and stale:
        raise SystemExit("Stale editorial snapshot: " + ", ".join(str(p) for p in stale))
    if not args.check:
        for p in stale:
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text(files[p], encoding="utf-8")
    print(f"Editorial snapshot: {len(files)} files checked; {len(stale)} {'stale' if args.check else 'updated'}")


if __name__ == "__main__":
    main()
