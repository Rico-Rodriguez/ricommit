// Persistent decision log: date, brief, who recommended what, final call, outcome.
//
// Round-4 self-audit fixes: the log used to DROP the plan it was handed
// (addToDecisionLog passed `plan`, add() silently discarded it), record
// only completed runs, and swallow write failures into a side field
// while the run still reported success. Now the log stores the plan id
// and manifest hash, the approved-vs-executed lanes, attachment
// metadata (names/kinds/refs/hashes — never contents), the recorded
// consent behind the approval, and an entry for EVERY run outcome
// (completed, failed, partial, capped). A corrupt log fails loudly
// instead of resetting to empty.
import { readFile, writeFile, rename, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";

export class DecisionLog {
  constructor(file) {
    this.file = file;
    this.entries = null;
  }
  async _load() {
    if (this.entries) return;
    let raw;
    try {
      raw = await readFile(this.file, "utf8");
    } catch {
      this.entries = [];
      return;
    }
    // Corrupt JSON is an error, not an empty log (round-4 fix).
    this.entries = JSON.parse(raw);
    if (!Array.isArray(this.entries)) throw new Error(`Decision log at ${this.file} is corrupt (not a list).`);
  }
  async _save() {
    await mkdir(dirname(this.file), { recursive: true });
    // Atomic replace with a unique temp name: a crash mid-write must
    // not corrupt the whole log, and two writers must not collide.
    const tmp = `${this.file}.tmp-${process.pid}-${randomUUID().slice(0, 8)}`;
    await writeFile(tmp, JSON.stringify(this.entries, null, 2));
    await rename(tmp, this.file);
  }
  async list() {
    await this._load();
    return [...this.entries].reverse();
  }
  async add({ brief, recipeName, recommendations, synthesis, disagreements, agreements = null, finalCall = "", outcome = "", plan = null, attachments = null, consent = null, executedLanes = null, status = null }) {
    await this._load();
    const entry = {
      id: randomUUID(),
      date: new Date().toISOString(),
      brief,
      recipeName,
      recommendations, // [{provider, role, stance summary}]
      synthesis,
      disagreementCount: (disagreements || []).length,
      // The review record (src/report.js) needs the per-position
      // detail, not just the count — keep it with the entry.
      disagreementDetail: disagreements || [],
      agreementDetail: agreements || [],
      finalCall,
      outcome,
      // Round-4: the evidence the audit found missing.
      ...(status ? { status } : {}),
      ...(plan ? { planId: plan.planId || null, manifestHash: plan.manifestHash || null, approvedLanes: plan.lanes || null } : {}),
      ...(executedLanes ? { executedLanes } : {}),
      ...(attachments ? { attachments } : {}),
      ...(consent ? { consent } : {}),
    };
    this.entries.push(entry);
    await this._save();
    return entry;
  }
  async update(id, { finalCall, outcome }) {
    await this._load();
    const e = this.entries.find((x) => x.id === id);
    if (!e) return null;
    if (finalCall !== undefined) e.finalCall = finalCall;
    if (outcome !== undefined) e.outcome = outcome;
    await this._save();
    return e;
  }
}
