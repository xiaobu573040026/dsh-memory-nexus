import { createHarness } from "./harness.mjs";

const h = await createHarness({});
try {
  const keys = Object.keys(h);
  console.log("harness keys:", keys.join(", "));
  const userMsg = (text) => ({ role: "user", content: [{ type: "text", text }] });
  const decision = { kind: "enter", messages: [userMsg("明哥的机器上这个插件现在怎么用？帮我看看记忆里有什么")] };
  const out = await h.preStep({ turn: { id: "t1" }, step: 1 }, decision);
  console.log("out.kind =", out.kind, "| messages =", (out.messages || []).length);
  for (const m of out.messages || []) console.log("  role=" + m.role + " | source=" + JSON.stringify(m.source || null).slice(0, 70));
  console.log("日志:", h.logs.slice(-6).join(" | ") || "(无)");
  // 调 scan 看库
  const scan = h.toolDefs.find((t) => t.name === "toolbox_scan_memories");
  if (scan) {
    const res = await scan.execute({ limit: 8 }, {});
    console.log("scan 结果:", String(res).slice(0, 400));
  }
} finally {
  await h.close();
}