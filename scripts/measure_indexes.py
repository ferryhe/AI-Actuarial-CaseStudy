"""Measure the active filter and search indexes and simulate row growth.

From the repository root, run: python -B scripts/measure_indexes.py
"""

import sys
from pathlib import Path


def main():
    from apply_editorial_reviews import digest, encode, read

    data = Path(__file__).resolve().parents[1] / "docs" / "data"
    filter_path = data / "update-index.json"
    index = read(filter_path)
    search_path = data / "update-items" / index["search_file"]
    search = read(search_path)
    rows = index["events"]

    print(
        f"Filter {filter_path.name}: {filter_path.stat().st_size:,} bytes, "
        f"{len(rows):,} rows, {len(index['sources']):,} sources"
    )
    print(f"Search {search_path.name}: {search_path.stat().st_size:,} bytes, {len(search):,} rows")
    if not rows:
        raise SystemExit("Cannot simulate growth without at least one filter row.")

    print(
        "Sample: cycle the active filter rows in order, replace each ID with "
        "SHA-256 of its zero-based decimal position in UTF-8, and copy its search value."
    )
    print("Keep the filter metadata, including search_file. Measure uncompressed UTF-8 with final LF.")
    for size in (10_000, 50_000, 100_000):
        filter_rows = []
        search_rows = {}
        for position in range(size):
            row = rows[position % len(rows)]
            row_id = digest(str(position))
            filter_rows.append({**row, "id": row_id})
            search_rows[row_id] = search[row["id"]]

        filter_bytes = len(encode({**index, "events": filter_rows}).encode("utf-8"))
        search_bytes = len(encode(search_rows).encode("utf-8"))
        print(f"{size:,} rows: filter {filter_bytes:,} bytes, search {search_bytes:,} bytes")


if __name__ == "__main__":
    sys.dont_write_bytecode = True
    main()
