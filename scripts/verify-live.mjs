#!/usr/bin/env node
/*
 * 实机验收清单（2026-12-15，3.106.0）。
 *
 * 为什么要它：3.105.x 的修正都还没在重启后的进程上验证过，靠人记「重启后要看什么」必然漏。
 * 这个脚本只读 ~/.dsh/omnimem/toolbox/ 下的落盘文件（boot-probe / zh-monitor / zh-events / armor-events / config），
 * 输出「版本 / zh-monitor unknown 占比 / verdicts / events / 配置现值」+ 一组通过/不通过的检查。
 *
 * 用法：node scripts/verify-live.mjs [--json] [--dir <toolbox 数据目录>]
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export function defaultDataDir() {
  return path.join(os.homedir(), ".dsh", "omnimem", "toolbox");
}

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; }
}

function readLines(file) {
  try { return fs.readFileSync(file, "utf8").split(/\r?\n/).filter((l) => l.trim()); } catch { return []; }
}

export function verGte(version, want) {
  const a = String(version || "0").split(".").map((x) => Number(x) || 0);
  const b = String(want).split(".").map((x) => Number(x) || 0);
  for (let i = 0; i < 3; i += 1) {
    if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
  }
  return true;
}

export function summarizeLive(dir) {
  const bp = readJson(path.join(dir, "boot-probe.json")) || {};
  const zm = readJson(path.join(dir, "zh-monitor.json")) || {};
  const cfg = readJson(path.join(dir, "config.json")) || {};
  const frames = Number(zm.frames) || 0;
  const unknown = Number(zm.unknownChunks) || 0;
  const zhEvents = readLines(path.join(dir, "zh-events.jsonl"));
  const kinds = {};
  for (const l of zhEvents) {
    try {
      const j = JSON.parse(l);
      const k = String(j.kind || "?") + (j.verdict ? "/" + j.verdict : "");
      kinds[k] = (kinds[k] || 0) + 1;
    } catch { /* 坏行忽略 */ }
  }
  const armorEvents = readLines(path.join(dir, "armor-events.jsonl")).length;
  /* 省 Token 实机证据（v1.85.0）：证据链 / 审计折叠 / 归档可回读 / 模块开关。 */
  const tsEvents = readLines(path.join(dir, "token-saver-events.jsonl"));
  let tsLoops = 0;
let tsReq = 0;
let tsReqSaved = 0;
  for (const l of tsEvents) {
    try { const j = JSON.parse(l); if (j.kind === "loop") tsLoops += 1; if (j.kind === "request-compress") { tsReq += 1; tsReqSaved += Number(j.savedTokens) || 0; } } catch { /* 坏行忽略 */ }
  }
  let tsFolds = 0;
  for (const l of readLines(path.join(dir, "audit.jsonl"))) {
    try { if (JSON.parse(l).action === "fold") tsFolds += 1; } catch { /* 坏行忽略 */ }
  }
  let tsArchives = 0;
  for (const l of readLines(path.join(dir, "events.jsonl"))) {
    try { if (JSON.parse(l).kind === "fold-archive") tsArchives += 1; } catch { /* 坏行忽略 */ }
  }
  const tokenSaver = {
    events: tsEvents.length,
    loops: tsLoops,
  requestCompress: tsReq,
  requestSaved: tsReqSaved,
    folds: tsFolds,
    foldArchives: tsArchives,
    moduleOn: !(cfg.modules && cfg.modules.tokenSaver === false),
    enabled: !(cfg.tokenSaver && cfg.tokenSaver.enabled === false),
    compressRequestSwitch: !!(cfg.tokenSaver && cfg.tokenSaver.compressRequest === true),
  };
  return {
    version: bp.version || null,
    bootCount: bp.bootCount ?? null,
    bootAt: bp.at || null,
    zhMonitor: {
      version: zm.version || null,
      pid: zm.pid ?? null,
      verdict: zm.verdict || null,
      frames,
      unknownChunks: unknown,
      unknownPct: frames ? Math.round((unknown / frames) * 1000) / 10 : null,
      events: zm.events ?? null,
      verdicts: zm.verdicts || null,
      lastUnknownShapes: zm.lastUnknownShapes || null,
    },
    zhEvents: { total: zhEvents.length, kinds },
    armorEvents,
    tokenSaver,
    config: {
      zhMaxAttempts: cfg.zhThinking && cfg.zhThinking.maxAttempts != null ? cfg.zhThinking.maxAttempts : null,
      remindEveryTurn: !!(cfg.zhThinking && cfg.zhThinking.remindEveryTurn === true),
      distillAuto: !!(cfg.distill && cfg.distill.auto),
      armorPrefill: !(cfg.armor && cfg.armor.prefill === false),
    },
  };
}

export function checkLive(s) {
  const out = [];
  const add = (name, ok, detail) => out.push({ name, ok: ok === true, detail: detail || "" });
  add("boot version >= 1.0.0（v1 改名基线）", verGte(s.version, "1.0.0"), "version=" + String(s.version));
  add("zh-monitor 状态 working", s.zhMonitor.verdict === "working", "verdict=" + String(s.zhMonitor.verdict));
  /* 2026-12-15：实机发现过「boot-probe 3.106.0 而 zh-monitor.json 由旧 3.95.1 实例写」—— 版本不一致 = 有旧实例在写，读数不可信。 */
  add("zh-monitor.json 与 boot 版本一致（防旧实例陈旧写）", String(s.zhMonitor.version) === String(s.version), "zh-monitor=" + String(s.zhMonitor.version) + " boot=" + String(s.version));
  const pct = s.zhMonitor.unknownPct;
  add("zh-monitor unknownChunks < 20%", pct !== null && pct < 20, "unknown=" + String(pct) + "%");
  const vd = s.zhMonitor.verdicts || {};
  add("zh-monitor verdicts 有 cjk 判定", Number(vd.cjk) > 0, JSON.stringify(vd));
  add("zh-events 有记录", s.zhEvents.total > 0, "total=" + String(s.zhEvents.total));
  add("armor-events 有记录（真实注入仍在记）", s.armorEvents > 0, "lines=" + String(s.armorEvents));
  /* v1.85.0：省 Token 子插件的实机检查 —— 模块与 enabled 缺省即开（实机 config.json 可能还没有 tokenSaver 段，属旧配置，不是故障）。 */
  add("tokenSaver 未被关（modules / enabled 缺省即开）", s.tokenSaver.moduleOn && s.tokenSaver.enabled, "moduleOn=" + s.tokenSaver.moduleOn + " enabled=" + s.tokenSaver.enabled);
  add("token-saver 证据链存在（loopWatch 已加载）", s.tokenSaver.events > 0 || s.tokenSaver.folds > 0, "events=" + s.tokenSaver.events + " loops=" + s.tokenSaver.loops + " folds=" + s.tokenSaver.folds + " archives=" + s.tokenSaver.foldArchives);
  /* v1.90.0：请求层压缩开关（opt-in）与证据一致 —— 开了就该见到 request-compress 事件；没开不算失败（默认关）。 */
  add("请求层压缩开关与证据一致（开关开 → 应有 request-compress 事件）", s.tokenSaver.compressRequestSwitch !== true || s.tokenSaver.requestCompress > 0, "switch=" + s.tokenSaver.compressRequestSwitch + " events=" + s.tokenSaver.requestCompress + " saved=" + s.tokenSaver.requestSaved);
  return out;
}

function main() {
  const argv = process.argv.slice(2);
  const i = argv.indexOf("--dir");
  const dir = i >= 0 && argv[i + 1] ? argv[i + 1] : defaultDataDir();
  const sum = summarizeLive(dir);
  const checks = checkLive(sum);
  if (argv.includes("--json")) {
    console.log(JSON.stringify({ dir, summary: sum, checks }, null, 2));
    return;
  }
  console.log("实机验收 · " + dir);
  console.log("版本 " + String(sum.version) + " · bootCount " + String(sum.bootCount) + " · at " + String(sum.bootAt));
  console.log("zh-monitor: " + JSON.stringify(sum.zhMonitor));
  console.log("zh-events: " + JSON.stringify(sum.zhEvents));
  console.log("config: " + JSON.stringify(sum.config));
  console.log("tokenSaver: " + JSON.stringify(sum.tokenSaver));
  for (const c of checks) console.log((c.ok ? "  OK  " : "  !!  ") + c.name + (c.detail ? "  (" + c.detail + ")" : ""));
  const bad = checks.filter((c) => !c.ok).length;
  console.log(bad ? ("有 " + bad + " 项未通过") : "全部通过");
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main();
