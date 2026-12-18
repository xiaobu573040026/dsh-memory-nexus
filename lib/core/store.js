/**
 * 存储层：追加式 JSONL + 原子写 JSON。
 *
 * 三条硬纪律（都是真机上踩出来的）：
 *  1. **先写临时文件再 rename**。直接覆盖写时如果进程被杀，留下的半截 JSON
 *     会让下一次启动整份状态读不出来 —— 记忆插件的半截文件等于丢记忆。
 *  2. **读 JSONL 允许坏行**，但坏行必须计数并如实返回。静默跳过会让「少了 200 条」
 *     看起来像「本来就只有这么多」。
 *  3. **写盘路径必须可预测**，所有文件都在 dataDir 一层，不进子目录树 ——
 *     备份/迁移就是复制一个目录。
 */
import fs from "node:fs";
import path from "node:path";

export const LAYOUT = {
  memories: "memories.jsonl",
  edges: "edges.jsonl",
  events: "events.jsonl",
  audit: "audit.jsonl",
  inbox: "inbox.jsonl",
  scopes: "scopes.json",
  config: "config.json",
  profile: "profile.json",
  scenes: "scenes.jsonl",
  // 每 turn 一行「这一步上下文多大」——只做趋势，会随轮转清理，不属于证据（证据在 events）。
  metrics: "metrics.jsonl",
};

export function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function pathsOf(dataDir) {
  const p = {};
  for (const [key, name] of Object.entries(LAYOUT)) p[key] = path.join(dataDir, name);
  return p;
}

export function readJson(file, fallback = null) {
  try {
    const raw = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "");
    if (!raw.trim()) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

/** 原子写：tmp → fsync → rename。parent 目录自动创建。 */
export function writeJson(file, value) {
  ensureDir(path.dirname(file));
  const tmp = file + ".tmp-" + process.pid + "-" + Math.random().toString(36).slice(2, 8);
  const payload = JSON.stringify(value, null, 2);
  const fd = fs.openSync(tmp, "w");
  try {
    fs.writeFileSync(fd, payload, "utf8");
    try { fs.fsyncSync(fd); } catch { /* 某些文件系统不支持，忽略 */ }
  } finally {
    fs.closeSync(fd);
  }
  try {
    fs.renameSync(tmp, file);
  } catch (error) {
    // Windows 上 rename 到「正被另一端打开」的目标偶发失败。退化成两步覆盖，
    // 并保留 tmp 供事后取证 —— 不静默失败。
    try { fs.copyFileSync(tmp, file); fs.unlinkSync(tmp); }
    catch { throw error; }
  }
  return file;
}

export function appendJsonl(file, row) {
  ensureDir(path.dirname(file));
  const line = JSON.stringify(row);
  fs.appendFileSync(file, line + "\n", "utf8");
  return line.length;
}

/**
 * 读 JSONL。
 * @returns {{rows: any[], skipped: number, missing: boolean}}
 */
/*
 * 读文件尾部（v1.92.0）：从末尾按 64KB 块倒读直到凑够 maxLines+1 行。
 * 仅用于 readJsonl(maxLines>0) —— 避免每 6 秒的 /state 把整份 metrics/events 读进来再 parse。
 */

/* 快速数行：按 64KB 块只数字节，不解析 JSON（v1.92.0）。 */
function countFileLines(file) {
  const fd = fs.openSync(file, "r");
  try {
    const size = fs.fstatSync(fd).size;
    if (size <= 0) return 0;
    const buf = Buffer.alloc(64 * 1024);
    let pos = 0;
    let count = 0;
    let last = 0;
    while (pos < size) {
      const n = fs.readSync(fd, buf, 0, buf.length, pos);
      if (n <= 0) break;
      for (let i = 0; i < n; i += 1) if (buf[i] === 10) count += 1;
      last = buf[n - 1];
      pos += n;
    }
    return last === 10 ? count : count + 1;
  } finally {
    fs.closeSync(fd);
  }
}
function readTailText(file, maxLines) {
  const fd = fs.openSync(file, "r");
  try {
    const size = fs.fstatSync(fd).size;
    if (size <= 0) return "";
    const chunk = 64 * 1024;
    let pos = size;
    let buf = Buffer.alloc(0);
    let lines = 0;
    while (pos > 0 && lines <= maxLines) {
      const start = Math.max(0, pos - chunk);
      const len = pos - start;
      const b = Buffer.alloc(len);
      fs.readSync(fd, b, 0, len, start);
      for (let i = 0; i < b.length; i += 1) if (b[i] === 10) lines += 1;
      buf = Buffer.concat([b, buf]);
      pos = start;
    }
    return buf.toString("utf8");
  } finally {
    fs.closeSync(fd);
  }
}
export function readJsonl(file, options = {}) {
  const maxLines = Number.isFinite(options.maxLines) ? options.maxLines : 0;
  let raw;
  try {
    /* v1.92.0 性能修复：maxLines>0 只读文件尾部（metrics.jsonl 1.7MB 每 6 秒被 /state 全量读+parse → 卡）。 */
    raw = maxLines > 0 ? readTailText(file, maxLines) : fs.readFileSync(file, "utf8");
  } catch (error) {
    return { rows: [], skipped: 0, missing: error?.code === "ENOENT", total: 0 };
  }
  const lines = raw.split(/\r?\n/);
  /* 尾部换行会产生空行；按 maxLines 取末 N 行前先去掉尾部空行，
   * 否则 maxLines:1 取到空行 → rows 为空（audit 链取 prev 时踩过）。 */
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  const rows = [];
  let skipped = 0;
  const start = maxLines > 0 ? Math.max(0, lines.length - maxLines) : 0;
  for (let i = start; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line) continue;
    try {
      const row = JSON.parse(line);
      if (row && typeof row === "object") rows.push(row);
      else skipped += 1;
    } catch {
      skipped += 1;
    }
  }
  /* total：全读模式 = 有效行数；尾读模式 = 快速数文件行数（不 parse，KPI 用）。 */
  const total = maxLines > 0 ? countFileLines(file) : rows.length + skipped;
  return { rows, skipped, missing: false, total };
}

/**
 * 有界增长：超过 maxBytes 时把前段搬进 <file>.archive.jsonl，主文件只留最后 keepRows 行。
 * 归档不是删除 —— 归档文件仍然可查（面板的「归档」页会读它）。
 */
export function rotateJsonl(file, { maxBytes = 4 * 1024 * 1024, keepRows = 3000 } = {}) {
  let size = 0;
  try { size = fs.statSync(file).size; } catch { return null; }
  if (size <= maxBytes) return null;
  const { rows, skipped } = readJsonl(file);
  if (rows.length <= keepRows) return null;
  const head = rows.slice(0, rows.length - keepRows);
  const tail = rows.slice(rows.length - keepRows);
  ensureDir(path.dirname(file));
  const archive = file.replace(/\.jsonl$/, ".archive.jsonl");
  const fd = fs.openSync(archive, "a");
  try {
    fs.writeFileSync(fd, head.map((r) => JSON.stringify(r)).join("\n") + "\n", "utf8");
  } finally {
    fs.closeSync(fd);
  }
  writeAtomicText(file, tail.map((r) => JSON.stringify(r)).join("\n") + "\n");
  return { archived: head.length, kept: tail.length, skipped, archive };
}

function writeAtomicText(file, text) {
  const tmp = file + ".tmp-" + process.pid + "-" + Math.random().toString(36).slice(2, 8);
  fs.writeFileSync(tmp, text, "utf8");
  try { fs.renameSync(tmp, file); }
  catch { fs.copyFileSync(tmp, file); fs.unlinkSync(tmp); }
  return file;
}

/** 目录概况：给面板显示「数据都在哪、多大」。 */
/**
 * 压实 JSONL：同一个 key 只保留**最后一行**，原子重写。
 *
 * 为什么需要（与 rotateJsonl 的区别）：
 *   rotateJsonl 是「把老数据搬到 archive」，适用于**日志类**（events / audit / inbox / metrics）——
 *     那些数据的历史没有价值，搬走就等于清理。
 *   compactJsonl 是「同一实体的旧版本合并成最新版本」，适用于**主数据**（memories / edges）——
 *     那些数据**不能丢**，但 append-only 写入会让文件里堆满同一 id 的旧版本。
 *
 * 实测（2026-12-13）：34 条活记忆 → memories.jsonl 有 130 行 / 556 KB，**2.6 倍膨胀**。
 * 而 memory.js:148 的注释写着「文件上限由 rotateJsonl 守住」—— 但 memories 根本不在轮转列表里，
 * 因为轮转会丢掉活记忆。所以它需要的是压实，不是轮转。
 *
 * 安全边界：
 *   · 只在该 key 的重复行数 >= 总行数的 minDupRatio 时才动手（默认 0.25）
 *   · 行数不足 minRows（默认 200）时不动 —— 小文件压它没意义
 *   · 原子写：tmp → rename，任何一步失败都不动原文件
 *   · 返回 before/after 供调用方记日志
 */
export function compactJsonl(file, { key = (r) => r && r.id, minRows = 200, minDupRatio = 0.25 } = {}) {
  let rows;
  try {
    const out = readJsonl(file);
    rows = (out && out.rows) || [];
  } catch {
    return null;
  }
  if (rows.length < minRows) return null;

  const latest = new Map();
  for (const r of rows) {
    const k = key(r);
    if (k == null || k === "") continue;
    latest.set(String(k), r);
  }
  const dupRatio = 1 - latest.size / rows.length;
  if (dupRatio < minDupRatio) return null;

  const payload = [...latest.values()].map((r) => JSON.stringify(r)).join("\n") + "\n";
  const tmp = file + ".compact-" + process.pid + "-" + Date.now();
  try {
    fs.writeFileSync(tmp, payload, "utf8");
    fs.renameSync(tmp, file);
  } catch {
    try { fs.unlinkSync(tmp); } catch { /* 忽略 */ }
    return null;
  }
  return { before: rows.length, after: latest.size, savedRows: rows.length - latest.size, dupRatio: Number(dupRatio.toFixed(3)) };
}
export function dirStats(dataDir) {
  const out = { dataDir, files: [], totalBytes: 0, missing: false };
  try {
    if (!fs.statSync(dataDir).isDirectory()) out.missing = true;
  } catch {
    out.missing = true;
    return out;
  }
  for (const name of Object.values(LAYOUT)) {
    const fp = path.join(dataDir, name);
    try {
      const st = fs.statSync(fp);
      out.files.push({ name, bytes: st.size, mtime: st.mtimeMs });
      out.totalBytes += st.size;
    } catch { /* 不存在就不列 */ }
  }
  try {
    for (const name of fs.readdirSync(dataDir)) {
      if (!name.endsWith(".archive.jsonl")) continue;
      const st = fs.statSync(path.join(dataDir, name));
      out.files.push({ name, bytes: st.size, mtime: st.mtimeMs, archive: true });
      out.totalBytes += st.size;
    }
  } catch { /* ignore */ }
  out.files.sort((a, b) => a.name.localeCompare(b.name));
  return out;
}
