// Persistent decision log: date, brief, who recommended what, final call, outcome.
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
    try {
      this.entries = JSON.parse(await readFile(this.file, "utf8"));
    } catch {
      this.entries = [];
    }
  }
  async _save() {
    await mkdir(dirname(this.file), { recursive: true });
    // Atomic replace: a crash mid-write must not corrupt the whole log.
    const tmp = `${this.file}.tmp-${process.pid}`;
    await writeFile(tmp, JSON.stringify(this.entries, null, 2));
    await rename(tmp, this.file);
  }
  async list() {
    await this._load();
    return [...this.entries].reverse();
  }
  async add({ brief, recipeName, recommendations, synthesis, disagreements, finalCall = "", outcome = "" }) {
    await this._load();
    const entry = {
      id: randomUUID(),
      date: new Date().toISOString(),
      brief,
      recipeName,
      recommendations, // [{provider, role, stance summary}]
      synthesis,
      disagreementCount: (disagreements || []).length,
      finalCall,
      outcome,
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
