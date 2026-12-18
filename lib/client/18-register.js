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
