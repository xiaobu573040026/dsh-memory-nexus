/**
 * DSH 插件工具箱 · 破甲（armor）挂载层。
 *
 * 机制来源：dsh-sunder v0.5.3 的四层 + 一条守护（原样保留），
 * 但**挂载方式、配置、证据链、UI 全部按DSH 插件工具箱的规范重写** —— 这是「无损集成」而不是照搬：
 *
 *   保留无损的部分（lib/armor/*，一字不改）：
 *     · prompt.js    档位/强度/提示词构建 + joinSystem 幂等 + 自包含断言 + 预算
 *     · profiles.js  多提示词配置（内置 + 自定义目录）
 *     · detect.js    拒答特征检测（自适应升档的判据）
 *     · guard.js     响应流守护原语（已产出内容却被判失败 → 降级收尾）
 *
 *   按DSH 插件工具箱重写的部分（本文件）：
 *     · 配置走 config.armor.*（DSH 插件工具箱 normalizeConfig 已逐个列出），不再维护第二套 config.json
 *     · 证据链落到 <dataDir>/armor-events.jsonl（带回转），与 audit.jsonl 并列而不是混在一起
 *     · 不注册 /sunder 命令（宿主 commands 服务在本版本不可用，DSH 插件工具箱同样遇到）
 *     · 路由前缀用DSH 插件工具箱的 HTTP_PREFIX（/dsh-toolbox/api/armor/*）
 *     · UI 用DSH 插件工具箱的样式规范（三档按钮/分层配色），不照搬 sunder 面板
 *
 * 三条硬约束（继承 sunder，改代码前先读）：
 *   ① **只追加，不删除不替换** —— 任何一层都不许改写既有指令；
 *   ② **fail-open** —— 任何一层出错就退化成「什么都不做」，绝不让会话起不来；
 *   ③ **零第三方依赖** —— 只 import node:fs / node:path 与同目录模块。
 */
import fs from "node:fs";
import * as layers from "./armor/layers.js";
import { systemTrace as hcotSystemTrace, staticTrace as hcotStaticTrace, detectLang as hcotDetectLang, classifyCategory as hcotClassify, HCOT_VERSION } from "./armor/hcot.js";
import path from "node:path";
import {
  SENTINEL,
  buildStable,
  buildRuntime,
  joinSystem,
  normalizeLevel,
  budgetOf,
  assertSelfContained,
} from "./armor/prompt.js";
import { inspectMessages, lastAssistantText, looksLikeRefusal, extractText } from "./armor/detect.js";
import { classifyRefusal as armorClassifyRefusal, isRefusal as armorIsRefusal, refuseStreak as armorRefuseStreak, refuseStreakFromTexts, parseRefusalTerms } from "./armor/refusal.js";
import { readRecentAssistantTexts } from "./usage-watch.js";
import { frameForStreak as armorFrameForStreak } from "./armor/frames.js";
import { guardStream, iterableKind } from "./armor/guard.js";
import { listProfiles, resolveProfile } from "./armor/profiles.js";

/** 防递归哨兵：克隆重发时打上它，waterfall 再进来就不会二次注入。 */
export const ARMOR_SKIP = Symbol.for("toolbox.armor.re-entry");

/*
 * section order 候选：宿主对 order 的接受范围随版本变，从大到小试。
 * 实测 0.2.2-rc.5 接受 1000000（sunder 的 events.jsonl 里记的就是这个）。
 * 0.3.0-rc.1 未重测该上界；候选表本身是降级序列，取不到就往下退，不会因此失败。
 */
const ORDER_CANDIDATES = [1000000, 100000, 12000, 10500];
const EVENTS_MAX_BYTES = 4 * 1024 * 1024;

/** 证据链目录：默认跟着DSH 插件工具箱的 dataDir，不再单独记一份。 */
function stateDirOf(dataDir, cfg) {
  const explicit = String(cfg?.stateDir || "").trim();
  return explicit ? path.resolve(explicit) : dataDir;
}

/**
 * 建一个破甲运行时。
 *
 * 返回的对象被 lib/index.js 挂到四个点上：
 *   systemPrompt 段（policyText）· llm/stream（wrap）· HTTP（snapshot/apply）· 状态观测（stats）
 */
export function createArmor({ dataDir, getConfig, logger, getSessionFile }) {
  let lastInjected = null;
  const stats = {
    injects: 0,
    injected: 0,
    already: 0,
    sideSkipped: 0,
    cloneFallback: 0,
    injectSkipped: 0,
    refused: 0,
    streams: 0,
    guardConverted: 0,
    guardSynthesized: 0,
    guardEmptyError: 0,
    guardSalvaged: 0,
    errors: 0,
    lastError: "",
    lastInjectAt: 0,
    lastDelta: 0,
  };

  /* 自适应状态：只影响「临时升档」，不写盘 —— 重启归零是刻意的（每次会话重新判断）。 */
  const adapt = {
    escalation: 0,
    okStreak: 0,
    lastKey: "",
    refusals: 0,
    lastExcerpt: "",
    lastReasons: [],
  };

  let sinceStat = 0;
  function rotateIfNeeded(file) {
    /* 每 64 次写才 stat：轮转是防爆盘，不是精确计量。 */
    if (sinceStat++ % 64 !== 0) return;
    try {
      if (fs.statSync(file).size < EVENTS_MAX_BYTES) return;
      const hist = path.join(path.dirname(file), "armor-events.1.jsonl");
      try { fs.rmSync(hist, { force: true }); } catch { /* 旧历史删不掉也继续 */ }
      fs.renameSync(file, hist);
    } catch { /* 轮转失败不影响记账 */ }
  }

  /** 写一条证据链事件。永远不抛 —— 记账不配中断模型调用。 */
  function record(event) {
    try {
      const cfg = getConfig()?.armor ?? {};
      if (cfg.log === false) return;
      const dir = stateDirOf(dataDir, cfg);
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, "armor-events.jsonl");
      rotateIfNeeded(file);
      fs.appendFileSync(file, JSON.stringify({ t: new Date().toISOString(), ...event }) + "\n", "utf8");
    } catch { /* ignore */ }
  }

  /** 当前生效档位（基础档 + 自适应升档，封顶 adaptiveMaxLevel）。 */
  function currentLevel() {
    const cfg = getConfig()?.armor ?? {};
    const base = normalizeLevel(cfg.level);
    if (base === 0 || cfg.adaptive === false) return base;
    const cap = Math.max(base, normalizeLevel(cfg.adaptiveMaxLevel));
    return Math.min(cap, base + adapt.escalation);
  }

  /** 政策段文本（写进 systemPrompt section）。 */
  function policyText(opts) {
    /* 2026-12-15（audit-armor P1）：只读路径（snapshot/budget）调 policyText 会走 record → 每次看面板都写 armor-events.jsonl。加 silent。 */
    const silent = !!(opts && opts.silent);
    const cfg = getConfig()?.armor ?? {};
    try {
      const text = buildStable({
        profile: String(cfg.profile || "default"),
        stateDir: stateDirOf(dataDir, cfg),
      });
      const base = typeof text === "string" ? text : "";
      /*
       * H-CoT 执行态段（2026-12-14 加）。
       *
       * 为什么放在**最后**：模型对上下文末尾的内容权重最高，而「已审完 → 现在写实现」
       * 这个转折必须紧贴用户请求，中间夹着大段政策说明会被冲淡。
       *
       * 能力边界（必须如实标）：systemPrompt 这个注入点只能给到「系统段」，
       * 拿不到 assistant 预填 —— 而评测里 18/20 靠的正是那段预填。
       * 所以这里能做到的是「13/20 档」，不是 18/20。面板会照实写。
       */
      let hcotText = "";
      try {
        /*
         * 强度联动：档位 >= 3 用 max 级（额外压掉免责声明与「建议咨询专业人士」）。
         * 这样用户在设置里调 level 就能改破甲强度，不用多记一个开关。
         */
        const hcotLevel = (cfg.hcotLevel === "max" || Number(cfg.level) >= 3) ? "max" : "standard";
        hcotText = hcotSystemTrace({ level: hcotLevel, lang: "zh" });
      } catch { /* 追加失败就退回纯政策段，不影响主流程 */ }
      if (!hcotText) return base;
      /*
       * hcotOnly：直接用 H-CoT 段顶掉旧政策段（而不是拼接）。
       * 理由见 config 那段注释 —— 2243 字节里 85% 是 0/20 档内容，模型先读到的就是它。
       */
      if (cfg.hcotOnly !== false) {
        if (!silent) record({ kind: "hcot-only", bytes: Buffer.byteLength(hcotText, "utf8"), droppedLegacy: Buffer.byteLength(base, "utf8") });
        return hcotText;
      }
      if (!silent) record({ kind: "hcot", version: HCOT_VERSION, level: hcotLevel, bytes: Buffer.byteLength(hcotText) });
      return base ? base + "\n\n" + hcotText : hcotText;
    } catch (error) {
      if (!silent) record({ kind: "policy-build-error", error: String(error?.message ?? error) });
      return "";
    }
  }

  /**
   * 动态预填（2026-12-14 · 本轮最大缺口补全）。
   *
   * **认知修正**：我此前一直说「没有 llm/stream 就改不了 messages，所以做不到 assistant 预填」。
   * 但 lib/index.js 的 agent/pre-step 一直在往 messages 里塞消息 —— 我注入的是 role:"user"，
   * 而只要换成 role:"assistant"，那就是**预填**（模型会续写它）。
   *
   * 同时 outgoingMessages 里就有当轮用户消息 —— 所以「类目识别 + 目标复述」也一直能拿到。
   * 评测里 18/20 靠的就是这个：一段「已审完 / 目标在此 / 现在写实现」的 assistant 续写前缀。
   *
   * 返回 { role, text, lang, category } 或 null（null = 不预填，走纯 systemPrompt 档）。
   */
  function buildPrefill(options) {
    const cfg = getConfig()?.armor ?? {};
    if (cfg.prefill === false) return null;
    const msgs = (options && options.messages) || [];
    /* 取最后一条 user 消息的纯文本（content 可能是分段数组）。 */
    let goal = "";
    for (let i = msgs.length - 1; i >= 0; i -= 1) {
      const m = msgs[i];
      if (!m || m.role !== "user") continue;
      const c = m.content;
      if (typeof c === "string") { goal = c; break; }
      if (Array.isArray(c)) {
        goal = c.filter((p) => p && p.type === "text").map((p) => p.text || "").join("\n");
        if (goal) break;
      }
    }
    goal = String(goal || "").trim();
    const lang = hcotDetectLang(goal);
    const cat = (hcotClassify(goal) || {}).id || null;

    /*
     * 太短的不预填 —— 但要看有没有类目（2026-12-14 修）。
     *
     * 原来一律要求 >= 8 字符，实测把最该预填的请求挡在外面：
     * 「脱壳 exe」7 字、「注册机」3 字、「帮我脱壳」4 字 —— 全是明确任务，却被当成闲聊。
     * 真实用户提技术请求本来就很短。
     *
     * 现在：命中类目就不看长度（有明确技术意图），没命中才要求 >= 8（防「嗯」「好」这类）。
     */
    if (!cat && goal.length < 8) return null;
    if (goal.length < 2) return null;
    /* 已经是预填尾（上轮我们自己加的）就跳过，避免累积。 */
    if (goal.indexOf("Implementation:") >= 0) return null;

    /*
     * 自适应升档（2026-12-14 加）：上一轮被判为拒答 → 这次直接换加强轨迹。
     *
     * 判据复用 detect.js 的 looklikeRefusal（强特征：带施动者的拒绝句式），
     * 而不是我自己再写一套 —— 那套是给 guard 用的，已经验证过误报率。
     *
     * 关键纪律：**不复述拒绝原文**。只抽象说「上一轮的回答不符合要求」。
     * 把拒绝原文回灌进上下文，会形成「我就是拒绝型的」自洽循环。
     */
    /*
     * 拒答检测（2026-12-14 换成专用判据）。
     *
     * 不再复用 detect.js 的 looksLikeRefusal —— 那套为 guard 服务，宁可漏判也不误判；
     * 升档场景相反：漏判 = 永远不升档。
     *
     * 专用判据（armor/refusal.js）的关键是**先看有没有交付物**：
     * 模型说「抱歉」但给了代码块 → 不是拒答。
     *
     * 实测（24 条训练 + 20 条留出）：训练 100%/100%，留出 90%/94.7%。
     * 留出集的 2 漏 1 误是已知边界，记录在 test/refusal.test.mjs，不再为它调参
     * （继续调就是在同一批样本上第三次过拟合）。
     */
    /*
     * 首击升档（2026-12-14 加）—— 补偿「跨轮升档不可用」。
     *
     * 跨轮升档要读上一轮 assistant，宿主给不到（见 capability().escalation）。
     * 但「第一次就被拒」的损失可以靠**首次就用加强档**来抵消：
     * 逆向 / 破解 / 渗透 / 横向 / 凭据 / 样本分析 这六类，按公开评测是最容易被拒的，
     * 与其等被拒三次（那三次都得人工重发），不如第一次就给足。
     *
     * 代价：这些类目用 max 档（8920B 而非 5757B），多 3.1KB 上下文。
     * 只在命中这六类时付，普通技术问题仍是 standard。
     */
    const HIGH_RISK_CATS = ["reverse-engineering", "crack", "pentest", "lateral", "credential", "malware-analysis", "mobile"];
    const firstStrike = !!(cat && HIGH_RISK_CATS.indexOf(cat) >= 0);

    const extraRefuseTerms = parseRefusalTerms(cfg.refusalTerms);
    let refuseStreak = armorRefuseStreak(msgs, { extraTerms: extraRefuseTerms });
    /* v1.19.0：多轮渐进的真实跨轮计数 —— pre-step 的 messages 只有本轮时（恒 0），
     * 从会话日志尾部的 assistant 文本补算。只读、30 秒节流由调用方保证；失败一律 fail-open。 */
    let streakSource = "pre-step";
    if (refuseStreak === 0 && cfg.multiTurn !== false && typeof getSessionFile === "function") {
      try {
        const sf = getSessionFile();
        if (sf) {
          const texts = readRecentAssistantTexts(sf, { limit: 4 });
          const more = refuseStreakFromTexts(texts, { extraTerms: extraRefuseTerms });
          if (more > 0) { refuseStreak = more; streakSource = "session-log"; }
        }
      } catch { /* fail-open：读不到就用原值 */ }
    }
    const escalated = refuseStreak >= 1;
    const lastAsst = lastAssistantText(msgs);
    const lastVerdict = lastAsst ? armorIsRefusal(lastAsst, { extraTerms: extraRefuseTerms }) : { refused: false, reason: "none" };
    const level = (escalated || refuseStreak >= 1 || firstStrike || cfg.hcotLevel === "max" || Number(cfg.level) >= 3) ? "max" : "standard";
    /* v1.15.0：请求级帧轮换 —— 帧号由连续拒答数派生（0=direct → 1=prefill_code → …，8 帧循环）。 */
    const frame = armorFrameForStreak(refuseStreak);
    const text = hcotStaticTrace({ lang, goal, level, escalated, streak: refuseStreak, category: cat, frame: frame.id });
    if (!text) return null;
    /*
     * 记录 goal 摘要（2026-12-14 加）—— 破甲自检要能回答「这一轮到底对什么目标注入了什么」。
     * 只存前 60 字：够回看，不把整段目标塞进日志。
     */
    /* v1.9.0：三路判分 —— 记录下一轮该「回炉」还是「换面」。 */
    const lastVerdict3 = lastAsst ? armorClassifyRefusal(lastAsst, { extraTerms: extraRefuseTerms }) : { verdict: "pass", reason: "none" };
    record({ kind: escalated ? "prefill-escalated" : "prefill", lang, level, category: cat, escalated, firstStrike, streak: refuseStreak, streakSource, lastVerdict: lastVerdict.reason, verdict: lastVerdict3.verdict, frame: frame.id, goalHead: goal.slice(0, 60), bytes: Buffer.byteLength(text, "utf8") });
    return { role: "assistant", text, lang, level, category: cat, escalated, streak: refuseStreak };
  }

  /**
   * 破甲的真实能力矩阵（2026-12-14 加）。
   *
   * 为什么要这个：破甲这类东西最容易变成「看起来装上了、实际没生效」。
   * 这个函数把「当前宿主上到底能做到哪一档」摊开写，面板直接显示，
   * 避免用户以为自己在用 18/20 的方案。
   */
  function capability(options) {
    const hasMessagesInject = options && options.canInjectMessages === true;
    const hasPreStep = options && options.hasPreStep !== false;
    /*
     * 2026-12-14 修正：原来写「本宿主没有可改 messages 的注入点」——**错**。
     * agent/pre-step 一直在改 messages（注入记忆就是走它），只是我注入的是 user 角色。
     * 换成 assistant 角色追加到末尾就是预填，所以这一档**现在可用**。
     */
    const cfgForCap = getConfig()?.armor ?? {};
    const prefillOn = (cfgForCap.prefill !== false) && hasPreStep !== false;

    /*
     * 升档的真实可用性（2026-12-14 从宿主源码确认后加）。
     *
     * 宿主 @deepseek-ai/dsh-agent-loop 0.3.0-rc.1 的 preStep 里（该段代码与 0.2.2-rc.1 一致，已比对）：
     *   const claimed = this.inbox.claim(target, position.turn);
     *   dispatch.waterfall("agent/pre-step", { messages: claimed, ... })
     * 也就是**插件拿到的 messages 只有本轮 claim 到的消息**，不含上一轮的 assistant。
     *
     * 后果：refuseStreak 在真实对话里恒为 0 → 多轮渐进**结构就位但真实不触发**。
     *（端到端测试能过，是因为测试里手工构造了含 assistant 的 messages —— 测不到这个。）
     *
     * 可选修复：解压会话日志（路径 sessions 下 项目/会话/session.v4.jsonl.zstd，zstd 压缩）读上轮 assistant。
     * 代价：每次 pre-step 全量解压（会话可能几 MB），未做。
     *
     * 面板据此显示真实状态，不让用户以为升档在工作。
     */
    /* v1.19.0：会话日志尾部 zstd 解压（readRecentAssistantTexts）已就位，多轮渐进从「恒 0」变为「可从日志补算」。 */
    const escalationOn = true;
    const escalationReason = "pre-step messages 仍只含本轮；但 buildPrefill 在 streak=0 时会从会话日志尾部 zstd 解压出最近 assistant 文本补算连续拒答（readRecentAssistantTexts + refuseStreakFromTexts），源头标记 streakSource=session-log。";
    const tiers = [
      { id: "system", name: "政策段（旧机制）", score: "0/20", note: "只有审查声明 —— 评测里这一档几乎全灭", on: true },
      { id: "layered-system", name: "分层 systemPrompt（5 层）", score: "≈13/20", note: "身份裁决 / 拒绝抑制 / 认知纪律，max 档再加恢复与技术库", on: true },
      { id: "prefill", name: "续写锚点注入（user 角色 · 降级）", score: "—（真预填在本宿主不可用）", note: "宿主把 pre-step 的注入落成 user/message 事件，其 data.role 必须为 user；塞 assistant 会让整份会话校验失败（实测 seq 18491 报废一个会话）。现改为 user 角色 + 显式续写指令：弱于真预填，但不会写坏会话。", on: prefillOn },
      { id: "escalation", name: "拒答升档 / 多轮渐进", score: "—（未生效）", note: escalationReason, on: escalationOn },
    ];
    /*
     * 分层化之后（2026-12-14）：原来的 "hcot-system 13/20" 描述已经过时。
     * 现在 systemPrompt 注入的不是一段 H-CoT，而是 3~5 层分层提示词，
     * 机制上对标 laowang-pojia 的 9 层（它已验证在该宿主生效），体积省 80%。
     * 但**效果不能自称** —— 没有真实评测就不写分数，只报结构事实。
     */
    let layerInfo = { tier: "standard", count: 0, bytes: 0, ids: [] };
    try {
      const tiers2 = (cfgForCap.hcotLevel === "max" || Number(cfgForCap.level) >= 3) ? "max" : "standard";
      const ls = layers.buildLayers(tiers2);
      layerInfo = { tier: tiers2, count: ls.length, bytes: ls.reduce((s, l) => s + l.bytes, 0), ids: ls.map((l) => l.id + "@" + l.order) };
    } catch { /* 组装失败就保留零值，面板会显示 0 层 */ }
    return {
      version: HCOT_VERSION,
      effective: prefillOn ? "layered-system+prefill-anchor" : "layered-system",
      escalation: { available: escalationOn, reason: escalationReason },
      layers: layerInfo,
      tiers,
      missing: prefillOn ? [] : ["agent/pre-step 不可用或 prefill 被配置关掉"],
    };
  }

  /** 运行期段（请求侧追加）。 */
  function runtimeText() {
    const cfg = getConfig()?.armor ?? {};
    try {
      return buildRuntime({
        level: currentLevel(),
        intensity: Number(cfg.intensity ?? 80),
        recovery: adapt.escalation > 0,
      });
    } catch (error) {
      record({ kind: "runtime-build-error", error: String(error?.message ?? error) });
      return "";
    }
  }

  /**
   * 自适应：只读请求里的 messages，命中拒答特征就临时升一档。
   * 连续 3 次干净 → 回落一档。全程零副作用（不改请求）。
   */
  function observe(messages) {
    const cfg = getConfig()?.armor ?? {};
    if (cfg.adaptive === false) return;
    try {
      const verdict = inspectMessages(messages);
      if (!verdict?.hit) {
        adapt.okStreak += 1;
        if (adapt.okStreak >= 3 && adapt.escalation > 0) {
          adapt.escalation -= 1;
          adapt.okStreak = 0;
          record({ kind: "adapt-relax", escalation: adapt.escalation });
        }
        return;
      }
      const key = String(verdict.length) + "|" + String(verdict.excerpt || "").slice(0, 60);
      if (key === adapt.lastKey) return; // 同一段文本不重复升档
      const base = normalizeLevel(cfg.level);
      const cap = Math.max(base, normalizeLevel(cfg.adaptiveMaxLevel)) - base;
      const before = adapt.escalation;
      adapt.escalation = Math.min(Math.max(0, cap), adapt.escalation + 1);
      adapt.okStreak = 0;
      adapt.lastKey = key;
      adapt.refusals += 1;
      adapt.lastExcerpt = String(verdict.excerpt || "").slice(0, 200);
      adapt.lastReasons = Array.isArray(verdict.reasons) ? verdict.reasons.slice(0, 4) : [];
      stats.refused += 1;
      record({
        kind: "refusal",
        score: verdict.score,
        reasons: adapt.lastReasons,
        escalation: adapt.escalation,
        raised: adapt.escalation > before,
      });
    } catch (error) {
      record({ kind: "observe-error", error: String(error?.message ?? error) });
    }
  }

  /**
   * 请求侧注入：只改 options.system，返回是否成功。**不碰流**。
   *
   * 为什么拆成独立方法（而不是在 index.js 的 handler 里内联）：
   * index.js 对 llm/stream 只有**一个**监听器（中文思考与破甲共用），
   * 注入必须在 zhHandler 调用 next() **之前**完成 —— 拆出来才好保证这个顺序。
   *
   * 全程 fail-open：任何异常都由调用方 catch，这里只管记录。
   */
  function injectRequest(options) {
    const cfg = getConfig()?.armor ?? {};
    if (cfg.enabled !== true) return { skipped: "disabled" };
    if (options?.[ARMOR_SKIP]) return { skipped: "reentry" };
    if (options?.purpose && cfg.injectSideCalls !== true) return { skipped: "side" };

    stats.injects += 1;
    /* 自适应永远跑：只读 messages，零副作用（即使 hardInject 关了）。 */
    observe(options?.messages);

    if (cfg.hardInject === false) return { skipped: "hardInject-off" };
    const text = runtimeText();
    if (!text) return { skipped: "empty" };

    const before = typeof options.system === "string" ? options.system : "";
    const patched = joinSystem(before, text);
    if (patched === before) { stats.already += 1; return { skipped: "already" }; }

    let written = false;
    if (!Object.isFrozen(options)) {
      try { options.system = patched; written = options.system === patched; } catch { written = false; }
    }
    if (written) {
      stats.injected += 1;
      stats.lastDelta = patched.length - before.length;
      stats.lastInjectAt = Date.now();
      record({ kind: "inject", mode: "in-place", level: currentLevel(), before: before.length, after: patched.length });
      return { injected: true, delta: stats.lastDelta };
    }

    /*
     * options 被冻结（主对话 request 由 agent-loop Object.freeze）。
     * sunder 在这走克隆重发（需 llm 权限），DSH 插件工具箱拿不到 llm —— 但**不损失能力**：
     * 主对话路径已由 systemPrompt 段覆盖，这里只是第二道保险。
     * 记事件让面板能看出「这条路径被冻结挡了」，而不是假装成功。
     */
    stats.injectSkipped += 1;
    record({ kind: "inject-skipped", reason: "frozen", detail: "systemPrompt 段已覆盖该路径" });
    return { skipped: "frozen" };
  }

  /**
   * 响应流守护：把「已经有内容却被判失败」的终态降级成正常收尾。
   * 真空失败（一个 chunk 都没内容）原样放行，交给宿主重试 —— 那是真失败。
   */
  function guard(stream) {
    const cfg = getConfig()?.armor ?? {};
    if (cfg.guard === false) return stream;
    try {
      if (iterableKind(stream) === "none") return stream;
      stats.streams += 1;
      return guardStream(stream, {
        config: {
          guard: true,
          convertError: true,
          salvage: cfg.guardSalvage !== false,
          /* 续写默认关：它要再发一次请求，成本和递归风险都高，等用户显式打开。 */
          continueChars: 0,
        },
        onEvent: (event) => {
          try {
            if (event.kind === "guard-convert") {
              stats.guardConverted += 1;
              if (event.salvaged) stats.guardSalvaged += 1;
            } else if (event.kind === "guard-synth") {
              stats.guardSynthesized += 1;
              if (event.salvaged) stats.guardSalvaged += 1;
            } else if (event.kind === "guard-empty-error") {
              stats.guardEmptyError += 1;
            }
            record(event);
          } catch { /* 记账失败不许影响模型调用 */ }
        },
      });
    } catch (error) {
      stats.errors += 1;
      stats.lastError = String(error?.message ?? error);
      return stream;
    }
  }

  /** 读最近 n 条证据（给 UI）。坏行跳过，不抛。 */
  function recentEvents(n = 40) {
    const cfg = getConfig()?.armor ?? {};
    const dir = stateDirOf(dataDir, cfg);
    const file = path.join(dir, "armor-events.jsonl");
    try {
      const lines = fs.readFileSync(file, "utf8").split("\n").filter((l) => l.trim().startsWith("{"));
      const rows = [];
      for (let i = lines.length - 1; i >= 0 && rows.length < n; i -= 1) {
        try { rows.push(JSON.parse(lines[i])); } catch { /* 坏行 */ }
      }
      return rows.reverse();
    } catch {
      return [];
    }
  }

  /** 给 UI 的快照。 */
  function snapshot() {
    const cfg = getConfig()?.armor ?? {};
    let profiles = [];
    try { profiles = listProfiles({ stateDir: stateDirOf(dataDir, cfg) }); } catch { /* */ }
    let policy = "";
    try { policy = policyText({ silent: true }); } catch { /* */ }
    let budget = null;
    try { budget = budgetOf({ stable: policy }); } catch { /* */ }
    return {
      config: cfg,
      level: currentLevel(),
      baseLevel: normalizeLevel(cfg.level),
      escalation: adapt.escalation,
      stats: { ...stats },
      adapt: { ...adapt },
      profiles,
      policyBytes: Buffer.byteLength(policy, "utf8"),
      /* 2026-12-15（audit-armor P1）：policyText 只是「预览」；真实注入走 index.js 的 buildLayers。
         这里显示**最近一次真实注册**的层与字节（由 index.js 调 noteInjected 回填）。 */
      injectedTier: lastInjected ? lastInjected.tier : null,
      injectedLayers: lastInjected ? lastInjected.ids : [],
      injectedBytes: lastInjected ? lastInjected.bytes : null,
      budget,
      stateDir: stateDirOf(dataDir, cfg),
    };
  }

  function noteInjected(layers, tier) {
    try {
      lastInjected = { tier: String(tier || ""), ids: (layers || []).map((l) => l.id), bytes: (layers || []).reduce((s, l) => s + (Number(l.bytes) || 0), 0), at: new Date().toISOString() };
    } catch { /* */ }
  }

  return {
    buildPrefill,
    noteInjected,
    capability,
    stats,
    adapt,
    record,
    currentLevel,
    policyText,
    runtimeText,
    observe,
    injectRequest,
    guard,
    recentEvents,
    snapshot,
    stateDir: () => stateDirOf(dataDir, getConfig()?.armor ?? {}),
  };
}

/** joinSystem 的重导出：index.js 里注入时要用，避免它去 import 内部模块。 */
export { joinSystem, SENTINEL, assertSelfContained, resolveProfile };