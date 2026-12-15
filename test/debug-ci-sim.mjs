import { createHarness } from "./harness.mjs";

// 模拟 CI：无网关 → 向量关掉
const h = await createHarness({ dataDir: undefined, recall: { minCoverage: 0, vectorEnabled: false } });
try {
  const { call, preStep } = h;
  const a = await call("/dsh-toolbox/api/memory", { method: "POST", body: { action: "save", text: "明哥的机器上装了 dsh-toolbox 插件", kind: "fact" } });
  const b = await call("/dsh-toolbox/api/memory", { method: "POST", body: { action: "save", text: "插件的记忆库在 ~/.dsh/omnimem/toolbox 目录", kind: "fact" } });
  console.log("建了两条：" + (a.json.ok && b.json.ok));
  const decision = { kind: "enter", messages: [{ role: "user", content: [{ type: "text", text: "明哥的机器上这个插件现在怎么用？帮我看看记忆里有什么" }] }] };
  const out = await preStep({ turn: { id: "t1" }, step: 1 }, decision);
  console.log("messages 长度: " + out.messages.length + "（期望 2）");
  if (out.messages.length > 1) {
    const txt = out.messages[1].content[0].text;
    console.log("注入 " + txt.length + " 字，含DSH 插件工具箱: " + txt.includes("DSH 插件工具箱"));
  }
} finally { await h.close(); }