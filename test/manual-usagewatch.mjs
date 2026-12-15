
import { readLatestUsage, foldPressure } from "../lib/core/usage-watch.js";
import { findSessionFile } from "../lib/core/session-log.js";

const sf = findSessionFile({ cwd: "C:\\Users\\SGY666\\Desktop\\Note11Tpro" });
console.log("会话:", sf?.sessionId ?? "(无)");

const t0 = Date.now();
const u = readLatestUsage(sf);
const t1 = Date.now();
console.log("尾部读取耗时:", (t1 - t0) + "ms");
console.log("最新 usage:", JSON.stringify(u));

for (const win of [1000000, 200000, 128000]) {
  const p = foldPressure(u, win);
  console.log("窗口 " + win + " → " + p.level + " ratio=" + (p.ratio === null ? "?" : (p.ratio * 100).toFixed(1) + "%") +
    " foldMax=" + p.foldMax + "  (" + p.reason + ")");
}
