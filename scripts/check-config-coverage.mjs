#!/usr/bin/env node
/**
 * 配置覆盖与设置 schema 门禁（2026-12-14 起；2026-12-15 扩展）。
 *
 * 起因：审查 UI 时发现 59 个配置键只有 22 个有界面入口 ——
 * 其余 37 个「能用，但只能手改 config.json」。对用户来说，没有入口的功能等于不存在。
 *
 * 本轮（v3.86 设置页重做）把判据从「client/panel 里出现 path 就算」升级成「CFG_GROUPS 完整 schema」：
 *   ① 每个配置叶子键必须在 CFG_GROUPS 里恰好出现一次（INTERNAL 白名单除外）；
 *   ② 每个 field 必须有非空 label 与 desc（用户看得懂这一项是干什么的）；
 *   ③ type 只能是 bool / num / select / text；
 *   ④ num 必须带数字 min/max/step（min < max，step > 0），且配置默认值落在范围内；
 *   ⑤ select 必须带非空 options 数组（无重复），且配置默认值在 options 里；
 *   ⑥ CFG_GROUPS 里不允许出现配置中不存在的 path（拼写错会静默失效）；
 *   ⑦ INTERNAL 白名单条目必须仍存在于配置中并写清原因（防止陈旧条目掩盖漏配）。
 *
 * 为什么只数 CFG_GROUPS、不再数整个 client.js：设置页按子插件过滤 CFG_GROUPS 渲染，
 * 一个 key 出现在注释或别的页面文案里，并不代表用户能改它。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { normalizeConfig } from "../lib/core/config.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);

export const SETTINGS_SOURCE = "lib/client/11-page-settings.js";
export const VALID_TYPES = new Set(["bool", "num", "select", "text"]);

/*
 * 白名单：只放两类 ——
 *   ① 由代码推导、用户不该设的（dataDir 由 resolveDataDir 算）
 *   ② 中文思考的内部判据参数（页面上有总开关，细调属于实验）
 * 每条都必须写清楚为什么不需要入口，否则下一个人会以为是漏的。
 * 同时：条目必须仍然存在于配置里（失效条目会被门禁点名）。
 */
export const INTERNAL = new Map([
  ["dataDir", "由 resolveDataDir 按 scope 推导，不该手填"],
  ["inject.alwaysProfile", "画像摘要恒注入，没有关掉的合理场景"],
  ["distill.autoAcceptKinds", "数组型，界面上用开关替代（见收件箱）"],
  ["distill.autoAcceptMax", "同上"],
  ["recall.vectorPrefilter", "纯性能开关，默认开且没有关掉的理由"],
  ["perf.profileDir", "空 = 自动探测 ~/.dsh/profiles/desktop；手填只在多 profile 环境有意义"],
  ["perf.log", "证据链开关，默认开；关掉只省磁盘"],
  ["tokenSaver.log", "证据链开关，默认开；关掉只省磁盘，不影响压缩与报告"],
  ["tokenSaver.deepDepth", "老 tool 消息二级深压深度：0=关（默认）；>0=最后 N 条之前只留头尾。设置页不暴露（实验性，默认关）。"],
  ["armor.adaptiveMaxLevel", "进阶：自适应封顶档，跟 armor.level 联动，破甲页显示生效值即可"],
  ["armor.injectSideCalls", "旁路调用（标题生成等）不需要政策段，默认关就是正确答案"],
  ["armor.guardSalvage", "降级收尾时抢救思考尾段，默认开且没有关掉的合理场景"],
  ["armor.log", "证据链开关，默认开；关掉只省磁盘，不影响功能"],
  ["armor.stateDir", "证据目录，默认跟 dataDir，手填没有意义"],
  ["zhThinking.enabled", "有入口：中文思考页的开关，走 POST /zh/config 的 {enabled}，不是 path 字面量"],
  ["zhThinking.mode", "机制改为注入约束后已无实际差异（保留字段向后兼容）"],
  ["zhThinking.minHan", "判据参数，改了会让误判率失控"],
  ["zhThinking.probeChars", "判据参数"],
  ["zhThinking.maxAttempts", "判据参数（拦流机制已不可用）"],
  ["zhThinking.cooldownAfter", "判据参数"],
  ["zhThinking.cooldownMs", "判据参数"],
  ["zhThinking.skipPurposes", "数组型，内部用"],
  ["zhThinking.retryInstruction", "自定义重采样指令，拦流不可用时无意义"],
]);

/** 把嵌套配置拍平成 点路径 -> 叶子值。 */
export function flattenConfig(obj, prefix = "", out = {}) {
  for (const [k, v] of Object.entries(obj || {})) {
    const p = prefix ? prefix + "." + k : k;
    if (v && typeof v === "object" && !Array.isArray(v)) flattenConfig(v, p, out);
    else out[p] = v;
  }
  return out;
}

/** 从起点 [ 开始做配平扫描，忽略字符串与注释，返回完整数组字面量。 */
export function scanBalanced(src, start) {
  if (src[start] !== "[") throw new Error("起点不是 [");
  let depth = 0;
  let quote = "";
  let i = start;
  while (i < src.length) {
    const c = src[i];
    const n = src[i + 1];
    if (quote) {
      if (c === "\\") { i += 2; continue; }
      if (c === quote) quote = "";
      i += 1;
      continue;
    }
    if (c === "/" && n === "/") {
      const nl = src.indexOf("\n", i + 2);
      i = nl < 0 ? src.length : nl + 1;
      continue;
    }
    if (c === "/" && n === "*") {
      const end = src.indexOf("*/", i + 2);
      i = end < 0 ? src.length : end + 2;
      continue;
    }
    if (c === "\"" || c === "'" || c === "`") { quote = c; i += 1; continue; }
    if (c === "[") depth += 1;
    else if (c === "]") {
      depth -= 1;
      if (depth === 0) return src.slice(start, i + 1);
    }
    i += 1;
  }
  throw new Error("数组字面量没有闭合");
}

/** 找 var/let/const NAME = [...] 的数组字面量文本。 */
export function extractDeclaredArray(src, name) {
  const re = new RegExp("(?:var|let|const)\\s+" + name + "\\s*=");
  const m = re.exec(src);
  if (!m) throw new Error("找不到 " + name + " 的声明");
  let i = m.index + m[0].length;
  while (i < src.length && /\s/.test(src[i])) i += 1;
  if (src[i] !== "[") throw new Error(name + " 声明右边不是数组字面量");
  return scanBalanced(src, i);
}

/** 把提取出的数组字面量求值为数据（只接受纯字面量，不执行任何外部引用）。 */
export function parseDeclaredArray(src, name) {
  const text = extractDeclaredArray(src, name);
  try {
    return new Function("return (" + text + ");")();
  } catch (e) {
    throw new Error(name + " 不是纯字面量（不能引用常量或函数），解析失败：" + String((e && e.message) || e));
  }
}

export function readSettingsSource(root = ROOT) {
  return fs.readFileSync(path.join(root, SETTINGS_SOURCE), "utf8");
}

export function parseCfgGroups(source) {
  const src = source === undefined ? readSettingsSource() : source;
  return parseDeclaredArray(src, "CFG_GROUPS");
}

function valueAt(cfg, dotted) {
  let cur = cfg;
  for (const part of String(dotted).split(".")) {
    if (cur === null || cur === undefined || typeof cur !== "object") return undefined;
    cur = cur[part];
  }
  return cur;
}

/** 全量设置 schema 检查。返回 { problems, stats, groups, configKeys, paths }。 */
export function checkSettingsSchema(options = {}) {
  const cfg = options.config || normalizeConfig({});
  const configKeys = Object.keys(flattenConfig(cfg));
  const keySet = new Set(configKeys);
  const problems = [];
  const add = (kind, key, message) => { problems.push({ kind, key, message }); };
  const stats = { configKeys: configKeys.length, groups: 0, fields: 0, shown: 0, hiddenInternal: 0 };
  let groups;
  try {
    groups = options.groups || parseCfgGroups(options.source);
  } catch (e) {
    add("parse", "", "读不出 CFG_GROUPS：" + String((e && e.message) || e));
    return { problems, stats, groups: [], configKeys, paths: [], groupTitles: [] };
  }
  if (!Array.isArray(groups)) {
    add("parse", "", "CFG_GROUPS 不是数组");
    return { problems, stats, groups: [], configKeys, paths: [], groupTitles: [] };
  }
  stats.groups = groups.length;
  const seen = new Map();
  const titleSeen = new Map();
  groups.forEach((g, gi) => {
    const where = "第 " + (gi + 1) + " 组";
    if (!g || typeof g !== "object") { add("group", where, "分组不是对象"); return; }
    const title = typeof g.title === "string" ? g.title.trim() : "";
    if (!title) add("group", where, "分组缺 title");
    else if (titleSeen.has(title)) add("group", title, "分组标题重复（" + where + " 与第 " + (titleSeen.get(title) + 1) + " 组），渲染时 key 冲突");
    else titleSeen.set(title, gi);
    if (!Array.isArray(g.fields)) { add("group", title || where, "fields 不是数组"); return; }
    if (g.fields.length === 0) add("group", title || where, "fields 为空，页面会出现空分组");
    g.fields.forEach((f, fi) => {
      const loc = (title || where) + " #" + (fi + 1);
      stats.fields += 1;
      if (!f || typeof f !== "object") { add("field", loc, "字段不是对象"); return; }
      const p = typeof f.path === "string" ? f.path.trim() : "";
      const label = typeof f.label === "string" ? f.label.trim() : "";
      const desc = typeof f.desc === "string" ? f.desc.trim() : "";
      if (!p) add("field", loc, "缺 path");
      if (!label) add("label", p || loc, "缺 label（字段名）");
      if (!desc) add("desc", p || loc, "缺 desc（字段说明：用户看不懂这一项，给了入口也等于没有）");
      if (!VALID_TYPES.has(f.type)) {
        add("type", p || loc, "type 非法：" + JSON.stringify(f.type) + "（合法：" + [...VALID_TYPES].join(" / ") + "）");
      }
      if (f.type === "num") {
        const okMin = typeof f.min === "number" && Number.isFinite(f.min);
        const okMax = typeof f.max === "number" && Number.isFinite(f.max);
        const okStep = typeof f.step === "number" && Number.isFinite(f.step);
        if (!okMin || !okMax || !okStep) {
          add("num", p || loc, "num 必须带数字 min/max/step，现在 min=" + JSON.stringify(f.min) + " max=" + JSON.stringify(f.max) + " step=" + JSON.stringify(f.step));
        } else {
          if (!(f.min < f.max)) add("num", p || loc, "min 必须小于 max（现在 " + f.min + " ~ " + f.max + "）");
          if (!(f.step > 0)) add("num", p || loc, "step 必须大于 0（现在 " + f.step + "）");
          const def = keySet.has(p) ? valueAt(cfg, p) : undefined;
          if (typeof def === "number" && (def < f.min || def > f.max)) {
            add("num", p || loc, "配置默认值 " + def + " 不在 [" + f.min + ", " + f.max + "] 里（打开页面会显示越界值）");
          }
        }
      }
      if (f.type === "select") {
        if (!Array.isArray(f.options) || f.options.length === 0) {
          add("select", p || loc, "select 必须带非空 options 数组");
        } else {
          const opts = f.options.filter((o) => typeof o === "string");
          if (opts.length !== f.options.length) add("select", p || loc, "options 里必须全是字符串");
          else if (new Set(opts).size !== opts.length) add("select", p || loc, "options 有重复项");
          else {
            const def = keySet.has(p) ? valueAt(cfg, p) : undefined;
            if (def !== undefined && !opts.includes(def)) {
              add("select", p || loc, "配置默认值 " + JSON.stringify(def) + " 不在 options 里（下拉框会显示空白）");
            }
          }
        }
      }
      if (p) {
        if (seen.has(p)) {
          const first = seen.get(p);
          add("duplicate", p, "重复定义（" + loc + " 再次出现，会双渲染；首次在第 " + (first.group + 1) + " 组 #" + (first.field + 1) + "）");
        } else {
          seen.set(p, { group: gi, field: fi });
        }
        if (!keySet.has(p)) add("unknown", p, "不在 normalizeConfig({}) 的叶子集里（拼写错或键已删，界面会静默失效）");
      }
    });
  });
  const paths = [...seen.keys()];
  const shownSet = new Set(paths.filter((p) => keySet.has(p)));
  stats.shown = shownSet.size;
  for (const k of configKeys) {
    if (shownSet.has(k)) continue;
    if (!INTERNAL.has(k)) add("missing", k, "没有设置入口（不在 CFG_GROUPS，也不在 INTERNAL 白名单）");
    else stats.hiddenInternal += 1;
  }
  for (const [k, why] of INTERNAL) {
    if (!keySet.has(k)) add("internal", k, "INTERNAL 白名单条目已失效（配置里没有这个键），请删掉这条");
    if (!String(why || "").trim()) add("internal", k, "INTERNAL 白名单条目没有写原因");
  }
  return { problems, stats, groups, configKeys, paths, groupTitles: [...titleSeen.keys()] };
}

function isMain() {
  if (!process.argv[1]) return false;
  try {
    const self = fs.realpathSync(fileURLToPath(import.meta.url));
    const arg = fs.realpathSync(path.resolve(process.argv[1]));
    return process.platform === "win32" ? self.toLowerCase() === arg.toLowerCase() : self === arg;
  } catch {
    return false;
  }
}

if (isMain()) {
  const result = checkSettingsSchema();
  if (!result.problems.length) {
    console.log("✓ 设置门禁通过（" + result.stats.configKeys + " 个配置键 · CFG_GROUPS " + result.stats.groups + " 组 / " + result.stats.shown + " 个键有字段 · INTERNAL 白名单里 " + result.stats.hiddenInternal + " 个键不显示）");
    process.exit(0);
  }
  console.error("✗ 设置门禁失败（" + result.problems.length + " 项）：");
  for (const p of result.problems) console.error("  · [" + p.kind + "] " + (p.key ? p.key + "：" : "") + p.message);
  console.error("  修法：给配置键补 CFG_GROUPS 字段（带 label/desc/type/范围），或删掉失效白名单条目与未知 path。");
  process.exit(1);
}
