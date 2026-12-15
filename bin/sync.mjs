#!/usr/bin/env node
/**
 * 记忆同步：把记忆导出到共享位置，或从共享位置合并回来。
 *
 * 为什么需要它（2026-12-13）：
 *   best-memory-plugins 榜单把「Team sharing」列为独立排名判据：
 *     「A documented way for teammates' agents to read the same memory ranks above per-machine storage.」
 *   我们之前完全没有 —— 记忆只在本机 ~/.dsh/omnimem/toolbox 里。
 *
 * 为什么用「文件 + Git」而不是自建服务：
 *   ① 本项目的立场是零运行时依赖、零后台服务（榜单的 Setup effort 判据也偏向这个）；
 *   ② 团队已经有 Git / 网盘 / 共享目录，不需要再引入一套认证与运维；
 *   ③ 记忆库是 JSONL，天生适合按行 diff —— Git 能直接看「谁加了哪条记忆」。
 *
 * 冲突怎么处理：
 *   同一 id 两边都有且内容不同 → **取 updatedAt 较新的那条**，并在报告里列出来。
 *   这是「最后写入者胜」，不完美但可解释；比静默覆盖或静默丢弃都好。
 *
 * 用法：
 *   node bin/sync.mjs --export --to <目录>          # 导出到一个共享目录
 *   node bin/sync.mjs --import --from <目录>         # 从共享目录合并回来
 *   node bin/sync.mjs --status --from <目录>         # 只看差异，不改任何东西
 *   可选 --scope project:foo 只同步某个作用域；--dry-run 预览
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

import { MemoryStore } from "../lib/core/memory.js";
import { normalizeConfig, resolveDataDir } from "../lib/core/config.js";
import { readJsonl } from "../lib/core/store.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.dirname(HERE);
const argv = process.argv.slice(2);
const has = (k) => argv.includes("--" + k);
const val = (k) => { const i = argv.indexOf("--" + k); return i >= 0 ? argv[i + 1] : null; };
const DRY = has("dry-run");

/* --help 早退（2026-12-13 加）：原来不认 --help，只打一行用法后 exit 1。 */
if (argv.includes("--help") || argv.includes("-h")) {
  console.log([
    "DSH 插件工具箱 · 跨设备同步（走 Git，不引入服务）",
    "",
    "用法：",
    "  node bin/sync.mjs --export --to <目录>       导出到目录",
    "  node bin/sync.mjs --import --from <目录>     从目录导入",
    "  node bin/sync.mjs --status --from <目录>     看差异",
    "",
    "可加 --dry-run 与实际 --scope <作用域>。",
  ].join("\n"));
  process.exit(0);
}

const mode = has("export") ? "export" : has("import") ? "import" : has("status") ? "status" : null;
if (!mode) {
  console.error("用法：--export --to <目录> / --import --from <目录> / --status --from <目录>，可加 --dry-run --scope <作用域>");
  process.exit(1);
}
const targetDir = val("to") ?? val("from");
if (!targetDir) {
  console.error("✗ 要给 --to（导出）或 --from（导入/对比）目录");
  process.exit(1);
}
const scopeFilter = val("scope");

const config = normalizeConfig({});
const dataDir = resolveDataDir(config, PKG_ROOT);
const store = new MemoryStore(dataDir);
const SHARED_FILE = path.join(path.resolve(targetDir), "toolbox-shared-memories.jsonl");

function pick(list) {
  if (!scopeFilter) return list;
  return list.filter((m) => String(m.scope ?? "") === scopeFilter);
}

function log(...a) { console.log(...a); }

/* ---------- 导出 ---------- */
if (mode === "export") {
  fs.mkdirSync(path.resolve(targetDir), { recursive: true });
  const list = pick(store.live());
  // 只导出「本地独有的、或比共享版本新的」—— 避免把旧版本推回去覆盖队友的新内容
  const existing = new Map((readJsonl(SHARED_FILE).rows ?? []).map((r) => [r.id, r]));
  const out = [];
  for (const m of list) {
    const prev = existing.get(m.id);
    if (prev && Date.parse(String(prev.updatedAt ?? "")) >= Date.parse(String(m.updatedAt ?? ""))) continue;
    out.push(m);
  }
  if (DRY) {
    log("dry-run：会导出 " + out.length + " 条到 " + SHARED_FILE + "（本地共 " + list.length + " 条）");
    process.exit(0);
  }
  const merged = [...existing.values()];
  for (const m of out) {
    const i = merged.findIndex((x) => x.id === m.id);
    if (i >= 0) merged[i] = m; else merged.push(m);
  }
  fs.writeFileSync(SHARED_FILE, merged.map((m) => JSON.stringify(m)).join("\n") + "\n", "utf8");
  log("✓ 导出 " + out.length + " 条到 " + SHARED_FILE + "（共享文件现在共 " + merged.length + " 条）");
  log("  把这个文件放进 Git / 网盘 / 共享目录，队友用 --import 合并。");
  process.exit(0);
}

/* ---------- 导入 / 对比 ---------- */
if (!fs.existsSync(SHARED_FILE)) {
  console.error("✗ 找不到 " + SHARED_FILE + "。先让一方用 --export 生成。");
  process.exit(1);
}
const shared = readJsonl(SHARED_FILE).rows ?? [];
const local = new Map(store.live().map((m) => [m.id, m]));

const toAdd = [];
const toUpdate = [];
const conflicts = [];
const same = [];
for (const m of shared) {
  if (!m || !m.id) continue;
  if (scopeFilter && String(m.scope ?? "") !== scopeFilter) continue;
  const cur = local.get(m.id);
  if (!cur) { toAdd.push(m); continue; }
  const a = Date.parse(String(cur.updatedAt ?? ""));
  const b = Date.parse(String(m.updatedAt ?? ""));
  if (b > a) {
    toUpdate.push({ remote: m, localCur: cur });
    if (String(cur.text) !== String(m.text)) conflicts.push({ id: m.id, kind: "文本不同，取较新", keptUpdatedAt: m.updatedAt, localUpdatedAt: cur.updatedAt });
  } else if (a === b && String(cur.text) === String(m.text)) {
    same.push(m.id);
  }
}

log("共享文件 " + shared.length + " 条 · 本地 " + local.size + " 条");
log("  新增 " + toAdd.length + " · 更新 " + toUpdate.length + " · 相同 " + same.length);
if (conflicts.length) {
  log("\n  冲突（两边都有但内容不同，取 updatedAt 较新者）：");
  for (const c of conflicts.slice(0, 6)) log("    " + c.id + "  共享 " + String(c.keptUpdatedAt).slice(0, 19) + " vs 本地 " + String(c.localUpdatedAt).slice(0, 19));
  if (conflicts.length > 6) log("    …… 还有 " + (conflicts.length - 6) + " 条");
}

if (mode === "status") {
  log("\n（--status 只报告，不改任何东西）");
  process.exit(0);
}
if (DRY) {
  log("\n（--dry-run，未写入）");
  process.exit(0);
}

let n = 0;
for (const m of toAdd) {
  store.save({
    id: m.id, text: m.text, title: m.title, kind: m.kind, scope: m.scope, tags: m.tags,
    trust: m.trust, evidence: m.evidence, salience: m.salience, pinned: m.pinned,
    createdAt: m.createdAt, updatedAt: m.updatedAt, layer: m.layer,
    appliesWhen: m.appliesWhen, source: { ...(m.source ?? {}), fromSync: true },
    skipDedup: true,
  });
  n += 1;
}
for (const { remote } of toUpdate) {
  store.update(remote.id, {
    text: remote.text, title: remote.title, kind: remote.kind, tags: remote.tags,
    trust: remote.trust, evidence: remote.evidence, salience: remote.salience,
    pinned: remote.pinned, updatedAt: remote.updatedAt, appliesWhen: remote.appliesWhen,
  });
  n += 1;
}
log("\n✓ 合并完成：写入 " + n + " 条");
log("  下次导出会把这些也带上，形成双向同步。");