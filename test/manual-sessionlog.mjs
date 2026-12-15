
import { findSessionFile, buildTurnIndex, renderTurnIndexLines } from "../lib/core/session-log.js";
import { estimateTokens } from "../lib/core/text.js";

const f = findSessionFile({ cwd: "C:\\Users\\SGY666\\Desktop\\Note11Tpro" });
console.log("找到会话:", f ? f.sessionId : "(无)");
if (!f) process.exit(1);
console.log("文件:", f.file.slice(-60), "|", (f.size / 1024).toFixed(0) + " KB");

const t0 = Date.now();
const idx = buildTurnIndex(f);
const t1 = Date.now();
console.log("\n解析耗时:", (t1 - t0) + "ms");
console.log("帧:", idx.frames, "坏帧:", idx.badFrames, "总字符:", idx.chars);
console.log("轮数:", idx.totalTurns, "| 索引里保留:", idx.turns.length);

const lines = renderTurnIndexLines(idx.turns);
const idxText = lines.join("\n");
console.log("\n索引行数:", lines.length, "| 索引总 token:", estimateTokens(idxText));

console.log("\n--- 前 5 条索引行 ---");
for (const l of lines.slice(0, 5)) console.log("  " + l);
console.log("\n--- 后 3 条索引行 ---");
for (const l of lines.slice(-3)) console.log("  " + l);

const last = idx.turns[idx.turns.length - 1];
if (last) {
  console.log("\n最后一轮: T" + last.turn + " | 问 " + last.userChars + " 字 | 答 " + last.assistantChars + " 字 | 工具 " + last.tools.map(x=>x.name).join(","));
  console.log("promptTokens:", last.promptTokens, "completionTokens:", last.completionTokens);
}
