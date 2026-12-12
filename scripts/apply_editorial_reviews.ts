import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { EOL } from "node:os";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { isEvent, isFeed, isFilterIndex, type Event } from "../contracts/v1.ts";
import { encodeEditorialJson, parseEditorialJson } from "./editorial_json.ts";

const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const digest = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
const isMissing = (error: unknown) => error instanceof Error && "code" in error && error.code === "ENOENT";

function readText(path: string): string {
  const bytes = readFileSync(path);
  try {
    return utf8.decode(bytes).replace(/\r\n?/g, "\n");
  } catch {
    throw new Error(`Invalid UTF-8: ${path}`);
  }
}

function readJson(path: string): unknown {
  const text = readText(path);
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

function build(docs: string): Map<string, string> {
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

  const files = new Map<string, string>();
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
  return files;
}

function isStale(path: string, content: string): boolean {
  try {
    return readText(path) !== content;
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
  // Build and inspect every file before writing details, search, feed, and filter index in order.
  for (const [path, content] of stale) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, EOL === "\n" ? content : content.replaceAll("\n", EOL), "utf8");
  }
  console.log(`Editorial snapshot: ${files.size} files checked; ${stale.length} ${options.check ? "stale" : "updated"}`);
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
