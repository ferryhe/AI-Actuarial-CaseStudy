import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
if (args.length && !(args.length === 1 && args[0] === "--check")) {
  throw new Error("Usage: node scripts/build_browser.mjs [--check]");
}

const root = fileURLToPath(new URL("../", import.meta.url));
const compiler = fileURLToPath(import.meta.resolve("typescript/bin/tsc"));
const scratch = mkdtempSync(join(tmpdir(), "monitor-browser-"));
try {
  execFileSync(process.execPath, [compiler, "-p", "tsconfig.browser.json", "--outDir", scratch], {
    cwd: root, stdio: "inherit",
  });
  for (const file of ["site.js", "excel.js", "theme.js", "globe.js", "contracts/v1.js"]) {
    const built = join(scratch, file);
    const published = join(root, "docs", file);
    if (args.length) {
      if (!existsSync(published) || !readFileSync(built).equals(readFileSync(published))) {
        throw new Error("docs/" + file + " is out of date. Run npm run build:browser.");
      }
    } else {
      mkdirSync(dirname(published), { recursive: true });
      copyFileSync(built, published);
    }
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
