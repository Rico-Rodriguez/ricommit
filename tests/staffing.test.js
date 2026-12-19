import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { loadStaffing, saveStaffing, applyStaffing } from "../src/staffing.js";

function tempFile() {
  const dir = mkdtempSync(join(tmpdir(), "ricommit-staffing-"));
  return { dir, file: join(dir, "staffing.json") };
}

test("staffing sheet round-trips through save and load", () => {
  const { dir, file } = tempFile();
  try {
    const saved = saveStaffing(file, {
      assignments: { "attack-a": { provider: "codex", effort: "deep" } },
      surfaces: { "attack-a": { label: "Codex inside T3 Code on your PC", budgetSecs: 600 } },
    });
    assert.ok(saved.updatedAt);
    const loaded = loadStaffing(file);
    assert.equal(loaded.assignments["attack-a"].provider, "codex");
    assert.equal(loaded.surfaces["attack-a"].label, "Codex inside T3 Code on your PC");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("missing sheet loads as null; corrupt sheet throws", () => {
  const { dir, file } = tempFile();
  try {
    assert.equal(loadStaffing(file), null);
    writeFileSync(file, "{not json");
    assert.throws(() => loadStaffing(file), /not valid JSON/);
    writeFileSync(file, JSON.stringify({ assignments: ["nope"] }));
    assert.throws(() => loadStaffing(file), /corrupt/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("applyStaffing fills gaps from the sheet; explicit flags win per step and per field", () => {
  const sheet = {
    assignments: {
      "attack-a": { provider: "codex", effort: "deep" },
      synthesis: { provider: "codex", effort: "deep" },
    },
    surfaces: {
      "attack-a": { label: "Codex in T3", budgetSecs: 600 },
      synthesis: { label: "Codex in T3", budgetSecs: 600 },
    },
  };
  const merged = applyStaffing(
    { assignments: { "attack-a": { provider: "claude" } }, surfaces: null },
    sheet,
  );
  // flag provider wins, sheet effort fills in
  assert.deepEqual(merged.assignments["attack-a"], { provider: "claude", effort: "deep" });
  // untouched step comes from the sheet whole
  assert.deepEqual(merged.assignments.synthesis, { provider: "codex", effort: "deep" });
  assert.deepEqual(merged.surfaces["attack-a"], { label: "Codex in T3", budgetSecs: 600 });
  // no sheet -> options pass through untouched
  const plain = applyStaffing({ assignments: null, surfaces: null }, null);
  assert.equal(plain.assignments, null);
  assert.equal(plain.surfaces, null);
});

test("applyStaffing with stepIds merges only the recipe's own steps", () => {
  const sheet = {
    assignments: {
      "attack-a": { provider: "codex", effort: "deep" },
      primary: { provider: "codex", effort: "deep" },
      synthesis: { provider: "gemini", effort: "deep" },
    },
    surfaces: {
      "attack-a": { label: "Codex in T3", budgetSecs: 600 },
      primary: { label: "ChatGPT web", budgetSecs: 900 },
      synthesis: { label: "Gemini web", budgetSecs: 900 },
    },
  };
  const merged = applyStaffing({ assignments: null, surfaces: null }, sheet, ["primary", "second", "synthesis"]);
  assert.deepEqual(Object.keys(merged.assignments).sort(), ["primary", "synthesis"]);
  assert.deepEqual(Object.keys(merged.surfaces).sort(), ["primary", "synthesis"]);
  assert.equal(merged.assignments["attack-a"], undefined);
});
