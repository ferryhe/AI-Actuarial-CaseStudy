import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  isEvent, isFeed, isFilterIndex, isQuarter, isRadarIndex, isSearchIndex, isSourceCatalog,
} from "../contracts/v1.ts";
import { serveDocs } from "../scripts/preview.ts";
import { archive, files, git, stageEditorialTools } from "./public_fixture.ts";

const revision = "8a366bacd61673a6503f5efdddc5d7e2c0ed7c0b";
const scratch = mkdtempSync(join(tmpdir(), "monitor-baseline-"));
const checkout = join(scratch, "fixture");
const docs = join(checkout, "docs");
const encode = (value: unknown) => Buffer.from(JSON.stringify(value, null, 2) + "\n", "utf8");
const digest = (value: Buffer) => createHash("sha256").update(value).digest("hex");
const bytes = (path: string) => readFileSync(join(docs, path));
function read<T>(path: string, validate: (value: unknown) => value is T): T {
  const value: unknown = JSON.parse(bytes(path).toString("utf8"));
  assert.ok(validate(value), path + " must match the v1 contract");
  return value;
}

try {
  archive(revision, checkout, "docs");

  const prefix = "/AI-Actuarial-CaseStudy/";
  const server = await serveDocs(docs, prefix);
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    for (const path of ["?range=all", "sources/", "radar/", "contributions/",
      "contributions/two-stage-tabpfn.html", "contributions/non-life-pricing-agent.html",
      "contributions/review-2026-12-10.md", "contributions/iaa-candidate-entries-2026-12-10.md"]) {
      const response: Response = await fetch(`http://127.0.0.1:${address.port}${prefix}${path}`);
      assert.equal(response.status, 200, path);
      assert.ok((await response.arrayBuffer()).byteLength > 0, path);
    }
  } finally {
    server.close();
  }
  console.log("R20.2: clean public preview returned HTTP 200 at all eight routes.");

  stageEditorialTools(checkout);
  const measureArgs = ["--permission", "--allow-fs-read=*", join(checkout, "scripts", "measure_indexes.ts")];
  const measure = () => execFileSync(process.execPath, measureArgs, { encoding: "utf8", cwd: scratch }).trim();
  const before = files(docs, true);
  const measurement = measure();
  assert.equal(measure(), measurement);
  assert.deepEqual(files(docs, true), before);
  // Exact output from the original measurement at 87949d7 on this public snapshot.
  assert.equal(measurement.replaceAll("\r\n", "\n"), [
    "Filter update-index.json: 11,402 bytes, 23 rows, 25 sources",
    "Search search-713b159285748f0716a2e00b2a16dd77b012b4ef6c737f9b2863c795c741f010.json: 8,716 bytes, 23 rows",
    "Sample: cycle the active filter rows in order, replace each ID with SHA-256 of its zero-based decimal position in UTF-8, and copy its search value.",
    "Keep the filter metadata, including search_file. Measure uncompressed UTF-8 with final LF.",
    "10,000 rows: filter 1,945,227 bytes, search 3,788,667 bytes",
    "50,000 rows: filter 9,698,260 bytes, search 18,941,487 bytes",
    "100,000 rows: filter 19,389,569 bytes, search 37,882,987 bytes",
  ].join("\n"));
  console.log("R22.1: two identical read-only measurements matched the historic output.");
  console.log(measurement);

  const feed = read("data/updates.json", isFeed);
  const index = read("data/update-index.json", isFilterIndex);
  const catalog = read("data/sources.json", isSourceCatalog);
  const radar = read("data/radar/index.json", isRadarIndex);
  assert.deepEqual(encode(feed), bytes("data/updates.json"));
  assert.deepEqual(encode(index), bytes("data/update-index.json"));
  assert.deepEqual(feed.sources, catalog.sources);
  const metadata = feed.sources.map(({ summary, ...record }) => record);
  assert.deepEqual(index.sources, metadata);
  assert.deepEqual(radar.sources, metadata);
  for (const artifact of [index, catalog, radar]) assert.deepEqual(artifact.topics, feed.topics);

  const sources = new Map(feed.sources.map((source) => [source.id, source]));
  const events = new Map(feed.events.map((event) => [event.url, event]));
  assert.equal(sources.size, 25);
  assert.equal(feed.sources.length, sources.size);
  assert.equal(events.size, 23);
  assert.equal(feed.events.length, events.size);
  assert.equal(digest(encode([...sources.keys()].sort())), "aa28997ef1df55ceda815b9ac5529203f5370ab09ae2a7a17c1c985f789c13a9");
  assert.equal(digest(encode([...events.keys()].sort())), "d29ad341602c5b79861d96a2338e021de357fd10f316690f68c01ad4443b3cfa");

  assert.equal(index.events.length, feed.events.length);
  const search: Record<string, string> = {};
  const rows = feed.events.map((event, position) => {
    assert.ok(sources.has(event.source));
    assert.ok(feed.topics.includes(event.topic));
    const encoded = encode(event);
    const id = index.events[position]!.id;
    const detail = "data/update-items/" + id + ".json";
    assert.deepEqual(read(detail, isEvent), event);
    assert.deepEqual(bytes(detail), encoded);
    assert.equal(digest(encoded), id);
    search[id] = event.title + " " + event.summary;
    return { source: event.source, topic: event.topic, observed_on: event.observed_on, id };
  });
  assert.deepEqual(rows, index.events);
  assert.equal(digest(encode(rows.map(({ id }) => id))), "d87a773358600dffdc743eff1e44c058e0a620d11e8b49d43031b1d15b4e5f6f");
  assert.equal(new Set(rows.map(({ id }) => id)).size, 23);
  const searchBytes = encode(search);
  const namedSearch = "data/update-items/" + index.search_file;
  assert.deepEqual(read(namedSearch, isSearchIndex), search);
  assert.deepEqual(bytes(namedSearch), searchBytes);
  assert.equal(index.search_file, "search-" + digest(searchBytes) + ".json");
  console.log("Canonical UTF-8/LF bytes match the archived feed, index, all 23 ordered details and active search.");

  const countries = rows.map(({ source }) => sources.get(source)?.country);
  assert.equal(countries.filter(Boolean).length, 18);
  for (const [country, count] of [[undefined, 5], ["US", 7], ["GB", 4]]) {
    assert.equal(countries.filter((value) => value === country).length, count);
  }
  assert.deepEqual([rows.slice(0, 15).length, rows.slice(15).length], [15, 8]);
  console.log("R12.3 baseline data and R18.4 data subset: 25 sources, 23 updates, 18 assigned, 5 unclassified, 7 US, 4 GB, ordered page slices of 15 and 8.");

  assert.deepEqual(radar.quarters, ["2026-Q4", "2026-Q3", "2026-Q2"]);
  assert.deepEqual(Object.keys(feed.quarters), radar.quarters);
  const radarUrls = new Set<string>();
  for (const [quarter, count] of [["2026-Q2", 1], ["2026-Q3", 2], ["2026-Q4", 7]] as const) {
    const selected = read("data/radar/" + quarter + ".json", isQuarter);
    assert.equal(selected.length, count);
    assert.deepEqual(selected.map(({ url }) => url), feed.quarters[quarter]);
    assert.ok(bytes("data/radar/" + quarter + ".md").length > 0);
    for (const event of selected) {
      assert.deepEqual(events.get(event.url), event);
      assert.ok(!radarUrls.has(event.url));
      radarUrls.add(event.url);
    }
  }
  const tutorials = "https://github.com/actuarial-data-science/Tutorials";
  assert.ok(events.has(tutorials) && !radarUrls.has(tutorials));
  console.log("R13.2: Q2/Q3/Q4 retain 1/2/7 distinct selected events; the older tutorials remain feed-only.");

  const briefPath = "data/iaa-brief.md";
  const brief = bytes(briefPath).toString("utf8");
  const approved = brief.match(/<!-- BEGIN EDITORIAL REVIEWS -->([\s\S]*?)<!-- END EDITORIAL REVIEWS -->/);
  assert.ok(approved?.[1]);
  const [section, block] = approved;
  const proposals = ["two-stage-tabpfn.html", "non-life-pricing-agent.html"];
  const archives = ["review-2026-12-10.md", "iaa-candidate-entries-2026-12-10.md"];
  const links = [...block.matchAll(/\]\((\.\.\/contributions\/[^)]+)\)/g)].map((match) => match[1]!);
  assert.deepEqual(links, [...proposals, ...archives].map((name) => "../contributions/" + name));
  for (const relative of links) assert.ok(readFileSync(resolve(docs, "data", relative)).length > 0);
  const proposalList = bytes("contributions/index.html").toString("utf8");
  assert.deepEqual([...proposalList.matchAll(/<h2><a href="([^"]+)"/g)].map((match) => match[1]), proposals);
  for (const proposal of proposals) {
    assert.ok(bytes("contributions/" + proposal).toString("utf8").includes('<a class="contribution-back" href="./">'), proposal);
  }
  const matches = rows.filter(({ id }) => search[id]!.toLowerCase().includes("zero-inflated counts"));
  assert.equal(matches.length, 1);
  assert.equal(feed.events[rows.indexOf(matches[0]!)]?.title, "Two-Stage TabPFN for Zero-Inflated Counts");
  console.log("R10.2, R10.3, R11.4 and R20.1 subsets: exact two proposals, both return links, four approved brief targets, one matching study.");

  const fragment = "contributions/approved-brief.md";
  writeFileSync(join(docs, fragment), git("show", `126032494aedda870b05276e55c720143be2db51:docs/${fragment}`));
  const command = join(checkout, "scripts", "apply_editorial_reviews.ts");
  const publish = (...args: string[]) => execFileSync(process.execPath, [command, ...args], { encoding: "utf8", cwd: scratch }).trim();
  const clean = files(docs, true);
  assert.equal(publish("--check"), "Editorial snapshot: 27 files checked; 0 stale");
  assert.deepEqual(files(docs, true), clean);
  // The archived 26-file publisher skipped this missing section. Replay the repaired behavior.
  writeFileSync(join(docs, briefPath), brief.replace(section + "\n\n", ""));
  const stripped = files(docs, true);
  const stale = spawnSync(process.execPath, [command, "--check"], { encoding: "utf8", cwd: scratch });
  assert.equal(stale.status, 1, stale.error?.message ?? stale.stderr);
  assert.match(stale.stderr, /^Stale editorial snapshot: .*iaa-brief\.md/);
  assert.deepEqual(files(docs, true), stripped);
  assert.equal(publish(), "Editorial snapshot: 27 files checked; 1 updated");
  assert.equal(publish("--check"), "Editorial snapshot: 27 files checked; 0 stale");
  assert.equal(publish(), "Editorial snapshot: 27 files checked; 0 updated");
  assert.deepEqual(files(docs), new Map([...clean].map(([path, [content]]) => [path, content])));
  console.log("R10.1: the archived brief's approved section was detected as missing and restored byte for byte.");

  const note = "a\u2028b\u2029c";
  Object.assign(index.events[0]!, { note });
  writeFileSync(join(docs, "data/update-index.json"), encode(index));
  const line = measure().split(/\r?\n/).find((entry) => entry.startsWith("100,000 rows"));
  const extra = Math.ceil(100_000 / 23) * Buffer.byteLength(',\n      "note": ' + JSON.stringify(note));
  const measuredFilter = new Intl.NumberFormat("en-US").format(19_389_569 + extra);
  assert.equal(line, `100,000 rows: filter ${measuredFilter} bytes, search 37,882,987 bytes`);
  console.log("Pinned public fixture: " + revision);
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
