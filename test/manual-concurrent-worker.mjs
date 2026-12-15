import { MemoryStore } from "../lib/core/memory.js";
const [dir, tag, n] = process.argv.slice(2);
const store = new MemoryStore(dir);
const count = Number(n) || 100;
for (let i = 0; i < count; i += 1) {
  store.save({
    text: "并发写入测试 " + tag + " 第" + i + "条：模块 mod-" + (i % 13) + " 延迟 " + i + " ms",
    kind: "fact", trust: "stated", scope: "global", tags: [tag], skipDedup: true,
  });
}
console.log(tag + " 写完 " + count + " 条");