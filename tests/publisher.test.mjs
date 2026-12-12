import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { EOL, tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const revision = "8a366bacd61673a6503f5efdddc5d7e2c0ed7c0b";
const python = process.env.PYTHON || "python";
const root = fileURLToPath(new URL("../", import.meta.url));
const scratch = mkdtempSync(join(tmpdir(), "monitor-publisher-"));
const legacy = join(scratch, "legacy");
const candidate = join(scratch, "candidate");
const oracle = join(legacy, "scripts", "apply_editorial_reviews.py");
const previous = join(root, "scripts", "apply_editorial_reviews.py");
const command = join(candidate, "scripts", "apply_editorial_reviews.ts");
const feedPath = join("data", "updates.json");
const indexPath = join("data", "update-index.json");
const itemsPath = join("data", "update-items");
const reviewPath = join("contributions", "review-2026-12-11.json");
const cleanCheck = "Editorial snapshot: 26 files checked; 0 stale";
const cleanApply = "Editorial snapshot: 26 files checked; 0 updated";
const feedTitle = "原始摘要";
const approvedTitle = "Évaluation d’assurance 📝";
const newTitle = "寿险研究 — Δ";
const extension = '{ "2026": [1.0, -0.0, 0.000001, 1e16, 9007199254740993], "2024": { "note": "审阅" } }';
const extensionMarker = "__fixture_extension__";

function run(executable, args, cwd) {
  const result = spawnSync(executable, args, {
    cwd, encoding: "utf8", env: { ...process.env, PYTHONIOENCODING: "utf-8" },
  });
  if (result.error) throw result.error;
  assert.equal(result.signal, null);
  return { status: result.status, stdout: result.stdout.trim(), stderr: result.stderr.trim() };
}

const oldRun = (args, cwd = scratch) => run(python, ["-B", oracle, ...args], cwd);
const newRun = (args, cwd = scratch) => run(process.execPath, [command, ...args], cwd);
const readJson = (docs, path) => JSON.parse(readFileSync(join(docs, path), "utf8"));
const canonical = (text) => text.replace(/\r\n/g, "\n");

function writeJson(docs, path, value, newline = "\n") {
  const body = JSON.stringify(value, null, 2).replaceAll(JSON.stringify(extensionMarker), extension) + "\n";
  writeFileSync(join(docs, path), body.replaceAll("\n", newline));
}

function files(docs, trackTime = false) {
  return new Map(readdirSync(docs, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
    .map((entry) => {
      const path = join(entry.parentPath, entry.name);
      const content = readFileSync(path);
      return [relative(docs, path), trackTime ? [content, statSync(path, { bigint: true }).mtimeNs] : content];
    }));
}

function succeeds(result, output) {
  assert.deepEqual(result, { status: 0, stdout: output, stderr: "" });
}

function fails(result, diagnostic, status = 1) {
  assert.equal(result.status, status, JSON.stringify(result));
  assert.equal(result.stdout, "");
  assert.match(result.stderr, diagnostic);
}

try {
  const archive = execFileSync("git", ["archive", "--format=zip", revision, "docs", "scripts/apply_editorial_reviews.py"], {
    cwd: root, maxBuffer: 16 * 1024 * 1024,
  });
  execFileSync(python, ["-B", "-c",
    "from io import BytesIO; from sys import argv, stdin; from zipfile import ZipFile; ZipFile(BytesIO(stdin.buffer.read())).extractall(argv[1])",
    legacy,
  ], { input: archive });
  const pinnedDocs = join(legacy, "docs");
  const candidateDocs = join(candidate, "docs");
  cpSync(pinnedDocs, candidateDocs, { recursive: true });
  mkdirSync(dirname(command), { recursive: true });
  cpSync(join(root, "scripts", "apply_editorial_reviews.ts"), command);
  cpSync(join(root, "scripts", "editorial_json.ts"), join(candidate, "scripts", "editorial_json.ts"));
  cpSync(join(root, "contracts"), join(candidate, "contracts"), { recursive: true });
  cpSync(join(root, "package.json"), join(candidate, "package.json"));

  succeeds(oldRun(["--check"]), cleanCheck);
  succeeds(newRun(["--check"]), cleanCheck);
  succeeds(oldRun([]), cleanApply);
  succeeds(newRun([]), cleanApply);
  assert.deepEqual(files(candidateDocs), files(pinnedDocs));
  console.log(`Pinned ${revision} on ${process.version}: 26 files, 0 stale and byte-identical default apply from a separate cwd.`);

  const workingPython = join(scratch, "working-python", "docs");
  cpSync(pinnedDocs, workingPython, { recursive: true });
  const feed = readJson(workingPython, feedPath);
  const index = readJson(workingPython, indexPath);
  const reviewed = new Set(readdirSync(join(pinnedDocs, "contributions")).filter((name) => /^review-.*\.json$/.test(name))
    .flatMap((name) => readJson(pinnedDocs, join("contributions", name)).events.map(({ url }) => url)));
  const [curated, retainedFirst, retainedSecond, untouched, stale] = feed.events.filter(({ url }) => !reviewed.has(url));
  const originalDetail = join(itemsPath, index.events[feed.events.indexOf(untouched)].id + ".json");
  const staleDetail = join(itemsPath, index.events[feed.events.indexOf(stale)].id + ".json");
  const observed_on = "2026-12-31";
  Object.assign(curated, { observed_on, title: feedTitle });
  Object.assign(retainedFirst, { observed_on });
  Object.assign(retainedSecond, { observed_on });
  const added = { ...curated, url: "https://example.org/public-publisher-fixture", title: newTitle };
  curated.summary = "Discarded review clip " + "📝".slice(0, 1);
  const approved = {
    ...curated, title: approvedTitle, summary: '概要 "\\path": 保険\nمرحبا',
    published_on: "2026-12-30", publication_label: "公开", extension: extensionMarker,
  };
  feed.last_run = null;
  feed.last_attempt = { started_at: "2026-12-31T19:20:00Z", checked: 25, succeeded: 0 };
  index.last_run = { started_at: "2026-12-31T19:20:00Z", checked: 25, succeeded: 25 };
  delete index.last_attempt;
  index.extension = extensionMarker;
  writeJson(workingPython, feedPath, feed, "\r\n");
  writeJson(workingPython, indexPath, index);
  writeJson(workingPython, join("contributions", "review-z.json"), { events: [curated, added] });
  const latestReview = join("contributions", "review-é.json");
  writeJson(workingPython, latestReview, { events: [approved] }, "\r\n");
  const latestReviewFile = join(workingPython, latestReview);
  writeFileSync(latestReviewFile, readFileSync(latestReviewFile, "utf8").replace("📝", "\\ud83d\\udcdd"));
  rmSync(join(workingPython, originalDetail));
  writeFileSync(join(workingPython, staleDetail), "{}\n");
  cpSync(workingPython, candidateDocs, { recursive: true });
  rmSync(join(candidateDocs, originalDetail));

  const legacyInputs = files(workingPython, true);
  const candidateInputs = files(candidateDocs, true);
  const oldStale = oldRun(["--docs", "docs", "--check"], dirname(workingPython));
  const newStale = newRun(["--docs", "docs", "--check"], candidate);
  fails(oldStale, /^Stale editorial snapshot:/);
  assert.deepEqual(newStale, oldStale);
  assert.ok(newStale.stderr.endsWith([feedPath, indexPath].map((path) => join("docs", path)).join(", ")));
  assert.deepEqual(files(workingPython, true), legacyInputs);
  assert.deepEqual(files(candidateDocs, true), candidateInputs);

  const repaired = oldRun(["--docs", workingPython]);
  assert.equal(repaired.status, 0, repaired.stderr);
  assert.match(repaired.stdout, /^Editorial snapshot: 27 files checked; [1-9]\d* updated$/);
  succeeds(newRun([]), repaired.stdout);
  assert.deepEqual(files(candidateDocs), files(workingPython), "whole-tree native disk byte parity");

  const result = readJson(candidateDocs, feedPath);
  const resultIndex = readJson(candidateDocs, indexPath);
  assert.deepEqual(result.events.slice(0, 4).map(({ url }) => url),
    [curated.url, added.url, retainedFirst.url, retainedSecond.url]);
  assert.equal(result.events[0].title, approvedTitle);
  assert.equal(result.events[1].title, newTitle);
  assert.deepEqual(result.last_attempt, feed.last_attempt);
  assert.equal(result.last_run, null);
  assert.deepEqual(resultIndex.last_run, index.last_run);
  assert.equal(Object.hasOwn(resultIndex, "last_attempt"), false);

  const paths = [resultIndex.search_file, ...resultIndex.events.map(({ id }) => id + ".json")];
  for (const name of paths) {
    const path = join(itemsPath, name);
    const body = readFileSync(join(candidateDocs, path), "utf8");
    const canonicalBody = canonical(body);
    assert.equal(canonicalBody, canonical(readFileSync(join(workingPython, path), "utf8")));
    assert.equal(createHash("sha256").update(canonicalBody, "utf8").digest("hex"),
      name.replace(/^search-/, "").slice(0, -5));
  }
  const approvedPath = join(itemsPath, resultIndex.events[0].id + ".json");
  const nativeBody = readFileSync(join(candidateDocs, approvedPath), "utf8");
  assert.equal(nativeBody, canonical(nativeBody).replaceAll("\n", EOL));
  assert.match(canonical(nativeBody), /"2026": \[\n      1\.0,\n      -0\.0,\n      1e-06,\n      1e\+16,\n      9007199254740993\n    \],\n    "2024":/);
  const expectedFiles = files(candidateDocs);
  const currentTimes = files(candidateDocs, true);
  succeeds(newRun(["--docs", candidateDocs, "--check"]), "Editorial snapshot: 27 files checked; 0 stale");
  succeeds(newRun(["--docs", candidateDocs]), "Editorial snapshot: 27 files checked; 0 updated");
  assert.deepEqual(files(candidateDocs, true), currentTimes);
  console.log("Changed public fixture: mixed LF/CRLF, stable ties, last review precedence, Unicode and additive metadata; stale check was read-only and repair matched the full native disk tree and canonical digests.");

  const oppositeNewline = EOL === "\n" ? "\r\n" : "\n";
  writeFileSync(join(candidateDocs, approvedPath), canonical(nativeBody).replaceAll("\n", oppositeNewline));
  const alternateFiles = files(candidateDocs, true);
  succeeds(newRun(["--check"]), "Editorial snapshot: 27 files checked; 0 stale");
  succeeds(oldRun(["--docs", candidateDocs, "--check"]), "Editorial snapshot: 27 files checked; 0 stale");
  assert.deepEqual(files(candidateDocs, true), alternateFiles);

  rmSync(join(candidateDocs, approvedPath));
  succeeds(run(python, ["-B", previous, "--docs", candidateDocs], scratch), "Editorial snapshot: 27 files checked; 1 updated");
  assert.deepEqual(files(candidateDocs), expectedFiles);
  succeeds(newRun(["--check"]), "Editorial snapshot: 27 files checked; 0 stale");
  console.log("Both newline variants pass both checks. The ordinary Python command restored the deleted detail with identical native bytes.");

  const invalid = [
    ["missing-feed", (docs) => rmSync(join(docs, feedPath)), /updates\.json/],
    ["missing-index", (docs) => rmSync(join(docs, indexPath)), /update-index\.json/],
    ["missing-reviews", (docs) => rmSync(join(docs, "contributions"), { recursive: true }), /No editorial reviews found/],
    ["invalid-review", (docs) => writeFileSync(join(docs, reviewPath), "{"), /review-2026-12-11\.json/, /JSONDecodeError/],
    ["invalid-utf8", (docs) => writeFileSync(join(docs, reviewPath), Buffer.from([0xff])), /Invalid UTF-8/, /UnicodeDecodeError/],
    ["split-summary-emoji", (docs) => {
      const changed = readJson(docs, reviewPath);
      changed.events[0].summary = "Review clip " + "📝".slice(0, 1);
      writeJson(docs, reviewPath, changed);
    }, /Invalid Unicode: unpaired UTF-16 surrogate/, /UnicodeEncodeError/],
    ["split-metadata-key-emoji", (docs) => {
      const changed = readJson(docs, reviewPath);
      changed.events[0].extension = { ["📝".slice(1)]: "note" };
      writeJson(docs, reviewPath, changed);
    }, /Invalid Unicode: unpaired UTF-16 surrogate/, /UnicodeEncodeError/],
    ["source-mismatch", (docs) => {
      const changed = readJson(docs, indexPath);
      changed.sources.pop();
      writeJson(docs, indexPath, changed);
    }, /Feed and index sources differ/],
    ["unknown-topic", (docs) => {
      const changed = readJson(docs, reviewPath);
      changed.events[0].topic = "unknown-fixture-topic";
      writeJson(docs, reviewPath, changed);
    }, /Unknown source or topic/],
    ["duplicate-url", (docs) => {
      const changed = readJson(docs, feedPath);
      changed.events.push(untouched);
      writeJson(docs, feedPath, changed);
    }, /Duplicate update URL/],
  ];
  for (const [label, change, diagnostic, pythonDiagnostic = diagnostic] of invalid) {
    const docs = join(scratch, label, "docs");
    cpSync(pinnedDocs, docs, { recursive: true });
    writeFileSync(join(docs, staleDetail), "{}\n");
    change(docs);
    const before = files(docs, true);
    fails(newRun(["--docs", docs]), diagnostic);
    assert.deepEqual(files(docs, true), before, label + " must fail before writes");
    fails(oldRun(["--docs", docs]), pythonDiagnostic);
    assert.deepEqual(files(docs, true), before, label + " must fail before writes");
  }
  const invalidV1 = join(scratch, "invalid-v1", "docs");
  cpSync(pinnedDocs, invalidV1, { recursive: true });
  writeFileSync(join(invalidV1, staleDetail), "{}\n");
  const malformed = readJson(invalidV1, reviewPath);
  delete malformed.events[0].summary;
  writeJson(invalidV1, reviewPath, malformed);
  const invalidBefore = files(invalidV1, true);
  fails(newRun(["--docs", invalidV1]), /Invalid v1 review event/);
  assert.deepEqual(files(invalidV1, true), invalidBefore);
  fails(newRun(["--docs"]), /Usage:/, 2);
  fails(newRun(["--unknown"]), /Usage:/, 2);
  succeeds(newRun(["--help"]), "Usage: node scripts/apply_editorial_reviews.ts [--docs PATH] [--check]");
  console.log("Missing or invalid inputs, duplicate URLs and cross-file mismatches fail before writing. CLI misuse exits 2.");
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
