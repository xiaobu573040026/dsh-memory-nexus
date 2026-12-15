#!/usr/bin/env node
/**
 * 从上游 /v1/models 自动读取模型真实能力，写进DSH 插件工具箱的 config.json。
 *
 * 为什么需要它：windowTokens 之前被写死成 100000，依据是某次网关报错
 * 「prompt is too long: 100001 tokens > 100000 maximum」。但那是**一次特定限制**
 * （某个模型 / 某个账号池节点），被当成了模型能力本身。
 *
 * 实测反证：
 *   - 上游 /v1/models 对 cn:deepseek-v4.1-flash 返回 limit.context = 1000000、limit.output = 128000
 *   - 网关请求归档里有 prompt_tokens = 147953 且 status=200 的成功记录
 * 也就是说 100000 这个值把可用空间低估了 10 倍，而水位估算、autoFold 阈值
 * 全都建立在这个值上 —— 阈值定得太低，压缩就来得太早太频繁。
 *
 * 用法：
 *   node bin/models-probe.mjs                 # 探测并写 config.json
 *   node bin/models-probe.mjs --dry-run       # 只看结果不写
 *   node bin/models-probe.mjs --base http://127.0.0.1:7863/v1 --key test_key
 */
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

import { DEFAULT_CONFIG, normalizeConfig, resolveDataDir } from "../lib/core/config.js";
import { readJson, writeJson } from "../lib/core/store.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.dirname(HERE);

const argv = process.argv.slice(2);
const flag = (name, dflt) => {
  const i = argv.indexOf("--" + name);
  if (i < 0) return dflt;
  const v = argv[i + 1];
  return v && !String(v).startsWith("--") ? v : true;
};

const BASE = String(flag("base", process.env.DSH_MODEL_BASE || "http://127.0.0.1:7863/v1")).replace(/\/+$/, "");
const KEY = String(flag("key", process.env.DSH_MODEL_KEY || "test_key"));
const MODEL = String(flag("model", process.env.DSH_MODEL || "cn:deepseek-v4.1-flash"));
const DRY = Boolean(flag("dry-run", false));

async function fetchModels() {
  const res = await fetch(BASE + "/models", {
    headers: { Authorization: "Bearer " + KEY, Accept: "application/json" },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error("HTTP " + res.status + " " + (await res.text()).slice(0, 200));
  return res.json();
}

function pickContext(entry) {
  // 优先级：limit.context（上游给的具体上限）> context_length > context_window.default
  // 用 max_allowed_size 兜底，但绝不把它当默认值 —— 那是「允许的最大」，不是「默认生效的」。
  const limitCtx = Number(entry?.limit?.context);
  if (Number.isFinite(limitCtx) && limitCtx > 0) return { value: limitCtx, from: "limit.context" };
  const ctxLen = Number(entry?.context_length);
  if (Number.isFinite(ctxLen) && ctxLen > 0) return { value: ctxLen, from: "context_length" };
  const def = Number(entry?.context_window?.default);
  if (Number.isFinite(def) && def > 0) return { value: def, from: "context_window.default" };
  const max = Number(entry?.max_allowed_size);
  if (Number.isFinite(max) && max > 0) return { value: max, from: "max_allowed_size" };
  return null;
}

function pickOutput(entry) {
  const out = Number(entry?.limit?.output);
  if (Number.isFinite(out) && out > 0) return { value: out, from: "limit.output" };
  const mo = Number(entry?.max_output_tokens);
  if (Number.isFinite(mo) && mo > 0) return { value: mo, from: "max_output_tokens" };
  return null;
}

const data = await fetchModels();
const list = Array.isArray(data?.data) ? data.data : Array.isArray(data) ? data : [];
if (!list.length) {
  console.error("✗ /v1/models 没有返回模型列表");
  process.exit(1);
}

const entry = list.find((m) => String(m?.id) === MODEL) ?? list.find((m) => String(m?.id).includes(MODEL));
if (!entry) {
  console.error("✗ 模型 " + MODEL + " 不在上游列表里。可选：" + list.map((m) => m.id).slice(0, 20).join(", "));
  process.exit(1);
}

const ctx = pickContext(entry);
const outp = pickOutput(entry);
if (!ctx) {
  console.error("✗ 上游没给 " + MODEL + " 的上下文长度（limit.context / context_length / context_window 都缺）");
  process.exit(1);
}

const config = normalizeConfig(readJson(path.join(resolveDataDir(normalizeConfig({}), PKG_ROOT), "config.json"), {}));
const dataDir = resolveDataDir(config, PKG_ROOT);
const cfgPath = path.join(dataDir, "config.json");
const onDisk = readJson(cfgPath, {});
const before = Number(normalizeConfig(onDisk).context?.windowTokens ?? DEFAULT_CONFIG.context.windowTokens);

const report = {
  base: BASE,
  model: entry.id,
  name: entry.name,
  context: ctx,
  output: outp,
  contextWindow: entry.context_window ?? null,
  before,
  dataDir,
  dryRun: DRY,
};

if (!DRY) {
  // 只改 context.windowTokens，其它键原样保留 —— 用户手写的配置不许被这次探测覆盖。
  const next = {
    ...onDisk,
    context: { ...(onDisk.context && typeof onDisk.context === "object" ? onDisk.context : {}), windowTokens: ctx.value },
  };
  writeJson(cfgPath, next);
  report.written = cfgPath;
  report.after = ctx.value;
}

console.log(JSON.stringify(report, null, 2));
if (before !== ctx.value) {
  console.log("\n窗口：" + before + " → " + ctx.value + "（放大 " + (ctx.value / Math.max(1, before)).toFixed(1) + " 倍）");
}
