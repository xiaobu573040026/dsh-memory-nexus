/*
 * 干扰式遗忘（interference-based forgetting，2026-12-17，v1.56.0）。
 *
 * 文献：arXiv 2605.08538《Human-Inspired Memory Architecture for LLM Agents》的「interference-based forgetting」——
 * 相似记忆互相干扰、削弱，而不是直接忘掉。
 * 落地：findDecayCandidates 对每条候选标注 interference = { by, sim }：
 *   找「比它更新的、语义相近（idfSim ≥ interferenceMinSim，默认 0.25）」的记忆。
 * 只标注（reason 也带一句），不删除、不改 salience。
 */
import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { MemoryStore } from "../lib/core/memory.js";
import { findDecayCandidates } from "../lib/core/decay.js";

function mk() { return new MemoryStore(fs.mkdtempSync(path.join(os.tmpdir(), "nx-di-"))); }
const DAY = 86400000;
const OLD = new Date(Date.now() - 30 * DAY).toISOString();
const NEW = new Date(Date.now() - 1 * DAY).toISOString();
const OLDER = new Date(Date.now() - 40 * DAY).toISOString();
const TEXT_A = "部署时证书必须放在 /etc/ssl/private 目录里并且只有 root 可读";
const TEXT_B = "部署时证书要放在 /etc/ssl/private 目录里，只有 root 可读";

test("decay 候选：被更新的相似记忆标注 interference", () => {
  const s = mk();
  const a = s.save({ text: TEXT_A, kind: "fact", trust: "stated", createdAt: OLD }).memory;
  const b = s.save({ text: TEXT_B, kind: "fact", trust: "stated", createdAt: NEW }).memory;
  const r = findDecayCandidates(s, {});
  const cand = r.candidates.find((c) => c.id === a.id);
  assert.ok(cand, "旧记忆应是候选");
  assert.ok(cand.interference, "应标 interference");
  assert.equal(cand.interference.by, b.id);
  assert.ok(cand.interference.sim >= 0.25, "sim 应 ≥ 阈值: " + cand.interference.sim);
  assert.ok(cand.reason.includes("干扰"), "reason 应提及干扰");
});

test("没有相似新记忆时不标注 interference", () => {
  const s = mk();
  const a = s.save({ text: TEXT_A, kind: "fact", trust: "stated", createdAt: OLD }).memory;
  s.save({ text: "今天天气不错，适合出门散步", kind: "note", trust: "stated", createdAt: NEW });
  const r = findDecayCandidates(s, {});
  const cand = r.candidates.find((c) => c.id === a.id);
  assert.ok(cand);
  assert.equal(cand.interference, undefined, "不相似不该标注");
});

test("只有更旧的相似记忆不算干扰（干扰者必须更新）", () => {
  const s = mk();
  const a = s.save({ text: TEXT_A, kind: "fact", trust: "stated", createdAt: OLD }).memory;
  const older = s.save({ text: TEXT_B, kind: "fact", trust: "stated", createdAt: OLDER }).memory;
  const r = findDecayCandidates(s, {});
  const ca = r.candidates.find((c) => c.id === a.id);
  const cb = r.candidates.find((c) => c.id === older.id);
  assert.equal(ca.interference, undefined, "A 的相似者更旧 → 不算干扰");
  assert.ok(cb.interference && cb.interference.by === a.id, "更旧的 B 被更新的 A 干扰");
});

test("interferenceMinSim 阈值可调（1.01 → 无标注）", () => {
  const s = mk();
  const a = s.save({ text: TEXT_A, kind: "fact", trust: "stated", createdAt: OLD }).memory;
  s.save({ text: TEXT_B, kind: "fact", trust: "stated", createdAt: NEW });
  const r = findDecayCandidates(s, { interferenceMinSim: 1.01 });
  const cand = r.candidates.find((c) => c.id === a.id);
  assert.ok(cand);
  assert.equal(cand.interference, undefined, "阈值 1.01 不应有干扰标注");
});
