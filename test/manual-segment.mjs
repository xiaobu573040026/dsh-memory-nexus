
import { bestSegment, segmentSearch } from "../lib/core/segment.js";

console.log("=== bestSegment 纯算法 ===");
const cases = [
  [[0, 0, 0.9, 0.8, 0.7, 0, 0, 0], "中间一段高相关"],
  [[0.9, 0, 0, 0, 0, 0, 0.8, 0], "两处孤立的，应选一处"],
  [[0, 0, 0, 0, 0], "全零 → null"],
  [[0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5], "全中等，长度惩罚会抑制吞全部"],
];
for (const [scores, note] of cases) {
  const r = bestSegment(scores, { penalty: 0.12 });
  console.log("  " + JSON.stringify(scores).slice(0, 40).padEnd(42) + " → " + (r ? "[" + r.start + "," + r.end + "] score=" + r.score.toFixed(2) + " len=" + r.len : "null") + "   [" + note + "]");
}

console.log("\n=== segmentSearch 在真实轮次上 ===");
const turns = [
  { turn: 1, fullUser: "帮我看看部署配置", fullAssistant: "好的，先看 Dockerfile" },
  { turn: 2, fullUser: "部署到阿里云", fullAssistant: "cn-hangzhou 集群，k8s 编排" },
  { turn: 3, fullUser: "副本数设几个", fullAssistant: "建议 3 个，按 CPU 水位自动扩" },
  { turn: 4, fullUser: "现在聊点别的，晚饭吃什么", fullAssistant: "这个我帮不了你" },
  { turn: 5, fullUser: "好吧，那继续部署的事", fullAssistant: "回到部署：需要确认镜像仓库地址" },
  { turn: 6, fullUser: "用阿里云 ACR", fullAssistant: "registry.cn-hangzhou.aliyuncs.com" },
];
const seg = segmentSearch(turns, "阿里云部署集群怎么配");
if (seg) {
  console.log("  命中段 T" + seg.from + "-T" + seg.to + "（score=" + seg.score + "）");
  for (const t of seg.turns) console.log("    T" + t.turn + " " + String(t.fullUser).slice(0, 30));
} else console.log("  未命中");
