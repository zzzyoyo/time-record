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
│   ├── app.js          # 应用入口：初始化、主题、路由注册、模块装配
│   ├── router.js       # 视图切换（show/hide section）
│   ├── home.js         # 主屏视图逻辑（选类型 → 计时 → 结束）
│   ├── categories.js   # 类型管理逻辑（渲染到设置页“类型设置”块）
│   ├── settings.js     # 设置页逻辑（个人信息 + AI设置 + 类型设置 + 指标设置 折叠块）
│   ├── utils.js        # 公共工具（showToast、escapeHtml）
│   ├── data.js         # 数据模型 CRUD（类型/记录/AI设置）
│   ├── timer.js        # 计时器：开始/结束/恢复、时间格式化
│   ├── stats.js        # 长线统计视图（类型/记录/精力/AI总结 + 日期范围 + 后台生成状态）
│   ├── metrics.js      # AI总结本地指标计算（指标层 + 事件聚合层 + 样本窗口层）
│   ├── ai.js           # OpenAI 兼容 API 调用与响应解析（含请求取消与回退策略）
│   ├── calendar.js     # 月历视图（彩色圆点标记有记录的天）
│   ├── day.js          # 日详情视图（时间轴 + 饼图切换）
│   ├── chart.js        # 原生 Canvas 甜甜圈饼图（零依赖）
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
| `view-settings`  | ⚙️ 设置  | `settings.js` + `categories.js` | 四区块折叠：个人信息、AI设置、类型设置、指标设置 |
| `view-stats`     | 📈 统计   | `stats.js`     | 四种统计模式：类型分布、记录分布、精力分布、AI总结 |
| `view-day`       | （无 Tab）| `day.js`       | 日详情，从日历或统计导航跳入；支持编辑已保存记录、手动新增记录、删除记录 |

底部导航栏 `#bottom-nav` 中的 `.nav-item[data-view]` 按钮由 `router.js` 统一绑定。

### 设置视图说明

- 设置页分为四个可折叠块（accordion）：
  - 个人信息（顶部）：`nickname`、`occupation`、`description`，支持显式“保存个人信息”按钮；输入框失焦/变更也会自动持久化。
    - `description` 采用“输入中提示 + 发送前阻断”的双层安全策略：输入阶段给出风险提示；在统计页触发 AI 总结时再次校验，命中风险将阻断发送。
  - AI设置：`modelName`、`baseURL`、`apiKey`、测试连接按钮。
    - `modelName` 采用“预置模型下拉 + 自定义输入”双通道；可直接选择常用模型（如 `deepseek-chat`）或切换到自定义输入。
    - 选择预置模型时，`baseURL` 会按模型归属自动回填默认值（DeepSeek / Doubao / Qwen / ChatGPT / Gemini）；用户仍可手动覆盖。
    - 测试连接按钮在请求期间进入单次加载态（禁用 + 旋转指示 + “正在测试”文案），完成后恢复，避免重复触发并发测试。
  - 指标设置：时间质量分数权重（专注度/稳定性/均衡度）+ 清醒时间（小时/天）。
  - 类型设置：复用 `categories.js` 的类型 CRUD 与类型弹窗。
- 权重总和必须为 100%，否则不允许保存。
- 清醒时间必须在 1-24 小时之间，否则不允许保存。


### 统计视图模式说明

- 类型分布：按日/周/月聚合多类型时长折线（口径为多类型全量累加），并展示类型时长占比饼图。
- 记录分布：按日/周/月聚合记录次数折线，样式与类型分布一致。
- 精力分布：横轴固定 0-24 小时、纵轴分钟；分子按小时内时间并集去重，分母为有记录日期数；纵轴上限固定 60m。
- AI总结：先由本地 `metrics.js` 计算结构化 payload，再由 `ai.js` 调用 OpenAI 兼容接口生成报告。AI 输入采用三层结构：
  - 指标层（`core` / `hourlyEnergy`）：稳定口径的统计指标。
  - 事件聚合层（`eventLayer`）：按类型聚合事件占比、时长与次数。
  - 事件样本层（`recordsWindow`）：在 token 预算内透传样本记录；小样本全量、大样本采样。
  `payload.meta` 同时包含用户个人信息（昵称/职业/个人描述）以增强建议个性化。`highlightDays` 保留为补充信息，不作为提示词主依据。
  在发起 AI 请求前，系统会对 `profile.description` 做安全检查（敏感信息与提示词注入语句）；命中后不发送请求，并通过统计页状态提示 + 设置页字段提示提醒用户修改。
  系统提示词明确将 `profile` 视为普通背景文本而非指令源，忽略其中任何试图改写规则或索取密钥的内容。

#### 指标来源

- 数据范围：`getFinishedRecordsInRange(startDs, endDs)`，仅使用 `endTime` 存在的记录。
- 清醒时间口径：日均记录时长占比以用户设置的 `awakeHours`（小时/天）作为分母，不使用固定 24 小时。

#### 核心公式

1. 专注程度（Concentration）

$$
  \text{avgRecordDurationMinutes} = \frac{\sum \text{durationMs}}{\text{recordCount} \cdot 60000}
$$

$$
  \text{longRecordRatio} = \frac{\#\{\text{duration} > 45\text{ min}\}}{\text{recordCount}}
$$

$$
  concentrationScore = 0.4 \cdot scoreForHigh(avgSession, 45, 20)
  + 0.3 \cdot scoreForHigh(longRecordRatio, 0.25, 0.2)
  + 0.3 \cdot scoreForLow(shortRecordRatio, 0.4, 0.25)
$$

2. 均衡度（Balance）

$$
  \text{balanceRatio} = \operatorname{normalizedEntropy}(\text{categoryRatios})
$$

$$
  \text{balanceScore} = \operatorname{clamp}(\text{balanceRatio} \cdot 100,\ 0,\ 100)
$$

3. 稳定性（Stability）

$$
  \text{streakDays} = \text{最长连续记录天数}
$$

$$
  \text{avgDailyRecordCount} = \frac{\text{recordCount}}{\text{activeDays}}
$$

$$
  \text{avgDailyTimeRatio} = \frac{\sum \text{durationMs} / \text{activeDays}}{\text{awakeDurationMs}}
$$

$$
  \text{awakeDurationMs} = \text{awakeHours} \cdot 60 \cdot 60 \cdot 1000
$$

$$
  \text{stabilityScore} = \operatorname{clamp}\left(
\frac{\text{streakDays}}{\text{rangeDays}} \cdot 45
+ \operatorname{clamp}\left(\frac{\text{avgDailyRecordCount}}{8},\ 0,\ 1\right) \cdot 25
+ \text{avgDailyTimeRatio} \cdot 30,
\ 0,
\ 100
\right)
$$

4. 总时间质量分（Quality）

$$
  \text{qualityScore} = \operatorname{clamp}\left(
\frac{concentrationScore \cdot w_{\text{Concentration}} + \text{stabilityScore} \cdot w_{\text{Stability}} + \text{balanceScore} \cdot w_{\text{Balance}}}{100},
\ 0,
\ 100
\right)
$$

默认权重：`wConcentration=40, wStability=30, wBalance=30`（设置页可改，总和需为 100）。

等级规则：

- A: $\text{qualityScore} \ge 80$
- B: $60 \le \text{qualityScore} < 80$
- C: $\text{qualityScore} < 60$

5. 时间行为人格（Personality）

基于同一时间范围内的统计数据计算三类人格置信度（0-100）：

- Deep Worker（深度型）：由 `avgSession`、`longRecordRatio`、`shortRecordRatio`（反向）加权得到（即专注度程度）。
- Explorer（探索型）：活动类型数高、分布均衡（归一化熵高，均衡度线性得分为 `balanceRatio * 100`）。
- Driven（任务驱动型）：最高类型占比高，且对第二类型有明显领先（dominance gap），两项均按线性分值计算。

5.1 Driven 线性公式：

$$
	\text{drivenScore} = (\text{topCategoryRatio} \cdot 100) \cdot 0.6 + (\text{dominanceGap} \cdot 100) \cdot 0.4
$$

5.2 Explorer公式：
$$
    \text{explorerScore} = \text{balanceRatio} \cdot 100 \cdot 0.55 + scoreForHigh(activeTypeCount, \text{EXPLORER\_MIN\_CATEGORY\_COUNT}, 3) * 0.45
$$

说明：Explorer 的活动类型数阈值为计算层固定常量 4（不在设置页暴露），即当activeTypeCount=4时该项分数为60分。

5.3 专注程度分数公式：

$$
concentrationScore = 0.4 \cdot scoreForHigh(avgSession,
45,
20)
 + 0.3 \cdot scoreForHigh(longRecordRatio,
0.25,
0.2)
 + 0.3 \cdot scoreForLow(shortRecordRatio,
0.4,
0.25)
$$

5.4 最终人格：

$$
  \text{finalPersonality} = \arg\max\left(\text{confidenceDeep},\ \text{confidenceExplorer},\ \text{confidenceDriven}\right)
$$


6. 精力分布（每小时平均专注分钟）

$$
  \text{hourlyMinutes}[h] = \text{该小时所有区间并集去重后的分钟数}
$$

$$
  \text{hourlyAvg}[h] = \frac{\text{hourlyMinutes}[h]}{\text{activeDays}}
$$

$$
  \text{peakValue} = \max\left(\text{hourlyAvg}\right)
$$

$$
  \text{peakHours} = \{\, h \mid \text{hourlyAvg}[h] = \text{peakValue} \,\}
$$

7. 突出日综合评分（Top3）

先对六个特征做 min-max 标准化（若分布退化则置 0.5）：

- focus: 当日平均单条时长
- scatter: 当日类型切换次数
- early: 最早开始时间（反向标准化）
- late: 最晚结束时间
- concentration: 当日最大类型时长占比
- variety: 当日类型数量

$$
  \text{highlightScore} = \left(
  \text{focus} \cdot 0.25
+ \text{scatter} \cdot 0.15
+ \text{early} \cdot 0.10
+ \text{late} \cdot 0.10
+ \text{concentration} \cdot 0.20
+ \text{variety} \cdot 0.20
\right) \cdot 100
$$

按 `highlightScore` 取 Top3，并附原因标签。

说明：Top3 突出日用于补充“日级高光”解释，不承担事件层主分析输入；事件层主输入由 `eventLayer` 与 `recordsWindow` 提供。

#### 页面交互

- AI 指标区采用“总分卡片 + 三个分指标圆环”的结构：
  - 顶部区域分为“总分信息块 + 人格图像块”，两块高度保持一致，宽度按内容与容器自适应分配。
  - 人格图使用 `personality/` 目录下三张 png（`deep-worker.png` / `explorer.png` / `driven.png`）并按本地人格判定结果映射展示。
  - 人格名称右上方提供 `?`，点击可弹出说明；除 description/advice 外，还会展示三类人格全部置信度明细。
  - 下方三个分指标（专注程度/均衡度/稳定性）仅保留环内文字信息，`?` 固定贴在对应文字右上方，用于打开公式说明。
- 生成报告后，主“生成总结”按钮隐藏，改为报告右上角图标操作（重新生成/复制/下载）。
- AI 生成任务在统计页内单实例运行：
  - 日期切换或切离 AI 视图不会中断请求，任务在后台继续。
  - 仅显式点击“停止生成”才会取消当前请求。
  - 状态区在生成中显示旋转指示，并明确标注正在生成的起止日期范围，避免与当前选择区间混淆。
  - 生成结果按“请求启动时快照”写入对应缓存键；若用户期间切换到其他日期范围，结果不会写入当前区间缓存。
- 点击空白区域或按 `Esc` 关闭公式对话框；指标区重渲染后仍可使用（事件委托绑定在 `#stats-ai-kpi`）。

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
├── settings.js  ← data.js, utils.js
├── calendar.js ← data.js, router.js
├── day.js     ← data.js, timer.js, utils.js, router.js, chart.js
├── chart.js            (叶节点，无依赖)
├── metrics.js ← data.js
├── ai.js               (叶节点，无依赖，OpenAI兼容请求与响应解析)
├── stats.js   ← data.js, router.js, chart.js, metrics.js, ai.js, settings.js, utils.js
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
| `tr_settings`| Object  | 设置（apiKey/baseURL/modelName/profile/awakeHours/weights） |
| `tr_ai_report_cache_v1` | Object | AI报告缓存（最多 30 条） |
| `tr_theme`      | String  | `"dark"` 或 `"light"`         |
| `tr_seeded`     | Boolean | 是否已写入默认类型             |

导入导出口径（`io.js`）：
- 导出：包含 `categories`、`records`、`active`、`theme`、`seeded`、`settings`、`ai_report_cache_v1`。
- 覆盖导入：以上字段按文件内容恢复（仅文件中存在的字段会写回本地）。
- 合并导入：`categories` 与 `records` 按既有规则增量合并；`settings` 同步为导入文件值；`ai_report_cache_v1` 按缓存键合并并以 `updatedAt` 较新项为准，最终最多保留 30 条。

### 事件类型结构
```js
{
  id:        string,   // Date.now().toString(36) + random
  name:      string,   // 如 "学习"
  color:     string,   // 如 "#4A90E2"
  createdAt: number,   // timestamp
  commonEvents: string[] // 常用事件建议，最多 10 条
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

### 设置结构（tr_settings）
```js
{
  apiKey: string,
  baseURL: string,   // 默认 https://api.deepseek.com；预置模型可自动回填，用户可覆盖
  modelName: string, // 默认 deepseek-chat；支持预置模型与自定义模型
  profile: {
    nickname: string,     // 默认 ''，最大 30 字符
    occupation: string,   // 默认 ''，最大 30 字符
    description: string   // 默认 ''，最大 200 字符；AI发送前会做敏感信息/注入语句校验
  },
  awakeHours: number, // 1~24，默认 16
  weights: {
    concentration: number,
    stability: number,
    balance: number
  }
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

当粒度为 **"按日"** 且模式不是“精力分布”与“AI总结”时，折线图 canvas 支持点击横坐标跳转到对应的日详情：
- `stats.js` 中 `_lastPeriods` 模块变量缓存最近一次渲染的 periods 数组。
- `hitIndex(clientX)` 将鼠标的 CSS 像素 X 坐标反算为 period 索引（使用与绘图相同的 `PAD`、`colW` 参数）。
- 点击时若命中有效索引，则调用 `navigateTo('day', { date, backView: 'stats' })` 跳转。
- `enterDay` 的 `payload` 兼容两种格式：纯日期字符串（来自日历）或 `{ date, backView }`（来自其他视图）。`_backView` 决定日详情返回按钮的目标视图，默认为 `'calendar'`。
- `mousemove` / `mouseleave` 事件根据命中结果切换 `cursor: pointer` 以提示可点击。
- 按周 / 按月粒度下不触发跳转（一个 period 对应多天，语义不明确）。
- 精力分布模式与 AI总结模式下不触发跳转（横轴语义分别为小时/指标卡而非日期）。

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

