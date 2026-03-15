## 模块行为与规则

### data.js（记录写入与更新 API）

- `createRecord({ categoryIds, detail, startTime })`：创建进行中记录（`endTime = null`，供首页计时流程使用）。
- `finishRecord(id, endTime)`：结束进行中记录；若跨天会按自然日拆分为多条完成记录。
- `createFinishedRecord({ categoryIds, detail, startTime, endTime, dateScope })`：一次性创建已完成记录（供日详情页手动新增使用）。
- `updateRecord(id, { categoryIds, detail, startTime, endTime, dateScope })`：更新记录字段（供日详情页编辑使用）。

`dateScope` 用于约束写入时间必须在指定日期内；当前由日详情页传入“当前查看日期”。

---

### storage.js（localStorage 封装）

- `storageGet(key, defaultValue?)`：读取 `tr_` 前缀下的键，不存在时返回默认值。
- `storageSet(key, value)`：JSON 序列化后写入 `localStorage`，统一加上 `tr_` 前缀。
- `storageRemove(key)`：删除指定键对应的数据。

---

### utils.js（通用工具）

- `showToast(msg, durationMs?)`：右下角弹出短暂提示，默认 2 秒消失。
- `escapeHtml(str)`：对字符串做 HTML 转义，用于避免 XSS。

---

### router.js（视图切换）

- `onViewEnter(viewId, fn)`：注册进入某个视图时的回调。
- `navigateTo(viewId, payload?)`：切换可见视图，并触发对应回调。
- `getCurrentView()`：返回当前激活视图 ID。
- `initRouter()`：绑定底部导航栏点击事件。

---

### timer.js（计时器与进行中事件）

- `getActiveEvent()`：读取当前进行中的事件（若无则返回 `null`）。
- `startEvent(categoryIds, detail, onTick, onStop)`：开始一条新的进行中事件，并每秒回调 `onTick`。
- `stopEvent()`：结束当前进行中事件，写入完成记录，并调用 `onStop`。
- `resumeIfActive(onTick, onStop)`：页面刷新后恢复进行中事件的计时。
- `formatElapsed(seconds)`：将秒数格式化为 `HH:MM:SS` 字符串。
- `formatDuration(ms)`：将毫秒时长格式化为“X 小时 Y 分”或“X 分钟”。

---

### 日详情页（view-day / day.js）

### 编辑/新增规则
- 新增入口位于日详情页头部（`＋` 按钮），复用记录弹窗。
- 记录弹窗包含：类型（多选）、开始时间、结束时间、详情。
- 前端提交校验：
  - 至少选择一个类型
  - 开始/结束时间必填
  - 结束时间必须晚于开始时间
  - 时间必须落在当前查看日期内
- 默认新增时间段：当前整点到下一小时（23 点时默认 `23:00-23:59`）。

### 多类型统计规则（本页）
- 时间轴：同一事件在一个长方形内从左到右依次展示多个类型颜色。
- 饼图：一个事件的时长会累加到它的所有类型上，因此总和可能超过 24 小时。

---

### 统计页（view-stats / stats.js）

### 多类型统计规则（本页）
- 折线图与日详情饼图口径一致：每天各类型数据按“多类型全量累加”计算。

---

### home.js（首页 / view-home）

- `renderTodayRecords()`：渲染今日最近的若干条完成记录。
- `initHome()`：绑定首页上的开始/结束计时按钮与类型选择交互。
- `enterHome()`：进入首页视图时，根据是否有进行中事件切换“空闲/进行中”状态，并刷新今日记录列表。

---

### categories.js（类型管理 / view-categories）

- `initCategories()`：绑定“新增类型”弹窗、编辑、删除等交互。
- `enterCategories()`：进入类型视图时渲染类型列表。

---

### calendar.js（日历 / view-calendar）

- `initCalendar()`：初始化日历导航按钮与月份切换逻辑。
- `enterCalendar()`：进入日历视图时，根据 records 渲染每一天的彩色圆点，并支持点击跳转日详情页。

---

### day.js（日详情 / view-day）

- `initDay()`：绑定返回按钮、标签切换、“新增事件”按钮与记录弹窗的保存/取消逻辑。
- `enterDay(payload)`：根据传入日期渲染某天的时间轴和饼图，并记录返回来源视图（calendar 或 stats）。

---

### chart.js（饼图绘制）

- `drawPieChart(canvas, slices, logicalSize)`：在指定 canvas 上按给定数据绘制甜甜圈饼图，支持深浅色主题。

---

### stats.js（统计 / view-stats）

- `initStats()`：绑定统计视图的日期范围选择与粒度（按日/周/月）切换交互。
- `enterStats()`：根据当前配置的日期范围和粒度拉取 records 数据并绘制折线图，同时支持按日点击跳转日详情页。

---

### io.js（导入 / 导出）

- `exportData()`：将当前所有本地数据（categories、records、active、theme 等）导出为 JSON 文件下载。
- `importData(file)`：从用户选择的 JSON 文件中读取数据并覆盖本地存储。
- `initIO()`：绑定首页头部的“导入/导出”按钮和隐藏文件输入框。

---