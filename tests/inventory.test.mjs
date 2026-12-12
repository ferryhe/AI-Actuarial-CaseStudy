import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const inventory = JSON.parse(readFileSync(new URL("./inventory.json", import.meta.url), "utf8"));

// Epic #23's original checkbox order and evidence modalities.
const register = {
  10: "AABM", 11: "AAABM", 12: "AAAM", 13: "AABM", 14: "AAAM", 15: "AAAB", 16: "AAAM",
  17: "AAAM", 18: "AAAB", 19: "AAAB", 20: "BAM", 21: "AAABB", 22: "AAB",
};
const expected = new Map(Object.entries(register).flatMap(([issue, modes]) =>
  Array.from(modes, (mode, index) => ["R" + issue + "." + (index + 1), mode])));
const references = new Set(["baseline", "browser", "contract", "issue11", "issue12", "issue14", "issue15", "issue16", "issue17", "pr24", "publisher"]);
const parts = { A: ["automated"], M: ["manual"], B: ["automated", "manual"] };
const statuses = new Set(["pass", "failed", "partial", "pending", "skipped"]);
const hasText = (value) => typeof value === "string" && value.trim().length > 0;

function check(items, complete = false) {
  const seen = new Set();
  const open = [];
  for (const item of items) {
    const { id, mode } = item;
    assert.ok(expected.has(id), "Extra ID " + id);
    assert.ok(!seen.has(id), "Duplicate ID " + id);
    seen.add(id);
    assert.equal(mode, expected.get(id), "Wrong evidence modality for " + id);
    assert.ok(hasText(item.expected) && hasText(item.stage), "Unmapped ID " + id);
    for (const part of ["automated", "manual"]) {
      const label = id + " " + part;
      if (!parts[mode].includes(part)) {
        assert.ok(!Object.hasOwn(item, part), "Unexpected evidence part for " + label);
        continue;
      }
      const observation = item[part];
      assert.ok(statuses.has(observation?.status), "Missing or invalid observation for " + label);
      if (observation.status !== "pending" && observation.status !== "skipped") {
        const evidence = observation.evidence;
        assert.ok(hasText(evidence?.result) && Array.isArray(evidence.checks) && evidence.checks.length > 0
          && evidence.checks.every((name) => references.has(name)), "Unmapped evidence for " + label);
      }
      if (observation.status !== "pass") open.push(label + " (" + observation.status + ")");
    }
  }
  const missing = [...expected.keys()].filter((id) => !seen.has(id));
  assert.equal(missing.length, 0, "Missing IDs " + missing.join(", "));
  if (complete) assert.equal(open.length, 0, "Incomplete Epic evidence\n" + open.join("\n"));
  return open;
}

assert.equal(inventory.fixture, "8a366bacd61673a6503f5efdddc5d7e2c0ed7c0b");
const args = process.argv.slice(2);
assert.ok(!args.length || (args.length === 1 && args[0] === "--complete"), "Usage: check:inventory [--complete]");
const open = check(inventory.items, args.includes("--complete"));

const [sample, ...rest] = inventory.items;
assert.throws(() => check(rest), /Missing IDs/);
assert.throws(() => check([...inventory.items, sample]), /Duplicate ID/);
assert.throws(() => check([...inventory.items, { ...sample, id: "R22.4" }]), /Extra ID/);
assert.throws(() => check([{ ...sample, stage: "" }, ...rest]), /Unmapped ID/);
assert.throws(() => check([{ ...sample, automated: { status: "pass" } }, ...rest]), /Unmapped evidence/);

const passingPart = { status: "pass", evidence: { checks: ["pr24"], result: "Synthetic gate test" } };
const passing = inventory.items.map((item) => ({
  ...item, ...Object.fromEntries(parts[item.mode].map((part) => [part, passingPart])),
}));
check(passing, true);
const both = passing.find((item) => item.mode === "B");
for (const part of ["automated", "manual"]) {
  const edited = (observation) => passing.map((item) => item === both ? { ...item, [part]: observation } : item);
  assert.throws(() => check(edited(undefined), true), /Missing or invalid observation/);
  for (const status of ["pending", "skipped", "failed", "partial"]) {
    assert.throws(() => check(edited({ ...passingPart, status }), true), /Incomplete Epic evidence/);
  }
}

console.log("Inventory verified: " + expected.size + " IDs, 34 A / 8 M / 10 B.");
console.log(open.length + " evidence parts are open; use --complete for the Epic exit check.");
