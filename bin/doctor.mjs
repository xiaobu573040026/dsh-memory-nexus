#!/usr/bin/env node
/**
 * DSH 插件工具箱 doctor —— 检查「我们的东西到底有没有进到模型请求里」。
 *
 * 为什么需要它（2026-12-13，思路学自 dsh-zh-thinking 的 bin/doctor.mjs）：
 *   本插件原来只能用自己的日志证明「注册成功」：boot-probe 写着 routesRegistered 18/18、
 *   systemPrompt.section 注册了一段、pre-step 注入了一条。
 *   但 **注册成功 ≠ 进了请求**：
 *     · 宿主可能重写 sections（preset 装配阶段）
 *     · order 可能被别的插件挤到前面（规则就不在「最后一句」了）
 *     · 注入的消息可能在下一步被折叠掉
 *   这几种本插件自己全都看不出来 —— 只有去**真实请求**里搜特征串才知道。
 *
 * 做法：解码会话日志（session.v4.jsonl.zstd，多帧 zstd），在 request/header 与真实消息里
 *       搜本插件的特征串。不是搜我们自己的 events.jsonl。
 *
 * 用法：
 *   node bin/doctor.mjs                # 取最近一个会话
 *   node bin/doctor.mjs --all          # 扫最近 5 个
 *   node bin/doctor.mjs --json         # 机器可读
 *
 * 退出码：0 = 三项全通过；1 = 系统提示小节没到；2 = 注入没到；3 = 没有会话可查。
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.dirname(HERE);
const ROOT = path.join(os.homedir(), ".dsh", "sessions");
const MAGIC = [0x28, 0xb5, 0x2f, 0xfd];

const argv = process.argv.slice(2);
const has = (k) => argv.includes("--" + k);
const val = (k) => { const i = argv.indexOf("--" + k); return i >= 0 ? argv[i + 1] : null; };
const AS_JSON = has("json");

/**
 * 特征串从**源码**读，不在这里复制一份。
 * 复制字符串的后果：改了规则文案忘了改 doctor，于是 doctor 永远报「没找到」。
 */
function signatures() {
  const src = fs.readFileSync(path.join(PKG_ROOT, "lib", "index.js"), "utf8");
  const rules = [];
  const block = src.match(/const RULES = \[([\s\S]*?)\]\.join/);
  if (block) {
    for (const m of block[1].matchAll(/"((?:[^"\\\\]|\\\\.){8,})"/g)) {
      const text = m[1];
      if (text.length >= 12) rules.push(text.slice(0, 24));
    }
  }
  const policy = fs.readFileSync(path.join(PKG_ROOT, "lib", "core", "policy.js"), "utf8");
  const markMatch = policy.match(/【DSH 插件工具箱[^】]*】/);
  const injectMark = markMatch ? markMatch[0] : "【DSH 插件工具箱";
  return { rules: rules.slice(0, 4), injectMark };
}

function listSessions() {
  const acc = [];
  function walk(dir, depth) {
    if (depth > 4) return;
    let names = [];
    try { names = fs.readdirSync(dir); } catch { return; }
    for (const n of names) {
      const p = path.join(dir, n);
      let st;
      try { st = fs.statSync(p); } catch { continue; }
      if (st.isDirectory()) { walk(p, depth + 1); continue; }
      if (n.startsWith("session") && n.includes("zst")) acc.push({ file: p, mtime: st.mtimeMs, size: st.size });
    }
  }
  walk(ROOT, 0);
  acc.sort((a, b) => b.mtime - a.mtime);
  return acc;
}

function decode(file) {
  const buf = fs.readFileSync(file);
  const offs = [];
  for (let i = 0; i + 4 <= buf.length; i += 1) {
    if (buf[i] === MAGIC[0] && buf[i + 1] === MAGIC[1] && buf[i + 2] === MAGIC[2] && buf[i + 3] === MAGIC[3]) offs.push(i);
  }
  let text = "";
  for (let k = 0; k < offs.length; k += 1) {
    const s = offs[k];
    const e = k + 1 < offs.length ? offs[k + 1] : buf.length;
    try { text += zlib.zstdDecompressSync(buf.subarray(s, e)).toString("utf8"); } catch { /* 坏帧跳过 */ }
  }
  const rows = [];
  for (const line of text.split("\n")) {
    if (!line.trim().startsWith("{")) continue;
    try { const r = JSON.parse(line); if (r && r.type) rows.push(r); } catch { /* 坏行跳过 */ }
  }
  return rows;
}

function check(file, sigs) {
  const rows = decode(file);
  /*
   * 【2026-12-13 修正判据，来自一次实测】
   *
   * 第一版去 request/header 里找规则 —— 报「没找到」，差点误判成「section 没进请求」。
   * 实际打开看：request/header.data 只有 { config:{provider,model,...}, reason:"change" },
   * 也就是**请求的元数据**，根本不含系统提示与工具清单。
   *
   * 系统提示的真身在 system/message 行里。实测：4 条规则特征串全部命中。
   * 教训：**「在哪个字段里找」这件事必须实测，不能按名字猜** ——
   * request/header 这名字太容易让人以为它装着 header 内容。
   */
  const systemText = rows.filter((r) => r.type === "system/message").map((r) => JSON.stringify(r.data ?? r)).join("\n");
  const msgText = rows.filter((r) => r.type === "user/message" || r.type === "assistant/message")
    .map((r) => JSON.stringify(r.data ?? r)).join("\n");
  const rulesHit = sigs.rules.filter((s) => systemText.includes(s));
  /* 用 split 计数，不用正则 —— 标记里有中文括号，转义只会添乱 */
  const injectCount = msgText.split(sigs.injectMark).length - 1;
  /* 工具清单不进日志，只能看到「被调用过几次」—— 不能用它判定工具是否到位 */
  const toolCalls = rows.filter((r) => r.type === "tool/call").length;
  return {
    file,
    rows: rows.length,
    headers: rows.filter((r) => r.type === "request/header").length,
    rulesOk: rulesHit.length > 0,
    rulesHit,
    injectCount,
    toolCalls,
  };
}

const sigs = signatures();
const explicit = val("session");
let targets = [];
if (explicit) targets = [{ file: explicit, mtime: 0, size: 0 }];
else {
  const all = listSessions();
  if (!all.length) {
    console.log("没有找到会话日志（" + ROOT + "）。先跑一轮对话再来。");
    process.exit(3);
  }
  targets = has("all") ? all.slice(0, 5) : all.slice(0, 1);
}

const results = targets.map((t) => {
  try { return check(t.file, sigs); }
  catch (e) { return { file: t.file, error: String(e && e.message ? e.message : e) }; }
});

if (AS_JSON) {
  console.log(JSON.stringify({ signatures: sigs, results }, null, 2));
} else {
  console.log("DSH 插件工具箱 doctor —— 检查「我们的东西有没有真的进到模型请求里」");
  console.log("特征串（从源码读）：规则 " + sigs.rules.length + " 条 · 注入标记「" + sigs.injectMark + "」");
  console.log("");
  for (const r of results) {
    const where = path.basename(path.dirname(r.file)) + "/" + path.basename(r.file);
    if (r.error) { console.log("[X] " + where + "  解码失败：" + r.error); continue; }
    console.log(where + "  (" + r.rows + " 行 · " + r.headers + " 个 request/header)");
    console.log("  " + (r.rulesOk ? "[OK]" : "[X] ") + " 系统提示小节  " +
      (r.rulesOk ? "system/message 里找到 " + r.rulesHit.length + " 条规则特征串（真的进了请求）"
                 : "system/message 里没找到我们的规则 —— section 没进请求，或被装配阶段重写了"));
    console.log("  " + (r.injectCount > 0 ? "[OK]" : "[X] ") + " 记忆注入  " +
      (r.injectCount > 0 ? "消息里出现 " + r.injectCount + " 次「" + sigs.injectMark + "」"
                         : "消息里没找到注入标记 —— 这一轮可能没注入，或注入被折叠掉了"));
    /* 工具清单本身不写进会话日志，所以这里只能给「调用过多少次」这种间接信号 */
    console.log("  [i]  工具调用   本会话共 " + r.toolCalls + " 次（工具清单本身不落日志，故不做「到没到」的判定）");
    console.log("");
  }
}

if (results.some((r) => r.error)) process.exit(1);
if (results.some((r) => !r.rulesOk)) process.exit(1);
if (results.some((r) => r.injectCount === 0)) process.exit(2);
console.log("[OK] 系统提示小节与记忆注入都确认抵达真实请求");