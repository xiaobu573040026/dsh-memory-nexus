
import { buildPhaseTree, renderPhaseTree, phaseOf } from "../lib/core/tree.js";
import { buildTurnIndex, findSessionFile } from "../lib/core/session-log.js";
import { estimateTokens } from "../lib/core/text.js";

// 用最大的会话（83 轮）做压力测试
const sf = findSessionFile({ cwd: "C:\\Users\\SGY666\\Desktop\\Note11Tpro", sessionId: "e8e6a29e" });
console.log("会话:", sf?.sessionId ?? "(未找到)");
const idx = buildTurnIndex(sf, { maxTurns: 200 });
console.log("总轮数:", idx.allTurns.length);

const phases = buildPhaseTree(idx.allTurns);  // 用生产默认（maxPhases=8）
const lines = renderPhaseTree(phases);
const treeText = lines.join("\n");
console.log("\n阶段数:", phases.length);
console.log("阶段树 token:", estimateTokens(treeText));

// 对比扁平索引
const flatLines = idx.allTurns.map((t) => "T" + t.turn + " " + String(t.userPreview).slice(0, 46));
const flatTokens = estimateTokens(flatLines.join("\n"));
console.log("扁平索引 token:", flatTokens);
console.log("压缩比:", flatTokens > 0 ? (flatTokens / Math.max(1, estimateTokens(treeText))).toFixed(1) + " 倍" : "-");

console.log("\n--- 阶段树前 4 段 ---");
console.log(lines.slice(0, 12).join("\n"));

console.log("\n--- phaseOf(中间某轮) ---");
const mid = idx.allTurns[Math.floor(idx.allTurns.length / 2)];
console.log("T" + mid.turn + " → " + JSON.stringify(phaseOf(phases, mid.turn)?.from) + "-" + JSON.stringify(phaseOf(phases, mid.turn)?.to));
