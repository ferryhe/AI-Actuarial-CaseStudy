import { readFileSync, statSync } from "node:fs";
import { isFilterIndex, isSearchIndex } from "../contracts/v1.ts";
import { encodeEditorialJson, parseEditorialJson } from "./editorial_json.ts";

function main(): void {
  const data = new URL("../docs/data/", import.meta.url);
  const filterPath = new URL("update-index.json", data);
  const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  const read = (path: URL) => parseEditorialJson(utf8.decode(readFileSync(path)));
  const format = new Intl.NumberFormat("en-US").format;
  const index = read(filterPath);
  if (!isFilterIndex(index)) throw new Error("Invalid v1 filter index");
  const searchPath = new URL(`update-items/${index.search_file}`, data);
  const search = read(searchPath);
  if (!isSearchIndex(search)) throw new Error("Invalid v1 search index");
  const rows = index.events;

  console.log(`Filter update-index.json: ${format(statSync(filterPath).size)} bytes, ${format(rows.length)} rows, ${format(index.sources.length)} sources`);
  console.log(`Search ${index.search_file}: ${format(statSync(searchPath).size)} bytes, ${format(Object.keys(search).length)} rows`);
  if (rows.length === 0) throw new Error("Cannot simulate growth without at least one filter row.");

  console.log("Sample: cycle the active filter rows in order, replace each ID with " +
    "SHA-256 of its zero-based decimal position in UTF-8, and copy its search value.");
  console.log("Keep the filter metadata, including search_file. Measure uncompressed UTF-8 with final LF.");
  const searchFrame = "{\n\n}\n";
  // Replacing a validated ID with another 64-digit hex hash keeps the row's UTF-8 size.
  const sample = rows.map((row) => {
    const value = search[row.id];
    if (value === undefined) throw new Error(`Missing search row: ${row.id}`);
    const filter = Buffer.byteLength("    " + encodeEditorialJson(row).slice(0, -1).replaceAll("\n", "\n    "));
    const searchBytes = Buffer.byteLength(encodeEditorialJson({ [row.id]: value })) - searchFrame.length;
    return { filter, search: searchBytes };
  });
  index.events = [];
  let filterBytes = Buffer.byteLength(encodeEditorialJson(index)) + "\n\n  ".length;
  let searchBytes = searchFrame.length;
  let position = 0;
  for (const size of [10_000, 50_000, 100_000]) {
    for (; position < size; position++) {
      const row = sample[position % sample.length]!;
      filterBytes += row.filter;
      searchBytes += row.search;
    }
    const separators = (size - 1) * ",\n".length;
    console.log(`${format(size)} rows: filter ${format(filterBytes + separators)} bytes, search ${format(searchBytes + separators)} bytes`);
  }
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
