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
