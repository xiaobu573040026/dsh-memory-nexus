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
