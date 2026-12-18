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
