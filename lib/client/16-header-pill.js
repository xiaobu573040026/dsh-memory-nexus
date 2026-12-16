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
