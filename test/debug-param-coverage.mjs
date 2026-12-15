import { createHarness } from "./harness.mjs";

const h = await createHarness({ dataDir: undefined, recall: { minCoverage: 0 } });
try {
  const bad = [];
  for (const t of h.toolDefs) {
    const props = Object.keys(t.parameters?.properties ?? {});
    const src = String(t.execute);
    for (const p of props) {
      // 参数名在 execute 源码里出现吗（含 args.xxx / args?.xxx）
      const re = new RegExp("args\\??\\." + p + "\\b|\\[\"" + p + "\"\\]|\\b" + p + "\\b");
      if (!re.test(src)) bad.push({ tool: t.name, param: p });
    }
  }
  console.log("工具数: " + h.toolDefs.length);
  console.log("总参数数: " + h.toolDefs.reduce((a, t) => a + Object.keys(t.parameters?.properties ?? {}).length, 0));
  console.log("\nschema 声明但 execute 里没引用的参数: " + bad.length);
  bad.forEach((b) => console.log("  · " + b.tool + " → " + b.param));
} finally { await h.close(); }