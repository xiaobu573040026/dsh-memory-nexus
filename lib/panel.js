import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC_DIR = path.join(HERE, "panel");

let cache = null;

/**
 * 独立控制台（不依赖宿主 UI，可直接用浏览器打开 /dsh-toolbox/api/panel）
 *
 * 【2026-12-14 模块化】页面源码从单个 2333 行的 panel.html 拆成 lib/panel/ 目录：
 *   shell.html    骨架（含 %%STYLE%% / %%SCRIPT1..5%% 占位符）
 *   style.css     434 行样式
 *   script-1..5.js  5 个脚本块，按职责分段
 * 运行时按占位符拼接，产物与拆分前**字节级一致**（有测试守着）。
 *
 * 为什么运行时拼接而不是加构建步骤：这个页面是通过 HTTP 路由直接返回字符串的，
 * 加一层构建会让「改一行 CSS 要重新打包」—— 对单人维护的插件是纯负担。
 * 拼接只在首次或 reload 时发生，有缓存，热路径零开销。
 *
 * 【2026-12-13】显式刷新入口 reload=true：
 * 原本 `if (cache === null)` 读一次永不失效，改页面必须重启 DSH。
 * 不做自动检测（v3.7.0 试过 mtime 轮询，插件掉线、全对话卡死，回滚两次）。
 * 零自动行为，零后台开销。
 */
export function panelHtml({ prefix = "", dataDir = "", packageRoot = "", reload = false } = {}) {
  if (reload) cache = null;
  if (cache === null) cache = build();
  return cache
    .replaceAll("%%PREFIX%%", prefix || "")
    .replaceAll("%%DATA_DIR%%", String(dataDir || ""))
    .replaceAll("%%PACKAGE_ROOT%%", String(packageRoot || ""));
}

/** 拼接源码目录成完整 HTML。失败时退回最小可用页面，绝不让 /panel 500。 */
function build() {
  try {
    const read = (f) => fs.readFileSync(path.join(SRC_DIR, f), "utf8");
    let html = read("shell.html");
    /*
     * 顺序要紧：style.css（v4 布局与组件）在前，theme.css（令牌桥接）在后。
     * 因为 v4 的 :root 里写死了深色值（--bg: #17181c 之类），必须被令牌层覆盖，
     * 否则宿主切浅色主题时面板仍是黑的。
     */
    html = html.replace("%%STYLE%%", () => read("style.css") + "\n" + read("theme.css"));
    for (let i = 1; i <= 5; i += 1) {
      const marker = "%%SCRIPT" + i + "%%";
      if (!html.includes(marker)) continue;
      html = html.replace(marker, () => read("script-" + i + ".js"));
    }
    return html;
  } catch (error) {
    return "<!doctype html><meta charset=utf-8><title>面板加载失败</title>" +
      "<pre style=\"padding:24px;font:14px ui-monospace\">面板源码读取失败：" +
      String(error && error.message || error).replace(/[<>&]/g, "") +
      "\n\n目录：" + SRC_DIR + "</pre>";
  }
}

/** 源码目录（测试与排查用）。 */
export const PANEL_SRC_DIR = SRC_DIR;
