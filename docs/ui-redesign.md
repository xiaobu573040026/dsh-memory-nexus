# 工具箱 UI 重构设计

> 2026-12-14。目标：**外层贴合 DSH 原生设计语言，内层每个子插件有独立主题。**

## 一、先纠正一个认知：DSH 原生不是灰色

我把宿主主题包（`@deepseek-ai/dsh-client-ui-theme@0.3.0-rc.2`）拆开看了，
原生设计语言比「灰色」丰富得多：

| 特征 | 实测值 | 出处 |
|---|---|---|
| **品牌色** | DeepSeek 蓝 `rgb(86,134,254)` / `rgb(65,118,230)` | `--dsw-static-deepseek-450/500` |
| **毛玻璃菜单** | `blur(40px) saturate(150%)` | `--dsw-menu-backdrop-filter` |
| **超椭圆圆角** | `corner-shape: superellipse(1.5)` | `corner-shape.css` |
| **发丝描边** | `0 0 0 0.5px` 画在 box-shadow 里 | `--dsw-elevation-stroke` |
| **三级 elevation** | panel / prominent / soft | `--dsw-elevation-*` |
| **品牌字体** | Montserrat（300/400/500） | `brand-font.css` |
| **标准缓动** | `cubic-bezier(0.4, 0, 0.2, 1)` | `--ds-ease-in-out` |
| **焦点环** | 2px，DeepSeek 蓝，区分鼠标/键盘 | `focus.css` |
| **圆角阶梯** | 4 / 8 / 12 / 16 / 20 / 28 px | `--dsw-radius-*` |

**结论**：外层不需要「重新设计」，需要**正确使用**这套令牌。
现在的问题是我以前只用了 `--dsw-alias-bg-*` 和 `--dsw-alias-label-*`（也就是灰色那部分），
把品牌色、毛玻璃、超椭圆、elevation 全浪费了。

## 二、信息架构重构

### 现状问题

13 个页面**平铺**：

```
概览 / 上下文 / 记忆库 / 本会话历史 / 本会话记忆 / 关系图 / 治理 / 洞察
中文思考 / 性能 / 模块 / 破甲 / 设置
```

没有「子插件」这一层 —— 所以「每个子插件独立主题」无从谈起。

### 新结构

```
工具箱（DSH 原生皮肤）
│
├─ 🏠 总览页       5 张子插件卡片 + 系统健康
│
├─ 🧠 记忆         ← 独立主题：深空紫
│   ├─ 概览（库体检）
│   ├─ 浏览（逐条查看/编辑）
│   ├─ 关系图（力导向）
│   ├─ 收件箱（候选/画像）
│   └─ 审计（流水）
│
├─ 📊 上下文       ← 独立主题：青碧
│   ├─ 本轮（分段/水位）
│   ├─ 趋势（14 天）
│   ├─ 折叠（节省统计）
│   └─ 会话（历史索引/阶段树）
│
├─ ✍️ 中文思考     ← 独立主题：朱砂
│   ├─ 实时（CJK 比例）
│   ├─ 配置（三档）
│   └─ 测试（自检）
│
├─ 🛡️ 破甲         ← 独立主题：极简黑白
│   ├─ 状态（档位/层）
│   ├─ 策略（5 层内容）
│   └─ 验收（用例）
│
├─ ⚡ 性能         ← 独立主题：琥珀
│   ├─ 体检（插件开销条形图）
│   ├─ 探针（sessionController）
│   └─ 事件（时间线）
│
└─ ⚙️ 系统（DSH 原生皮肤）
    ├─ 模块（能力矩阵）
    ├─ 设置（配置项）
    └─ 关于（版本/诊断）
```

**关键变化**：从「13 个平铺页面」变成「1 个总览 + 5 个子插件 + 1 个系统」。

## 三、主题设计

### 3.1 外层：DSH 原生（工具箱 + 系统）

**原则：只消费令牌，不自造颜色。**

```css
/* 卡片 */
background: var(--dsw-alias-bg-layer-1);
border-radius: var(--dsw-radius-lg);
box-shadow: var(--dsw-elevation-panel);

/* 浮层/菜单 */
backdrop-filter: var(--dsw-menu-backdrop-filter);
box-shadow: var(--dsw-elevation-prominent);

/* 主按钮 */
background: var(--dsw-alias-state-business-primary);  /* DeepSeek 蓝 */
border-radius: var(--dsw-radius-sm);
transition: all var(--ds-transition-duration) var(--ds-ease-in-out);

/* 焦点 */
outline: var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color);
```

**总览页的「亮眼」做法**：

- 5 张子插件卡片，每张左上角一个 **渐变图标**（用各子插件主题色）
- 卡片 hover 时 `--dsw-elevation-prominent` + 图标轻微放大
- 顶部一条 **健康状态条**，用 `--dsw-alias-state-*` 着色

### 3.2 内层：每个子插件一套独立令牌

**原则：进入子插件后，覆盖 `--nx-*` 命名空间，不碰 `--dsw-*`。**

为什么用独立命名空间：DSH 主题切换（深浅）时，`--dsw-*` 会整体换值；
如果子插件直接改 `--dsw-*`，会在切主题时打架。独立命名空间 + 在子插件根节点上定义，
既隔离又可控。

#### 🧠 记忆 —— 深空紫（有图表：关系图/热力图）

```css
[data-nx-plugin="memory"] {
  --nx-accent:        #7c5cff;   /* 主色：紫 */
  --nx-accent-soft:   color-mix(in srgb, #7c5cff 14%, transparent);
  --nx-accent-glow:   color-mix(in srgb, #7c5cff 32%, transparent);
  --nx-surface:       color-mix(in srgb, var(--dsw-alias-bg-layer-1) 92%, #7c5cff);
  --nx-chart-1: #7c5cff;  /* 记忆 */
  --nx-chart-2: #22d3ee;  /* 实体 */
  --nx-chart-3: #f472b6;  /* 图边 */
  --nx-chart-4: #fbbf24;  /* 候选 */
  --nx-chart-5: #34d399;  /* 已确认 */
}
```

**视觉特征**：关系图节点带 `--nx-accent-glow` 外发光；热力图用 5 级紫色梯度。

#### 📊 上下文 —— 青碧（有图表：水位/趋势）

```css
[data-nx-plugin="context"] {
  --nx-accent:      #06b6d4;
  --nx-accent-soft: color-mix(in srgb, #06b6d4 14%, transparent);
  --nx-water-ok:    #22c55e;   /* 水位 <60% */
  --nx-water-warn:  #f59e0b;   /* 60~85% */
  --nx-water-crit:  #ef4444;   /* >85% */
  --nx-chart-1: #06b6d4;
  --nx-chart-2: #0ea5e9;
  --nx-chart-3: #8b5cf6;
}
```

**视觉特征**：水位条是**横向渐变条**（ok→warn→crit 三段），当前值有一个白色游标。
趋势图用面积图 + 渐变填充。

#### ✍️ 中文思考 —— 朱砂（有图表：CJK 比例环）

```css
[data-nx-plugin="zh"] {
  --nx-accent:   #e11d48;   /* 朱砂红 */
  --nx-cjk:      #e11d48;   /* 中文占比 */
  --nx-latin:    #64748b;   /* 英文占比 */
}
```

**视觉特征**：CJK 比例用**环形图**（donut），中文字符用衬线字体显示（呼应「中文思考」主题）。

#### 🛡️ 破甲 —— 极简黑白（无图表）

```css
[data-nx-plugin="armor"] {
  --nx-accent:  var(--dsw-alias-label-primary);   /* 纯文字色 */
  --nx-surface: var(--dsw-alias-bg-base);
  --nx-border:  var(--dsw-alias-border-l2);
  /* 刻意不用彩色：破甲是「能力边界」页，花哨会掩盖真实状态 */
}
```

**视觉特征**：
- 无背景色块，全靠 1px 分隔线 + 字号层次
- 5 层提示词用**等宽字体**展示（它是给模型看的文本）
- 状态用 `✓ / ✗ / ⚠` 符号 + 灰度，不用红绿（避免「看起来在报错」）

**为什么破甲用极简**：这一页的核心是「如实告诉你现在能做到哪一档」。
彩色会让人误以为「有颜色 = 已生效」，而实际上 3 个档位里有 2 个在 0.3.0-rc.1 上不可用。

#### ⚡ 性能 —— 琥珀（有图表：条形图）

```css
[data-nx-plugin="perf"] {
  --nx-accent:  #f59e0b;
  --nx-hot:     #ef4444;   /* 开销最大的插件 */
  --nx-warm:    #f59e0b;
  --nx-cool:    #10b981;
}
```

**视觉特征**：横向条形图，条的长度 = 相对开销，颜色按 `cool → warm → hot` 映射。

## 四、界面设计（每个页面的布局）

### 4.1 总览页（工具箱）

```
┌─────────────────────────────────────────────────┐
│  DSH 插件工具箱 · 工具箱                    [健康: 8/8 ✓] │  ← 原生皮肤
├─────────────────────────────────────────────────┤
│  ┌──────────┐ ┌──────────┐ ┌──────────┐        │
│  │ 🧠 记忆   │ │ 📊 上下文 │ │ ✍️ 中文   │        │  ← 子插件卡片
│  │ 1,247 条  │ │ 42% 水位  │ │ 中文 94%  │        │     各带自己的
│  │ 12 条今日 │ │ 稳定      │ │ 正常      │        │     主题色图标
│  └──────────┘ └──────────┘ └──────────┘        │
│  ┌──────────┐ ┌──────────┐                      │
│  │ 🛡️ 破甲   │ │ ⚡ 性能   │                      │
│  │ 3 层 5.7KB│ │ 4 插件    │                      │
│  │ 升档不可用│ │ 最重 12ms │                      │
│  └──────────┘ └──────────┘                      │
├─────────────────────────────────────────────────┤
│  系统  [模块] [设置] [关于]                      │
└─────────────────────────────────────────────────┘
```

**交互**：点卡片 → 进入该子插件（整页切换，根节点挂 `data-nx-plugin`）

### 4.2 子插件内部布局（统一骨架）

```
┌─────────────────────────────────────────────────┐
│ ← 返回     🧠 记忆                    [子页签]  │  ← 顶部：返回 + 标题 + 页签
├─────────────────────────────────────────────────┤
│                                                 │
│   （子页面内容，用该子插件的主题渲染）           │
│                                                 │
└─────────────────────────────────────────────────┘
```

**统一骨架的价值**：用户在任何子插件里都知道「返回在哪、页签在哪」，
只有**配色和图表**不同 —— 学习成本为零。

## 五、功能设计

### 5.1 子插件卡片的「一眼可见」原则

每张卡片必须有一个**实时数字**，不是静态图标：

| 卡片 | 主数字 | 副状态 |
|---|---|---|
| 记忆 | 记忆总条数 | 今日新增 |
| 上下文 | 当前水位 % | ok/warn/crit |
| 中文思考 | CJK 占比 % | 正常/降级 |
| 破甲 | 层数 + 字节 | 档位可用性 |
| 性能 | 插件数 | 最重开销 |

### 5.2 状态语义统一

全站统一四种状态，用同一套符号 + 颜色映射：

| 状态 | 符号 | 颜色令牌 |
|---|---|---|
| 正常 | ✓ | `--dsw-alias-state-success-primary` |
| 降级 | ⚠ | `--dsw-alias-state-warn-primary` |
| 不可用 | ✗ | `--dsw-alias-state-error-primary` |
| 未启用 | ○ | `--dsw-alias-state-idle-primary` |

### 5.3 深色主题适配

**外层**：完全跟随 `body[data-ds-dark-theme]`（宿主自动切换）

**内层**：子插件主题色在深色下**提亮 12%**：

```css
body[data-ds-dark-theme] [data-nx-plugin="memory"] {
  --nx-accent: color-mix(in srgb, #7c5cff 88%, white);
}
```

原因：深色背景上同样的紫色会显得更暗，不提亮就没有「亮眼」感。

### 5.4 动效纪律

| 场景 | 时长 | 缓动 |
|---|---|---|
| hover / focus | 0.1s（fast） | `--ds-ease-in-out` |
| 页面切换 | 0.2s（default） | 同上 |
| 图表入场 | 0.3s（slow） | 同上 |

**禁止**：
- 超过 0.3s 的动画（宿主热路径不容忍）
- `setInterval` 驱动的动画（v3.7.0 踩过：插件掉线）
- 无限循环动画（除了「正在加载」的骨架屏）

## 六、实现计划

| 阶段 | 内容 | 风险 |
|---|---|---|
| 1 | 外层令牌层：把 `--dsw-*` 正确接进来（毛玻璃/超椭圆/elevation/品牌色） | 低 |
| 2 | 信息架构：13 页 → 1 总览 + 5 子插件 + 系统 | 中（路由重构） |
| 3 | 5 套子插件主题令牌 | 低 |
| 4 | 总览页 5 张卡片 | 低 |
| 5 | 每个子插件的子页面迁移 | 中 |
| 6 | 深色适配 + 动效 | 低 |

## 七、验收标准

1. 总览页在浅色/深色下都能看出「DeepSeek 蓝」和毛玻璃
2. 进入任一子插件，配色**明显不同**于外层
3. 5 个子插件的主题色互不混淆
4. 破甲页**没有彩色**（刻意的）
5. 所有图表用子插件主题色，不用宿主图表色（只有 3 个，不够）
6. `check-ui-colors` 通过（不能破坏现有视觉规则）

---

## 八、实施状态（2026-12-14 更新）

| 阶段 | 状态 | 落地内容 |
|---|---|---|
| 1 外层令牌层 | ✅ 完成 | `lib/panel/theme.css` 568 行：原生令牌 + color-scheme + 桥接 |
| 2 信息架构 | ✅ 部分 | 侧栏 10 项平铺 → 5 组；总览页加 5 张子插件卡片 |
| 3 子插件主题 | ✅ 完成 | 5 套 `--nx-*` 令牌 + 深色提亮 12% |
| 4 总览卡片 | ✅ 完成 | 实时数字 + 主题色图标 + 进度条 + 点击进页 |
| 5 子页面迁移 | 🟡 部分 | 页面已挂 `data-nx-plugin`，组件仍复用旧结构 |
| 6 深色适配 + 动效 | ✅ 完成 | 深浅两套实测通过；动效统一 `--ds-ease-in-out` |

### 实测截图（`docs/screenshots/`）

```
overview-cards-light.png   总览 5 张卡片（浅色）
overview-cards-dark.png    总览 5 张卡片（深色）
theme-memory-light.png     记忆页 · 紫
theme-memory-dark.png      记忆页 · 深色紫提亮
theme-context-light.png    上下文页 · 青
theme-zh-light.png         中文思考页 · 朱砂
theme-armor-neutral.png    破甲页 · 中性灰（滑块也改了）
nav-groups-light.png       侧栏分组
nav-active-memory.png      记忆库高亮（紫）
nav-active-context.png     本轮观测高亮（青）
nav-active-zh.png          中文思考高亮（红）
```

### 实施中修掉的三个真 bug

**① CSS 自定义属性的固化陷阱（犯了三次）**

变量在**声明它的元素上**就完成 `var()` 替换，继承下去的是固化值。所以：

| 错误写法 | 后果 |
|---|---|
| `:root { --bg: var(--dsw-alias-bg-base) }` | 在 html 上固化成浅色，body 重绑 `--dsw-*` 传不进去 → 切深色无反应 |
| `body { --grad: ... }` | 固化成「蓝→青」→ 进记忆页按钮还是蓝的 |
| 同上（`--accent`） | 子插件改 `--nx-accent` 也传不进去 |

修法：桥接变量在 `body` 上声明；子插件容器 `[data-nx-plugin]` 上再重声明一次。
宿主自己的 `theme.css` 注释里写过同一个坑（elevation 系列）。

**② 侧栏高亮从来没跟随过**

`goPage` 里是 `ALL(".nav button")` —— **类选择器**，但 HTML 是 `<nav id="nav">`，
nav 元素没有 `class="nav"`。结果 aria-current 永远停在静态写死的「概览」上。

dump-dom 硬证据（`?page=memories`）：

```
activeSection: memories   ← 页面切对了
navCurrent:    overview   ← 侧栏没跟
```

修法：`.nav button` → `nav button`（与 CSS 里的写法一致）。

**③ 卡片在 API 不可达时完全不渲染**

`renderOverview` 在 `refresh()` 里，而 `refresh()` 第一件事是 `await api("/state")` ——
失败直接进 catch，卡片永远不出现。

修法：boot 里先单独调一次 `renderPluginCards()` 渲染骨架。
卡片是「入口」，数据拿不到也该在页面上（数字显示 —），否则用户连门都找不到。

### 与内嵌界面的色板对齐

拆 `lib/client/02-tokens.js` 发现两套 UI 各用一套色，「中文思考」在控制台是朱砂、
在内嵌面板是琥珀。已统一（详见 CHANGELOG 3.80.0）。

**3.81.0 已完成**：client 强调色改为 `var(--nx-accent)` 引用，
5 套主题经 `<style>` 注入（`18-register.js`），`body[data-nx-plugin]` 由 `ToolboxApp` 的
`useEffect` 在 scope 变化时写入。

实际改动面比预估小得多：39 处引用全部走 4 个常量（02-tokens.js），
改常量定义即可，**引用处一行未改**。
