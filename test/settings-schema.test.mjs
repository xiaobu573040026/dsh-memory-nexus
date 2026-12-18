/*
 * 设置 schema 门禁测试（2026-12-15 新建，v3.86 设置页重做）。
 *
 * 为什么单独有这份测试：设置页按 CFG_GROUPS 渲染，一个配置键漏了字段、
 * 字段缺 desc、num 缺范围、path 重复，都不会让运行时测试变红 ——
 * 只会让用户在界面上看不到、看不懂或改不了。必须机械核对。
 *
 * 判据来源（lead 口径）：
 *   · 每个配置叶键（INTERNAL 白名单除外）必须在 CFG_GROUPS 恰好出现一次，且 field 有 label + desc；
 *   · type 只能是 bool / num / select / text；num 必须带 min/max/step；
 *   · 每个子插件（palace/ctx/zh/armor/perf）在 13-shell.js 的 cfg 数组非空，标题在 CFG_GROUPS 里存在；
 *   · lib/ 里每个配置键至少被引用一次（粗筛死键；仅 zhThinking.minHan 一条因「经对象整体传递」白名单）。
 *
 * 注意：本测试在设置页重做期间会临时红灯（desc 未补、zh.cfg 为空等），
 * 这是有意为之 —— UI 完成后应转绿，而不是放宽断言。
 */
import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { normalizeConfig } from "../lib/core/config.js";
import {
  INTERNAL,
  VALID_TYPES,
  checkSettingsSchema,
  flattenConfig,
  parseCfgGroups,
  parseDeclaredArray,
} from "../scripts/check-config-coverage.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);

/* 3.85.1 是 85；2026-12-15 清掉 armor.guardContinue 与 zhThinking.fullJudge 两个死键后是 83；3.90.0 加 zhThinking.remindEveryTurn 后是 84。 */
const EXPECTED_CONFIG_KEYS = 104;   /* 3.103.0 加 distill.auto；3.104.0 加 armor.prefill；1.76.0 加 tokenSaver.*（5 键）+ modules.tokenSaver（1 键）；1.96.0 加 tokenSaver.deepDepth（INTERNAL） */
const configKeys = Object.keys(flattenConfig(normalizeConfig({})));
const WANT_SUBS = ["palace", "ctx", "zh", "armor", "perf"];

/*
 * 间接引用白名单：只放「经对象整体传参」而字面上不会与父键同文件出现的活键。
 * 每条都要写清为什么不是死键；真死键不许放进来。
 */
const INDIRECT_OK = new Map([
  ["zhThinking.minHan", "经 zc（config.zhThinking）整体传入 lib/zh-gate.js 的 probeStream/classifyHead，再由 lib/core/zh.js 以 opts.minHan 读取；字面量不会与父键同文件出现"],
]);

function shellSource() {
  return fs.readFileSync(path.join(ROOT, "lib", "client", "13-shell.js"), "utf8");
}

function eachField(groups) {
  const out = [];
  groups.forEach((g, gi) => {
    ((g && g.fields) || []).forEach((f, fi) => out.push({ g, gi, f, fi }));
  });
  return out;
}

function walkJs(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name.startsWith(".")) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walkJs(p, out);
    else if (e.name.endsWith(".js")) out.push(p);
  }
  return out;
}

function hasToken(text, token) {
  return new RegExp("(^|[^A-Za-z0-9_$])" + token + "([^A-Za-z0-9_$]|$)").test(text);
}

test("配置键总数固定为 " + EXPECTED_CONFIG_KEYS + "（85 去掉两个死键）", function () {
  assert.equal(
    configKeys.length,
    EXPECTED_CONFIG_KEYS,
    "normalizeConfig({}) 的叶子键数变了（实际 " + configKeys.length + "，期望 " + EXPECTED_CONFIG_KEYS + "）：新增或删除配置键后请同步本常量，并确认设置页门禁仍覆盖"
  );
});

test("CFG_GROUPS 覆盖全部配置键（INTERNAL 白名单除外）", function () {
  const groups = parseCfgGroups();
  const paths = new Set(eachField(groups).map((x) => x.f && x.f.path));
  const missing = configKeys.filter((k) => !paths.has(k) && !INTERNAL.has(k));
  assert.deepEqual(
    missing,
    [],
    "这些配置键既不在 CFG_GROUPS 也不在 INTERNAL 白名单，用户没有入口：" + missing.join(", ")
  );
  for (const k of configKeys) {
    if (paths.has(k)) continue;
    assert.ok(INTERNAL.has(k), "未显示的键必须在 INTERNAL 白名单里并写明原因：" + k);
  }
});

test("CFG_GROUPS 没有重复 path（重复定义会双渲染）", function () {
  const seen = new Set();
  const dups = [];
  for (const x of eachField(parseCfgGroups())) {
    const p = x.f && x.f.path;
    if (seen.has(p)) dups.push(p);
    seen.add(p);
  }
  assert.deepEqual(dups, [], "这些 path 在 CFG_GROUPS 里出现多次：" + dups.join(", "));
});

test("每个字段都有 label 与 desc", function () {
  const groups = parseCfgGroups();
  const bad = [];
  for (const x of eachField(groups)) {
    const f = x.f || {};
    const where = "第 " + (x.gi + 1) + " 组 #" + (x.fi + 1) + " " + (f.path || "(无 path)");
    if (!String(f.label || "").trim()) bad.push(where + " 缺 label");
    if (!String(f.desc || "").trim()) bad.push(where + " 缺 desc");
  }
  assert.deepEqual(bad, [], "字段缺说明：" + bad.join("；"));
});

test("字段 type 合法；num 带 min/max/step；select 带 options", function () {
  const groups = parseCfgGroups();
  const bad = [];
  for (const x of eachField(groups)) {
    const f = x.f || {};
    const p = f.path || "(无 path)";
    if (!VALID_TYPES.has(f.type)) bad.push(p + " type=" + JSON.stringify(f.type) + "（合法：" + [...VALID_TYPES].join("/") + "）");
    if (f.type === "num") {
      for (const k of ["min", "max", "step"]) {
        if (typeof f[k] !== "number" || !Number.isFinite(f[k])) bad.push(p + " num 缺数字 " + k);
      }
    }
    if (f.type === "select" && (!Array.isArray(f.options) || f.options.length === 0)) {
      bad.push(p + " select 缺 options");
    }
  }
  assert.deepEqual(bad, [], "字段 schema 不完整：" + bad.join("；"));
});

test("设置门禁整体通过（scripts/check-config-coverage.mjs）", function () {
  const r = checkSettingsSchema();
  const lines = r.problems.map((p) => "[" + p.kind + "] " + (p.key ? p.key + "：" : "") + p.message);
  assert.deepEqual(lines, [], "设置门禁未通过（" + lines.length + " 项）：\n" + lines.join("\n"));
  assert.equal(r.stats.configKeys, EXPECTED_CONFIG_KEYS);
});

test("每个子插件的 cfg 数组非空，且标题都能在 CFG_GROUPS 找到", function () {
  const titles = new Set(parseCfgGroups().map((g) => String((g && g.title) || "").trim()));
  const subs = parseDeclaredArray(shellSource(), "SUBPLUGINS");
  assert.ok(Array.isArray(subs) && subs.length >= WANT_SUBS.length, "13-shell.js 的 SUBPLUGINS 解析异常");
  for (const id of WANT_SUBS) {
    const sp = subs.find((s) => s && s.id === id);
    assert.ok(sp, "缺子插件定义：" + id);
    assert.ok(Array.isArray(sp.cfg), id + " 的 cfg 不是数组");
    assert.ok(sp.cfg.length > 0, id + " 的 cfg 为空：这个子插件的设置页会显示「没有可配置项」");
    for (const t of sp.cfg) {
      assert.ok(titles.has(String(t).trim()), id + " 的 cfg 标题「" + t + "」在 CFG_GROUPS 里找不到（设置页会渲染成空）");
    }
  }
});

test("lib/ 内每个配置键至少被引用一次（严格死键扫描）", function () {
  const files = walkJs(path.join(ROOT, "lib")).filter((f) => {
    const rel = path.relative(ROOT, f).split(path.sep).join("/");
    if (rel === "lib/core/config.js") return false;
    if (rel === "lib/client.js") return false;
    if (rel.startsWith("lib/client/")) return false;
    if (rel.startsWith("lib/panel/")) return false;
    return true;
  });
  assert.ok(files.length > 10, "扫到的 lib 文件太少：" + files.length);
  const texts = files.map((f) => fs.readFileSync(f, "utf8"));
  const dead = [];
  for (const key of configKeys) {
    if (INDIRECT_OK.has(key)) continue;
    const parts = key.split(".");
    const leaf = parts[parts.length - 1];
    const parents = parts.slice(0, -1);
    const hit = texts.some((t) => hasToken(t, leaf) && parents.every((p) => hasToken(t, p)));
    if (!hit) dead.push(key);
  }
  assert.deepEqual(
    dead,
    [],
    "死键（lib/ 内除 config.js、client、panel 外零引用）：" + dead.join(", ") + "。每个设置都必须真有效果：接线，或从配置与 UI 一起删除；不要白名单放行"
  );
  for (const k of INDIRECT_OK.keys()) {
    assert.ok(configKeys.includes(k), "间接引用白名单里的 " + k + " 已不在配置里，请删掉这条白名单");
  }
});
