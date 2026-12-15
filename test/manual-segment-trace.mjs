
import { bestSegment } from "../lib/core/segment.js";

function trace(scores, pen) {
  const n = scores.length;
  let bestNet = -Infinity, bestStart = 0, bestEnd = -1, curNet = 0, curStart = 0;
  const log = [];
  for (let i = 0; i < n; i += 1) {
    curNet += (Number(scores[i]) || 0) - pen;
    const before = curNet;
    let upd = false;
    if (curNet > bestNet) { bestNet = curNet; bestStart = curStart; bestEnd = i; upd = true; }
    let reset = false;
    if (curNet < 0) { curStart = i + 1; curNet = 0; reset = true; }
    log.push("  i=" + i + " v=" + scores[i] + " curNet=" + before.toFixed(2) + (upd ? " [BEST]" : "") + (reset ? " [RESET]" : ""));
  }
  console.log("best=[" + bestStart + "," + bestEnd + "] net=" + bestNet.toFixed(2));
  console.log(log.join("\n"));
}

console.log("=== 逐步追踪 [0.9,0,0,0,0,0,0.8,0] penalty=0.25 ===");
trace([0.9,0,0,0,0,0,0.8,0], 0.25);

console.log("\n=== bestSegment 结果对比 ===");
for (const pen of [0.2, 0.25, 0.3]) {
  const cases = [
    [0,0,0.9,0.8,0.7,0,0,0],
    [0.9,0,0,0,0,0,0.8,0],
    [0.5,0.5,0.5,0.5,0.5,0.5,0.5,0.5,0.5,0.5,0.5,0.5],
  ];
  console.log("penalty=" + pen + ":");
  for (const c of cases) {
    const r = bestSegment(c, { penalty: pen });
    console.log("  " + JSON.stringify(c).slice(0, 36).padEnd(38) + " → " + (r ? "[" + r.start + "," + r.end + "] net=" + r.net : "null"));
  }
}
