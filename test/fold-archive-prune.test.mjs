/* fold-archive 清理：数量/年龄上限（v1.26.0）。 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { pruneFoldArchives } from "../lib/core/fold-surface.js";

function mkArchives(dir, entries) {
  fs.mkdirSync(dir, { recursive: true });
  for (const e of entries) {
    const f = path.join(dir, e.id + ".json");
    fs.writeFileSync(f, JSON.stringify({ archiveId: e.id, text: "x" }));
    if (e.ageMs != null) { const t = Date.now() - e.ageMs; fs.utimesSync(f, t / 1000, t / 1000); }
  }
}

test("pruneFoldArchives：超过 maxFiles 时删最旧的", function () {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-prune-count-"));
  mkArchives(dir, [{ id: "a", ageMs: 5000 }, { id: "b", ageMs: 4000 }, { id: "c", ageMs: 3000 }]);
  const r = pruneFoldArchives(dir, { maxFiles: 2, maxAgeMs: 0 });
  assert.equal(r.deleted, 1);
  assert.equal(fs.existsSync(path.join(dir, "a.json")), false, "最旧的 a 应被删");
  assert.equal(fs.existsSync(path.join(dir, "c.json")), true);
});

test("pruneFoldArchives：超过 maxAgeMs 的即使数量没超也删", function () {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-prune-age-"));
  mkArchives(dir, [{ id: "old", ageMs: 20 * 86400000 }, { id: "new", ageMs: 1000 }]);
  const r = pruneFoldArchives(dir, { maxFiles: 100, maxAgeMs: 7 * 86400000 });
  assert.equal(r.deleted, 1);
  assert.equal(fs.existsSync(path.join(dir, "old.json")), false);
  assert.equal(fs.existsSync(path.join(dir, "new.json")), true);
});

test("pruneFoldArchives：keepIds 保护仍在用的存档", function () {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-prune-keep-"));
  mkArchives(dir, [{ id: "keep", ageMs: 9000 }, { id: "drop", ageMs: 8000 }, { id: "c", ageMs: 1000 }]);
  const r = pruneFoldArchives(dir, { maxFiles: 2, maxAgeMs: 0, keepIds: ["keep"] });
  assert.equal(fs.existsSync(path.join(dir, "keep.json")), true, "keepIds 应受保护");
  assert.equal(fs.existsSync(path.join(dir, "drop.json")), false);
  assert.equal(r.deleted, 1);
});
