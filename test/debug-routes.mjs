import { createHarness } from "./harness.mjs";

const h = await createHarness({});
try {
  for (const p of ["/sessions", "/history?mode=index", "/history?mode=tree", "/memories?limit=3"]) {
    const r = await h.call("/dsh-toolbox/api" + p);
    let body = r.text.slice(0, 300);
    try {
      const j = JSON.parse(r.text);
      body = JSON.stringify(j).slice(0, 320);
    } catch (e) { body = "(非 JSON) " + body; }
    console.log(p.padEnd(26) + " → " + r.status + "  " + body);
  }
} finally {
  await h.close();
}