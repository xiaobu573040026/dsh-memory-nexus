
import { buildInsight } from "../lib/core/insight.js";
import { findSessionFile } from "../lib/core/session-log.js";
import { normalizeConfig } from "../lib/core/config.js";

const sf = findSessionFile({ cwd: "C:\\Users\\SGY666\\Desktop\\Note11Tpro" });
console.log("会话:", sf?.sessionId ?? "(无)");
const ins = buildInsight({ sessionFile: sf, config: normalizeConfig({}) });
console.log("\n--- 关键数字 ---");
for (const r of ins.rows) console.log("  " + r.label.padEnd(22) + String(r.value).padStart(9) + " " + r.unit + "  (" + r.note + ")");
console.log("\n占比:", ins.ratio === null ? "?" : (ins.ratio * 100).toFixed(1) + "%");
console.log("固定开销占窗口:", ins.overheadShare === null ? "?" : (ins.overheadShare * 100).toFixed(1) + "%");
console.log("留给历史:", ins.usableForHistory, "token");
console.log("\n历史索引:", JSON.stringify(ins.history));
console.log("压缩:", JSON.stringify(ins.compaction, null, 2));
