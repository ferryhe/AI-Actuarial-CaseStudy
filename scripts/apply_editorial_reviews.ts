import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { EOL } from "node:os";
import { dirname, join } from "node:path";
import { isDeepStrictEqual, parseArgs } from "node:util";
import {
  isEvent, isFeed, isFilterIndex, isRadarIndex, isSourceCatalog, isSourceMetadata, isSourceProfile,
  type Event, type Feed, type FilterIndex, type SourceMetadata,
} from "../contracts/v1.ts";
import { encodeEditorialJson, parseEditorialJson } from "./editorial_json.ts";

const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const digest = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
const isMissing = (error: unknown) => error instanceof Error && "code" in error && error.code === "ENOENT";
const normalizeNewlines = (text: string) => text.replace(/\r\n?/g, "\n");
const markdownListRow = /^ {0,3}(?:[-+*]|\d{1,9}[.)])(?:[ \t]+([^\n]*)|$)/gm;
const markdownInlineLink = /\[((?:\\[\[\]]|[^\]\n])*)\]\((?:<([^>\n]+)>|([^)\n]+))\)/;

function readText(path: string): string {
  const bytes = readFileSync(path);
  try {
    return utf8.decode(bytes);
  } catch {
    throw new Error(`Invalid UTF-8: ${path}`);
  }
}

function readJson(path: string): unknown {
  const text = normalizeNewlines(readText(path));
  try {
    return parseEditorialJson(text);
  } catch (error) {
    throw new Error(`Invalid JSON: ${path}: ${error instanceof Error ? error.message : error}`);
  }
}

function reviewNames(directory: string): string[] {
  let names;
  try {
    names = readdirSync(directory);
  } catch (error) {
    if (isMissing(error)) return [];
    throw error;
  }
  const windows = process.platform === "win32";
  const key = (name: string) => windows ? name.toLowerCase() : name;
  return names.filter((name) => key(name).startsWith("review-") && key(name).endsWith(".json"))
    .sort((left, right) => Buffer.compare(Buffer.from(key(left)), Buffer.from(key(right))));
}

function markedBlock(text: string, path: string) {
  // Count marker-like lines with broken delimiters while leaving editorial prose alone.
  const markers = [...text.matchAll(/^(?:.*?<!?-*[ \t]*|[ \t]*)(?:BEGIN|END)[ \t]+EDITORIAL[ \t]+REVIEWS?[ \t!>-]*$/gim)];
  if (markers.length === 0) return undefined;
  const [begin, end] = markers;
  if (markers.length !== 2 || begin?.[0] !== "<!-- BEGIN EDITORIAL REVIEWS -->"
      || end?.[0] !== "<!-- END EDITORIAL REVIEWS -->") {
    throw new Error(`Malformed editorial review markers: ${path}`);
  }
  return { start: begin.index, end: end.index + end[0].length, afterBegin: begin.index + begin[0].length };
}

function expectedBrief(path: string, fragmentPath: string, updateUrls: ReadonlySet<string>): Buffer {
  const fragment = normalizeNewlines(readText(fragmentPath)).replace(/\n$/, "");
  const approved = markedBlock(fragment, fragmentPath);
  if (!approved || approved.start !== 0 || approved.end !== fragment.length) {
    throw new Error(`Expected one approved editorial review block: ${fragmentPath}`);
  }
  // Resolve relative and absolute Monitor links to the same file, ignoring titles and anchors.
  const publicBrief = "https://ferryhe.github.io/AI-Actuarial-CaseStudy/data/iaa-brief.md";
  const contributionRoot = new URL("../contributions/", publicBrief);
  for (const line of fragment.split("\n")) {
    const links = Array.from(line.matchAll(/\]\(\s*(?:<([^>]+)>|([^\s)]+))/g), (match) => match[1] ?? match[2]!);
    for (const link of links) {
      const destination = URL.parse(link, publicBrief);
      if (!destination?.href.startsWith(contributionRoot.href)) continue;
      const href = "../contributions/" + destination.pathname.slice(contributionRoot.pathname.length);
      const target = join(dirname(path), href);
      if (!statSync(target, { throwIfNoEntry: false })?.isFile()) {
        throw new Error(`Missing editorial brief link target: ${target}`);
      }
      if (href.endsWith(".html")) {
        // Proposal rows link the original resource first. Dated Markdown archives are separate.
        const url = links[0];
        if (!url || !updateUrls.has(url)) {
          throw new Error("Proposal needs a matching Updates entry: " + href + " — " + (url ?? "missing source"));
        }
      }
    }
  }

  const brief = readText(path);
  const current = markedBlock(brief, path);
  const approvedHeading = fragment.match(/^## .+$/m)?.[0].trimEnd();
  const headings = [...brief.matchAll(/^## Current review list(?: \(unreviewed discovery list\))?$/gm)];
  const newlineAfter = (position: number) =>
    brief.slice(position).match(/^(?:\r\n|\r|\n)/)?.[0] ?? brief.match(/\r\n|\r|\n/)?.[0] ?? EOL;
  if (current) {
    if (headings.some(({ index }) => index > current.start && index < current.end)) {
      throw new Error(`Malformed editorial review markers: approved section crosses the Current review list heading in ${path}`);
    }
    const section = normalizeNewlines(brief.slice(current.start, current.end));
    if (section === fragment) return Buffer.from(brief);
    const visibleBody = section.slice(section.indexOf("\n") + 1, section.lastIndexOf("\n"))
      .replace(/<!--[\s\S]*?-->/g, "");
    const bodyLines = visibleBody.split("\n");
    const headingIndex = bodyLines.findIndex((line) => line.trimEnd() === approvedHeading);
    if (/^#[ \t]+\S/m.test(visibleBody) || (headingIndex > 0 && bodyLines.slice(0, headingIndex).some((line) => line.trim()))) {
      throw new Error(`Malformed editorial review markers: approved section crosses the brief preamble in ${path}`);
    }
    const replacement = fragment.replaceAll("\n", newlineAfter(current.afterBegin));
    return Buffer.from(brief.slice(0, current.start) + replacement + brief.slice(current.end));
  }

  if (approvedHeading && brief.split(/\r\n?|\n/).some((line) => line.trimEnd() === approvedHeading)) {
    throw new Error(`Malformed editorial review markers: unmarked approved section in ${path}`);
  }

  const [heading] = headings;
  if (headings.length !== 1 || !heading) {
    throw new Error(`Expected exactly one Current review list heading: ${path}`);
  }
  const newline = newlineAfter(heading.index + heading[0].length);
  const insertion = fragment.replaceAll("\n", newline) + newline + newline;
  return Buffer.from(brief.slice(0, heading.index) + insertion + brief.slice(heading.index));
}

function firstDifference(actual: unknown[], expected: unknown[]): number {
  for (let i = 0; i < Math.max(actual.length, expected.length); i++) {
    if (!isDeepStrictEqual(actual[i], expected[i])) return i;
  }
  return -1;
}

function checkProfiles(path: string, actual: SourceMetadata[], expected: SourceMetadata[]): void {
  const i = firstDifference(actual, expected);
  if (i !== -1) throw new Error("Stale source profile: " + path + " — " + (expected[i]?.id ?? actual[i]?.id));
}

function malformedSourceId(
  artifact: unknown, isSource: (source: unknown) => boolean, feedSources: SourceMetadata[],
): string | undefined {
  if (typeof artifact !== "object" || artifact === null || !("sources" in artifact) || !Array.isArray(artifact.sources)) return;
  for (const source of artifact.sources as unknown[]) {
    if (typeof source !== "object" || source === null || isSource(source)) continue;
    if ("id" in source && typeof source.id === "string" && source.id.trim()) return source.id;
    if ("url" in source) {
      const matches = feedSources.filter(({ url }) => url === source.url);
      if (matches.length === 1) return matches[0]?.id;
    }
  }
}

function invalidView(name: string, path: string, sourceId?: string): Error {
  return new Error("Invalid v1 " + name + ": " + path + (sourceId ? " — " + sourceId : ""));
}

function checkRadarArchive(path: string, periods: string[]): void {
  const [heading, ...links] = normalizeNewlines(readText(path)).split("\n").map((line) => line.trimEnd()).filter(Boolean);
  const expected = periods.length > 0
    ? periods.map((period) => "- [" + period + "](radar/" + period + ".md)")
    : ["No quarterly briefs are available yet."];
  const i = firstDifference(links, expected);
  if (i === -1 && heading?.startsWith("# ")) return;
  const period = links[i]?.match(/\b\d{4}-Q\d+\b/)?.[0] ?? periods[i];
  throw new Error("Stale Radar archive: " + path + (period ? " — " + period : ""));
}

function checkRadarMarkdown(path: string, events: Event[], sourceNames: Map<string, string>): void {
  const text = normalizeNewlines(readText(path));
  // Comment and fence blocks can hide list rows, including when the block runs to EOF.
  const hidden = [...text.matchAll(/^ {0,3}(?:<!--[\s\S]*?(?:-->|(?![\s\S]))|((`|~)\2{2,})[^\n]*\n[\s\S]*?(?:^ {0,3}\1\2*[ \t]*$|(?![\s\S])))/gm)];
  const rows = [...text.matchAll(markdownListRow)].filter(({ index }) =>
    !hidden.some((block) => index >= block.index && index < block.index + block[0].length));
  let next = 0;
  for (const event of events) {
    const row = rows[next++];
    const content = row?.[1] ?? "";
    const link = content.match(markdownInlineLink);
    const url = link?.[2] ?? link?.[3];
    if (!row || !link || link.index !== 0 || url !== event.url
      || link[1]?.replace(/\\([\[\]])/g, "$1") !== normalizeNewlines(event.title).replaceAll("\n", " ")) {
      const found = url && url !== event.url ? " (found " + url + ")" : "";
      throw new Error("Stale Radar Markdown link: " + path + " — " + event.url + found);
    }
    const prefix = " · " + sourceNames.get(event.source) + ". ";
    const start = row.index + row[0].length - content.length + link[0].length;
    const summary = normalizeNewlines(event.summary).trimEnd();
    const summaryStart = start + prefix.length;
    const end = summaryStart + summary.length;
    // List rows inside the expected multiline summary belong to that event.
    while ((rows[next]?.index ?? Infinity) < end) next++;
    if (!text.startsWith(prefix, start) || !text.startsWith(summary, summaryStart)
      || text.slice(end, rows[next]?.index).trim() !== "") {
      throw new Error("Stale Radar Markdown summary: " + path + " — " + event.url);
    }
  }
  const extra = rows[next];
  if (extra) {
    const link = extra[1]?.match(markdownInlineLink);
    const url = link?.[2] ?? link?.[3];
    throw new Error("Unexpected Radar Markdown list item: " + path + (url ? " — " + url : ""));
  }
}

function checkSourceAndRadar(docs: string, feed: Feed, index: FilterIndex): void {
  const data = join(docs, "data");
  const catalogPath = join(data, "sources.json");
  const radarDir = join(data, "radar");
  const radarPath = join(radarDir, "index.json");
  const filterPath = join(data, "update-index.json");
  const catalog = readJson(catalogPath);
  const radar = readJson(radarPath);
  if (!isSourceCatalog(catalog)) {
    throw invalidView("source catalog", catalogPath, malformedSourceId(catalog, isSourceProfile, feed.sources));
  }

  const periods = Object.keys(feed.quarters).sort().reverse();
  if (typeof radar === "object" && radar !== null && "quarters" in radar && Array.isArray(radar.quarters)) {
    const i = firstDifference(radar.quarters, periods);
    if (i !== -1) {
      const actual: unknown = radar.quarters[i];
      const difference = [periods[i], typeof actual === "string" ? actual : undefined].filter(Boolean).join(" / ");
      throw new Error("Stale Radar quarter list: " + radarPath + " — " + (difference || "row " + (i + 1)));
    }
  }
  if (!isRadarIndex(radar)) {
    throw invalidView("Radar index", radarPath, malformedSourceId(radar, isSourceMetadata, feed.sources));
  }
  checkProfiles(catalogPath, catalog.sources, feed.sources);
  const compact = feed.sources.map(({ summary, ...profile }) => profile);
  checkProfiles(filterPath, index.sources, compact);
  checkProfiles(radarPath, radar.sources, compact);
  for (const [path, { topics }] of [[catalogPath, catalog], [filterPath, index], [radarPath, radar]] as const) {
    if (!isDeepStrictEqual(topics, feed.topics)) throw new Error("Stale topics: " + path);
  }

  checkRadarArchive(join(data, "quarterly-radar.md"), periods);
  const byUrl = new Map(feed.events.map((event) => [event.url, event]));
  const sourceNames = new Map(feed.sources.map(({ id, name }) => [id, name]));
  const seen = new Set<string>();
  for (const period of periods) {
    const markdownPath = join(radarDir, period + ".md");
    if (!statSync(markdownPath, { throwIfNoEntry: false })?.isFile()) {
      throw new Error("Missing Radar download: " + markdownPath);
    }
    const path = join(radarDir, period + ".json");
    const rows = readJson(path);
    const urls = feed.quarters[period]!;
    if (!Array.isArray(rows)) throw new Error("Invalid Radar quarter: " + path);
    const events: Event[] = [];
    for (let j = 0; j < Math.max(rows.length, urls.length); j++) {
      const row: unknown = rows[j];
      const url = urls[j];
      if (!isEvent(row)) {
        const actualUrl = typeof row === "object" && row !== null && "url" in row && typeof row.url === "string"
          ? row.url.trim() : "";
        throw new Error("Missing or invalid Radar event: " + path + " — " + (actualUrl || url || "row " + (j + 1)));
      }
      if (seen.has(row.url)) throw new Error("Duplicate Radar event: " + path + " — " + row.url);
      if (row.url !== url) throw new Error("Stale Radar membership: " + path + " — " + (url ?? row.url));
      if (!isDeepStrictEqual(row, byUrl.get(url)) || !sourceNames.has(row.source) || !feed.topics.includes(row.topic)) {
        throw new Error("Stale Radar event: " + path + " — " + url);
      }
      seen.add(row.url);
      events.push(row);
    }
    checkRadarMarkdown(markdownPath, events, sourceNames);
  }
}

function build(docs: string, check: boolean) {
  const data = join(docs, "data");
  const feedPath = join(data, "updates.json");
  const indexPath = join(data, "update-index.json");
  const feed = readJson(feedPath);
  const index = readJson(indexPath);
  if (!isFeed(feed)) throw new Error(`Invalid v1 feed: ${feedPath}`);
  if (!isFilterIndex(index)) {
    throw invalidView("filter index", indexPath, check ? malformedSourceId(index, isSourceMetadata, feed.sources) : undefined);
  }

  const sources = new Set(feed.sources.map(({ id }) => id));
  const indexSources = new Set(index.sources.map(({ id }) => id));
  if (!check && (sources.size !== indexSources.size || [...sources].some((id) => !indexSources.has(id)))) {
    throw new Error("Feed and index sources differ");
  }

  const contributions = join(docs, "contributions");
  const reviewed = new Map<string, Event>();
  for (const name of reviewNames(contributions)) {
    const path = join(contributions, name);
    const review = readJson(path);
    if (typeof review !== "object" || review === null || !("events" in review) || !Array.isArray(review.events)) {
      throw new Error(`Invalid editorial review: ${path}`);
    }
    for (const event of review.events as unknown[]) {
      if (!isEvent(event)) throw new Error(`Invalid v1 review event: ${path}`);
      if (!sources.has(event.source) || !feed.topics.includes(event.topic)) {
        throw new Error(`Unknown source or topic: ${event.url}`);
      }
      reviewed.set(event.url, event);
    }
  }
  if (reviewed.size === 0) throw new Error("No editorial reviews found");

  const combined = [...reviewed.values(), ...feed.events.filter(({ url }) => !reviewed.has(url))];
  combined.sort((left, right) => left.observed_on > right.observed_on ? -1
    : left.observed_on < right.observed_on ? 1 : 0);
  const updateUrls = new Set(combined.map(({ url }) => url));
  if (updateUrls.size !== combined.length) throw new Error("Duplicate update URL");

  const files = new Map<string, string | Buffer>();
  const search: Record<string, string> = {};
  const items = join(data, "update-items");
  feed.events = combined;
  index.events = combined.map((event) => {
    const body = encodeEditorialJson(event);
    const id = digest(body);
    files.set(join(items, id + ".json"), body);
    search[id] = event.title + " " + event.summary;
    return { source: event.source, topic: event.topic, observed_on: event.observed_on, id };
  });
  const searchBody = encodeEditorialJson(search);
  index.search_file = `search-${digest(searchBody)}.json`;
  files.set(join(items, index.search_file), searchBody);
  files.set(feedPath, encodeEditorialJson(feed));
  files.set(indexPath, encodeEditorialJson(index));
  const brief = join(data, "iaa-brief.md");
  files.set(brief, expectedBrief(brief, join(contributions, "approved-brief.md"), updateUrls));
  return { files, feed, index };
}

function isStale(path: string, content: string | Buffer): boolean {
  try {
    return typeof content === "string"
      ? normalizeNewlines(readText(path)) !== content
      : !readFileSync(path).equals(content);
  } catch (error) {
    if (isMissing(error)) return true;
    throw error;
  }
}

function main(args: string[]): void {
  const usage = "Usage: node scripts/apply_editorial_reviews.ts [--docs PATH] [--check]";
  const longOptions = ["--docs", "--check", "--help"];
  // Keep the public command's unambiguous long option abbreviations.
  const expanded = args.map((arg) => {
    const flag = arg.split("=", 1)[0] ?? arg;
    const full = flag.startsWith("--") && flag.length > 2 && longOptions.find((option) => option.startsWith(flag));
    return full ? full + arg.slice(flag.length) : arg;
  });
  let options;
  try {
    options = parseArgs({
      args: expanded,
      options: { docs: { type: "string" }, check: { type: "boolean" }, help: { type: "boolean", short: "h" } },
    }).values;
  } catch (error) {
    console.error(usage);
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 2;
    return;
  }
  if (options.help) {
    console.log(usage);
    return;
  }
  const [major = 0, minor = 0] = process.versions.node.split(".").map(Number);
  if (major < 22 || (major === 22 && minor < 18)) throw new Error("Node.js 22.18 or newer is required.");
  let docs = options.docs ?? join(dirname(realpathSync(import.meta.filename)), "..", "docs");
  if (process.platform !== "win32" && docs.split("/").includes("..")) {
    // Resolve native traversal before path.join can fold away the parent components.
    statSync(`${docs}/`);
    docs = realpathSync.native(docs);
  }
  const { files, feed, index } = build(docs, options.check ?? false);
  const stale = [...files].filter(([path, content]) => isStale(path, content));
  if (options.check) {
    if (stale.length > 0) throw new Error("Stale editorial snapshot: " + stale.map(([path]) => path).join(", "));
    checkSourceAndRadar(docs, feed, index);
  }
  // Build and inspect every file before writing any of them.
  for (const [path, content] of stale) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, typeof content === "string" && EOL !== "\n" ? content.replaceAll("\n", EOL) : content);
  }
  console.log(`Editorial snapshot: ${files.size} files checked; ${stale.length} ${options.check ? "stale" : "updated"}`);
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
