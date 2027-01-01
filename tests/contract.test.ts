import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  isEvent, isFeed, isFilterIndex, isFilterRow, isQuarter, isRadarIndex, isRun, isSearchIndex,
  isExcelSnapshot, isSourceCatalog, isSourceMetadata, isSourceProfile,
} from "../contracts/v1.ts";

const id = "a".repeat(64);
const url = "https://example.org/study";
const source = { id: "example", name: "Example", kind: "web", url, region: "Europe", topic: "Research" };
const profile = { ...source, summary: "", country: "GB" };
const row = { source: "example", observed_on: "2026-12-11", topic: "Research", id };
const event = {
  source: "example", observed_on: row.observed_on, topic: row.topic,
  title: "Évaluation", url, kind: "Publication", summary: "Review",
};
const header = { schema_version: 1, topics: ["Research"] };
const feed = {
  ...header, timezone: "America/New_York", sources: [profile], events: [event],
  quarters: { "2026-Q4": [url] },
};
const index = { ...header, timezone: feed.timezone, sources: [source], events: [row], search_file: "search-" + id + ".json" };
const catalog = { ...header, sources: [profile] };
const radar = { ...header, sources: [source], quarters: ["2026-Q4"] };

test("Excel watch has unique public projects and dated revisions", () => {
  const snapshot = JSON.parse(readFileSync(new URL("../docs/excel/projects.json", import.meta.url), "utf8"));
  assert.ok(isExcelSnapshot(snapshot));
  const names = new Set(snapshot.projects.map(p => p.repository.toLowerCase()));
  assert.equal(names.size, snapshot.projects.length);
  for (const name of ["bdcbqa314159/xl_translator", "d0m3n1c0x/excel-twin", "janudiethmini/lifemetrics"]) {
    assert.ok(names.has(name));
  }
  for (const invalid of [{commit: "HEAD"}, {committed: "today"}, {release: {tag: "v1"}}, {repository: url}]) {
    assert.equal(isExcelSnapshot({...snapshot, projects: [{...snapshot.projects[0], ...invalid}]}), false);
  }
});

const cases: [string, (input: unknown) => boolean, unknown, ...unknown[]][] = [
  ["source metadata", isSourceMetadata, source, { ...source, country: 7 }, { ...source, kind: "unknown" }],
  ["source profile", isSourceProfile, profile, source, { ...profile, summary: null }],
  ["event/detail", isEvent, event, {}, { ...event, url: "/relative" }, { ...event, published_on: "2026-02-30" }],
  ["filter row", isFilterRow, row, { ...row, id: "invalid" }],
  ["named search", isSearchIndex, { [id]: "Évaluation Review" }, { invalid: "text" }, { [id]: [] }, []],
  ["Radar quarter", isQuarter, [event], [{ ...event, source: null }], { schema_version: 1, events: [event] }, Array(1)],
  ["feed", isFeed, feed, { ...feed, schema_version: 2 }, { ...feed, timezone: "invalid" }, { ...feed, quarters: { Q4: [url] } }],
  ["filter index", isFilterIndex, index, { ...index, schema_version: "1" }, { ...index, search_file: "../search.json" }],
  ["source catalog", isSourceCatalog, catalog, { ...catalog, schema_version: 0 }, { ...catalog, sources: [source] }],
  ["Radar index", isRadarIndex, radar, { ...radar, schema_version: 2 }, { ...radar, quarters: ["2026-Q5"] }],
];
for (const [name, validate, valid, ...invalid] of cases) {
  test(name, () => {
    assert.equal(validate(valid), true);
    for (const input of [...invalid, null]) assert.equal(validate(input), false);
  });
}

test("missing and null keep their existing meanings", () => {
  assert.equal(isEvent({ ...event, publication_label: "November 2026" }), true);
  assert.equal(isEvent({ ...event, published_on: "2026-12-01" }), true);
  assert.equal(isEvent({ ...event, published_on: null }), false);
  assert.equal(isEvent({ ...event, publication_label: undefined }), false);
  assert.equal(isSourceMetadata({ ...source, country: null }), false);
  assert.equal(isSourceMetadata({ ...source, country: "NE-1159320531" }), true);
  const extended = { ...profile, extension: "keep" };
  assert.equal(isSourceProfile(extended), true);
  assert.equal(extended.extension, "keep");
});

test("R15.1 run metadata shapes only", () => {
  const succeeded = { started_at: "2026-12-11T19:00:00Z", checked: 25, succeeded: 25 };
  const failed = { started_at: "2026-12-12T00:01:00+00:00", checked: 25, succeeded: 0 };
  const partial = { ...failed, succeeded: 20 };
  for (const run of [succeeded, failed, partial]) assert.equal(isRun(run), true);
  for (const invalid of [
    { ...succeeded, checked: "25" }, { ...succeeded, succeeded: 26 }, { ...failed, succeeded: -1 },
    { ...failed, checked: 4.5 }, { ...failed, started_at: "2026-11-31T00:01:00Z" }, null,
  ]) assert.equal(isRun(invalid), false);
  for (const [validate, snapshot] of [[isFeed, feed], [isFilterIndex, index]] as const) {
    for (const metadata of [
      {}, { last_run: null }, { last_run: null, last_attempt: null }, { last_run: succeeded },
      { last_run: null, last_attempt: failed }, { last_run: succeeded, last_attempt: failed },
      { last_run: partial, last_attempt: partial },
    ]) assert.equal(validate({ ...snapshot, ...metadata }), true);
    for (const metadata of [{ last_run: failed }, { last_attempt: {} }, { last_run: undefined }]) {
      assert.equal(validate({ ...snapshot, ...metadata }), false);
    }
  }
});
