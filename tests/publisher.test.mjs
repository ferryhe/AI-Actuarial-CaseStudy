import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { EOL, tmpdir } from "node:os";
import { delimiter, dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const revision = "8a366bacd61673a6503f5efdddc5d7e2c0ed7c0b";
const fragmentRevision = "126032494aedda870b05276e55c720143be2db51";
const previousRevision = "2c2546c05f0ff4e9798a82ea991681a468bb7142";
const editorialScript = "scripts/apply_editorial_reviews.py";
const root = fileURLToPath(new URL("../", import.meta.url));
const env = { ...process.env, PYTHONIOENCODING: "utf-8" };
const pathKey = Object.keys(env).find((key) => key.toUpperCase() === "PATH") ?? "PATH";
const nodePath = [dirname(process.execPath), env[pathKey]].join(delimiter);
const python = execFileSync(process.env.PYTHON || "python", ["-B", "-c", "import sys; print(sys.executable)"], {
  encoding: "utf8", env,
}).trim();
const scratch = mkdtempSync(join(tmpdir(), "monitor-publisher-"));
const legacy = join(scratch, "legacy");
const candidate = join(scratch, "candidate");
const rollback = join(scratch, "rollback");
const oracle = join(legacy, editorialScript);
const command = join(candidate, editorialScript);
const bridge = join(candidate, "scripts", "apply_editorial_reviews.ts");
const feedPath = join("data", "updates.json");
const indexPath = join("data", "update-index.json");
const itemsPath = join("data", "update-items");
const reviewPath = join("contributions", "review-2026-12-11.json");
const briefPath = join("data", "iaa-brief.md");
const fragmentPath = join("contributions", "approved-brief.md");
const cleanCheck = "Editorial snapshot: 26 files checked; 0 stale";
const cleanApply = "Editorial snapshot: 26 files checked; 0 updated";
const feedTitle = "原始摘要";
const approvedTitle = "Évaluation d’assurance 📝";
const newTitle = "寿险研究 — Δ";
const extension = '{ "2026": [1.0, -0.0, 0.000001, 1e16, 9007199254740993], "2024": { "note": "审阅" } }';
const extensionMarker = "__fixture_extension__";

function run(executable, args, cwd, path = nodePath) {
  const result = spawnSync(executable, args, {
    cwd, encoding: "utf8", env: { ...env, [pathKey]: path },
  });
  if (result.error) throw result.error;
  assert.equal(result.signal, null);
  return { status: result.status, stdout: result.stdout.trim(), stderr: result.stderr.trim() };
}

const oldRun = (args, cwd = scratch) => run(python, ["-B", oracle, ...args], cwd);
const newRun = (args, cwd = scratch, path = nodePath) => run(python, ["-B", command, ...args], cwd, path);
const rollbackRun = (args) => run(python, ["-B", join(rollback, editorialScript), ...args], scratch, scratch);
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

function checkRadar(pinnedDocs) {
  const sourcePath = join("data", "sources.json");
  const archivePath = join("data", "quarterly-radar.md");
  const radarPath = join("data", "radar", "index.json");
  const q4Path = join("data", "radar", "2026-Q4.json");
  const q3Path = join("data", "radar", "2026-Q3.json");
  const q3Markdown = join("data", "radar", "2026-Q3.md");
  const q3Download = "- [2026-Q3](radar/2026-Q3.md)";
  const [q4Event] = readJson(pinnedDocs, q4Path);
  const [q3Event, secondQ3Event] = readJson(pinnedDocs, q3Path);
  const [profile] = readJson(pinnedDocs, sourcePath).sources;
  const tutorials = "https://github.com/actuarial-data-science/Tutorials";
  const tutorialLink = "[Open actuarial machine-learning tutorials](<" + tutorials + ">)";
  const privacyTutorial = tutorials + "/tree/master/15%20-%20Privacy-preserving%20machine%20learning";
  const firstQ3Bullet = readFileSync(join(pinnedDocs, q3Markdown), "utf8").split(/\r?\n/).find((line) => line.startsWith("- ["));
  const changeJson = (docs, path, edit) => {
    const value = readJson(docs, path);
    edit(value);
    writeJson(docs, path, value);
  };
  const changeMarkdown = (docs, path, from, to) => {
    const file = join(docs, path);
    const before = readFileSync(file, "utf8");
    assert.ok(before.includes(from), from);
    writeFileSync(file, before.replace(from, to));
  };

  for (const [label, path, identifier, change] of [
    ["empty quarter", q4Path, q4Event.url, (docs) => writeJson(docs, q4Path, [])],
    ["reviewed summary", q4Path, q4Event.url, (docs) => {
      const summary = "New approved estimate.";
      const untouched = ([path]) => path === sourcePath || path === archivePath || dirname(path) === dirname(q4Path);
      const radarBefore = new Map([...files(docs, true)].filter(untouched));
      changeJson(docs, reviewPath, ({ events }) => {
        assert.equal(events[0].url, q4Event.url);
        events[0].summary = summary;
      });
      succeeds(newRun(["--docs", docs]), "Editorial snapshot: 27 files checked; 4 updated");
      const feed = readJson(docs, feedPath);
      const index = readJson(docs, indexPath);
      const row = feed.events.findIndex(({ url }) => url === q4Event.url);
      assert.equal(feed.events[row].summary, summary);
      assert.equal(readJson(docs, join(itemsPath, index.events[row].id + ".json")).summary, summary);
      assert.ok(readJson(docs, join(itemsPath, index.search_file))[index.events[row].id].endsWith(summary));
      assert.deepEqual(new Map([...files(docs, true)].filter(untouched)), radarBefore);
    }],
    ["source name", sourcePath, profile.id, (docs) => changeJson(docs, sourcePath, ({ sources }) => {
      sources[0].name = "Stale source name";
    })],
    ["Markdown summary", q3Markdown, q3Event.url, (docs) =>
      changeMarkdown(docs, q3Markdown, q3Event.summary, "Stale Markdown summary.")],
    ["missing download", q3Markdown, "2026-Q3", (docs) => rmSync(join(docs, q3Markdown))],
    ["duplicate member", q4Path, q4Event.url, (docs) => changeJson(docs, q4Path, (events) => events.push(events[0]))],
    ["compact filter profile", indexPath, profile.id, (docs) => changeJson(docs, indexPath, ({ sources }) => {
      sources.shift();
    })],
    ["compact Radar profile", radarPath, profile.id, (docs) => changeJson(docs, radarPath, ({ sources }) => {
      sources[0].summary = profile.summary;
    })],
    ["Radar topics", radarPath, "topics", (docs) => changeJson(docs, radarPath, ({ topics }) => topics.reverse())],
    ["Radar index order", radarPath, "2026-Q4", (docs) => changeJson(docs, radarPath, ({ quarters }) => quarters.reverse())],
    ["quarter URL order", q3Path, q3Event.url, (docs) => changeJson(docs, q3Path, (events) => events.reverse())],
    ["duplicate across quarters", q3Path, q4Event.url, (docs) => {
      changeJson(docs, feedPath, ({ quarters }) => quarters["2026-Q3"].push(q4Event.url));
      changeJson(docs, q3Path, (events) => events.push(q4Event));
    }],
    ["quarter event fields", q3Path, q3Event.url, (docs) => changeJson(docs, q3Path, (events) => {
      events[0].title += " (stale)";
    })],
    ["malformed extra quarter event", q3Path, privacyTutorial, (docs) => changeJson(docs, q3Path, (events) => {
      const { title, ...malformed } = readJson(docs, feedPath).events.find(({ url }) => url === privacyTutorial);
      events.push(malformed);
    })],
    ["Markdown event link", q3Markdown, q3Event.url, (docs) =>
      changeMarkdown(docs, q3Markdown, q3Event.url, "https://example.org/stale")],
    ["extra Markdown event", q3Markdown, q3Event.url, (docs) => {
      const file = join(docs, q3Markdown);
      const original = readFileSync(file, "utf8");
      writeFileSync(file, original.replace(/^- \[/m, "- [Unselected update](<https://example.org/unselected>)\n- ["));
    }],
    ["extra numbered Markdown event", q3Markdown, [q3Event.url, tutorials], (docs) =>
      changeMarkdown(docs, q3Markdown, firstQ3Bullet,
        "1. [Old tutorials](<" + tutorials + ">) · Actuarial Data Science. Historical tutorials copied from Updates.\n\n" + firstQ3Bullet)],
    ["duplicate numbered Markdown event", q3Markdown, [secondQ3Event.url, q3Event.url], (docs) =>
      changeMarkdown(docs, q3Markdown, firstQ3Bullet, "1. " + firstQ3Bullet.slice(2) + "\n\n" + firstQ3Bullet)],
    ...[["bold", "**" + tutorialLink + "**"], ["italic", "_" + tutorialLink + "_"], ["prefixed", "Also see " + tutorialLink]]
      .map(([style, body]) => [
        "extra " + style + " Markdown event", q3Markdown, [q3Event.url, tutorials],
        (docs) => changeMarkdown(docs, q3Markdown, firstQ3Bullet,
          "- " + body + " · Actuarial Data Science Tutorials. Historical tutorials copied from Updates.\n\n" + firstQ3Bullet),
      ]),
    ...[["fenced Markdown events", "```markdown"], ["commented Markdown events", "<!--"]]
      .map(([label, opener]) => [
        label, q3Markdown, q3Event.url,
        (docs) => changeMarkdown(docs, q3Markdown, "- [" + q3Event.title, opener + "\n- [" + q3Event.title),
      ]),
    ["archive link", archivePath, "2026-Q3", (docs) =>
      changeMarkdown(docs, archivePath, "radar/2026-Q3.md", "radar/2026-Q2.md")],
    ["commented archive download", archivePath, "2026-Q3", (docs) =>
      changeMarkdown(docs, archivePath, q3Download, "<!--\n" + q3Download + "\n-->")],
    ["fenced archive downloads", archivePath, "2026-Q4", (docs) => {
      const file = join(docs, archivePath);
      const fence = "~".repeat(3);
      const original = canonical(readFileSync(file, "utf8"));
      writeFileSync(file, original.replace("\n\n", "\n\n" + fence + "\n") + fence + "\n");
    }],
    ["extra ordered archive download", archivePath, "2026-Q1", (docs) => {
      const file = join(docs, archivePath);
      writeFileSync(file, readFileSync(file, "utf8") + "\n1. [2026-Q1](radar/2026-Q1.md)\n");
    }],
    ...[sourcePath, indexPath, radarPath].map((path) => [
      "missing source field " + path.replaceAll(/[\\/]/g, "-"), path, profile.id,
      (docs) => changeJson(docs, path, ({ sources }) => { delete sources[0].name; }),
    ]),
    ...[sourcePath, indexPath, radarPath].map((path) => [
      "missing source ID " + path.replaceAll(/[\\/]/g, "-"), path, profile.id,
      (docs) => changeJson(docs, path, ({ sources }) => { delete sources[0].id; }),
    ]),
    ["malformed Radar quarter", radarPath, "2026-Q5", (docs) => changeJson(docs, radarPath, ({ quarters }) => {
      quarters[0] = "2026-Q5";
    })],
  ]) {
    const docs = join(scratch, "radar", label, "docs");
    cpSync(pinnedDocs, docs, { recursive: true });
    change(docs);
    const before = files(docs, true);
    const result = newRun(["--docs", docs, "--check"]);
    assert.equal(result.status, 1, `${label}: ${JSON.stringify(result)}`);
    assert.equal(result.stdout, "");
    const identifiers = Array.isArray(identifier) ? identifier : [identifier];
    assert.ok(result.stderr.includes(path) && identifiers.every((id) => result.stderr.includes(id)), result.stderr);
    assert.deepEqual(files(docs, true), before, label + ": check must be read-only");
    console.log(`R13.1 ${label}: check exit ${result.status}, bytes and modification times unchanged.`);
  }

  const docs = join(scratch, "radar", "multiline", "docs");
  cpSync(pinnedDocs, docs, { recursive: true });
  const title = "Experiment [replication]\nfollow-up";
  const summary = ["Core result.", "- Method notes", "  1. [Method](<https://example.org/method>)",
    "```markdown", "- [Example](<https://example.org/example>)", "```", "Additional evidence."].join("\n");
  changeJson(docs, feedPath, ({ events }) => {
    Object.assign(events.find(({ url }) => url === q3Event.url), { title, summary });
  });
  changeJson(docs, q3Path, (events) => {
    const fields = { ...events[0], title, summary };
    events[0] = Object.fromEntries(Object.entries(fields).reverse());
  });
  changeMarkdown(docs, q3Markdown, q3Event.title, "Experiment \\[replication\\] follow-up");
  changeMarkdown(docs, q3Markdown, q3Event.summary, summary);
  const repaired = newRun(["--docs", docs]);
  assert.equal(repaired.status, 0, repaired.stderr);
  const before = files(docs, true);
  succeeds(newRun(["--docs", docs, "--check"]), "Editorial snapshot: 27 files checked; 0 stale");
  assert.deepEqual(files(docs, true), before);
  console.log("R13.1 clean Markdown with an escaped label and a multiline summary containing a link passed without writes.");
}

function checkBrief(pinnedDocs) {
  const docs = join(scratch, "brief", "docs");
  cpSync(pinnedDocs, docs, { recursive: true });
  const brief = join(docs, briefPath);
  const original = readFileSync(brief, "utf8");
  const begin = "<!-- BEGIN EDITORIAL REVIEWS -->";
  const end = "<!-- END EDITORIAL REVIEWS -->";
  const approved = original.match(/^<!-- BEGIN EDITORIAL REVIEWS -->\n[\s\S]*?^<!-- END EDITORIAL REVIEWS -->$/m)[0];
  const stripped = original.replace(approved + "\n\n", "");
  const suffix = " (unreviewed discovery list)";
  const bare = original.replace(suffix, "");
  const crlf = original.replaceAll("\n", "\r\n");
  const mixed = "\tMaintainer note\r\n\r\n" + original;
  const staleBrief = /Stale editorial snapshot: .*iaa-brief\.md/;
  const check = ["--docs", docs, "--check"];
  const apply = ["--docs", docs];
  const clean = files(docs);
  const annotated = original.replace(begin, [
    "<!-- Editorial reviews were approved on December 11. -->",
    "  <!-- Preserve the note before the BEGIN EDITORIAL REVIEWS marker. -->",
    "<!-- END EDITORIAL REVIEWS closes the published section. -->",
    "",
    begin,
  ].join("\n"));
  writeFileSync(brief, annotated);
  const annotatedBefore = files(docs, true);
  succeeds(newRun(check), "Editorial snapshot: 27 files checked; 0 stale");
  succeeds(newRun(apply), "Editorial snapshot: 27 files checked; 0 updated");
  assert.deepEqual(files(docs, true), annotatedBefore, "ordinary editorial comments are not markers");
  const archived = original.replace(begin + "\n", [
    begin,
    "<!-- Snapshot retained from the December 10 editorial review. -->",
    "<!-- Archive note",
    "# Earlier snapshot",
    "-->",
    "",
  ].join("\n")).replace("Five proposed additions", "Four proposed additions");

  for (const [label, input, restored] of [
    ["missing / unreviewed list", stripped, original],
    ["missing / bare list", stripped.replace(suffix, ""), bare],
    ["missing / CRLF list", crlf.replace(approved.replaceAll("\n", "\r\n") + "\r\n\r\n", ""), crlf],
    ["stale / mixed surrounding newlines", mixed.replace("Five proposed additions", "Old tally"), mixed],
    ["stale / adjacent editorial comments", annotated.replace("Five proposed additions", "Old tally"), annotated],
    ["stale / archive comments within marked section", archived, original],
    ["stale / changed section heading", original.replace("## Editorial contribution reviews", "## Previously approved"), original],
    ["stale / placeholder section", original.replace(approved, [begin, "Awaiting a rebuild.", end].join("\n")), original],
  ]) {
    writeFileSync(brief, input);
    const before = files(docs, true);
    const failure = newRun(check);
    fails(failure, staleBrief);
    assert.deepEqual(files(docs, true), before, label + ": check must be read-only");
    succeeds(newRun(apply), "Editorial snapshot: 27 files checked; 1 updated");
    assert.deepEqual(files(docs), new Map(clean).set(briefPath, Buffer.from(restored)), label);
    const after = files(docs, true);
    succeeds(newRun(check), "Editorial snapshot: 27 files checked; 0 stale");
    succeeds(newRun(apply), "Editorial snapshot: 27 files checked; 0 updated");
    assert.deepEqual(files(docs, true), after, label + ": reapply must keep bytes and times");
    console.log(`R10.1–R10.3 ${label}: check exit ${failure.status}, one brief updated, clean check exit 0, reapply updated 0.`);
  }

  const fragment = join(docs, fragmentPath);
  const originalFragment = readFileSync(fragment, "utf8");
  assert.equal(canonical(originalFragment), approved + "\n");
  const targets = ["two-stage-tabpfn.html", "non-life-pricing-agent.html",
    "review-2026-12-10.md", "iaa-candidate-entries-2026-12-10.md"];
  const paths = targets.map((name) => {
    const href = "../contributions/" + name;
    assert.ok(approved.includes(`](${href})`), href);
    const path = join(dirname(brief), href);
    assert.ok(statSync(path).isFile(), path);
    return path;
  });

  const invalidMarkers = /Malformed editorial review markers/;
  const invalidHeading = /exactly one Current review list heading/;
  const crossedHeading = /Malformed editorial review markers: approved section crosses the Current review list heading/;
  const crossedPreamble = /Malformed editorial review markers: approved section crosses the brief preamble/;
  const heading = "## Current review list" + suffix;
  const intro = original.split("\n\n")[1];
  const noBegin = original.replace(begin + "\n", "");
  const misplacedEnd = original.replace(end + "\n", "")
    .replace(/(^## Current review list.*\n\n- .*)$/m, "$1\n" + end);
  const reject = (diagnostic, label) => {
    const before = files(docs, true);
    for (const args of [check, apply]) {
      fails(newRun(args), diagnostic);
      assert.deepEqual(files(docs, true), before, label + ": invalid input must fail before writes");
    }
  };
  const proposal = paths[0];
  const proposalBytes = readFileSync(proposal);
  const proposalHref = "../contributions/" + targets[0];
  const titled = (text) => text
    .replace(/\]\((https:\/\/[^)]+)\)/, ']( <$1> "Original source" )')
    .replace(/\]\((https:\/\/[^)]+)\)/, ']( $1 "Original source" )')
    .replace(`](${proposalHref})`, `]( ${proposalHref} "Full English proposal" )`);
  writeFileSync(fragment, titled(originalFragment));
  writeFileSync(brief, titled(original));
  const titledBefore = files(docs, true);
  succeeds(newRun(check), "Editorial snapshot: 27 files checked; 0 stale");
  succeeds(newRun(apply), "Editorial snapshot: 27 files checked; 0 updated");
  assert.deepEqual(files(docs, true), titledBefore);
  rmSync(proposal);
  reject(/Missing editorial brief link target: .*two-stage-tabpfn\.html/, "titled link target");
  writeFileSync(proposal, proposalBytes);
  const orphan = originalFragment.replace(/https:\/\/[^)]+/, "https://example.org/not-yet-in-updates");
  writeFileSync(fragment, orphan);
  reject(/Proposal needs a matching Updates entry: .*two-stage-tabpfn\.html/, "proposal without an update");
  const publicHref = "https://ferryhe.github.io/AI-Actuarial-CaseStudy/contributions/" + targets[0];
  writeFileSync(fragment, orphan.replace(proposalHref, publicHref + "#evidence"));
  reject(/Proposal needs a matching Updates entry: .*two-stage-tabpfn\.html/, "absolute proposal without an update");
  writeFileSync(fragment, originalFragment);

  writeFileSync(brief, original.replace(begin + "\n", "").replace(end + "\n", ""));
  reject(invalidMarkers, "unmarked approved section");

  const repairableDetail = join(docs, itemsPath, readJson(docs, indexPath).events[0].id + ".json");
  writeFileSync(repairableDetail, "{}\n");
  for (const [label, input, diagnostic] of [
    ["missing end", original.replace(end, ""), invalidMarkers],
    ["missing begin", original.replace(begin, ""), invalidMarkers],
    ["duplicate begin", original.replace(begin, begin + "\n" + begin), invalidMarkers],
    ["duplicate block", original.replace(approved, approved + "\n\n" + approved), invalidMarkers],
    ["reversed", original.replace(approved, end + "\n" + begin), invalidMarkers],
    ["broken end", original.replace(end, "<!-- END EDITORIAL REVIEWS ->"), invalidMarkers],
    ["broken pair", original.replace(begin, "<!-- BEGIN  EDITORIAL REVIEWS -->").replace(end, end.slice(0, -1)), invalidMarkers],
    ["indented end marker", original.replace(end, "  " + end), invalidMarkers],
    ["begin before the page title", begin + "\n" + noBegin, crossedPreamble],
    ["begin before the intro", noBegin.replace(intro, begin + "\n" + intro), crossedPreamble],
    ["end after first discovery / unreviewed list", misplacedEnd, crossedHeading],
    ["end after first discovery / bare list", misplacedEnd.replace(suffix, ""), crossedHeading],
    ["missing heading", stripped.replace(heading, "## Recent discoveries"), invalidHeading],
    ["ambiguous heading", stripped.replace(heading, heading + "\n\n## Current review list"), invalidHeading],
  ]) {
    writeFileSync(brief, input);
    reject(diagnostic, label);
  }
  writeFileSync(brief, original);
  for (const [i, path] of paths.entries()) {
    const content = readFileSync(path);
    rmSync(path);
    reject(/Missing editorial brief link target/, targets[i]);
    writeFileSync(path, content);
  }
  console.log("R10.2: both proposal pages and both dated archives resolve, including a titled link. Missing targets, unmarked or malformed sections and ambiguous or absent insertion headings fail before writes.");
}

try {
  const archive = execFileSync("git", ["archive", "--format=zip", revision, "docs", editorialScript], {
    cwd: root, maxBuffer: 16 * 1024 * 1024,
  });
  execFileSync(python, ["-B", "-c",
    "from io import BytesIO; from sys import argv, stdin; from zipfile import ZipFile; ZipFile(BytesIO(stdin.buffer.read())).extractall(argv[1])",
    legacy,
  ], { input: archive });
  const pinnedDocs = join(legacy, "docs");
  const candidateDocs = join(candidate, "docs");
  // The legacy snapshot predates the standalone fragment. Use its original four links.
  writeFileSync(join(pinnedDocs, fragmentPath), execFileSync("git",
    ["show", `${fragmentRevision}:docs/contributions/approved-brief.md`], { cwd: root }));
  cpSync(pinnedDocs, candidateDocs, { recursive: true });
  mkdirSync(dirname(command), { recursive: true });
  cpSync(join(root, editorialScript), command);
  cpSync(join(root, "scripts", "apply_editorial_reviews.ts"), bridge);
  cpSync(join(root, "scripts", "editorial_json.ts"), join(candidate, "scripts", "editorial_json.ts"));
  cpSync(join(root, "contracts"), join(candidate, "contracts"), { recursive: true });
  cpSync(join(root, "package.json"), join(candidate, "package.json"));

  for (const args of [["--help"], ["-h"], ["--unknown"], ["--docs"], ["extra"]]) {
    assert.deepEqual(newRun(args, scratch, scratch), oldRun(args));
  }
  const frozen = files(candidateDocs, true);
  const nodeRequired = /Node\.js 22\.18 or newer/;
  fails(newRun(["--check"], scratch, scratch), nodeRequired);
  const oldNode = run(python, ["-B", "-c", [
    "import runpy, subprocess, sys",
    "from unittest.mock import patch",
    "sys.argv = sys.argv[1:]",
    "with patch('subprocess.run', side_effect=[subprocess.CompletedProcess(['node', '--version'], 0, 'v22.17.0\\n')]):",
    "    runpy.run_path(sys.argv[0], run_name='__main__')",
  ].join("\n"), command, "--check"], scratch);
  fails(oldNode, nodeRequired);
  assert.deepEqual(files(candidateDocs, true), frozen);

  checkRadar(pinnedDocs);
  checkBrief(pinnedDocs);
  const current = newRun(["--docs", join(root, "docs"), "--check"]);
  assert.equal(current.status, 0, current.stderr || current.stdout);

  succeeds(oldRun(["--check"]), cleanCheck);
  succeeds(newRun(["--check"]), "Editorial snapshot: 27 files checked; 0 stale");
  succeeds(oldRun([]), cleanApply);
  succeeds(newRun([]), "Editorial snapshot: 27 files checked; 0 updated");
  assert.deepEqual(files(candidateDocs), files(pinnedDocs));
  cpSync(pinnedDocs, join(candidate, "custom docs"), { recursive: true });
  succeeds(newRun(["--docs=missing", "--d=custom docs", "--ch"], candidate), "Editorial snapshot: 27 files checked; 0 stale");
  succeeds(newRun(["--docs", "custom docs"], candidate), "Editorial snapshot: 27 files checked; 0 updated");
  const measure = join(candidate, "scripts", "measure_indexes.py");
  cpSync(join(root, "scripts", "measure_indexes.py"), measure);
  const measured = run(python, ["-B", "-c", [
    "import runpy, sys",
    "from pathlib import Path",
    "from unittest.mock import patch",
    "sys.path.insert(0, str(Path(sys.argv[1]).parent))",
    "with patch('subprocess.Popen', side_effect=AssertionError('measure should not start a process')):",
    "    runpy.run_path(sys.argv[1], run_name='__main__')",
  ].join("\n"), measure], scratch, scratch);
  assert.equal(measured.status, 0, measured.stderr);
  assert.equal(measured.stderr, "");
  assert.match(measured.stdout, /100,000 rows: filter [\d,]+ bytes, search [\d,]+ bytes/);
  assert.deepEqual(files(candidateDocs, true), frozen);
  console.log(`Pinned ${revision} on ${process.version}: 26 legacy outputs and the approved brief, 0 stale and byte-identical default apply from a separate cwd.`);

  if (process.platform !== "win32") {
    const traversal = join(scratch, "traversal");
    const rootDocs = join(traversal, "docs");
    const nestedDocs = join(traversal, "nested", "docs");
    mkdirSync(join(traversal, "nested", "sub"), { recursive: true });
    cpSync(pinnedDocs, rootDocs, { recursive: true });
    cpSync(pinnedDocs, nestedDocs, { recursive: true });
    symlinkSync("nested/sub", join(traversal, "link"));
    const detail = join(itemsPath, readJson(rootDocs, indexPath).events[0].id + ".json");
    rmSync(join(nestedDocs, detail));
    const nestedStale = files(nestedDocs, true);
    const rootClean = files(rootDocs, true);
    const relativeDocs = "--docs=link/../docs";
    fails(oldRun([relativeDocs, "--check"], traversal), /^Stale editorial snapshot:/);
    fails(newRun([relativeDocs, "--check"], traversal), /^Stale editorial snapshot:/);
    assert.deepEqual(files(nestedDocs, true), nestedStale);
    succeeds(newRun([relativeDocs], traversal), "Editorial snapshot: 27 files checked; 1 updated");
    assert.deepEqual(files(nestedDocs), files(pinnedDocs));
    assert.deepEqual(files(rootDocs, true), rootClean);

    rmSync(join(rootDocs, detail));
    writeFileSync(join(traversal, "regular-file"), "");
    const rootStale = files(rootDocs, true);
    for (const ancestor of ["missing", "regular-file"]) {
      const args = [`--docs=${ancestor}/../docs`];
      const diagnostic = new RegExp(ancestor);
      fails(oldRun(args, traversal), diagnostic);
      fails(newRun(args, traversal), diagnostic);
      assert.deepEqual(files(rootDocs, true), rootStale);
    }
    console.log("POSIX --docs follows symlink/.. and rejects missing or non-directory ancestors without changing an unintended tree.");
  }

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
  succeeds(newRun([]), repaired.stdout.replace("27 files checked", "28 files checked"));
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
  succeeds(newRun(["--docs", candidateDocs, "--check"]), "Editorial snapshot: 28 files checked; 0 stale");
  succeeds(newRun(["--docs", candidateDocs]), "Editorial snapshot: 28 files checked; 0 updated");
  assert.deepEqual(files(candidateDocs, true), currentTimes);
  console.log("Changed public fixture: mixed LF/CRLF, stable ties, last review precedence, Unicode and additive metadata; stale check was read-only and repair matched the full native disk tree and canonical digests.");

  const oppositeNewline = EOL === "\n" ? "\r\n" : "\n";
  writeFileSync(join(candidateDocs, approvedPath), canonical(nativeBody).replaceAll("\n", oppositeNewline));
  const alternateFiles = files(candidateDocs, true);
  succeeds(newRun(["--check"]), "Editorial snapshot: 28 files checked; 0 stale");
  succeeds(oldRun(["--docs", candidateDocs, "--check"]), "Editorial snapshot: 27 files checked; 0 stale");
  assert.deepEqual(files(candidateDocs, true), alternateFiles);

  cpSync(candidate, rollback, { recursive: true });
  writeFileSync(join(rollback, editorialScript), execFileSync("git", ["show", `${previousRevision}:${editorialScript}`], { cwd: root }));
  const rollbackDocs = join(rollback, "docs");
  rmSync(join(rollbackDocs, approvedPath));
  const rollbackStale = files(rollbackDocs, true);
  fails(rollbackRun(["--check"]), /^Stale editorial snapshot:/);
  assert.deepEqual(files(rollbackDocs, true), rollbackStale);
  succeeds(rollbackRun([]), "Editorial snapshot: 27 files checked; 1 updated");
  assert.deepEqual(files(rollbackDocs), expectedFiles);
  succeeds(rollbackRun(["--check"]), "Editorial snapshot: 27 files checked; 0 stale");
  console.log(`Both newline variants pass both checks. Rolling back to ${previousRevision} restored the deleted detail with identical native bytes without Node.`);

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
  writeFileSync(bridge, 'console.log("child output"); console.error("child error"); process.exitCode = 7;\n');
  assert.deepEqual(newRun(["--check"]), { status: 7, stdout: "child output", stderr: "child error" });
  if (process.platform !== "win32") {
    writeFileSync(bridge, 'process.kill(process.pid, "SIGTERM");\n');
    assert.equal(newRun(["--check"]).status, 143);
  }
  console.log("Missing or invalid inputs, duplicate URLs and cross-file mismatches fail before writing. Python help and usage exits match the archived command without Node.");
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
