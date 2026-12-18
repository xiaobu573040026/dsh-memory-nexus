import fs from "node:fs";
import { sourceSummary } from "../core/provenance.js";
import path from "node:path";
import zlib from "node:zlib";

/*
 * 子插件归属（2026-12-14 子插件闭环审计加）。
 *
 * 每条路由必须说明自己属于哪个子插件：模块关掉时，它的数据面路由不再注册。
 * 这解决了 v3.84.0 的一个真实漏洞 —— 那时 25 条路由**全部无条件下注册**，
 * 关掉「记忆」之后 /api/memory 照样 200 并真写盘（实测过）。
 *
 * 控制面（CONTROL_PLANE_ROUTES）必须常驻，理由只有一个：
 * **关掉之后用户还得能从面板把它打开。**
 * /config 是唯一的开关入口，/state 是唯一能看见「谁关着、为什么关着」的地方，
 * /health 是排障第一站，/client-report 是浏览器侧槽位注册结果的上报口。
 * 这四条不住任何子插件的数据，只做「看见 + 开关」，所以不受模块开关约束。
 *
 * 2026-12-15：/panel 从控制面移出，改由 modules.panel 管（owner: panel）。
 * 原因：那个模块开关叫「控制台与面板」，却没有任何门禁 —— 关掉之后 /panel 照样 200。
 * 移出后控制面仍是 4 条；关掉 panel 模块时 /panel 404，但用户仍可用应用内面板
 * （客户端 slot，不走这条路由）或在 toolbox 里把开关重新打开（/config 还在控制面）。
 */
export const CONTROL_PLANE_ROUTES = [
  "/health",
  "/state",
  "/config",
  "/client-report",
];

/** 某条完整路径是否控制面（P 前缀之后比较）。 */
export function isControlPlane(pathname, prefix) {
  const rel = String(pathname || "").slice(String(prefix || "").length);
  return CONTROL_PLANE_ROUTES.indexOf(rel) >= 0;
}

/*
 * 配置点路径读写（2026-12-15 · POST /config 恢复默认用）。
 *
 * 为什么只认自有属性：路径来自请求体，若用 in 或直接 obj[seg] 逐段走，
 * toString / constructor / __proto__ 这类继承来的名字也会命中 —— 等于把原型链
 * 当成了配置树。这里用 hasOwnProperty 逐段核对，未知路径一律按「未知配置键」拒绝。
 */
function readConfigPath(obj, pathStr) {
  const segs = String(pathStr).split(".");
  let cur = obj;
  for (const seg of segs) {
    if (!seg || cur === null || typeof cur !== "object" ||
        !Object.prototype.hasOwnProperty.call(cur, seg)) {
      return { found: false, value: undefined };
    }
    cur = cur[seg];
  }
  return { found: true, value: cur };
}

function writeConfigPath(obj, pathStr, value) {
  const segs = String(pathStr).split(".");
  let cur = obj;
  for (let i = 0; i < segs.length - 1; i += 1) {
    const seg = segs[i];
    const next = cur[seg];
    if (!next || typeof next !== "object" || Array.isArray(next)) cur[seg] = {};
    cur = cur[seg];
  }
  cur[segs[segs.length - 1]] = value;
}

/**
 * 解析 reset 字段。
 * 返回 { mode: "none" | "all" | "paths", paths, error }。
 *   none  = 不恢复；all = 全部回默认（保留 dataDir）；paths = 只恢复列出的路径。
 * reset 接受 true / false / null / 数组；其余类型属于坏输入，返回 error 让调用方回 400。
 */
function parseResetSpec(reset, defaults) {
  if (reset === undefined || reset === null || reset === false) return { mode: "none", paths: [], error: null };
  if (reset === true) return { mode: "all", paths: [], error: null };
  if (!Array.isArray(reset)) return { mode: "none", paths: [], error: "reset 只接受 true 或配置键数组" };
  const paths = [];
  const bad = [];
  for (const item of reset) {
    if (typeof item !== "string" || item.trim() === "") { bad.push(String(item)); continue; }
    const p = item.trim();
    if (!readConfigPath(defaults, p).found) { bad.push(p); continue; }
    paths.push(p);
  }
  if (bad.length) return { mode: "none", paths: [], error: "未知配置键：" + bad.join("、") };
  return { mode: "paths", paths, error: null };
}

/**
 * 解析 patch：优先 body.patch；没有 patch 字段时沿用老写法
 * （body 顶层即 patch，但剔除 reset 控制字段，避免它被当成配置键写进 config.json）。
 */
function parsePatchSpec(body) {
  if (Object.prototype.hasOwnProperty.call(body, "patch")) {
    const p = body.patch;
    if (p === undefined || p === null) return { patch: {}, error: null };
    if (typeof p !== "object" || Array.isArray(p)) return { patch: {}, error: "patch 必须是对象" };
    return { patch: p, error: null };
  }
  const p = {};
  for (const k of Object.keys(body)) {
    if (k !== "reset") p[k] = body[k];
  }
  return { patch: p, error: null };
}

/**
 * HTTP 路由表（25 条）。
 *
 * 2026-12-14 从 lib/index.js 抽出（模块化）。
 *
 * 为什么用 shared 引用对象而不是普通参数：config / clientReport / pendingFold 是**可变状态**，
 * 路由里会写它们（改配置、上报客户端状态、请求折叠）。按值传参会丢联动，
 * 所以 d.shared 上的 getter/setter 直连 index.js 的 let 变量。
 */

/**
 * @param {object} d  依赖（全部由 index.js 注入）
 * @param {object} d.shared  可变状态引用：{ config, clientReport, pendingFold }（getter/setter）
 * @returns {Array<{path: string, handler: function}>}
 */
export function createRoutes(d) {
  const {
    P, json, html, readBody, store, dataDir, getConfig, getContextCache,
    contextCache, stateOf, mutate, inboxAct, perf, armor,
    zhFullStats, classifyZhHead, explainZh, ZH_THRESHOLDS,
    codeVersion, registration, writeProbe, nowIso, recall,
    buildState, buildInsight, buildHeadline, segmentSearch, detectConflict,
    buildTurnIndex, findSessionFile, renderTurnIndexLines, buildPhaseTree, renderPhaseTree,
    recordAudit, planFold, buildProfile, buildScenes, readInbox, readJsonl, zhEventsFile,
    PACKAGE, DISPLAY_NAME, lastSessionId, zhState, deepMerge, normalizeConfig,
    sameOrigin, PACKAGE_ROOT, fs, path, zlib,
    buildArmorLayers, exportGraphSafe, persistConfig,
    tokenSaverReport,
    shared,
  } = d;

  return [
    /*
     * 省 Token（tokenSaver）只读接口（2026-12-18）。
     * 报告与建议全部由 audit.jsonl / metrics / contextCache 现算，不新增写盘。
     */
    {
      path: P + "/token-saver",
      owner: "tokenSaver",
      handler: async (req, res) => {
        try {
          return json(res, 200, tokenSaverReport());
        } catch (error) {
          return json(res, 200, { ok: false, error: String(error?.message ?? error) });
        }
      },
    },
    /*
     * 破甲（armor）只读接口。
     *
     * 为什么只做只读：改配置走DSH 插件工具箱**已有的** /config 通道（normalizeConfig 已经认识 armor.*），
     * 不另开一套写入口 —— sunder 当年维护了独立 state/config.json + 三层合并，
     * 那是双份真相。DSH 插件工具箱只要一份 config。
     */
    /*
     * 性能只读接口。
     *
     * /perf       —— 轻量快照（宿主探针 + 缓存里的审计摘要），绝不触发审计；
     * /perf/audit —— 手动触发重扫（force 可选）。它是重操作（扫整个 profile），
     *               绝不能挂进 pre-step 或每次打开面板都跑。
     */
    {
      path: P + "/perf",
      owner: "perf",
      handler: async (req, res) => {
        try {
          return json(res, 200, Object.assign({ ok: true }, perf.snapshot(), { events: perf.recentEvents(20) }));
        } catch (error) {
          return json(res, 200, { ok: false, error: String(error?.message ?? error) });
        }
      },
    },
    {
      path: P + "/perf/audit",
      owner: "perf",
      handler: async (req, res) => {
        /* 2026-12-17（v1.66.0）：写路由鉴权补齐 —— 26 条路由扫描里唯一缺 sameOrigin 的 POST（force 重扫会写 perf-audit.json 缓存）。 */
        if (!sameOrigin(req)) return json(res, 403, { ok: false, error: "cross-origin denied" });
        if (req.method !== "POST") return json(res, 405, { ok: false, error: "只接受 POST" });
        try {
          const body = await readBody(req);
          const result = perf.audit(body?.force === true);
          return json(res, 200, result);
        } catch (error) {
          return json(res, 200, { ok: false, error: String(error?.message ?? error) });
        }
      },
    },
    {
      path: P + "/armor",
      owner: "armor",
      handler: async (req, res) => {
        try {
          const snap = armor.snapshot();
          snap.ok = true;
          snap.events = armor.recentEvents(30);
          return json(res, 200, snap);
        } catch (error) {
          return json(res, 200, { ok: false, error: String(error?.message ?? error) });
        }
      },
    },
    {
      path: P + "/armor/policy",
      owner: "armor",
      handler: async (req, res) => {
        try {
          const text = armor.policyText();
          /* 2026-12-15（audit-main P2-13）：layered 算了没人用（死变量）。现在和预览文本一起返回，方便对照「预览 vs 真实注入」。 */
          const layered = (() => { try { return buildArmorLayers((shared.config?.armor?.hcotLevel === "max" || Number(shared.config?.armor?.level) >= 3) ? "max" : "standard"); } catch { return []; } })();
          return json(res, 200, {
            ok: true,
            bytes: Buffer.byteLength(text, "utf8"),
            text,
            injectedBytes: layered.reduce((sum, l) => sum + (Number(l.bytes) || 0), 0),
            injectedLayers: layered.map((l) => l.id),
            /* 2026-12-17（v1.64.0）：buildArmorLayers 的 missing 挂在数组上，JSON 序列化会丢 —— 显式带出。 */
            missing: Array.isArray(layered.missing) ? layered.missing : [],
          });
        } catch (error) {
          return json(res, 200, { ok: false, error: String(error?.message ?? error) });
        }
      },
    },
    {
      path: P + "/health",
      owner: "core",
      handler: async (req, res) => json(res, 200, {
        ok: true, package: PACKAGE, version: codeVersion, display: DISPLAY_NAME, dataDir, config: shared.config, at: new Date().toISOString(),
        registration: { ok: registration.ok.length, failed: registration.failed },
        clientReport: shared.clientReport,
        contextObserved: !!contextCache, memories: store.live().length,
      }),
    },
    {
      /* 上下文洞察：真实 usage + 固定开销 + 压缩状态。
       * 为什么单独一条路由：面板里原有的「上下文规模曲线」全是估算，
       * 而真实数字（usage.totalTokens / request/context 的 window / 工具数）
       * 只在会话日志里。不把这条接出来，人就只能看估算值 —— 那正是「49%」的来历。 */
      path: P + "/insight",
      owner: "memory",
      handler: async (req, res) => {
        try {
          const sf = findSessionFile(Object.assign({ anyWorkspace: true }, lastSessionId ? { sessionId: lastSessionId } : {}));
          const ins = buildInsight({ sessionFile: sf, config: getConfig() });
          return json(res, 200, { ok: true, ...ins, signal: lastSignal });
        } catch (error) {
          return json(res, 200, { ok: false, error: String(error?.message ?? error) });
        }
      },
    },

    {
      /*
       * Headline 层（2026-12-13 加）：控制台最顶部那 3~5 个数字。
       *
       * 依据《Building Dashboards for AI Agent Systems》(2026-05) 的三层架构：
       *   headline（≤5 个数字 + 状态色 + 基线）→ investigation → detail。
       * 原文：「92% 的成功率在基线 98% 时报警，在 91% 时毫无意义」。
       */
      path: P + "/headline",
      owner: "memory",
      handler: async (req, res) => {
        try {
          const ins = (() => { try { return buildInsight({ sessionFile: findSessionFile(Object.assign({ anyWorkspace: true }, lastSessionId ? { sessionId: lastSessionId } : {})), config: getConfig() }); } catch { return null; } })();
          return json(res, 200, Object.assign(buildHeadline(dataDir, { insight: ins, latencyMs: lastRecallMs }), { signal: lastSignal }));
        } catch (error) {
          return json(res, 200, { ok: false, error: String(error?.message ?? error) });
        }
      },
    },
    {
      /*
       * 会话列表（2026-12-13 加）：左侧边栏「会话」页的数据源。
       *
       * 为什么需要：之前控制台只能看「全库统计」，看不到「有哪些会话、各自多大、
       * 哪个撞过墙」。撞过墙的会话是需要交接的，不给列表就只能靠人记。
       *
       * 扫描 ~/.dsh/sessions 下所有 session.v4.jsonl.zstd，读尾部判断：
       *   · 是否子代理（subagent:delegation / tool:subagent:depth / identity 文本）
       *   · 是否有 prompt_too_long（compaction/end 带 error）
       *   · 末次真实 usage
       */
      path: P + "/sessions",
      owner: "memory",
      handler: async (req, res) => {
        try {
          const root = path.join(process.env.USERPROFILE || process.env.HOME || "", ".dsh", "sessions");
          if (!fs.existsSync(root)) return json(res, 200, { ok: true, sessions: [], note: "没有会话目录" });
          const list = [];
          for (const wsName of fs.readdirSync(root)) {
            const ws = path.join(root, wsName);
            let isDir = false;
            try { isDir = fs.statSync(ws).isDirectory(); } catch { isDir = false; }
            if (!isDir) continue;
            for (const d of fs.readdirSync(ws)) {
              const file = path.join(ws, d, "session.v4.jsonl.zstd");
              let st;
              try { st = fs.statSync(file); } catch { continue; }
              if (st.size < 3000) continue;
              // 只读尾部判断类型与状态，不解压全文件
              let isSub = false;
              let hasPTL = false;
              let lastTotal = 0;
              try {
                const want = Math.min(st.size, 300000);
                const buf = Buffer.alloc(want);
                const fd = fs.openSync(file, "r");
                fs.readSync(fd, buf, 0, want, st.size - want);
                fs.closeSync(fd);
                const MAGIC = [0x28, 0xb5, 0x2f, 0xfd];
                const offs = [];
                for (let i = 0; i + 4 <= buf.length; i += 1) {
                  if (buf[i] === MAGIC[0] && buf[i + 1] === MAGIC[1] && buf[i + 2] === MAGIC[2] && buf[i + 3] === MAGIC[3]) offs.push(i);
                }
                let text = "";
                for (let k = 0; k < offs.length; k += 1) {
                  const s0 = offs[k];
                  const e0 = k + 1 < offs.length ? offs[k + 1] : buf.length;
                  try { text += zlib.zstdDecompressSync(buf.subarray(s0, e0)).toString("utf8"); } catch { /* 坏帧跳过 */ }
                }
                for (const line of text.split("\n")) {
                  if (line.indexOf("subagent/descriptor") >= 0) isSub = true;
                  if (line.indexOf("subagent:delegation") >= 0 || line.indexOf("tool:subagent:depth") >= 0) isSub = true;
                  if (line.indexOf("prompt_too_long") >= 0 && line.indexOf("compaction") >= 0) hasPTL = true;
                  const mm = line.match(/"totalTokens"\s*:\s*(\d+)/);
                  if (mm) { const v = Number(mm[1]); if (v > lastTotal) lastTotal = v; }
                }
              } catch { /* 读不到就只用文件大小 */ }
              list.push({
                session: d, workspace: wsName, kb: Math.round(st.size / 1024),
                mtime: st.mtimeMs, isSubagent: isSub, hasPTL: hasPTL, lastTotalTokens: lastTotal,
              });
            }
          }
          list.sort((a, b) => b.mtime - a.mtime);
          const mains = list.filter((x) => !x.isSubagent);
          return json(res, 200, {
            ok: true, total: list.length, main: mains.length, subagent: list.length - mains.length,
            needHandoff: mains.filter((x) => x.hasPTL).length,
            sessions: mains.slice(0, 40),
          });
        } catch (error) {
          return json(res, 200, { ok: false, error: String(error?.message ?? error) });
        }
      },
    },
    {
      /*
       * 本会话历史（2026-12-13 加）：会话内嵌「历史」页的数据源。
       * mode=index（默认）/ tree / segment。参数 query 用于 segment。
       */
      path: P + "/history",
      owner: "memory",
      handler: async (req, res) => {
        try {
          const u = new URL("http://x" + String(req.url || ""));
          const mode = String(u.searchParams.get("mode") || "index");
          const q = String(u.searchParams.get("query") || "");
          const sf = findSessionFile(Object.assign({ anyWorkspace: true }, lastSessionId ? { sessionId: lastSessionId } : {}));
          if (!sf) return json(res, 200, { ok: false, error: "找不到当前会话文件" });
          const ti = buildTurnIndex(sf, { maxTurns: 60 });
          const total = (ti.allTurns ?? []).length;
          if (mode === "tree") {
            const phases = buildPhaseTree(ti.allTurns);
            return json(res, 200, { ok: true, mode: "tree", total, phases, lines: renderPhaseTree(phases) });
          }
          if (mode === "segment" && q) {
            const seg = segmentSearch(ti.allTurns, q, { penalty: 0.25 });
            return json(res, 200, { ok: true, mode: "segment", total, seg: seg ? { from: seg.from, to: seg.to, score: seg.score, turns: seg.turns.map((t) => ({ turn: t.turn, user: String(t.fullUser ?? t.userPreview ?? "").slice(0, 200), assistant: String(t.fullAssistant ?? "").slice(0, 200) })) } : null });
          }
          return json(res, 200, {
            ok: true, mode: "index", total, chars: ti.chars ?? 0,
            lines: renderTurnIndexLines((ti.allTurns ?? []).slice(-30)),
            turns: (ti.allTurns ?? []).slice(-30).map((t) => ({ turn: t.turn, user: String(t.fullUser ?? t.userPreview ?? "").slice(0, 160), tools: (t.tools ?? []).length })),
          });
        } catch (error) {
          return json(res, 200, { ok: false, error: String(error?.message ?? error) });
        }
      },
    },
    {
      /*
       * 记忆列表（2026-12-13 加）：会话内嵌「本会话记忆」页的数据源。
       * 参数 session=<会话 id 片段> 只返回 scope=session:* 或 source.sessionId 匹配的条目。
       */
      path: P + "/memories",
      owner: "memory",
      handler: async (req, res) => {
        try {
          const u = new URL("http://x" + String(req.url || ""));
          const session = String(u.searchParams.get("session") || "").trim();
          const limit = Math.max(1, Math.min(200, Number(u.searchParams.get("limit")) || 50));
          let rows = store.live();
          if (session) {
            rows = rows.filter((m) => {
              const sc = String(m.scope ?? "");
              if (sc.indexOf("session:") === 0 && sc.indexOf(session) >= 0) return true;
              const src = m.source && typeof m.source === "object" ? m.source : null;
              return !!(src && String(src.sessionId ?? "").indexOf(session) >= 0);
            });
          }
          rows = rows.slice(0, limit);
          return json(res, 200, {
            ok: true, total: rows.length, filter: session || null,
            memories: rows.map((m) => ({
              id: m.id, title: m.title, kind: m.kind, scope: m.scope, trust: m.trust,
              tags: m.tags, pinned: m.pinned, layer: m.layer, updatedAt: m.updatedAt,
              chars: String(m.text ?? "").length, text: String(m.text ?? "").slice(0, 300),
              /*
               * 【2026-12-13 补】这 4 个字段原来没有暴露。
               *
               * 后果：面板与测试都看不到「这条会不会过期」「它是 decision-critical 吗」「被用过几次」。
               * 实测踩到：验证 ttlDays 是否生效时，接口不返回 expiresAt，于是误判成「功能没生效」。
               */
              expiresAt: m.expiresAt ?? null,
              decisionCritical: m.decisionCritical === true,
              usefulCount: Number(m.usefulCount) || 0,
              unusefulCount: Number(m.unusefulCount) || 0,
              useCount: Number(m.useCount) || 0,
              /*
               * 【2026-12-13 补第 2 批】字段链路检查（scripts/check-field-chain.mjs）发现这 5 个缺出口：
               *
               *   evidence      —— 面板看不到证据，而 evidence 是 verified 的核心凭据
               *   appliesWhen   —— 看不到「这条在什么条件下才适用」
               *   salience      —— 看不到权重（被 feedback 调过多少看不出来）
               *   lastFeedbackAt / feedbackLog —— 看不到反馈记录
               *
               * 之前只返回 11 个字段，等于「数据都在，但人看不见」。
               */
              evidence: Array.isArray(m.evidence) ? m.evidence.slice(0, 8) : [],
              appliesWhen: m.appliesWhen ?? null,
              salience: Number.isFinite(Number(m.salience)) ? Number(m.salience) : null,
              /* v1.17.0：谁最后动了 salience（manual/feedback/decay/default）—— 补字段链路出口。 */
              salienceSource: m.salienceSource ?? null,
              lastFeedbackAt: m.lastFeedbackAt ?? null,
              feedbackLog: Array.isArray(m.feedbackLog) ? m.feedbackLog.slice(-5) : [],
              createdAt: m.createdAt ?? null,
              /* v1.16.0：来源（source.kind）—— provenance 在面板可见（此前只有注入行里有）。 */
              origin: (m.source && typeof m.source === "object" && typeof m.source.kind === "string" && m.source.kind.trim()) ? m.source.kind.trim().slice(0, 24) : null,
              /* v1.27.0：完整来源审计字段（白名单，限长 64）。 */
              sourceSummary: sourceSummary(m.source),
            })),
          });
        } catch (error) {
          return json(res, 200, { ok: false, error: String(error?.message ?? error) });
        }
      },
    },

    {
      /*
       * 矛盾检查（2026-12-13 加）：返回库里互相矛盾的记忆对。
       *
       * 为什么单独一条路由：两两比较是 O(n²)。34 条 = 561 次，几十毫秒；
       * 但 1000 条 = 50 万次，会拖慢 /state。所以按需调用，不塞进主状态接口。
       *
       * 参数 limit 控制返回对数（默认 20，上限 100）。
       */
      path: P + "/conflicts",
      owner: "memory",
      handler: async (req, res) => {
        try {
          const url = new URL(req.url ?? "/", "http://localhost");
          const limit = Math.min(100, Math.max(1, Math.trunc(Number(url.searchParams.get("limit")) || 20)));
          const all = store.live();
          const pairs = [];
          for (let i = 0; i < all.length && pairs.length < limit; i += 1) {
            for (let j = i + 1; j < all.length && pairs.length < limit; j += 1) {
              const r = detectConflict(String(all[i].text ?? ""), String(all[j].text ?? ""));
              if (r && r.conflict) {
                pairs.push({
                  a: { id: all[i].id, kind: all[i].kind, text: String(all[i].text ?? "").slice(0, 120) },
                  b: { id: all[j].id, kind: all[j].kind, text: String(all[j].text ?? "").slice(0, 120) },
                  why: r.why,
                });
              }
            }
          }
          return json(res, 200, { ok: true, scanned: all.length, comparisons: Math.round(all.length * (all.length - 1) / 2), pairs });
        } catch (error) {
          return json(res, 200, { ok: false, error: String(error?.message ?? error) });
        }
      },
    },
    {
      // 浏览器侧的「启动探针」：客户端把每个槽位的注册成败报回来，写进 boot-probe。
      // 没有这条，客户端注册失败就只剩「界面没出现」这一种现象 —— 而现象无法定位。
      path: P + "/client-report",
      owner: "core",
      handler: async (req, res) => {
        if (!sameOrigin(req)) return json(res, 403, { ok: false, error: "cross-origin denied" });
        if (req.method !== "POST") return json(res, 405, { ok: false, error: "POST only" });
        let body = null;
        try { body = await readBody(req); } catch { return json(res, 400, { ok: false, error: "bad body" }); }
        shared.clientReport = {
          at: new Date().toISOString(),
          ok: Array.isArray(body && body.ok) ? body.ok.slice(0, 20) : [],
          failed: Array.isArray(body && body.failed) ? body.failed.slice(0, 20) : [],
          hasInputDock: !!(body && body.ok && body.ok.indexOf("conversation.input.dock") >= 0),
        };
        writeProbe({ stage: "client-report", clientReport: shared.clientReport });
        return json(res, 200, { ok: true });
      },
    },
    {
      // 控制台上的「折叠」按钮走这里：登记一次折叠意图，下一次 pre-step 兑现。
      // 为什么不在请求里直接改消息：HTTP 请求发生在两步之间，此刻没有「将要发送的数组」可改。
      path: P + "/fold",
      owner: "contextObserve",
      handler: async (req, res) => {
        if (!sameOrigin(req)) return json(res, 403, { ok: false, error: "cross-origin denied" });
        if (req.method !== "POST") return json(res, 405, { ok: false, error: "POST only" });
        let body = null;
        try { body = await readBody(req); } catch (error) { return json(res, 400, { ok: false, error: String(error && error.message ? error.message : error) }); }
        const cache = contextCache;
        if (!cache || !cache.summary) return json(res, 409, { ok: false, error: "还没有观测到上下文：先发一句话再折叠。" });
        const max = Math.max(1, Math.min(5, Math.trunc(Number(body && body.max) || 1)));
        const minTokens = Math.max(100, Math.trunc(Number(body && body.minTokens) || 400));
        const picks = planFold(cache.summary, { max: max, minTokens: minTokens });
        if (!picks.length) return json(res, 200, { ok: true, registered: 0, picks: [], note: "没有符合条件的工具输出（阈值 " + minTokens + " token）。" });
        if (!(body && body.confirm === true)) {
          return json(res, 200, { ok: true, registered: 0, preview: true, picks: picks, saving: picks.reduce(function (s, x) { return s + x.saving; }, 0) });
        }
        shared.pendingFold = { max: max, minTokens: minTokens, at: nowIso() };
        recordAudit(dataDir, { action: "fold-request", actor: "panel", target: "context", detail: { count: picks.length, saving: picks.reduce(function (s, x) { return s + x.saving; }, 0) } });
        return json(res, 200, { ok: true, registered: picks.length, picks: picks, saving: picks.reduce(function (s, x) { return s + x.saving; }, 0), note: "已登记：下一次发消息时生效。" });
      },
    },
    {
      // v1.10.0（2026-12-16）：surface 折叠「恢复原文」—— 登记 archiveId，下一次 pre-step 兑现。
      // 与 /fold 同一套 pending 模式（HTTP 在两步之间，此刻没有 session 可直接改）。
      path: P + "/surface-fold/restore",
      owner: "contextObserve",
      handler: async (req, res) => {
        if (!sameOrigin(req)) return json(res, 403, { ok: false, error: "cross-origin denied" });
        if (req.method !== "POST") return json(res, 405, { ok: false, error: "POST only" });
        let body = null;
        try { body = await readBody(req); } catch (error) { return json(res, 400, { ok: false, error: String(error && error.message ? error.message : error) }); }
        const archiveId = String((body && body.archiveId) || "").trim();
        if (!/^[0-9a-fA-F]{6,32}$/.test(archiveId)) return json(res, 400, { ok: false, error: "archiveId 不合法（应为 fold-surface.json applied[].archiveId）" });
        shared.pendingSurfaceRestore = { archiveId: archiveId, at: nowIso() };
        recordAudit(dataDir, { action: "surface-restore-request", actor: "panel", target: archiveId, detail: {} });
        return json(res, 200, { ok: true, registered: 1, archiveId: archiveId, note: "已登记：下一次发消息时把该折叠节点换回原文。" });
      },
    },
    {
      path: P + "/state",
      owner: "core",
      handler: async (req, res) => {
        if (!sameOrigin(req)) return json(res, 403, { ok: false, error: "cross-origin denied" });
        /*
         * 【2026-12-13 补 try/catch】原来直接 `return json(res, 200, stateOf())`。
         * stateOf() 要读盘（store.reload / buildState 统计），任何 I/O 异常都会冒到
         * handler 外 —— 那时 res 还没写，客户端看到的是挂起或宿主的 500，
         * 而面板只会显示「读不到状态」，看不出真正原因。
         */
        try {
          return json(res, 200, stateOf());
        } catch (error) {
          return json(res, 200, { ok: false, error: String(error?.message ?? error) });
        }
      },
    },
    {
      path: P + "/graph",
      owner: "graph",
      handler: async (req, res) => {
        if (!sameOrigin(req)) return json(res, 403, { ok: false, error: "cross-origin denied" });
        const url = new URL(req.url ?? "/", "http://localhost");
        const limit = Math.min(500, Math.max(10, Math.trunc(Number(url.searchParams.get("limit")) || 240)));
        return json(res, 200, exportGraphSafe(limit));
      },
    },
    {
      path: P + "/memory",
      owner: "memory",
      handler: async (req, res) => {
        if (!sameOrigin(req)) return json(res, 403, { ok: false, error: "cross-origin denied" });
        if (req.method !== "POST") return json(res, 405, { ok: false, error: "POST only" });
        /*
         * 【2026-12-13 补 try/catch】这是写入路由，风险最高：
         *   · readBody 解析 JSON 可能抛（超大 body / 非法编码）
         *   · mutate 会走 store.save / update / forget，涉及写盘与去重计算
         * 任何一处抛出都会让 res 悬空。写入失败必须变成一条可读的 400，
         * 而不是一个没有响应的请求 —— 面板点「保存」后一直转圈是最糟的体验。
         */
        try {
          const body = await readBody(req);
          if (body.__badJson) return json(res, 400, { ok: false, error: "JSON 解析失败" });
          const result = mutate(body);
          return json(res, result.ok ? 200 : 400, result);
        } catch (error) {
          return json(res, 400, { ok: false, error: "写入失败：" + String(error?.message ?? error) });
        }
      },
    },
    {
      path: P + "/inbox",
      owner: "memory",
      handler: async (req, res) => {
        if (!sameOrigin(req)) return json(res, 403, { ok: false, error: "cross-origin denied" });
        /* 【2026-12-13 补 try/catch】同 /memory：读收件箱与确认动作都可能抛。 */
        try {
          if (req.method === "GET") {
            const url = new URL(req.url ?? "/", "http://localhost");
            const limit = Math.min(200, Math.trunc(Number(url.searchParams.get("limit")) || 50));
            return json(res, 200, { ok: true, ...readInbox(dataDir, { limit }) });
          }
          const body = await readBody(req);
          if (body.__badJson) return json(res, 400, { ok: false, error: "JSON 解析失败" });
          const out = inboxAct(body);
          return json(res, out.ok ? 200 : 400, out);
        } catch (error) {
          return json(res, 400, { ok: false, error: String(error?.message ?? error) });
        }
      },
    },
    {
      path: P + "/audit",
      owner: "memory",
      handler: async (req, res) => {
        if (!sameOrigin(req)) return json(res, 403, { ok: false, error: "cross-origin denied" });
        const url = new URL(req.url ?? "/", "http://localhost");
        const limit = Math.min(500, Math.trunc(Number(url.searchParams.get("limit")) || 100));
        const action = url.searchParams.get("action") || null;
        const { readAudit } = await import("../core/audit.js");
        const out = readAudit(dataDir, { limit, action });
        return json(res, 200, { ok: true, ...out });
      },
    },
    {
      path: P + "/config",
      owner: "core",
      handler: async (req, res) => {
        if (!sameOrigin(req)) return json(res, 403, { ok: false, error: "cross-origin denied" });
        if (req.method === "GET") {
          /*
           * defaults（2026-12-15 加）：设置页的「恢复默认」需要一个服务端权威的默认值来源。
           * normalizeConfig({}) 每次都会 structuredClone(DEFAULT_CONFIG)，本身就是深拷贝；
           * 再 structuredClone 一次是为了让响应与后续任何内部修改彻底无关。
           * dataDir 的默认值是空字符串（真实路径由 resolveDataDir 现算，不落在这里），
           * 所以 defaults 里不会泄漏绝对路径。
           */
          const defaults = structuredClone(normalizeConfig({}));
          return json(res, 200, { ok: true, config: shared.config, dataDir, defaults });
        }
        const body = await readBody(req);
        if (body && body.__badJson) return json(res, 400, { ok: false, error: "JSON 解析失败" });
        if (body && body.__tooLarge) return json(res, 400, { ok: false, error: "请求体过大" });
        if (!body || typeof body !== "object" || Array.isArray(body)) {
          return json(res, 400, { ok: false, error: "请求体必须是 JSON 对象" });
        }
        try {
          /*
           * 恢复默认（2026-12-15 加）。
           *
           * 面板要把用户改乱的配置一键还原，但客户端未必拿得到完整默认值，也不该由
           * 客户端拼一份「默认 patch」再发回来（版本一变，两份默认值就会漂移）。
           * 所以服务端收 reset：
           *   · { reset: true }            → 全部恢复成 normalizeConfig({})，但保留 dataDir
           *                                  （dataDir 是记忆库放在哪，不是可调参数）；
           *   · { reset: ["inject.maxChars"] } → 只把这些点路径（叶子或分组都行）恢复默认；
           *   · 同一次带 patch             → 先 reset 再 patch（patch 赢）；
           *   · 路径不认识 / reset 不是 true 或数组 → 400，且不改配置、不落盘。
           * reset 之后与普通 patch 走同一套 normalizeConfig + persistConfig + refreshCaps。
           */
          const defaults = normalizeConfig({});
          const resetSpec = parseResetSpec(body.reset, defaults);
          if (resetSpec.error) return json(res, 400, { ok: false, error: resetSpec.error });
          const patchSpec = parsePatchSpec(body);
          if (patchSpec.error) return json(res, 400, { ok: false, error: patchSpec.error });
          let base = shared.config;
          if (resetSpec.mode === "all") {
            const keepDataDir = (shared.config && typeof shared.config.dataDir === "string")
              ? shared.config.dataDir
              : defaults.dataDir;
            base = Object.assign({}, defaults, { dataDir: keepDataDir });
          } else if (resetSpec.mode === "paths") {
            base = structuredClone(shared.config);
            for (const p of resetSpec.paths) {
              const hit = readConfigPath(defaults, p);
              if (hit.found) writeConfigPath(base, p, structuredClone(hit.value));
            }
          }
          /* 【2026-12-14 修】深合并（reset 的 base 已在上面准备好，这里先 reset 后 patch）。 */
          shared.config = normalizeConfig(deepMerge(base, patchSpec.patch));
          persistConfig();
          /*
           * 【2026-12-14 子插件闭环审计修】改完配置必须立刻重算能力表。
           *
           * 实测（真 harness）：POST /api/config {modules:{memory:false}} 之后
           *   · config.json 里 memory 确实是 false（配置写对了）
           *   · 但 pre-step 仍注入 314 字（和关之前一模一样）
           * 原因：on(id) 读的是 capsResolved，那是 apply 末尾算的一份快照，
           * 没人因为「配置变了」去重算它 —— 于是开关要等重启才生效。
           * 用户视角：点了关、界面显示已关、它还在干活。这是最坏的一种「关不掉」。
           * 重算之后，pre-step / 工具执行 / 路由请求三处的 on() 立刻变假，
           * 关掉当场生效；再打开也当场恢复（工具与路由的壳还在，重新判定即可）。
           *
           * 2026-12-15 复核其余服务端缓存：没有第二处依赖 config 的缓存需要失效 ——
           *   · recall 的 indexCache 只由 store 内容 + rev 决定（BM25 索引），
           *     召回权重每次从 getConfig() 现读；
           *   · armor 的 buildLayers 每次现读 prompts 目录，policyText 每次读 getConfig()，
           *     不存在层缓存；systemPrompt 段落是注册期快照，不在本路后处理范围；
           *   · contextCache 的 budget 在 /state 与 toolbox_context 读取时按当前 config 重算；
           *   · dedup / fusion / embed / session-log 的缓存键分别是 store.rev、文本、文件 mtime，
           *     都不含 config。
           */
          try { if (typeof d.refreshCaps === "function") d.refreshCaps(); } catch { /* 能力表重算失败不该让改配置失败 */ }
          const auditDetail = { keys: Object.keys(patchSpec.patch) };
          /* reset 没用到时不加字段，保持既有 config 审计行的形状不变。 */
          if (resetSpec.mode !== "none") {
            auditDetail.reset = resetSpec.mode === "all" ? true : resetSpec.paths;
          }
          recordAudit(dataDir, { action: "config", actor: "ui", target: "config.json", detail: auditDetail });
          return json(res, 200, { ok: true, config: shared.config });
        } catch (error) {
          return json(res, 400, { ok: false, error: String(error?.message ?? error) });
        }
      },
    },
    {
      /*
       * 中文思考的三条路由（2026-12-13 合并时加）。
       *
       * 为什么单独开 /zh/test：判据是这条链路里最容易「看起来对、实际判错」的一环，
       * 面板上必须能拿一段真实思考立刻看到 head 与块尾终审分别怎么说。
       */
      path: P + "/zh/status",
      owner: "zh",
      handler: async (req, res) => {
        if (!sameOrigin(req)) return json(res, 403, { ok: false, error: "cross-origin denied" });
        let events = [];
        try { events = readJsonl(zhEventsFile, { limit: 60 }).rows.slice(-20).reverse(); } catch { events = []; }
        return json(res, 200, {
          ok: true,
          config: shared.config.zhThinking,
          state: Object.assign({}, zhState, {
            cooldownLeftMs: Math.max(0, (zhState.cooldownUntil || 0) - Date.now()),
          }),
          thresholds: ZH_THRESHOLDS,
          events,
          /* 2026-12-15（audit-zh P2）：旧配置残留标记（settings 里可提示一次）。 */
          legacy: {
            maxAttempts2: Number(shared.config && shared.config.zhThinking && shared.config.zhThinking.maxAttempts) === 2,
            fullJudgeResidual: !!(shared.config && shared.config.zhThinking && Object.prototype.hasOwnProperty.call(shared.config.zhThinking, "fullJudge")),
          },
          /*
           * 思考语言实测（2026-12-14）：读 zh-monitor.json。
           *
           * 为什么不塞进 zhState：那一份是闸门自己的计数器（3.87/3.88 起恢复计数，不是恒 0），
           * 而这份来自 agent/assistant-stream 的真实 token 统计 —— 来源不同，不该混。
           */
          monitor: (() => {
            try { return JSON.parse(fs.readFileSync(path.join(dataDir, "zh-monitor.json"), "utf8")); }
            catch { return null; }
          })(),
          /* 2026-12-18（v1.69.0）：监控是否真的在挂载（模块/「启用中文思考」关掉后为 false）——
             文件里可能还是旧的「工作中」快照，UI 要据此显示「已停止」。 */
          monitorActive: shared.zhMonitorActive === true,
          /*
           * 破甲自检（2026-12-14 加）—— 回答「这些轮次到底注入了什么」。
           *
           * 注意区分两件事：
           *   · 这里给的是**注入证据**（哪轮、什么类目、哪一档、多少字节）
           *   · **不是效果证据** —— 效果只能由人测（12 条用例）
           * 面板必须把这条界线写清楚，否则又会变成「看起来在工作」。
           */
          armorCheck: (() => {
            try {
              const rows = readJsonl(path.join(dataDir, "armor-events.jsonl"), { limit: 400 }).rows;
              const pre = rows.filter((r) => r && (r.kind === "prefill" || r.kind === "prefill-escalated")).slice(-12);
              return {
                totalPrefills: rows.filter((r) => r && (r.kind === "prefill" || r.kind === "prefill-escalated")).length,
                sections: rows.filter((r) => r && r.kind === "section").length,
                recent: pre.map((r) => ({ t: r.t, level: r.level, cat: r.category, declared: r.firstStrike || false, bytes: r.bytes, goal: r.goalHead || "" })),
              };
            } catch { return null; }
          })(),
        });
      },
    },
    {
      path: P + "/zh/config",
      owner: "zh",
      handler: async (req, res) => {
        if (!sameOrigin(req)) return json(res, 403, { ok: false, error: "cross-origin denied" });
        if (req.method === "GET") return json(res, 200, { ok: true, config: shared.config.zhThinking });
        const body = await readBody(req);
        if (body.__badJson) return json(res, 400, { ok: false, error: "JSON 解析失败" });
        try {
          const patch = Object.assign({}, body?.patch ?? body ?? {});
          const resetStats = patch.resetStats === true;
          const resetCooldown = patch.resetCooldown === true;
          delete patch.resetStats;
          delete patch.resetCooldown;
          shared.config = normalizeConfig(Object.assign({}, shared.config, { zhThinking: Object.assign({}, shared.config.zhThinking, patch) }));
          persistConfig();
          /* 2026-12-17（v1.62.0）：与 /config POST 一致 —— 改完配置重算能力表（审计开关/scope 限制/派生状态）。
             原来 /zh/config 是唯一改了配置却不刷新 caps 的入口（/config 调了 refreshCaps）。 */
          try { if (typeof d.refreshCaps === "function") d.refreshCaps(); } catch { /* 能力表重算失败不该让改配置失败 */ }
          if (resetStats) {
            for (const k of ["seen", "cjk", "latin", "retried", "monitorLatin", "gaveUp", "cooldowns", "cooldownSkips", "streak"]) zhState[k] = 0;
          }
          if (resetCooldown) { zhState.cooldownUntil = 0; zhState.streak = 0; }
          recordAudit(dataDir, { action: "config", actor: "ui", target: "zhThinking", detail: { keys: Object.keys(patch), resetStats, resetCooldown } });
          return json(res, 200, { ok: true, config: shared.config.zhThinking, state: zhState });
        } catch (error) {
          return json(res, 400, { ok: false, error: String(error?.message ?? error) });
        }
      },
    },
    {
      path: P + "/zh/test",
      owner: "zh",
      handler: async (req, res) => {
        if (!sameOrigin(req)) return json(res, 403, { ok: false, error: "cross-origin denied" });
        if (req.method !== "POST") return json(res, 405, { ok: false, error: "POST only" });
        const body = await readBody(req);
        if (body.__badJson) return json(res, 400, { ok: false, error: "JSON 解析失败" });
        const text = String(body?.text ?? "").slice(0, 20000);
        const zc = shared.config.zhThinking;
        try {
          return json(res, 200, {
            ok: true,
            head: classifyZhHead(text, zc),
            full: zhFullStats(text, zc),
            explain: explainZh(text, zc),
            chars: text.length,
          });
        } catch (error) {
          return json(res, 400, { ok: false, error: String(error?.message ?? error) });
        }
      },
    },
    {
      path: P + "/distill",
      owner: "memory",
      handler: async (req, res) => {
        if (!sameOrigin(req)) return json(res, 403, { ok: false, error: "cross-origin denied" });
        if (req.method !== "POST") return json(res, 405, { ok: false, error: "POST only" });
        const body = await readBody(req);
        const level = body?.level ?? "all";
        try {
          const out = {};
          let scenesRefused = [];
          if (level === "L2" || level === "all") {
            out.scenes = buildScenes(store, { minHits: shared.config?.distill?.sceneMinHits ?? 3 });
            /* 2026-12-17（v1.63.0）：数组的非索引属性在 JSON 序列化里会丢 —— 显式带出 refused。 */
            scenesRefused = Array.isArray(out.scenes.refused) ? out.scenes.refused : [];
          }
          if (level === "L3" || level === "all") out.profile = buildProfile(store, { minItems: shared.config?.distill?.profileMinItems ?? 3 });
          recordAudit(dataDir, { action: "distill", actor: "ui", target: level, detail: out });
          return json(res, 200, { ok: true, ...out, scenesRefused });
        } catch (error) {
          return json(res, 400, { ok: false, error: String(error?.message ?? error) });
        }
      },
    },
    {
      path: P + "/export",
      owner: "memory",
      handler: async (req, res) => {
        if (!sameOrigin(req)) return json(res, 403, { ok: false, error: "cross-origin denied" });
        const url = new URL(req.url ?? "/", "http://localhost");
        const format = url.searchParams.get("format") || "json";
        const rows = store.all();
        recordAudit(dataDir, { action: "export", actor: "ui", target: format, detail: { count: rows.length } });
        if (format === "json") return json(res, 200, { ok: true, count: rows.length, at: new Date().toISOString(), memories: rows, edges: store.edgeList });
        if (format === "pack") {
          const body = rows.map((m) => "[" + m.id + "] (" + m.kind + ") " + String(m.text ?? "").slice(0, 240)).join("\n");
          return json(res, 200, { ok: true, format, body });
        }
        return json(res, 200, { ok: true, format: "json", memories: rows });
      },
    },
    {
      path: P + "/panel",
      /* 受 modules.panel 管（2026-12-15）：关掉「控制台与面板」后 /panel 必须 404。 */
      owner: "panel",
      handler: async (req, res) => {
        /*
         * ?reload=1 强制重读 panel.html（2026-12-13）。
         * 改面板后不用重启 DSH，浏览器访问 /panel?reload=1 一次即可。
         * 之后所有请求都命中新缓存 —— 不会每次都读盘。
         */
        const url = new URL(req.url ?? "/", "http://localhost");
        const reload = url.searchParams.get("reload") === "1";
        const { panelHtml } = await import("../panel.js");
        return html(res, 200, panelHtml({ prefix: P, dataDir, packageRoot: PACKAGE_ROOT, reload }));
      },
    },
  ];
}
