#!/usr/bin/env node
/**
 * 零依赖 lint：只查那些「一定会出问题」的东西，不做风格检查。
 *
 * 为什么不用 ESLint：本项目坚持零运行时依赖，也不想为了 lint 装 40MB 的包。
 * 而这些规则用 100 行就能写完，覆盖了历史上真出过问题的类型。
 *
 * 检查项（每条都对应一次真实事故或明确风险）：
 *   1. 生产代码里残留 console.log（lib/ 下只允许 console.warn/error）
 *   2. 空 catch 块没有注释（吞异常却不说明为什么）
 *   3. lib/ 下出现 debugger 语句
 *   4. 单文件超过 2500 行（可维护性警戒线）
 *   5. 同一文件里 const 重复声明（运行时才会炸的 SyntaxError）
 *   6. routes 数组里 path: 前面必须是 {（插入对象时用错 anchor 会缺外层括号）
 *   7. 宿主钩子回调体必须有 try/catch（旁路统计不能把主业务弄崩）
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);

const problems = [];
const files = [];
function walk(dir) {
  for (const f of fs.readdirSync(dir)) {
    const p = path.join(dir, f);
    const st = fs.statSync(p);
    if (st.isDirectory()) {
      if (["node_modules", ".git", ".tmp-test", "dist", "work"].includes(f)) continue;   // work/ 是临时工作区（AGENTS.md 第二十四原则），不属仓库产物
      walk(p);
    } else if (f.endsWith(".js") || f.endsWith(".mjs")) files.push(p);
  }
}
walk(ROOT);

for (const file of files) {
  const rel = path.relative(ROOT, file).replace(/\\/g, "/");
  const src = fs.readFileSync(file, "utf8");
  const lines = src.split("\n");
  const isLib = rel.startsWith("lib/");

  // 1. lib/ 下不许有裸 console.log（会污染宿主日志）
  if (isLib) {
    lines.forEach((l, i) => {
      if (/^\s*console\.log\(/.test(l)) problems.push({ file: rel, line: i + 1, rule: "console.log in lib", text: l.trim().slice(0, 80) });
    });
  }

  // 2. 空 catch 必须有注释
  lines.forEach((l, i) => {
    if (/catch\s*\{\s*\}/.test(l) && !/\/\//.test(l)) {
      problems.push({ file: rel, line: i + 1, rule: "empty catch without comment", text: l.trim().slice(0, 80) });
    }
  });

  // 3. debugger
  lines.forEach((l, i) => {
    if (/^\s*debugger\s*;?\s*$/.test(l)) problems.push({ file: rel, line: i + 1, rule: "debugger statement", text: l.trim() });
  });

  // 4. 文件过长
  /*
   * 构建产物不受行数限制（2026-12-14）。
   * lib/client.js 是 lib/client/ 下 19 个片段拼接出来的 bundle —— 宿主只认这个单文件路径，
   * 它长是必然的。源码的可维护性由 lib/client/ 保证，产物的一致性由
   * scripts/check-client-build.mjs 守着。
   */
  const BUILD_ARTIFACTS = new Set(["lib/client.js"]);
  if (lines.length > 2500 && !BUILD_ARTIFACTS.has(rel)) {
    problems.push({ file: rel, line: 0, rule: "file too long", text: lines.length + " 行（警戒线 2500）" });
  }

  // 5. 顶层 const 重复声明（粗判：同一行首的 const NAME =）
  const seen = new Map();
  lines.forEach((l, i) => {
    const m = l.match(/^(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*=/);
    if (!m) return;
    const name = m[1];
    if (seen.has(name) && Math.abs(i - seen.get(name)) > 3) {
      problems.push({ file: rel, line: i + 1, rule: "duplicate top-level const", text: name + "（首次在第 " + (seen.get(name) + 1) + " 行）" });
    }
    seen.set(name, i);
  });

  /*
   * 6. routes 数组里每个 path: 前面（跳过注释与空行）必须是 {。
   *
   * 【2026-12-13】这条规则来自同一个错误犯了三次：
   *   往 `const routes = [...]` 插新对象时，我用「对象里的某一行」做 anchor
   *   （`path: P + "/client-report",` / `path: P + "/sessions",`），
   *   结果新对象插在旧对象内部，旧对象的 path 被吃掉、外层 { 变成孤立的，
   *   报 SyntaxError: Unexpected token '{'，每次都要手工重建结构。
   *
   * 前两次我只在 commit message 里写「anchor 必须是对象开头」，没落实成检查 ——
   * 所以第三次照样犯。按「同一错误第二次出现就要变成可执行检查」的原则，写在这里。
   *
   * 为什么这条检查有效：path 前面若是 `{` 以外的任何东西（另一个 {、注释后的空行、
   * 上一个对象的 `},`），都说明对象边界被破坏了 —— 那正是 SyntaxError 的直接原因。
   */
  if (rel === "lib/index.js") {
    lines.forEach((l, i) => {
      if (!/^\s*path:\s*P \+ "/.test(l)) return;
      for (let k = i - 1; k >= 0; k -= 1) {
        const t = lines[k].trim();
        if (!t || t.startsWith("//") || t.startsWith("*") || t.startsWith("/*")) continue;
        if (t !== "{") {
          problems.push({ file: rel, line: i + 1, rule: "route path 前面不是 {", text: "实际是「" + t.slice(0, 40) + "」" });
        }
        break;
      }
    });
  }

  /*
   * 7. 宿主钩子回调体必须有 try/catch（2026-12-13 加）。
   *
   * 触发案例：tools/result 的回调里只有累加计数，try/catch 却只包住了 tctx.on(...) 的**注册**，
   * 没包回调体 —— 回调里任何一次抛错都会直接冒到宿主的结果管道。
   * 旁路统计把主业务弄崩，正是本插件开头那条硬性原则禁止的事。
   *
   * 判据：形如 `xxx.on("domain/event", ...)` 的注册，其往后 12 行内必须出现 try {。
   * 只看 domain/event 形式（agent/pre-step、tools/result），避免误伤普通 EventEmitter。
   */
  lines.forEach((l, i) => {
    if (!/\.on\(\s*"[a-z]+\/[a-z-]+"/.test(l)) return;
    const window = lines.slice(i, i + 12).join("\n");
    if (/\btry\s*\{/.test(window)) return;
    problems.push({ file: rel, line: i + 1, rule: "hook callback without try/catch", text: l.trim().slice(0, 80) });
  });
}

if (!problems.length) {
  console.log("✓ lint 通过（" + files.length + " 个文件，7 类规则）");
  process.exit(0);
}

const byRule = new Map();
for (const p of problems) {
  if (!byRule.has(p.rule)) byRule.set(p.rule, []);
  byRule.get(p.rule).push(p);
}
console.log("✗ lint 发现 " + problems.length + " 处问题（" + byRule.size + " 类）：");
for (const [rule, list] of byRule) {
  console.log("\n  [" + rule + "] × " + list.length);
  for (const p of list.slice(0, 8)) console.log("    " + p.file + (p.line ? ":" + p.line : "") + "  " + p.text);
  if (list.length > 8) console.log("    …… 还有 " + (list.length - 8) + " 处");
}
process.exit(1);