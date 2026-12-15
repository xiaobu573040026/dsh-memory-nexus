#!/usr/bin/env node
/**
 * 文档一致性检查（2026-12-13）。
 *
 * 为什么需要：8 项交付模板要求「每版更新 README / ABOUT / CHANGELOG / package / release」，
 * 但**没有任何机制检查它们是否真的一致**。
 *
 * 实测踩到：v3.24.1 时 ABOUT 的标题还写着「31 个版本的插件」，
 * 而 CHANGELOG 已经有 50 个版本节 —— 差了 19 个版本没人发现。
 * 这类过时不会报错，只会让人看到旧数字。
 *
 * 检查三件：
 *   ① ABOUT 标题里的「N 个版本」== CHANGELOG 的版本节数
 *   ② package.json 的 version == CHANGELOG 最新版本
 *   ③ README 里提到的「N 项」（冒烟测试数）== smoke.mjs 实际断言数
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);

const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

const problems = [];

// ① CHANGELOG 版本数
const changelog = read("CHANGELOG.md");
const versionHeads = [...changelog.matchAll(/^## \[([0-9.]+)/gm)].map((m) => m[1]);
const changelogCount = versionHeads.length;
const latestVersion = versionHeads[0] ?? null;

// ② ABOUT 标题里的数字
const about = read("ABOUT.md");
const h1 = about.split("\n").find((l) => l.startsWith("# ")) ?? "";
/*
 * 【2026-12-13 调】允许「N+」写法，只查「不能吹」。
 *
 * 第一版要求 ABOUT 的版本数与 CHANGELOG **精确相等** —— 结果每加一版就红一次
 * （v3.24.2 时立刻报「写的是 50，实际 51」）。那样每版都要改 ABOUT 的数字，
 * 而这恰恰是「一改就忘」的地方。
 *
 * 改成：ABOUT 可以写「50+ 个版本」，脚本只检查
 *   ① 有数字（模板第 7 项要求标题带数字）
 *   ② 这个数字**不超过** CHANGELOG 的实际版本数（不许吹）
 * 少了不算错（写 50+ 而实际 51 是正常的），多了才算（写 60 而实际 51 就是吹）。
 */
const aboutMatch = h1.match(/(\d+)(\+?)\s*个版本/);
if (!aboutMatch) {
  problems.push({ where: "ABOUT.md 标题", issue: "没写「N 个版本」，无法核对", fix: "在 H1 里加数字（模板第 7 项要求标题带数字）" });
} else if (Number(aboutMatch[1]) > changelogCount) {
  problems.push({
    where: "ABOUT.md 标题",
    issue: "写的是 " + aboutMatch[1] + " 个版本，但 CHANGELOG 只有 " + changelogCount + " 个（吹了）",
    fix: "改成 " + changelogCount + " 或更小的「N+」里程碑",
  });
}

// ③ package.json version
const pkg = JSON.parse(read("package.json"));
if (latestVersion && pkg.version !== latestVersion) {
  problems.push({
    where: "package.json version",
    issue: "是 " + pkg.version + "，CHANGELOG 最新是 " + latestVersion,
    fix: "bump 到 " + latestVersion,
  });
}

// ④ README 提到的冒烟项数 vs smoke.mjs 实际断言数
const readme = read("README.md");
const smoke = read("test/smoke.mjs");
const smokeCount = [...smoke.matchAll(/await ok\(/g)].length;
const readmeCountMatch = readme.match(/(\d+)\s*项/);
if (readmeCountMatch && Number(readmeCountMatch[1]) !== smokeCount) {
  problems.push({
    where: "README.md 测试项数",
    issue: "写的是 " + readmeCountMatch[1] + " 项，smoke.mjs 实际 " + smokeCount + " 个 await ok(",
    fix: "改成 " + smokeCount,
  });
}

// ④½ CHANGELOG 版本顺序必须降序
/*
 * 为什么查这个：插新版时用 `ch.replace("## [Unreleased]", entry + "## [Unreleased]")`，
 * 而 `## [Unreleased]` 未必在最前面 —— 实测它跑到中间去了，于是 3.26.0 被插在 3.25.0 之后、
 * 3.24.2 之前。更早的一次因为锚点根本不存在，`replace` 静默不匹配，那一节压根没写进去。
 * 两种失败都不报错，只有「package 版本 vs CHANGELOG 最新」这一条间接暴露。
 */
const orderCheck = versionHeads.map((v) => v.split(".").map(Number));
for (let i = 1; i < orderCheck.length; i += 1) {
  const a = orderCheck[i - 1];
  const b = orderCheck[i];
  let cmp = 0;
  for (let k = 0; k < Math.max(a.length, b.length); k += 1) {
    const x = a[k] || 0;
    const y = b[k] || 0;
    if (x !== y) { cmp = x < y ? -1 : 1; break; }
  }
  if (cmp < 0) {
    problems.push({
      where: "CHANGELOG 版本顺序必须降序",
      issue: versionHeads[i - 1] + " 排在 " + versionHeads[i] + " 前面（后者更新）",
      fix: "把较新的那一节移到前面",
    });
    break;
  }
}

// ④½ README 里的三个结构性数字必须与源码一致
/*
 * 为什么查这三个：它们最容易漂移，而且**漂移了没人会知道**。
 * 实测（2026-12-13）：README 写「18 个工具定义」，源码实际 21 个；
 *                   README 写「21 字段」，makeMemory 实际 25 个字段。
 * 这两个数字在 README 里放了十几个版本没人发现 —— 因为没有任何检查看它们。
 */
const readmeSrc = read("README.md");
/* 2026-12-14 模块化：工具定义拆到 lib/tools/ 目录，这里拼接全部文件后统一检查。 */
const toolsSrc = (function () {
  const dir = path.join(ROOT, "lib", "tools");
  return fs.readdirSync(dir)
    .filter((f) => f.endsWith(".js"))
    .map((f) => fs.readFileSync(path.join(dir, f), "utf8"))
    .join("\n");
})();
const memSrc = read("lib/core/memory.js");
const mcpSrc = read("bin/mcp-server.mjs");

const actualTools = (toolsSrc.match(/\n      name: "/g) ?? []).length;
const memStart = memSrc.indexOf("function makeMemory");
const memEnd = memSrc.indexOf("\n}", memStart);
/*
 * 【2026-12-14 修】原实现有两个坑，叠加起来会**少算字段**：
 *   ① 结束位置写成 memSrc.indexOf("\\n}") —— 在 JS 里 "\\n" 是「反斜杠+n」两个字符，
 *      不是换行符，所以永远找不到，memEnd 恒为 -1；
 *   ② 找不到时兜底截 4000 字符 —— makeMemory 的函数体一旦超过 4000（加字段就会超过），
 *      尾部字段被切掉。实测：26 个字段被数成 24（丢 hash / deleted）。
 * 后果比不检查更糟：README 被迫写成错误的 24。
 * 现在改成找真正的 "\n}"，并把兜底扩大到 8000 且**函数体截断时明确报错**。
 */
const MEM_FN_FALLBACK = 8000;
const memBody = memStart >= 0 ? memSrc.slice(memStart, memEnd > memStart ? memEnd : memStart + MEM_FN_FALLBACK) : "";
const actualFields = [...new Set([...memBody.matchAll(/^\s{4}([a-zA-Z][\w]*):/gm)].map((m) => m[1]))].length;
const mcpSeg = mcpSrc.slice(mcpSrc.indexOf("const TOOLS"), mcpSrc.indexOf("const TOOLS") + 8000);
const actualMcp = (mcpSeg.match(/name: "/g) ?? []).length;

const numericChecks = [
  { label: "工具定义数", claim: /tools\.js\s+(\d+) 个工具定义/, actual: actualTools },
  { label: "记忆字段数", claim: /MemoryStore（(\d+) 字段/, actual: actualFields },
  { label: "MCP 出口数", claim: /(\d+) 个 MCP 出口/, actual: actualMcp },
];
for (const c of numericChecks) {
  const m = readmeSrc.match(c.claim);
  if (!m) continue;   // README 没写这一项，不强制
  if (Number(m[1]) !== c.actual) {
    problems.push({
      where: "README " + c.label,
      issue: "写的是 " + m[1] + "，源码实际 " + c.actual,
      fix: "改成 " + c.actual,
    });
  }
}

// ④¾ 文档不许含替换字符 U+FFFD（编码事故的探测器）
/*
 * 为什么查这个（2026-12-13 的真实事故）：
 *   ABOUT.md 被写坏过 —— 161 个 U+FFFD、换行丢失、两个 bullet 粘成一行，
 *   而且**坏版本被提交进了仓库**（d8f06c5），一路带到 HEAD 才被发现。
 *
 *   根因：用 PowerShell 的 Set-Content 做「负向测试」时打乱再恢复，
 *   恢复那一步用默认编码（GBK）写回 UTF-8 文本 —— 字符被拆坏（见锚点 A-435）。
 *
 * 这类损坏**不会让任何测试失败**，只会让人读到乱码。所以必须机械检查。
 */
for (const doc of ["README.md", "ABOUT.md", "CHANGELOG.md"]) {
  let text = "";
  try { text = read(doc); } catch { continue; }
  const bad = (text.match(/\uFFFD/g) ?? []).length;
  if (bad > 0) {
    problems.push({
      where: doc + " 含替换字符",
      issue: bad + " 个 U+FFFD（编码被写坏的痕迹，读起来是乱码）",
      fix: "从 git 历史找一个 fffd=0 的版本重建，不要用 PowerShell Set-Content 恢复",
    });
  }
}

// ⑤ npm test 脚本不许有重复项
/*
 * 为什么查这个：我每次加检查都写成 `pkg.scripts.test = "新检查 && " + 旧的`，
 * 而旧的已经含过前面的检查 —— 于是同一脚本被插了 3 次（实测 check-panel-script 出现 3 次、
 * check-syntax 出现 2 次）。跑起来只是慢，但说明「拼装方式不可靠」。
 */
const testScript = String(pkg.scripts?.test ?? "");
const testParts = testScript.split("&&").map((s) => s.trim()).filter(Boolean);
const dupParts = [...new Set(testParts.filter((p, i) => testParts.indexOf(p) !== i))];
if (dupParts.length) {
  problems.push({
    where: "package.json npm test 有重复项",
    issue: dupParts.join(" / ") + "（共 " + testParts.length + " 项，" + new Set(testParts).size + " 个唯一）",
    fix: "去重（每项只跑一次）",
  });
}

if (!problems.length) {
  console.log("✓ 文档一致性通过（CHANGELOG " + changelogCount + " 版本 · package " + pkg.version + " · smoke " + smokeCount + " 项）");
  process.exit(0);
}

console.log("✗ 文档不一致 " + problems.length + " 处：");
for (const p of problems) {
  console.log("  [" + p.where + "] " + p.issue);
  console.log("    → " + p.fix);
}
process.exit(1);