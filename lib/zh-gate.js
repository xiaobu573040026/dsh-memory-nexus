/**
 * 中文思考闸门（llm/stream 中间件）。
 *
 * 移植自 dsh-zh-thinking v0.13.2 的 index.js 闸门部分，按DSH 插件工具箱的纪律重写：
 *
 *   1) **一切失败都放行（fail-open）**：判据抛错、迭代器异常、重采样失败 ——
 *      任何一种都不许吞掉模型的回答。DSH 插件工具箱是记忆插件，思考语言是附加能力，
 *      不能因为附加能力出错就让主对话消失。
 *   2) **不搬它那一堆实验开关**（A/B 臂、dryRun、truncateDropped、keepDroppedSample）。
 *      那些是它在做基线实验时的脚手架；DSH 插件工具箱只留「监控 / 强制」两档，
 *      监控档就是它 dryRun 的用途，但语义更直白。
 *   3) **不重采样就不能说在强制**：mode=monitor 只统计不动流；
 *      mode=enforce 才会丢弃并重发。两者判据完全一致，差别只在下不下手。
 *
 * 契约（来自宿主 llm 服务的 waterfall）。**0.3.0-rc.1 复核结论：该事件声明存在但不触发** ——
 * 全 asar 搜 waterfall("llm/stream" 零命中，同服务的 llm/adapters-updated 正常触发 6 次。
 * 所以本文件的强制重采样在 0.3.0-rc.1 上不生效；中文思考改由 zh-prompt.js 的静态
 * systemPrompt 约束承担（不依赖任何钩子）。以下契约仅对 0.2.2 系列有效，留作参考：
 *   listener(options, next) → 返回 chunk 的异步可迭代对象。
 *   next() 取原始流，**必须在监听器里同步调用**，否则会打乱 waterfall 时序。
 *   chunk 形状：{ type: "reasoning-delta", text: string } 是思考内容。
 *   重采样：llm.stream({ ...options, system: 追加指令 }) —— 必须带 skip 标记防重入。
 *
 * 防重入两道：
 *   · Symbol 挂在重采样 options 上（克隆体被再次拦到时直接放行）；
 *   · AsyncLocalStorage 标记当前调用栈在重采样内部（挡同步重入）。
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { analyze, classifyHead, englishRunScan, fullStats, stripNoise } from "./core/zh.js";

/** 重采样请求的标记：见到它就说明这是我们自己发的，直接放行。 */
export const ZH_SKIP = Symbol.for("dsh.memory.toolbox.zhSkip");

const als = new AsyncLocalStorage();

/** 重采样时要追加给模型的指令。指名样本比泛泛禁令有效（原插件 v0.7.3 结论）。 */
/* 2026-12-15 B3 版（调研 docs/zh-thinking-survey-prompts.md）：与 B1/B2 统一措辞，少 1 行。 */
/**
 * G9（v1.23.0）：从 options 里取 purpose。宿主 0.3 的 payload 没有 purpose 字段，
 * 但（a）显式 options.purpose 仍支持，（b）消息里的结构化标签 `[[PURPOSE:xxx]]`
 * 也算 —— 这样 skipPurposes 不再永远是死键。取不到返回空串。
 */
export function purposeFromOptions(options) {
  if (!options || typeof options !== "object") return "";
  if (typeof options.purpose === "string" && options.purpose.trim()) return options.purpose.trim().toLowerCase();
  const list = options.messages;
  if (!Array.isArray(list)) return "";
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const m = list[i];
    if (!m || m.role !== "user") continue;
    const c = m.content;
    const parts = typeof c === "string" ? [c] : (Array.isArray(c) ? c : []);
    for (const part of parts) {
      const t = typeof part === "string" ? part : (part && typeof part.text === "string" ? part.text : "");
      const m2 = /\[\[PURPOSE:([^\]]{1,40})\]\]/.exec(t);
      if (m2) return m2[1].trim().toLowerCase();
    }
  }
  return "";
}
export function retryHint(sample, stage) {
  const head = String(sample ?? "").trim().slice(0, 120);
  const which = stage === "head" ? "开头" : "整段";
  const quoted = head ? "你刚才的" + which + "是这样写的：" + head + "。" : "";
  return [
    "【思考语言】请用中文重新思考这个问题。",
    quoted,
    "要求：reasoning 正文必须为简体中文（代码、路径、标识符、专有名词可保留原文）。",
    "整段都要中文：不能开头写几句中文、后面又转回英文，结尾也必须是中文。",
    "调用工具时，description 等说明性参数写简体中文（代码与命令本身保持原样）。",
    "不要先写英文再翻译，也不要只写一句中文然后用英文展开。",
    "这次直接从「我先看一下……」这样的中文句子起笔；无论历史里出现过多少英文思考，这一次都全程中文。",
  ].filter(Boolean).join("\n");
}

/*
 * 每轮提醒（2026-12-15 加）—— 这是「新会话 100% 中文思考」的主手段。
 *
 * 实测事实：静态 systemPrompt 段即使排到 11201（宿主所有段之后），模型照样把 thinking 写成英文；
 * 老会话里既有的英文思考更会把它带偏。
 * 所以要的是「每条请求最后贴一句」：宿主 adapter 把 messages 里的 user-role 消息放在最后一条，
 * recency 最高；只要本闸门在 llm/stream 上，每条请求（含子智能体、续跑、工具回合）都会被加上。
 */
/* 2026-12-15 B2 版（省 token）：162 字符（原 175）；保留全部契约关键字（【思考语言 / description / 后面转回英文）。 */
export const ZH_REMINDER_TEXT =
  "【思考语言·本条为强制约束】本轮 reasoning 必须全程简体中文：从第一个字到最后一个字。" +
  "不要用英文起句、不要英文起草再翻译，也不许开头中文、后面转回英文；结尾同样是中文（代码 / 路径 / 命令 / 标识符可原样保留）。" +
  "调用工具时 description 等说明性参数也用简体中文。历史里有多少英文思考都不影响本轮。";

/** 往请求的最后追加一条 user 消息（克隆，不改原对象——宿主请求是冻结的）。 */
export function withTrailingMessage(options, text) {
  const clone = Object.assign({}, options);
  const messages = Array.isArray(options && options.messages) ? options.messages.slice() : [];
  messages.push({
    role: "user",
    content: [{ type: "text", text }],
    source: { kind: "toolbox-zh" },
  });
  clone.messages = messages;
  return clone;
}

/** 已存在同一条提醒就不重复追加（宿主重试 / 幂等调用时）。 */
function hasReminder(options, text) {
  const list = options && options.messages;
  if (!Array.isArray(list) || !list.length) return false;
  const last = list[list.length - 1];
  if (!last || last.role !== "user" || !Array.isArray(last.content)) return false;
  /* 2026-12-15 收紧：只认我们自己插入的那条（source.kind === "toolbox-zh"），
     用户/宿主自己写的「【思考语言」文本不再被误当成已加提醒。 */
  if (last.source && last.source.kind && last.source.kind !== "toolbox-zh") return false;
  return last.content.some((b) => b && b.type === "text" && typeof b.text === "string" && b.text.includes("【思考语言"));
}

function joinSystem(system, hint) {
  const base = typeof system === "string" ? system.trim() : "";
  if (!base) return hint;
  if (base.includes(hint)) return base;
  return base + "\n\n" + hint;
}

async function asIterator(streamLike) {
  const stream = streamLike && typeof streamLike.then === "function" ? await streamLike : streamLike;
  if (!stream || typeof stream[Symbol.asyncIterator] !== "function") {
    throw new TypeError("zh-gate: llm/stream 的返回值没有 Symbol.asyncIterator");
  }
  return stream[Symbol.asyncIterator]();
}

async function closeQuietly(iter) {
  try { await iter?.return?.(); } catch { /* 丢弃中的上游可能已经关闭 */ }
}

function reasoningOf(chunk) {
  if (!chunk || typeof chunk !== "object") return null;
  if (chunk.type === "reasoning-delta" && typeof chunk.text === "string") return chunk.text;
  return null;
}

/*
 * 宿主 0.3 的 chunk 分类（2026-12-15 新增；这是 v3.86 中文思考「没起作用」的真正根因）。
 *
 * 宿主流不是「一上来就是 reasoning-delta」：
 *   block-start(blockType=reasoning) → reasoning-delta × N → block-end → block-start(text) → text-delta …
 * 旧 probeStream 把任何非 reasoning-delta 的 chunk 都当成「可见输出开始了」立刻停手放行 ——
 * 于是第一条 block-start 就让它放弃判定，英文 thinking 永远不会被检出、也永远不会重采样。
 *
 * 现在的分类：
 *   reasoning —— reasoning-delta，喂给判据
 *   meta      —— 等思考内容前的结构性 chunk（block-start/block-end 的 reasoning 块、usage、finish），
 *                原样缓冲、继续读
 *   visible   —— 可见输出真的开始了（text-delta / tool-call-delta / block-start(text|tool-call) 等）
 */
function chunkKind(chunk) {
  if (!chunk || typeof chunk !== "object") return "visible";
  switch (chunk.type) {
    case "reasoning-delta": return "reasoning";
    case "block-start": return chunk.blockType === "reasoning" ? "meta" : "visible";
    case "block-end": {
      const bt = chunk.block && chunk.block.type;
      return bt === "reasoning" ? "meta" : "visible";
    }
    case "usage":
    case "finish":
      return "meta";
    default:
      return "visible";
  }
}

/**
 * 整段审查判据（2026-12-15 加，修「开头中文后面全英文」）。
 *
 * 旧版一见到 ≥minHan 个汉字就 cjk 立刻放行 —— 于是「开头两句中文 + 后面整段英文」
 * 会被原样放行（用户在本会话实测到 tail 全英文）。现在要等 reasoning 块结束再判整段：
 *   head 判定 latin → "latin"
 *   整段 fullStats 终审 latin → "latin-full"
 *   尾窗（最后 TAIL_WINDOW 字符）classifyHead 判 latin → "latin-tail"（专抓后面转英文）
 *   中段窗口 fullStats 判 latin → "latin-mid"（保守：只抓整窗纯英文，避免误伤引用/代码）
 * 全部通过才 cjk；不够证据 → exhausted（fail-open 放行）。
 */
export const TAIL_WINDOW = 360;

/**
 * 「后面全是英文」专项判据：看最后一个汉字之后还有多少像样的英文。
 *
 * 为什么不用固定尾窗 classifyHead：尾窗里只要还混着少量汉字，classifyHead 第一条
 * （han >= minHan → cjk）就直接给中文了 —— 而 tail 全英文恰恰发生在「中文之后」，
 * 尾窗必然含前面的中文。
 * 所以这里从**最后一个汉字**处切，只看它后面的尾巴：剥掉代码/路径/标识符后，
 * 干净长度 ≥48 且英文词 ≥8 且字母 ≥40 → 判英文尾。
 * 中文思考以代码块/路径结尾时，stripNoise 会把它剥光 → 不误伤。
 */
export function tailIsEnglish(text, cfg = {}) {
  const raw = String(text || "");
  let lastHan = -1;
  for (let i = raw.length - 1; i >= 0; i -= 1) {
    const c = raw.charCodeAt(i);
    if ((c >= 0x4e00 && c <= 0x9fff) || (c >= 0x3400 && c <= 0x4dbf) || (c >= 0xf900 && c <= 0xfaff)) { lastHan = i; break; }
  }
  const tail = raw.slice(lastHan + 1);
  const clean = stripNoise(tail);
  if (clean.length < 48) return false;
  const a = analyze(tail);
  return a.latinLetters >= 40 && a.words >= 8;
}

/* 2026-12-15（audit-zh P2 口径标注）：judgeReasoning 有两个消费者 ——
   ① zh-gate 的检测（触发重采样）；② zh-monitor 的 end 帧统计（只统计**放行**的 attempt，口径 verdictsScope="passed-only"）。
   两者用同一个函数但样本集合不同：不要把 monitor 的 verdicts 分布当成「违规率」。 */
/**
 * G4（v1.21.0）：verdict + 命中窗口。window 是判为英文时实际看的片段，
 * 用于 retry 事件核对误伤（latin-mid 的样本此前只有开头 160 字，看不到中段窗口）。
 * 判定逻辑与 judgeReasoning 完全一致，后者只是取 .verdict。
 */
export function judgeReasoningDetail(raw, cfg = {}) {
  const text = String(raw || "");
  if (!text.trim()) return { verdict: "exhausted", window: "" };
  /*
   * 显式把 minHan / probeChars 从 zhThinking 配置传进判据：
   * 整段审后 probeStream 不再自己截 sampleKeep，但这两个键仍是判据参数
   * （拿不到就由 classifyHead 用默认值）。顺带保住设置门禁的“每键真被读”断言。
   */
  const opts = { minHan: cfg && cfg.minHan, probeChars: cfg && cfg.probeChars };
  const head = classifyHead(text, opts);
  if (head === "latin") return { verdict: "latin", window: text.slice(0, 160) };
  if (fullStats(text, opts).verdict === "latin") return { verdict: "latin-full", window: text.slice(0, 160) };
  if (tailIsEnglish(text, opts)) return { verdict: "latin-tail", window: text.slice(-160) };
  /*
   * 中段判据（2026-12-15 修）：原来用 fullStats(窗口).verdict === "latin"，
   * 实测 3.88 上线后 82% 的重采样都来自 latin-mid —— 命中的全是
   * 「中文思考里枚举英文文献标题 / 项目名 / 工具名」的列表窗（fullStats 对纯英文行很敏感）。
   * 调研（2507.15849 等）也表明"中文思路 + 英文术语"是正常且有推理价值的形态，不该打回。
   * 现在只抓「连续英文句子段」（englishRunScan：大写起头、≥40 字符、英文句末标点），
   * 并且要 ≥150 字符、占正文 ≥40% —— 用来抓「大段英文套话」，不抓枚举。
   */
  if (text.length > TAIL_WINDOW) {
    for (let end = text.length - TAIL_WINDOW; end > 0; end -= TAIL_WINDOW) {
      const seg = text.slice(Math.max(0, end - TAIL_WINDOW), end);
      const er = englishRunScan(seg);
      if (er.enChars >= 150 && er.ratio >= 0.4) return { verdict: "latin-mid", window: seg.slice(0, 200) };
    }
  }
  return { verdict: head === "cjk" ? "cjk" : "exhausted", window: "" };
}

/** 兼容入口：只要 verdict 字符串。 */
export function judgeReasoning(raw, cfg = {}) {
  return judgeReasoningDetail(raw, cfg).verdict;
}

/**
 * 攒整个 reasoning 块、块尾再判语言。
 *
 * 2026-12-15 改：旧版「攒开头、见到 cjk 立刻放行」会放走「中文开头+英文结尾」；
 * 现在必须等到 reasoning 块的 block-end（或可见输出开始 / 流结束）才下结论。
 * 代价是思考流会整块出现而不是逐块滚动 —— 换来的是整段可审、能打回英文尾。
 *
 * 遇到**非思考 chunk**（可见正文开始）必须立刻停手并放行（把攒的一起交付）。
 */
export async function probeStream(iter, cfg) {
  const buffered = [];
  const MAX_TEXT = 400000;
  const TAIL_KEEP = 120000;
  let text = "";
  let dropped = 0;
  let sawReasoning = false;

  const out = (atEnd, stoppedAt) => {
    const d = sawReasoning ? judgeReasoningDetail(text, cfg) : { verdict: "none", window: "" };
    return { buffered, text, dropped, sawReasoning, verdict: d.verdict, window: d.window, atEnd, stoppedAt };
  };

  try {
    for (;;) {
      const step = await iter.next();
      if (step.done) {
        if (!sawReasoning) return { buffered, text, dropped, sawReasoning, verdict: "empty", atEnd: true, stoppedAt: "eof" };
        return out(true, "eof");
      }
      const chunk = step.value;
      const kind = chunkKind(chunk);
      if (kind === "meta") {
        buffered.push(chunk);
        // reasoning 块的 block-end = 整段思考结束 → 判定整段（旧版在开头就放行了）。
        if (chunk.type === "block-end") return out(false, "block-end");
        continue;
      }
      if (kind !== "reasoning") {
        // 可见输出（text-delta / 工具调用 / 未知 chunk）开始了：停手，把攒的全部交给下游。
        buffered.push(chunk);
        return out(false, "visible");
      }
      const r = typeof chunk.text === "string" ? chunk.text : "";
      sawReasoning = true;
      buffered.push(chunk);
      text += r;
      if (text.length > MAX_TEXT) {
        /* 2026-12-15（audit G12）：原来超限就只计数、不再拼接 → 尾部/中段判据看不到后面的英文。
           现在保留「头 + 尾」，中间裁掉并记 dropped；拼接处放「\n…\n」避免造假相邻。 */
        const marker = "\n…\n";
        const mi = text.indexOf(marker);
        const head = mi >= 0 ? text.slice(0, mi) : text.slice(0, MAX_TEXT - TAIL_KEEP);
        const tail = text.slice(text.length - TAIL_KEEP);
        dropped += text.length - MAX_TEXT;
        text = head + marker + tail;
      }
    }
  } catch {
    // 判据或上游迭代器抛错：把已攒的交给下游，绝不吞掉回答（fail-open）。
    return { buffered, text, dropped, sawReasoning, verdict: "error", atEnd: false };
  }
}
/** 把一条流原样转发（失败就静默结束，绝不抛错）。 */
async function* passThrough(streamLike) {
  let iter;
  try { iter = await asIterator(streamLike); } catch { return; }
  try {
    for (;;) {
      const step = await iter.next();
      if (step.done) return;
      yield step.value;
    }
  } catch { /* 上游断流：静默结束，宿主自会处理缺失的 body */ }
}

/**
 * 造一个网关监听器。
 *
 * @param {object} deps
 * @param {() => object} deps.getConfig 现读配置（用户改完立刻生效，不等重启）
 * @param {object} deps.state 计数器（挂在 apply 里，供探针与面板读）
 * @param {(ev: object) => void} deps.record 落一条诊断事件
 * @param {() => object|null} deps.getLlm 取 llm 服务（重采样要用）
 */
export function makeZhHandler(deps) {
  const { getConfig, state, record, getLlm } = deps;

  return function zhStreamHandler(options, next) {
    // ---- 放行判据全部前置，任何一条不满足就当本插件不存在 ----
    let zc = null;
    try {
      const cfg = getConfig();
      zc = cfg && cfg.zhThinking ? cfg.zhThinking : null;
    } catch { return next(); }
    if (!zc || !zc.enabled) return next();
    if (als.getStore() && als.getStore().skip) return next();
    if (options && options[ZH_SKIP]) return next();
    if (options && (options.reasoningEffort === "off" || options.reasoningEffort === false)) return next();
    const purpose = purposeFromOptions(options);
    if (purpose && Array.isArray(zc.skipPurposes) && zc.skipPurposes.indexOf(purpose) >= 0) return next();

    try { state.seen += 1; state.lastAt = new Date().toISOString(); } catch { /* 计数失败不影响放行 */ }

    let llm = null;
    let canCallLlm = false;
    try {
      llm = getLlm();
      canCallLlm = !!(llm && typeof llm.stream === "function");
    } catch { llm = null; canCallLlm = false; }
    try { state.llmUsable = canCallLlm; } catch { /* 统计失败不影响放行 */ }

    /*
     * 每轮提醒：把 ZH_REMINDER_TEXT 作为一条 user 消息追加到本轮请求末尾。
     *
     * 为什么必须用 llm.stream(克隆) 而不是改 options：宿主 buildRequest 产出的 request 是冻结的；
     * 为什么不能只 next()：next() 的 fallback 闭包里用的还是原 options，改不了消息。
     * 所以走「克隆 + ZH_SKIP 标记重入」——重入时本监听器见到标记直接 next()，落到原 adapterStream。
     * 拿不到 llm 或调用失败 → 退回 next()（fail-open，绝不吞请求）。
     */
    let first;
    if (canCallLlm && zc.remindEveryTurn && !hasReminder(options, ZH_REMINDER_TEXT)) {
      try {
        const withReminder = withTrailingMessage(options, ZH_REMINDER_TEXT);
        withReminder[ZH_SKIP] = true;
        first = llm.stream(withReminder);
      } catch { first = null; }
      if (!first || (typeof first[Symbol.asyncIterator] !== "function" && typeof first.then !== "function")) first = next();
    } else {
      // 与宿主一致：next() 在监听器里同步取，保证 waterfall 时序。
      first = next();
    }

    return (async function* zhRun() {
      /*
       * 2026-12-15（audit P0）：冷却与 streak 原来是一份全局状态 ——
       * 一个会话把模型练成英文后进入冷却，会连坐其它会话（它们本来能纠正）。
       * 现在按 options.sessionId 分桶（没有 sessionId 时才退回全局字段）。
       */
      const sid = options && typeof options.sessionId === "string" ? options.sessionId : "";
      const cdMap = (state.cooldownBySession ||= Object.create(null));
      const streakMap = (state.streakBySession ||= Object.create(null));
      const cdUntil = sid ? (cdMap[sid] || 0) : (state.cooldownUntil || 0);
      // 冷却期一律放行：模型执意用英文时，重采样只会让 token 翻倍而不会变中文。
      if (Date.now() < cdUntil) {
        try { state.cooldownSkips += 1; } catch { /* 忽略 */ }
        yield* passThrough(first);
        return;
      }

      const maxAttempts = Math.max(1, Number(zc.maxAttempts) || 0);
      /* 2026-12-15（audit-zh P1）：UI 写「0 = 只记录不重采」，但实现原来 Math.max(1,..) 照样重采。用 allowRetry 兜住 0。 */
      const allowRetry = Number(zc.maxAttempts) > 0;
      let lastSample = "";
      let lastStage = "head";

      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        let stream = first;
        if (attempt > 1) {
          let llm = null;
          try { llm = getLlm(); } catch { llm = null; }
          if (!llm || typeof llm.stream !== "function") {
            // 拿不到 llm 就没法重采样 —— 把这一次原样交给下游，绝不让回答消失。
            yield* passThrough(first);
            return;
          }
          const hint = zc.retryInstruction && zc.retryInstruction.trim()
            ? zc.retryInstruction.trim()
            : retryHint(lastSample, lastStage);
          /*
           * 重采样提示走「尾部 user 消息」——宿主 0.3 的 request 里没有 options.system 字段
           * （payload 键只有 provider/model/reasoningEffort/messages/toolHistory/tools/sessionId/signal），
           * 以前写在 system 上的提示根本到不了模型。
           * 仍保留 system 字段：老宿主（0.2 系列）用得到，新宿主忽略未知键。
           */
          const clone = withTrailingMessage(Object.assign({}, options, { system: joinSystem(options && options.system, hint) }), hint);
          clone[ZH_SKIP] = true;
          try {
            stream = als.run({ skip: true }, () => llm.stream(clone));
          } catch {
            // 重采样请求本身失败：把原始流交给下游。
            if (attempt === 1) { yield* passThrough(first); return; }
            return;
          }
        }

        let iter = null;
        try { iter = await asIterator(stream); } catch {
          if (attempt === 1) { yield* passThrough(first); return; }
          return;
        }

        const p = await probeStream(iter, zc);
        const pv = String(p.verdict || "");
        const isLatin = pv.indexOf("latin") === 0;
        const stageOf = (v) => (/tail$/.test(v) ? "tail" : /full$/.test(v) ? "full" : /mid$/.test(v) ? "mid" : "head");
        /* 2026-12-15（audit-zh P1）：原来所有非 latin verdict（none/empty/exhausted/error）都计进 cjk → 面板「中文放行」偏高。现在只统计判决为 cjk 的，其它记 unjudged。 */
        try {
          if (isLatin) state.latin += 1;
          else if (pv === "cjk") state.cjk += 1;
          else state.unjudged = (state.unjudged || 0) + 1;
        } catch { /* 忽略 */ }
        if (p.verdict === "none") {
          try {
            state.noneSeen = (state.noneSeen || 0) + 1;
            if (state.noneSeen <= 3) record({ kind: "none", attempt, stoppedAt: p.stoppedAt || "?", hints: String(p.text || "").slice(0, 80) });
          } catch { /* 忽略 */ }
        }

        if (isLatin && zc.mode !== "monitor" && allowRetry && attempt < maxAttempts) {
          // 丢弃这一段：关掉上游，下一轮带指令重发。
          lastSample = pv === "latin-tail" ? String(p.text || "").slice(-160) : String(p.text || "").slice(0, 160);
          lastStage = stageOf(p.verdict);
          try { state.retried += 1; } catch { /* 忽略 */ }
          await closeQuietly(iter);
          try { record({ kind: "retry", attempt, verdict: p.verdict, stage: lastStage, sample: lastSample.slice(0, 120), window: String(p.window || "").slice(0, 200) }); } catch { /* 忽略 */ }
          continue;
        }

        // 到这里：放行（判中文 / 监控档 / 次数用完 / 判不出来）。
        if (isLatin && (zc.mode === "monitor" || !allowRetry)) {
          try { state.monitorLatin += 1; record({ kind: "monitor", verdict: p.verdict, stage: stageOf(p.verdict) }); } catch { /* 忽略 */ }
        }
        if (isLatin && zc.mode !== "monitor" && allowRetry && attempt >= maxAttempts) {
          // 用尽次数仍判英文：放弃并计一次 streak，够了就进冷却。
          try {
            state.gaveUp += 1;
            if (sid) streakMap[sid] = (streakMap[sid] || 0) + 1;
            else state.streak = (state.streak || 0) + 1;
            const curStreak = sid ? streakMap[sid] : state.streak;
            if (zc.cooldownAfter > 0 && curStreak >= zc.cooldownAfter && zc.cooldownMs > 0) {
              const until = Date.now() + zc.cooldownMs;
              if (sid) cdMap[sid] = until;
              state.cooldownUntil = until;   // 探针的 cooldownLeftMs 仍读这个（取最近一次）
              if (sid) streakMap[sid] = 0; else state.streak = 0;
              state.cooldowns += 1;
              record({ kind: "cooldown", ms: zc.cooldownMs, sessionId: sid || undefined });
              // 防分桶无限增长：最多保留最近 100 个会话
              try { const ks = Object.keys(cdMap); if (ks.length > 100) for (const k of ks.slice(0, ks.length - 100)) delete cdMap[k]; } catch { /* 忽略 */ }
            }
          } catch { /* 忽略 */ }
        }
        if (!isLatin) { try { state.streak = 0; if (sid) streakMap[sid] = 0; } catch { /* 忽略 */ } }

        for (const chunk of p.buffered) yield chunk;
        yield* passThrough(iter);
        return;
      }
    })();
  };
}
