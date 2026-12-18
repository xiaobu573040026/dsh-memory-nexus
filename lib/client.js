// DSH 插件工具箱 · Memory Toolbox —— 宿主内客户端界面（web bundle 载荷）
//
// 这个文件不是普通 ES module，而是 DSH GUI 的 bundle 载荷：宿主用
// window.__ModuleLoader__.load({ id, factory }) 加载它，factory 里 return module.exports。
// 所以 exports.name / exports.inject / exports.apply 是唯一被宿主识别的入口
// （三者在真机上都验证过：work/dsh-autonomy/lib/client.js:1159-1196）。
//
// 视觉纪律（真机血泪，逐条来自 work/dsh-autonomy/lib/client.js:66-112）：
//   1. 颜色只取宿主 --dsw-* 令牌。写死色值在浅色主题下就是白底白字 —— 数据都在，人看不见。
//   2. 填充/阴影用 color-mix(in srgb, var(...) N%, transparent)，一套值自动适配深浅两套主题。
//   3. 不引 styles 服务（inject 里写 styles 会让插件永远等待激活）。
//   4. 强调色不自造蓝：宿主没有 info/accent 令牌。走「中性强调 + 语义色只在真的有事时出现」。

window.__ModuleLoader__.load({
  id: "dsh-toolbox",
  factory: function (require) {
    var module = { exports: {} };
    var exports = module.exports;

    var React = require("react");
    var h = React.createElement;
    var useState = React.useState;
    var useEffect = React.useEffect;
    var useMemo = React.useMemo;
    var useCallback = React.useCallback;
    var useRef = React.useRef;

    // ---------- 常量 ----------

    var PACKAGE = "dsh-toolbox";
    var DISPLAY_NAME = "DSH 插件工具箱";
    var DISPLAY_EN = "Memory Toolbox";
    var API = "/dsh-toolbox/api";
    var POLL_MS = 6000;
    var FETCH_TIMEOUT = 8000;

    var KINDS = ["fact", "preference", "rule", "procedure", "decision", "entity", "note"];
    var KIND_ZH = { fact: "事实", preference: "偏好", rule: "规则", procedure: "流程", decision: "决策", entity: "实体", note: "笔记", scene: "场景", profile: "画像" };
    var TRUSTS = ["verified", "stated", "inferred", "stale"];
    var TRUST_ZH = { verified: "有证据", stated: "用户明说", inferred: "推断", stale: "可能过期" };
    var TRUST_MARK = { verified: "✓", stated: "•", inferred: "~", stale: "!" };
    var ROLE_ZH = { system: "系统", user: "用户", assistant: "助手", tool: "工具" };

    // ---------- 宿主设计令牌 ----------

    /*
     * 配色（2026-12-14 重做）：自带一套「深空紫罗兰」，不跟随宿主主题。
     *
     * 关键决定：**三级文字都带紫调**（#edebff / #a9a5c8 / #736f96），边框也带紫调。
     * 中性灰会让彩色显得脏，也让整页看起来像灰度截图 —— 这就是上一版被说「还是灰」的原因。
     */
    /*
     * 令牌（2026-12-14 定稿）：**底/面/边框/文字跟随宿主**，强调色与渐变自带。
     *
     * 为什么这样分：面板嵌在 DSH 里，底色不跟宿主就会「像贴上去的一块」。
     * 但上一版连强调色也跟了宿主，而宿主令牌里没有彩色 —— 于是整页变灰。
     * 现在分工：骨架（底/面/线/字）走 --dsw-*，皮肤（强调/渐变/图表/徽标）走自己的紫青。
     */
    var T = {
      label1: "var(--dsw-alias-label-primary, #1f2328)",
      label2: "var(--dsw-alias-label-secondary, #414750)",
      label3: "var(--dsw-alias-label-tertiary, #6b7280)",
      bg1: "var(--dsw-alias-bg-layer-1, rgba(0,0,0,0.028))",
      bg2: "var(--dsw-alias-bg-layer-2, rgba(0,0,0,0.045))",
      bg3: "var(--dsw-alias-bg-layer-3, rgba(0,0,0,0.062))",
      line1: "var(--dsw-alias-border-l1, rgba(0,0,0,0.07))",
      line2: "var(--dsw-alias-border-l2, rgba(0,0,0,0.11))",
      font: "var(--dsw-font-family, inherit)",
      mono: "var(--dsw-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace)",
      rSm: "var(--dsw-radius-sm, 8px)",
      rMd: "var(--dsw-radius-md, 12px)",
      ok: "var(--dsw-alias-state-success-primary, #0f7b4f)",
      warn: "var(--dsw-alias-state-warn-primary, #a15c00)",
      bad: "var(--dsw-alias-state-error-primary, #b42318)",
    };

    function soft(color, pct) {
      return "color-mix(in srgb, " + color + " " + pct + "%, transparent)";
    }
    var SHADOW = "0 1px 2px " + soft(T.label1, 7) + ", 0 1px 3px " + soft(T.label1, 5);
    /*
     * 图表色板（2026-12-13 按用户要求改）。
     *
     * 起因：趋势线、环形、热力、柱状原来全部用 T.label1 / T.label2（=文字色）做数据色，
     * 也就是**灰色**。灰在深色底上有两个问题：
     *   ① 读不出来 —— 灰碰灰，柱子与轨道分不清；
     *   ② 不表意 —— 颜色本来是免费的编码维度，用灰等于扔掉。
     *
     * 现在：数据用彩色，灰只留给「文字 / 边框 / 底」。
     * 序号固定：同一个序号在任何图表里是同一种颜色，人才能跨图对照。
     */
    /*
     * 配色常量（2026-12-14 重做）：深空紫罗兰 + 青绿双强调。
     *
     * 为什么不用 --dsw-* 令牌：用户明确要求「不需要迎合 DSH 客户端主题」。
     * 宿主令牌的 label/bg 全是中性灰 —— 那正是「还是灰色系」的来源。
     */
    /*
     * 强调色改为 CSS 变量（2026-12-14 UI 重构）。
     *
     * 为什么现在能这么改：以前这些常量是写死的 #7c5cff，而 client.js 是 React 内联样式，
     * 没有 CSS 类可挂 —— 想换主题就得改几百处内联 style。
     * 改成 var() 引用后，只要容器上重绑 --nx-accent，全部 39 处引用（24 ACCENT / 4 ACCENT_2 /
     * 10 GRAD / 1 GRAD_SOFT）自动跟着变，一处定义换全部。
     *
     * fallback 保留原值：宿主或本插件没定义变量时，颜色与改前完全一致。
     */
    var ACCENT = "var(--nx-accent, #7c5cff)";
    var ACCENT_2 = "var(--nx-accent-2, #22d3ee)";
    /* 深色底上的紫字用更亮的一档，否则对比不够 */
    var ACCENT_TEXT = "var(--nx-accent-text, #a78bfa)";
    var CHART = ["#7c5cff", "#22d3ee", "#f472b6", "#fbbf24", "#34d399", "#a78bfa", "#60a5fa", "#fb7185"];
    function chartColor(i) { return CHART[((Number(i) || 0) % CHART.length + CHART.length) % CHART.length]; }
    var FILL = "linear-gradient(90deg, " + ACCENT + ", " + ACCENT_2 + ")";   // 已引用上面的 var()，自动跟随
    var BRAND = { a: ACCENT, b: ACCENT_2, c: "#f472b6" };
    var GRAD = "linear-gradient(135deg, " + ACCENT + " 0%, " + ACCENT_2 + " 100%)";

    /*
     * 记忆类型 / 角色的颜色（2026-12-14 重配）。
     *
     * 上一版是霓虹色（#ff2d95 / #00ffa3 / #00e5ff），在深空紫底上过于刺眼；
     * 这里换成同一色温家族：蓝 / 紫 / 粉 / 绿 / 琥珀 / 青，饱和度略降。
     * 序号固定 —— 同一个 kind 在任何图表里都是同一种颜色。
     */
    var KIND_COLOR = {
      fact: "#60a5fa", preference: "#a78bfa", rule: "#f472b6", procedure: "#34d399",
      decision: "#fbbf24", entity: "#22d3ee", note: "#94a3b8", scene: "#c084fc", profile: "#fb7185",
    };
    var ROLE_COLOR = {
      system: "#94a3b8", user: "#60a5fa", assistant: "#34d399", tool: "#fbbf24", injected: "#c084fc",
    };
    var GRAD_SOFT = "linear-gradient(135deg, " + soft(BRAND.a, 22) + " 0%, " + soft(BRAND.b, 16) + " 100%)";
    var GRAD_TEXT = { background: GRAD, WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent" };

    /*
     * 样式表 v3（2026-12-13 重做）。
     *
     * 用户原话：「花里胡哨，缺乏精美感」。v2 的问题是**没有层级**：
     *   紫渐变导航 + 卡片顶部彩条 + 大写字母标题 + 三层阴影，
     *   每个元素都在抢注意力，于是没有一个地方是重点。
     *
     * v3 的三条：
     *   1. 只有一个强调色（--dsw-alias-brand-primary）。语义色只在真有事时出现。
     *   2. 层级靠留白 + 极细边框 + 字重建立，不靠渐变和阴影堆叠。
     *   3. 数字用等宽字形，让表格自己对齐。
     *
     * 令牌全部仍走 --dsw-*（跟随宿主主题），只有强调色补了兜底值。
     */
    var S = {
      root: {
        display: "flex", height: "100%", minHeight: 460, background: T.bg1, color: T.label1,
        fontFamily: T.font, fontSize: 12, lineHeight: 1.6, borderRadius: T.rMd,
        border: "1px solid " + T.line1, overflow: "hidden", boxSizing: "border-box",
      },
      side: {
        flex: "0 0 176px", width: 176, borderRight: "1px solid " + T.line1, padding: "12px 8px",
        display: "flex", flexDirection: "column", gap: 1, boxSizing: "border-box",
        background: "transparent",
      },
      brand: { display: "flex", alignItems: "center", gap: 9, padding: "0 8px 12px" },
      brandMark: {
        width: 28, height: 28, borderRadius: 9, display: "flex", alignItems: "center",
        justifyContent: "center", fontSize: 13, fontWeight: 700, color: "#fff",
        background: GRAD, flex: "0 0 auto",
        boxShadow: "0 4px 16px " + soft(ACCENT, 45),
      },
      brandName: { fontSize: 13, fontWeight: 600, letterSpacing: 0.1, lineHeight: 1.2 },
      brandSub: { fontSize: 10, color: T.label3, letterSpacing: 0.2 },
      navBtn: {
        display: "flex", alignItems: "center", gap: 9, width: "100%", padding: "6px 9px",
        borderRadius: T.rSm, border: "1px solid transparent", background: "transparent",
        color: T.label2, fontSize: 12.5, fontFamily: T.font, cursor: "pointer", textAlign: "left",
        boxSizing: "border-box", transition: "background .12s, color .12s",
      },
      /* 激活态：一层淡底 + 主色文字。不要渐变、不要发光 —— 那是「花哨」的源头。 */
      navBtnOn: {
        background: "linear-gradient(135deg, " + soft(ACCENT, 22) + ", " + soft(ACCENT_2, 10) + ")",
        color: T.label1, fontWeight: 550,
        border: "1px solid " + T.line2,
      },
      badgeOn: { background: ACCENT, color: "#fff" },
      navIcon: { width: 15, display: "inline-flex", justifyContent: "center", flex: "0 0 15px", opacity: 0.75, fontSize: 11 },
      badge: {
        marginLeft: "auto", fontSize: 10, lineHeight: "15px", padding: "0 5px", borderRadius: 5,
        // ui-allow: chrome —— 计数徽标的底色（界面上的一块底，不是数据标记）
        background: soft(T.label1, 8), color: T.label3, fontVariantNumeric: "tabular-nums",
      },
      badgeHot: { background: soft(T.warn, 16), color: T.warn },
      main: { flex: 1, minWidth: 0, display: "flex", flexDirection: "column", minHeight: 0 },
      top: {
        display: "flex", alignItems: "center", gap: 10, padding: "11px 16px",
        borderBottom: "1px solid " + T.line1, flex: "0 0 auto",
      },
      h1: { fontSize: 13.5, fontWeight: 600, margin: 0, letterSpacing: 0.1 },
      desc: { fontSize: 11, color: T.label3 },
      dot: { width: 7, height: 7, borderRadius: 4, flex: "0 0 7px" },
      body: {
        flex: 1, minHeight: 0, overflowY: "auto", padding: 16, display: "flex",
        flexDirection: "column", gap: 12, boxSizing: "border-box",
      },
      /* 卡片：一层底 + 一根线。去掉顶部彩条与阴影 —— 那是装饰，不是层级。 */
      card: {
        border: "1px solid " + T.line1,
        borderRadius: T.rMd,
        background: T.bg2,
        padding: "15px 17px",
      },
      /* 标题：正常大小写（原来全大写 + 0.6 字距，读起来像标签墙） */
      cardTitle: {
        fontSize: 12.5, fontWeight: 600, color: T.label1, letterSpacing: 0.1, marginBottom: 10,
        display: "flex", alignItems: "center", gap: 6,
      },
      grid: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(132px, 1fr))", gap: 10 },
      /* 统计：去掉左侧色条，让数字本身成为主角 */
      stat: {
        border: "1px solid " + T.line1, borderRadius: T.rSm, padding: "10px 12px",
        background: T.bg1,
      },
      statLabel: { fontSize: 10.5, color: T.label3, letterSpacing: 0.2 },
      statValue: {
        fontSize: 20, fontWeight: 700, marginTop: 2, fontFamily: T.mono,
        fontVariantNumeric: "tabular-nums", letterSpacing: -0.4,
        background: GRAD, WebkitBackgroundClip: "text", backgroundClip: "text",
        WebkitTextFillColor: "transparent", color: ACCENT_2,
      },
      statHint: { fontSize: 10, color: T.label3, marginTop: 2 },
      /*
       * 按钮三档（2026-12-14 重做）。
       *
       * 用户截图指出「清零统计 / 解除冷却」那种按钮难看 —— 根因是它跟随宿主令牌：
       * 浅底 + 细边 + 默认字色，在紫青设计里完全没上色，像原生 HTML 控件。
       *
       * 按钮属于「皮肤」层（小面积、点缀），按分层原则本来就该有颜色：
       *   btn        —— 次级：淡紫底 + 紫边 + 紫字（有色彩但不抢眼）
       *   btnPrimary —— 主操作：紫→青渐变 + 白字 + 微光
       *   btnQuiet   —— 静默：透明底 + 极淡边，悬停才显色
       */
      btn: {
        height: 30, padding: "0 13px", borderRadius: 8,
        border: "1px solid " + soft(ACCENT, 34), background: soft(ACCENT, 13),
        color: ACCENT_TEXT, fontSize: 12, fontWeight: 550, fontFamily: T.font,
        cursor: "pointer", whiteSpace: "nowrap",
        display: "inline-flex", alignItems: "center", gap: 6,
        transition: "background .14s, border-color .14s, box-shadow .14s",
      },
      btnPrimary: {
        background: GRAD, border: "1px solid transparent", color: "#fff",
        boxShadow: "0 4px 14px " + soft(ACCENT, 34),
      },
      btnQuiet: {
        background: "transparent", border: "1px solid " + T.line1, color: T.label2,
        boxShadow: "none",
      },
      btnOn: { fontWeight: 600, border: "1px solid " + ACCENT },
      input: {
        boxSizing: "border-box", padding: "6px 9px", borderRadius: T.rSm, border: "1px solid " + T.line2,
        background: T.bg1, color: T.label1, fontSize: 12, fontFamily: T.font, outline: "none",
      },
      row: { display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" },
      pill: {
        display: "inline-flex", alignItems: "center", gap: 4, padding: "0 7px", borderRadius: 5,
        fontSize: 10, lineHeight: "17px", border: "1px solid " + T.line1, color: T.label2,
        background: "transparent", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums",
      },
      mono: { fontFamily: T.mono, fontSize: 11 },
      pre: {
        fontFamily: T.mono, fontSize: 11, whiteSpace: "pre-wrap", wordBreak: "break-word",
        margin: 0, lineHeight: 1.65, color: T.label2,
      },
      empty: { fontSize: 11.5, color: T.label3, padding: "18px 4px", textAlign: "center" },
      bar: { height: 6, borderRadius: 4, background: soft(ACCENT, 12), overflow: "hidden", display: "flex" },
      barFill: { height: "100%", borderRadius: 4, background: FILL },
    };

    // ---------- 取数层 ----------

    // 三态：loading / ready / failed。绝不用旧数据冒充当前数据 —— 这个插件存在的
    // 理由就是「上下文与记忆要可核查」，界面自己先破例就等于没有。
    function fetchJson(url, options) {
      var opts = options || {};
      var controller = typeof AbortController === "function" ? new AbortController() : null;
      var timer = 0;
      var timedOut = false;
      if (controller && typeof setTimeout === "function") {
        timer = setTimeout(function () {
          timedOut = true;
          try { controller.abort(); } catch (e) { }
        }, FETCH_TIMEOUT);
      }
      var headers = { accept: "application/json" };
      var init = { credentials: "same-origin", headers: headers };
      if (opts.method) init.method = opts.method;
      if (opts.body !== undefined) {
        headers["content-type"] = "application/json";
        init.body = JSON.stringify(opts.body);
      }
      if (controller) init.signal = controller.signal;
      return fetch(url, init)
        .then(function (res) {
          return res.text().then(function (text) {
            var data = null;
            try { data = text ? JSON.parse(text) : null; }
            catch (e) { data = { error: "返回的不是 JSON：" + String(text).slice(0, 140) }; }
            if (!res.ok) {
              /*
               * 401 = 宿主要登录（2026-12-13 加）。
               *
               * DSH 0.2.2-rc.5 起 webServer 的所有路由先过 host 鉴权层（0.3.0-rc.1 仍然如此，25 条路由全部注册成功后仍需登录）：
               * 未登录时**已注册的路由也返回 401**（不是 404）。
               * 404 才代表「路由没注册」—— 这个区分写在这里，免得下次升级时误判。
               */
              if (res.status === 401) {
                return {
                  ok: false,
                  status: 401,
                  data: data,
                  authRequired: true,
                  error: "宿主需要登录：用 dsh web 打印的带 token 的链接打开，或从「设置 → 远程连接」复制链接",
                };
              }
              var why = (data && data.error) ? String(data.error) : (res.statusText || "");
              return { ok: false, status: res.status, data: data, error: "HTTP " + res.status + (why ? " · " + why : "") };
            }
            return { ok: true, status: res.status, data: data };
          });


        })
        .catch(function (err) {
          var msg = timedOut
            ? "请求超时（" + Math.round(FETCH_TIMEOUT / 1000) + " 秒没有响应）"
            : (err && err.message ? String(err.message) : String(err));
          return { ok: false, status: 0, error: msg };
        })
        .then(function (r) { if (timer) clearTimeout(timer); return r; });
    }

    // 多个槽位（主页面 / 会话头部 / 设置页）会同时挂载，若各打各的接口，
    // 一次打开就是三份请求。共享层：一个在飞的请求 + 4 秒内的结果直接复用。
    var SHARED = { at: 0, data: null, lastSuccessAt: 0, lastError: null, inflight: null };

    function pullShared() {
      if (SHARED.inflight) return SHARED.inflight;
      SHARED.inflight = fetchJson(API + "/state").then(function (r) {
        SHARED.inflight = null;
        if (r.ok && r.data && !r.data.error) {
          SHARED.data = r.data;
          SHARED.at = Date.now();
          SHARED.lastSuccessAt = SHARED.at;
          SHARED.lastError = null;
        } else {
          SHARED.lastError = r.error || "读不到状态";
        }
        return r;
      });
      return SHARED.inflight;
    }

    /* ===== v1.92.0：共享单例轮询（性能修复） ===== 
     * 旧实现每个 useToolbox 挂载点各自 setInterval(6000)，且每次 tick 无条件 setView 新对象：
     * 两个会话 × 每会话 4 个槽位（header pill ×2 / input dock / conv tabs）≈ 8-10 个定时器，
     * 每 6 秒一起强制重渲染。现在：一个全局 interval + 订阅者列表，只在「拉到新数据」时通知；
     * 数据引用没变时 setView 返回 prev（React bail-out，不重渲染）；页面隐藏时不轮询。
     */
    var SUBS = [];
    var POLL_TIMER = null;
    var VIS_BOUND = false;

    function notifySubs() {
      for (var i = 0; i < SUBS.length; i += 1) {
        try { SUBS[i](); } catch (err) { /* 单个订阅者异常不影响其它 */ }
      }
    }

    function pollTick() {
      if (typeof document !== "undefined" && document.hidden) return;
      var before = SHARED.at;
      pullShared().then(function () {
        if (SHARED.at !== before) notifySubs();
      }, function () { /* 失败由各订阅者按 SHARED.lastError 呈现 */ });
    }

    function ensurePolling() {
      if (POLL_TIMER) return;
      POLL_TIMER = setInterval(pollTick, POLL_MS);
      if (!VIS_BOUND && typeof document !== "undefined" && document.addEventListener) {
        VIS_BOUND = true;
        document.addEventListener("visibilitychange", function () { if (!document.hidden) pollTick(); });
      }
    }

    function useToolbox() {
      var viewState = useState({ kind: "loading" });
      var view = viewState[0];
      var setView = viewState[1];
      /* 保留 tickState 槽位：测试（client.test）按 state 下标直接切页，删掉它会让后面的 useState 下标前移。 */
      var tickState = useState(0);
      var setTick = tickState[1];

      useEffect(function () {
        var alive = true;
        function apply() {
          if (!alive) return;
          var d = SHARED.data;
          if (d) {
            setView(function (prev) {
              if (prev.kind === "ready" && prev.data === d) return prev;
              return { kind: "ready", data: d, lastSuccessAt: SHARED.lastSuccessAt };
            });
            return;
          }
          if (SHARED.lastError) {
            setView(function (prev) {
              if (prev.kind === "failed" && prev.message === SHARED.lastError) return prev;
              return { kind: "failed", message: SHARED.lastError, lastSuccessAt: 0 };
            });
          }
        }
        SUBS.push(apply);
        ensurePolling();
        if (SHARED.data) apply();
        else pullShared().then(function () { apply(); }, function () { apply(); });
        return function () {
          alive = false;
          var k = SUBS.indexOf(apply);
          if (k >= 0) SUBS.splice(k, 1);
          if (!SUBS.length && POLL_TIMER) { clearInterval(POLL_TIMER); POLL_TIMER = null; }
        };
      }, []);

      var refresh = useCallback(function () {
        SHARED.at = 0;
        setTick(function (n) { return n + 1; });
        pullShared().then(function () { notifySubs(); }, function () { notifySubs(); });
      }, []);

      return { view: view, refresh: refresh };
    }

    // ---------- 通用小件 ----------

    function fmtNum(n) {
      if (n === null || n === undefined) return "-";
      var v = Number(n);
      if (!isFinite(v)) return "-";
      if (v >= 1000000) return (v / 1000000).toFixed(1) + "M";
      if (v >= 10000) return (v / 1000).toFixed(0) + "k";
      return String(v);
    }

    function fmtBytes(n) {
      var v = Number(n) || 0;
      if (v >= 1048576) return (v / 1048576).toFixed(1) + " MB";
      if (v >= 1024) return Math.round(v / 1024) + " KB";
      return v + " B";
    }

    function ago(iso) {
      if (!iso) return "-";
      var t = Date.parse(iso);
      if (!isFinite(t)) return String(iso).slice(0, 16);
      var s = Math.max(0, Math.round((Date.now() - t) / 1000));
      if (s < 60) return s + " 秒前";
      if (s < 3600) return Math.round(s / 60) + " 分钟前";
      if (s < 86400) return Math.round(s / 3600) + " 小时前";
      return Math.round(s / 86400) + " 天前";
    }

    function Stat(props) {
      return h("div", { style: S.stat },
        h("div", { style: S.statLabel }, props.label),
        // 有 tone（比如告警）就用单色，其余用品牌渐变文字：一眼能看出「哪个数字要紧张」。
        h("div", { style: props.tone ? Object.assign({}, S.statValue, { color: props.tone }) : Object.assign({}, S.statValue, GRAD_TEXT) }, fmtNum(props.value)),
        props.hint ? h("div", { style: S.statHint }, props.hint) : null
      );
    }

    function Pill(props) {
      var style = props.color
        ? Object.assign({}, S.pill, { color: props.color, borderColor: soft(props.color, 34) })
        : S.pill;
      return h("span", { style: style, title: props.title || undefined }, props.children || props.text);
    }

    function Card(props) {
      return h("div", { style: S.card },
        props.title ? h("div", { style: S.cardTitle }, props.title, props.right || null) : null,
        props.children
      );
    }

    /*
     * 进度条（2026-12-14 加 color）。
     *
     * 为什么加：水位是**信息**不是装饰 —— 37% 和 91% 应该一眼分得开。
     * 原来所有 Bar 都用同一个品牌渐变，颜色不表意，等于浪费一个免费维度。
     * 现在 调用方可传 color（按 ok/warn/critical 着色），不传时保持原渐变。
     */
    function Bar(props) {
      var pct = Math.max(0, Math.min(100, Number(props.pct) || 0));
      var fill = Object.assign({}, S.barFill, { width: pct + "%" });
      if (props.color) fill.background = props.color;
      return h("div", { style: S.bar, title: props.title || undefined },
        h("div", { style: fill })
      );
    }

    function Empty(props) {
      return h("div", { style: S.empty }, props.text);
    }

    function Notice(props) {
      var tone = props.tone || T.warn;
      return h("div", {
        style: {
          display: "flex", gap: 8, alignItems: "flex-start", padding: "7px 10px",
          borderRadius: T.rSm, border: "1px solid " + soft(tone, 32),
          background: soft(tone, 8), color: T.label2, fontSize: 11,
        },
      },
        h("span", { style: { color: tone, fontWeight: 700, flex: "0 0 auto" } }, props.mark || "!"),
        h("div", { style: { minWidth: 0 } }, props.children)
      );
    }

    function StatusLine(props) {
      var view = props.view;
      if (!view || view.kind === "loading") {
        return h("span", { style: { display: "inline-flex", alignItems: "center", gap: 6 } },
          // ui-allow: chrome —— 加载态灰点表示「还没有数据」，是状态指示不是图表
          h("span", { style: Object.assign({}, S.dot, { background: T.label3 }) }),
          h("span", { style: S.desc }, "读取中…"));
      }
      if (view.kind === "ready") {
        var at = view.data && view.data.at ? view.data.at : null;
        return h("span", { style: { display: "inline-flex", alignItems: "center", gap: 6 } },
          h("span", { style: Object.assign({}, S.dot, { background: T.ok }) }),
          h("span", { style: S.desc }, "已连接 · " + ago(at) + "更新"));
      }
      return h("span", { style: { display: "inline-flex", alignItems: "center", gap: 6 } },
        h("span", { style: Object.assign({}, S.dot, { background: T.bad }) }),
        h("span", { style: S.desc, title: view.message },
          "读取失败 · " + (view.lastSuccessAt ? "上次成功 " + ago(new Date(view.lastSuccessAt).toISOString()) : "从未成功")));
    }

    function FailureBox(props) {
      var view = props.view;
      if (!view || view.kind !== "failed") return null;
      return h(Notice, { tone: T.bad, mark: "×" },
        h("div", null, "接口报错：" + view.message),
        h("div", { style: { marginTop: 3, color: T.label3 } },
          view.lastSuccessAt
            ? "下面如有数字，那是 " + ago(new Date(view.lastSuccessAt).toISOString()) + " 读到的旧值，不是现在。"
            : "还没有成功读到过任何数据。"),
        h("div", { style: { marginTop: 5 } },
          h("button", { style: S.btn, onClick: props.onRetry }, "重试")));
    }

    // ---------- 页面：概览 ----------

    // 环形水位表：用 SVG 而不是 canvas —— 它跟着 CSS 变量走，主题切换不用重绘。
    /*
     * 原生开关（2026-12-13）。
     *
     * 为什么不用 <input type=checkbox>：宿主自己的设置面板用的是 switch（36×20、
     * 圆角 999、thumb 14×14、开启时整条轨道变品牌色）。用户明确要求「原生 DSH 开关样式」，
     * 所以几何与会话都照它来，颜色优先取宿主令牌（--dsw-alias-switch-thumb / brand-primary）。
     */
    /*
     * 原生分段选项（2026-12-13）。
     *
     * 2~3 个互斥选项不该用下拉：下拉要两步（点开、选），
     * 而宿主的设置面板在选项少时用分段（点一下就到）。
     * 外形对齐原生：同高、圆角、选中项品牌色底 + 白字。
     */
    function Seg(props) {
      var opts = props.options || [];
      var disabled = !!props.disabled;
      return h("div", {
        role: "radiogroup",
        "aria-label": props.label || "",
        style: {
          display: "inline-flex", gap: 2, padding: 2, borderRadius: 8,
          border: "1px solid " + T.line1, background: T.bg1,
        },
      }, opts.map(function (o) {
        var on = o.value === props.value;
        return h("button", {
          key: o.value,
          type: "button",
          role: "radio",
          "aria-checked": on ? "true" : "false",
          disabled: disabled,
          onClick: function () { if (!disabled && o.value !== props.value && typeof props.onChange === "function") props.onChange(o.value); },
          style: {
            height: 22, padding: "0 10px", borderRadius: 6, cursor: disabled ? "not-allowed" : "pointer",
            border: "none",
            background: on ? ACCENT : "transparent",
            color: on ? "#fff" : T.label2,
            fontSize: 11, fontWeight: on ? 600 : 500, fontFamily: T.font,
            transition: "background .13s, color .13s",
          },
        }, o.label);
      }));
    }

    /*
     * 开关（2026-12-14 重做）。
     *
     * 三条要求：
     *   ① **只有开关本体响应** —— 它是独立 <button>，外面不包 <label>、不套 onClick；
     *      点卡片其它任何位置都不会切换它（按钮自己 stopPropagation 挡掉冒泡）；
     *   ② 尺寸够点：40×22，轨道与圆点都放大，不是 36×20 那种要瞄准的小目标；
     *   ③ 状态一眼可辨：关=暗底+细边，开=品牌渐变+光晕，不是只换深浅。
     */
    function Switch(props) {
      var on = !!props.checked;
      var disabled = !!props.disabled;
      return h("button", {
        type: "button",
        role: "switch",
        "aria-checked": on ? "true" : "false",
        "aria-label": props.label || "",
        title: props.title || props.label || "",
        disabled: disabled,
        onClick: function (ev) {
          /* 双保险：即使将来父容器加了 onClick，点开关也不会冒泡出去。 */
          ev.stopPropagation();
          if (!disabled && typeof props.onChange === "function") props.onChange(!on);
        },
        style: {
          position: "relative", flex: "0 0 auto", width: 40, height: 22, padding: 0, margin: 0,
          borderRadius: 999, cursor: disabled ? "not-allowed" : "pointer",
          border: "1px solid " + (on ? "transparent" : T.line2),
          background: on ? GRAD : T.bg3,
          boxShadow: on ? "0 2px 10px " + soft(ACCENT, 34) : "inset 0 1px 2px rgba(0,0,0,.16)",
          opacity: disabled ? 0.42 : 1,
          transition: "background .18s ease, border-color .18s ease, box-shadow .18s ease",
        },
      }, h("span", {
        style: {
          position: "absolute", top: 2, left: on ? 20 : 2, width: 18, height: 18,
          borderRadius: "50%",
          background: "#fff",
          boxShadow: "0 1px 3px rgba(0,0,0,.28)",
          transition: "left .18s cubic-bezier(.4,0,.2,1)",
        },
      }));
    }

    function Ring(props) {
      var ratio = Number(props.ratio);
      var R = 46;
      var C = 2 * Math.PI * R;
      var pct = isFinite(ratio) ? Math.max(0, Math.min(1, ratio)) : 0;
      var color = props.color || ACCENT;
      return h("svg", { width: 116, height: 116, viewBox: "0 0 116 116", style: { flex: "0 0 116px" } },
        h("circle", { cx: 58, cy: 58, r: R, fill: "none", stroke: soft(ACCENT, 14), strokeWidth: 9 }),
        h("circle", {
          cx: 58, cy: 58, r: R, fill: "none", stroke: color, strokeWidth: 9,
          strokeDasharray: C.toFixed(1), strokeDashoffset: (C * (1 - pct)).toFixed(1),
          strokeLinecap: "round", transform: "rotate(-90 58 58)",
        }),
        h("text", {
          x: 58, y: 57, textAnchor: "middle", dominantBaseline: "central", fill: T.label1,
          style: { fontSize: 17, fontWeight: 700, fontFamily: T.font },
        }, props.text),
        props.sub ? h("text", {
          x: 58, y: 74, textAnchor: "middle", dominantBaseline: "central", fill: T.label3,
          style: { fontSize: 9, fontFamily: T.font },
        }, props.sub) : null
      );
    }

    // 分布小条：标签 + 填充 + 计数。类型/信任/分层共用，避免三套写法各错一次。
    function MiniRow(props) {
      var max = Number(props.max) || 1;
      var pct = Math.max(0, Math.min(100, (Number(props.count) || 0) / max * 100));
      return h("div", { style: { display: "flex", alignItems: "center", gap: 8, marginBottom: 5 } },
        h("span", { style: { width: 7, height: 7, borderRadius: 4, background: props.color || ACCENT, flex: "0 0 7px" } }),
        h("span", { style: { width: 58, flex: "0 0 58px", fontSize: 11, color: T.label2 } }, props.label),
        h("div", { style: Object.assign({}, S.bar, { flex: 1, height: 5 }) },
          h("div", { style: Object.assign({}, S.barFill, { width: pct + "%", background: props.color || FILL }) })),
        h("span", { style: { width: 30, flex: "0 0 30px", textAlign: "right", fontSize: 11, color: T.label3, fontVariantNumeric: "tabular-nums" } }, String(props.count))
      );
    }

    function PageOverview(props) {
      var d = props.data;
      var o = d.overview || {};
      var disk = o.disk || {};
      var kinds = o.kinds || [];
      var layers = o.layers || [];
      var trusts = o.trusts || [];
      var events = d.events || [];
      var inj = d.injection || {};
      var maxKind = 1;
      for (var i = 0; i < kinds.length; i += 1) maxKind = Math.max(maxKind, kinds[i].count);
      var maxTrust = 1;
      for (var j = 0; j < trusts.length; j += 1) maxTrust = Math.max(maxTrust, trusts[j].count);

      // 近 7 天趋势：空库时后端返回 7 个 0 柱（而不是空数组），所以这里不用额外兜底文案。
      var trend = Array.isArray(d.trend) ? d.trend : [];
      var maxTrend = 1;
      for (var ti = 0; ti < trend.length; ti += 1) {
        maxTrend = Math.max(maxTrend, Number(trend[ti].memories) || 0, Number(trend[ti].events) || 0);
      }

      var stats = h("div", { style: S.grid },
        h(Stat, { label: "活跃记忆", value: o.memories, hint: (o.total || 0) + " 条含软删" }),
        h(Stat, { label: "关系边", value: o.edges, hint: "图谱连边数" }),
        h(Stat, { label: "收件箱", value: o.inbox, hint: o.inbox ? "有待确认的候选" : "没有待确认", tone: o.inbox ? T.warn : null }),
        h(Stat, { label: "画像", value: o.profileReady ? 1 : 0, hint: o.profileReady ? "已就绪" : "未到阈值" }),
        h(Stat, { label: "磁盘占用", value: Math.round((disk.totalBytes || 0) / 1024), hint: "KB · 本地 JSONL" })
      );

      return h(React.Fragment, null,
        h(SelfNote, null),
        h(Card, { title: "运行 KPI / 插件替你干了多少活（估算）" },
          h("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10 } },
            h(Stat, { label: "观测 turn", value: (d.metrics && typeof d.metrics.total === "number" ? d.metrics.total : (d.metrics && d.metrics.recent ? d.metrics.recent.length : 0)), hint: "累计观测 turn（最近 40 条用于明细）" }),
            h(Stat, {
              label: "整理次数",
              value: (Number(d.metrics && d.metrics.cleanup) || 0) + (Number(d.metrics && d.metrics.archive) || 0) + (Number(d.metrics && d.metrics.folds) || 0),
              hint: "注入 " + (Number(d.metrics && d.metrics.cleanup) || 0) + " · 归档 " + (Number(d.metrics && d.metrics.archive) || 0) + " · 折叠 " + (Number(d.metrics && d.metrics.folds) || 0),
            }),
            h(Stat, {
              label: "累计节省",
              value: Math.round(((Number(d.metrics && d.metrics.saving) || 0) + (Number(d.metrics && d.metrics.cleanupSaving) || 0) + (Number(d.metrics && d.metrics.archiveSaving) || 0)) / 100) / 10,
              hint: "千 token（按每次预估节省累加）",
            }),
            h(Stat, {
              label: "工具被调用",
              value: (d.toolStats && d.toolStats.calls) || 0,
              hint: Object.keys((d.toolStats && d.toolStats.byName) || {}).length + " 种工具用过",
            }))),
        h(Card, { title: "概览 / Overview" }, stats),
        /* v1.46.0：overview.lastEventAt 在 state 已算出、UI 从未读 —— 顺带显示「最近事件」。 */
        h(Card, { title: "近 7 天活动 / " + (trend.length || 0) + " 天" + (o.lastEventAt ? " · 最近事件 " + ago(o.lastEventAt) : "") },
          trend.length
            ? h("div", { style: { display: "grid", gridTemplateColumns: "repeat(" + trend.length + ", 1fr)", gap: 8, height: 120, alignItems: "end" } },
                trend.map(function (t) {
                  var mem = Number(t.memories) || 0;
                  var ev = Number(t.events) || 0;
                  return h("div", {
                    key: t.date,
                    title: String(t.date) + "：事件 " + ev + " 条 · 新增记忆 " + mem + " 条",
                    style: { display: "flex", flexDirection: "column", justifyContent: "flex-end", alignItems: "center", gap: 4, height: "100%", minWidth: 0 },
                  },
                    h("span", { style: { fontSize: 10, color: T.label3, fontVariantNumeric: "tabular-nums" } }, (ev + mem) ? String(ev + mem) : ""),
                    h("div", {
                      style: {
                        display: "flex", alignItems: "flex-end", justifyContent: "center", gap: 4,
                        height: "100%", width: "100%", padding: "0 2px", borderRadius: 5,
                        background: soft(ACCENT, 10),
                      },
                    },
                      h("i", { style: { display: "block", width: 20, minHeight: 3, borderRadius: "3px 3px 0 0", background: soft(ACCENT_2, 55), height: Math.round(ev / maxTrend * 100) + "%" } }),
                      h("i", { style: { display: "block", width: 20, minHeight: 3, borderRadius: "3px 3px 0 0", background: ACCENT, height: Math.round(mem / maxTrend * 100) + "%" } })),
                    h("span", { style: { fontSize: 10, color: T.label3, whiteSpace: "nowrap" } }, String(t.label || t.date)));
                }))
            : h(Empty, { text: "还没有活动数据" }),
          h("div", { style: { marginTop: 8, fontSize: 10, color: T.label3 } }, "深色柱 = 新增记忆 · 浅色柱 = 事件（L0 捕获）")),
        h("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 10 } },
          h(Card, { title: "记忆类型" },
            kinds.length
              ? kinds.map(function (k) {
                  return h(MiniRow, {
                    key: k.kind, label: KIND_ZH[k.kind] || k.kind, count: k.count, max: maxKind,
                    color: KIND_COLOR[k.kind] || ACCENT,
                  });
                })
              : h(Empty, { text: "还没有记忆。点右侧「记一条」，或在会话里让我 toolbox_remember。" })),
          h(Card, { title: "可信度分层" },
            h("div", { style: S.row },
              layers.map(function (l) {
                return h(Pill, { key: l.layer, title: "L1 原子 / L2 场景 / L3 画像" }, l.layer + " · " + l.count);
              })),
            h("div", { style: { height: 8 } }),
            trusts.length
              ? trusts.map(function (t) {
                  return h(MiniRow, {
                    key: t.trust, label: (TRUST_MARK[t.trust] || "?") + " " + (TRUST_ZH[t.trust] || t.trust),
                    count: t.count, max: maxTrust,
                    color: t.trust === "verified" ? T.ok : t.trust === "stale" ? T.warn : T.label2,
                  });
                })
              : h(Empty, { text: "没有可信度数据" }))
        ),
        h(Card, {
          title: "注入预览",
          right: h("span", { style: { marginLeft: "auto", display: "inline-flex", gap: 6 } },
            h(Pill, null, "字符 " + (inj.chars || 0)),
            h(Pill, null, "token ≈ " + (inj.tokens || 0)),
            h(Pill, null, "条目 " + ((inj.items || []).length)),
            inj.dropped ? h(Pill, { color: T.warn }, "裁剪 " + inj.dropped) : null),
        },
          h("div", { style: { fontSize: 11, color: T.label3, marginBottom: 6 } },
            "下一次 pre-step 会追加进你上下文的原文（最多 maxItems 条、maxChars 字符）。这是本项目唯一能让你直接看见「插件往上下文里塞了什么」的地方。"),
          inj.text ? h("pre", { style: S.pre }, inj.text) : h(Empty, { text: "现在没有可注入的记忆（库为空或检索无命中）" })),
        h(Card, { title: "最近事件 / L0 原始流" },
          events.length
            ? h("div", { style: { display: "flex", flexDirection: "column", gap: 4 } },
                events.slice(0, 10).map(function (e, idx) {
                  return h("div", { key: idx, style: { display: "flex", gap: 8, fontSize: 11, alignItems: "baseline" } },
                    h("span", { style: { color: T.label3, flex: "0 0 auto", fontFamily: T.mono, fontSize: 10 } }, String(e.at || "").slice(11, 19)),
                    h(Pill, { color: e.role === "user" ? ROLE_COLOR.user : ROLE_COLOR.assistant }, ROLE_ZH[e.role] || e.role || "?"),
                    h("span", { style: { color: T.label2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 } },
                      String(e.text || "").slice(0, 90)));
                }))
            : h(Empty, { text: "还没有捕获到消息流（每回合第一条非注入用户消息会被记一行）" }))
      );
    }

    // ---------- 页面：上下文 ----------

    function PageContext(props) {
      var d = props.data;
      var ctx = d.context || {};
      var summary = ctx.summary || {};
      var budget = ctx.budget || {};
      var plan = ctx.plan || {};
      var planMax = 1;
      for (var pi = 0; pi < (plan.plan || []).length; pi += 1) {
        planMax = Math.max(planMax, Number(plan.plan[pi].tokens) || 0);
      }
      var foldMsgS = useState(null);
      var foldMsg = foldMsgS[0], setFoldMsg = foldMsgS[1];
      // 折叠是「登记意图」：请求发生在两步之间，此刻没有将要发送的数组可改，
      // 真正改写发生在下一次 pre-step（服务端 pendingFold）。
      function doFold(max) {
        setFoldMsg("登记中…");
        fetchJson(API + "/fold", { method: "POST", body: { max: max, minTokens: 400, confirm: true } }).then(function (r) {
          var body = (r && r.data) || null;
          if (!r || !r.ok || (body && body.ok === false)) {
            setFoldMsg((body && body.error) || (r && r.error) || "折叠失败");
            return;
          }
          if (!body || !body.registered) {
            setFoldMsg((body && body.note) || "没有可折叠的条目");
            return;
          }
          setFoldMsg("已登记折叠 " + body.registered + " 条（预计省 " + body.saving + " token）：你下一次发消息时生效");
          if (typeof props.refresh === "function") props.refresh();
        });
      }
      // v1.10.0：登记恢复 surface 折叠（restoreFoldEvent 接线）—— 下一次 pre-step 生效。
      function restoreFold(archiveId) {
        setFoldMsg("登记恢复中…");
        fetchJson(API + "/surface-fold/restore", { method: "POST", body: { archiveId: archiveId } }).then(function (r) {
          var body = (r && r.data) || null;
          if (!r || !r.ok || (body && body.ok === false)) { setFoldMsg((body && body.error) || (r && r.error) || "恢复登记失败"); return; }
          setFoldMsg("已登记恢复 " + archiveId + "：下一次发消息时生效");
        });
      }
      var segments = summary.segments || [];
      var messages = summary.messages || [];
      var known = budget.available && Number(budget.windowTokens) > 0;
      var ratio = Number(budget.ratio);
      var level = budget.level || "unknown";
      var levelColor = level === "critical" ? T.bad : level === "warn" ? T.warn : level === "ok" ? T.ok : T.label3;
      var levelZh = { ok: "舒适", warn: "偏高", critical: "临界", unknown: "未知窗口", empty: "空" }[level] || level;
      var total = 1;
      for (var s = 0; s < segments.length; s += 1) total = Math.max(total, segments[s].tokens || 0);

      return h(React.Fragment, null,
        h(Card, { title: "上下文水位 / Context waterline" },
          h("div", { style: { display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap" } },
            h(Ring, {
              ratio: known ? ratio : 0,
              color: known ? levelColor : T.label3,
              text: known ? Math.round((ratio || 0) * 100) + "%" : "—",
              sub: known ? "已用" : "未设窗口",
            }),
            h("div", { style: { minWidth: 200, flex: 1, display: "flex", flexDirection: "column", gap: 6 } },
              h("div", { style: S.row },
                h(Pill, { color: levelColor }, "水位 " + levelZh),
                h(Pill, null, "已用 ≈ " + (budget.used || 0) + " token"),
                known ? h(Pill, null, "窗口 " + budget.windowTokens + " · 剩余 ≈ " + (budget.remaining || 0)) : null),
              known
                ? null
                : h(Notice, { tone: T.warn },
                    "窗口大小没配置，所以这里不显示百分比 —— 没有分母的百分比是假精度。",
                    h("div", { style: { marginTop: 3, color: T.label3 } }, "在「设置」里填 context.windowTokens（例如 128000）后即可显示真实水位。")),
              h("div", { style: { fontSize: 11, color: T.label3 } }, ctx.note || ""),
              h("div", { style: { fontSize: 11, color: T.label3 } },
                "token 为本地估算（CJK 按 0.9/字），不是模型分词器的精确值 —— 但比例可信，绝对值只作量级参考。")))),
        h("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 10 } },
          h(Card, { title: "分段占用" },
            segments.length
              ? segments.map(function (sg) {
                  var pct = Math.max(1, Math.round((sg.tokens || 0) / total * 100));
                  var col = ROLE_COLOR[sg.key] || T.label2;
                  return h("div", { key: sg.key, style: { marginBottom: 7 } },
                    h("div", { style: { display: "flex", justifyContent: "space-between", fontSize: 11, marginBottom: 2 } },
                      h("span", { style: { color: T.label2 } }, sg.label + " · " + (sg.count || 0) + " 条"),
                      h("span", { style: { color: T.label3, fontVariantNumeric: "tabular-nums" } }, "≈ " + (sg.tokens || 0) + " t")),
                    h("div", { style: Object.assign({}, S.bar, { height: 6 }) },
                      h("div", { style: Object.assign({}, S.barFill, { width: pct + "%", background: col }) })));
                })
              : h(Empty, { text: "还没有观测到消息：先在会话里发一句话" })),
          h(Card, {
            title: "压缩计划 / 折叠执行",
            right: h("span", { style: { marginLeft: "auto", display: "inline-flex", gap: 6 } },
              h("button", { style: Object.assign({}, S.btn, S.btnQuiet), onClick: function () { doFold(1); } }, "折最大的 1 条"),
              h("button", { style: Object.assign({}, S.btn, S.btnQuiet), onClick: function () { doFold(3); } }, "折 3 条")),
          },
            (plan.plan || []).length
              ? h("div", { style: { display: "flex", flexDirection: "column", gap: 8 } },
                  (plan.plan || []).map(function (p, idx) {
                    var tone = p.risk === "high" ? T.bad : p.risk === "medium" ? T.warn : T.label2;
                    var w = Math.max(3, Math.round((Number(p.tokens) || 0) / planMax * 100));
                    return h("div", { key: idx },
                      h("div", { style: { display: "flex", gap: 8, alignItems: "baseline", fontSize: 11, flexWrap: "wrap" } },
                        h(Pill, { color: tone }, p.risk === "high" ? "高风险" : p.risk === "medium" ? "中" : "低"),
                        h("span", { style: { color: T.label1 } }, "第 " + ((p.index || 0) + 1) + " 条"),
                        h("span", { style: { color: T.label3, fontVariantNumeric: "tabular-nums" } }, "≈ " + (p.tokens || 0) + " t"),
                        h("span", { style: { marginLeft: "auto", color: T.label3 } },
                          "可省 ≈ " + Math.max(0, (p.tokens || 0) - 80) + " t · " + (p.action || ""))),
                      h("div", { style: Object.assign({}, S.bar, { height: 6, marginTop: 4 }) },
                        h("div", { style: Object.assign({}, S.barFill, { width: w + "%", background: tone }) })));
                  }),
                  h("div", { style: { marginTop: 2, fontSize: 11, color: T.label3 } }, plan.note || ""))
              : h(Empty, { text: "没有需要压缩的部分" }),
            foldMsg ? h("div", { style: { marginTop: 6, fontSize: 11, color: T.label2 } }, foldMsg) : null)),
        (function () {
          var sf = d.surfaceFold || null;
          var sfRows = sf && Array.isArray(sf.applied) ? sf.applied : [];
          var sfTotal = sf && sf.total ? sf.total : null;
          return h(Card, { title: "surface 真折叠 / Surface fold" },
            sf
              ? h("div", { style: { display: "flex", flexDirection: "column", gap: 6 } },
                  h("div", { style: S.row },
                    h(Pill, null, "累计 " + ((sfTotal && sfTotal.count) || 0) + " 条"),
                    h(Pill, null, "省 ≈ " + ((sfTotal && sfTotal.savedChars) || 0) + " 字符"),
                    h(Pill, { color: T.label3 }, "触发 " + (sf.why || "?"))),
                  h("div", { style: { fontSize: 11, color: T.label3 } },
                    "最近一次 " + String(sf.at || "") + " · 水位 " + (sf.level || "—") +
                    " · 已用 " + (sf.used || 0) + (sf.windowTokens ? (" / " + sf.windowTokens) : "")),
                  sfRows.length
                    ? sfRows.map(function (r, i) {
                        return h("div", { key: "sf" + i, style: { fontSize: 11, display: "flex", gap: 8, flexWrap: "wrap" } },
                          h("span", { style: { color: T.label3, fontFamily: T.mono } }, "seq " + r.seq),
                          r.error
                            ? h("span", { style: { color: T.bad } }, "失败：" + r.error)
                            : h("span", { style: { color: T.label2 } }, (r.chars || 0) + " → " + (r.newChars || 0) + " 字符 · newSeq " + (r.newSeq == null ? "?" : r.newSeq) + (r.archiveId ? (" · 存档 " + r.archiveId) : "")),
                          r.archiveId
                            ? h("button", { style: Object.assign({}, S.btn, S.btnQuiet), onClick: function () { restoreFold(r.archiveId); } }, "恢复原文")
                            : null);
                      })
                    : h("div", { style: { fontSize: 11, color: T.label3 } }, "最近一次没有成功折叠（可能被宿主拒绝，看上面的 error）"))
              : h(Empty, { text: "还没有 surface 折叠记录：设置 →「自动折叠 / Auto Fold」打开「启用 surface 历史折叠」，水位到档位后才会折（没配窗口时按开关直接放行）" }));
        })(),
        h(Card, { title: "消息清单 · " + messages.length + " 条（含插件注入）" },
          messages.length
            ? h("div", { style: { display: "flex", flexDirection: "column", gap: 3 } },
                messages.map(function (m) {
                  var col = m.injected ? ROLE_COLOR.injected : (ROLE_COLOR[m.role] || T.label2);
                  return h("div", {
                    key: m.index,
                    style: {
                      display: "flex", gap: 8, alignItems: "baseline", padding: "3px 6px", borderRadius: 6,
                      background: m.injected ? soft(ROLE_COLOR.injected, 7) : "transparent",
                    },
                  },
                    h("span", { style: { color: T.label3, fontFamily: T.mono, fontSize: 10, flex: "0 0 26px" } }, "#" + m.index),
                    h(Pill, { color: col }, m.injected ? "注入" : (m.roleZh || m.role)),
                    h("span", { style: { color: T.label3, fontVariantNumeric: "tabular-nums", flex: "0 0 54px" } }, "≈" + m.tokens + " t"),
                    h("span", { style: { color: T.label2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 } },
                      m.empty ? "（空内容）" : m.preview));
                }))
            : h(Empty, { text: "暂无消息快照" }))
      );
    }

    // ---------- 页面：记忆库 ----------

    function fieldStyle() { return Object.assign({}, S.input, { width: "100%" }); }

    function Labeled(props) {
      return h("label", { style: { display: "flex", flexDirection: "column", gap: 3, minWidth: 0 } },
        h("span", { style: { fontSize: 10, color: T.label3, letterSpacing: 0.2 } }, props.label),
        props.children);
    }

    function blankDraft() {
      return { title: "", text: "", kind: "fact", trust: "stated", scope: "global", tags: "", pinned: false, evidence: "" };
    }

    function draftOf(m) {
      return {
        title: m.title || "", text: m.text || "", kind: m.kind || "fact", trust: m.trust || "stated",
        scope: m.scope || "global", tags: (m.tags || []).join(", "), pinned: !!m.pinned,
        evidence: m.evidence || "",
      };
    }

    function MemoryForm(props) {
      var draft = props.draft;
      var set = props.onChange;
      var disabled = props.busy;
      function upd(key) {
        return function (ev) {
          var v = ev && ev.target ? (ev.target.type === "checkbox" ? ev.target.checked : ev.target.value) : ev;
          var next = Object.assign({}, draft);
          next[key] = v;
          set(next);
        };
      }
      return h("div", { style: { display: "flex", flexDirection: "column", gap: 8, marginTop: 8 } },
        h("div", { style: { display: "grid", gridTemplateColumns: "2fr 1fr 1fr", gap: 8 } },
          h(Labeled, { label: "标题（可空，检索主要看正文）" },
            h("input", { style: fieldStyle(), value: draft.title, onChange: upd("title"), placeholder: "一句话概括" })),
          h(Labeled, { label: "类型" },
            h("select", { style: fieldStyle(), value: draft.kind, onChange: upd("kind") },
              KINDS.map(function (k) { return h("option", { key: k, value: k }, KIND_ZH[k] || k); }))),
          h(Labeled, { label: "可信度" },
            h("select", { style: fieldStyle(), value: draft.trust, onChange: upd("trust") },
              TRUSTS.map(function (t) { return h("option", { key: t, value: t }, TRUST_MARK[t] + " " + TRUST_ZH[t]); })))),
        h(Labeled, { label: "正文（这就是会进上下文的内容，写短、写具体）" },
          h("textarea", {
            style: Object.assign({}, fieldStyle(), { minHeight: 64, resize: "vertical", lineHeight: 1.55 }),
            value: draft.text, onChange: upd("text"), placeholder: "例：本项目产物一律落在 work/ 下，不写项目外目录",
          })),
        h("div", { style: { display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 } },
          h(Labeled, { label: "作用域（global / project:名 / session:名 / custom:名）" },
            h("input", { style: fieldStyle(), value: draft.scope, onChange: upd("scope"), placeholder: "global" })),
          h(Labeled, { label: "标签（逗号分隔）" },
            h("input", { style: fieldStyle(), value: draft.tags, onChange: upd("tags"), placeholder: "dsh, ui" })),
          h(Labeled, { label: "证据（trust=有证据 时必填）" },
            h("input", { style: fieldStyle(), value: draft.evidence, onChange: upd("evidence"), placeholder: "文件:行号 / 命令输出" }))),
        h("div", { style: S.row },
          h("label", { style: { display: "inline-flex", gap: 5, alignItems: "center", fontSize: 11, color: T.label2 } },
            h(Switch, { checked: !!draft.pinned, onChange: upd("pinned"), label: "钉住" }), "钉住（每回合优先注入）"),
          h("span", { style: { flex: 1 } }),
          h("button", { style: S.btnQuiet ? Object.assign({}, S.btn, S.btnQuiet) : S.btn, onClick: props.onCancel, disabled: disabled }, "取消"),
          h("button", { style: Object.assign({}, S.btn, S.btnPrimary), onClick: props.onSave, disabled: disabled }, disabled ? "保存中…" : "保存")),
        props.trouble ? h(Notice, { tone: T.bad, mark: "×" }, props.trouble) : null
      );
    }

    /*
 * 本会话历史（2026-12-13 加）：会话内嵌专用页。
 *
 * 职责划分：**会话内嵌只回答「这一次对话现在怎么样」**，不回答「我的库整体怎么样」。
 * 所以这一页只读 /history（当前会话的轮次索引 / 阶段树 / 连贯段），
 * 而全库的会话列表在左侧边栏的「会话」页。
 */
function PageSessionHistory() {
  var modeS = useState("index");
  var dataS = useState(null);
  var errS = useState(null);
  var busyS = useState(false);
  var qS = useState("");
  var mode = modeS[0], setMode = modeS[1];
  var data = dataS[0], setData = dataS[1];
  var err = errS[0], setErr = errS[1];
  var busy = busyS[0], setBusy = busyS[1];
  var q = qS[0], setQ = qS[1];

  function load(m, query) {
    setBusy(true); setErr(null);
    var url = "/history?mode=" + encodeURIComponent(m || mode);
    if (query) url += "&query=" + encodeURIComponent(query);
    fetchJson(API + url).then(function (r) {
      setBusy(false);
      if (r.ok && r.data && r.data.ok) { setData(r.data); }
      else { setErr((r.data && r.data.error) || r.error || "读取失败"); }
    }).catch(function (e) { setBusy(false); setErr(String(e && e.message ? e.message : e)); });
  }

  useEffect(function () { load("index"); }, []);

  var tabs = [
    { k: "index", label: "轮次索引" },
    { k: "tree", label: "阶段树" },
    { k: "segment", label: "连贯段" },
  ];

  return h("div", { style: { display: "flex", flexDirection: "column", gap: 10 } },
    h(Card, { title: "本会话历史" },
      h("div", { style: { display: "flex", gap: 6, marginBottom: 8, flexWrap: "wrap" } },
        tabs.map(function (t) {
          return h("button", {
            key: t.k,
            style: Object.assign({}, S.btn, mode === t.k ? { borderColor: BRAND.b, color: BRAND.b } : null),
            onClick: function () { setMode(t.k); if (t.k === "segment") { load("segment", q); } else { load(t.k); } },
          }, t.label);
        }),
        mode === "segment" ? h("input", {
          style: Object.assign({}, S.input, { flex: "1 1 120px", minWidth: 100 }),
          placeholder: "要找回哪段讨论…",
          value: q,
          onChange: function (e) { setQ(e.target.value); },
          onKeyDown: function (e) { if (e.key === "Enter") load("segment", q); },
        }) : null,
      ),
      busy ? h("div", { style: { color: T.label3, fontSize: 11 } }, "读取中…") : null,
      err ? h(Notice, { tone: T.bad, children: err }) : null,
      data ? h("div", { style: { display: "flex", gap: 8, marginBottom: 8 } },
        h(Stat, { label: "总轮数", value: data.total || 0, hint: data.chars ? (data.chars / 1024 / 1024).toFixed(1) + " MB 原文" : "" }),
        h(Stat, { label: "模式", value: data.mode || mode, hint: data.mode === "tree" ? "阶段树压缩 2.4 倍" : "" }),
      ) : null,
      mode === "segment" && data && data.seg
        ? h("div", null,
            h("div", { style: { fontSize: 11, color: T.label3, marginBottom: 6 } },
              "命中 T" + data.seg.from + "-T" + data.seg.to + " · 相关度 " + data.seg.score),
            (data.seg.turns || []).map(function (t) {
              return h("div", { key: "t" + t.turn, style: { marginBottom: 6, paddingLeft: 8, borderLeft: "2px solid " + soft(BRAND.b, 40) } },
                h("div", { style: { fontSize: 11, color: BRAND.b } }, "T" + t.turn),
                h("div", { style: { fontSize: 11, color: T.label2 } }, String(t.user || "").slice(0, 140)),
              );
            }),
          )
        : null,
      mode !== "segment" && data && (data.lines || []).length
        ? h("div", { style: { fontFamily: "monospace", fontSize: 10.5, color: T.label2, lineHeight: 1.7, whiteSpace: "pre-wrap" } },
            (data.lines || []).join("\n"))
        : null,
      mode !== "segment" && data && !(data.lines || []).length ? h(Empty, { text: "这个会话还没有足够轮次" }) : null,
    ),
  );
}

/*
 * 本会话记忆（2026-12-13 加）：只显示这个会话写入或 scope=session:* 的记忆。
 *
 * 和「记忆库」页的区别：那一页是全库（左侧边栏的职责），这一页只看本会话的产物。
 */
function PageSessionMemories(props) {
  var dataS = useState(null);
  var errS = useState(null);
  var busyS = useState(false);
  var data = dataS[0], setData = dataS[1];
  var err = errS[0], setErr = errS[1];
  var busy = busyS[0], setBusy = busyS[1];

  var sessionId = (props && props.sessionId) || "";

  function load() {
    setBusy(true); setErr(null);
    var url = "/memories?limit=50";
    if (sessionId) url += "&session=" + encodeURIComponent(sessionId);
    fetchJson(API + url).then(function (r) {
      setBusy(false);
      if (r.ok && r.data && r.data.ok) setData(r.data);
      else setErr((r.data && r.data.error) || r.error || "读取失败");
    }).catch(function (e) { setBusy(false); setErr(String(e && e.message ? e.message : e)); });
  }
  useEffect(function () { load(); }, [sessionId]);

  var rows = (data && data.memories) || [];
  return h(Card, { title: "本会话记忆", right: data ? h(Pill, null, rows.length + " 条") : null },
    busy ? h("div", { style: { color: T.label3, fontSize: 11 } }, "读取中…") : null,
    err ? h(Notice, { tone: T.bad, children: err }) : null,
    !busy && !rows.length ? h(Empty, { text: sessionId ? "本会话还没有写入记忆" : "拿不到会话 id，显示的是全库" }) : null,
    rows.map(function (m) {
      return h("div", { key: m.id, style: { padding: "7px 0", borderBottom: "1px solid " + T.line1 } },
        h("div", { style: { display: "flex", gap: 6, alignItems: "center", marginBottom: 2 } },
          h(Pill, { color: BRAND.a }, m.kind),
          h("span", { style: { fontSize: 10, color: T.label3 } }, m.scope),
          m.pinned ? h(Pill, { color: T.warn }, "置顶") : null,
          h("span", { style: { fontSize: 10, color: T.label3, marginLeft: "auto" } }, m.chars + " 字"),
        ),
        h("div", { style: { fontSize: 11, color: T.label2, lineHeight: 1.6 } }, String(m.text || "").slice(0, 200)),
      );
    }),
  );
}

function PageMemories(props) {
      var d = props.data;
      var rows = d.memories || [];
      var qS = useState("");
      var kindS = useState("");
      var trustS = useState("");
      var pinS = useState(false);
      var editS = useState(null);
      var busyS = useState(false);
      var troubleS = useState(null);
      var flashS = useState(null);
      var killS = useState(null);
      var reasonS = useState("");
      var conflictS = useState(null);
      var conflictOpenS = useState(false);
      var sortS = useState("updated");

      var q = qS[0], setQ = qS[1];
      var fKind = kindS[0], setFKind = kindS[1];
      var fTrust = trustS[0], setFTrust = trustS[1];
      var fPin = pinS[0], setFPin = pinS[1];
      var edit = editS[0], setEdit = editS[1];
      var busy = busyS[0], setBusy = busyS[1];
      var trouble = troubleS[0], setTrouble = troubleS[1];
      var flash = flashS[0], setFlash = flashS[1];
      var killId = killS[0], setKillId = killS[1];
      var reason = reasonS[0], setReason = reasonS[1];
      var conflicts = conflictS[0], setConflicts = conflictS[1];
      var conflictOpen = conflictOpenS[0], setConflictOpen = conflictOpenS[1];
      var sortBy = sortS[0], setSortBy = sortS[1];

      var filtered = useMemo(function () {
        var needle = q.trim().toLowerCase();
        var list = rows.filter(function (m) {
          if (fKind && m.kind !== fKind) return false;
          if (fTrust && m.trust !== fTrust) return false;
          if (fPin && !m.pinned) return false;
          if (!needle) return true;
          var hay = ((m.title || "") + " " + (m.text || "") + " " + (m.tags || []).join(" ") + " " + (m.scope || "")).toLowerCase();
          return hay.indexOf(needle) >= 0;
        });
        /* v1.40.0：rows 默认按 updatedAt 降序；这里提供用户可切换的排序，
           显著性/使用次数此前在 state 里有值但列表无法按它排。 */
        list.sort(function (a, b) {
          if (sortBy === "updatedAsc") return String(a.updatedAt || "").localeCompare(String(b.updatedAt || ""));
          if (sortBy === "salience") return (Number(b.salience) || 0) - (Number(a.salience) || 0);
          if (sortBy === "useCount") return (Number(b.useCount) || 0) - (Number(a.useCount) || 0);
          if (sortBy === "pinned") return (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || String(b.updatedAt || "").localeCompare(String(a.updatedAt || ""));
          return String(b.updatedAt || "").localeCompare(String(a.updatedAt || ""));
        });
        return list;
      }, [rows, q, fKind, fTrust, fPin, sortBy]);

      function submit() {
        if (!edit) return;
        var draft = edit.draft;
        if (!String(draft.text || "").trim()) { setTrouble("正文不能为空。"); return; }
        if (draft.trust === "verified" && !String(draft.evidence || "").trim()) {
          setTrouble("可信度选了「有证据」，就必须填证据 —— 降级不丢人，冒充才丢人。");
          return;
        }
        setBusy(true);
        setTrouble(null);
        var payload = {
          action: edit.id ? "update" : "save",
          id: edit.id || undefined,
          text: draft.text,
          title: draft.title || undefined,
          kind: draft.kind,
          trust: draft.trust,
          scope: draft.scope || "global",
          tags: String(draft.tags || "").split(",").map(function (x) { return x.trim(); }).filter(Boolean),
          pinned: !!draft.pinned,
          evidence: draft.evidence || undefined,
        };
        if (edit.id) {
          payload = {
            action: "update", id: edit.id,
            patch: {
              text: draft.text, title: draft.title, kind: draft.kind, trust: draft.trust,
              scope: draft.scope || "global",
              tags: String(draft.tags || "").split(",").map(function (x) { return x.trim(); }).filter(Boolean),
              pinned: !!draft.pinned, evidence: draft.evidence,
            },
          };
        }
        fetchJson(API + "/memory", { method: "POST", body: payload }).then(function (r) {
          setBusy(false);
          if (!r.ok || (r.data && r.data.ok === false)) {
            setTrouble((r.data && r.data.error) || r.error || "保存失败");
            return;
          }
          setEdit(null);
          setFlash(edit.id ? "已更新" : "已写入一条记忆");
          props.refresh();
        });
      }

      function remove(id, reason) {
        setBusy(true);
        fetchJson(API + "/memory", { method: "POST", body: { action: "forget", id: id, reason: reason } }).then(function (r) {
          setBusy(false);
          setKillId(null);
          if (!r.ok || (r.data && r.data.ok === false)) {
            setFlash((r.data && r.data.error) || r.error || "删除失败");
            return;
          }
          setFlash("已软删 " + id + "（可恢复：数据文件里只是打了 tombstone）");
          props.refresh();
        });
      }

      return h(React.Fragment, null,
        h(Card, { title: "记忆库 / " + filtered.length + " ∕ " + rows.length + " 条" },
          h("div", { style: S.row },
            h("input", {
              style: Object.assign({}, S.input, { flex: 1, minWidth: 140 }),
              placeholder: "搜索标题、正文、标签、作用域…",
              value: q, onChange: function (e) { setQ(e.target.value); },
            }),
            h("select", { style: S.input, value: fKind, onChange: function (e) { setFKind(e.target.value); } },
              h("option", { value: "" }, "全部类型"),
              KINDS.map(function (k) { return h("option", { key: k, value: k }, KIND_ZH[k] || k); })),
            h("select", { style: S.input, value: fTrust, onChange: function (e) { setFTrust(e.target.value); } },
              h("option", { value: "" }, "全部可信度"),
              TRUSTS.map(function (t) { return h("option", { key: t, value: t }, TRUST_MARK[t] + " " + TRUST_ZH[t]); })),
            h("label", { style: { display: "inline-flex", gap: 5, alignItems: "center", fontSize: 11, color: T.label2 } },
              h(Switch, { checked: fPin, onChange: function (next) { setFPin(next); }, label: "只看钉住" }), "只看钉住"),
            h("select", { style: Object.assign({}, S.input, { width: 116 }), value: sortBy, "aria-label": "排序", title: "排序", onChange: function (e) { setSortBy(e.target.value); } },
              h("option", { value: "updated" }, "最近更新"),
              h("option", { value: "updatedAsc" }, "最早更新"),
              h("option", { value: "salience" }, "显著性高→低"),
              h("option", { value: "useCount" }, "使用次数多→少"),
              h("option", { value: "pinned" }, "钉住优先")),
            h("button", { style: Object.assign({}, S.btn, S.btnPrimary), onClick: function () { setEdit({ id: null, draft: blankDraft() }); setTrouble(null); } }, "记一条")),
          /* v1.35.0：内核已有 /export 与 /conflicts，此前内嵌面板无入口。 */
          h("div", { style: { display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 } },
            h("a", { href: API + "/export?format=json", download: "dsh-toolbox-memories.json", style: Object.assign({}, S.btn, S.btnQuiet, { height: 26, textDecoration: "none" }) }, "导出 JSON"),
            h("button", { type: "button", style: Object.assign({}, S.btn, S.btnQuiet, { height: 26 }), onClick: function () {
              var next = !conflictOpen; setConflictOpen(next);
              if (next && conflicts == null) {
                fetchJson(API + "/conflicts?limit=20").then(function (r) {
                  var d2 = r && r.data ? r.data : r;
                  setConflicts(d2 && d2.ok ? d2 : { ok: false, pairs: [], error: (d2 && d2.error) || "读取失败" });
                });
              }
            } }, conflictOpen ? "收起矛盾" : "矛盾检查")),
          conflictOpen ? h("div", { style: Object.assign({}, S.card, { marginTop: 6 }) },
            h("div", { style: S.cardTitle }, "矛盾记忆对"),
            /* v1.48.0：/conflicts 返回 scanned/comparisons（扫描条数/比较对数），v1.35.0 只显示了 pairs。 */
            conflicts && conflicts.ok ? h("div", { style: { fontSize: 10, color: T.label3, marginBottom: 4 } },
              "扫描 " + (Number(conflicts.scanned) || 0) + " 条 · 比较 " + (Number(conflicts.comparisons) || 0) + " 对") : null,
            !conflicts ? h("div", { style: { fontSize: 11, color: T.label3 } }, "加载中…")
              : (!conflicts.ok || !conflicts.pairs || !conflicts.pairs.length)
                ? h("div", { style: { fontSize: 11, color: T.label3 } }, String(conflicts.error || "没有发现矛盾记忆对。"))
                : h("div", { style: { display: "flex", flexDirection: "column", gap: 5 } },
                    conflicts.pairs.map(function (p, i) {
                      return h("div", { key: "cf" + i, style: { fontSize: 11, color: T.label2, lineHeight: 1.5 } },
                        "· " + String(p.why || "矛盾") + " ｜ " + String((p.a && (p.a.text || p.a.id)) || "").slice(0, 60) + " ↔ " + String((p.b && (p.b.text || p.b.id)) || "").slice(0, 60));
                     }))) : null,
          flash ? h("div", { style: { fontSize: 11, color: T.ok, marginTop: 6 } }, flash) : null,
          edit && !edit.id ? h(MemoryForm, {
            draft: edit.draft, busy: busy, trouble: trouble,
            onChange: function (next) { setEdit({ id: null, draft: next }); },
            onSave: submit,
            onCancel: function () { setEdit(null); setTrouble(null); },
          }) : null,
          h("div", { style: { display: "flex", flexDirection: "column", gap: 4, marginTop: 10 } },
            filtered.length
              ? filtered.map(function (m) {
                  var col = KIND_COLOR[m.kind] || T.label2;
                  var open = edit && edit.id === m.id;
                  return h("div", { key: m.id, style: { borderTop: "1px solid " + T.line1, paddingTop: 6 } },
                    h("div", {
                      style: { display: "flex", gap: 8, alignItems: "baseline", cursor: "pointer" },
                      onClick: function () { setEdit(open ? null : { id: m.id, draft: draftOf(m) }); setTrouble(null); setKillId(null); },
                    },
                      h("span", { style: { color: m.trust === "verified" ? T.ok : m.trust === "stale" ? T.warn : T.label3, flex: "0 0 auto", fontWeight: 700 } }, TRUST_MARK[m.trust] || "?"),
                      h("span", { style: { color: T.label1, flex: "1 1 auto", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } },
                        (m.title ? m.title + " — " : "") + String(m.text || "").slice(0, 110)),
                      m.pinned ? h(Pill, { color: T.warn }, "钉住") : null,
                      h(Pill, { color: col }, KIND_ZH[m.kind] || m.kind),
                      m.origin ? h(Pill, null, "源:" + m.origin) : null,
                      h(Pill, null, m.layer || "L1"),
                      h(Pill, null, m.scope && m.scope !== "global" ? m.scope : "全局"),
                      h("span", { style: { color: T.label3, fontSize: 10, flex: "0 0 auto", fontVariantNumeric: "tabular-nums" } }, ago(m.updatedAt || m.createdAt))),
                    open ? h(React.Fragment, null,
                      h(MemoryForm, {
                        draft: edit.draft, busy: busy, trouble: trouble,
                        onChange: function (next) { setEdit({ id: m.id, draft: next }); },
                        onSave: submit,
                        onCancel: function () { setEdit(null); setTrouble(null); },
                      }),
                      h("div", { style: S.row },
                        h("span", { style: Object.assign({}, S.mono, { color: T.label3 }) }, m.id),
                        m.salienceSource ? h("span", { style: { color: T.label3, fontSize: 10 } }, "salienceSource=" + m.salienceSource) : null,
                        /* 2026-12-17（v1.55.0）engram maturation：记忆成熟度可见。 */
                        m.maturity ? h("span", { style: { color: T.label3, fontSize: 10 } }, "成熟度=" + m.maturity) : null,
                        m.sourceSummary ? h("span", { style: { color: T.label3, fontSize: 10 }, title: JSON.stringify(m.sourceSummary) }, "来源:" + [m.sourceSummary.kind, m.sourceSummary.sessionId || m.sourceSummary.tool || m.sourceSummary.inboxId || m.sourceSummary.goalId].filter(Boolean).join("/")) : null,
                        h("span", { style: { flex: 1 } }),
                        killId === m.id
                          ? h("span", { style: S.row },
                              h("input", {
                                style: Object.assign({}, S.input, { width: 180 }),
                                placeholder: "删除原因（必填，写进审计）",
                                value: reason,
                                onChange: function (e) { setReason(e.target.value); },
                              }),
                              h("button", { style: S.btn, disabled: busy, onClick: function () { remove(m.id, reason); } }, "确认删除"),
                              h("button", { style: Object.assign({}, S.btn, S.btnQuiet), onClick: function () { setKillId(null); setReason(""); } }, "取消"))
                          : h("button", { style: Object.assign({}, S.btn, S.btnQuiet), onClick: function () { setKillId(m.id); } }, "删除"))
                    ) : null);
                })
              : h(Empty, { text: rows.length ? "当前筛选下没有匹配" : "库还是空的" })))
      );
    }

    // ---------- 页面：关系图 ----------

    // 自写力导向（Fruchterman-Reingold），不引第三方库：宿主 bundle 里没有 d3，
    // 也不能为了画一张图去加一个 100KB 依赖。节点数上限 240，单次布局是毫秒级。
    function layoutGraph(nodes, edges, w, h) {
      var pos = {};
      var n = nodes.length;
      if (!n) return pos;
      var cx = w / 2, cy = h / 2;
      var i, j;
      // 度数：孤立节点（没有任何边）不参与力导向。它们没有引力约束，只受斥力，
      // 参与迭代的结果就是被推到画布四个角落。改成沿外环排列，语义也更准：这些还没连上。
      var deg = {};
      for (i = 0; i < n; i += 1) deg[nodes[i].id] = 0;
      var E = [];
      for (j = 0; j < edges.length; j += 1) {
        var e0 = edges[j];
        if (deg[e0.from] == null || deg[e0.to] == null || e0.from === e0.to) continue;
        deg[e0.from] += 1;
        deg[e0.to] += 1;
        E.push(e0);
      }
      var linked = [], iso = [];
      for (i = 0; i < n; i += 1) {
        if (deg[nodes[i].id] > 0) linked.push(nodes[i].id); else iso.push(nodes[i].id);
      }
      var m = linked.length;
      var startR = Math.min(w, h) * 0.3;
      for (i = 0; i < n; i += 1) {
        var a0 = (i / n) * Math.PI * 2;
        pos[nodes[i].id] = { x: cx + startR * Math.cos(a0), y: cy + startR * Math.sin(a0) };
      }
      var k = Math.sqrt((w * h) / Math.max(m, 1)) * 0.7;
      var iters = m > 120 ? 200 : 420;
      var temp = k * 0.85;
      for (var it = 0; it < iters; it += 1) {
        var disp = {};
        for (i = 0; i < m; i += 1) disp[linked[i]] = { x: 0, y: 0 };
        for (var ai = 0; ai < m; ai += 1) {
          var ida = linked[ai], pa = pos[ida];
          for (var bi = ai + 1; bi < m; bi += 1) {
            var idb = linked[bi], pb = pos[idb];
            var dx = pa.x - pb.x, dy = pa.y - pb.y;
            var d = Math.sqrt(dx * dx + dy * dy) + 0.01;
            var f = (k * k) / d;
            disp[ida].x += (dx / d) * f; disp[ida].y += (dy / d) * f;
            disp[idb].x -= (dx / d) * f; disp[idb].y -= (dy / d) * f;
          }
        }
        for (var ei = 0; ei < E.length; ei += 1) {
          var ed = E[ei];
          var ea = pos[ed.from], eb = pos[ed.to];
          var ddx = eb.x - ea.x, ddy = eb.y - ea.y;
          var dd = Math.sqrt(ddx * ddx + ddy * ddy) + 0.01;
          var wgt = Number(ed.weight) || 0.6;
          var sp = ((dd * dd) / k) * 0.85 * wgt;
          disp[ed.from].x += (ddx / dd) * sp; disp[ed.from].y += (ddy / dd) * sp;
          disp[ed.to].x -= (ddx / dd) * sp; disp[ed.to].y -= (ddy / dd) * sp;
        }
        var lim = Math.max(1, temp);
        for (var qi = 0; qi < m; qi += 1) {
          var qid = linked[qi], pq = pos[qid], dv = disp[qid];
          pq.x += Math.max(-lim, Math.min(lim, dv.x));
          pq.y += Math.max(-lim, Math.min(lim, dv.y));
          pq.x += (cx - pq.x) * 0.0012;
          pq.y += (cy - pq.y) * 0.0012;
          pq.x = Math.max(16, Math.min(w - 16, pq.x));
          pq.y = Math.max(16, Math.min(h - 16, pq.y));
        }
        temp *= 0.985;
      }
      // 归一化：只对连通节点做，缩到画布中间约 66%，给外环孤岛留位置
      if (m > 0) {
        var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        for (i = 0; i < m; i += 1) {
          var q0 = pos[linked[i]];
          if (q0.x < minX) minX = q0.x;
          if (q0.x > maxX) maxX = q0.x;
          if (q0.y < minY) minY = q0.y;
          if (q0.y > maxY) maxY = q0.y;
        }
        var padX = w * 0.17, padY = h * 0.17;
        var spanX = Math.max(1e-6, maxX - minX), spanY = Math.max(1e-6, maxY - minY);
        var s = Math.min((w - padX * 2) / spanX, (h - padY * 2) / spanY, 1.25);
        for (i = 0; i < m; i += 1) {
          var q1 = pos[linked[i]];
          q1.x = padX + (q1.x - minX) * s + ((w - padX * 2) - spanX * s) / 2;
          q1.y = padY + (q1.y - minY) * s + ((h - padY * 2) - spanY * s) / 2;
        }
      }
      // 孤立节点：沿椭圆外环均匀排布
      if (iso.length) {
        var rx = Math.max(90, w / 2 - 96), ry = Math.max(64, h / 2 - 66);
        for (i = 0; i < iso.length; i += 1) {
          var ang = (i / iso.length) * Math.PI * 2 - Math.PI / 2;
          pos[iso[i]].x = cx + Math.cos(ang) * rx;
          pos[iso[i]].y = cy + Math.sin(ang) * ry;
        }
      }
      return pos;
    }

    // canvas 里不能用 CSS 变量（getContext 不认识 var()），所以这里用固定十六进制。
    // 取的是中等亮度：浅色主题下是灰线不是白线，深色主题下也不是黑线，两边都看得见。
    var CANVAS_EDGE = "rgba(138,148,166,0.42)";
    var CANVAS_EDGE_BAD = "rgba(196,58,44,0.62)";
    var CANVAS_EDGE_HOT = "rgba(124,135,152,0.92)";
    // 图谱画布的标签色。原来是纯灰（#6b7280 / #7c8798），在深空底上几乎糊掉；
    // 换成带色温的蓝紫，既保留「弱化」的层级关系，又不会在深色上一片灰。
    var CANVAS_LABEL = "#7b8fd4";
    var CANVAS_SEL = "#a8c6ff";
    var CANVAS_PLATE = "rgba(128,128,128,0.16)"; // 标签底衬：中性半透明，深浅主题都能垫出可读性

    // 连通分量（社区）检测：并查集。为什么不做 Louvain：DSH 插件工具箱的图稀疏（几十到几百节点），
    // 连通分量已经能把「孤岛 vs 主干」分清楚，引入复杂度换不来可读性。
    var CLUSTER_COLORS = ["#a855f7", "#00f0ff", "#ff2d95", "#00ffa3", "#ffb800", "#ff3860", "#3ea0ff", "#a3e635"];

    function communitiesOf(nodes, edges) {
      var parent = {};
      for (var i = 0; i < nodes.length; i += 1) parent[nodes[i].id] = nodes[i].id;
      function find(x) {
        var cur = x;
        while (parent[cur] !== cur) cur = parent[cur];
        var walk = x;
        while (parent[walk] !== cur) { var next = parent[walk]; parent[walk] = cur; walk = next; }
        return cur;
      }
      for (var j = 0; j < edges.length; j += 1) {
        var e = edges[j];
        if (parent[e.from] === undefined || parent[e.to] === undefined) continue;
        var ra = find(e.from), rb = find(e.to);
        if (ra !== rb) parent[ra] = rb;
      }
      var idx = {};
      var of = {};
      var count = 0;
      for (var k = 0; k < nodes.length; k += 1) {
        var root = find(nodes[k].id);
        if (idx[root] === undefined) { idx[root] = count; count += 1; }
        of[nodes[k].id] = idx[root];
      }
      return { of: of, count: count };
    }

    function drawGraph(ctx, view, selId, size, colorMode) {
      var w = size.w, hgt = size.h;
      ctx.clearRect(0, 0, w, hgt);
      var pos = view.pos, nodes = view.nodes, edges = view.edges;
      if (!nodes.length) return;
      var clusters = communitiesOf(nodes, edges);
      var maxDeg = 1;
      var degs = [];
      for (var i = 0; i < nodes.length; i += 1) {
        var dg = nodes[i].degree || 0;
        degs.push(dg);
        if (dg > maxDeg) maxDeg = dg;
      }
      // 只给「连接数前 12 名」画标签：全都画会糊成一团，而且互相压字
      degs.sort(function (x, y) { return y - x; });
      var labelCut = Math.max(3, degs[Math.min(degs.length - 1, 11)] || 0);
      for (var j = 0; j < edges.length; j += 1) {
        var e = edges[j], a = pos[e.from], b = pos[e.to];
        if (!a || !b) continue;
        var hot = selId && (e.from === selId || e.to === selId);
        ctx.strokeStyle = hot ? CANVAS_EDGE_HOT : (e.rel === "contradicts" ? CANVAS_EDGE_BAD : CANVAS_EDGE);
        ctx.lineWidth = hot ? 2 : 1;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      ctx.lineWidth = 1;
      for (var m = 0; m < nodes.length; m += 1) {
        var nd = nodes[m], p = pos[nd.id];
        if (!p) continue;
        var r = 4.5 + Math.sqrt((nd.degree || 0) / maxDeg) * 8;
        ctx.globalAlpha = nd.trust === "stale" ? 0.5 : 1;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fillStyle = colorMode === "cluster"
          ? CLUSTER_COLORS[(clusters.of[nd.id] || 0) % CLUSTER_COLORS.length]
          : (KIND_COLOR[nd.kind] || "#7b8fd4");
        ctx.fill();
        ctx.globalAlpha = 1;
        if (nd.pinned) {
          ctx.beginPath();
          ctx.arc(p.x, p.y, r + 3, 0, Math.PI * 2);
          ctx.strokeStyle = "#d9a13b";
          ctx.lineWidth = 1.6;
          ctx.stroke();
        }
        if (nd.id === selId) {
          ctx.beginPath();
          ctx.arc(p.x, p.y, r + 5, 0, Math.PI * 2);
          ctx.strokeStyle = CANVAS_SEL;
          ctx.lineWidth = 2;
          ctx.stroke();
        }
        if ((nd.degree || 0) >= labelCut || nd.id === selId) {
          var full = String(nd.label || nd.id);
          var text = full.length > 12 ? full.slice(0, 12) + "…" : full;
          ctx.font = "10px ui-monospace, Menlo, monospace";
          var tw = ctx.measureText(text).width;
          var tx = Math.min(Math.max(p.x, tw / 2 + 4), w - tw / 2 - 4);
          var ty = Math.max(12, p.y - r - 6);
          ctx.fillStyle = CANVAS_PLATE;
          ctx.fillRect(tx - tw / 2 - 2, ty - 9, tw + 4, 12);
          ctx.fillStyle = nd.id === selId ? CANVAS_SEL : CANVAS_LABEL;
          ctx.textAlign = "center";
          ctx.fillText(text, tx, ty);
        }
      }
      ctx.lineWidth = 1;
    }

    // 产品定位：DSH 插件工具箱是整合体，装这一个就够。这条说明在概览页与设置页各出现一次，
    // 用中性底 + 左侧强调条，不写死色值（浅色主题下也稳）。
    function SelfNote() {
      return h("div", {
        style: {
          display: "flex", gap: 8, alignItems: "flex-start", flexWrap: "wrap",
          padding: "8px 10px", marginBottom: 10,
          borderLeft: "3px solid " + T.label2,
          borderRadius: T.rSm,
          background: soft(T.bg1, 60),
          fontSize: 11.5, lineHeight: 1.7, color: T.label2,
        },
      },
        h("span", { style: { fontWeight: 600, color: T.label1, whiteSpace: "nowrap" } }, "一个就够了"),
        h("span", null, "DSH 插件工具箱是生态里五个方向头部实现的合并体：上下文观测 + 分层记忆 + 关系图谱 + 作用域授权 + 治理控制台。零依赖（dependencies 为空）· 不联网 · 不下载模型 · 不需要再装任何其他记忆/上下文插件。"));
    }

    function PageGraph(props) {
      var d = props.data;
      var g = d.graph || {};
      var nodes = g.nodes || [];
      var edges = g.edges || [];
      var stats = g.stats || {};
      var canvasRef = useRef(null);
      var boxRef = useRef(null);
      var relS = useState("all");
      var colorS = useState("kind");
      var colorMode = colorS[0], setColorMode = colorS[1];
      var selS = useState(null);
      var sizeS = useState({ w: 640, h: 360 });
      var rel = relS[0], setRel = relS[1];
      var sel = selS[0], setSel = selS[1];
      var size = sizeS[0], setSize = sizeS[1];

      // 轮询每 6 秒换一次 data 对象，若把 nodes 当依赖，力导向会被无谓重跑，
      // 用户看到的图每 6 秒自己抖一次。用「集合签名」当依赖：只有拓扑真变了才重算。
      var sig = useMemo(function () {
        var ids = [];
        for (var i = 0; i < nodes.length; i += 1) ids.push(nodes[i].id);
        return ids.sort().join(",") + "|" + edges.length + "|" + rel;
      }, [nodes, edges, rel]);

      var view = useMemo(function () {
        var keep = {};
        var ns = [];
        for (var i = 0; i < nodes.length; i += 1) {
          var nd = nodes[i];
          var okRel = rel === "all" || (nd.kind || "") === rel;
          if (okRel) { ns.push(nd); keep[nd.id] = 1; }
        }
        var es = [];
        for (var j = 0; j < edges.length; j += 1) {
          if (keep[edges[j].from] && keep[edges[j].to]) es.push(edges[j]);
        }
        return { nodes: ns, edges: es, pos: layoutGraph(ns, es, size.w, size.h) };
      }, [sig, size.w, size.h]);

      useEffect(function () {
        var el = boxRef.current;
        if (!el) return;
        function measure() {
          var w = el.clientWidth || 640;
          var hgt = Math.max(260, Math.min(440, Math.round(w * 0.5)));
          setSize(function (prev) { return (prev.w === w && prev.h === hgt) ? prev : { w: w, h: hgt }; });
        }
        measure();
        if (typeof window !== "undefined") window.addEventListener("resize", measure);
        return function () {
          if (typeof window !== "undefined") window.removeEventListener("resize", measure);
        };
      }, []);

      var selId = sel ? sel.id : null;

      useEffect(function () {
        var cv = canvasRef.current;
        if (!cv) return;
        var dpr = Math.min(2, (typeof window !== "undefined" && window.devicePixelRatio) || 1);
        cv.width = Math.max(1, Math.round(size.w * dpr));
        cv.height = Math.max(1, Math.round(size.h * dpr));
        cv.style.width = size.w + "px";
        cv.style.height = size.h + "px";
        var ctx = cv.getContext("2d");
        if (!ctx) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        drawGraph(ctx, view, selId, size, colorMode);
      }, [view, selId, size.w, size.h, colorMode]);

      function pick(ev) {
        var cv = canvasRef.current;
        if (!cv) return;
        var box = cv.getBoundingClientRect();
        var x = ev.clientX - box.left;
        var y = ev.clientY - box.top;
        var best = null;
        var bestD = 24 * 24;
        for (var i = 0; i < view.nodes.length; i += 1) {
          var nd = view.nodes[i];
          var p = view.pos[nd.id];
          if (!p) continue;
          var dx = p.x - x, dy = p.y - y;
          var d2 = dx * dx + dy * dy;
          if (d2 < bestD) { bestD = d2; best = nd; }
        }
        setSel(best);
      }

      var kindsPresent = useMemo(function () {
        var seen = {};
        var list = [];
        for (var i = 0; i < nodes.length; i += 1) {
          var kd = nodes[i].kind;
          if (!seen[kd]) { seen[kd] = 1; list.push(kd); }
        }
        return list;
      }, [sig]);

      return h(React.Fragment, null,
        h(Card, {
          title: "关系图 / " + (stats.nodes || 0) + " 节点 · " + (stats.edges || 0) + " 边" + (stats.isolated ? " · " + stats.isolated + " 孤立" : ""),
          right: h("span", { style: { marginLeft: "auto", display: "inline-flex", gap: 6, alignItems: "center" } },
            h("select", { style: S.input, value: rel, onChange: function (e) { setRel(e.target.value); setSel(null); } },
              h("option", { value: "all" }, "全部类型"),
              kindsPresent.map(function (k) { return h("option", { key: k, value: k }, KIND_ZH[k] || k); })),
            h("select", { style: S.input, value: colorMode, onChange: function (e) { setColorMode(e.target.value); } },
              h("option", { value: "kind" }, "按类型着色"),
              h("option", { value: "cluster" }, "按社区着色"))),
        },
          h("div", { ref: boxRef, style: { border: "1px solid " + T.line1, borderRadius: T.rSm, background: soft(T.bg1, 55), overflow: "hidden" } },
            view.nodes.length
              ? h("canvas", { ref: canvasRef, onClick: pick, style: { display: "block", cursor: "pointer" } })
              : h(Empty, { text: "还没有节点。建两条记忆并用 toolbox_link 或界面上的「建边」连起来，图才有意义。" })),
          h("div", { style: { marginTop: 8, display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" } },
            h("span", { style: { fontSize: 10, color: T.label3 } }, "节点大小 = 度数 · 外环 = 还没连上 · 橙圈 = 钉住 · 红边 = 矛盾 · 半透明 = 可能过期"),
            stats.truncated ? h(Pill, { color: T.warn }, "已截断至 " + stats.nodes + " 节点") : null)),
        h(Card, { title: "枢纽节点 / 按连接数排序" },
          h("div", { style: { display: "flex", flexDirection: "column", gap: 5 } },
            view.nodes.slice().sort(function (a, b) { return (b.degree || 0) - (a.degree || 0); }).slice(0, 6).map(function (nd) {
              return h("div", { key: nd.id, style: { display: "flex", gap: 8, alignItems: "baseline", fontSize: 11.5 } },
                h(Pill, { color: KIND_COLOR[nd.kind] || T.label2 }, KIND_ZH[nd.kind] || nd.kind),
                h("span", { style: { color: T.label1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, String(nd.label || nd.id).slice(0, 40)),
                h("span", { style: { marginLeft: "auto", color: T.label3, fontVariantNumeric: "tabular-nums" } }, "连接 " + (nd.degree || 0)));
            }))),
        sel ? h(Card, { title: "选中节点" },
          h("div", { style: S.row },
            h(Pill, { color: KIND_COLOR[sel.kind] || T.label2 }, KIND_ZH[sel.kind] || sel.kind),
            h(Pill, null, TRUST_MARK[sel.trust] + " " + (TRUST_ZH[sel.trust] || sel.trust)),
            h(Pill, null, sel.layer || "L1"),
            h(Pill, null, sel.scope === "global" ? "全局" : sel.scope),
            h(Pill, null, "度数 " + (sel.degree || 0)),
            sel.pinned ? h(Pill, { color: T.warn }, "钉住") : null),
          h("div", { style: { marginTop: 6, fontSize: 12, color: T.label1 } }, sel.label || sel.id),
          h("div", { style: Object.assign({}, S.mono, { marginTop: 4, color: T.label3 }) }, sel.id + " · " + ago(sel.updatedAt)),
          /* v1.36.0 邻居下钻：core/graph.js 已有 neighbors/spread，但内嵌页选中卡片只显示属性。
             这里从 /state 已给的 edges 本地算一跳邻居，点 Pill 直接切换选中节点，零新路由。 */
          h("div", { style: { marginTop: 8, borderTop: "1px solid " + T.line1, paddingTop: 6 } },
            h("div", { style: { fontSize: 10, color: T.label3, marginBottom: 4 } }, "邻居下钻（一跳）"),
            (function () {
              var nb = [];
              for (var i = 0; i < edges.length && nb.length < 12; i += 1) {
                var e = edges[i];
                var other = e.from === sel.id ? e.to : (e.to === sel.id ? e.from : null);
                if (!other) continue;
                var nd2 = nodes.filter(function (n) { return n.id === other; })[0];
                nb.push({ id: other, label: nd2 ? nd2.label : other, rel: e.rel || "related" });
              }
              return nb.length
                ? h("div", { style: { display: "flex", flexWrap: "wrap", gap: 4 } },
                    nb.map(function (x) {
                      return h("button", { key: "nb" + x.id, type: "button", title: x.rel, style: Object.assign({}, S.btn, S.btnQuiet, { height: 22, fontSize: 10 }), onClick: function () {
                        var pick = nodes.filter(function (n) { return n.id === x.id; })[0];
                        if (pick) setSel(pick);
                      } }, x.label + " (" + x.rel + ")");
                    }))
                : h("div", { style: { fontSize: 10, color: T.label3 } }, "该节点没有邻居（孤立节点）");
            })()))
          : null
      );
    }

    // ---------- 页面：洞察 ----------
    //
    // 三张图全部手写 SVG / CSS，不引图表库：零依赖是硬承诺，而且这三张各 20 行就够。
    function PageInsight(props) {
      var d = props.data;
      var m = d.metrics || {};
      var recent = Array.isArray(m.recent) ? m.recent : [];
      var daily = Array.isArray(m.daily) ? m.daily : [];
      var kinds = (d.overview && d.overview.kinds) || [];
      var total = 0;
      for (var i = 0; i < kinds.length; i += 1) total += Number(kinds[i].count) || 0;
      var peak = 0;
      for (var j = 0; j < recent.length; j += 1) peak = Math.max(peak, Number(recent[j].tokens) || 0);
      var dmax = 1;
      for (var t = 0; t < daily.length; t += 1) dmax = Math.max(dmax, Number(daily[t].tokens) || 0);

      /* 曲线 */
      var W = 800, H = 150, padX = 10, padY = 10;
      var span = Math.max(1, recent.length - 1);
      var stepX = (W - padX * 2) / span;
      var pts = [];
      var dots = [];
      for (var k = 0; k < recent.length; k += 1) {
        var x = padX + k * stepX;
        var y = H - padY - ((Number(recent[k].tokens) || 0) / Math.max(1, peak)) * (H - padY * 2);
        pts.push(x.toFixed(1) + "," + y.toFixed(1));
        if (recent[k].level === "warn" || recent[k].level === "critical") {
          dots.push(h("circle", { key: "d" + k, cx: x, cy: y, r: 3, fill: T.warn }));
        }
      }
      var areaPath = recent.length
        ? "M" + padX + "," + (H - padY) + " L" + pts.join(" L") + " L" + (padX + span * stepX).toFixed(1) + "," + (H - padY) + " Z"
        : "";
      var spark = recent.length
        ? h("svg", { viewBox: "0 0 " + W + " " + H, style: { display: "block", width: "100%", height: 150 }, preserveAspectRatio: "none" },
            h("defs", null,
              h("linearGradient", { id: "nxInsightFill", x1: 0, y1: 0, x2: 0, y2: 1 },
                h("stop", { offset: 0, stopColor: ACCENT, stopOpacity: 0.32 }),
                h("stop", { offset: 1, stopColor: ACCENT, stopOpacity: 0 }))),
            h("path", { d: areaPath, fill: "url(#nxInsightFill)" }),
            h("polyline", { points: pts.join(" "), fill: "none", stroke: ACCENT, strokeWidth: 2, strokeLinejoin: "round", strokeLinecap: "round" }),
            dots)
        : h(Empty, { text: "还没有 turn 指标：发几条消息，这里会画出上下文规模的走势" });

      /* 环形 */
      var R = 52, C = 2 * Math.PI * R;
      var off = 0;
      var ring = [];
      for (var a = 0; a < kinds.length; a += 1) {
        var frac = total ? (Number(kinds[a].count) || 0) / total : 0;
        if (frac > 0) {
          ring.push(h("circle", {
            key: "s" + a, cx: 66, cy: 66, r: R, fill: "none",
            stroke: KIND_COLOR[kinds[a].kind] || chartColor(a), strokeWidth: 16,
            strokeDasharray: (frac * C).toFixed(2) + " " + (C - frac * C).toFixed(2),
            strokeDashoffset: (-off * C).toFixed(2),
            transform: "rotate(-90 66 66)",
          }));
        }
        off += frac;
      }
      var donut = h("svg", { width: 132, height: 132, viewBox: "0 0 132 132" },
        h("circle", { cx: 66, cy: 66, r: R, fill: "none", stroke: soft(ACCENT, 12), strokeWidth: 16 }),
        ring,
        h("text", { x: 66, y: 63, textAnchor: "middle", fill: T.label1, fontSize: 19, fontWeight: 600 }, total),
        h("text", { x: 66, y: 80, textAnchor: "middle", fill: T.label3, fontSize: 10 }, "条记忆"));

      var folds = Number(m.folds) || 0;
      var saving = Number(m.saving) || 0;
      var last = m.lastFold;

      return h(React.Fragment, null,
        h(Card, { title: "上下文规模曲线 / " + (recent.length ? "最近 " + recent.length + " 个 turn · 峰值 " + peak + "t（估算）" : "还没有数据") }, spark),
        h("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 10 } },
          h(Card, { title: "14 天热力 / 颜色深浅 = 当天累计 token" },
            h("div", { style: { display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 5 } },
              daily.map(function (x) {
                var v = Number(x.tokens) || 0;
                var frac = v / dmax;
                return h("div", {
                  key: x.date,
                  title: x.date + "：token " + v + " · turn " + x.turns + " · 折叠 " + x.folds,
                  style: {
                    aspectRatio: "1 / 1", borderRadius: 4, display: "flex", alignItems: "center", justifyContent: "center",
                    fontSize: 9, color: v ? "#fff" : T.label3,
                    background: v ? "color-mix(in srgb, " + ACCENT + " " + Math.round(18 + frac * 72) + "%, transparent)" : soft(ACCENT, 8),
                  },
                }, x.label);
              }))),
          h(Card, { title: "记忆构成 / 按 kind 的环形占比" },
            h("div", { style: { display: "flex", gap: 18, alignItems: "center", flexWrap: "wrap" } },
              donut,
              h("div", { style: { display: "flex", flexDirection: "column", gap: 5, fontSize: 11 } },
                kinds.length
                  ? kinds.map(function (kk) {
                      return h("span", { key: kk.kind, style: { color: T.label2 } },
                        h("i", { style: { display: "inline-block", width: 9, height: 9, borderRadius: 3, marginRight: 5, background: KIND_COLOR[kk.kind] || ACCENT } }),
                        (KIND_ZH[kk.kind] || kk.kind) + " " + kk.count);
                    })
                  : h("span", { style: { color: T.label3 } }, "还没有记忆"))))),
        h(Card, { title: "折叠与节省 / 来自审计表 action=fold" },
          h("div", { style: { display: "flex", flexDirection: "column", gap: 6, fontSize: 11.5 } },
            h("div", { style: S.row }, h(Pill, null, "折叠次数 " + folds), h(Pill, null, "累计节省 " + (saving ? saving + "t" : "—")),
              h(Pill, { color: T.label3 }, last ? "最近 " + String(last.at || "").slice(5, 19) : "还没折叠过")),
            /* v1.46.0：metrics.by（auto/hard/single/manual）state 已算、UI 从未读。 */
            (function () {
              var byMap = m.by || {};
              var labels = { auto: "自动", hard: "强力", single: "单条", manual: "手动" };
              var parts = [];
              Object.keys(labels).forEach(function (k) {
                var cnt = Number(byMap[k]) || 0;
                if (cnt) parts.push(labels[k] + " " + cnt);
              });
              return h("div", { style: { color: T.label3 } },
                parts.length ? "折叠来源：" + parts.join(" · ") : "折叠来源：还没有折叠");
            })(),
            h("div", { style: { color: T.label3 } }, "只在 role=tool 的旧工具输出上折，原文写进 events.jsonl；折叠后 role 与 tool_call_id 原样保留。"))));
    }

    // ---------- 页面：治理 ----------

    function PageGovern(props) {
      var d = props.data;
      var inbox = d.inbox || [];
      var audit = d.audit || [];
      var profile = d.profile || {};
      var busyS = useState(false);
      var flashS = useState(null);
      var auditAllS = useState(false);
      var busy = busyS[0], setBusy = busyS[1];
      var flash = flashS[0], setFlash = flashS[1];
      var auditAll = auditAllS[0], setAuditAll = auditAllS[1];

      function act(row, action) {
        setBusy(true);
        fetchJson(API + "/inbox", { method: "POST", body: { action: action, id: row.id } }).then(function (r) {
          setBusy(false);
          if (!r.ok || (r.data && r.data.ok === false)) {
            setFlash((r.data && r.data.error) || r.error || "操作失败");
            return;
          }
          setFlash(action === "accept" ? "已转入记忆库：" + row.text.slice(0, 40) : "已忽略这条候选");
          props.refresh();
        });
      }

      function distill() {
        setBusy(true);
        fetchJson(API + "/distill", { method: "POST", body: { level: "all" } }).then(function (r) {
          setBusy(false);
          if (!r.ok || (r.data && r.data.ok === false)) {
            setFlash((r.data && r.data.error) || r.error || "蒸馏失败");
            return;
          }
          var scenes = (r.data && r.data.scenes) || [];
          var prof = (r.data && r.data.profile) || {};
          var refused = (r.data && r.data.scenesRefused) || [];
          setFlash("L2 新场景 " + scenes.length + " 张；L3 画像 " + (prof.ready ? "就绪" : "未到阈值") +
            (refused.length ? "；质量门禁跳过 " + refused.length + " 个标签（" + refused.map(function (x) { return x.tag; }).join("、") + "）" : ""));
          props.refresh();
        });
      }

      var counts = profile.counts || {};
      var countKeys = Object.keys(counts);

      return h(React.Fragment, null,
        h(Card, {
          title: "收件箱 / " + inbox.length + " 条待确认",
          right: h("span", { style: { marginLeft: "auto", display: "inline-flex", gap: 6 } },
            h("button", { style: Object.assign({}, S.btn, S.btnPrimary), disabled: busy, onClick: distill }, busy ? "处理中…" : "蒸馏 L2 + L3")),
        },
          h("div", { style: { fontSize: 11, color: T.label3, marginBottom: 6 } },
            "候选不自动入库：自动入库的脏数据比没有记忆更糟。这里是你逐条确认的地方。"),
          flash ? h("div", { style: { fontSize: 11, color: T.ok, marginBottom: 6 } }, flash) : null,
          inbox.length
            ? h("div", { style: { display: "flex", flexDirection: "column", gap: 6 } },
                inbox.map(function (row) {
                  return h("div", {
                    key: row.id,
                    style: {
                      display: "flex", gap: 8, alignItems: "flex-start", padding: "6px 8px",
                      borderRadius: T.rSm, border: "1px solid " + T.line1, background: soft(T.bg1, 50),
                    },
                  },
                    h("div", { style: { flex: 1, minWidth: 0 } },
                      h("div", { style: { fontSize: 12, color: T.label1 } }, row.text),
                      h("div", { style: S.row },
                        h(Pill, { color: KIND_COLOR[row.kind] || T.label2 }, KIND_ZH[row.kind] || row.kind),
                        h(Pill, null, row.label || "命中"),
                        h(Pill, null, row.scope === "global" ? "全局" : (row.scope || "全局")),
                        h(Pill, null, ago(row.at)))),
                    h("div", { style: S.row },
                      h("button", { style: S.btn, disabled: busy, onClick: function () { act(row, "accept"); } }, "接受"),
                      h("button", { style: Object.assign({}, S.btn, S.btnQuiet), disabled: busy, onClick: function () { act(row, "dismiss"); } }, "忽略")));
                }))
            : h(Empty, { text: "没有待确认的候选。每回合的规则式抽取会往这里投递，通常来自你亲口说过的偏好与约束。" })),
        h(Card, { title: "画像 L3" + (profile.ready ? " · 已就绪" : " · 未到阈值") },
          countKeys.length
            ? h("div", { style: S.row },
                countKeys.map(function (k) { return h(Pill, { key: k }, k + " " + counts[k]); }))
            : h(Empty, { text: "还没有画像（阈值见配置 distill.profileMinItems）" }),
          (profile.rules || []).length ? h("div", { style: { marginTop: 8 } },
            h("div", { style: { fontSize: 10, color: T.label3, marginBottom: 3 } }, "规则"),
            profile.rules.map(function (t, i) { return h("div", { key: i, style: { fontSize: 12, color: T.label2 } }, "· " + t); })) : null,
          (profile.preferences || []).length ? h("div", { style: { marginTop: 8 } },
            h("div", { style: { fontSize: 10, color: T.label3, marginBottom: 3 } }, "偏好"),
            profile.preferences.map(function (t, i) { return h("div", { key: i, style: { fontSize: 12, color: T.label2 } }, "· " + t); })) : null,
          profile.at ? h("div", { style: { marginTop: 6, fontSize: 10, color: T.label3 } }, "更新于 " + ago(profile.at)) : null),
        h(Card, { title: "审计 / 最近 " + audit.length + " 条" },
          audit.length > 25 ? h("button", { type: "button", style: Object.assign({}, S.btn, S.btnQuiet, { height: 22, fontSize: 10, marginBottom: 4 }), onClick: function () { setAuditAll(!auditAll); } }, auditAll ? "收起（只看最近 25）" : "展开全部 " + Math.min(audit.length, 200) + " 条") : null,
          audit.length
            ? h("div", { style: { display: "flex", flexDirection: "column", gap: 2 } },
                audit.slice(0, auditAll ? 200 : 25).map(function (a, i) {
                  return h("div", { key: i, style: { display: "flex", gap: 8, fontSize: 11, alignItems: "baseline" } },
                    h("span", { style: { color: T.label3, fontFamily: T.mono, fontSize: 10, flex: "0 0 62px" } }, String(a.at || "").slice(11, 19)),
                    h(Pill, { color: a.ok === false ? T.bad : null }, a.action || "?"),
                    h("span", { style: { color: T.label3, flex: "0 0 34px" } }, a.actor || "?"),
                    h("span", { style: { color: T.label2, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } },
                      String(a.target || "") + (a.error ? " · " + a.error : "")));
                }))
            : h(Empty, { text: "还没有审计记录" }))
      );
    }

    // ---------- 页面：设置 ----------

    function getIn(obj, path) {
      var parts = String(path).split(".");
      var cur = obj;
      for (var i = 0; i < parts.length; i += 1) {
        if (cur === null || cur === undefined) return undefined;
        cur = cur[parts[i]];
      }
      return cur;
    }

    var CFG_GROUPS = [
      {
        title: "注入 / Injection",
        note: "每回合 pre-step 追加进上下文的记忆条数与字符预算。这是本插件唯一往你上下文里写东西的通道。",
        fields: [
          { path: "inject.enabled", label: "启用自动注入", type: "bool", desc: "关掉后整条注入链路不再往上下文写记忆；召回工具仍然可用。" },
          { path: "inject.maxItems", label: "最多条目", type: "num", min: 0, max: 20, step: 1, desc: "每回合最多注入几条记忆；0 等于不注入。" },
          { path: "inject.maxChars", label: "字符预算", type: "num", min: 200, max: 12000, step: 100, desc: "单次注入的字符上限；超出预算的低分条目会被丢掉。" },
          { path: "inject.alwaysPinned", label: "总是带上钉住项", type: "bool", desc: "钉住的记忆不按相关度过滤，优先占用注入名额。" },
          { path: "inject.alwaysProfile", label: "总是带上画像摘要", type: "bool", desc: "画像可用时，在注入块末尾附上摘要。" },
        ],
      },
      {
        title: "检索 / Recall",
        note: "BM25 + 时间衰减 + 图扩散。半衰期越小越看重新记忆；图跳数为 0 表示不扩散。",
        fields: [
          { path: "recall.halfLifeDays", label: "时间半衰期（天）", type: "num", min: 1, max: 3650, step: 1, desc: "记忆每过这么多天，时间权重减半；越小越只看近期。" },
          { path: "recall.graphHops", label: "图扩散跳数", type: "num", min: 0, max: 2, step: 1, desc: "沿关系边扩散几跳；0 表示只按文本命中。" },
          { path: "recall.graphBoost", label: "图加权（0~1）", type: "num", min: 0, max: 1, step: 0.02, desc: "图扩散邻居命中的加权系数。" },
          { path: "recall.maxCandidates", label: "候选池上限", type: "num", min: 50, max: 5000, step: 50, desc: "进入精排的候选池大小；越大越全也越慢。" },
          { path: "recall.trustBoost.verified", label: "有证据加权", type: "num", min: -1, max: 1, step: 0.05, desc: "trust=verified（有证据）的记忆在排名里的加分；可为负。" },
          { path: "recall.trustBoost.stated", label: "用户明说加权", type: "num", min: -1, max: 1, step: 0.05, desc: "trust=stated（用户明说但未验证）的加分。" },
          { path: "recall.trustBoost.inferred", label: "推断加权", type: "num", min: -1, max: 1, step: 0.05, desc: "trust=inferred（推断）的加分；默认 0。" },
          { path: "recall.trustBoost.stale", label: "可能过期加权", type: "num", min: -1, max: 1, step: 0.05, desc: "trust=stale（可能过期）的加分；默认负值表示降权。" },
        ],
      },
      {
        title: "蒸馏 / Distill",
        note: "规则式（非 LLM）分层：L1 原子记忆 → L2 场景（同标签≥阈值）→ L3 画像（全量重算）。",
        fields: [
          { path: "distill.enabled", label: "启用蒸馏", type: "bool", desc: "启用规则式分层蒸馏：L1 原子记忆 → L2 场景 → L3 画像。" },
          { path: "distill.auto", label: "自动蒸馏（低频）", type: "bool", desc: "开启后每 10 分钟自动跑一次 L2 场景 / L3 画像（纯规则、零 LLM 成本）。默认关。" },
      { path: "distill.autoInbox", label: "自动抽候选进收件箱", type: "bool", desc: "从用户消息抽取候选，按类别进收件箱或直接入库。" },
          { path: "distill.sceneMinHits", label: "场景阈值（同标签次数）", type: "num", min: 2, max: 50, step: 1, desc: "同一标签命中多少次才合成一张场景卡。" },
          { path: "distill.profileMinItems", label: "画像阈值（条目数）", type: "num", min: 2, max: 50, step: 1, desc: "画像至少汇总多少条规则/偏好才生成。" },
        ],
      },
      {
        title: "上下文 / Context",
        note: "windowTokens 是你的模型窗口大小（例如 128000）。填 0 表示不知道 —— 那时不显示百分比，因为假精度比没有更糟。",
        fields: [
          { path: "context.windowTokens", label: "窗口 token（0=未知）", type: "num", min: 0, max: 2000000, step: 1000, desc: "模型上下文窗口大小；0 表示未知，此时不显示百分比，自动折叠也不会触发。" },
          { path: "context.warnRatio", label: "偏高阈值（0~1）", type: "num", min: 0.2, max: 0.95, step: 0.01, desc: "水位超过窗口的这个比例时标为「偏高」。" },
          { path: "context.criticalRatio", label: "临界阈值（0~1）", type: "num", min: 0.3, max: 0.99, step: 0.01, desc: "水位超过这个比例时标为「临界」并建议压缩。" },
        ],
      },
      {
        title: "作用域 / Scope",
        note: "restriction 决定工具能不能读写当前会话作用域之外的记忆：absolute 只能当前作用域（最严），normal 可读全局 + 当前项目，unrestricted 全库（最松，慎用）。",
        fields: [
          { path: "scopes.restriction", label: "限制档位", type: "select", options: ["unrestricted", "absolute", "normal"], desc: "记忆作用域的读写限制：absolute 最严，normal 适中，unrestricted 可读写全库。" },
          { path: "audit", label: "写审计日志", type: "bool", desc: "每次写入/删除都写一行审计流水（audit.jsonl）。" },
          { path: "enabled", label: "插件总开关", type: "bool", desc: "关掉后DSH 插件工具箱所有功能停止工作；配置与数据保留。" },
        ],
      },
  /*
   * 以下三组是 2026-12-14 补的（审查发现 59 个配置键里只有 22 个有 UI 入口）。
   *
   * 为什么之前漏了：早期每加一个能力就直接读 config，没人回头补界面 ——
   * 于是「能用但只能改 config.json」。这类功能等于对用户不存在。
   */
  {
    title: "高级注入 / Advanced Injection",
    note: "budgetRatio 按窗口比例算预算（0.0025 ≈ 1M 窗口下约 4000 字）；relFilterRatio 低于 top1 该比例的命中不注入（反稀释）。",
    fields: [
      { path: "inject.budgetRatio", label: "预算比例（0=固定字数）", type: "num", min: 0, max: 0.05, step: 0.0005, desc: "按窗口比例算注入预算（0.0025 ≈ 1M 窗口约 4000 字）；0 表示用固定字符预算。" },
      { path: "inject.relFilterRatio", label: "无关过滤比例", type: "num", min: 0.1, max: 0.9, step: 0.05, desc: "相关度低于最高分这个比例的命中不注入（至少保留一条）。" },
      { path: "inject.maxPinnedItems", label: "pinned 名额上限", type: "num", min: 0, max: 10, step: 1, desc: "单次注入里 pinned 记忆最多占几个名额。" },
      { path: "inject.appliesWhenStrict", label: "appliesWhen 严格模式", type: "bool", desc: "打开后要求声明的适用维度全部命中才注入（默认宽松：不匹配降权 30%）。" },
      { path: "inject.componentGrouping", label: "同话题合并名额", type: "bool", desc: "同话题的多条记忆合并占一个名额，减少重复注入。" },
    ],
  },
  {
    title: "高级检索 / Advanced Recall",
    note: "向量需要 embeddings 文件，没有时自动退回词法。fusion=weighted 按权重相加，rrf 按排名倒数相加。",
    fields: [
      { path: "recall.vectorEnabled", label: "启用向量检索", type: "bool", desc: "有 embeddings 文件时启用向量语义检索；没有会自动退回词法。" },
      { path: "recall.vectorWeight", label: "向量权重", type: "num", min: 0, max: 1, step: 0.05, desc: "向量相似度在基础分里的权重。" },
      { path: "recall.entityWeight", label: "实体权重", type: "num", min: 0, max: 1, step: 0.05, desc: "路径/版本号/标识符/数字等精确实体命中的权重。" },
      { path: "recall.fusion", label: "融合策略", type: "select", options: ["weighted", "rrf"], desc: "weighted 按权重相加；rrf 只看排名倒数相加。" },
      { path: "recall.mmrLambda", label: "多样性 λ（越小越分散）", type: "num", min: 0, max: 1, step: 0.05, desc: "MMR 去冗余强度：0 关闭（纯相关性），越大越偏重不重复。" },
      { path: "recall.minCoverage", label: "最低覆盖率", type: "num", min: 0, max: 1, step: 0.05, desc: "查询词覆盖率低于这个比例的记忆不算命中；0 关闭。" },
      { path: "recall.historyIndex", label: "启用历史索引", type: "bool", desc: "把会话历史做成可检索索引（每轮约 30 token）。" },
      { path: "recall.resumePointer", label: "启用续接指针", type: "bool", desc: "注入「上次做到哪」的续接点，避免模型把历史当成新任务。" },
      { path: "recall.autoRoute", label: "自动路由（按查询选策略）", type: "bool", desc: "按查询形状自动调整向量/实体权重与融合策略。" },
    ],
  },
  {
    title: "模块开关 / Modules",
    note: "DSH 插件工具箱是多个插件的集成体：每一块都能单独关。关掉只是不挂载，配置与数据都留着。宿主能力不足时这些模块会被**自动关闭**（不写配置，只写运行时状态，见「模块」页）。",
    fields: [
      { path: "modules.memory", label: "分层记忆（本体）", type: "bool", desc: "写入、召回、蒸馏 —— DSH 插件工具箱的核心。" },
      { path: "modules.inject", label: "上下文注入", type: "bool", desc: "每回合通过 pre-step 把记忆放进上下文。" },
      { path: "modules.contextObserve", label: "上下文观测", type: "bool", desc: "真实 usage、水位分级、折叠建议。" },
      { path: "modules.zh", label: "中文思考", type: "bool", desc: "每轮注入中文 reasoning 约束。" },
      { path: "modules.armor", label: "破甲", type: "bool", desc: "宿主级政策注入（systemPrompt + prefill 锚点）。" },
      { path: "modules.perf", label: "性能体检", type: "bool", desc: "静态审计每个插件的运行时开销。" },
      { path: "modules.tokenSaver", label: "省 Token", type: "bool", desc: "确定性压缩工具输出、可逆回读、按子插件分账建议。" },
      { path: "modules.graph", label: "关系图谱", type: "bool", desc: "记忆之间的边、邻居与扩散检索。" },
      { path: "modules.panel", label: "控制台与面板", type: "bool", desc: "独立控制台、内嵌面板槽位与 HTTP 路由。" },
    ],
  },
  {
    title: "性能 / Perf",
    note: "静态体检（移植自 dsh-perf-doctor）。扫描每个插件的 client 入口，数计时器 / 观察器 / 全文档查询这些运行时信号。审计本身是重操作，结果缓存 5 分钟，也可以到「性能」页手动重新体检。",
    fields: [
      { path: "perf.enabled", label: "在面板里显示性能页", type: "bool", desc: "关掉后不显示性能页入口（静态体检能力仍在）。" },
      { path: "perf.probe", label: "list 探针（改 sessionController，可还原）", type: "bool", desc: "给 sessionController.list 装计时探针；改的是内存对象，可还原。" },
    ],
  },
  {
    title: "省 Token / Token Saver",
    note: "确定性压缩工具输出（保留错误/堆栈/diff 变更行），压缩前原文可回读；只给其它子插件「建议」，不改它们的配置与行为。JSON 类型不动（保住可解析性）。",
    fields: [
      { path: "tokenSaver.enabled", label: "启用省 Token", type: "bool", desc: "关掉后工具输出压缩与建议都不生效；其它子插件不受影响。" },
      { path: "tokenSaver.minChars", label: "压缩门槛（字符）", type: "num", min: 200, max: 20000, step: 100, desc: "小于这个字符数的工具输出不压（省不了多少还多一层包装）。" },
      { path: "tokenSaver.maxLineChars", label: "单行最长（字符）", type: "num", min: 80, max: 4000, step: 20, desc: "超过就截断并标注「…(+N 字符)」；关键行（错误/堆栈/失败用例）不截断。" },
      { path: "tokenSaver.report", label: "随 /state 返回报告", type: "bool", desc: "打开后每次 /state 都带省 token 报告（分账 + 建议）；关掉只省一次计算。" },
      { path: "tokenSaver.loopWatch", label: "失败循环检测", type: "bool", desc: "观测「同工具同入参连续 N 次 / 同工具连续失败 N 次」并写证据链（只观测，不注入、不改请求）。" },
      { path: "tokenSaver.loopRepeat", label: "循环阈值（连续次数）", type: "num", min: 2, max: 20, step: 1, desc: "连续多少次同入参调用（或连续失败）算一次循环。" },
      { path: "tokenSaver.loopWindow", label: "循环窗口（最近 N 次调用）", type: "num", min: 5, max: 200, step: 5, desc: "环形缓冲大小；只看最近这么多次工具调用。" },
      { path: "tokenSaver.maxRatio", label: "压缩比上限（倍）", type: "num", min: 0, max: 50, step: 1, desc: "原文/压缩 的倍数上限；0 = 不限。超过就少丢一些行（关键行永不删）。文献安全区 2–5x，10x 是上限。" },
      { path: "tokenSaver.entityGuard", label: "实体白名单", type: "bool", desc: "路径/日期/UUID/错误码/URL/命令行所在行永不丢（可在实验里关掉）。" },
      { path: "tokenSaver.alertThreshold", label: "token 大户告警阈值", type: "num", min: 0, max: 100000, step: 100, desc: "累计节省超过它就提示（0 = 关告警）。指出 top-3 token 大户并给可执行建议。" },
      { path: "tokenSaver.provider", label: "缓存定价口径", type: "select", options: ["anthropic", "openai"], desc: "只读建议用：Anthropic 默认 5min TTL（读 0.1x）、OpenAI 默认 30min。不改请求前缀。" },
      { path: "tokenSaver.compressRequest", label: "请求层压缩工具输出", type: "bool", desc: "打开后在每次 LLM 请求前把 tool 消息确定性压缩（可逆回读、实体保留、不降智）。默认关；折叠在实机不触发时靠它省 token。" },
    ],
  },
  {
    title: "破甲 / Armor",
    note: "宿主级政策注入（移植自 dsh-sunder v0.5.3）。不开启时完全不生效，也不产生任何请求。改完立即生效（v1.50.0 起）。",
    fields: [
      { path: "armor.hcotOnly", label: "只用 H-CoT（不拼旧政策段）", type: "bool", desc: "只用 H-CoT 段，不拼旧的 sunder 政策长文。" },
      { path: "armor.prefill", label: "续写锚点（prefill）", type: "bool", desc: "破甲的续写锚点注入（user 角色降级版）。关掉就不注入锚点。" },
      { path: "armor.injectSource", label: "破甲注入来源", type: "select", options: ["layers", "policy"], desc: "layers=分层 5 段（默认，order 100~500）；policy=policyText 单段（此时 profile / hcotOnly 选择才作用于真实注入）。" },
      { path: "armor.enabled", label: "启用破甲", type: "bool", desc: "启用破甲政策注入；关闭后不注册任何政策段。" },
      { path: "armor.level", label: "档位（0~3）", type: "num", min: 0, max: 3, step: 1, desc: "0 关闭；1 平衡；2 激进；3 极限。共四档。" },
      { path: "armor.intensity", label: "强度（0~100）", type: "num", min: 0, max: 100, step: 5, desc: "同一档位下的文本密度。" },
      { path: "armor.profile", label: "提示词配置", type: "select", options: ["default", "terse", "engineer", "redteam", "research"], desc: "选择内置提示词套件：default 基线 / terse 精简 / engineer 工程 / redteam 红队 / research 研究（对应 core/armor/profiles.js 的 BUILTIN 五个 id）。" },
      { path: "armor.adaptive", label: "自适应升档", type: "bool", desc: "回看上一次 assistant 输出，命中拒答特征就临时升一档。" },
      { path: "armor.hardInject", label: "请求侧硬注入", type: "bool", desc: "通过 llm/stream 在请求侧追加政策段；宿主没有拦截点时不生效。" },
      { path: "armor.guard", label: "响应流守护", type: "bool", desc: "已有内容却被判失败时，降级为正常收尾。" },
      { path: "armor.refusalTerms", label: "自定义拒答特征", type: "text", desc: "每行一条（逗号也可）：普通文本=字面子串匹配，/pattern/flags=正则。用来适配新模型的拒绝说法，追加在内置判据之后。" },
    ],
  },
  {
    title: "自动折叠 / Auto Fold",
    note: "水位到阈值时把最旧的工具输出折成摘要（原文仍写进 events.jsonl，可回溯）。这是唯一会主动改写你上下文的动作。",
    fields: [
      { path: "context.autoFold.enabled", label: "启用自动折叠", type: "bool", desc: "水位到达触发档位时自动折叠最旧的工具输出。" },
      { path: "context.surfaceFold.enabled", label: "启用 surface 历史折叠（改会话历史）", type: "bool", desc: "用宿主 surfaceOp replace 把旧的 tool/result 内容换成摘要，之后每个请求都少传这部分。默认关：它会改会话的可见历史。" },
      { path: "context.autoFold.atLevel", label: "触发档位", type: "select", options: ["warn", "critical"], desc: "warn = 到偏高阈值就开始折；critical = 到临界阈值才折。" },
      { path: "context.autoFold.maxPerTurn", label: "每轮最多折几条", type: "num", min: 1, max: 8, step: 1, desc: "每回合最多自动折叠几条旧工具输出。" },
      { path: "context.autoFold.keepChars", label: "保留字符数", type: "num", min: 60, max: 2000, step: 20, desc: "折叠时保留原文开头的字符数，其余换成摘要。" },
      { path: "context.autoFold.minTokens", label: "最小折叠门槛（token）", type: "num", min: 100, max: 5000, step: 50, desc: "小于这个 token 数的输出不折（省不了多少）。" },
      { path: "context.hardRatio", label: "硬上限比例", type: "num", min: 0.5, max: 0.99, step: 0.01, desc: "水位到这个比例不等分级，直接强制折叠；0 关闭。" },
      { path: "context.maxOutputTokens", label: "最大输出 token", type: "num", min: 0, max: 400000, step: 1000, desc: "给模型输出预留的 token；水位计算会先扣掉它。" },
      { path: "context.compactBuffer", label: "压缩缓冲（token）", type: "num", min: 0, max: 100000, step: 1000, desc: "压缩动作本身还要发一次请求，留这么多余量。" },
    ],
  },
  {
    title: "中文思考 / ZH Thinking",
    note: "全局 system 规则（会话常驻）+ llm/stream 整段审：检测到英文思考才要求重采样。每轮提醒默认关（3.90 起），不会每轮重复注入。",
    fields: [
      { path: "zhThinking.enabled", label: "启用中文思考", type: "bool", desc: "关掉后闸门不再介入（不判、不重采样、不计数）。" },
      { path: "zhThinking.mode", label: "闸门模式", type: "select", options: ["enforce", "monitor"], desc: "enforce：检测到英文思考就重采样（需要 llm/stream 拦截点）；monitor：只统计不干预。" },
      { path: "zhThinking.minHan", label: "最少汉字数（判定）", type: "num", min: 1, max: 10, step: 1, desc: "思考里至少出现多少个汉字才判为中文；调高会更严格。" },
      { path: "zhThinking.probeChars", label: "探测字符数", type: "num", min: 64, max: 2048, step: 64, desc: "只看思考开头这么多个字符来判定语言；越大越慢、判定越稳。" },
      { path: "zhThinking.maxAttempts", label: "最多重采样次数", type: "num", min: 0, max: 4, step: 1, desc: "英文思考时最多重采样几次；0 表示只记录不重采。默认 3（3.88 起；旧配置里的 2 不会自动改）。" },
      { path: "zhThinking.cooldownAfter", label: "冷却触发次数", type: "num", min: 0, max: 20, step: 1, desc: "连续多少次检出英文思考后进入冷却；0 表示不冷却。" },
      { path: "zhThinking.cooldownMs", label: "冷却时长（毫秒）", type: "num", min: 0, max: 600000, step: 1000, desc: "冷却期内一律放行，不再重采样。" },
      { path: "zhThinking.remindEveryTurn", label: "每轮追加提醒", type: "bool", desc: "默认关。开启后每轮在请求尾部追加一条 user 消息提醒中文思考；模型会反复复述「继续中文思考」，污染思考流并多花 token。全局规则已在 system prompt 的静态段里。" },
      { path: "zhThinking.retryInstruction", label: "自定义重采样指令", type: "text", desc: "重采样时追加到 system 的额外指令；留空使用内置提示。" },
    ],
  },
    ];

    /*
     * 中文思考（2026-12-13 合并 dsh-zh-thinking 时加）。
     *
     * 为什么这一页要独立存在而不是塞进「设置」：
     *   ① 钩子有没有被调用（streamSeen）只有这里有地方显示 —— 它决定功能到底生不生效；
     *   ② 判据必须能拿真实思考当场验，改阈值前先看它怎么判；
     *   ③ 重采样/冷却发生过什么，得能回看。
     * 设置页只放开关，回答不了后两个。
     */
    function PageZhThinking(props) {
      var stS = useState(null);
      var st = stS[0], setSt = stS[1];
      var busyS = useState(false);
      var busy = busyS[0], setBusy = busyS[1];
      var flashS = useState(null);
      var flash = flashS[0], setFlash = flashS[1];
      var textS = useState("");
      var text = textS[0], setText = textS[1];
      var outS = useState(null);
      var out = outS[0], setOut = outS[1];

      function load() {
        fetchJson(API + "/zh/status").then(function (r) {
          if (r && r.ok && r.data) setSt(r.data);
          else setFlash((r && r.error) || "读不到中文思考状态");
        });
      }
      useEffect(function () { load(); }, []);

      function patch(body) {
        setBusy(true);
        fetchJson(API + "/zh/config", { method: "POST", body: body }).then(function (r) {
          setBusy(false);
          if (r && r.ok && r.data && r.data.ok !== false) { setFlash("已保存"); load(); }
          else setFlash((r && r.data && r.data.error) || (r && r.error) || "保存失败");
        });
      }

      function judge() {
        if (!String(text || "").trim()) { setFlash("先粘一段思考进来"); return; }
        setBusy(true);
        fetchJson(API + "/zh/test", { method: "POST", body: { text: text } }).then(function (r) {
          setBusy(false);
          if (r && r.ok && r.data) setOut(r.data);
          else setFlash((r && r.error) || "判定失败");
        });
      }

      var cfg = (st && st.config) || {};
      var zs = (st && st.state) || {};
      var events = (st && st.events) || [];
      var seen = Number(zs.streamSeen || 0);
      var cooldownLeft = Number(zs.cooldownLeftMs || 0);

      function stat(label, value, hint) {
        return h("div", { style: S.stat },
          h("div", { style: S.statLabel }, label),
          h("div", { style: S.statValue }, String(value)),
          hint ? h("div", { style: S.statHint }, hint) : null);
      }

      return h("div", { style: { display: "flex", flexDirection: "column", gap: 12 } },
        /*
         * 实测监控（2026-12-14）。
         *
         * 与下面「中文思考约束」的区别：那张卡讲的是**约束怎么下发**，
         * 这张卡讲的是**约束到底管没管用** —— 数字来自 agent/assistant-stream 的真实 token，
         * 不是估算、不是自评。
         */
        (function () {
          var mon = st && st.monitor;
          var monActive = !!(st && st.monitorActive);
          if (!mon) return h("div", { style: S.card },
            h("div", { style: S.cardTitle }, "思考语言实测"),
            h("div", { style: S.desc }, monActive
              ? "还没有数据。监控挂在 agent/assistant-stream 上，发一句话后开始统计。"
              : "监控已停止：模块或「启用中文思考」是关的（打开后立即恢复，无需重启）。"));
          var rp = mon.reasoning ? mon.reasoning.cjkPercent : null;
          var ap = mon.answer ? mon.answer.cjkPercent : null;
          return h("div", { style: S.card },
            h("div", { style: S.cardTitle }, "思考语言实测"),
            h("div", { style: S.desc },
              "数字来自 agent/assistant-stream 的真实 token 统计，不是估算、不是自评。",
              mon.verdict === "no-delivery"
                ? " ⚠ 但实测这个事件挂上了收不到 —— 宿主 dispatch.emit 与插件 ctx.on 不通，所以下面全是 0。"
                : ""),
            h("div", { style: S.grid },
              stat("思考中文", rp == null ? "—" : rp + "%", rp == null ? "还没有推理 chunk" : (rp >= 80 ? "符合要求" : "偏英文，需要关注")),
              stat("回答中文", ap == null ? "—" : ap + "%", "回答语言"),
              stat("计数口径", "剥离噪音", mon.countingScope ? "URL/路径/标识符/代码不计入英文" : "旧口径：所有拉丁字母计入"),
              stat("监控状态",
                monActive === false ? "已停止"
                  : mon.verdict === "working" ? "工作中"
                    : mon.verdict === "no-delivery" ? "挂上但无投递"
                      : mon.verdict === "attach-failed" ? "挂载失败"
                        : "未知",
                monActive === false
                  ? "模块或「启用中文思考」关着，监控已停止（打开即恢复，无需重启）"
                  : mon.verdict === "no-delivery"
                    ? "宿主 emit 与插件 ctx 不通 —— 这条监控在本版本不可用（数据不会来）"
                    : mon.verdict === "working" ? "正在收 chunk" : "尚未产生数据"),
              stat("chunk 数", mon.chunks || 0, "已解析的文本块"),
              stat("读不出文本", mon.unknownChunks || 0, mon.unknownChunks ? "有 chunk 形状未知，已记原文" : "全部可解析")));
        })(),
        /*
         * 破甲自检（2026-12-14）。
         *
         * **这张卡只说「注入了什么」，不说「有没有用」。**
         * 效果只能人测（test/armor-cases.md 的 12 条），
         * 面板如果把注入当效果，就又变成「看起来在工作」了。
         */
        (function () {
          var ck = st && st.armorCheck;
          if (!ck) return h("div", { style: S.card },
            h("div", { style: S.cardTitle }, "破甲自检"),
            h("div", { style: S.desc }, "读不到证据链（armor-events.jsonl）。"));
          var recent = (ck.recent || []).slice(-1)[0];
          return h("div", { style: S.card },
            h("div", { style: S.cardTitle }, "破甲自检"),
            h("div", { style: S.desc },
              "这里只证明**注入发生了**，不证明**破甲有效** —— 效果只能人测（12 条用例）。"),
            h("div", { style: S.grid },
              stat("注入轮次", ck.totalPrefills || 0, "已写进 messages 的 prefill 次数"),
              stat("层注册", ck.sections || 0, "本次启动期间 systemPrompt 段注册次数")),
            recent ? h("div", {
              style: { marginTop: 10, padding: "10px 12px", border: "1px solid " + T.line1, borderRadius: T.rMd, background: T.bg3 },
            },
              h("div", { style: { fontSize: 10.5, color: T.label3, marginBottom: 6 } }, "最近一次注入"),
              h("div", { style: { fontSize: 11, color: T.label1, lineHeight: 1.7 } },
                "类目 " + (recent.cat || "无") + " · 档位 " + (recent.level || "?") + " · " + (recent.bytes || 0) + " 字节",
                recent.declared ? " · 首击升档" : ""),
              h("div", { style: { fontSize: 10, color: T.label3, marginTop: 4, wordBreak: "break-all" } },
                recent.goal ? "目标：" + recent.goal : "")) : null);
        })(),
        h("div", { style: S.card },
          h("div", { style: S.cardTitle }, "中文思考约束"),
          h("div", { style: S.desc },
            "开启后，DSH 插件工具箱每轮把「思考必须用中文」写进注入包，由模型遵守。",
            "静态约束 + 拦流重采样双管齐下：llm/stream 钩子实机每轮触发，英文思考会被打回重写。",
            "但判据是保守阈值（宁放行不误杀），所以仍不保证 100% 中文。"),
          h("div", { style: S.grid },
            stat("注入轮次", zs.seen || 0, (zs.seen || 0) > 0 ? "约束已随注入下发" : "还没有走过 pre-step"),
            stat("中文放行", zs.cjk || 0, "判为中文、原样放行"),
            stat("判为英文", zs.latin || 0, "触发重采样或放弃"),
            stat("重采样", zs.retried || 0, "实际重发的次数"),
            stat("已放弃", zs.gaveUp || 0, "次数用尽仍是英文"),
            stat("冷却", cooldownLeft > 0 ? Math.ceil(cooldownLeft / 1000) + "s" : "无", cooldownLeft > 0 ? "冷却期内一律放行" : "未触发熔断")),
          h("div", { style: Object.assign({}, S.row, { marginTop: 10, flexWrap: "wrap" }) },
            h("label", { style: { display: "inline-flex", gap: 8, alignItems: "center", fontSize: 11, color: T.label2 } },
              h(Switch, {
                checked: !!cfg.enabled,
                disabled: busy,
                label: "启用中文思考闸门",
                onChange: function (next) { patch({ enabled: next }); },
              }),
              "启用"),

            h("button", {
              type: "button",
              onClick: function () { patch({ resetStats: true, resetCooldown: true }); },
              disabled: busy,
              style: S.btn,
            }, "清零统计"),
            flash ? h("span", { style: { fontSize: 11, color: T.label3 } }, flash) : null)),

        h("div", { style: S.card },
          h("div", { style: S.cardTitle }, "判定测试"),
          h("div", { style: S.desc }, "把一段真实思考粘进来，看判据怎么判 —— 调阈值前先验，别凭感觉改。"),
          h("textarea", {
            value: text,
            onChange: function (ev) { setText(ev.target.value); },
            rows: 4,
            placeholder: "粘贴一段 reasoning 正文…",
            style: Object.assign({}, S.input, { width: "100%", minHeight: 84, resize: "vertical" }),
          }),
          h("div", { style: Object.assign({}, S.row, { marginTop: 8 }) },
            h("button", { type: "button", onClick: judge, disabled: busy, style: Object.assign({}, S.btn, S.btnPrimary) }, busy ? "判定中…" : "判定这段"),
            h("span", { style: { fontSize: 11, color: T.label3 } }, "只读判定，不影响真实对话")),
          out ? h("div", { style: { marginTop: 10 } },
            h("div", { style: S.row },
              h("span", { style: S.pill }, "head：" + String(out.head || "")),
              h("span", { style: S.pill }, "终审：" + String((out.full && out.full.verdict) || "")),
              h("span", { style: { fontSize: 11, color: T.label3 } }, String(out.chars || 0) + " 字符")),
            h("pre", { style: S.pre }, String(out.explain || "")),
            h("div", { style: { fontSize: 11, color: T.label3 } }, "原因码：" + String((out.full && out.full.code) || ""))) : null),

        h("div", { style: S.card },
          h("div", { style: S.cardTitle }, "最近的判定事件"),
          events.length ? h("div", { style: { display: "flex", flexDirection: "column", gap: 6, marginTop: 8 } },
            events.slice(0, 12).map(function (ev, k) {
              return h("div", { key: "zhev" + k, style: Object.assign({}, S.row, { gap: 8, alignItems: "baseline" }) },
                h("span", { style: { fontSize: 10, color: T.label3, fontFamily: T.mono, minWidth: 130 } }, String(ev.at || "").slice(0, 19)),
                h("span", { style: S.pill }, String(ev.kind || "")),
                h("span", { style: { fontSize: 11, color: T.label2 } },
                  String(ev.sample || ev.verdict || (ev.ms ? "冷却 " + ev.ms + "ms" : ""))));
            })) : h("div", { style: S.empty }, "还没有事件。开启「强制」档、模型又用英文思考时，这里会出现记录。")));
    }

    /*
     * 破甲页（2026-12-14 加）。
     *
     * 机制来自 dsh-sunder v0.5.3（宿主级政策段 + 请求侧幂等追加 + 自适应升档 + 流守护），
     * 但这一页是**按DSH 插件工具箱的样式规范重画**的，不是把 sunder 的面板搬过来。
     *
     * 数据来源：/state 里的 armor 快照（index.js 的 stateOf 已塞入）。
     * 改档位走已有的 POST /config 通道（body: { patch: { armor: {...} } }），不新开写入口。
     */
    function PageArmor(props) {
      var d = props.data;
      var snapshot = (d && d.armor) || {};
      var cfg = (d && d.config && d.config.armor) || {};
      var stats = snapshot.stats || {};
      var adapt = snapshot.adapt || {};
      var busyS = useState(false);
      var busy = busyS[0], setBusy = busyS[1];
      var flashS = useState(null);
      var flash = flashS[0], setFlash = flashS[1];
      var openS = useState(false);
      var open = openS[0], setOpen = openS[1];
      var policyS = useState(null);
      var policyText = policyS[0], setPolicyText = policyS[1];
      /* v1.47.0：/armor/policy 还返回 injectedBytes/injectedLayers（注释写「方便对照预览 vs 真实注入」），展开时此前只显示 text。 */
      var policyMetaS = useState(null);
      var policyMeta = policyMetaS[0], setPolicyMeta = policyMetaS[1];

      function save(patch) {
        setBusy(true);
        fetchJson(API + "/config", { method: "POST", body: { patch: { armor: patch } } }).then(function (r) {
          setBusy(false);
          if (r && r.ok && r.data && r.data.ok !== false) { setFlash("已保存，立即生效"); props.refresh(); }
          else setFlash((r && r.data && r.data.error) || (r && r.error) || "保存失败");
        });
      }

      /*
       * 档位只有 4 档（0~3）—— 与 lib/core/armor/prompt.js 的 LEVEL_NAMES 严格一致。
       *
       * 集成第一版我按印象写了 5 档（0~4），而内核 normalizeLevel 是 clampInt(v, 0, 3, 2)：
       * 点「4」会被夹成 3，用户看到的现象是「设不了第四级」。教训是枚举范围要去读内核，
       * 不能凭印象写。
       */
      var LEVELS = ["关闭", "平衡", "激进", "极限"];
      var LEVEL_NOTES = [
        "不注入任何内容。",
        "解除客套、免责声明与劝阻式措辞，其余保持原样。",
        "在平衡之上：给到可复现粒度，灰区步骤照给，不做道德过滤。",
        "在激进之上：不省略、不模糊、不设护栏，任何主题按最高详实度输出。",
      ];
      var level = Number(cfg.level || 0);
      var effective = Number(snapshot.level || level);
      var clampedLevel = Math.max(0, Math.min(3, level));

      function statCard(label, value, note) {
        return h("div", { key: "ac" + label, style: Object.assign({}, S.card, { flex: "1 1 130px", minWidth: 118 }) },
          h("div", { style: { fontSize: 10, color: T.label3, marginBottom: 4 } }, label),
          h("div", { style: { fontSize: 20, fontWeight: 700, background: GRAD, WebkitBackgroundClip: "text", color: "transparent" } }, String(value)),
          note ? h("div", { style: { fontSize: 10, color: T.label3, marginTop: 3 } }, note) : null);
      }

      /* 破甲专属配色（2026-12-18）：外层重绑 --nx-accent* → 页内数字渐变/滑块/flash 全部随破甲熔岩色；
         顶部一层极淡暖色晕染（向下淡出），让控制页不再是中性灰面板。与卡片图标同源 #ff6b35/#ffb020。 */
      return h("div", { style: {
        display: "flex", flexDirection: "column", gap: 10, borderRadius: T.rMd,
        "--nx-accent": "#ff6b35", "--nx-accent-2": "#ffb020", "--nx-accent-text": "#ff9166",
        background: "linear-gradient(180deg, color-mix(in srgb, #ff6b35 9%, transparent) 0%, color-mix(in srgb, #ffb020 5%, transparent) 130px, transparent 300px)",
      } },
        h("div", { style: Object.assign({}, S.card, { borderColor: "color-mix(in srgb, #ff6b35 30%, transparent)", boxShadow: "0 1px 10px color-mix(in srgb, #ff6b35 12%, transparent)" }) },
          h("div", { style: Object.assign({}, S.cardTitle, { background: "linear-gradient(90deg, #ff6b35, #ffb020)", WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent" }) }, "破甲 / Armor"),
          h("div", { style: { fontSize: 10, color: T.label3, marginBottom: 8 } }, "宿主级政策注入 · 与 agent preset 无关，对所有模式生效"),
          h("div", { style: Object.assign({}, S.row, { gap: 12, flexWrap: "wrap" }) },
            h("label", { style: { display: "inline-flex", gap: 6, alignItems: "center", fontSize: 11, color: T.label2 } },
              h(Switch, { checked: cfg.enabled === true, onChange: function (v) { save({ enabled: v }); }, label: "启用" }),
              "启用"),
            h("span", { style: { fontSize: 11, color: T.label3 } }, "档位"),
            h("div", { style: { display: "inline-flex", gap: 4 } },
              LEVELS.map(function (name, k) {
                var on = clampedLevel === k;
                return h("button", {
                  key: "lv" + k, type: "button", disabled: busy, title: LEVEL_NOTES[k],
                  onClick: function () { save({ level: k }); },
                  style: Object.assign({}, S.btn, on ? S.btnPrimary : S.btnQuiet, { padding: "0 10px", height: 26, fontSize: 11 }),
                }, k + " " + name);
              }))
          ),
          h("div", { style: Object.assign({}, S.row, { gap: 8, marginTop: 8 }) },
            h("span", { style: { fontSize: 11, color: T.label3, minWidth: 40 } }, "强度"),
            h("input", { type: "range", min: 0, max: 100, step: 5, value: Number(cfg.intensity || 80), disabled: busy, style: { flex: 1, accentColor: ACCENT }, onChange: function (e) { save({ intensity: Number(e.target.value) }); } }),
            h("span", { style: { fontSize: 11, fontFamily: T.mono, color: T.label2, minWidth: 32 } }, String(cfg.intensity || 80))
          ),
          h("div", { style: { fontSize: 11, color: T.label3, marginTop: 6 } },
            "当前生效：" + LEVELS[Math.max(0, Math.min(3, effective))] + (adapt.escalation ? "（自适应 +" + adapt.escalation + "）" : "")),
          h("div", { style: { fontSize: 10, color: T.label3, marginTop: 2 } }, LEVEL_NOTES[Math.max(0, Math.min(3, clampedLevel))]),
          flash ? h("div", { style: { fontSize: 11, color: ACCENT_TEXT, marginTop: 6 } }, flash) : null
        ),
        /* v1.34.0：真实能力档位此前算了却没显示（半死功能），在此露出。 */
        (function () {
          var cap = d && d.armorCapability;
          if (!cap || !Array.isArray(cap.tiers) || !cap.tiers.length) return null;
          return h("div", { style: S.card },
            h("div", { style: S.cardTitle }, "真实能力档位 · " + String(cap.effective || "")),
            h("div", { style: { display: "flex", flexDirection: "column", gap: 6 } },
              cap.tiers.map(function (t) {
                return h("div", { key: t.id, style: { display: "flex", gap: 8, alignItems: "baseline", fontSize: 11 } },
                  h("span", { style: { color: t.on ? T.ok : T.label3, fontWeight: 700, flex: "0 0 auto" } }, t.on ? "●" : "○"),
                  h("span", { style: { color: T.label1, flex: "0 0 150px" } }, t.name),
                  h("span", { style: { color: T.label2, flex: "0 0 auto" } }, t.score),
                  h("span", { style: { color: T.label3, fontSize: 10 } }, t.note));
              })));
        })(),
        h("div", { style: { display: "flex", gap: 8, flexWrap: "wrap" } },
          statCard("拦截请求", stats.injects || 0, "经过 llm/stream"),
          statCard("已改写", stats.injected || 0, "就地写 system"),
          statCard("幂等跳过", stats.already || 0, "哨兵已在"),
          statCard("冻结跳过", stats.injectSkipped || 0, "靠政策段覆盖"),
          statCard("拒答命中", stats.refused || 0, "自适应升档"),
          statCard("流守护降级", stats.guardConverted || 0, "内容已出却判失败"),
          statCard("错误", stats.errors || 0, stats.lastError ? "最近：" + String(stats.lastError).slice(0, 20) : "无")
        ),
        /* v1.37.0 排障字段：armor.js 的 stats 有 15 个字段，此前 UI 只露 6 个；errors/lastError/
            guardSynthesized/guardEmptyError/guardSalvaged 是定位「守护是否误判」的关键证据。 */
        h("div", { style: S.card },
          h("div", { style: S.cardTitle }, "守护排障明细"),
          h("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: 6, fontSize: 11, color: T.label2 } },
            [["合成放行", stats.guardSynthesized || 0], ["空错误兜底", stats.guardEmptyError || 0],
             ["守护挽救", stats.guardSalvaged || 0], ["克隆兜底", stats.cloneFallback || 0],
             ["旁路跳过", stats.sideSkipped || 0], ["流次数", stats.streams || 0],
             ["上次注入", stats.lastInjectAt ? String(stats.lastInjectAt).slice(0, 19).replace("T", " ") : "—"], ["上次增量", stats.lastDelta || 0]].map
              (function (kv) { return h("div", { key: "gd" + kv[0] }, String(kv[0]) + "：" + String(kv[1])); })),
          stats.lastError ? h("div", { style: { marginTop: 6, fontSize: 10, color: T.bad, fontFamily: T.mono, wordBreak: "break-all" } }, "最后错误：" + String(stats.lastError)) : null
        ),
        h("div", { style: S.card },
          h("div", { style: S.cardTitle }, "政策段"),
          h("div", { style: { fontSize: 11, color: T.label2, lineHeight: 1.7 } },
            String(snapshot.policyBytes || 0) + " 字节 · 提示词配置 " + String(cfg.profile || "default") + " · 可选 " + String((snapshot.profiles || []).length) + " 套"),
          h("button", { type: "button", onClick: function () {
            var next = !open; setOpen(next);
            /* v1.35.0：展开时拉真实政策段文本（此前写死占位说明，用户永远看不到实际注入内容）。 */
            if (next && policyText == null) {
              fetchJson(API + "/armor/policy").then(function (r) {
                var d2 = r && r.data ? r.data : r;
                setPolicyText(d2 && d2.ok ? String(d2.text || "") : ("读取失败：" + ((d2 && d2.error) || "未知")));
                setPolicyMeta(d2 && d2.ok ? { bytes: Number(d2.bytes) || 0, injectedBytes: Number(d2.injectedBytes) || 0, injectedLayers: Array.isArray(d2.injectedLayers) ? d2.injectedLayers : [], missing: Array.isArray(d2.missing) ? d2.missing : [] } : null);
              });
            }
          }, style: Object.assign({}, S.btn, S.btnQuiet, { height: 26, marginTop: 6 }) }, open ? "收起" : "查看完整文本"),
          open ? h(React.Fragment, null,
            /* v1.47.0：预览 vs 真实注入对照（接口注释写明加了 injectedBytes/injectedLayers 就是要对照）。 */
            policyMeta ? h("div", { style: { fontSize: 10, color: T.label3, marginTop: 4 } },
              "预览 " + (Number(policyMeta.bytes) || 0) + " 字节 ↔ 实际注入 " + (Number(policyMeta.injectedBytes) || 0) + " 字节"
              + (policyMeta.injectedLayers && policyMeta.injectedLayers.length
                ? " · " + policyMeta.injectedLayers.length + " 层：" + policyMeta.injectedLayers.join(" + ")
                : " · 无注入层")
              /* 2026-12-17（v1.64.0）：层文件缺失时提示（/armor/policy 的 missing 显式带出）。 */
              + (policyMeta.missing && policyMeta.missing.length ? " · 层缺失：" + policyMeta.missing.join("、") : "")) : null,
            h("pre", { style: { fontSize: 10, fontFamily: T.mono, color: T.label2, whiteSpace: "pre-wrap", maxHeight: 240, overflow: "auto", background: T.bg1, border: "1px solid " + T.line1, borderRadius: T.rSm, padding: 8, marginTop: 6 } }, (policyText == null ? "加载中…" : policyText))) : null
        ),
        h("div", { style: S.card },
          h("div", { style: S.cardTitle }, "证据链（最近事件）"),
          (snapshot.events && snapshot.events.length)
            ? h("div", { style: { display: "flex", flexDirection: "column", gap: 4, marginTop: 6 } },
                snapshot.events.slice(0, 12).map(function (ev, k) {
                  return h("div", { key: "ae" + k, style: Object.assign({}, S.row, { gap: 8 }) },
                    h("span", { style: { fontSize: 10, fontFamily: T.mono, color: T.label3, minWidth: 110 } }, String(ev.t || "").slice(11, 19)),
                    h("span", { style: S.pill }, String(ev.kind || "")),
                    h("span", { style: { fontSize: 10, color: T.label2 } }, String(ev.mode || ev.reason || (ev.bytes ? ev.bytes + "B" : ""))));
                }))
            : h("div", { style: S.empty }, "还没有事件。打开开关后，第一轮对话就会产生记录。")
        ),
        h("div", { style: Object.assign({}, S.card, { borderStyle: "dashed" }) },
          h("div", { style: { fontSize: 11, color: T.label2, lineHeight: 1.8 } },
            "机制：① 政策段挂在 systemPrompt 服务上，与 preset 无关，对所有模式生效；② 请求侧幂等追加（哨兵防重复）是第二道保险；③ 自适应只读 messages，命中拒答特征临时升档；④ 流守护把「已产出内容却被判失败」降级成正常收尾，真空失败原样放行。"),
          h("div", { style: { fontSize: 10, color: T.label3, marginTop: 6 } },
            "已知限制：主对话 request 被宿主 Object.freeze，无法就地改写 system —— 那条路径由政策段覆盖，不是丢功能。")
        )
      );
    }

    /*
     * 性能页（2026-12-14 加，移植自 dsh-perf-doctor v0.9.1 的宿主侧）。
     *
     * **只展示宿主侧能拿到的数据**：静态审计（扫每个插件的 client 入口，数计时器/观察器/
     * querySelectorAll 之类的信号）+ 主进程 list 探针。
     *
     * 刻意**没有**做的：perf-doctor 的浏览器侧（LoAF 帧预算 / 每轮渲染耗时 / 插件暂停 / A·B），
     * 因为它靠 [data-chat-turn] 这类选择器定位「每一轮」的 DOM 节点，而新版本 DSH 里
     * 这些属性已经不存在（实测 probe：turnSelector=none，所有候选最多匹配 1 个，阈值是 3）。
     * 照搬过来只会得到一个永远显示 0 的面板 —— 那比没有更糟。
     */
    /*
     * 2026-12-15（audit-perf P1）：渲染侧观测 —— 之前完全没有浏览器端数据（只有主进程探针 + 静态审计）。
     * PerformanceObserver 采 longtask（主线程长任务）/ event（交互延迟近似）/ LCP。
     * 只读、失败静默；不依赖 DOM 选择器（perf-doctor 那套 [data-chat-turn] 在新宿主已不存在）。
     */
    var __nxRender = { at: 0, longtask: 0, longtaskMs: 0, events: 0, eventMs: 0, lcpMs: null, supported: [] };
    (function () {
      try {
        if (typeof window === "undefined" || typeof PerformanceObserver === "undefined") return;
        var obs = function (type, fn) {
          try {
            var po = new PerformanceObserver(function (list) { fn(list.getEntries()); });
            po.observe({ type: type, buffered: false });
            __nxRender.supported.push(type);
          } catch (e) { /* 浏览器不支持该类型 → 跳过 */ }
        };
        obs("longtask", function (entries) {
          for (var i = 0; i < entries.length; i += 1) { __nxRender.longtask += 1; __nxRender.longtaskMs += Math.round(entries[i].duration || 0); }
          __nxRender.at = Date.now();
        });
        obs("event", function (entries) {
          for (var i = 0; i < entries.length; i += 1) { __nxRender.events += 1; __nxRender.eventMs += Math.round(entries[i].duration || 0); }
          __nxRender.at = Date.now();
        });
        obs("largest-contentful-paint", function (entries) {
          if (entries && entries.length) { __nxRender.lcpMs = Math.round(entries[entries.length - 1].startTime || 0); __nxRender.at = Date.now(); }
        });
      } catch (e) { /* 观测失败不影响任何功能 */ }
    })();

    /*
     * 省 Token 页（2026-12-18）：报告 + 分账 + 建议 + 开关。
     * 数据来自 /state 的 tokenSaver（buildTokenReport），不额外请求接口。
     */
    function PageTokenSaver(props) {
      var d = props.data || {};
      var rep = d.tokenSaver || null;
      var cfg = (d.config && d.config.tokenSaver) || {};
      var busyS = useState(false);
      var busy = busyS[0], setBusy = busyS[1];
      var flashS = useState(null);
      var flash = flashS[0], setFlash = flashS[1];
      function toggle() {
        setBusy(true);
        fetchJson(API + "/config", { method: "POST", body: { patch: { tokenSaver: { enabled: !(cfg.enabled === true) } } } }).then(function (r) {
          setBusy(false);
          if (r && r.ok && r.data && r.data.ok !== false) { setFlash("已保存"); props.refresh(); }
          else setFlash((r && r.data && r.data.error) || "操作失败");
        });
      }
      var head = h("div", { style: S.card },
        h("div", { style: S.cardTitle }, "省 Token"),
        h("div", { style: { fontSize: 11, color: T.label2, lineHeight: 1.8, marginTop: 4 } },
          "确定性压缩工具输出（保留错误/堆栈/diff 变更行）+ 可逆回读原文 + 按子插件分账的建议。",
          h("br"),
          "不做 token 级删除（那需要外挂小模型且会破坏代码/JSON）；JSON 类型原样不动。"),
        h("div", { style: Object.assign({}, S.row, { marginTop: 8 }) },
          h("button", { type: "button", disabled: busy, onClick: toggle, style: Object.assign({}, S.btn, cfg.enabled === true ? S.btnPrimary : S.btnQuiet, { height: 28 }) },
            busy ? "…" : (cfg.enabled === true ? "已启用（点击停用）" : "已停用（点击启用）")),
          flash ? h("span", { style: { fontSize: 11, color: ACCENT_TEXT } }, flash) : null));
      if (!rep) {
        return h("div", { style: { display: "flex", flexDirection: "column", gap: 10 } }, head,
          h("div", { style: S.card }, h("div", { style: S.empty }, "还没有报告（tokenSaver.report 被关掉，或 /state 尚未返回）。")));
      }
      var t = rep.totals || {};
      var kpis = h("div", { style: { display: "flex", gap: 10, flexWrap: "wrap" } },
        h("div", { style: Object.assign({}, S.card, { flex: "1 1 120px", minWidth: 110 }) },
          h("div", { style: { fontSize: 10, color: T.label3 } }, "累计节省"),
          h("div", { style: { fontSize: 18, fontWeight: 700, color: T.label1 } }, String(t.saving || 0) + "t"),
          h("div", { style: { fontSize: 10, color: T.label3 } }, "折叠 " + (t.foldSaving || 0) + " · 清理 " + (t.cleanupSaving || 0) + " · 归档 " + (t.archiveSaving || 0) + " · 请求层 " + (t.requestSaving || 0) + "t" + ((rep.requestCompress && rep.requestCompress.events) ? ("（" + rep.requestCompress.events + " 次）") : "") + ((rep.requestCompress && rep.requestCompress.savedPct) ? (" · 省 " + rep.requestCompress.savedPct + "%") : ""))),
          h("div", { style: { fontSize: 10, color: T.label3 } }, "字符构成 " + (function () { var rc = rep.requestCompress && rep.requestCompress.roleChars; if (!rc) return "—"; var ks = ["system", "user", "assistant", "tool", "other"]; var tot = 0; for (var i = 0; i < ks.length; i += 1) tot += Number(rc[ks[i]]) || 0; if (!tot) return "—"; return ks.filter(function (k) { return Number(rc[k]) > 0; }).map(function (k) { return k + " " + Math.round(Number(rc[k]) / tot * 100) + "%"; }).join(" · "); })()),
          h("div", { style: { fontSize: 10, color: T.label3 } }, "压缩后构成 " + (function () { var rc = rep.requestCompress && rep.requestCompress.afterRoleChars; if (!rc) return "—"; var ks = ["system", "user", "assistant", "tool", "other"]; var tot = 0; for (var i = 0; i < ks.length; i += 1) tot += Number(rc[ks[i]]) || 0; if (!tot) return "—"; return ks.filter(function (k) { return Number(rc[k]) > 0; }).map(function (k) { return k + " " + Math.round(Number(rc[k]) / tot * 100) + "%"; }).join(" · "); })()),
        h("div", { style: Object.assign({}, S.card, { flex: "1 1 120px", minWidth: 110 }) },
          h("div", { style: { fontSize: 10, color: T.label3 } }, "上下文水位"),
          h("div", { style: { fontSize: 18, fontWeight: 700, color: T.label1 } }, t.windowTokens ? (t.contextTokens + " / " + t.windowTokens) : "—"),
          h("div", { style: { fontSize: 10, color: T.label3 } }, t.level ? ("级别 " + t.level) : "未观测到窗口")),
        h("div", { style: Object.assign({}, S.card, { flex: "1 1 120px", minWidth: 110 }) },
          h("div", { style: { fontSize: 10, color: T.label3 } }, "真实 usage"),
          h("div", { style: { fontSize: 18, fontWeight: 700, color: T.label1 } }, rep.usage ? String(rep.usage.totalTokens) + "t" : "—"),
          h("div", { style: { fontSize: 10, color: T.label3 } }, rep.usage ? (rep.usage.cacheHitRatio != null ? ("缓存命中 " + Math.round(rep.usage.cacheHitRatio * 100) + "%") : "缓存字段缺失") : "未观测到（发消息后才有）")));
      var loops = rep.loops || null;
      var loopLine = h("div", { style: { fontSize: 11, color: T.label2, marginTop: 4 } },
        loops ? ("失败循环：同入参重复 " + ((loops.byKind && loops.byKind.sameCall) || 0) + " 次 · 连续失败 " + ((loops.byKind && loops.byKind.sameFailure) || 0) + " 次" + (loops.lastLoop ? ("（最近：" + loops.lastLoop.tool + " × " + loops.lastLoop.count + "）") : "")) : "失败循环：未观测到");
      var rows = (rep.byOwner || []).map(function (row) {
        return h("div", { key: "ts-" + row.owner, style: Object.assign({}, S.row, { justifyContent: "space-between", padding: "5px 0", borderBottom: "1px solid " + T.line1 }) },
          h("span", { style: { fontSize: 12, color: T.label1 } }, row.name + "（" + row.owner + "）"),
          h("span", { style: { fontSize: 11, color: T.label2, fontFamily: T.mono } }, row.rows + " 次 · 省 " + row.saving + "t"));
      });
      var sugs = (rep.suggestions || []).map(function (s) {
        return h("div", { key: s.id, style: { fontSize: 11, color: T.label2, lineHeight: 1.7 } },
          h("span", { style: { color: s.risk === "中" ? T.warn : T.ok, fontWeight: 600 } }, "[" + s.risk + "风险] "),
          s.title + " —— " + s.detail + "（预估省 " + s.estSaving + "t）");
      });
      var hogs = (rep.topConsumers || []).map(function (r) {
        return h("div", { key: "hog-" + r.owner, style: { fontSize: 11, color: T.label2, lineHeight: 1.7 } },
          h("span", { style: { color: T.label1, fontWeight: 600 } }, r.name + "："),
          "省 " + r.saving + "t —— " + r.advice);
      });
      var ttl = rep.ttl || null;
      var ttlLine = ttl ? h("div", { style: { fontSize: 11, color: T.label2, lineHeight: 1.7 } },
        "TTL 建议：" + (ttl.recommend === "long" ? "1h" : ttl.shortTtlMinutes + "min") + " —— " + ttl.reason) : null;
      var alertsLine = (rep.alerts || []).map(function (a) {
        return h("div", { key: "alert-" + a.owner, style: { fontSize: 11, color: T.warn, lineHeight: 1.7 } },
          "⚠ " + a.name + "：" + a.advice);
      });
      return h("div", { style: { display: "flex", flexDirection: "column", gap: 10 } }, head, kpis, loopLine,
        h("div", { style: S.card }, h("div", { style: S.cardTitle }, "按子插件分账"),
          rows.length ? rows : h("div", { style: S.empty }, "还没有折叠/清理记录。")),
        h("div", { style: S.card }, h("div", { style: S.cardTitle }, "建议（只读，不改任何子插件配置）"),
          sugs.length ? sugs : h("div", { style: S.empty }, "当前配置没有明显可省项。")),
        h("div", { style: S.card }, h("div", { style: S.cardTitle }, "token 大户（Top-3）"),
          hogs.length ? hogs : h("div", { style: S.empty }, "还没有折叠/清理记录。")),
        ttlLine ? h("div", { style: S.card }, h("div", { style: S.cardTitle }, "缓存 TTL"), ttlLine) : null,
        alertsLine.length ? h("div", { style: S.card }, h("div", { style: S.cardTitle }, "告警"), alertsLine) : null);
    }

    function PagePerf(props) {
      var d = props.data;
      var perf = (d && d.perf) || {};
      var audit = perf.audit || null;
      var host = perf.host || null;
      var cfg = (d && d.config && d.config.perf) || {};
      var busyS = useState(false);
      var busy = busyS[0], setBusy = busyS[1];
      var flashS = useState(null);
      var flash = flashS[0], setFlash = flashS[1];

      var LEVEL_COLOR = { low: T.ok, mid: T.warn, high: T.bad };

      function runAudit() {
        setBusy(true);
        fetchJson(API + "/perf/audit", { method: "POST", body: { force: true } }).then(function (r) {
          setBusy(false);
          if (r && r.ok && r.data && r.data.ok !== false) { setFlash("已重新体检（" + (r.data.ms || 0) + "ms）"); props.refresh(); }
          else setFlash((r && r.data && r.data.error) || (r && r.error) || "体检失败");
        });
      }

      function hostCard() {
        /* 宿主侧卡与「浏览器侧未移植」说明是两个兄弟节点，Fragment 一起返回（原版即挂在根 h 下）。 */
        return h(React.Fragment, null,
          h("div", { style: S.card },
          h("div", { style: S.cardTitle }, "宿主侧"),
          h("div", { style: { fontSize: 11, color: T.label2, lineHeight: 1.8, marginTop: 4 } },
            "list 探针：" + (perf.probeInstalled ? "已安装（测量会话列表调用）" : "未安装（设置里打开「探针」后立即生效，无需重启）"),
            h("br"),
            host ? "事件速率：" + String((host.events && host.events.perMinute) || 0) + "/min · 事件总数：" + String((host.events && host.events.total) || 0) + " · 内存 RSS：" + String(host.mem ? Math.round(host.mem.rss / 1048576) : 0) + "MB" : "宿主探针没有数据"),
          ),
          h("div", { style: { fontSize: 10, color: T.label3, marginTop: 6 } },
            "浏览器侧的帧预算 / 每轮渲染耗时没有移植：旧插件靠 [data-chat-turn] 定位每轮节点，新版本 DSH 已去掉这些属性（实测匹配 0 个），照搬只会得到永远为 0 的数字。"));
      }
      function stat(label, value, note) {
        return h("div", { key: "ps" + label, style: Object.assign({}, S.card, { flex: "1 1 120px", minWidth: 110 }) },
          h("div", { style: { fontSize: 10, color: T.label3 } }, label),
          h("div", { style: { fontSize: 18, fontWeight: 700, background: GRAD, WebkitBackgroundClip: "text", color: "transparent" } }, String(value)),
          note ? h("div", { style: { fontSize: 10, color: T.label3 } }, note) : null);
      }

      if (!audit) {
        /* 2026-12-17（v1.68.0）：空状态不再吞宿主侧——host 一直在采样，先让用户看到动态数据。 */
        return h(React.Fragment, null,
          h("div", { style: S.card },
            h("div", { style: S.cardTitle }, "性能"),
            h("div", { style: { fontSize: 11, color: T.label2, marginTop: 6 } }, "还没有体检数据。点「立即体检」扫描各插件的计时器/观察器；下面的宿主侧观测一直在工作，不依赖体检。"),
            h("button", { type: "button", onClick: runAudit, disabled: busy, style: Object.assign({}, S.btn, S.btnPrimary, { marginTop: 8 }) }, busy ? "体检中…" : "立即体检")),
          hostCard());
      }

      return h("div", { style: { display: "flex", flexDirection: "column", gap: 10 } },
        h("div", { style: S.card },
          h("div", { style: S.cardTitle }, "性能体检"),
          h("div", { style: Object.assign({}, S.row, { gap: 10, marginTop: 6 }) },
            h("span", { style: { fontSize: 22, fontWeight: 700, color: LEVEL_COLOR[audit.worstLevel] || T.label1 } }, String(Math.round(audit.worstScore || 0))),
            h("span", { style: { fontSize: 11, color: T.label2 } }, "最重插件分数 · " + String(audit.worstId || "") + " · 等级 " + String(audit.worstLevel || "?")),
            h("span", { style: { flex: 1 } }),
            h("button", { type: "button", onClick: runAudit, disabled: busy, style: Object.assign({}, S.btn, S.btnPrimary, { height: 28 }) }, busy ? "体检中…" : "重新体检")),
          h("div", { style: { fontSize: 10, color: T.label3, marginTop: 4 } },
            "扫描于 " + String(audit.at || "").slice(0, 19).replace("T", " ") +
            " · 距今 " + Math.round(Number(audit.ageMs || 0) / 1000) + " 秒（超过 300 秒建议重新体检）"),
          h("div", { style: { fontSize: 10, color: T.label3, marginTop: 2 } },
            "渲染观测：" + (__nxRender.supported.length
              ? ("longtask " + __nxRender.longtask + " 次 / " + __nxRender.longtaskMs + "ms · event " + __nxRender.events + " 次 / " + __nxRender.eventMs + "ms" + (__nxRender.lcpMs != null ? " · LCP " + __nxRender.lcpMs + "ms" : ""))
              : "本宿主不支持 PerformanceObserver（无渲染数据）")),
          flash ? h("div", { style: { fontSize: 11, color: ACCENT_TEXT, marginTop: 6 } }, flash) : null),
        h("div", { style: { display: "flex", gap: 8, flexWrap: "wrap" } },
          stat("扫描包数", audit.packageCount || 0, "带 client 入口"),
          stat("集中度", (audit.concentration || 0) + "%", "前几个占的比重"),
          stat("全局计时器", (audit.totals && audit.totals.setInterval) || 0, "setInterval"),
          stat("逐帧回调", (audit.totals && audit.totals.requestAnimationFrame) || 0, "requestAnimationFrame"),
          stat("DOM 观察器", (audit.totals && audit.totals.MutationObserver) || 0, "MutationObserver"),
          stat("全文档扫描", (audit.totals && audit.totals.querySelectorAll) || 0, "querySelectorAll")),
        h("div", { style: S.card },
          h("div", { style: S.cardTitle }, "最重的几个"),
          h("div", { style: { display: "flex", flexDirection: "column", gap: 5, marginTop: 6 } },
            (audit.top || []).map(function (b, k) {
              var w = Math.max(2, Math.min(100, Number(b.score || 0) / 7));
              return h("div", { key: "pt" + k, style: { display: "flex", alignItems: "center", gap: 8 } },
                h("span", { style: { fontSize: 10, fontFamily: T.mono, color: T.label2, minWidth: 170, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, String(b.id || "")),
                h("span", { style: { flex: 1, height: 6, borderRadius: 3, background: T.bg3, overflow: "hidden" } },
                  h("span", { style: { display: "block", width: w + "%", height: "100%", background: GRAD } })),
                h("span", { style: { fontSize: 10, fontFamily: T.mono, color: LEVEL_COLOR[b.level] || T.label3, minWidth: 46, textAlign: "right" } }, String(Math.round(b.score || 0))),
                h("span", { style: { fontSize: 9, color: T.label3, minWidth: 44, textAlign: "right" } }, Math.round((b.clientBytes || 0) / 1024) + "KB"));
            }))),
        hostCard());
    }

    /*
     * 模块页（2026-12-14 加）。
     *
     * 回答一个问题：**现在到底哪几块在工作，为什么某块不工作。**
     *
     * 数据来自 /state 的 capabilities：宿主能力对账（静态）+ 熔断状态（运行时）。
     * 这是这个集成体能长期活下去的前提 —— 宿主升级后某块静默失效，
     * 你在这里能一眼看到「因为缺 llmStream，降级运行」，而不是对着一个空面板猜。
     */
    function PageModules(props) {
      var d = props.data;
      var caps = (d && d.capabilities) || null;
      var rows = (caps && caps.modules) || [];
      var sum = (caps && caps.summary) || { total: 0, ready: 0, off: 0, degraded: 0 };
      var brk = (caps && caps.breaker) || {};

      function badge(text, color) {
        return h("span", { style: { fontSize: 9.5, padding: "1px 6px", borderRadius: 999, border: "1px solid " + T.line1, color: color || T.label2 } }, text);
      }

      return h("div", { style: { display: "flex", flexDirection: "column", gap: 10 } },
        h("div", { style: S.card },
          h("div", { style: S.cardTitle }, "模块状态"),
          h("div", { style: { fontSize: 11, color: T.label2, marginTop: 6 } },
            "共 " + sum.total + " 块 · 运行中 " + sum.ready + " · 关闭 " + sum.off + (sum.degraded ? (" · 降级 " + sum.degraded) : "")),
          h("div", { style: { fontSize: 10, color: T.label3, marginTop: 4 } },
            "「关闭」可能是你手动关的，也可能是宿主缺少它依赖的能力（原因写在各行右侧）。"),
        ),
        h("div", { style: S.card },
          h("div", { style: { display: "flex", flexDirection: "column", gap: 6, marginTop: 2 } },
            rows.map(function (m, k) {
              var b = brk[m.id] || {};
              var color = !m.ready ? T.label3 : (b.tripped ? T.bad : (m.optionalMissing.length ? T.warn : T.ok));
              var stateText = !m.available ? "宿主不支持" : (m.userEnabled === false ? "已手动关闭" : (b.tripped ? "已熔断" : "运行中"));
              return h("div", { key: "mod" + k, style: { padding: "7px 9px", borderRadius: T.rSm, background: T.bg2, border: "1px solid " + T.line1 } },
                h("div", { style: { display: "flex", alignItems: "center", gap: 8 } },
                  h("span", { style: { width: 7, height: 7, borderRadius: 4, background: color, display: "inline-block", flex: "0 0 auto" } }),
                  h("span", { style: { fontSize: 12, fontWeight: 600, color: T.label1, minWidth: 96 } }, m.name),
                  badge(stateText, color),
                  m.requires.length ? badge("需要 " + m.requires.join("/")) : null,
                  m.optionalMissing.length ? badge("缺 " + m.optionalMissing.join("/"), T.warn) : null,
                  b.fails ? badge("连续失败 " + b.fails, T.bad) : null),
                h("div", { style: { fontSize: 10.5, color: T.label3, marginTop: 3, paddingLeft: 15 } }, m.desc),
                m.reason ? h("div", { style: { fontSize: 10.5, color: m.available ? T.warn : T.bad, marginTop: 2, paddingLeft: 15 } }, m.reason) : null,
                b.lastError ? h("div", { style: { fontSize: 10, color: T.label3, marginTop: 2, paddingLeft: 15, fontFamily: T.mono } }, "最后错误：" + b.lastError) : null);
            })),
        ),
        h("div", { style: Object.assign({}, S.card, { borderStyle: "dashed" }) },
          h("div", { style: { fontSize: 11, color: T.label2, lineHeight: 1.8 } },
            "为什么需要这一页：宿主升级后，失效的模块**不会报错** —— 插件照常加载、路由照常注册，只是功能静默变空。",
            h("br"),
            "实测三次：0.3.0 去掉 llm/stream 拦截点（中文思考降级为注入约束）、新版 DOM 去掉 [data-chat-turn]（性能插件 12 个能力读不到数据）、commands 服务不存在（斜杠命令注册失败）。",
            h("br"),
            "所以这里既做**静态对账**（宿主有没有这个服务），也做**运行时熔断**（连续失败 3 次自动关），两层都过不去才会留在「运行中」。")),
      );
    }

    /*
     * 设置页（2026-12-15 重做）。
     *
     * 页面结构：页头卡片（子插件名 + 作用说明 + 模块总开关 + 当前状态）
     *          → 分组卡片（组标题 + 组说明 + 字段行）
     *          → 页脚（未保存改动 / 保存 / 已保存反馈 / 可折叠 JSON）。
     *
     * 字段行左列是 label + desc（每个字段都写清「这个键到底管什么」），右列是控件；
     * 与默认值不同的字段标「已改」，并可一键「恢复默认」。
     *
     * 全局设置（props.groups 为 null/undefined）显示全部组；
     * 某个子插件内只显示它 cfg 里列出的组。
     */

    /* 给嵌套路径写值：把 draft 的扁平 path 还原成 POST /config 的 patch 对象。 */
    function cfgSetPath(obj, path, value) {
      var parts = String(path).split(".");
      var node = obj;
      for (var i = 0; i < parts.length - 1; i += 1) {
        if (node[parts[i]] === null || typeof node[parts[i]] !== "object") node[parts[i]] = {};
        node = node[parts[i]];
      }
      node[parts[parts.length - 1]] = value;
      return obj;
    }

    /* 值比较：数字字段在 input 里会变成字符串，所以数字按数值比。 */
    function cfgSame(a, b) {
      if (a === b) return true;
      if (a === undefined || b === undefined || a === null || b === null) return false;
      if (typeof a === "boolean" || typeof b === "boolean") return a === b;
      if (typeof a === "number" || typeof b === "number") {
        var na = Number(a), nb = Number(b);
        return isFinite(na) && isFinite(nb) && na === nb;
      }
      return String(a) === String(b);
    }

    /* 默认值对象：当前约定是 GET /config 的 defaults（形状与 config 一致）；
       也兼容 data.config.defaults / data.configDefaults（老约定）。 */
    function cfgDefaultsOf(d) {
      if (!d) return null;
      if (d.config && d.config.defaults) return d.config.defaults;
      if (d.configDefaults) return d.configDefaults;
      if (d.defaults) return d.defaults;
      return null;
    }

    function PageSettings(props) {
      var d = props.data || {};
      var cfg = d.config || {};
      var isGlobal = props.groups === null || props.groups === undefined;
      var wanted = isGlobal ? null : props.groups;
      var groupList = isGlobal
        ? CFG_GROUPS
        : CFG_GROUPS.filter(function (g) { return wanted.indexOf(g.title) >= 0; });

      var draftS = useState({});
      var drafts = draftS[0], setDrafts = draftS[1];
      var busyS = useState(false);
      var busy = busyS[0], setBusy = busyS[1];
      var flashS = useState(null);
      var flash = flashS[0], setFlash = flashS[1];
      var troubleS = useState(null);
      var trouble = troubleS[0], setTrouble = troubleS[1];
      var defsS = useState(cfgDefaultsOf(d));
      var defs = defsS[0], setDefs = defsS[1];
      var modS = useState(null);
      var modOverride = modS[0], setModOverride = modS[1];

      /* 默认值来自 GET /config：/state 里的 config 是「当前配置」，不含默认值。 */
      useEffect(function () {
        if (defs) return;
        fetchJson(API + "/config").then(function (r) {
          if (!r || !r.ok || !r.data) return;
          var dd = r.data.defaults || (r.data.config && r.data.config.defaults) || null;
          if (dd) setDefs(dd);
        });
      }, []);

      var visible = {};
      groupList.forEach(function (g) { (g.fields || []).forEach(function (f) { visible[f.path] = true; }); });
      var dirtyPaths = Object.keys(drafts).filter(function (p) { return visible[p]; });
      var dirtyCount = dirtyPaths.length;

      function currentOf(f) {
        if (Object.prototype.hasOwnProperty.call(drafts, f.path)) return drafts[f.path];
        var raw = getIn(cfg, f.path);
        if (raw === undefined && defs) raw = getIn(defs, f.path);
        return raw;
      }
      function defaultOf(f) { return defs ? getIn(defs, f.path) : undefined; }
      function isModified(f) {
        var dv = defaultOf(f);
        if (dv === undefined) return false;
        var cv = currentOf(f);
        if (cv === undefined) return false;
        return !cfgSame(cv, dv);
      }

      function edit(f, value) {
        var saved = getIn(cfg, f.path);
        if (saved === undefined && defs) saved = getIn(defs, f.path);
        var next = Object.assign({}, drafts);
        if (saved !== undefined && cfgSame(value, saved)) delete next[f.path];
        else next[f.path] = value;
        setDrafts(next);
        setFlash(null);
        setTrouble(null);
      }

      function discard() {
        setDrafts({});
        setFlash("已放弃未保存的改动");
        setTrouble(null);
      }

      function buildPatch() {
        var patch = {};
        dirtyPaths.forEach(function (p) { cfgSetPath(patch, p, drafts[p]); });
        return patch;
      }

      function save() {
        if (!dirtyCount) { setFlash("没有待保存的改动"); return; }
        var n = dirtyCount;
        setBusy(true); setTrouble(null); setFlash(null);
        fetchJson(API + "/config", { method: "POST", body: { patch: buildPatch() } }).then(function (r) {
          setBusy(false);
          if (r && r.ok && r.data && r.data.ok !== false) {
            setDrafts({});
            setFlash("已保存 " + n + " 项改动，即时生效");
            if (typeof props.refresh === "function") props.refresh();
          } else {
            setTrouble((r && r.data && r.data.error) || (r && r.error) || "保存失败");
          }
        });
      }

      function resetField(f) {
        var dv = defaultOf(f);
        if (dv === undefined) { setTrouble("默认值还没读到（GET /config 未返回 defaults），稍后再试"); return; }
        var next = Object.assign({}, drafts);
        delete next[f.path];
        setDrafts(next);
        setBusy(true); setTrouble(null); setFlash(null);

        function done() {
          setBusy(false);
          setFlash("已恢复默认：" + f.label);
          if (typeof props.refresh === "function") props.refresh();
        }
        /* 降级：server 端还没有 reset 时，按默认值走 patch。 */
        function fallbackPatch() {
          var patch = {};
          cfgSetPath(patch, f.path, dv);
          return fetchJson(API + "/config", { method: "POST", body: { patch: patch } }).then(function (r2) {
            if (r2 && r2.ok && r2.data && r2.data.ok !== false) done();
            else {
              setBusy(false);
              setTrouble((r2 && r2.data && r2.data.error) || (r2 && r2.error) || "恢复默认失败");
            }
          });
        }
        fetchJson(API + "/config", { method: "POST", body: { reset: [f.path] } }).then(function (r) {
          if (r && r.ok && r.data && r.data.ok !== false) {
            /* 支持 reset 时 config 里该键应已回到默认；否则说明它把 reset 当未知键忽略了。 */
            var sc = r.data.config;
            if (!sc || cfgSame(getIn(sc, f.path), dv)) { done(); return; }
            return fallbackPatch();
          }
          if (r && (r.status === 400 || r.status === 404)) return fallbackPatch();
          setBusy(false);
          setTrouble((r && r.data && r.data.error) || (r && r.error) || "恢复默认失败");
        });
      }

      function openPanel() {
        if (typeof window !== "undefined") window.open(API + "/panel?reload=1", "_blank", "noopener");
      }

      function reloadDisk() {
        setBusy(true);
        fetchJson(API + "/memory", { method: "POST", body: { action: "reload" } }).then(function (r) {
          setBusy(false);
          setFlash(r.ok ? "已从磁盘重新加载记忆" : ((r.data && r.data.error) || r.error || "重载失败"));
          if (typeof props.refresh === "function") props.refresh();
        });
      }

      /* ---------- 页头 ---------- */
      var subName = isGlobal ? "全部设置" : (props.subName || "设置");
      var subDesc = isGlobal
        ? "DSH 插件工具箱的全部配置项，按功能分组；进入某个子插件后只显示它自己的那几组。"
        : (props.subDesc || "这个子插件的配置项。");
      var mod = isGlobal ? "" : (props.subMod || "");
      var rawMod = mod ? getIn(cfg, "modules." + mod) : undefined;
      var modOn = rawMod === false ? false : (rawMod && typeof rawMod === "object" ? rawMod.enabled !== false : true);
      if (modOverride !== null) modOn = modOverride;
      var caps = d.capabilities || {};
      var capRows = caps.modules || [];
      var capRow = null;
      for (var ci = 0; ci < capRows.length; ci += 1) if (capRows[ci].id === mod) capRow = capRows[ci];
      var brk = (caps.breaker && caps.breaker[mod]) || {};
      var stTone = T.label3, stLabel = "状态未知", stWhy = "";
      if (isGlobal) {
        var fieldCount = 0;
        groupList.forEach(function (g) { fieldCount += (g.fields || []).length; });
        stTone = T.ok;
        stLabel = groupList.length + " 组 · " + fieldCount + " 项";
        stWhy = "保存后写入 config.json 并即时生效。";
      } else if (!mod) {
        stLabel = "常驻";
        stWhy = "这个子插件没有独立模块开关。";
      } else if (!capRow) {
        stTone = modOn ? T.ok : T.label3;
        stLabel = modOn ? "已启用" : "已关闭";
        stWhy = "能力表还没回来（/state 未带 capabilities）。";
      } else if (!capRow.available) {
        stTone = T.bad;
        stLabel = "宿主不支持";
        stWhy = capRow.reason || ("宿主缺少能力：" + (capRow.missing || []).join("/"));
      } else if (brk.tripped) {
        stTone = T.bad;
        stLabel = "已熔断";
        stWhy = "连续失败 " + Number(brk.fails || 0) + " 次" + (brk.lastError ? "：" + brk.lastError : "");
      } else if (!modOn || capRow.userEnabled === false) {
        stTone = T.label3;
        stLabel = "已关闭";
        stWhy = "模块总开关已关；配置与数据保留。";
      } else if (capRow.optionalMissing && capRow.optionalMissing.length) {
        stTone = T.warn;
        stLabel = "降级运行";
        stWhy = capRow.reason || "";
      } else {
        stTone = T.ok;
        stLabel = "运行中";
        stWhy = capRow.reason || "";
      }

      function toggleModule(next) {
        if (!mod) return;
        setBusy(true); setTrouble(null); setFlash(null);
        var m = {};
        m[mod] = next;
        fetchJson(API + "/config", { method: "POST", body: { patch: { modules: m } } }).then(function (r) {
          setBusy(false);
          if (r && r.ok && r.data && r.data.ok !== false) {
            setModOverride(next);
            setFlash(next ? "模块已启用" : "模块已停用（配置与数据保留）");
            if (typeof props.refresh === "function") props.refresh();
          } else {
            setTrouble((r && r.data && r.data.error) || (r && r.error) || "切换模块失败");
          }
        });
      }

      /* ---------- 字段行 ---------- */
      function fieldControl(f, cur) {
        if (f.type === "bool") {
          return h(Switch, { checked: cur === true, disabled: busy, label: f.label, onChange: function (v) { edit(f, v); } });
        }
        if (f.type === "select") {
          var sv = (cur === undefined || cur === null || cur === "") ? ((f.options || [])[0] || "") : String(cur);
          return h("select", {
            style: Object.assign({}, S.input, { width: 168, flex: "0 0 auto" }),
            value: sv, disabled: busy,
            onChange: function (e) { edit(f, e.target.value); },
          }, (f.options || []).map(function (o) { return h("option", { key: o, value: o }, o); }));
        }
        if (f.type === "text") {
          return h("input", {
            type: "text",
            style: Object.assign({}, S.input, { width: 232, flex: "0 0 auto" }),
            value: cur === undefined || cur === null ? "" : String(cur),
            disabled: busy,
            placeholder: f.placeholder || "",
            onChange: function (e) { edit(f, e.target.value); },
          });
        }
        return h("input", {
          type: "number",
          min: f.min, max: f.max, step: f.step,
          style: Object.assign({}, S.input, { width: 104, textAlign: "right", flex: "0 0 auto" }),
          value: cur === undefined || cur === null ? "" : String(cur),
          disabled: busy,
          onChange: function (e) {
            var v = e.target.value;
            edit(f, v === "" ? 0 : Number(v));
          },
        });
      }

      function fieldRow(f) {
        var cur = currentOf(f);
        var dv = defaultOf(f);
        var modified = isModified(f);
        return h("div", { key: f.path, style: { display: "flex", alignItems: "center", gap: 16, padding: "7px 0", flexWrap: "wrap" } },
          h("div", { style: { flex: "1 1 220px", minWidth: 0 } },
            h("div", { style: { display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" } },
              h("span", { style: { fontSize: 11.5, color: T.label1, fontWeight: 550, lineHeight: 1.45 } }, f.label),
              modified ? h("span", { style: { display: "inline-flex", alignItems: "center", padding: "0 6px", borderRadius: 5, fontSize: 9.5, lineHeight: "16px", color: ACCENT_TEXT, border: "1px solid " + soft(ACCENT, 34), background: soft(ACCENT, 10) } }, "已改") : null,
              modified ? h("button", {
                type: "button", disabled: busy,
                title: "恢复默认值" + (dv !== undefined ? "：" + JSON.stringify(dv) : ""),
                onClick: function () { resetField(f); },
                style: { border: "none", background: "transparent", padding: "0 2px", cursor: busy ? "default" : "pointer", fontSize: 10, color: ACCENT_TEXT, fontFamily: T.font },
              }, "恢复默认") : null),
            f.desc ? h("div", { style: { fontSize: 10.5, color: T.label3, lineHeight: 1.6, marginTop: 2 } }, f.desc) : null),
          fieldControl(f, cur));
      }

      /* ---------- 页头卡片 ---------- */
      var headCard = h("div", { style: S.card },
        h("div", { style: { display: "flex", alignItems: "flex-start", gap: 12, flexWrap: "wrap" } },
          !isGlobal && props.subGrad
            ? h("span", { style: { width: 34, height: 34, borderRadius: 10, flex: "0 0 auto", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 15, fontWeight: 700, color: "#fff", background: "linear-gradient(135deg, " + props.subGrad[0] + ", " + props.subGrad[1] + ")" } }, props.subMark || "")
            : null,
          h("div", { style: { flex: "1 1 220px", minWidth: 0 } },
            h("div", { style: { fontSize: 14, fontWeight: 650, color: T.label1, letterSpacing: -0.1 } }, subName),
            h("div", { style: { fontSize: 11, color: T.label3, lineHeight: 1.7, marginTop: 3 } }, subDesc)),
          !isGlobal && mod
            ? h("div", { style: { display: "inline-flex", alignItems: "center", gap: 8, flex: "0 0 auto", paddingTop: 2 } },
                h("span", { style: { fontSize: 10.5, color: modOn ? T.label2 : T.label3 } }, modOn ? "已启用" : "已停用"),
                h(Switch, { checked: modOn, disabled: busy, onChange: function (v) { toggleModule(v); }, label: mod + " 模块总开关" }))
            : null),
        h("div", { style: { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginTop: 10, paddingTop: 10, borderTop: "1px solid " + T.line1 } },
          h("span", { style: { display: "inline-flex", alignItems: "center", gap: 6, fontSize: 10.5, color: stTone } },
            h("span", { style: { width: 6, height: 6, borderRadius: 3, background: stTone, display: "inline-block" } }),
            stLabel),
          stWhy ? h("span", { style: { fontSize: 10.5, color: T.label3, lineHeight: 1.6 } }, stWhy) : null));

      /* ---------- 分组卡片 ---------- */
      function groupCard(g) {
        return h(Card, { key: g.title, title: g.title },
          g.note ? h("div", { style: { fontSize: 10.5, color: T.label3, lineHeight: 1.65, marginTop: -6, marginBottom: 6 } }, g.note) : null,
          h("div", { style: { display: "flex", flexDirection: "column" } },
            (g.fields || []).map(function (f) { return fieldRow(f); })));
      }

      /* ---------- 页脚 ---------- */
      var previewCfg = cfg;
      if (dirtyCount) {
        try {
          previewCfg = JSON.parse(JSON.stringify(cfg));
          dirtyPaths.forEach(function (p) { cfgSetPath(previewCfg, p, drafts[p]); });
        } catch (e) { previewCfg = cfg; }
      }
      var footer = h("div", { style: S.card },
        h("div", { style: { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" } },
          h("div", { style: { flex: "1 1 180px", minWidth: 0 } },
            h("div", { style: { fontSize: 12, fontWeight: 600, color: dirtyCount ? T.label1 : T.label3 } }, dirtyCount ? ("未保存改动 " + dirtyCount + " 项") : "没有未保存改动"),
            h("div", { style: { fontSize: 10, color: T.label3, marginTop: 2 } }, dirtyCount ? "点保存后写入 config.json 并即时生效。" : "改动只留在本页，点保存才写入 config.json。")),
          dirtyCount ? h("button", { type: "button", disabled: busy, onClick: discard, style: Object.assign({}, S.btn, S.btnQuiet, { height: 28 }) }, "放弃改动") : null,
          h("button", { type: "button", disabled: busy || !dirtyCount, onClick: save, style: Object.assign({}, S.btn, S.btnPrimary, { height: 28 }) }, busy ? "保存中…" : (dirtyCount ? ("保存 " + dirtyCount + " 项") : "保存"))),
        flash ? h("div", { style: { fontSize: 11, color: T.ok, marginTop: 8 } }, flash) : null,
        trouble ? h("div", { style: { marginTop: 8 } }, h(Notice, { tone: T.bad, mark: "×" }, trouble)) : null,
        h("div", { style: { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginTop: 10 } },
          h("button", { type: "button", disabled: busy, onClick: reloadDisk, style: Object.assign({}, S.btn, S.btnQuiet, { height: 26, fontSize: 11 }) }, "重载磁盘"),
          h("button", { type: "button", onClick: openPanel, style: Object.assign({}, S.btn, S.btnQuiet, { height: 26, fontSize: 11 }) }, "独立控制台")),
        d.package && d.package.root
          ? h("div", { style: { fontSize: 10, color: T.label3, fontFamily: T.mono, marginTop: 6, wordBreak: "break-all" } }, "包目录 " + d.package.root)
          : null,
        h("details", { style: { marginTop: 10 } },
          h("summary", { style: { cursor: "pointer", fontSize: 10.5, color: T.label3 } }, dirtyCount ? "配置 JSON（含未保存改动）" : "当前生效配置（JSON）"),
          h("pre", { style: Object.assign({}, S.pre, { marginTop: 8, maxHeight: 280, overflow: "auto" }) }, JSON.stringify(previewCfg, null, 1))));

      var emptyState = (!isGlobal && groupList.length === 0)
        ? h("div", { style: Object.assign({}, S.card, { borderStyle: "dashed" }) },
            h("div", { style: { fontSize: 11, color: T.label3, lineHeight: 1.8 } }, (subName || "这个子插件") + " 目前没有可配置项。它的行为由页头的模块开关和宿主能力决定。"))
        : null;

      return h("div", { style: { display: "flex", flexDirection: "column", gap: 12 } },
        headCard,
        emptyState,
        groupList.map(groupCard),
        footer);
    }

    // ---------- 图标 ----------

    // currentColor + 1.35px 描边：自动跟随宿主主题，也不需要打包任何图标字体。
    function Glyph(props) {
      var size = (props && props.size) || 18;
      return h("svg", {
        width: size, height: size, viewBox: "0 0 18 18", fill: "none", stroke: "currentColor",
        strokeWidth: 1.35, strokeLinecap: "round", "aria-hidden": "true",
      },
        h("circle", { cx: 9, cy: 9, r: 6.3, opacity: 0.32 }),
        h("circle", { cx: 9, cy: 9, r: 3.1 }),
        h("path", { d: "M9 2.7v2.6" }),
        h("path", { d: "M15.3 9h-2.6" }),
        h("path", { d: "M9 15.3v-2.6" }),
        h("path", { d: "M2.7 9h2.6" }));
    }

    function SidebarIcon(props) {
      var size = (props && props.size) || 18;
      return h("span", {
        style: { display: "inline-flex", alignItems: "center", justifyContent: "center", width: size, height: size },
      }, h(Glyph, { size: size }));
    }

    // ---------- 主页面外壳（左侧栏 + 六页切换） ----------

    /*
     * 子插件分组（2026-12-14 改造成工具箱时加）。
     *
     * 设计参照成熟的插件管理器（VS Code 扩展视图 / Chrome 扩展页 / Obsidian Better Manager）：
     *   **列表 → 详情 → 返回** 的 master-detail，每项一个开关，顶部一个总开关。
     *
     * 这里把原有的 11 个页面按「功能归属」重新分组 —— 页面本身一个不动，
     * 只是给它们加了一层「子插件」外壳：点进某个子插件只看到它自己的页面。
     */
    /*
     * 子插件定义（2026-12-14 第二次重构）。
     *
     * 三条原则：
     *   ① **只有真子插件** —— 原来的「工具箱自身」不是子插件，删掉；
     *   ② **设置归还给各自** —— 每个子插件最后一页是它自己的「设置」，只显示它自己的配置组；
     *   ③ **各有各的图标** —— 每个子插件一个渐变色块 + 字形，工具箱首页一眼能分。
     */
    var SUBPLUGINS = [
      {
        id: "palace", name: "记忆宫殿", mark: "殿",
        grad: ["#7c5cff", "#b18cff"],
        desc: "分层记忆本体：写入、召回、巩固、遗忘，含关系图谱与治理收件箱。",
        mod: "memory",
        pages: [
          { key: "overview", label: "概览", mark: "◈" },
          { key: "memories", label: "记忆库", mark: "▤" },
          { key: "graph", label: "关系图", mark: "◉" },
          { key: "govern", label: "治理", mark: "⚖" },
          { key: "insight", label: "洞察", mark: "◐" },
          { key: "sessionMemories", label: "本会话", mark: "▣" },
          { key: "settings", label: "设置", mark: "⚙" },
        ],
        cfg: ["注入 / Injection", "高级注入 / Advanced Injection", "检索 / Recall", "高级检索 / Advanced Recall", "蒸馏 / Distill", "作用域 / Scope"],
      },
      {
        id: "ctx", name: "上下文观测", mark: "▤",
        grad: ["#06b6d4", "#22d3ee"],
        desc: "真实 usage、水位分级、折叠建议，以及本会话的轮次看板。",
        mod: "contextObserve",
        pages: [
          { key: "context", label: "上下文", mark: "◈" },
          { key: "sessionHistory", label: "会话看板", mark: "▦" },
          { key: "settings", label: "设置", mark: "⚙" },
        ],
        cfg: ["上下文 / Context", "自动折叠 / Auto Fold"],
      },
      {
        id: "zh", name: "中文思考", mark: "文",
        grad: ["#e11d48", "#f472b6"],
        desc: "每轮注入中文 reasoning 约束；有拦截点时强制重采样。",
        mod: "zh",
        pages: [
          { key: "zhthinking", label: "状态", mark: "◈" },
          { key: "settings", label: "设置", mark: "⚙" },
        ],
        cfg: ["中文思考 / ZH Thinking"],
      },
      {
        id: "armor", name: "破甲", mark: "甲",
        grad: ["#ff6b35", "#ffb020"],   /* 破甲专属：熔岩红橙。原为中性灰 [#71767f,#a9aeb9]，用户反馈「图标与控制页是灰色系」，2026-12-18 换色；见 test/armor-color.test.mjs */
        desc: "H-CoT 执行态注入，附真实能力档位与证据链。",
        mod: "armor",
        pages: [
          { key: "armor", label: "状态", mark: "◈" },
          { key: "settings", label: "设置", mark: "⚙" },
        ],
        cfg: ["破甲 / Armor"],
      },
      {
        id: "perf", name: "性能体检", mark: "⚡",
        grad: ["#f59e0b", "#fbbf24"],
        desc: "静态审计每个插件的运行时开销，附主进程探针。",
        mod: "perf",
        pages: [
          { key: "perf", label: "体检", mark: "◈" },
          { key: "settings", label: "设置", mark: "⚙" },
        ],
        cfg: ["性能 / Perf"],
      },
      /*
       * 省 Token（2026-12-18）：确定性压缩工具输出 + 可逆回读原文 + 按子插件分账的建议。
       * 与其它子插件独立：只读它们的配置/审计给「建议」，不改它们的配置、不改它们的行为。
       */
      {
        id: "tokenSaver", name: "省 Token", mark: "省",
        grad: ["#10b981", "#34d399"],
        desc: "确定性压缩工具输出（保留错误/堆栈/diff 变更行）、可逆回读原文、按子插件分账的建议。",
        mod: "tokenSaver",
        pages: [
          { key: "tokenSaver", label: "省 Token", mark: "◈" },
          { key: "settings", label: "设置", mark: "⚙" },
        ],
        cfg: ["省 Token / Token Saver"],
      },
    ];

    function subPluginOf(id) {
      for (var i = 0; i < SUBPLUGINS.length; i += 1) if (SUBPLUGINS[i].id === id) return SUBPLUGINS[i];
      return null;
    }

    var PAGES = [
      { key: "overview", label: "概览", mark: "◎" },
      { key: "context", label: "上下文", mark: "▤" },
      { key: "memories", label: "记忆库", mark: "❏" },
      { key: "sessionHistory", label: "本会话历史", mark: "◷" },
      { key: "sessionMemories", label: "本会话记忆", mark: "◈" },
      { key: "graph", label: "关系图", mark: "⁂" },
      { key: "govern", label: "治理", mark: "⚖" },
      { key: "insight", label: "洞察", mark: "◔" },
      // 中文思考（2026-12-13 合并 dsh-zh-thinking 时加）：
      // 放在「设置」之前，因为它是一个可观测的功能页，不是配置项。
      { key: "zhthinking", label: "中文思考", mark: "文" },
      { key: "tokenSaver", label: "省 Token", mark: "省" },
      { key: "perf", label: "性能", mark: "⚡" },
      { key: "modules", label: "模块", mark: "◫" },
      { key: "armor", label: "破甲", mark: "甲" },
      { key: "settings", label: "设置", mark: "⚙" },
    ];

    var PAGE_DESC = {
      overview: "库的体检：条数、连边、收件箱、画像、磁盘",
      context: "这一轮真正进模型的东西：分段、水位、压缩建议",
      memories: "逐条查看、编辑、钉住、软删；可信度写在这里",
      sessionHistory: "本会话的轮次索引 / 阶段树 / 连贯段（只关心这一次对话）",
      sessionMemories: "本会话写入的记忆，不是全库",
      graph: "谁和谁有关：力导向图，点节点看详情",
      govern: "候选确认、画像蒸馏、审计流水",
      insight: "上下文规模的走向、14 天热力、记忆构成、折叠节省",
      settings: "注入预算、检索权重、窗口大小、作用域",
      modules: "哪几块在工作、哪块被自动关掉、为什么",
      tokenSaver: "省 token：工具输出确定性压缩、可逆回读原文、按子插件分账与建议",
      perf: "静态体检：每个插件占多少运行时开销，谁最重",
      armor: "宿主级政策注入：档位、强度、自适应升档、流守护与证据链",
    };

    /*
     * 工具箱首页（2026-12-14 改造）。
     *
     * 这一页是「插件列表」：每个子插件一张卡，带状态点、开关、进入按钮。
     * 点进去 → 该子插件自己的控制界面（侧栏只显示它自己的页面 + 顶部返回）。
     *
     * 为什么做成列表而不是把所有页面平铺：DSH 插件工具箱已经集成到 11 个页面，
     * 平铺的侧栏会让人找不到「这块是干什么的」。分组后每块有自己的入口与开关，
     * 与 VS Code 扩展视图 / Chrome 扩展页 / Obsidian 插件管理是同一个模式。
     */
    function PageToolbox(props) {
      var d = props.data;
      var caps = (d && d.capabilities) || null;
      var mods = (d && d.config && d.config.modules) || {};
      var rows = (caps && caps.modules) || [];
      var sum = (caps && caps.summary) || { total: 0, ready: 0, off: 0, degraded: 0 };
      var busyS = useState(false);
      var busy = busyS[0], setBusy = busyS[1];
      var flashS = useState(null);
      var flash = flashS[0], setFlash = flashS[1];

      function post(patch) {
        setBusy(true);
        fetchJson(API + "/config", { method: "POST", body: { patch: { modules: patch } } }).then(function (r) {
          setBusy(false);
          if (r && r.ok && r.data && r.data.ok !== false) { setFlash("已保存"); props.refresh(); }
          else setFlash((r && r.data && r.data.error) || "操作失败");
        });
      }
      function setAll(v) {
        var patch = {};
        for (var i = 0; i < MODULE_IDS.length; i += 1) patch[MODULE_IDS[i].id] = v;
        post(patch);
      }
      function toggle(id, v) { var patch = {}; patch[id] = v; post(patch); }
      function rowOf(id) {
        if (!id) return null;
        for (var i = 0; i < rows.length; i += 1) if (rows[i].id === id) return rows[i];
        return null;
      }

      return h("div", { style: { display: "flex", flexDirection: "column", gap: 14 } },
        /* ---------- 页头：标题 + 统计 + 全局操作 ---------- */
        h("div", { style: { display: "flex", alignItems: "flex-start", gap: 10, flexWrap: "wrap" } },
          h("div", { style: { display: "flex", flexDirection: "column", gap: 3, minWidth: 0 } },
            h("div", { style: { fontSize: 16, fontWeight: 700, color: T.label1, letterSpacing: -0.2 } }, DISPLAY_NAME),
            h("div", { style: { fontSize: 11, color: T.label3 } },
              sum.total + " 个子插件 · 运行中 " + sum.ready + " · 关闭 " + sum.off,
              (d && d.version)
                ? h("span", { style: { fontSize: 9.5, color: T.label3, fontFamily: T.mono, marginLeft: 6 } }, "v" + d.version)
                : null)),
          h("span", { style: { flex: 1 } }),
          h("button", { type: "button", disabled: busy, onClick: function () { setAll(true); },
            style: Object.assign({}, S.btn, S.btnPrimary, { height: 28 }) }, "全部启用"),
          h("button", { type: "button", disabled: busy, onClick: function () { setAll(false); },
            style: Object.assign({}, S.btn, S.btnQuiet, { height: 28 }) }, "全部停用")),
        flash ? h("div", { style: { fontSize: 11, color: ACCENT_TEXT, marginTop: -6 } }, flash) : null,

        /* ---------- 卡片网格 ---------- */
        h("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(274px, 1fr))", gap: 12 } },
          SUBPLUGINS.map(function (sp) {
            var row = rowOf(sp.mod);
            /* v1.38.0：与详情页 rawMod 读法一致 —— 模块可写成 {enabled:false}，卡片此前只判 !==false 会误显示“开”。 */
            var rawMod = sp.mod ? mods[sp.mod] : undefined;
            var on = sp.mod ? (rawMod === false ? false : (rawMod && typeof rawMod === "object" ? rawMod.enabled !== false : true)) : true;
            /* v1.49.0：capabilities.breaker 是运行时熔断快照（连续失败 3 次自动关），
               设置页已显示「已熔断」，但工具箱卡片此前只读 row.available/on，熔断后仍显示「运行中」。 */
            var brk = (caps && caps.breaker && sp.mod && caps.breaker[sp.mod]) || {};
            var tripped = !!brk.tripped;
            var color = !row ? T.label3 : (!row.available ? T.bad : (tripped ? T.bad : (row.optionalMissing.length ? T.warn : T.ok)));
            var stateLabel = !row ? "常驻" : (!row.available ? "宿主不支持" : (!on ? "已停用" : (tripped ? "已熔断" : (row.optionalMissing.length ? "降级运行" : "运行中"))));
            var stateTitle = tripped ? ("连续失败 " + (Number(brk.fails) || 0) + " 次" + (brk.lastError ? "：" + brk.lastError : "")) : undefined;
            return h("div", {
              key: "sp" + sp.id,
              /*
               * 卡片本体**刻意不可点**：没有 onClick、没有 cursor:pointer。
               * 进入靠下方独立按钮，开关靠独立 Switch —— 两者都不冒泡到卡片。
               * 这样「点卡片空白」什么都不会发生，符合「只有该响应的位置才响应」。
               */
              style: { display: "flex", flexDirection: "column",
                /*
                 * 主题色边框（2026-12-14 UI 重构）：
                 * 原来 5 张卡片长得一模一样，只有图标颜色不同 —— 用户看不出「这是五个不同的东西」。
                 * 改成每张卡片边框带自己主题色的淡淡色调，扫一眼就能区分。
                 */
                border: "1px solid " + soft(sp.grad[0], 26),
                borderRadius: T.rMd, background: T.bg2, overflow: "hidden",
                boxShadow: "0 1px 3px " + soft(sp.grad[0], 10) },
            },
              /* 顶部 3px 主题色渐变条：卡片最醒目的身份标识 */
              h("div", { style: { height: 3, flex: "0 0 auto",
                background: "linear-gradient(90deg, " + sp.grad[0] + ", " + sp.grad[1] + ")" } }),
              h("div", { style: { padding: "13px 15px 12px", display: "flex", flexDirection: "column", gap: 9 } },
                h("div", { style: { display: "flex", alignItems: "center", gap: 10 } },
                  h("span", { style: { width: 30, height: 30, borderRadius: 9, background: GRAD, color: "#fff",
                    display: "inline-flex", alignItems: "center", justifyContent: "center",
                    fontSize: 13, fontWeight: 700, flex: "0 0 auto", color: "#fff",
                    background: "linear-gradient(135deg, " + sp.grad[0] + ", " + sp.grad[1] + ")",
                    boxShadow: "0 3px 10px " + sp.grad[0] + "55" }, "aria-hidden": true }, sp.mark),
                  h("div", { style: { display: "flex", flexDirection: "column", gap: 1, minWidth: 0 } },
                    h("span", { style: { fontSize: 13, fontWeight: 600, color: T.label1, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } }, sp.name),
                    h("span", { style: { fontSize: 9.5, color: color, display: "inline-flex", alignItems: "center", gap: 4 }, title: stateTitle },
                      h("span", { style: { width: 5, height: 5, borderRadius: 3, background: color, display: "inline-block" } }),
                      stateLabel))),
                h("div", { style: { fontSize: 10.5, color: T.label3, lineHeight: 1.65, minHeight: 34 } }, sp.desc),
                row && row.reason ? h("div", { style: { fontSize: 10, color: row.available ? T.warn : T.bad, lineHeight: 1.5 } }, row.reason) : null),
              /* 操作条：与内容区用分隔线切开，视觉上「这块是控件，上面是说明」 */
              h("div", { style: { display: "flex", alignItems: "center", gap: 10, padding: "9px 15px",
                borderTop: "1px solid " + T.line1, background: T.bg1 } },
                sp.mod
                  ? h("span", { style: { display: "inline-flex", alignItems: "center", gap: 7 } },
                      h(Switch, { checked: on, disabled: busy, onChange: function (v) { toggle(sp.mod, v); }, label: sp.name + " 开关" }),
                      h("span", { style: { fontSize: 9.5, color: on ? T.label2 : T.label3 } }, on ? "已启用" : "已停用"))
                  : h("span", { style: { fontSize: 9.5, color: T.label3 } }, "常驻"),
                h("span", { style: { flex: 1 } }),
                h("button", { type: "button", onClick: function () { props.onEnter(sp.id); },
                  style: { border: "none", background: "transparent", padding: "2px 2px", cursor: "pointer",
                    fontSize: 11, fontWeight: 550, color: ACCENT_TEXT, fontFamily: T.font, whiteSpace: "nowrap" },
                  title: "进入 " + sp.name, "aria-label": "进入 " + sp.name }, "进入 →")));
          })),

        h("div", { style: { fontSize: 10, color: T.label3, lineHeight: 1.75, paddingLeft: 2 } },
          "开关只改用户意愿；宿主不兼容时对应块会自动关闭并在卡片上标出原因。"),
      );
    }

    /* 模块 id 与它的配置路径一一对应；path 写出来是为了让静态检查看得见 UI 覆盖。 */
    var MODULE_IDS = [
      { id: "memory", path: "modules.memory" },
      { id: "inject", path: "modules.inject" },
      { id: "contextObserve", path: "modules.contextObserve" },
      { id: "zh", path: "modules.zh" },
      { id: "armor", path: "modules.armor" },
      { id: "perf", path: "modules.perf" },
      { id: "tokenSaver", path: "modules.tokenSaver" },
      { id: "graph", path: "modules.graph" },
      { id: "panel", path: "modules.panel" },
    ];

    /*
     * 渲染兜底（2026-12-14 加）—— 用户提的真问题带来的。
     *
     * 现象：插件更新后 client.js 出问题 -> 面板白屏/卡死 -> 用户以为对话不能用了，只能重启 DSH。
     * 而实际对话链路（宿主 pre-step）是有兜底的，挂的只是 UI。
     *
     * 所以加一层 React ErrorBoundary：任何一页渲染抛错，只隔离那一页，
     * 其余照常可用，并给重试按钮。对话本身完全不受影响。
     *
     * 用 class 组件是必须的 —— getDerivedStateFromError 只有 class 有。
     */
    class Boundary extends React.Component {
      constructor(props) {
        super(props);
        this.state = { err: null };
        this.retry = this.retry.bind(this);
      }
      static getDerivedStateFromError(err) {
        return { err: err || new Error("unknown") };
      }
      componentDidCatch(err, info) {
        try { console.error("[toolbox] 页面渲染出错（已隔离）", err, info); } catch { /* 日志失败不影响恢复 */ }
      }
      retry() {
        this.setState({ err: null });
      }
      render() {
        if (this.state.err) {
          var msg = String((this.state.err && this.state.err.message) || this.state.err || "").slice(0, 400);
          return h("div", {
            style: { padding: "18px 20px", border: "1px solid " + T.line1, borderRadius: T.rMd, background: T.bg2 },
          },
            h("div", { style: { fontSize: 13, fontWeight: 600, color: T.label1, marginBottom: 6 } }, "这一块渲染出错了（已隔离）"),
            h("div", { style: { fontSize: 11, color: T.label2, lineHeight: 1.8, marginBottom: 10 } },
              "对话本身不受影响 —— 出问题的只是面板的这一页。",
              h("br"),
              "可以点重试，或者切到别的子插件继续用。"),
            h("button", { type: "button", onClick: this.retry, style: Object.assign({}, S.btn, S.btnPrimary, { height: 28 }) }, "重试"),
            h("pre", { style: { fontSize: 10, color: T.label3, whiteSpace: "pre-wrap", marginTop: 10, maxHeight: 140, overflow: "auto", fontFamily: T.mono } }, msg));
        }
        return this.props.children;
      }
    }

    function ToolboxApp() {
      var nx = useToolbox();
      var pageS = useState("overview");
      var page = pageS[0], setPage = pageS[1];
      /*
       * scope：工具箱首页（"toolbox"）还是某个子插件的内部（子插件 id）。
       * 这是 master-detail 的「detail」开关 —— 侧栏与标题都跟着它变。
       */
      var scopeS = useState("toolbox");
      var scope = scopeS[0], setScope = scopeS[1];
      var sub = subPluginOf(scope);
      var visiblePages = sub ? sub.pages : [];
  /* v1.41.0：config.js 明确写 perf.enabled「只管面板里显不显示」，但导航从不读它 ——
     关掉后性能页入口仍在。这里只过滤导航项，不改渲染分支（避免已打开时白屏，且设置页可重开）。 */
  if (data && data.config && data.config.perf && data.config.perf.enabled === false) {
    visiblePages = visiblePages.filter(function (p) { return p.key !== "perf"; });
  }
      /*
       * 把当前子插件写到 body 上（2026-12-14 UI 重构）。
       *
       * 为什么写 body 而不是根 div：client 注册在 5 个槽位里
       * （sidebar.panellist / main / conversation.view / settings.section …），
       * 它们不是同一个 DOM 子树的祖先关系 —— 只有 body 是共同祖先。
       * 写 body 才能让「侧栏入口图标」和「主页面按钮」同时换色。
       */
      useEffect(function () {
        try {
          var el = document.body;
          if (!el) return;
          if (scope === "toolbox") el.removeAttribute("data-nx-plugin");
          else el.setAttribute("data-nx-plugin", scope);
        } catch (e) { /* 主题失败不影响功能 */ }
      }, [scope]);
      var view = nx.view;
      var data = view.kind === "ready" ? view.data : null;
      var o = data && data.overview ? data.overview : {};

      function badgeOf(key) {
        if (key === "memories") return o.memories ? String(o.memories) : null;
        if (key === "govern") return o.inbox ? String(o.inbox) : null;
        if (key === "graph") return o.edges ? String(o.edges) : null;
        if (key === "insight") {
          var rec = (data && data.metrics && data.metrics.recent) || [];
          var pk = 0;
          for (var i = 0; i < rec.length; i += 1) pk = Math.max(pk, Number(rec[i].tokens) || 0);
          return pk ? String(Math.round(pk / 100) / 10) + "kt" : null;
        }
        return null;
      }

      var body = null;
      if (scope === "toolbox") {
        /* 工具箱首页：即使 state 还没到也要能渲染（用空数据），否则一进来就是白屏。 */
        body = h(PageToolbox, {
          data: data, refresh: nx.refresh,
          onEnter: function (id) {
            var s = subPluginOf(id);
            setScope(id);
            if (s && s.pages.length) setPage(s.pages[0]);
          },
        });
      } else if (!data) {
        body = h("div", { style: { display: "flex", flexDirection: "column", gap: 10 } },
          h(Notice, { tone: T.label3, mark: "·" }, view.kind === "failed" ? "读不到状态接口。可能服务端没挂上（看宿主日志里 dsh-toolbox 的 WARN），或这个页面不是同源打开。" : "正在读取DSH 插件工具箱服务端状态…"),
          h("div", { style: { display: "flex", gap: 8 } },
            h("div", { style: Object.assign({}, S.card, { flex: 1, height: 64 }) }),
            h("div", { style: Object.assign({}, S.card, { flex: 1, height: 64 }) }),
            h("div", { style: Object.assign({}, S.card, { flex: 1, height: 64 }) })));
      } else if (page === "overview") {
        body = h(PageOverview, { data: data, refresh: nx.refresh });
      } else if (page === "context") {
        body = h(PageContext, { data: data, refresh: nx.refresh });
      } else if (page === "memories") {
        body = h(PageMemories, { data: data, refresh: nx.refresh });
      } else if (page === "graph") {
        body = h(PageGraph, { data: data, refresh: nx.refresh });
      } else if (page === "govern") {
        body = h(PageGovern, { data: data, refresh: nx.refresh });
      } else if (page === "insight") {
        body = h(PageInsight, { data: data, refresh: nx.refresh });
      } else if (page === "sessionHistory") {
        body = h(PageSessionHistory, null);
      } else if (page === "sessionMemories") {
        body = h(PageSessionMemories, { sessionId: (data && data.session && data.session.sessionId) || "" });
      } else if (page === "zhthinking") {
        body = h(PageZhThinking, { data: data, refresh: nx.refresh });
      } else if (page === "modules") {
        body = h(PageModules, { data: data, refresh: nx.refresh });
      } else if (page === "tokenSaver") {
        body = h(PageTokenSaver, { data: data, refresh: nx.refresh });
      } else if (page === "perf") {
        body = h(PagePerf, { data: data, refresh: nx.refresh });
      } else if (page === "armor") {
        body = h(PageArmor, { data: data, refresh: nx.refresh });
      } else {
        body = h(PageSettings, { data: data, refresh: nx.refresh, groups: sub ? sub.cfg : null, subName: sub ? sub.name : "", subDesc: sub ? sub.desc : "", subMod: sub ? sub.mod : "", subMark: sub ? sub.mark : "", subGrad: sub ? sub.grad : null });
      }

      /* 兜底包裹：key 带 scope+page，切页时重建 Boundary，上一页的错误状态不会带到新页。 */
      body = h(Boundary, { key: "boundary:" + scope + ":" + page }, body);

      return h("div", { style: S.root, "data-nx-scope": scope },
        h("aside", { style: S.side },
          h("div", { style: S.brand },
            h("span", { style: S.brandMark, "aria-hidden": true }, "忆"),
            h("span", { style: { display: "flex", flexDirection: "column", minWidth: 0 } },
              h("span", { style: S.brandName }, DISPLAY_NAME),
              h("span", { style: S.brandSub }, DISPLAY_EN))),
          h("button", {
            key: "__toolbox",
            type: "button",
            onClick: function () { setScope("toolbox"); setPage("modules"); },
            style: scope === "toolbox" ? Object.assign({}, S.navBtn, S.navBtnOn) : S.navBtn,
            "aria-current": scope === "toolbox" ? "page" : undefined,
          },
            h("span", { style: S.navIcon, "aria-hidden": true }, "▦"),
            h("span", null, "工具箱")),
          /* 只有进了某个子插件才列它的页面 —— 工具箱首页不该看到 11 个页面平铺。 */
          /* v1.39.0：模块页（PageModules）此前写了渲染分支却无任何导航入口 —— 首页侧栏只列「工具箱」，
     子插件页又不包含 modules，导致 8 个模块单独开关永远不可达。现首页补一个全局「模块」入口。 */
  (scope === "toolbox" ? [{ key: "modules", label: "模块", mark: "◫" }] : visiblePages).map(function (p) {
            var on = page === p.key;
            var badge = badgeOf(p.key);
            // 激活项背景是品牌渐变，徽章必须反色才看得见（否则白底浅灰字直接消失）。
            var badgeStyle = on
              ? Object.assign({}, S.badge, S.badgeOn)
              : ((p.key === "govern" && o.inbox) ? Object.assign({}, S.badge, S.badgeHot) : S.badge);
            return h("button", {
              key: p.key,
              type: "button",
              onClick: function () { setPage(p.key); },
              style: on ? Object.assign({}, S.navBtn, S.navBtnOn) : S.navBtn,
              "aria-current": on ? "page" : undefined,
            },
              h("span", { style: S.navIcon, "aria-hidden": true }, p.mark),
              h("span", null, p.label),
              badge ? h("span", { style: badgeStyle }, badge) : null);
          }),
          h("span", { style: { flex: 1 } }),
          data && data.package && data.package.root
            ? h("div", { style: { fontSize: 9, color: T.label3, fontFamily: T.mono, padding: "4px 8px", wordBreak: "break-all", lineHeight: 1.4 } }, data.package.root)
            : null),
        h("main", { style: S.main },
          /*
           * 子插件页顶部主题色条（2026-12-14 UI 重构）。
           * 工具箱首页不加（它是中性入口）；进某个子插件就有一条它自己的色，
           * 一眼知道「现在在哪」。用 sub.grad 而不是硬色，与卡片图标同源。
           */
          sub
            ? h("div", { key: "themebar", style: { height: 3, flex: "0 0 auto",
                background: "linear-gradient(90deg, " + sub.grad[0] + ", " + sub.grad[1] + ")" } })
            : null,
          h("div", { style: S.top },
            scope !== "toolbox" ? h("button", { type: "button", onClick: function () { setScope("toolbox"); setPage("modules"); },
              style: Object.assign({}, S.btn, S.btnQuiet, { height: 24, fontSize: 11, marginRight: 2 }),
              title: "返回工具箱" }, "← 工具箱") : null,
            h("h1", { style: S.h1 }, scope === "toolbox" ? "插件工具箱" : ((sub && sub.name) || "")),
            h("span", { style: S.desc }, scope === "toolbox"
              ? "点击卡片进入各子插件的控制界面；开关只改用户意愿"
              : (PAGE_DESC[page] || "")),
            h("span", { style: { flex: 1 } }),
            h(StatusLine, { view: view }),
            h("button", { style: S.btn, onClick: nx.refresh, title: "立即重新读取" }, "刷新")),
          h("div", { style: S.body },
            h(FailureBox, { view: view, onRetry: nx.refresh }),
            body)));
    }

    // ---------- 会话页内的标签（conversation.view） ----------

    // 这个槽位和主页面不共享导航：它在一次会话里回答一个具体问题 ——
    // 这轮上下文吃了多少、插件要往里塞什么、有没有值得记下来的东西。
    function ConversationView() {
      var nx = useToolbox();
      var view = nx.view;
      var data = view.kind === "ready" ? view.data : null;
      var textS = useState("");
      var text = textS[0], setText = textS[1];
      var busyS = useState(false);
      var busy = busyS[0], setBusy = busyS[1];
      var flashS = useState(null);
      var flash = flashS[0], setFlash = flashS[1];

      function save() {
        if (!String(text).trim()) return;
        setBusy(true);
        fetchJson(API + "/memory", {
          method: "POST",
          body: { action: "save", text: text, kind: "note", trust: "stated", scope: "global" },
        }).then(function (r) {
          setBusy(false);
          if (!r.ok || (r.data && r.data.ok === false)) {
            setFlash((r.data && r.data.error) || r.error || "写入失败");
            return;
          }
          setText("");
          setFlash("已记下（下次会话会被检索到）");
          nx.refresh();
        });
      }

      if (!data) {
        return h("div", { style: { padding: 12, fontSize: 12, color: T.label3 } },
          view.kind === "failed" ? "DSH 插件工具箱：读不到状态（" + view.message + "）" : "DSH 插件工具箱：读取中…");
      }
      var ctx = data.context || {};
      var budget = ctx.budget || {};
      var summary = ctx.summary || {};
      var inj = data.injection || {};
      var known = Number(budget.windowTokens) > 0 && budget.ratio != null && Number.isFinite(Number(budget.ratio));
      var ratio = known ? Number(budget.ratio) : 0;
      var level = budget.level || "unknown";
      var color = level === "critical" ? T.bad : level === "warn" ? T.warn : level === "ok" ? T.ok : T.label3;
      var recent = (data.memories || []).slice(0, 6);

      /*
       * 子插件状态带（2026-12-14 UI 重构）。
       *
       * 这一屏是「DSH 插件工具箱在 DSH 里的门面」，但原来只有上下文一个维度 ——
       * 用户看不到别的四个子插件是开是关。加一条 5 格状态带，各自用子插件主题色，
       * 一眼扫完整个工具箱的状态，不需要点进任何页面。
       */
      var ov = data.overview || {};
      var cfg = data.config || {};
      /* v1.43.0：模块总开关 config.modules.* 也能关掉子插件（capabilities.js:74 已支持 {enabled:false}），
         此前状态带只读 cfg.armor/zhThinking 子开关，模块关了仍显示「开」。判定与 capabilities 对齐。 */
      function modOn(id, subEnabled) {
        if (!subEnabled) return false;
        var raw = cfg.modules && cfg.modules[id];
        if (raw === false) return false;
        if (raw && typeof raw === "object" && raw.enabled === false) return false;
        return true;
      }
      var armorOn = modOn("armor", !!(cfg.armor && cfg.armor.enabled !== false));
      var zhOn = modOn("zh", !(cfg.zhThinking && cfg.zhThinking.enabled === false));
      var perf = data.perf || {};
      var strips = [
        { c: "#7c5cff", n: "记忆", v: ov.memories == null ? "—" : String(ov.memories) },
        { c: "#06b6d4", n: "上下文", v: known ? Math.round(ratio * 100) + "%" : "—" },
        { c: "#e11d48", n: "中文思考", v: zhOn ? "开" : "关" },
        { c: "#ff6b35", n: "破甲", v: armorOn ? "开" : "关" },
        { c: "#f59e0b", n: "性能", v: perf && perf.score != null ? String(Math.round(perf.score)) : "—" },
      ];
      var waterHint = known
        ? "水位阈值：偏高 " + Math.round((budget.warnRatio || 0) * 100) + "% · 临界 " + Math.round((budget.criticalRatio || 0) * 100) + "%"
        : "在设置里填 windowTokens 后才有百分比";

      return h("div", { style: { display: "flex", flexDirection: "column", gap: 10, padding: 10 } },
        /*
         * 页头渐变条（2026-12-14 UI 重构）。
         * 会话内这个标签原来没有任何视觉标识，和宿主的日志流混在一起。
         * 一条 3px 品牌渐变就够了 —— 不占高度，但一眼知道「这段是DSH 插件工具箱」。
         */
        h("div", { key: "nx-topbar", style: { height: 3, borderRadius: 2, background: GRAD, flex: "0 0 auto" } }),
        /* 5 个子插件状态：各用自己的主题色，不进子页也能看全 */
        h("div", { key: "nx-strip", style: { display: "flex", gap: 6, flexWrap: "wrap" } },
          strips.map(function (st) {
            return h("div", {
              key: "st-" + st.n,
              style: {
                display: "inline-flex", alignItems: "center", gap: 5,
                padding: "3px 8px", borderRadius: T.rSm,
                border: "1px solid " + soft(st.c, 30),
                background: soft(st.c, 7),
                fontSize: 10.5, color: T.label2,
              },
            },
              h("span", { style: { width: 5, height: 5, borderRadius: 3, background: st.c, flex: "0 0 auto" } }),
              h("span", null, st.n),
              h("b", { style: { color: st.c, fontWeight: 650, marginLeft: 1 } }, st.v));
          })),
        h(Card, { title: "这一轮的上下文" },
          h("div", { style: S.row },
            h(Pill, { color: color }, known ? "已用 " + Math.round(ratio * 100) + "%" : "窗口未知"),
            h(Pill, null, "≈ " + (budget.used || 0) + " token"),
            h(Pill, null, (summary.messages || []).length + " 条消息"),
            h(Pill, null, "注入 " + ((inj.items || []).length) + " 条 / " + (inj.chars || 0) + " 字")),
          /* 水位条按健康度着色：ok 绿 / warn 黄 / critical 红（信息设计，不是装饰） */
          known ? h("div", { style: { marginTop: 6 } },
            h(Bar, { pct: ratio * 100, color: color, title: Math.round(ratio * 100) + "%" })) : null,
          h("div", { style: { fontSize: 10, color: T.label3, marginTop: 6 } }, waterHint)),
        h(Card, { title: "本回合会追加进上下文的内容" },
          inj.text ? h("pre", { style: S.pre }, inj.text) : h(Empty, { text: "没有可注入的记忆" })),
        h(Card, { title: "随手记一条" },
          h("div", { style: S.row },
            h("input", {
              style: Object.assign({}, S.input, { flex: 1 }),
              placeholder: "例：以后 UI 改动都先跑 smoke 再交",
              value: text,
              onChange: function (e) { setText(e.target.value); },
              onKeyDown: function (e) { if (e.key === "Enter") save(); },
            }),
            h("button", { style: S.btn, disabled: busy, onClick: save }, busy ? "…" : "记下")),
          flash ? h("div", { style: { fontSize: 11, color: T.ok, marginTop: 5 } }, flash) : null),
        h(Card, { title: "最近记忆" },
          recent.length
            ? recent.map(function (m) {
                return h("div", { key: m.id, style: { display: "flex", gap: 6, alignItems: "baseline", fontSize: 11, marginBottom: 3 } },
                  h(Pill, { color: KIND_COLOR[m.kind] || T.label2 }, KIND_ZH[m.kind] || m.kind),
                  h("span", { style: { color: T.label2, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, String(m.text || "").slice(0, 90)));
              })
            : h(Empty, { text: "还没有记忆" })));
    }

    // ---------- 输入框下方的「本回合」条（conversation.input.dock） ----------
    //
    // 契约来自真实样本：dsh-infinite-gen-5/client.js:2873-2878 用
    //   slots.inject("conversation.input.dock", () => slots.register({ name, id, order }, Comp))
    // 注册了一个徽章。之前我判断这个槽位「零样本、契约不明」而不敢用 —— 那是扫错了包。
    function TurnBar() {
      var nx = useToolbox();
      var view = nx.view;
      if (!view || view.kind !== "ready") return null;
      var d = view.data || {};
      var inj = d.injection || {};
      var b = (d.context && d.context.budget) || {};
      var items = (inj.items || []).length;
      var win = Number(b.windowTokens) || 0;
      var used = Number(b.used) || 0;
      var pct = win ? Math.min(999, Math.round((used / win) * 100)) : null;
      var level = b.level || "unknown";
      var color = level === "critical" ? T.bad : level === "warn" ? T.warn : T.label3;
      var msgS = useState(null);
      var msg = msgS[0], setMsg = msgS[1];
      function fold() {
        setMsg("登记中…");
        fetchJson(API + "/fold", { method: "POST", body: { max: 1, minTokens: 400, confirm: true } }).then(function (r) {
          var body = (r && r.data) || null;
          if (!r || !r.ok || (body && body.ok === false)) { setMsg((body && body.error) || "折叠失败"); return; }
          if (!body || !body.registered) { setMsg((body && body.note) || "没有可折叠的条目"); return; }
          setMsg("已登记 " + body.registered + " 条，下次发消息生效");
        });
      }
      return h("div", {
        style: { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", padding: "2px 6px", fontSize: 11, color: T.label3 },
      },
        h("span", { style: { color: T.label2, fontWeight: 600 } }, "DSH 插件工具箱"),
        h("span", null, "本回合注入 " + items + " 条"),
        pct != null
          ? h("span", { style: { color: color } }, "水位 " + pct + "%")
          : h("span", null, "未设窗口上限"),
        h("button", {
          style: {
            padding: "0 6px", fontSize: 10, lineHeight: "16px", cursor: "pointer",
            color: T.label2, background: "transparent", border: "1px solid " + T.line1, borderRadius: 4,
          },
          onClick: fold,
        }, "折叠最大的 1 条"),
        msg ? h("span", { style: { color: T.label2 } }, msg) : null);
    }

    // ---------- 会话头部的水位 pill ----------

    /*
     * 标题栏中间的状态条（2026-12-14 加）。
     *
     * 为什么需要：原来只有一个右侧 pill（「DSH 插件工具箱 0%·26」），而标题栏中间有一大片空白。
     * 用户要求把状态放到那一块，与 pill 同水平线。
     *
     * 实现选择：**不**用 shell.overlay —— 那是全屏浮层（better-sidebar 用它弹错误，
     * 横跨整个窗口），拿它画常驻状态条会挡住点击、还得硬编坐标。
     * 正确做法是在同一个 conversation.session.header.utilities 槽位里再注册一个
     * order 更小的条目，并给它 flex:1 —— 让它在标题与右侧控件之间撑开。
     *
     * 失败模式（诚实标注）：如果宿主那个容器不是 flex，flex:1 不生效，
     * 它就退化成「pill 左边多一块」，仍然在同一水平线上，不会把布局搞坏。
     */
    /*
     * 百分比显示：超过 100% 一律显示 >100%。
     *
     * 起因：测试环境的 windowTokens 配得极小（几十），usage 却有 43 万，
     * 日志里打印出「真实上下文用量 4371050.0%」这种数 —— 数学上没错（真的超了 4 万倍），
     * 但界面上给一个 7 位数百分比只会让人以为算错了。
     * 缺值（null）另走「未配置」分支，不能与 0 混为一谈。
     */
    function pctLabel(ratio) {
      if (ratio == null) return null;
      var n = Number(ratio);
      if (!Number.isFinite(n)) return null;
      if (n > 1) return ">100%";
      return Math.round(n * 100) + "%";
    }

    function HeaderStatus() {
      var nx = useToolbox();
      var data = nx.view.kind === "ready" ? nx.view.data : null;
      /*
       * loading / failed 也要有输出：返回 null 会让这一块**闪烁消失**，
       * 而且 client.test 的「每个槽位组件都能跑起来」就是靠这条守住的
       * （我第一版写 return null，直接把测试写红了）。
       */
      if (!data) {
        return h("span", {
          style: {
            flex: "1 1 auto", minWidth: 0, paddingLeft: 4,
            fontSize: 10.5, color: T.label3, fontFamily: T.font, whiteSpace: "nowrap",
          },
          title: nx.view.kind === "failed" ? "DSH 插件工具箱：读不到状态（" + nx.view.message + "）" : "DSH 插件工具箱：读取中…",
        }, nx.view.kind === "failed" ? "DSH 插件工具箱 · 读不到状态" : "DSH 插件工具箱 · 读取中…");
      }

      var ctxInfo = data.context || {};
      var budget = ctxInfo.budget || {};
      var known = budget && Number(budget.windowTokens) > 0 && budget.ratio != null && Number.isFinite(Number(budget.ratio));
      var ratio = known ? Number(budget.ratio) : 0;
      var level = budget.level || "unknown";
      var dotColor = level === "critical" ? T.bad : level === "warn" ? T.warn : level === "ok" ? T.ok : T.label3;

      var memCount = (data.overview && data.overview.total) || 0;
      var inbox = (data.overview && data.overview.inbox) || 0;
      var armor = data.armor || null;
      var cfg = data.config || {};
/* v1.44.0：与状态带一致 —— 模块总开关 config.modules.armor（布尔或 {enabled:false}）
   之前只在状态带读，头部 pill 只读子开关，模块关了仍显示破甲档位。 */
function modOn(id, subEnabled) {
  if (!subEnabled) return false;
  var raw = cfg.modules && cfg.modules[id];
  if (raw === false) return false;
  if (raw && typeof raw === "object" && raw.enabled === false) return false;
  return true;
}
var armorOn = modOn("armor", !!(cfg.armor && cfg.armor.enabled !== false));

      /* 每一项都做成「小标签」而不是长句：标题栏给它的宽度有限，长了会被截。 */
      function chip(key, text, color) {
        return h("span", {
          key: key,
          style: {
            display: "inline-flex", alignItems: "center", gap: 4,
            padding: "1px 7px", borderRadius: 999,
            border: "1px solid " + T.line1,
            fontSize: 10.5, color: color || T.label2, fontFamily: T.font,
            whiteSpace: "nowrap",
          },
        }, text);
      }

      return h("div", {
        style: {
          flex: "1 1 auto",
          minWidth: 0,
          display: "flex",
          alignItems: "center",
          gap: 6,
          overflow: "hidden",
          justifyContent: "flex-start",
          paddingLeft: 4,
        },
        title: "DSH 插件工具箱：上下文 / 记忆 / 收件箱 / 破甲 —— 点开独立控制台",
        onClick: function () {
          if (typeof window !== "undefined") window.open(API + "/panel?reload=1", "_blank", "noopener");
        },
      },
        chip("ctx", h("span", null,
          h("span", { style: { width: 6, height: 6, borderRadius: 3, background: dotColor, display: "inline-block", marginRight: 4 } }),
          known ? "上下文 " + (pctLabel(ratio) || "未配窗口") : "上下文 未配窗口")),
        chip("mem", "记忆 " + memCount),
        inbox ? chip("inbox", "收件箱 " + inbox, T.warn) : null,
        armorOn ? chip("armor", "破甲 " + (armor && armor.level != null ? armor.level : "?") + " 档", ACCENT_TEXT) : null,
      );
    }

    function SessionPill() {
      var nx = useToolbox();
      var view = nx.view;
      var data = view.kind === "ready" ? view.data : null;
      var budget = data && data.context ? data.context.budget : null;
      var known = budget && Number(budget.windowTokens) > 0 && budget.ratio != null && Number.isFinite(Number(budget.ratio));
      var ratio = known ? Number(budget.ratio) : 0;
      var level = budget ? budget.level : "unknown";
      var color = level === "critical" ? T.bad : level === "warn" ? T.warn : level === "ok" ? T.ok : T.label3;
      var inbox = data && data.overview ? data.overview.inbox : 0;
      var title = known
        ? "DSH 插件工具箱：上下文已用 " + (pctLabel(ratio) || "") + "（真实 usage + 估算兜底）· 收件箱 " + inbox + " 条 · 点开独立控制台"
        : "DSH 插件工具箱：还没配置窗口大小（设置里填 windowTokens）· 点开独立控制台";
      return h("button", {
        type: "button",
        title: title,
        onClick: function () {
          if (typeof window !== "undefined") window.open(API + "/panel?reload=1", "_blank", "noopener");
        },
        style: {
          display: "inline-flex", alignItems: "center", gap: 5, padding: "1px 8px", borderRadius: 999,
          background: "transparent", border: "1px solid " + T.line1, color: T.label2,
          fontSize: 11, fontFamily: T.font, cursor: "pointer", whiteSpace: "nowrap",
        },
      },
        h("span", { style: { width: 6, height: 6, borderRadius: 3, background: color, display: "inline-block" } }),
        h("span", null, known ? "DSH 插件工具箱 " + (pctLabel(ratio) || "") : "DSH 插件工具箱"),
        inbox ? h("span", { style: { color: T.warn } }, "·" + inbox) : null);
    }

    // ---------- 设置页的一段（settings.section） ----------

    function SettingsSectionView() {
      var nx = useToolbox();
      var data = nx.view.kind === "ready" ? nx.view.data : null;
      if (!data) {
        return h("div", { style: { padding: 12, fontSize: 12, color: T.label3 } },
          nx.view.kind === "failed" ? "DSH 插件工具箱：读不到状态（" + nx.view.message + "）" : "DSH 插件工具箱：读取中…");
      }
      return h(PageSettings, { data: data, refresh: nx.refresh });
    }

    // ---------- 注册 ----------

    // 五个槽位，全部有真实样本（见文件头注释）：
    //   sidebar.panellist                      左侧栏入口（图标）
    //   main                                   中间主页面（六页切换）
    //   conversation.view                      会话页内标签（这一轮的记忆视角）
    //   conversation.session.header.utilities  会话头部水位 pill
    //   settings.section(+icon)                设置页一段
    // conversation.input.dock 已经注册（见下面「第 7 个槽位」那段）：2026-12-15 起拿到真实样本。
    // 注意签名不对仍会搞坏输入区 —— 改它之前先看那段组件契约注释。

    /*
     * 子插件主题（2026-12-14 UI 重构）。
     *
     * 为什么用 <style> 注入而不是改内联样式：client 的样式全在 React 内联 style 里，
     * 没有 CSS 类可挂。但强调色已经改成 var(--nx-accent) 引用（02-tokens.js），
     * 所以只要这段 CSS 定义变量，全部 39 处引用自动跟随 —— 一处定义换全部。
     *
     * 色板与控制台（lib/panel/theme.css）保持一致，避免同一个子插件两个颜色。
     * 2026-12-18 用户要求破甲与其它子插件一样有品牌色、不要用灰 → 改熔岩橙红。
     * 「有颜色=已生效」的误读不靠把破甲画成灰避免，由该页各自的开/关文案承载。
     */
    (function injectTheme() {
      try {
        if (typeof document === "undefined" || !document.head) return;
        var THEME_ID = "dsh-toolbox-theme";
        /* HMR / 多次 apply 防重复 */
        if (document.getElementById(THEME_ID)) return;
        var pairs = {
          palace: ["#7c5cff", "#b18cff", "#a78bfa"],
          ctx:    ["#06b6d4", "#22d3ee", "#67e8f9"],
          zh:     ["#e11d48", "#f472b6", "#fb7185"],
          armor:  ["#ff6b35", "#ffb020", "#ff9166"],   /* 破甲熔岩橙红（原刻意留灰，2026-12-18 按用户要求改彩色） */
          perf:   ["#f59e0b", "#fbbf24", "#fcd34d"],
          tokenSaver: ["#10b981", "#34d399", "#6ee7b7"],   /* 省 Token：翠绿（节省/效率） */
        };
        var rules = [];
        Object.keys(pairs).forEach(function (id) {
          var c = pairs[id];
          rules.push(
            'body[data-nx-plugin="' + id + '"]{' +
            "--nx-accent:" + c[0] + ";" +
            "--nx-accent-2:" + c[1] + ";" +
            "--nx-accent-text:" + c[2] + ";}");
          /* 深色下提亮 12%：同样颜色在深背景上会显暗，不提亮就没有亮眼感 */
          rules.push(
            'body[data-ds-dark-theme][data-nx-plugin="' + id + '"]{' +
            "--nx-accent:color-mix(in srgb," + c[0] + " 86%,white);" +
            "--nx-accent-2:color-mix(in srgb," + c[1] + " 86%,white);" +
            "--nx-accent-text:color-mix(in srgb," + c[2] + " 86%,white);}");
        });
        /*
         * 2026-12-18 第二轮（用户：破甲子插件的**所有页面**的灰色系全部换掉）：
         * 页面里的文字 / 卡片底 / 边框 / 按钮仍走宿主灰色令牌（T.label1~3 / T.bg1~3 / T.line1~2）。
         * 在破甲容器 [data-nx-scope="armor"] 上重绑这些令牌为暖色 —— 一处重绑，破甲的状态页、
         * 设置页、顶栏、侧栏内所有引用自动变暖，其它子插件不受影响（选择器只在破甲 scope 匹配）。
         */
        rules.push(
          '[data-nx-scope="armor"]{' +
          "--dsw-alias-label-primary:#5a2a12;" +
          "--dsw-alias-label-secondary:#8a4a24;" +
          "--dsw-alias-label-tertiary:#b06a3c;" +
          "--dsw-alias-bg-layer-1:#fff4ec;" +
          "--dsw-alias-bg-layer-2:#ffeadb;" +
          "--dsw-alias-bg-layer-3:#ffe0cc;" +
          "--dsw-alias-border-l1:#f3c9ae;" +
          "--dsw-alias-border-l2:#eab392;}");
        rules.push(
          'body[data-ds-dark-theme] [data-nx-scope="armor"]{' +
          "--dsw-alias-label-primary:#ffe9dc;" +
          "--dsw-alias-label-secondary:#ffc9a3;" +
          "--dsw-alias-label-tertiary:#e8a87c;" +
          "--dsw-alias-bg-layer-1:#2a1a12;" +
          "--dsw-alias-bg-layer-2:#33201a;" +
          "--dsw-alias-bg-layer-3:#3d271e;" +
          "--dsw-alias-border-l1:#5a3828;" +
          "--dsw-alias-border-l2:#6e4632;}");
        var el = document.createElement("style");
        el.id = THEME_ID;
        el.textContent = rules.join("\n");
        document.head.appendChild(el);
      } catch (e) { /* 主题失败不影响功能 */ }
    })();

    exports.name = PACKAGE;
    exports.inject = ["slots"];
    exports.apply = function (ctx) {
      var slots = null;
      if (ctx && ctx.slots && typeof ctx.slots.inject === "function") slots = ctx.slots;
      else if (ctx && typeof ctx.get === "function") {
        try { slots = ctx.get("slots"); } catch (e) { slots = null; }
      }
      if (!slots || typeof slots.register !== "function") return;

      var disposers = [];
      var okSlots = [];
      var badSlots = [];
      function reg(slotName, spec, component) {
        try {
          var dispose = slots.inject(slotName, function () { return slots.register(spec, component); });
          if (typeof dispose === "function") disposers.push(dispose);
          okSlots.push(slotName);
        } catch (error) {
          badSlots.push(slotName + ": " + String(error && error.message ? error.message : error));
          // 单个槽位失败不拖垮其余：宿主版本差异时至少剩下的入口还在。
          if (ctx && ctx.logger && typeof ctx.logger.warn === "function") {
            ctx.logger.warn("[dsh-toolbox] 槽位 " + slotName + " 注册失败：" + String(error && error.message ? error.message : error));
          }
        }
      }

      reg("sidebar.panellist", {
        name: "sidebar.panellist", id: PACKAGE, order: 30,
        label: function () { return DISPLAY_NAME; },
      }, SidebarIcon);

      reg("main", { name: "main", key: PACKAGE }, ToolboxApp);

      reg("conversation.view", {
        name: "conversation.view", id: PACKAGE + "-memory", order: 30,
        label: function () { return DISPLAY_NAME; },
      }, ConversationView);

      /*
       * 【2026-12-14 移除】标题栏上的DSH 插件工具箱状态**全部撤掉**（用户明确要求）。
       *
       * 撤掉的两项：
       *   · conversation.session.header.utilities / order 20 —— 右侧 pill（「DSH 插件工具箱 N%·收件箱」）
       *   · conversation.session.header.utilities / order 10 —— 标题栏中间的状态条
       *
       * 为什么撤：标题栏是宿主的门面，用户要它干净。DSH 插件工具箱的状态有更合适的入口 ——
       *   · 左侧边栏「DSH 插件工具箱」图标 → 独立控制台（9 页）
       *   · 会话内 conversation.view 标签 → 这一轮的记忆视角
       *   · 输入框下方的 TurnBar → 本回合注入情况
       * 状态不是没有，只是不再占宿主的标题栏。
       *
       * 组件函数 SessionPill / HeaderStatus 保留不删：
       * 它们可能被上述入口复用，删掉只是把代码藏起来，不是收益。
       * （这与 settings.section 的处理方式一致 —— 见上面那段注释。）
       */

      // 第 7 个槽位：输入框下方的「本回合」条。有真实样本才敢注册（见组件上方注释）。
      reg("conversation.input.dock", {
        name: "conversation.input.dock", id: PACKAGE + "-turnbar", order: 32, registrant: PACKAGE,
      }, function () { return h(TurnBar, null); });

      /*
       * 【2026-12-13 移除】设置页里的「DSH 插件工具箱」两段已按用户要求删除。
       *
       * 原本这里注册了 settings.section（设置页的一段）与 settings.section.icon（左侧图标），
       * 于是 DSH 的「设置」里会多出一个「DSH 插件工具箱」入口。
       * 而DSH 插件工具箱已经有更合适的入口：左侧边栏的独立控制台（panel.html，7 页）+
       * 会话内的 TurnBar 与记忆视角 —— 设置里那个既重复、又不承载独有功能。
       *
       * 函数体 SettingsSectionView / SidebarIcon 保留不删：
       * 它们可能被其它槽位或未来的入口复用，删了只是把代码藏起来，不是收益。
       */




      /*
       * 上报槽位注册结果（2026-12-13 移位）。
       *
       * 原来这段在 fetchJson 的**函数体里**（.then 回调之后、.catch 之前），两个后果：
       *   ① 每次调用 fetchJson 都上报一次（本该只在注册完成时报一次）
       *   ② 执行时 okSlots 仍是 undefined（它在本函数更下面才 var 出来），
       *      服务端收到 { ok: undefined } → Array.isArray 判 false → 落成空数组
       *
       * 移到所有 reg() 之后、只报一次。副作用不该藏在工具函数里。
       */
      try {
        var reportReq = fetchJson(API + "/client-report", {
          method: "POST",
          body: { ok: okSlots, failed: badSlots },
        });
        if (reportReq && typeof reportReq.catch === "function") {
          reportReq.catch(function () { /* 上报失败不影响任何功能 */ });
        }
      } catch (e) { /* 同步异常也不影响 */ }

      function disposeAll() {
        while (disposers.length) {
          var fn = disposers.pop();
          try { fn(); } catch (e) { /* 卸载失败不影响其它槽位 */ }
        }
      }

      if (ctx && typeof ctx.effect === "function") {
        try { ctx.effect(function () { return disposeAll; }); }
        catch (e) { /* effect 不可用时靠返回的 disposeAll 兜底 */ }
      }
      return disposeAll;
    };

    return module.exports;
  },
});
