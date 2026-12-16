/*
 * 中文思考判据与闸门的用例集（2026-12-13）。
 *
 * 为什么值得固化成用例：这套判据是从 dsh-zh-thinking 移植的，
 * 而它的每一条阈值都是在 19360 条真实 reasoning 上标定出来的 ——
 * 移植时最容易犯的错不是逻辑写错，是「顺手调一个数字让它看起来更聪明」。
 * 用例锁住这些行为，改阈值就会红。
 *
 * 判据本身是「该判的别漏、不该判的别误杀」，所以 expect=latin 与 expect=cjk 同等重要。
 */
import assert from "node:assert/strict";
import test from "node:test";
import { classifyHead, fullStats, fullVerdict, analyze, stripNoise, explain, headCode } from "../lib/core/zh.js";
import { makeZhHandler, ZH_SKIP, ZH_REMINDER_TEXT, retryHint, probeStream, judgeReasoning, judgeReasoningDetail, tailIsEnglish, purposeFromOptions } from "../lib/zh-gate.js";
import { DEFAULT_CONFIG, normalizeConfig } from "../lib/core/config.js";
import { createZhMonitor } from "../lib/core/zh-monitor.js";

/* ---------------- 判据 ---------------- */

test("中文思考开头的 head 判定是 cjk", function () {
  assert.equal(classifyHead("我先看一下这个文件的结构，再决定改哪里。"), "cjk");
  assert.equal(classifyHead("现在检查端口占用情况。"), "cjk");
});

test("英文思考开头的 head 判定是 latin", function () {
  const text = "Let me look at the file structure first, then decide what exactly needs to change here.";
  assert.equal(classifyHead(text), "latin");
});

test("证据不够时必须是 pending，不许提前判死", function () {
  // 只有几个英文字符：既不够 minHeadEvidence，也不够 24 个字母
  assert.equal(classifyHead("ok let me"), "pending");
  assert.equal(classifyHead(""), "pending");
});

test("路径与代码块要先剥掉再判（否则中文思考会被误判成英文）", function () {
  const noisy = "work/dsh-toolbox/lib/core/config.js 这个文件里加了新字段，记得同步 normalize。";
  assert.equal(classifyHead(noisy), "cjk");
  // 剥噪后路径不该剩下拉丁字母
  const cleaned = stripNoise("work/dsh-toolbox/lib/a.js");
  assert.ok(!/[A-Za-z]{2,}\//.test(cleaned), "路径没被剥干净：" + cleaned);
});

test("日文/韩文思考按非中文处理", function () {
  assert.equal(classifyHead("これはテストです。まずファイルを確認します。"), "latin");
  assert.equal(classifyHead("이것은 테스트입니다. 먼저 파일을 확인하겠습니다."), "latin");
});

test("中文思考里夹日语引用不该被误伤（kana <= han）", function () {
  assert.equal(classifyHead("这段中文里夹了一个日语词「テスト」，后面继续用中文写下去。"), "cjk");
});

test("块尾终审：汉字足够多时一律放行（护栏）", function () {
  const zh = "我先梳理一下这个问题的结构，然后逐个验证假设。".repeat(12); // 汉字远超 200
  const s = fullStats(zh);
  assert.equal(s.verdict, "release");
  assert.equal(s.code, "full-han-guard");
});

test("块尾终审：零汉字且有像样英文 → latin", function () {
  const en = "Let me trace the request path and check where the handler is registered in the plugin loader.";
  assert.equal(fullVerdict(en), "latin");
});

test("块尾终审：中文主体 + 英文引用不该被判死", function () {
  const text = "先看 buildState 这个函数，它把 store 读出来的东西拼成一个大对象。" +
    "然后 http handler 直接把这个对象序列化回去，客户端按字段名取。" +
    "所以新增字段必须三处同步：默认值、工具入口、接口出口，少一处就成半接上的状态。";
  assert.equal(fullVerdict(text), "release");
});

test("explain 给出可诊断的多行结论", function () {
  const out = explain("我先看一下结构。");
  assert.ok(out.includes("head 判定"), "缺少 head 结论");
  assert.ok(out.includes("块尾终审"), "缺少终审结论");
  assert.ok(out.includes("汉字"), "缺少计数");
});

test("headCode 与 classifyHead 的分支顺序一致", function () {
  assert.equal(headCode("我先看一下结构。"), "head-cjk");
  const en = "Let me look at the file structure first, then decide what exactly needs to change here.";
  assert.equal(headCode(en), "head-zero-han");
  assert.equal(classifyHead(en), "latin");
});

test("analyze 的计数是纯函数，不改输入", function () {
  const src = "中文 abc 123";
  const a = analyze(src);
  assert.equal(src, "中文 abc 123");
  assert.equal(a.han, 2);
  assert.ok(a.latinLetters >= 3);
});

/* ---------------- 配置 ---------------- */

test("zhThinking 的每个默认键都必须被 normalizeConfig 带出来", function () {
  const base = DEFAULT_CONFIG.zhThinking;
  const out = normalizeConfig({}).zhThinking;
  for (const k of Object.keys(base)) {
    assert.notEqual(out[k], undefined, "normalizeConfig 漏了 zhThinking." + k);
  }
});

test("冲突/越界的 zhThinking 配置会被夹到安全范围", function () {
  const out = normalizeConfig({ zhThinking: { mode: "???", maxAttempts: 99, probeChars: 1, cooldownMs: 99999999 } }).zhThinking;
  assert.equal(out.mode, "enforce", "未知 mode 应回落到 enforce");
  assert.ok(out.maxAttempts <= 4, "maxAttempts 没有上限：" + out.maxAttempts);
  assert.ok(out.probeChars >= 64, "probeChars 下限没守住：" + out.probeChars);
  assert.ok(out.cooldownMs <= 600000, "cooldownMs 上限没守住：" + out.cooldownMs);
});

/* ---------------- 闸门 ---------------- */

function it(chunks) {
  return {
    [Symbol.asyncIterator]: async function* gen() {
      for (const c of chunks) yield c;
    },
  };
}
function reason(text) { return { type: "reasoning-delta", text: text }; }
function body(text) { return { type: "text-delta", text: text }; }
function collect(stream) {
  const out = [];
  return (async function run() {
    for await (const c of stream) out.push(c);
    return out;
  })();
}
function mkState() {
  return { seen: 0, cjk: 0, latin: 0, retried: 0, monitorLatin: 0, gaveUp: 0, cooldowns: 0, cooldownSkips: 0, cooldownUntil: 0, streak: 0, streamSeen: 0, payloadKeys: null, lastAt: null };
}
const LATIN = "Let me look at the file structure first, then decide what exactly needs to change here.";
const CJK = "我先看一下这个文件的结构，再决定改哪里。";

test("闸门：enabled=false 时完全不动流", async function () {
  const state = mkState();
  const h = makeZhHandler({ getConfig: () => ({ zhThinking: { enabled: false } }), state, record: function () {}, getLlm: () => null });
  const orig = it([reason(LATIN), body("答")]);
  const out = await collect(h({}, function () { return orig; }));
  assert.equal(out.length, 2);
  assert.equal(state.seen, 0, "关掉时不该计数");
});

test("闸门：monitor 档只统计、绝不丢流", async function () {
  const state = mkState();
  const h = makeZhHandler({
    getConfig: () => ({ zhThinking: { enabled: true, mode: "monitor", maxAttempts: 2, probeChars: 256, minHan: 3 } }),
    state, record: function () {}, getLlm: () => null,
  });
  const out = await collect(h({}, function () { return it([reason(LATIN), body("答")]); }));
  assert.equal(out.length, 2, "monitor 档不许吞 chunk");
  assert.equal(out[0].text, LATIN);
  assert.equal(state.seen, 1);
  assert.equal(state.monitorLatin, 1, "monitor 档应记一次拉丁判定");
  assert.equal(state.retried, 0, "monitor 档不许重采样");
});

test("闸门：enforce 档遇到英文会丢弃并带指令重采样（首轮带每轮提醒）", async function () {
  const state = mkState();
  const calls = [];
  let n = 0;
  const llm = {
    stream: function (opts) {
      calls.push(opts);
      n += 1;
      return n === 1 ? it([reason(LATIN), body("English answer")]) : it([reason(CJK), body("中文答案")]);
    },
  };
  const h = makeZhHandler({
    getConfig: () => ({ zhThinking: { enabled: true, mode: "enforce", maxAttempts: 2, probeChars: 256, minHan: 3, cooldownAfter: 3, cooldownMs: 60000, remindEveryTurn: true } }),
    state, record: function () {}, getLlm: () => llm,
  });
  const out = await collect(h({ system: "base" }, function () { return it([reason(LATIN), body("English answer")]); }));
  assert.equal(calls.length, 2, "首轮每轮提醒 + 英文后重采样各一次，实际 " + calls.length);
  assert.ok(calls[0][ZH_SKIP] === true, "按提醒克隆的请求也要带 skip 标记防重入");
  assert.ok(JSON.stringify(calls[0].messages || []).includes("【思考语言"), "首轮必须带每轮中文提醒");
  assert.ok(calls[1][ZH_SKIP] === true, "重采样必须带 skip 标记防重入");
  assert.ok(JSON.stringify(calls[1].messages || []).includes("中文"), "重采样提示必须带中文指令");
  assert.ok(JSON.stringify(calls[1].messages || []).includes("Let me look"), "重采样提示应指名被丢弃样本");
  const texts = out.map(function (c) { return c.text; }).join("");
  assert.ok(texts.includes("中文答案"), "应交付重采样后的流：" + texts);
  assert.ok(!texts.includes("English answer"), "被丢弃的英文正文不该出现在输出里");
  assert.equal(state.retried, 1);
});

/*
 * 关键回归（2026-12-15）：宿主 0.3 的流不是「一上来就是 reasoning-delta」——
 * block-start(reasoning) 在每条思考前面。以前 probeStream 把非 reasoning-delta 的 chunk
 * 全当成「可见输出开始了」立刻放行，于是英文 thinking 永远检测不到（v3.86 中文思考没生效的根因）。
 */
test("宿主 chunk 协议：reasoning 前的 block-start 不许被当成可见输出", async function () {
  const state = mkState();
  const h = makeZhHandler({
    getConfig: () => ({ zhThinking: { enabled: true, mode: "monitor", maxAttempts: 2, probeChars: 256, minHan: 3 } }),
    state, record: function () {}, getLlm: () => null,
  });
  const chunks = [
    { type: "block-start", index: 0, blockType: "reasoning" },
    reason(LATIN),
    { type: "block-end", index: 0, block: { type: "reasoning", text: LATIN } },
    { type: "block-start", index: 1, blockType: "text" },
    body("English answer"),
    { type: "usage", totalTokens: 10 },
    { type: "finish", reason: { kind: "stop" } },
  ];
  const out = await collect(h({}, function () { return it(chunks); }));
  assert.equal(out.length, chunks.length, "一个 chunk 都不许丢（含 block-start/usage/finish）");
  assert.equal(out[0].type, "block-start", "输出顺序必须保持原样");
  assert.equal(state.monitorLatin, 1, "带 block-start 的英文思考必须被检出（旧实现是 0）");
  assert.equal(state.cjk, 0);
});

test("宿主 chunk 协议：block-start(reasoning) 后的中文思考判 cjk 且原样放行", async function () {
  const state = mkState();
  const h = makeZhHandler({
    getConfig: () => ({ zhThinking: { enabled: true, mode: "enforce", maxAttempts: 2, probeChars: 256, minHan: 3 } }),
    state, record: function () {}, getLlm: () => null,
  });
  const chunks = [
    { type: "block-start", index: 0, blockType: "reasoning" },
    reason("我先看一下这个文件的结构，再决定改哪里。"),
    { type: "block-end", index: 0, block: { type: "reasoning" } },
    body("答"),
  ];
  const out = await collect(h({}, function () { return it(chunks); }));
  assert.equal(out.length, 4);
  assert.equal(state.cjk, 1, "中文思考应判 cjk");
  assert.equal(state.retried, 0);
});

test("宿主 chunk 协议：带 block-start 的英文在 enforce 档会被重采样", async function () {
  const state = mkState();
  const calls = [];
  let n = 0;
  const llm = {
    stream: function (opts) {
      calls.push(opts); n += 1;
      return n === 1
        ? it([{ type: "block-start", index: 0, blockType: "reasoning" }, reason(LATIN), { type: "block-end", index: 0, block: { type: "reasoning" } }, body("English answer")])
        : it([{ type: "block-start", index: 0, blockType: "reasoning" }, reason(CJK), body("中文答案")]);
    },
  };
  const h = makeZhHandler({
    getConfig: () => ({ zhThinking: { enabled: true, mode: "enforce", maxAttempts: 2, probeChars: 256, minHan: 3, remindEveryTurn: true } }),
    state, record: function () {}, getLlm: () => llm,
  });
  const out = await collect(h({}, function () { return it([reason(LATIN)]); }));
  assert.equal(calls.length, 2, "应该重采样一次");
  const texts = out.map(function (c) { return c.text || ""; }).join("");
  assert.ok(texts.includes("中文答案"));
  assert.ok(!texts.includes("English answer"));
});

test("闸门：带上 skip 标记的请求直接放行（防自噬）", async function () {
  const state = mkState();
  const h = makeZhHandler({
    getConfig: () => ({ zhThinking: { enabled: true, mode: "enforce", maxAttempts: 2, probeChars: 256, minHan: 3 } }),
    state, record: function () {}, getLlm: () => null,
  });
  const opts = {};
  opts[ZH_SKIP] = true;
  const out = await collect(h(opts, function () { return it([reason(LATIN)]); }));
  assert.equal(out.length, 1);
  assert.equal(state.seen, 0, "带 skip 标记的调用不该计数");
});

test("闸门：拿不到 llm 服务时必须原样交付（fail-open）", async function () {
  const state = mkState();
  const h = makeZhHandler({
    getConfig: () => ({ zhThinking: { enabled: true, mode: "enforce", maxAttempts: 2, probeChars: 256, minHan: 3 } }),
    state, record: function () {}, getLlm: () => null,
  });
  const out = await collect(h({}, function () { return it([reason(LATIN), body("答")]); }));
  const texts = out.map(function (c) { return c.text || ""; }).join("");
  assert.ok(texts.includes("答"), "llm 不可用时也必须把原始流交出去");
});

test("闸门：中文思考直接放行，不重采样", async function () {
  const state = mkState();
  const h = makeZhHandler({
    getConfig: () => ({ zhThinking: { enabled: true, mode: "enforce", maxAttempts: 2, probeChars: 256, minHan: 3 } }),
    state, record: function () {}, getLlm: () => null,
  });
  const out = await collect(h({}, function () { return it([reason(CJK), body("答")]); }));
  assert.equal(state.retried, 0);
  assert.equal(state.cjk, 1);
  assert.equal(out.length, 2);
});

test("闸门：上游迭代器抛错时不许把已攒内容吞掉", async function () {
  const state = mkState();
  const h = makeZhHandler({
    getConfig: () => ({ zhThinking: { enabled: true, mode: "enforce", maxAttempts: 2, probeChars: 256, minHan: 3 } }),
    state, record: function () {}, getLlm: () => null,
  });
  const broken = {
    [Symbol.asyncIterator]: function () {
      let n = 0;
      return {
        next: async function () {
          n += 1;
          if (n === 1) return { done: false, value: reason("先") };
          throw new Error("upstream boom");
        },
      };
    },
  };
  const out = await collect(h({}, function () { return broken; }));
  assert.ok(out.length >= 1, "上游炸了也得把已缓存的 chunk 交出去");
  assert.equal(out[0].text, "先");
});

test("retryHint 指名样本，且不重复追加", function () {
  const hint = retryHint("Let me check the file.", "head");
  assert.ok(hint.includes("中文"), "指令要说明用中文");
  assert.ok(hint.includes("Let me check the file."), "指令要指名被丢弃的样本");
});
/* ---------------- 端到端：钩子挂上没、路由通不通 ---------------- */
/*
 * 这两条是"接线"类型的证据：判据与闸门的单元测试全绿，也可能因为
 * apply 里少了一行 ctx.on、或者路由没进 routes 数组而整体没生效。
 * 用 harness 起一个真 HTTP 服务跑同一条链路，才能证明"真的接上了"。
 */

const P = "/dsh-toolbox/api";

test("接线：llm/stream 已挂上，/zh/status 与 /zh/config /zh/test 都通", async function () {
  const { createHarness } = await import("./harness.mjs");
  const h = await createHarness();
  try {
    assert.ok(h.handlers.has("llm/stream"), "apply 里没有注册 llm/stream 钩子");
    const s = await h.call(P + "/zh/status");
    assert.equal(s.status, 200);
    assert.ok(s.json && s.json.config, "status 缺 config");
    assert.ok(s.json.state && s.json.thresholds, "status 缺 state 或 thresholds");

    const c = await h.call(P + "/zh/config", { method: "POST", body: { mode: "monitor", maxAttempts: 3 } });
    assert.equal(c.status, 200);
    assert.equal(c.json.config.mode, "monitor");
    assert.equal(c.json.config.maxAttempts, 3);

    const en = "Let me look at the file structure first, then decide what exactly needs to change here.";
    const t = await h.call(P + "/zh/test", { method: "POST", body: { text: en } });
    assert.equal(t.status, 200);
    assert.equal(t.json.head, "latin");
    assert.ok(String(t.json.explain).includes("head 判定"), "explain 没回来");

    // GET 打 /zh/test 要被拒（只收 POST），证明方法校验在起作用
    const bad = await h.call(P + "/zh/test");
    assert.equal(bad.status, 405);
  } finally {
    await h.close();
  }
});

test("接线：钩子走过 index.js 的包装后，计数能在 /zh/status 里读到", async function () {
  const { createHarness } = await import("./harness.mjs");
  const h = await createHarness();
  try {
    const hook = h.handlers.get("llm/stream");
    const stream = {
      [Symbol.asyncIterator]: async function* gen() {
        yield { type: "reasoning-delta", text: "我先看一下这个文件的结构，再决定改哪里。" };
        yield { type: "text-delta", text: "答" };
      },
    };
    const out = await collect(hook({}, function () { return stream; }));
    assert.ok(out.length >= 1, "钩子把流吞掉了");
    const st = (await h.call(P + "/zh/status")).json.state;
    assert.equal(st.streamSeen, 1, "streamSeen 没加 —— 说明包装没走到");
    assert.equal(st.seen, 1, "seen 没加");
    assert.equal(st.cjk, 1, "中文思考应记一次 cjk");
  } finally {
    await h.close();
  }
});

/* ---------------- 2026-12-15：整段审查（开头中文 + 后面全英文也要打回） ---------------- */

test("整段审：中文开头 + 英文结尾 → latin-tail（旧版 cjk 立刻放行的漏网形态）", function () {
  const zhHead = "我先梳理一下这个问题的结构，再看代码里是怎么接的，然后逐条验证。".repeat(6);
  const enTail =
    "Now I need to check the retry path and verify the handler registration in the loop before changing anything else. " +
    "Also the event payload looks different from what we expected, so let me trace where it is emitted and how it flows.";
  const text = zhHead + " " + enTail;
  assert.equal(classifyHead(text), "cjk", "开头确实是中文（旧逻辑到这里就放行了）");
  assert.equal(tailIsEnglish(text), true);
  assert.ok(judgeReasoning(text, { minHan: 3, probeChars: 256 }).startsWith("latin"), "整段审必须判成英文尾");
});

test("整段审：中文思考以英文代码块结尾不算英文尾（不误伤）", function () {
  const text = "我先看一下这个文件的结构，再决定改哪里。".repeat(3) +
    "\n\n就这样，最后贴一下要执行的脚本：\n\n```js\nconst fs = require('node:fs');\nconst path = require('node:path');\nconsole.log('ok');\n```\n";
  assert.equal(tailIsEnglish(text), false, "代码块结尾被剥掉后没有英文尾巴");
  assert.equal(judgeReasoning(text, { minHan: 3, probeChars: 256 }), "cjk");
});

test("整段审：probeStream 等 block-end 才判定，中文头+英文尾判 latin 系", async function () {
  const chunks = [
    { type: "block-start", index: 0, blockType: "reasoning" },
    reason("我先看一下这个文件的结构，再决定改哪里。"),
    reason(" Now I think the real problem is in the retry branch and we should check the adapter stream details."),
    { type: "block-end", index: 0, block: { type: "reasoning" } },
    body("答"),
  ];
  const iter = it(chunks)[Symbol.asyncIterator]();
  const p = await probeStream(iter, { minHan: 3, probeChars: 256 });
  assert.ok(String(p.verdict).startsWith("latin"), "应为 latin 系判定，实际 " + p.verdict);
});

test("提示词：每轮提醒 + 重采样提示要求整段中文并覆盖工具 description", function () {
  for (const text of [ZH_REMINDER_TEXT, retryHint("sample", "head")]) {
    assert.ok(text.includes("中文"));
    assert.ok(text.includes("description"), "要覆盖工具调用 description 用中文");
    assert.ok(text.includes("后面转回英文") || text.includes("后面又转回英文"), "要明确不许开头中文后面英文");
  }
});

test("静态提示词：也写明整段中文 + 工具 description 用中文", async function () {
  const { ZH_THINKING_RULES } = await import("../lib/core/zh-prompt.js");
  assert.ok(ZH_THINKING_RULES.includes("description"));
  assert.ok(ZH_THINKING_RULES.includes("整段"));
});

/* ---------------- 2026-12-15（3.89）：P0 修复回归 ---------------- */

test("probeChars 真的截窗：开头英文超窗、后面才出现汉字也必须判 latin", function () {
  const en = "Let me check whether the export list still contains the old handler before patching it. ";
  const text = en.repeat(3) + "中文中文中文中文";
  assert.equal(classifyHead(text, { probeChars: 128, minHan: 3 }), "latin");
});

test("中段判据改 englishRunScan：枚举英文标题不再被误判 latin-mid", function () {
  const filler = "我先把这一段的上下文写长一点，让中段窗口真的被扫到，然后再继续写下一段。".repeat(8);
  const list = "\n关键文献：\n1. Thinking in Mandarin: Cross-Lingual Reasoning Study (2025)\n2. Language Consistency Rewards for Reasoning Models (2025)\n3. The Token Efficiency of Chinese in LLM Reasoning (2024)\n";
  const text = filler + list + filler;
  assert.equal(judgeReasoning(text, { minHan: 3, probeChars: 256 }), "cjk");
});

test("中段判据：大段英文句子段仍会被抓（latin 系）", function () {
  const zhFiller = "我先记录一下目前的进展和下一步的计划，保证中段窗口能被扫到，这段文字要足够长。".repeat(10);
  const en = "I need to verify the handler registry and check whether the retry policy applies before making the final decision. " +
    "The current behavior looks correct but I want to confirm it with a test. ";
  const text = zhFiller + "\n" + en.repeat(3) + "\n" + zhFiller;
  assert.ok(String(judgeReasoning(text, { minHan: 3, probeChars: 256 })).startsWith("latin"), "大段英文句段应被检出");
});

test("冷却按会话分桶：A 会话进冷却不影响 B 会话", async function () {
  const state = mkState();
  let n = 0;
  const llm = { stream: function () { n += 1; return it([reason(LATIN), body("English answer")]); } };
  const cfg = { zhThinking: { enabled: true, mode: "enforce", maxAttempts: 1, probeChars: 256, minHan: 3, cooldownAfter: 1, cooldownMs: 60000, skipPurposes: [] } };
  const h = makeZhHandler({ getConfig: function () { return cfg; }, state: state, record: function () {}, getLlm: function () { return llm; } });
  await collect(h({ sessionId: "s-A" }, function () { return it([reason(LATIN), body("x")]); }));
  assert.equal(state.cooldowns, 1, "A 会话应触发一次冷却");
  const skipsBefore = state.cooldownSkips;
  await collect(h({ sessionId: "s-B" }, function () { return it([reason(LATIN), body("y")]); }));
  assert.equal(state.cooldownSkips, skipsBefore, "B 会话不该被 A 的冷却连坐");
});

test("zh-monitor：控制帧（block-start/end）不计 unknown，记 events", function () {
  const m = createZhMonitor({});
  m.onFrame({ type: "chunk", chunk: { type: "block-start", index: 0, blockType: "reasoning" } });
  m.onFrame({ type: "chunk", chunk: { type: "block-end", index: 0 } });
  m.onFrame({ type: "chunk", chunk: { type: "text-delta", text: "中文思考内容" } });
  const sn = m.snapshot();
  assert.equal(sn.frames, 3);
  assert.equal(sn.events, 2);
  assert.equal(sn.unknownChunks, 0);
  assert.equal(sn.chunks, 1);
});

test("zh-monitor：真未知形状仍然记 unknown 并留 shape 样本", function () {
  const m = createZhMonitor({});
  m.onFrame({ type: "chunk", chunk: { type: "mystery", foo: 1 } });
  const sn = m.snapshot();
  assert.equal(sn.unknownChunks, 1);
  assert.equal(sn.events, 0);
  assert.ok(sn.lastUnknownShape.includes("mystery"));
});

test("默认不追加每轮提醒（remindEveryTurn=false）：不再每轮往请求尾部塞 user 消息", async function () {
  const state = mkState();
  const calls = [];
  const llm = { stream: function (o) { calls.push(o); return it([reason(CJK), body("中文答案")]); } };
  const h = makeZhHandler({
    getConfig: () => ({ zhThinking: { enabled: true, mode: "enforce", maxAttempts: 2, probeChars: 256, minHan: 3, remindEveryTurn: false } }),
    state, record: function () {}, getLlm: () => llm,
  });
  const out = await collect(h({ system: "base" }, function () { return it([reason(CJK), body("中文答案")]); }));
  assert.equal(calls.length, 0, "默认纯中文思考不该走 llm.stream 提醒（每轮提醒是 3.90 之前的旧行为）");
  assert.ok(out.map(function (c) { return c.text || ""; }).join("").includes("中文答案"));
});

test("remindEveryTurn=true：提醒消息 source.kind=toolbox-zh 且带【思考语言", async function () {
  const state = mkState();
  const calls = [];
  const llm = { stream: function (o) { calls.push(o); return it([reason(CJK), body("中文答案")]); } };
  const h = makeZhHandler({
    getConfig: () => ({ zhThinking: { enabled: true, mode: "enforce", maxAttempts: 2, probeChars: 256, minHan: 3, remindEveryTurn: true } }),
    state, record: function () {}, getLlm: () => llm,
  });
  await collect(h({ system: "base" }, function () { return it([reason(CJK), body("中文答案")]); }));
  assert.equal(calls.length, 1);
  const msgs = calls[0].messages || [];
  const last = msgs[msgs.length - 1] || {};
  assert.equal(last.source && last.source.kind, "toolbox-zh");
  assert.ok(JSON.stringify(last).includes("【思考语言"));
});

test("zh-monitor 判定级统计：end 帧按 judge 结果计数", function () {
  const m = createZhMonitor({ judge: (x) => (/中文/.test(x) ? "cjk" : "latin"), getZhConfig: () => ({ minHan: 3, probeChars: 256 }) });
  m.onFrame({ type: "chunk", attemptId: "a1", chunk: { type: "reasoning-delta", text: "中文思考内容" } });
  m.onFrame({ type: "end", attemptId: "a1" });
  const sn = m.snapshot();
  assert.equal(sn.verdicts.cjk, 1);
  assert.equal(sn.lastVerdict, "cjk");
});

test("zh-monitor 判定级统计：没有 judge 时不计数也不报错", function () {
  const m = createZhMonitor({});
  m.onFrame({ type: "chunk", attemptId: "a1", chunk: { type: "reasoning-delta", text: "abc" } });
  m.onFrame({ type: "end", attemptId: "a1" });
  const sn = m.snapshot();
  assert.equal(Object.keys(sn.verdicts).length, 0);
  assert.equal(sn.lastVerdict, "");
});

test("probeStream：超 MAX_TEXT 时保留尾部（audit G12），英文尾不再漏判", async function () {
  const big = "中".repeat(400001);
  const tail = " I need to verify the handler registry and check whether the retry policy applies before making the final decision now.";
  const iter = it([reason(big + tail)])[Symbol.asyncIterator]();
  const p = await probeStream(iter, { minHan: 3, probeChars: 256 });
  assert.ok(String(p.verdict).startsWith("latin"), "超长 reasoning 的英文尾应被检出，实际 " + p.verdict);
  assert.ok(p.dropped > 0, "应记录被裁掉的字符数");
});

test("zh-monitor：tool-call-delta 控制帧不再算 unknown", function () {
  const m = createZhMonitor({});
  m.onFrame({ type: "chunk", chunk: { type: "tool-call-delta", argumentsDelta: "x" } });
  const sn = m.snapshot();
  assert.equal(sn.unknownChunks, 0);
  assert.equal(sn.events, 1);
});

test("zh-monitor：lastSample 不再冻结（超过 400 字后仍更新）", function () {
  const m = createZhMonitor({});
  m.onFrame({ type: "chunk", attemptId: "a1", chunk: { type: "reasoning-delta", text: "中".repeat(500) } });
  m.onFrame({ type: "chunk", attemptId: "a1", chunk: { type: "reasoning-delta", text: "abcdef" } });
  assert.ok(m.snapshot().lastSample.includes("abcdef"), "lastSample 应该反映最新内容");
});

test("zh-monitor：空 text-delta / usage 等无文本控制帧不算 unknown", function () {
  const m = createZhMonitor({});
  m.onFrame({ type: "chunk", chunk: { type: "text-delta", index: 0, text: "" } });
  m.onFrame({ type: "chunk", chunk: { type: "usage", tokens: 10 } });
  const sn = m.snapshot();
  assert.equal(sn.unknownChunks, 0);
  assert.equal(sn.events, 2);
});

test("zh-monitor：snapshot 标明 verdicts 只统计放行流（verdictsScope）", function () {
  const m = createZhMonitor({});
  assert.equal(m.snapshot().verdictsScope, "passed-only");
});

test("G4：judgeReasoningDetail 返回命中窗口（latin-mid 的 window 是中段窗口而非开头）", function () {
  const zhFiller = "我先记录一下目前的进展和下一步的计划，保证中段窗口能被扫到，这段文字要足够长。".repeat(10);
  const en = "I need to verify the handler registry and check whether the retry policy applies before making the final decision. The current behavior looks correct but I want to confirm it with a test.";
  const text = zhFiller + "\n" + en.repeat(2) + "\n" + zhFiller;
  const d = judgeReasoningDetail(text, { minHan: 3, probeChars: 256 });
  assert.equal(d.verdict, "latin-mid", "应判 latin-mid，实际 " + d.verdict);
  assert.ok(d.window.includes("handler registry"), "window 应含命中窗口的英文内容，实际：" + d.window.slice(0, 80));
  assert.equal(judgeReasoning(text, { minHan: 3, probeChars: 256 }), d.verdict, "judgeReasoning 仍返回同一 verdict");
});

test("G4：probeStream 返回 window（latin-tail 时是尾部片段）", async function () {
  const zh = "我先看一下这个文件的结构，再决定改哪里。我自己会继续检查并记录目前的情况和下一步的安排，确保前面的文字够长且是中文。".repeat(3);
  const tail = " I need to verify the handler registry and check whether the retry policy applies before making the final decision now.";
  const iter = it([reason(zh + tail)])[Symbol.asyncIterator]();
  const p = await probeStream(iter, { minHan: 3, probeChars: 256 });
  assert.equal(p.verdict, "latin-tail");
  assert.ok(p.window.includes("handler registry"), "window 应为命中尾部片段");
});

test("G9：purposeFromOptions 读显式 purpose 与 [[PURPOSE:x]] 消息标签", function () {
  assert.equal(purposeFromOptions({ purpose: "  TRANSLATE  " }), "translate");
  assert.equal(purposeFromOptions({ messages: [{ role: "user", content: [{ type: "text", text: "先做 X。[[PURPOSE:codegen]] 然后收尾" }] }] }), "codegen");
  assert.equal(purposeFromOptions({}), "");
  assert.equal(purposeFromOptions(null), "");
});

test("G9：skipPurposes 命中时按 skip 放行，不触发重采样", async function () {
  const state = mkState();
  let calls = 0;
  const llm = { stream: function () { calls += 1; return it([reason(LATIN), body("English answer")]); } };
  const cfg = { zhThinking: { enabled: true, mode: "enforce", maxAttempts: 2, probeChars: 256, minHan: 3, skipPurposes: ["codegen"], cooldownAfter: 0 } };
  const h = makeZhHandler({ getConfig: function () { return cfg; }, state: state, record: function () {}, getLlm: function () { return llm; } });
  const opts = { messages: [{ role: "user", content: [{ type: "text", text: "帮我看代码。[[PURPOSE:codegen]]" }] }] };
  const out = await collect(h(opts, function () { return it([reason(LATIN), body("x")]); }));
  assert.equal(calls, 0, "skipPurposes 命中时不应调用 llm.stream 重采样");
  assert.ok(out.length >= 1, "应原样放行下游流");
});
