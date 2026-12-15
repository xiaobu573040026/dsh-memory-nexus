import { detectConflict } from "../lib/core/conflict.js";

// 造两条「都有版本号、但没有共同实义主体」的文本
const a = "ultra 插件升到 0.6.1，改了三处";
const b = "破甲插件的 0.5.9 版本修了崩溃";
const r = detectConflict(a, b);
console.log("A: ultra 插件升到 0.6.1");
console.log("B: 破甲插件的 0.5.9");
console.log("结果: " + JSON.stringify(r));

// 对照：同一软件两个版本（应该判矛盾）
const c = "DSH 插件升到 v2.9.0";
const d = "DSH 插件升到 v2.9.1";
console.log("\n对照（同软件两版本，应判矛盾）: " + JSON.stringify(detectConflict(c, d)));