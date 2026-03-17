// ============================================================
// stats.js — Long-term statistics (type distribution + energy)
// ============================================================

import { getRecords, getCategories } from './data.js';
import { navigateTo } from './router.js';
import { drawPieChart } from './chart.js';

let _mode = 'type';         // 'type' | 'record' | 'energy'
let _granularity = 'day';   // 'day' | 'week' | 'month'
let _lastPeriods = [];      // 最近一次渲染的 periods，供点击跳转使用

// ── DOM refs ──────────────────────────────
const startInput      = () => document.getElementById('stats-start');
const endInput        = () => document.getElementById('stats-end');
const modeGroup       = () => document.getElementById('stats-mode-group');
const granGroup       = () => document.getElementById('stats-gran-group');
const lineCanvas      = () => document.getElementById('line-canvas');
const energyCanvas    = () => document.getElementById('energy-canvas');
const pieCanvas       = () => document.getElementById('stats-pie-canvas');
const statsEmpty      = () => document.getElementById('stats-empty');
const statsLegend     = () => document.getElementById('stats-legend');
const statsDayTip     = () => document.getElementById('stats-day-tip');
const statsEnergyPeak = () => document.getElementById('stats-energy-peak');
const statsPieBlock   = () => document.getElementById('stats-pie-block');
const statsPieLegend  = () => document.getElementById('stats-pie-legend');

function setHidden(el, hidden) {
  if (!el) return;
  el.classList.toggle('hidden', hidden);
}

function setCanvasVisible(canvas, visible) {
  if (!canvas) return;
  canvas.style.display = visible ? 'block' : 'none';
}

function syncPillState(groupEl, dataAttr, activeValue) {
  if (!groupEl) return;
  groupEl.querySelectorAll(`[${dataAttr}]`).forEach(btn => {
    const isActive = btn.getAttribute(dataAttr) === activeValue;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
  });
}

function syncControlVisibility() {
  setHidden(granGroup(), _mode === 'energy');
}

function syncDayTip() {
  const tip = statsDayTip();
  if (!tip) return;
  tip.classList.toggle('hidden', !(_mode !== 'energy' && _granularity === 'day'));
}

function syncControlState() {
  syncPillState(modeGroup(), 'data-mode', _mode);
  syncPillState(granGroup(), 'data-gran', _granularity);
  syncControlVisibility();
  syncDayTip();
}

// ── Date helpers ──────────────────────────
function toDateStr(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function parseDate(ds) {
  const [y, m, d] = ds.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function addDays(d, n) {
  const r = new Date(d);
  r.setDate(r.getDate() + n);
  return r;
}

function getMondayOf(d) {
  const r = new Date(d);
  const day = r.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  r.setDate(r.getDate() + diff);
  return r;
}

// ── Period building ────────────────────────
function buildPeriods(startDs, endDs, granularity) {
  const start = parseDate(startDs);
  const end = parseDate(endDs);
  const periods = [];

  if (granularity === 'day') {
    let cur = new Date(start);
    while (cur <= end) {
      const ds = toDateStr(cur);
      periods.push({ label: `${cur.getMonth() + 1}/${cur.getDate()}`, dates: [ds] });
      cur = addDays(cur, 1);
    }
  } else if (granularity === 'week') {
    let cur = getMondayOf(start);
    while (cur <= end) {
      const withinRange = [];
      for (let i = 0; i < 7; i++) {
        const d = addDays(cur, i);
        if (d >= start && d <= end) withinRange.push(toDateStr(d));
      }
      if (withinRange.length > 0) {
        const allWeek = [];
        for (let i = 0; i < 7; i++) allWeek.push(toDateStr(addDays(cur, i)));
        periods.push({ label: `${cur.getMonth() + 1}/${cur.getDate()}`, dates: allWeek });
      }
      cur = addDays(cur, 7);
    }
  } else if (granularity === 'month') {
    let y = start.getFullYear();
    let m = start.getMonth();
    const endY = end.getFullYear();
    const endM = end.getMonth();
    while (y < endY || (y === endY && m <= endM)) {
      const daysInMonth = new Date(y, m + 1, 0).getDate();
      const dates = [];
      for (let d = 1; d <= daysInMonth; d++) {
        dates.push(`${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
      }
      periods.push({ label: `${y}/${m + 1}`, dates });
      m++;
      if (m > 11) {
        m = 0;
        y++;
      }
    }
  }

  return periods;
}

// ── Data aggregation ──────────────────────
function getFinishedRecordsInRange(startDs, endDs) {
  return getRecords().filter(r => r.endTime && r.date >= startDs && r.date <= endDs);
}

function getDayStartTs(ds) {
  const d = parseDate(ds);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function getRangeBounds(startDs, endDs) {
  const startTs = getDayStartTs(startDs);
  const endExclusiveTs = getDayStartTs(endDs) + 24 * 60 * 60 * 1000;
  return { startTs, endExclusiveTs };
}

function buildSeries(periods, categories, records) {
  const byDate = {};
  records.forEach(r => {
    (byDate[r.date] = byDate[r.date] || []).push(r);
  });

  return categories.map(cat => {
    const values = periods.map(period => {
      let totalSec = 0;
      period.dates.forEach(ds => {
        (byDate[ds] || []).forEach(r => {
          const recCategoryIds = Array.isArray(r.categoryIds)
            ? r.categoryIds
            : (r.categoryId ? [r.categoryId] : []);
          if (recCategoryIds.includes(cat.id)) totalSec += (r.endTime - r.startTime) / 1000;
        });
      });
      return totalSec / 3600;
    });
    return { id: cat.id, name: cat.name, color: cat.color, values };
  });
}

function buildCategoryTotals(records, categories) {
  const map = {};

  records.forEach(r => {
    const recCategoryIds = Array.isArray(r.categoryIds)
      ? r.categoryIds
      : (r.categoryId ? [r.categoryId] : []);
    const sec = (r.endTime - r.startTime) / 1000;
    recCategoryIds.forEach(catId => {
      map[catId] = (map[catId] || 0) + sec;
    });
  });

  const totalSec = Object.values(map).reduce((sum, v) => sum + v, 0);
  const totals = Object.entries(map).map(([catId, sec]) => {
    const cat = categories.find(c => c.id === catId);
    return {
      catId,
      name: cat?.name || '未知',
      color: cat?.color || '#888888',
      sec,
      ratio: totalSec > 0 ? sec / totalSec : 0,
    };
  });

  totals.sort((a, b) => b.sec - a.sec);
  return { totals, totalSec };
}

function buildHourlyAverageMinutes(records, startDs, endDs) {
  const { startTs, endExclusiveTs } = getRangeBounds(startDs, endDs);
  const hourIntervals = Array.from({ length: 24 }, () => []);
  const activeDates = new Set();

  records.forEach(r => {
    const recordDayStart = getDayStartTs(r.date);
    const recordDayEndExclusive = recordDayStart + 24 * 60 * 60 * 1000;

    // 仅统计记录所属 date 当天内的时段，避免历史跨天未拆分数据污染次日小时。
    const segStart = Math.max(r.startTime, startTs, recordDayStart);
    const segEnd = Math.min(r.endTime, endExclusiveTs, recordDayEndExclusive);
    if (segEnd <= segStart) return;

    activeDates.add(r.date);

    let cursor = segStart;
    const end = segEnd;

    while (cursor < end) {
      const cur = new Date(cursor);
      const nextHour = new Date(
        cur.getFullYear(),
        cur.getMonth(),
        cur.getDate(),
        cur.getHours() + 1,
        0,
        0,
        0
      ).getTime();
      const bucketEnd = Math.min(end, nextHour);
      hourIntervals[cur.getHours()].push([cursor, bucketEnd]);
      cursor = bucketEnd;
    }
  });

  const totals = hourIntervals.map(calcMergedMinutes);

  const divisor = activeDates.size;
  const values = divisor > 0 ? totals.map(v => v / divisor) : totals;
  const peakValue = values.reduce((m, v) => Math.max(m, v), 0);
  const peakHours = values
    .map((v, hour) => ({ v, hour }))
    .filter(item => peakValue > 0 && Math.abs(item.v - peakValue) < 1e-6)
    .map(item => item.hour);

  return { values, divisor, peakValue, peakHours };
}

function calcMergedMinutes(intervals) {
  if (!Array.isArray(intervals) || intervals.length === 0) return 0;

  const sorted = intervals
    .map(([start, end]) => [Number(start), Number(end)])
    .filter(([start, end]) => Number.isFinite(start) && Number.isFinite(end) && end > start)
    .sort((a, b) => a[0] - b[0]);

  if (sorted.length === 0) return 0;

  let mergedStart = sorted[0][0];
  let mergedEnd = sorted[0][1];
  let totalMs = 0;

  for (let i = 1; i < sorted.length; i++) {
    const [start, end] = sorted[i];
    if (start <= mergedEnd) {
      mergedEnd = Math.max(mergedEnd, end);
      continue;
    }
    totalMs += (mergedEnd - mergedStart);
    mergedStart = start;
    mergedEnd = end;
  }

  totalMs += (mergedEnd - mergedStart);
  return totalMs / 60000;
}

function buildRecordCountSeries(periods, records) {
  const byDateCount = {};
  records.forEach(r => {
    byDateCount[r.date] = (byDateCount[r.date] || 0) + 1;
  });

  const values = periods.map(period => period.dates.reduce((sum, ds) => sum + (byDateCount[ds] || 0), 0));
  return [{
    id: 'record-count',
    name: '记录次数',
    color: '#F39C12',
    values,
  }];
}

// ── Line Chart Drawing ────────────────────
const PAD = { top: 20, right: 16, bottom: 72, left: 46 };
const ROW_HEIGHT = 240;

function drawLineChart(canvas, series, labels, options = {}) {
  const {
    valueUnit = 'hour',
    rotateXLabels = true,
    minColWidth = 36,
    maxCanvasWidth = 1400,
    fixedMax = null,
  } = options;

  const dpr = window.devicePixelRatio || 1;
  const logicalW = Math.max(
    canvas.parentElement?.clientWidth || 300,
    Math.min(maxCanvasWidth, labels.length * minColWidth + PAD.left + PAD.right)
  );
  const logicalH = ROW_HEIGHT;

  canvas.width = logicalW * dpr;
  canvas.height = logicalH * dpr;
  canvas.style.width = `${logicalW}px`;
  canvas.style.height = `${logicalH}px`;

  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const isDark = document.body.classList.contains('theme-dark');
  const gridColor = isDark ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.07)';
  const axisColor = isDark ? 'rgba(255,255,255,0.25)' : 'rgba(0,0,0,0.2)';
  const labelColor = isDark ? '#8888aa' : '#5a5a7a';

  ctx.clearRect(0, 0, logicalW, logicalH);

  const chartW = logicalW - PAD.left - PAD.right;
  const chartH = logicalH - PAD.top - PAD.bottom;
  const n = labels.length;
  if (n === 0) return;

  let maxVal = 0;
  series.forEach(s => s.values.forEach(v => {
    if (v > maxVal) maxVal = v;
  }));

  const nGridLines = 4;
  let effectiveMax = 1;
  if (Number.isFinite(fixedMax) && fixedMax > 0) {
    effectiveMax = fixedMax;
  } else {
    const interval = maxVal > 0 ? maxVal / nGridLines : 1;
    const magnitude = Math.pow(10, Math.floor(Math.log10(interval || 1)));
    const nice = [0.5, 1, 2, 3, 4, 5, 6, 10];
    let niceInterval = magnitude;
    for (const f of nice) {
      if (f * magnitude >= interval) {
        niceInterval = f * magnitude;
        break;
      }
    }
    const yMax = niceInterval * nGridLines;
    effectiveMax = yMax > 0 ? yMax : 1;
  }

  ctx.font = '11px -apple-system, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'right';

  for (let i = 0; i <= nGridLines; i++) {
    const val = (i / nGridLines) * effectiveMax;
    const y = PAD.top + chartH - (i / nGridLines) * chartH;

    ctx.strokeStyle = gridColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(PAD.left, y);
    ctx.lineTo(PAD.left + chartW, y);
    ctx.stroke();

    const txt = valueUnit === 'minute'
      ? `${Math.round(val)}m`
      : valueUnit === 'count'
        ? `${Math.round(val)}`
        : (effectiveMax <= 1
          ? `${Math.round(val * 60)}m`
          : (val % 1 === 0 ? `${val}h` : `${val.toFixed(1)}h`));
    ctx.fillStyle = labelColor;
    ctx.fillText(txt, PAD.left - 4, y);
  }

  ctx.strokeStyle = axisColor;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(PAD.left, PAD.top + chartH);
  ctx.lineTo(PAD.left + chartW, PAD.top + chartH);
  ctx.stroke();

  const colW = chartW / Math.max(n - 1, 1);
  const labelEvery = Math.max(1, Math.ceil((labels.length * 30) / chartW));
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.font = '10px -apple-system, sans-serif';
  ctx.fillStyle = labelColor;

  labels.forEach((lbl, i) => {
    if (i % labelEvery !== 0 && i !== labels.length - 1) return;
    const x = PAD.left + (n === 1 ? chartW / 2 : i * colW);

    if (!rotateXLabels) {
      ctx.fillText(lbl, x, PAD.top + chartH + 8);
      return;
    }

    ctx.save();
    ctx.translate(x, PAD.top + chartH + 15);
    ctx.rotate(-Math.PI / 4);
    ctx.fillText(lbl, 0, 0);
    ctx.restore();
  });

  series.forEach(s => {
    const hasData = s.values.some(v => v > 0);
    if (!hasData) return;

    const points = s.values.map((v, i) => ({
      x: PAD.left + (n === 1 ? chartW / 2 : i * colW),
      y: PAD.top + chartH - (v / effectiveMax) * chartH,
    }));

    ctx.strokeStyle = s.color;
    ctx.lineWidth = 2.5;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.stroke();

    points.forEach(p => {
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = s.color;
      ctx.fill();
      ctx.strokeStyle = isDark ? '#1a1a2e' : '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    });
  });
}

// ── Render helpers ───────────────────────
function showEmpty(message) {
  const empty = statsEmpty();
  if (!empty) return;
  empty.textContent = message;
  empty.classList.remove('hidden');
}

function hideEmpty() {
  const empty = statsEmpty();
  if (!empty) return;
  empty.classList.add('hidden');
}

function clearExtraSections() {
  const legend = statsLegend();
  const peak = statsEnergyPeak();
  const pieBlock = statsPieBlock();

  if (legend) legend.innerHTML = '';
  if (peak) {
    peak.textContent = '';
    peak.classList.add('hidden');
  }
  if (pieBlock) pieBlock.classList.add('hidden');
}

function renderTypeLegend(activeSeries, ratioByCategoryId = {}) {
  const legend = statsLegend();
  if (!legend) return;

  legend.innerHTML = '';
  activeSeries.forEach(s => {
    const totalH = s.values.reduce((a, b) => a + b, 0);
    const durTxt = totalH < 1
      ? `${Math.round(totalH * 60)} 分钟`
      : `${totalH.toFixed(1)} 小时`;
    const ratio = ratioByCategoryId[s.id] || 0;
    const ratioTxt = `${(ratio * 100).toFixed(1)}%`;
    const item = document.createElement('div');
    item.className = 'stats-legend-item';
    item.innerHTML = `
      <div style="display:flex;align-items:center;gap:0;position:relative;margin-right:10px">
        <div class="stats-legend-line" style="background:${s.color}"></div>
        <div class="stats-legend-dot" style="background:${s.color}"></div>
      </div>
      <span class="stats-legend-name">${escapeHtml(s.name)}</span>
      <span style="font-size:.82rem;color:var(--text-secondary)">${durTxt} · ${ratioTxt}</span>
    `;
    legend.appendChild(item);
  });
}

function renderPie(records, categories) {
  const block = statsPieBlock();
  const canvas = pieCanvas();
  const legend = statsPieLegend();
  if (!block || !canvas) return;

  if (legend) legend.innerHTML = '';

  block.classList.remove('hidden');
  const { totals, totalSec } = buildCategoryTotals(records, categories);
  if (totals.length === 0 || totalSec <= 0) {
    const dpr = window.devicePixelRatio || 1;
    const logicalSize = Math.min(240, Math.max(180, window.innerWidth - 120));
    canvas.width = logicalSize * dpr;
    canvas.height = logicalSize * dpr;
    canvas.style.width = `${logicalSize}px`;
    canvas.style.height = `${logicalSize}px`;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, logicalSize, logicalSize);
    return;
  }

  const dpr = window.devicePixelRatio || 1;
  const logicalSize = Math.min(240, Math.max(180, window.innerWidth - 120));
  canvas.width = logicalSize * dpr;
  canvas.height = logicalSize * dpr;
  canvas.style.width = `${logicalSize}px`;
  canvas.style.height = `${logicalSize}px`;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  try {
    drawPieChart(canvas, totals.map(item => ({
      label: item.name,
      value: item.sec,
      color: item.color,
    })), logicalSize);
  } catch (err) {
    const ctx2 = canvas.getContext('2d');
    ctx2.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx2.clearRect(0, 0, logicalSize, logicalSize);
    return;
  }
}

function renderTypeMode(startDs, endDs, categories, records) {
  const line = lineCanvas();
  const energy = energyCanvas();
  clearExtraSections();
  setCanvasVisible(energy, false);
  setCanvasVisible(line, false);
  syncControlVisibility();
  syncDayTip();

  if (!line) return;
  if (categories.length === 0) {
    showEmpty('暂无类型，请先在“类型”页创建类型');
    return;
  }

  const periods = buildPeriods(startDs, endDs, _granularity);
  _lastPeriods = periods;
  const labels = periods.map(p => p.label);
  const series = buildSeries(periods, categories, records);
  const categoryTotals = buildCategoryTotals(records, categories);
  const ratioByCategoryId = {};
  categoryTotals.totals.forEach(item => {
    ratioByCategoryId[item.catId] = item.ratio;
  });
  const activeSeries = series.filter(s => s.values.some(v => v > 0));

  if (activeSeries.length === 0) {
    showEmpty('该时间段内没有记录');
    return;
  }

  hideEmpty();
  setCanvasVisible(line, true);
  drawLineChart(line, activeSeries, labels, {
    valueUnit: 'hour',
    rotateXLabels: true,
    minColWidth: 36,
    maxCanvasWidth: 1400,
  });
  renderTypeLegend(activeSeries, ratioByCategoryId);
  renderPie(records, categories);
}

function renderRecordLegend(totalCount, maxCount) {
  const legend = statsLegend();
  if (!legend) return;
  legend.innerHTML = `
    <div class="stats-legend-item">
      <div style="display:flex;align-items:center;gap:0;position:relative;margin-right:10px">
        <div class="stats-legend-line" style="background:#F39C12"></div>
        <div class="stats-legend-dot" style="background:#F39C12"></div>
      </div>
      <span class="stats-legend-name">记录次数</span>
      <span style="font-size:.82rem;color:var(--text-secondary)">共 ${totalCount} 次 · 峰值 ${maxCount} 次</span>
    </div>
  `;
}

function renderRecordMode(startDs, endDs, records) {
  const line = lineCanvas();
  const energy = energyCanvas();
  clearExtraSections();
  setCanvasVisible(energy, false);
  setCanvasVisible(line, false);
  syncControlVisibility();
  syncDayTip();
  setHidden(statsPieBlock(), true);

  if (!line) return;

  const periods = buildPeriods(startDs, endDs, _granularity);
  _lastPeriods = periods;
  const labels = periods.map(p => p.label);
  const series = buildRecordCountSeries(periods, records);
  const hasData = series[0].values.some(v => v > 0);

  if (!hasData) {
    showEmpty('该时间段内没有记录');
    return;
  }

  hideEmpty();
  setCanvasVisible(line, true);
  drawLineChart(line, series, labels, {
    valueUnit: 'count',
    rotateXLabels: true,
    minColWidth: 36,
    maxCanvasWidth: 1400,
  });

  const totalCount = series[0].values.reduce((a, b) => a + b, 0);
  const maxCount = series[0].values.reduce((m, v) => Math.max(m, v), 0);
  renderRecordLegend(totalCount, maxCount);
}

function renderEnergyLegend(divisor) {
  const legend = statsLegend();
  if (!legend) return;
  legend.innerHTML = `
    <div class="stats-legend-item">
      <div class="stats-legend-line" style="background:#2E9D75"></div>
      <span class="stats-legend-name">每小时平均专注分钟</span>
      <span style="font-size:.82rem;color:var(--text-secondary)">已记录天数：${divisor} 天</span>
    </div>
  `;
}

function formatPeakHours(hours) {
  return hours
    .map(h => `${String(h).padStart(2, '0')}:00-${String((h + 1) % 24).padStart(2, '0')}:00`)
    .join('、');
}

function renderEnergyMode(records, startDs, endDs) {
  const line = lineCanvas();
  const energy = energyCanvas();
  const peak = statsEnergyPeak();
  clearExtraSections();
  setHidden(granGroup(), true);
  setHidden(statsDayTip(), true);
  setHidden(statsPieBlock(), true);
  setCanvasVisible(line, false);
  setCanvasVisible(energy, false);
  _lastPeriods = [];

  if (!energy) return;

  const result = buildHourlyAverageMinutes(records, startDs, endDs);
  if (result.divisor === 0) {
    showEmpty('该时间段内没有记录');
    return;
  }

  hideEmpty();
  setCanvasVisible(energy, true);

  const labels = Array.from({ length: 25 }, (_, i) => `${i}`);
  const extendedValues = [...result.values, result.values[result.values.length - 1] || 0];
  const series = [{
    id: 'energy',
    name: '精力分布',
    color: '#2E9D75',
    values: extendedValues,
  }];

  drawLineChart(energy, series, labels, {
    valueUnit: 'minute',
    rotateXLabels: false,
    minColWidth: 28,
    maxCanvasWidth: 980,
    fixedMax: 60,
  });

  renderEnergyLegend(result.divisor);

  if (peak) {
    peak.classList.remove('hidden');
    if (result.peakHours.length === 0) {
      peak.textContent = '最高精力时段：暂无（平均值均为 0 分钟）';
    } else {
      peak.textContent = `最高精力时段：${formatPeakHours(result.peakHours)}（平均 ${result.peakValue.toFixed(1)} 分钟）`;
    }
  }
}

// ── Render ────────────────────────────────
function render() {
  syncControlState();

  const startDs = startInput()?.value;
  const endDs = endInput()?.value;
  const line = lineCanvas();
  const energy = energyCanvas();

  clearExtraSections();
  setCanvasVisible(line, false);
  setCanvasVisible(energy, false);

  if (!startDs || !endDs || startDs > endDs) {
    showEmpty('选择日期范围以查看统计');
    return;
  }

  const records = getFinishedRecordsInRange(startDs, endDs);

  if (_mode === 'type') {
    const categories = getCategories();
    renderTypeMode(startDs, endDs, categories, records);
    return;
  }

  if (_mode === 'record') {
    renderRecordMode(startDs, endDs, records);
    return;
  }

  renderEnergyMode(records, startDs, endDs);
}

// ── Init ──────────────────────────────────
export function initStats() {
  startInput()?.addEventListener('change', render);
  endInput()?.addEventListener('change', render);

  modeGroup()?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-mode]');
    if (!btn) return;
    const next = btn.getAttribute('data-mode');
    if (!next || next === _mode) return;
    _mode = next;
    render();
  });

  granGroup()?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-gran]');
    if (!btn) return;
    const next = btn.getAttribute('data-gran');
    if (!next || next === _granularity) return;
    _granularity = next;
    render();
  });

  let resizeTimer;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(render, 200);
  });

  const canvas = lineCanvas();
  if (!canvas) return;

  function hitIndex(clientX) {
    if (_mode === 'energy' || _granularity !== 'day' || _lastPeriods.length === 0) return -1;
    const rect = canvas.getBoundingClientRect();
    const clickX = clientX - rect.left;
    const logicalW = parseFloat(canvas.style.width) || canvas.offsetWidth;
    const chartW = logicalW - PAD.left - PAD.right;
    const n = _lastPeriods.length;
    if (clickX < PAD.left - 10 || clickX > PAD.left + chartW + 10) return -1;
    if (n === 1) return 0;
    const colW = chartW / (n - 1);
    const idx = Math.round((clickX - PAD.left) / colW);
    return Math.max(0, Math.min(n - 1, idx));
  }

  canvas.addEventListener('click', (e) => {
    const idx = hitIndex(e.clientX);
    if (idx === -1) return;
    const period = _lastPeriods[idx];
    if (period?.dates?.[0]) navigateTo('day', { date: period.dates[0], backView: 'stats' });
  });

  canvas.addEventListener('mousemove', (e) => {
    canvas.style.cursor = hitIndex(e.clientX) !== -1 ? 'pointer' : '';
  });

  canvas.addEventListener('mouseleave', () => {
    canvas.style.cursor = '';
  });
}

export function enterStats() {
  const today = new Date();
  const past30 = addDays(today, -29);

  const si = startInput();
  const ei = endInput();
  if (si && !si.value) si.value = toDateStr(past30);
  if (ei && !ei.value) ei.value = toDateStr(today);

  const modeBtn = modeGroup()?.querySelector('.stats-pill.active[data-mode]');
  const granBtn = granGroup()?.querySelector('.stats-pill.active[data-gran]');
  _mode = modeBtn?.getAttribute('data-mode') || _mode;
  _granularity = granBtn?.getAttribute('data-gran') || _granularity;

  syncControlState();
  requestAnimationFrame(() => requestAnimationFrame(render));
}

// ── Utility ───────────────────────────────
function formatDuration(sec) {
  if (!Number.isFinite(sec) || sec <= 0) return '0 分钟';
  const totalMin = Math.round(sec / 60);
  if (totalMin < 60) return `${totalMin} 分钟`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return m > 0 ? `${h} 小时 ${m} 分钟` : `${h} 小时`;
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
