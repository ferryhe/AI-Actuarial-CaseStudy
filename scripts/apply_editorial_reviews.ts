import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { EOL } from "node:os";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { isEvent, isFeed, isFilterIndex, type Event } from "../contracts/v1.ts";
import { encodeEditorialJson, parseEditorialJson } from "./editorial_json.ts";

const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const digest = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
const isMissing = (error: unknown) => error instanceof Error && "code" in error && error.code === "ENOENT";
const normalizeNewlines = (text: string) => text.replace(/\r\n?/g, "\n");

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

function expectedBrief(path: string, fragmentPath: string): Buffer {
  const fragment = normalizeNewlines(readText(fragmentPath)).replace(/\n$/, "");
  const approved = markedBlock(fragment, fragmentPath);
  if (!approved || approved.start !== 0 || approved.end !== fragment.length) {
    throw new Error(`Expected one approved editorial review block: ${fragmentPath}`);
  }
  // Check the destination path independently of Markdown titles and anchors.
  for (const [, href] of fragment.matchAll(/\]\(\s*<?(\.\.\/contributions\/[^\s#>)]+)(?=[\s#>)])/g)) {
    const target = join(dirname(path), href!);
    if (!statSync(target, { throwIfNoEntry: false })?.isFile()) {
      throw new Error(`Missing editorial brief link target: ${target}`);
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

function build(docs: string): Map<string, string | Buffer> {
  const data = join(docs, "data");
  const feedPath = join(data, "updates.json");
  const indexPath = join(data, "update-index.json");
  const feed = readJson(feedPath);
  const index = readJson(indexPath);
  if (!isFeed(feed)) throw new Error(`Invalid v1 feed: ${feedPath}`);
  if (!isFilterIndex(index)) throw new Error(`Invalid v1 filter index: ${indexPath}`);

  const sources = new Set(feed.sources.map(({ id }) => id));
  const indexSources = new Set(index.sources.map(({ id }) => id));
  if (sources.size !== indexSources.size || [...sources].some((id) => !indexSources.has(id))) {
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
  if (new Set(combined.map(({ url }) => url)).size !== combined.length) throw new Error("Duplicate update URL");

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
  files.set(brief, expectedBrief(brief, join(contributions, "approved-brief.md")));
  return files;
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
  let options;
  try {
    options = parseArgs({
      args,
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
  const docs = options.docs ?? join(dirname(realpathSync(import.meta.filename)), "..", "docs");
  const files = build(docs);
  const stale = [...files].filter(([path, content]) => isStale(path, content));
  if (options.check && stale.length > 0) {
    throw new Error("Stale editorial snapshot: " + stale.map(([path]) => path).join(", "));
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
