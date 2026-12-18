/**
 * 能力注册表 + 自动熔断（2026-12-14）。
 *
 * DSH 插件工具箱本质是**多个插件的集成体**：记忆/上下文/图谱/注入/面板（原生）+ 中文思考（dsh-zh-thinking）
 * + 破甲（dsh-sunder）+ 性能（dsh-perf-doctor）。每次 DSH 升级总有几个模块因宿主契约变化而失效。
 *
 * 已实测三次，共同特征都是**不报错**：
 *   · 0.3.0 去掉了可用的 llm/stream 拦截点 → 中文思考拦流失效（降级为注入约束）；
 *   · 新版 DOM 去掉 [data-chat-turn] → perf-doctor 12 个能力全部读不到数据；
 *   · commands 服务不存在 → /toolbox 命令注册失败。
 *
 * 所以不能靠「有没有抛异常」判断，必须：
 *   ① 模块声明需要什么宿主能力，启动时对账；
 *   ② 运行时失败计数（静态检查抓不到「服务在但从没被调用」）；
 *   ③ 对不上就自动关掉并写清原因，而不是留个静默失败的空壳。
 *
 * 三条纪律：默认全开（不改现有行为）· 自动关闭不删配置（可手动恢复）· 判据必须能实测。
 */

/** 模块清单。requires/optional 的键对应 detectEnv 能测出的宿主能力。 */
export const MODULES = [
  { id: "memory", name: "分层记忆", desc: "写入、召回、去重、反馈、巩固、遗忘。DSH 插件工具箱本体，无宿主依赖。", requires: [], fallback: "off" },
  { id: "inject", name: "上下文注入", desc: "每轮往上下文里放记忆（走 agent/pre-step）。", requires: ["preStep"], fallback: "off" },
  { id: "contextObserve", name: "上下文观测", desc: "真实 usage + 水位分级 + 折叠建议。", requires: ["preStep", "shell"], fallback: "partial" },
  { id: "zh", name: "中文思考", desc: "注入强制中文约束；有 llm/stream 才能强制重采样。", requires: ["preStep"], optional: [], fallback: "degrade", notes: ["llmStream"] },
  { id: "armor", name: "破甲", desc: "3~5 层 systemPrompt + assistant 预填锚点（走 pre-step）。请求侧追加/流守护依赖 llm/stream —— 当前宿主没有，已不做。", requires: ["systemPrompt"], optional: [], fallback: "partial", notes: ["llmStream"] },
  { id: "perf", name: "性能体检", desc: "静态审计（纯读文件）+ list 探针（改 sessionController，可还原）。", requires: [], optional: ["sessionController"], fallback: "partial" },
  { id: "graph", name: "关系图谱", desc: "记忆之间的边、邻居、扩散检索。纯本地计算。", requires: [], fallback: "off" },
  { id: "tokenSaver", name: "省 Token", desc: "确定性压缩工具输出（保留错误/堆栈/diff 变更行）+ 可逆回读原文 + 按子插件分账建议。纯本地计算，不依赖宿主能力。", requires: [], fallback: "off" },
  { id: "panel", name: "控制台与面板", desc: "独立控制台 + 内嵌面板槽位 + HTTP 路由。", requires: ["webServer"], optional: ["slots"], fallback: "degrade" },
];

const BY_ID = new Map(MODULES.map((m) => [m.id, m]));

/** 连续失败多少次熔断。3 次：1 次可能是一次性坏数据，2 次可能是巧合。 */
export const BREAK_THRESHOLD = 3;

/** 把「宿主实况」归一成能力表。只做判据，不做探测（探测留给调用方，测试才能造假）。 */
export function detectEnv(facts = {}) {
  const k = ["systemPrompt", "llmStream", "sessionController", "webServer", "commands", "slots", "preStep", "shell"];
  const out = {};
  for (const key of k) out[key] = facts[key] === true;
  return out;
}

/*
 * 能力名 → 人话。
 *
 * 「部分能力缺失（降级运行）：llmStream」这种提示等于没说 —— 用户不知道 llmStream 是什么、
 * 缺了会怎样。这里把每个可选能力和它的实际影响写清楚，面板直接显示。
 */
const OPTIONAL_NOTE = {
  llmStream: "宿主没有可改请求的钩子（llm/stream 在本版本不存在）：只能注入约束，不能强制干预生成",
  sessionController: "拿不到会话控制器：主进程探针不可用",
  slots: "没有客户端槽位：内嵌面板不可用",
};

/** 解析每个模块在当前宿主上的可用性。 */
export function resolveModules(env, config = {}) {
  const cfg = config && config.modules && typeof config.modules === "object" ? config.modules : {};
  const rows = [];
  for (const m of MODULES) {
    const missing = (m.requires || []).filter((x) => env[x] !== true);
    const optionalMissing = (m.optional || []).filter((x) => env[x] !== true);
    /*
     * notes：缺了不降级、不影响 ready，只是「少了某个增强」。
     * 为什么和 optional 分开：optional 缺失是真的少一块功能（该提示降级），
     * 而 llmStream 这类是「增强手段不存在但主体仍在工作」—— 把它算作降级，
     * 会让本来正常的模块永远挂着黄灯，用户以为坏了。
     */
    const notesMissing = (m.notes || []).filter((x) => env[x] !== true);
    const hostOk = missing.length === 0;
    /* 支持两种写法：扁平布尔（modules.armor: false）与嵌套（modules.armor.enabled: false）。 */
    const raw = cfg[m.id];
    const userEnabled = raw === false ? false : (raw && typeof raw === "object" && raw.enabled === false ? false : true);
    let reason = "";
    if (!hostOk) reason = "宿主缺少能力：" + missing.join(", ");
    else if (notesMissing.length) reason = "工作模式：注入式（" + notesMissing.map((x) => OPTIONAL_NOTE[x] || x).join("；") + "）";
    else if (optionalMissing.length) {
      reason = "降级运行：" + optionalMissing.map((x) => OPTIONAL_NOTE[x] || x).join("；");
    }
    rows.push({ id: m.id, name: m.name, desc: m.desc, requires: m.requires || [], optional: m.optional || [],
      available: hostOk, missing, optionalMissing, fallback: m.fallback || "off", userEnabled,
      optionalNotes: optionalMissing.map((x) => OPTIONAL_NOTE[x] || x),
      notesMissing,
      notes: notesMissing.map((x) => OPTIONAL_NOTE[x] || x),
      ready: userEnabled && hostOk, reason });
  }
  return { modules: rows, disabledByHost: rows.filter((r) => !r.available).map((r) => r.id) };
}

/** 熔断器：连续失败到阈值自动关。静态检查抓不到「服务在但从不被调用」这类失效。 */
export function createBreaker({ threshold = BREAK_THRESHOLD } = {}) {
  const state = new Map();
  const get = (id) => state.get(id) || { fails: 0, ok: 0, trippedAt: null, lastError: "" };
  function report(id, okFlag, error) {
    const s = get(id);
    if (okFlag) { s.ok += 1; s.fails = 0; }
    else {
      s.fails += 1;
      s.lastError = String(error || "").slice(0, 200);
      if (s.fails >= threshold && !s.trippedAt) s.trippedAt = new Date().toISOString();
    }
    state.set(id, s);
    return s;
  }
  function tripped(id) { return !!get(id).trippedAt; }
  function reset(id) { state.set(id, { fails: 0, ok: 0, trippedAt: null, lastError: "" }); }
  function snapshot() {
    const out = {};
    for (const entry of state) out[entry[0]] = Object.assign({}, entry[1], { tripped: !!entry[1].trippedAt });
    return out;
  }
  return { report, tripped, reset, snapshot };
}

/** 给面板用的一句话摘要。 */
export function summarize(resolved) {
  const rows = (resolved && resolved.modules) || [];
  return {
    total: rows.length,
    ready: rows.filter((r) => r.ready).length,
    off: rows.filter((r) => !r.ready).length,
    degraded: rows.filter((r) => r.ready && r.optionalMissing.length).length,
  };
}