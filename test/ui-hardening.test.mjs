/* 全方位审查：数据已算出但 UI 未接上的一组强化（v1.34.0）。 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
const root = path.resolve(new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));

test("/state：记忆映射带来源三字段（对齐 /memories，内嵌面板可见）", async function () {
  const { createHarness } = await import("./harness.mjs");
  const h = await createHarness({});
  try {
    const P = "/dsh-toolbox/api";
    const s = await h.call(P + "/memory", { method: "POST", body: { action: "save", text: "来源可见性审计样本", kind: "fact", trust: "verified", evidence: ["a"] } });
    assert.ok(s.json && s.json.ok);
    const r = await h.call(P + "/state");
    const hit = (r.json.memories || []).find((m) => m.text === "来源可见性审计样本");
    assert.ok(hit, "state 应包含该记忆");
    assert.ok("origin" in hit, "state.memories 应带 origin");
    assert.ok("sourceSummary" in hit, "state.memories 应带 sourceSummary");
    assert.ok("salienceSource" in hit, "state.memories 应带 salienceSource");
  } finally { await h.close(); }
});

test("/state：metrics.total 存在（概览 KPI 不再封顶 40）", async function () {
  const { createHarness } = await import("./harness.mjs");
  const h = await createHarness({});
  try {
    const r = await h.call("/dsh-toolbox/api/state");
    assert.ok(r.json.metrics && typeof r.json.metrics.total === "number", "state.metrics.total 应为数字");
  } finally { await h.close(); }
});

test("破甲页渲染真实能力档位 armorCapability（半死功能接线）", function () {
  const src = fs.readFileSync(path.join(root, "lib", "client", "11-page-settings.js"), "utf8");
  assert.ok(/armorCapability/.test(src), "PageArmor 应读 d.armorCapability");
  assert.ok(/\.tiers/.test(src), "应渲染 tiers 档位表");
});

test("refresh 绕过 4s 缓存（开关保存后不回弹）", function () {
  const src = fs.readFileSync(path.join(root, "lib", "client", "03-fetch.js"), "utf8");
  const m = /var refresh = useCallback\(function \(\) \{([\s\S]{0,200}?)\}\);/.exec(src);
  assert.ok(m, "应找到 refresh 定义");
  assert.ok(/SHARED\.at\s*=\s*0/.test(m[1]), "refresh 应使缓存失效，而不是只 setTick");
});

test("概览 KPI 读 metrics.total（不被 recent limit=40 封顶）", function () {
  const src = fs.readFileSync(path.join(root, "lib", "client", "05-page-overview.js"), "utf8");
  assert.ok(/metrics\.total/.test(src), "概览 KPI 应优先读 metrics.total");
});

test("破甲政策段展开读 /armor/policy 真实内容（不再是占位文本）", function () {
  const src = fs.readFileSync(path.join(root, "lib", "client", "11-page-settings.js"), "utf8");
  assert.ok(/\/armor\/policy/.test(src), "PageArmor 应请求 /armor/policy");
  assert.ok(!/此处只显示字节数/.test(src), "占位文本应移除");
});

test("记忆页内嵌入口：导出 JSON 与矛盾检查（内核路由已存在）", function () {
  const src = fs.readFileSync(path.join(root, "lib", "client", "07-page-memories.js"), "utf8");
  assert.ok(/\/export\?format=json/.test(src), "应有导出 JSON 入口");
  assert.ok(/\/conflicts/.test(src), "应有矛盾检查入口");
});

test("治理审计可展开全量（state 提供 200 行、UI 支持展开）", function () {
  const state = fs.readFileSync(path.join(root, "lib", "core", "state.js"), "utf8");
  const row = state.split("\n").find(function (l) { return /audit: readAudit/.test(l); }) || "";
  assert.ok(/limit:\s*(?:2\d\d|[3-9]\d\d|\d{4,})/.test(row), "state 审计输出应 >=200 行，当前: " + row.trim());
  const gov = fs.readFileSync(path.join(root, "lib", "client", "10-page-governance.js"), "utf8");
  assert.ok(/展开全部|收起/.test(gov), "治理页应有展开/收起全量按钮");
});

test("图谱选中节点可下钻邻居（本地从 edges 计算，无新路由）", function () {
  const src = fs.readFileSync(path.join(root, "lib", "client", "08-page-graph.js"), "utf8");
  assert.ok(/邻居下钻|查看邻居|neighborsOf/.test(src), "选中卡片应有邻居下钻入口");
});

test("破甲统计露出排障字段（errors/lastError/guardSynthesized 等）", function () {
  const src = fs.readFileSync(path.join(root, "lib", "client", "11-page-settings.js"), "utf8");
  ["errors", "lastError", "guardSynthesized", "guardEmptyError", "guardSalvaged"].forEach(function (k) {
    assert.ok(new RegExp("stats\\." + k).test(src), "破甲页应显示 stats." + k);
  });
});

test("卡片模块开关识别 {enabled:false}（与详情页读法一致）", function () {
  const src = fs.readFileSync(path.join(root, "lib", "client", "13-shell.js"), "utf8");
  const line = src.split("\n").find(function (l) { return /var on = sp\.mod/.test(l); }) || "";
  assert.ok(/\.enabled\s*!==\s*false/.test(line), "卡片 on 应识别对象型 enabled，当前: " + line.trim());
});

test("进入按钮带 aria-label（五个按钮可访问名不再相同）", function () {
  const src = fs.readFileSync(path.join(root, "lib", "client", "13-shell.js"), "utf8");
  assert.ok(/(["\'])aria-label\1\s*:\s*"进入 "/.test(src), "进入按钮应有 aria-label=进入 X");
});

test("模块页可达：工具箱首页导航挂 modules 入口", function () {
  const src = fs.readFileSync(path.join(root, "lib", "client", "13-shell.js"), "utf8");
  assert.ok(/scope === "toolbox" \? \[\s*\{[^}]*key:\s*"modules"/.test(src), "首页导航应包含 modules 入口");
});

test("从子插件返回工具箱时重置 page，避免落到设置页", function () {
  const src = fs.readFileSync(path.join(root, "lib", "client", "13-shell.js"), "utf8");
  assert.ok(/setScope\("toolbox"\);\s*setPage\("modules"\)/.test(src), "返回工具箱应同时 setPage(modules)");
});

test("记忆页支持排序（更新/显著性/使用次数/钉住）", function () {
  const src = fs.readFileSync(path.join(root, "lib", "client", "07-page-memories.js"), "utf8");
  assert.ok(/排序/.test(src), "记忆页应有排序控件");
  assert.ok(/salience/.test(src) && /useCount/.test(src), "排序应覆盖显著性与使用次数");
});

test("perf.enabled=false 时隐藏性能页导航（配置语义对齐）", function () {
  const src = fs.readFileSync(path.join(root, "lib", "client", "13-shell.js"), "utf8");
  assert.ok(/perf\.enabled\s*===\s*false/.test(src), "导航应读 config.perf.enabled");
});

test("洞察每日折叠数来自审计行（不再恒 0）", function () {
  const state = fs.readFileSync(path.join(root, "lib", "core", "state.js"), "utf8");
  assert.ok(/dailyFoldCounts|foldRows\.reduce/.test(state) && /\.folds\s*=/.test(state), "state 应从 foldRows 聚合每日 folds 并覆盖 daily");
});

test("状态带 zh/armor 读模块总开关（与 capabilities 判定一致）", function () {
  const src = fs.readFileSync(path.join(root, "lib", "client", "14-conv-tabs.js"), "utf8");
  assert.ok(/cfg\.modules\s*&&\s*cfg\.modules\[id\]/.test(src) && /modOn\("armor"/.test(src) && /modOn\("zh"/.test(src), "状态带应读 modules 总开关");
  assert.ok(/typeof\s+\w+\s*===\s*"object"/.test(src), "应识别对象型 {enabled:false}");
});

test("头部 pill 破甲开关读模块总开关（与状态带一致）", function () {
  const src = fs.readFileSync(path.join(root, "lib", "client", "16-header-pill.js"), "utf8");
  assert.ok(/cfg\.modules\s*&&\s*cfg\.modules\[id\]/.test(src) && /modOn\("armor"/.test(src), "头部 pill 应读 modules 总开关");
});

test("装饰字形带 aria-hidden（屏幕阅读器不读图标噪音）", function () {
  const src = fs.readFileSync(path.join(root, "lib", "client", "13-shell.js"), "utf8");
  const navSpan = src.split("\n").find(function (l) { return /h\("span", \{ style: S\.navIcon/.test(l); }) || "";
  assert.ok(/aria-hidden/.test(navSpan), "导航图标 span 应 aria-hidden，当前: " + navSpan.trim());
  const brandSpan = src.split("\n").find(function (l) { return /h\("span", \{ style: S\.brandMark/.test(l); }) || "";
  assert.ok(/aria-hidden/.test(brandSpan), "品牌字形 span 应 aria-hidden");
});

test("概览页显示最近事件时间（overview.lastEventAt 已算未接）", function () {
  const src = fs.readFileSync(path.join(root, "lib", "client", "05-page-overview.js"), "utf8");
  assert.ok(/lastEventAt/.test(src), "概览页应读 overview.lastEventAt");
});

test("洞察页显示折叠来源分布（metrics.by 已算未接）", function () {
  const src = fs.readFileSync(path.join(root, "lib", "client", "09-page-insight.js"), "utf8");
  assert.ok(/m\.by\b/.test(src), "洞察页应读 metrics.by");
});

test("破甲政策段显示真实注入字节与层（injectedBytes/injectedLayers 已返回未接）", function () {
  const src = fs.readFileSync(path.join(root, "lib", "client", "11-page-settings.js"), "utf8");
  assert.ok(/injectedBytes/.test(src), "政策段应显示 injectedBytes");
  assert.ok(/injectedLayers/.test(src), "政策段应显示 injectedLayers");
});

test("矛盾检查显示扫描条数与比较对数（/conflicts 已返回 scanned/comparisons）", function () {
  const src = fs.readFileSync(path.join(root, "lib", "client", "07-page-memories.js"), "utf8");
  assert.ok(/conflicts\.scanned/.test(src), "矛盾检查应显示 scanned");
  assert.ok(/conflicts\.comparisons/.test(src), "矛盾检查应显示 comparisons");
});

test("工具箱卡片状态反映熔断（capabilities.breaker 已算未接）", function () {
  const src = fs.readFileSync(path.join(root, "lib", "client", "13-shell.js"), "utf8");
  assert.ok(/breaker/.test(src), "13-shell 卡片应读 capabilities.breaker");
  assert.ok(/已熔断/.test(src), "卡片状态应能显示已熔断");
});
