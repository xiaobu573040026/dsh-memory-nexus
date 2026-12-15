#!/usr/bin/env node
/**
 * 导入完整性检查：找出「用了但没导入」的符号。
 *
 * 为什么需要它（2026-12-13 的真实 bug）：
 *   tools.js 里给 toolbox_history 加了 action=tree 分支，用了 estimateTokens，
 *   但忘了在顶部 import。`node --check` 只查语法，查不出未定义标识符；
 *   单元测试没覆盖到那个工具；结果重启后整个工具报「is not defined」。
 *
 * 静态分析做不了「完整」检查（局部变量、参数、解构都会干扰），
 * 所以这里换一个更笨但更可靠的办法：**只看 core 的导出符号**。
 *   · 从 lib/core/*.js 里抽出所有 `export function/const/class` 名字
 *   · 对每个 lib 文件，找出它「使用了哪些 core 导出符号」
 *   · 再减去它「import 了哪些」
 *   · 差集非空 = 用了但没导入
 *
 * 这个范围刚好覆盖我们踩过的坑，且几乎不会误报（core 导出名都很独特）。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);
const CORE = path.join(ROOT, "lib", "core");

/* 1) 收集 core 的导出符号 */
const coreExports = new Map(); // symbol -> file
for (const f of fs.readdirSync(CORE)) {
  if (!f.endsWith(".js")) continue;
  const src = fs.readFileSync(path.join(CORE, f), "utf8");
  const re = /^export\s+(?:async\s+)?(?:function|const|class|let)\s+([A-Za-z_$][\w$]*)/gm;
  let m;
  while ((m = re.exec(src)) !== null) coreExports.set(m[1], f);
}

/* 2) 逐个文件检查 */
const targets = [];
for (const d of ["lib", "lib/core", "bin", "test"]) {
  const dir = path.join(ROOT, d);
  if (!fs.existsSync(dir)) continue;
  for (const f of fs.readdirSync(dir)) {
    if (f.endsWith(".js") || f.endsWith(".mjs")) targets.push(path.join(dir, f));
  }
}

const problems = [];
for (const file of targets) {
  const src = fs.readFileSync(file, "utf8");
  const rel = path.relative(ROOT, file).replace(/\\/g, "/");

  // 收集该文件 import 进来的名字（含别名）
  const imported = new Set();
  const importRe = /import\s+(?:\{([^}]*)\}|([A-Za-z_$][\w$]*))\s+from/g;
  let im;
  while ((im = importRe.exec(src)) !== null) {
    if (im[1]) {
      for (const part of im[1].split(",")) {
        const t = part.trim();
        if (!t) continue;
        const as = t.split(/\s+as\s+/);
        imported.add((as[1] ?? as[0]).trim());
      }
    } else if (im[2]) imported.add(im[2]);
  }
  /*
   * 动态导入也要算进来（2026-12-13 的第一个误报）：
   *   lib/index.js 里是 `const { readAudit } = await import("./core/audit.js")`，
   * 静态 import 扫描看不到它，于是把 readAudit 判成「用了没导入」。
   * 这类动态导入通常是为了按需加载，是合理写法，不该误报。
   */
  const dynRe = /(?:const|let|var)\s*\{([^}]*)\}\s*=\s*await\s+import\(/g;
  let dy;
  while ((dy = dynRe.exec(src)) !== null) {
    for (const part of dy[1].split(",")) {
      const t = part.trim();
      if (!t) continue;
      const as = t.split(/\s+as\s+/);
      imported.add((as[1] ?? as[0]).trim());
    }
  }

  // 去注释与字符串（粗粒度：去掉行注释、块注释；字符串保留但影响可控）
  const code = src
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/^\s*\/\/.*$/gm, " ");

  const missing = [];
  for (const [sym, fromFile] of coreExports) {
    // 跳过自己导出的（同文件内使用不需要 import）
    if (path.basename(file) === fromFile) continue;
    if (imported.has(sym)) continue;
    // 是否在本文件里被「使用」（作为标识符出现，且不是 import 行）
    const useRe = new RegExp("(?<![\\w$.])" + sym + "\\s*\\(");
    if (!useRe.test(code)) continue;
    // 排除本地定义的同名（const sym = ... / function sym(...)）
    const localRe = new RegExp("(?:function|const|let|var)\\s+" + sym + "\\b");
    if (localRe.test(code)) continue;
    missing.push({ symbol: sym, definedIn: fromFile });
  }
  if (missing.length) problems.push({ file: rel, missing });
}

/* 3) 输出 */
if (!problems.length) {
  console.log("✓ 导入完整性检查通过（" + targets.length + " 个文件，" + coreExports.size + " 个 core 导出符号）");
  process.exit(0);
}
console.log("✗ 发现 " + problems.length + " 个文件用了未导入的符号：");
for (const p of problems) {
  console.log("\n  " + p.file);
  for (const m of p.missing) console.log("    - " + m.symbol + "（定义在 core/" + m.definedIn + "）");
}
process.exit(1);