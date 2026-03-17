# time-record — 项目架构文档

> 本地时间记录 Web 应用。零依赖，纯原生 HTML/CSS/ES Module，数据存于 `localStorage`，移动端优先，支持一键部署到 Netlify。

---

## 文件结构

```
time-record/
├── index.html          # 单页应用入口，含全部视图 HTML 模板
├── css/
│   └── style.css       # 全部样式（CSS Variables 主题系统）
├── js/
│   ├── app.js          # 应用入口：初始化、主题、路由注册、菜单
│   ├── router.js       # 视图切换（show/hide section）
│   ├── storage.js      # localStorage 读写封装
│   ├── utils.js        # 公共工具（showToast、escapeHtml）
│   ├── data.js         # 数据模型 CRUD（类型 & 记录）
│   ├── timer.js        # 计时器：开始/结束/恢复、时间格式化
│   ├── home.js         # 主屏视图逻辑（选类型 → 计时 → 结束）
│   ├── categories.js   # 类型管理视图（增删改 + 颜色选择弹窗）
│   ├── calendar.js     # 月历视图（彩色圆点标记有记录的天）
│   ├── day.js          # 日详情视图（时间轴 + 饼图切换）
│   ├── chart.js        # 原生 Canvas 甜甜圈饼图（零依赖）
│   ├── stats.js        # 长线统计视图（类型/记录/精力分布 + 自定义日期范围）
│   └── io.js           # 导入 / 导出（JSON 文件，覆盖/合并均带二次确认）
└── netlify.toml        # Netlify 部署配置（publish = "."）
```

---

## 视图架构

页面是单页应用（无路由库），由 5 个 `<section>` 构成，通过 `router.js` 控制 `display` 切换：

| Section ID       | Tab 标签 | 对应 JS 模块   | 说明                         |
|------------------|----------|----------------|------------------------------|
| `view-home`      | ⏱ 记录   | `home.js`      | 主屏：多选类型、计时、今日记录 |
| `view-calendar`  | 📅 日历   | `calendar.js`  | 月历，点击日期进入详情       |
| `view-categories`| 🏷 类型   | `categories.js`| 管理事件类型（颜色、名称）   |
| `view-stats`     | 📈 统计   | `stats.js`     | 三种统计模式：类型分布（折线+饼图）、记录分布（记录次数折线）、精力分布（24h 平均分钟折线） |
| `view-day`       | （无 Tab）| `day.js`       | 日详情，从日历或统计导航跳入；支持编辑已保存记录（开始/结束时间、多类型、详情）与手动新增事件 |

底部导航栏 `#bottom-nav` 中的 `.nav-item[data-view]` 按钮由 `router.js` 统一绑定。


### 统计视图模式说明

- 类型分布：按日/周/月聚合多类型时长折线（口径为多类型全量累加），并展示类型时长占比饼图。
- 记录分布：按日/周/月聚合记录次数折线，样式与类型分布一致。
- 精力分布：横轴固定 0-24 小时、纵轴分钟；分子按小时内时间并集去重，分母为有记录日期数；纵轴上限固定 60m。
---

## 模块依赖图

```
app.js
├── storage.js          (叶节点，无依赖)
├── utils.js            (叶节点，无依赖)
├── data.js    ← storage.js
├── timer.js   ← storage.js, data.js
├── router.js           (叶节点，无依赖)
├── home.js    ← data.js, timer.js, utils.js
├── categories.js ← data.js, utils.js
├── calendar.js ← data.js, router.js
├── day.js     ← data.js, timer.js, utils.js, router.js, chart.js
├── chart.js            (叶节点，无依赖)
├── stats.js   ← data.js, router.js, chart.js
└── io.js      ← storage.js, utils.js
```

> ⚠️ **无循环依赖**：`home.js` / `categories.js` 不再导入 `app.js`，`showToast` 统一来自 `utils.js`。

---

## 数据模型（localStorage）

所有 key 加前缀 `tr_`（由 `storage.js` 自动处理）：

| Key             | 类型    | 说明                           |
|-----------------|---------|--------------------------------|
| `tr_categories` | Array   | 事件类型列表                   |
| `tr_records`    | Array   | 全部事件记录                   |
| `tr_active`     | Object  | 当前进行中的事件（null = 无）  |
| `tr_theme`      | String  | `"dark"` 或 `"light"`         |
| `tr_seeded`     | Boolean | 是否已写入默认类型             |

### 事件类型结构
```js
{
  id:        string,   // Date.now().toString(36) + random
  name:      string,   // 如 "学习"
  color:     string,   // 如 "#4A90E2"
  createdAt: number    // timestamp
}
```

### 事件记录结构
```js
{
  id:         string,
  categoryIds: string[], // 允许一个事件对应多个类型
  detail:     string,   // 用户输入的描述，可为空
  startTime:  number,   // timestamp (ms)
  endTime:    number | null,  // null = 进行中
  date:       string    // "YYYY-MM-DD"，由 startTime 派生
}
```

### 进行中事件结构（tr_active）
```js
{
  recordId:   string,   // 对应 records 中的 id
  categoryIds: string[],
  detail:     string,
  startTime:  number
}
```

> 兼容性说明：历史数据中的 `categoryId` 在读取时会自动兼容为 `categoryIds`。

---

## 主题系统

`css/style.css` 使用 CSS Variables，`:root` 定义深色，`.theme-light` 覆盖为浅色。切换时 `app.js` 的 `applyTheme()` 在 `<body>` 上 toggle `.theme-dark` / `.theme-light`。

- Canvas 绘图（`chart.js`、`stats.js`）**不能使用 CSS 变量**，需手动读取 `document.body.classList.contains('theme-dark')` 来选色。

---

## 路由约定

```js
// router.js 暴露的 API：
navigateTo(viewId, payload?)  // 切换视图，触发 onViewEnter 回调
onViewEnter(viewId, fn)       // 注册进入视图时的初始化函数
initRouter()                  // 绑定底部 Tab 点击事件
```

`view-day` 通过 `navigateTo('day', '2026-03-12')` 跳转，`payload` 是日期字符串，由 `enterDay(dateStr)` 接收。

### 统计视图的日期跳转

当粒度为 **"按日"** 且模式不是“精力分布”时，折线图 canvas 支持点击横坐标跳转到对应的日详情：
- `stats.js` 中 `_lastPeriods` 模块变量缓存最近一次渲染的 periods 数组。
- `hitIndex(clientX)` 将鼠标的 CSS 像素 X 坐标反算为 period 索引（使用与绘图相同的 `PAD`、`colW` 参数）。
- 点击时若命中有效索引，则调用 `navigateTo('day', { date, backView: 'stats' })` 跳转。
- `enterDay` 的 `payload` 兼容两种格式：纯日期字符串（来自日历）或 `{ date, backView }`（来自其他视图）。`_backView` 决定日详情返回按钮的目标视图，默认为 `'calendar'`。
- `mousemove` / `mouseleave` 事件根据命中结果切换 `cursor: pointer` 以提示可点击。
- 按周 / 按月粒度下不触发跳转（一个 period 对应多天，语义不明确）。
- 精力分布模式下不触发跳转（横轴语义为小时而非日期）。

---

## 新增功能指南

### 新增一个视图

1. 在 `index.html` 添加 `<section id="view-xxx" class="view">`
2. 创建 `js/xxx.js`，导出 `initXxx()` 和 `enterXxx(payload?)`
3. 在 `js/app.js` 导入并注册：
   ```js
   import { initXxx, enterXxx } from './xxx.js';
   onViewEnter('xxx', (payload) => enterXxx(payload));
   initXxx();
   ```
4. 如需底部 Tab，在 `index.html` 的 `#bottom-nav` 中添加 `.nav-item[data-view="xxx"]`

### 新增数据字段

在 `js/data.js` 中修改对应的创建函数（`createRecord` / `saveCategory`），`localStorage` 中的旧数据会自然兼容（读取时缺失字段为 `undefined`）。

### 新增 Canvas 图表

参考 `chart.js` 的模式：
- 接收 `(canvas, data, logicalSize)` 参数
- 调用前在外部设置 `canvas.width = logicalSize * dpr; ctx.setTransform(dpr,0,0,dpr,0,0)`
- 所有坐标使用逻辑像素（CSS px）

---

## 部署

```bash
# 本地预览
python3 -m http.server 8080

# Netlify
# 将整个目录拖拽到 https://app.netlify.com/drop
# 或连接 Git，publish directory 设为 "."（根目录）
```

`netlify.toml` 已配置：`publish = "."`, JS/CSS 资源设置长期缓存。

---

## 默认事件类型

首次打开自动写入（由 `app.js` 的 `seedDefaultCategories()` 控制，只执行一次）：

| 名称     | 颜色      |
|----------|-----------|
| 学习     | `#4A90E2` |
| 工作     | `#7C4DFF` |
| 娱乐     | `#FF6B6B` |
| 运动     | `#2ECC71` |
| 亲密关系 | `#FF8FAB` |
| 其他     | `#95A5A6` |

> “其他”类型为保护类型，不允许删除。删除其他类型时，相关记录会自动迁移：
> - 仅有该一个类型：改为“其他”
> - 同时有多个类型：仅移除被删类型

