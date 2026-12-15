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
