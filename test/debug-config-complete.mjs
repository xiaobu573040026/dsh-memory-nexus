import { DEFAULT_CONFIG, normalizeConfig } from "../lib/core/config.js";

// 递归收集所有叶子键路径
function paths(obj, prefix = "") {
  const out = [];
  for (const [k, v] of Object.entries(obj || {})) {
    const p = prefix ? prefix + "." + k : k;
    if (v && typeof v === "object" && !Array.isArray(v)) out.push(...paths(v, p));
    else out.push(p);
  }
  return out;
}

const defPaths = paths(DEFAULT_CONFIG).sort();
const norm = normalizeConfig({});
const normPaths = new Set(paths(norm));

// 哪些默认键在归一化后不见了
const missing = defPaths.filter((p) => !normPaths.has(p));

// 哪些归一化后是 undefined
const undef = [];
for (const p of defPaths) {
  const segs = p.split(".");
  let cur = norm;
  for (const s of segs) { cur = cur == null ? undefined : cur[s]; }
  if (cur === undefined) undef.push(p);
}

console.log("DEFAULT_CONFIG 叶子键数: " + defPaths.length);
console.log("归一化后键数: " + normPaths.size);
console.log("\n缺失（默认有、归一化后没有）: " + missing.length);
missing.forEach((p) => console.log("  ✗ " + p));
console.log("\n归一化后为 undefined: " + undef.length);
undef.forEach((p) => console.log("  ✗ " + p));

// 反向：归一化有、默认没有的（可能是代码里写死的）
const extra = [...normPaths].filter((p) => !defPaths.includes(p));
console.log("\n归一化多出来的: " + extra.length);
extra.slice(0, 10).forEach((p) => console.log("  + " + p));