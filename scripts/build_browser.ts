import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
if (args.length && !(args.length === 1 && args[0] === "--check")) {
  throw new Error("Usage: node scripts/build_browser.ts [--check]");
}

const root = fileURLToPath(new URL("../", import.meta.url));
const compiler = fileURLToPath(new URL("bin/tsc", import.meta.resolve("typescript/package.json")));
const scratch = mkdtempSync(join(tmpdir(), "monitor-browser-"));
try {
  execFileSync(process.execPath, [compiler, "-p", "tsconfig.browser.json", "--outDir", scratch], {
    cwd: root, stdio: "inherit",
  });
  const assets = new Map(["site.js", "excel.js", "theme.js", "globe.js", "contracts/v1.js"]
    .map(file => [file, join(scratch, file)]));
  for (const name of ["d3-array", "d3-geo"]) {
    const dist = dirname(fileURLToPath(import.meta.resolve(name)));
    assets.set(`vendor/${name}.v3.min.js`, join(dist, name + ".min.js"));
    assets.set(`vendor/${name}.LICENSE`, join(dist, "..", "LICENSE"));
  }
  for (const [file, built] of assets) {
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
