#!/usr/bin/env node
/**
 * DSH 宿主兼容审查（2026-12-13 加，DSH 0.2.2-rc.5 升级后第一件事就是它）。
 *
 * 为什么需要：DSH 每次升级都可能改动插件契约，而**大多数破坏是静默的** ——
 * 插件照常加载、页面照常开，只是某条能力悄悄没了。逐项手查既慢又容易漏。
 *
 * 检查五项，每项给 PASS / WARN / FAIL 与证据：
 *   ① 宿主版本   — 从 dsh-runtimes/<runtime>/runtime.json 的 desktopVersion 读
 *   ② 开机探针   — routesRegistered / toolsRegistered / clientReport / injectState
 *   ③ 404 语义   — 先确认「未注册路径返回 404」，它是判断路由是否存在的唯一可靠依据
 *   ④ HTTP 可达性 — **关键区分 401 与 404**：
 *        404 = 路由没注册（插件问题 → FAIL）
 *        401 = 路由注册了但请求没身份（宿主鉴权 → WARN，不是插件坏）
 *        200 = 通
 *   ⑤ 契约触点   — 源码里必须存在的宿主 API 调用
 *
 * 用法：
 *   node scripts/check-dsh-compat.mjs
 *   node scripts/check-dsh-compat.mjs --port 50377
 *   node scripts/check-dsh-compat.mjs --port 50377 --token <host token>
 *
 * token 从 dsh web 打印的链接取（?token=），或从「设置 → 远程连接」复制。
 * 不传 token 也能用：HTTP 检查只做 401/404 区分，那已足够判断路由是否注册。
 */
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);
const DSH_HOME = path.join(os.homedir(), ".dsh");

const argv = process.argv.slice(2);
function arg(name) {
  const i = argv.indexOf("--" + name);
  if (i < 0) return null;
  const v = argv[i + 1];
  return v && !String(v).startsWith("--") ? v : true;
}
const PORT = Number(arg("port") || process.env.DSH_WEB_PORT || 0) || null;
const TOKEN = arg("token") || process.env.DSH_WEB_TOKEN || null;
/* 宿主版本可以显式传入 —— 自动探测在 0.3.x 上不可靠（见 hostVersion 的注释） */
const HOST_VERSION_ARG = arg("host-version") || process.env.DSH_HOST_VERSION || null;

const results = [];
function add(level, name, detail) {
  results.push({ name, level, detail });
}

/* ------------------------------------------------------------ ① 宿主版本 */
/**
 * 宿主版本探测（2026-12-13 重写）。
 *
 * 【为什么重写】第一版只读 ~/.dsh/dsh-runtimes/&lt;rt&gt;/runtime.json 的 desktopVersion。
 * 实测该文件 **自 2026-11-18 起就没再更新过**（宿主已经 0.3.0-rc.1，文件还写 0.2.2-rc.5），
 * 于是审查脚本对着一个陈旧数字说「与声明一致」—— **检查通过，而插件其实已被整包拒载**。
 *
 * 现在的顺序：
 *   ① --host-version / DSH_HOST_VERSION（最可靠，人工给）
 *   ② runtime.json（附 mtime 年龄；超过 7 天标 stale，只当参考不当结论）
 * 并且**把版本来源一并打印**，让人一眼看出这个数字是哪来的。
 */
const STALE_DAYS = 7;
function hostVersion() {
  if (HOST_VERSION_ARG) return { version: String(HOST_VERSION_ARG), source: "--host-version", stale: false, ageDays: 0 };
  const base = path.join(DSH_HOME, "dsh-runtimes");
  let dirs = [];
  try { dirs = fs.readdirSync(base); } catch { return null; }
  for (const d of dirs) {
    const f = path.join(base, d, "runtime.json");
    try {
      const st = fs.statSync(f);
      const j = JSON.parse(fs.readFileSync(f, "utf8"));
      if (!j || !j.desktopVersion) continue;
      const ageDays = Math.floor((Date.now() - st.mtimeMs) / 86400000);
      return { version: String(j.desktopVersion), source: "runtime.json(" + d + ")", stale: ageDays > STALE_DAYS, ageDays };
    } catch { /* 下一个 */ }
  }
  return null;
}

const host = hostVersion();
if (!host) {
  add("warn", "宿主版本", "探测不到宿主版本 —— 可用 --host-version 显式指定（0.3.x 起 runtime.json 可能不再更新）");
} else if (host.stale) {
  add("warn", "宿主版本", "来源 " + host.source + " 已 " + host.ageDays + " 天未更新，不可信（实测该文件在宿主升级后仍写着旧版本号）—— 请用 --host-version 指定");
} else if (!HOST_VERSION_ARG) {
  /*
   * 版本来自 runtime.json（不是人工指定）时，**不做一致性判定**。
   *
   * 理由：这个文件已被证明会在宿主升级后长期停在旧值（实测 0.3.0-rc.1 时仍写 0.2.2-rc.5）。
   * 拿它去跟声明比对，只会产出一条「宿主 0.2.2-rc.5 与声明 0.3.0-rc.1 不同」的假警报 ——
   * 而那条警报会让人以为「声明写错了」。
   * 更糟的是它出现在 npm test 的输出里，每次都被看到、每次都被忽略。
   */
  add("warn", "宿主版本", "读到 " + host.version + "（来自 " + host.source + "，非人工指定）—— 该来源不可信，未做一致性判定；要判定请加 --host-version");
} else {
  let declared = null;
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
    declared = (pkg.dshCompat && pkg.dshCompat.tested) || null;
  } catch { /* 忽略 */ }
  if (!declared) {
    add("warn", "宿主版本", "宿主 " + host.version + "，但 package.json 没有 dshCompat.tested 声明");
  } else if (String(declared).includes(host.version)) {
    add("pass", "宿主版本", "宿主 " + host.version + "，与声明一致（" + declared + "）");
  } else {
    add("warn", "宿主版本", "宿主 " + host.version + " 与声明 " + declared + " 不同 —— 需要重新审查");
  }
}

/* ------------------------------------------------------------ ② 开机探针 */
const probePath = path.join(DSH_HOME, "omnimem", "toolbox", "boot-probe.json");
let probe = null;
try { probe = JSON.parse(fs.readFileSync(probePath, "utf8")); } catch { /* 缺失 */ }

if (!probe) {
  add("warn", "开机探针", "没有 boot-probe.json —— 插件可能从未加载过，或 dataDir 不同");
} else {
  if (probe.routesTotal != null && probe.routesRegistered != null) {
    const ok = probe.routesRegistered === probe.routesTotal;
    add(ok ? "pass" : "fail", "HTTP 路由注册",
      probe.routesRegistered + "/" + probe.routesTotal + " 条" + (probe.routeError ? " · routeError=" + probe.routeError : ""));
  }
  if (probe.toolsRegistered != null) {
    const hasTools = Number(probe.toolsRegistered) > 0;
    add(hasTools ? "pass" : "warn", "工具注册",
      probe.toolsRegistered + " 个" + (hasTools ? "" : " —— 若工具实际能调，说明探针写入时机又早于注册了"));
  }
  const cr = probe.clientReport;
  if (cr) {
    const okN = Array.isArray(cr.ok) ? cr.ok.length : 0;
    const badN = Array.isArray(cr.failed) ? cr.failed.length : 0;
    add(badN === 0 && okN > 0 ? "pass" : "warn", "客户端槽位",
      "成功 " + okN + " · 失败 " + badN + (badN ? "（" + JSON.stringify(cr.failed).slice(0, 160) + "）" : ""));
  }
  if (probe.injectState) {
    const is = probe.injectState;
    const need = ["systemPrompt", "tools", "webServer"];
    const missing = need.filter((k) => !is[k]);
    add(missing.length ? "fail" : "pass", "服务注入",
      missing.length ? "缺 " + missing.join(" / ") : "systemPrompt / tools / webServer 全部拿到");
  }
  if (probe.version) add("pass", "插件版本", String(probe.version));
}

/*
 * 斜杠命令注册结果（2026-12-13 加）。
 *
 * 起因：/toolbox 能不能用，之前只能让人去输入框敲一遍才知道 ——
 * 而「让人敲一遍」不是可自动化的验证。
 * 现在插件自己在 mount 内部把结果落盘（成功 / 失败 + 错误原文），
 * 于是这条也变成机器可读的：不需要人参与。
 */
function checkCommand() {
  if (!probe || probe.commandRegistered === undefined || probe.commandRegistered === null) {
    add("warn", "斜杠命令", "探针还没有结论 —— 需要重启宿主让 commands 注入跑一次");
    return;
  }
  if (probe.commandRegistered === true) {
    add("pass", "斜杠命令", "/toolbox 已注册（宿主 commands 服务可用）");
  } else {
    add("warn", "斜杠命令", "/toolbox 未注册：" + String(probe.commandError ?? "原因未知").slice(0, 160));
  }
}

checkCommand();

/*
 * 探针新鲜度（2026-12-13 加，起因是一次真实误判）。
 *
 * 这个脚本一直在读 boot-probe.json 的字段（routesRegistered / toolsRegistered / injectState），
 * 但**从没检查过这个文件本身是不是还活着**。
 * 实测：插件被 engines 拒载后，探针文件停在 4 小时前，而脚本照样读它、
 * 照样说「18/18 通过」—— 拿一份死文件当活证据。
 *
 * 判据：插件在跑，pre-step 每次都会写探针；所以 at 应该很新。
 * 用 metrics.jsonl 的最近写入做对照：宿主活着但探针很旧 → 插件多半没跑起来。
 */
function checkProbeFreshness() {
  if (!probe || !probe.at) return;
  const at = Date.parse(probe.at);
  if (!Number.isFinite(at)) return;
  const ageMin = Math.round((Date.now() - at) / 60000);
  if (ageMin <= 15) {
    add("pass", "探针新鲜度", "最近一次写入 " + ageMin + " 分钟前 —— 插件确实在跑");
    return;
  }
  /* 宿主有没有活动作对照，避免「没人用所以探针不写」被当成故障 */
  let hostActive = false;
  try {
    const mf = path.join(DSH_HOME, "omnimem", "toolbox", "metrics.jsonl");
    hostActive = Date.now() - fs.statSync(mf).mtimeMs < 15 * 60 * 1000;
  } catch { /* 没有 metrics */ }
  add("warn", "探针新鲜度",
    "探针停在 " + ageMin + " 分钟前" + (hostActive ? "，而宿主仍在活动" : "") +
    " —— 这份探针字段**不能当活证据**（可能是插件没跑起来，也可能只是长时间没对话）");
}

checkProbeFreshness();

/*
 * 客户端新鲜度（2026-12-13 加）。
 *
 * 起因：升级后查 boot-probe.json，clientReport.at 停在升级**之前**（06:37），
 * 而宿主 07:37 才启动 —— 也就是说新版下浏览器侧一次都没上报过。
 * 这可能是三种完全不同的情况，光看文件分不清：
 *   ① 侧边栏没被打开过（正常，用户没点）
 *   ② 页面没刷新（正常，但会让人误判成「插件坏了」）
 *   ③ 客户端 bundle 在新版下真的没加载起来（**真回归**）
 *
 * 判据：宿主是否还活着，看 metrics.jsonl 的最近写入时间。
 * 宿主活着而客户端长时间静默 → 不是「没打开」，而是「该让人看一眼」。
 */
function checkClientFreshness() {
  const cr = probe && probe.clientReport;
  if (!cr || !cr.at) {
    add("warn", "客户端上报", "boot-probe 里没有 clientReport —— 侧边栏可能从未加载过客户端 bundle");
    return;
  }
  const crAt = Date.parse(cr.at);
  if (!Number.isFinite(crAt)) return;

  let lastMetric = 0;
  try {
    const mf = path.join(DSH_HOME, "omnimem", "toolbox", "metrics.jsonl");
    const lines = fs.readFileSync(mf, "utf8").trim().split("\n");
    for (let i = lines.length - 1; i >= 0 && i > lines.length - 40; i -= 1) {
      try {
        const j = JSON.parse(lines[i]);
        const t = Date.parse(j.at);
        if (Number.isFinite(t)) { lastMetric = t; break; }
      } catch { /* 跳过坏行 */ }
    }
  } catch { /* 没有 metrics */ }

  const hostAlive = lastMetric > 0 && Date.now() - lastMetric < 30 * 60 * 1000;
  const ageMin = Math.round((Date.now() - crAt) / 60000);
  if (!hostAlive) {
    add("pass", "客户端上报", "最近一次 " + ageMin + " 分钟前（宿主近期无活动，无法判断新鲜度）");
    return;
  }
  if (ageMin > 30) {
    add("warn", "客户端上报",
      "宿主在活动，但客户端已 " + ageMin + " 分钟没上报 —— 可能是侧边栏没打开/页面没刷新，"
      + "也可能是新版下客户端 bundle 没加载。**打开侧边栏「DSH 插件工具箱」页看一眼**即可区分。");
  } else {
    add("pass", "客户端上报", "最近一次 " + ageMin + " 分钟前，宿主与客户端都在活动");
  }
}

checkClientFreshness();

/* ------------------------------------------------------------ ③④ HTTP */
async function hit(url, headers) {
  try {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(8000) });
    const body = await res.text();
    return { status: res.status, body };
  } catch (e) {
    return { status: 0, body: String(e && e.message ? e.message : e) };
  }
}

async function probeHttp() {
  if (!PORT) {
    add("warn", "HTTP 可达性", "没给 --port，跳过（可用 --port <dsh web 端口> 或 DSH_WEB_PORT）");
    return;
  }
  const base = "http://127.0.0.1:" + PORT;
  const headers = {};
  if (TOKEN) headers.Authorization = "Bearer " + TOKEN;

  const control = await hit(base + "/__compat_probe_missing__", headers);
  if (control.status === 404) {
    add("pass", "404 语义", "未注册路径返回 404，可用作「路由是否存在」的判据");
  } else {
    add("warn", "404 语义",
      "未注册路径返回 " + control.status + "（期望 404）—— 宿主可能改了未匹配路由的响应，401/404 判据需复核");
  }

  const r = await hit(base + "/dsh-toolbox/api/health", headers);
  if (r.status === 200) {
    add("pass", "HTTP 可达性", "GET /api/health → 200（已带 token）");
  } else if (r.status === 401) {
    add("warn", "HTTP 可达性",
      "GET /api/health → 401：路由**已注册**（不是 404），只是这次请求没有宿主身份。"
      + " 浏览器用带 token 的链接打开即正常；脚本要带 --token。");
  } else if (r.status === 404) {
    add("fail", "HTTP 可达性", "GET /api/health → 404：路由没注册，插件 HTTP 层不可用");
  } else {
    add("warn", "HTTP 可达性", "GET /api/health → " + r.status + " · " + String(r.body).slice(0, 80));
  }
}

await probeHttp();

/* ------------------------------------------------------------ ⑤ 契约触点 */
const contracts = [
  ["lib/index.js", "ctx.inject(", "服务注入"],
  ["lib/index.js", "webServer.register(", "路由注册"],
  ["lib/index.js", "systemPrompt.section(", "系统提示段落"],
  ["lib/index.js", "tools.register(", "工具注册"],
  ["lib/index.js", "tools/result", "tools/result 钩子"],
  ["lib/index.js", "agent/pre-step", "pre-step 钩子"],
  ["lib/index.js", "wctx.effect(", "effect 生命周期"],
];
const missing = [];
for (const item of contracts) {
  const file = item[0];
  const needle = item[1];
  const label = item[2];
  let src = "";
  try { src = fs.readFileSync(path.join(ROOT, file), "utf8"); }
  catch { missing.push(label + "（读不到 " + file + "）"); continue; }
  if (!src.includes(needle)) missing.push(label);
}
if (missing.length) {
  add("fail", "契约触点", "源码里找不到：" + missing.join(" / "));
} else {
  add("pass", "契约触点", contracts.length + " 个宿主 API 调用全部在源码里");
}

/* ------------------------------------------------------------ 输出 */
const ICON = { pass: "[OK]", warn: "[!]", fail: "[X]" };
let fail = 0;
let warn = 0;
for (const r of results) {
  if (r.level === "fail") fail += 1;
  if (r.level === "warn") warn += 1;
  console.log(ICON[r.level] + " " + r.name.padEnd(14) + " " + r.detail);
}
console.log("");
if (fail) {
  console.log("[X] 兼容审查未通过：" + fail + " 项失败、" + warn + " 项需注意");
  process.exit(1);
}
console.log("[OK] 兼容审查通过（" + results.length + " 项检查，" + warn + " 项需注意）"
  + (host ? " · 宿主 " + host.version + "（来自 " + host.source + "）" : ""));
