#!/usr/bin/env node
/**
 * 死导出检查（2026-12-13）。
 *
 * 起因：本项目反复出现「写了但没接上」—— 这次换个方向查：
 * **导出了但整个仓库没有任何地方引用**的符号。
 *
 * 实测：142 个 core 导出里 6 个真死（连自己文件内部都不用）：
 *   audit.js::ACTIONS · distill.js::keyTerms · embed.js::invalidateVectorCache
 *   entity.js::entitySummary · memory.js::RESTRICTIONS · panel.js::PANEL_FILE
 *
 * 其中 invalidateVectorCache 差一点被我当成 bug（「向量缓存永不失效」），
 * 实测**不是**：saveVector 用内容 hash 做键、写后直接更新内存缓存，
 * buildVectorScores 也按 hashOf(text) 查 —— 内容变了自然查不到旧向量，
 * 所以「失效」这件事在设计中根本不需要。**看着像 bug 但查证后不是**，这条更值得记。
 *
 * 判据：符号在所有 .js/.mjs 里（除定义文件外）出现 0 次，且在自己文件里除声明外也出现 0 次。
 * 只报不删：删掉别处的导出面风险大于收益，价值在「知道它没人用」。
 *
 * 宿主入口（name / apply / REQUIRED_SERVICES 等）靠约定被宿主调用，不会出现在源码里 → 白名单。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SELF = fileURLToPath(import.meta.url);
const ROOT = path.dirname(HERE);

const files = [];
function walk(d) {
  let names = [];
  try { names = fs.readdirSync(d); } catch { return; }
  for (const n of names) {
    if (["node_modules", ".git", ".ops-ultra", "docs"].includes(n)) continue;
    const p = path.join(d, n);
    const st = fs.statSync(p);
    if (st.isDirectory()) walk(p);
    else if (/\.(js|mjs)$/.test(n)) files.push(p);
  }
}
for (const d of ["lib", "bin", "test", "scripts"]) {
  const p = path.join(ROOT, d);
  if (fs.existsSync(p)) walk(p);
}

const sources = new Map();
for (const f of files) sources.set(f, fs.readFileSync(f, "utf8"));

/* 宿主入口与公开常量：靠约定被消费，不出现在源码里 */
const WHITELIST = new Set(["name", "apply", "REQUIRED_SERVICES", "DEFAULT_CONFIG", "LAYOUT"]);

const dead = [];
for (const [f, t] of sources) {
  if (!f.includes(`${path.sep}lib${path.sep}`)) continue;
  const names = [...new Set([...t.matchAll(/export (?:function|const|class|let) (\w+)/g)].map((m) => m[1]))];
  for (const n of names) {
    if (WHITELIST.has(n)) continue;
    const re = new RegExp("\\b" + n + "\\b", "g");
    let total = 0;
    for (const [g, src] of sources) {
      if (g === f) continue;
    /*
     * 排除本脚本自身：它的头注释为举例点了 ACTIONS / RESTRICTIONS / invalidateVectorCache 的名字，
     * 若不排除，脚本会把自己算成「消费者」，于是这些真死符号全被「救活」——实测只报出 RELS 一个。
     * **度量会改变被度量的对象**，与「探针说谎」同一族。
     */
    if (g === SELF) continue;
      total += (src.match(re) ?? []).length;
    }
    const self = (t.match(re) ?? []).length;
    const selfDecls = (t.match(new RegExp("export (?:function|const|class|let) " + n + "\\b", "g")) ?? []).length;
    if (total === 0 && self - selfDecls === 0) {
      dead.push(path.relative(ROOT, f).replace(/\\/g, "/") + " :: " + n);
    }
  }
}

if (!dead.length) {
  console.log("✓ 死导出检查通过（没有「导出后全仓零引用」的符号）");
  process.exit(0);
}

console.log("! 死导出 " + dead.length + " 个（导出后全仓零引用，连自己文件内部都不用）：");
for (const d of dead) console.log("  · " + d);
console.log("");
console.log("  只报不删：删掉导出面的风险大于收益，价值在「知道它没人用」——");
console.log("  否则下次看到 RESTRICTIONS / ACTIONS 会以为权限校验已经接上了。");
/* 不阻断：它们是历史遗留，不影响正确性 */
process.exit(0);