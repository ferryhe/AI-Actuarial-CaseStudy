import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";

const root = new URL("../", import.meta.url);
const archiveLimit = 32 * 1024 * 1024;

export function git(...args: string[]): Buffer {
  return execFileSync("git", args, { cwd: root, maxBuffer: archiveLimit });
}

export function archive(revision: string, directory: string, ...paths: string[]): void {
  mkdirSync(directory, { recursive: true });
  const input = git("-c", "core.autocrlf=false", "archive", "--format=tar", revision, ...paths);
  execFileSync("tar", ["-xf", "-", "-C", directory], { input });
}

export function stageEditorialTools(checkout: string): void {
  for (const file of ["package.json", "contracts/v1.ts", "scripts/apply_editorial_reviews.ts",
    "scripts/editorial_json.ts", "scripts/measure_indexes.ts"]) {
    const path = join(checkout, file);
    mkdirSync(dirname(path), { recursive: true });
    copyFileSync(new URL(file, root), path);
  }
}

export function files(docs: string): Map<string, Buffer>;
export function files(docs: string, trackTime: true): Map<string, [Buffer, bigint]>;
export function files(docs: string, trackTime = false): Map<string, Buffer | [Buffer, bigint]> {
  return new Map(readdirSync(docs, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
    .map((entry) => {
      const path = join(entry.parentPath, entry.name);
      const content = readFileSync(path);
      return [relative(docs, path), trackTime ? [content, statSync(path, { bigint: true }).mtimeNs] : content];
    }));
}
