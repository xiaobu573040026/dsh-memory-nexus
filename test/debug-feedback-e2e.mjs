import { createHarness } from "./harness.mjs";

const h = await createHarness({ recall: { minCoverage: 0, vectorEnabled: false } });
try {
  const rem = h.toolDefs.find((t) => t.name === "toolbox_remember");
  const fb = h.toolDefs.find((t) => t.name === "toolbox_feedback");
  const rc = h.toolDefs.find((t) => t.name === "toolbox_recall");

  // 两条极相似的记忆（同一主题，措辞接近）
  const a = await rem.execute({ text: "部署流程要跑数据库迁移然后再启动服务", kind: "procedure", scope: "global" }, {});
  const b = await rem.execute({ text: "部署流程要跑数据库迁移然后重启容器", kind: "procedure", scope: "global" }, {});
  const idA = String(String(a).match(/m-[0-9a-f]{10}/)?.[0] ?? "");
  const idB = String(String(b).match(/m-[0-9a-f]{10}/)?.[0] ?? "");
  console.log("两条：" + idA + " / " + idB);

  // 初始排序
  const r0 = await rc.execute({ query: "部署流程", limit: 5 }, {});
  const order0 = String(r0).match(/m-[0-9a-f]{10}/g) ?? [];
  console.log("\n反馈前 recall 顺序: " + order0.slice(0, 3).join(" > "));

  // 给 B 打 5 次「没用」
  for (let i = 0; i < 5; i += 1) {
    await fb.execute({ id: idB, useful: false, why: "重启容器会打断正在跑的任务" }, {});
  }
  // 给 A 打 5 次「有用」
  for (let i = 0; i < 5; i += 1) {
    await fb.execute({ id: idA, useful: true, why: "迁移后启动服务是对的" }, {});
  }

  const r1 = await rc.execute({ query: "部署流程", limit: 5 }, {});
  const order1 = String(r1).match(/m-[0-9a-f]{10}/g) ?? [];
  console.log("反馈后 recall 顺序: " + order1.slice(0, 3).join(" > "));

  // 直接看 salience
  const st = h.call ? null : null;
  const fbOut = await fb.execute({ id: idB, useful: false, why: "再降一次" }, {});
  console.log("\n最后一次反馈输出：\n" + String(fbOut).slice(0, 400));

  console.log("\n顺序变了吗: " + (order0[0] !== order1[0] ? "是 ✓" : "否（可能两次都排在前面，需看具体分值）"));
} finally {
  await h.close();
}