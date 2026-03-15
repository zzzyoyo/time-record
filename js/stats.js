// ============================================================
// stats.js — Long-term trend line chart
// ============================================================

import { getRecords, getCategories } from './data.js';
import { navigateTo } from './router.js';

let _granularity = 'day'; // 'day' | 'week' | 'month'
let _lastPeriods = [];    // 最近一次渲染的 periods，供点击跳转使用

// ── DOM refs ──────────────────────────────
const startInput  = () => document.getElementById('stats-start');
const endInput    = () => document.getElementById('stats-end');
const granSelect  = () => document.getElementById('stats-gran');
const lineCanvas  = () => document.getElementById('line-canvas');
const statsEmpty  = () => document.getElementById('stats-empty');
const statsLegend = () => document.getElementById('stats-legend');
const statsDayTip = () => document.getElementById('stats-day-tip');

function syncDayTip() {
  const tip = statsDayTip();
  if (!tip) return;
  tip.classList.toggle('hidden', _granularity !== 'day');
}

// ── Date helpers ──────────────────────────
function toDateStr(d) {
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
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
  const diff = (day === 0) ? -6 : 1 - day;
  r.setDate(r.getDate() + diff);
  return r;
}

// ── Period building ────────────────────────
function buildPeriods(startDs, endDs) {
  const start = parseDate(startDs);
  const end   = parseDate(endDs);
  const periods = [];

  if (_granularity === 'day') {
    let cur = new Date(start);
    while (cur <= end) {
      const ds = toDateStr(cur);
      periods.push({ label: `${cur.getMonth()+1}/${cur.getDate()}`, dates: [ds] });
      cur = addDays(cur, 1);
    }

  } else if (_granularity === 'week') {
    let cur = getMondayOf(start);
    while (cur <= end) {
      const weekDates = [];
      for (let i = 0; i < 7; i++) {
        const d = addDays(cur, i);
        if (d >= start && d <= end) weekDates.push(toDateStr(d));
      }
      if (weekDates.length > 0) {
        const allWeek = [];
        for (let i = 0; i < 7; i++) allWeek.push(toDateStr(addDays(cur, i)));
        periods.push({ label: `${cur.getMonth()+1}/${cur.getDate()}`, dates: allWeek });
      }
      cur = addDays(cur, 7);
    }

  } else if (_granularity === 'month') {
    let y = start.getFullYear();
    let m = start.getMonth();
    const endY = end.getFullYear();
    const endM = end.getMonth();
    while (y < endY || (y === endY && m <= endM)) {
      const daysInMonth = new Date(y, m + 1, 0).getDate();
      const dates = [];
      for (let d = 1; d <= daysInMonth; d++) {
        dates.push(`${y}-${String(m+1).padStart(2,'0')}-${String(d).padStart(2,'0')}`);
      }
      periods.push({ label: `${y}/${m+1}`, dates });
      m++;
      if (m > 11) { m = 0; y++; }
    }
  }

  return periods;
}

// ── Data aggregation ──────────────────────
function buildSeries(periods, categories) {
  const allRecords = getRecords();
  const byDate = {};
  allRecords.filter(r => r.endTime).forEach(r => {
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
      return totalSec / 3600; // hours
    });
    return { id: cat.id, name: cat.name, color: cat.color, values };
  });
}

// ── Line Chart Drawing ────────────────────
const PAD = { top: 20, right: 16, bottom: 72, left: 46 };
const ROW_HEIGHT = 240;
const MIN_COL_W  = 36;
const MAX_CANVAS_W = 1400;

function drawLineChart(canvas, series, labels) {
  const dpr  = window.devicePixelRatio || 1;
  const logicalW = Math.max(
    canvas.parentElement.clientWidth || 300,
    Math.min(MAX_CANVAS_W, labels.length * MIN_COL_W + PAD.left + PAD.right)
  );
  const logicalH = ROW_HEIGHT;

  canvas.width  = logicalW * dpr;
  canvas.height = logicalH * dpr;
  canvas.style.width  = `${logicalW}px`;
  canvas.style.height = `${logicalH}px`;

  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const isDark = document.body.classList.contains('theme-dark');
  const gridColor  = isDark ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.07)';
  const axisColor  = isDark ? 'rgba(255,255,255,0.25)' : 'rgba(0,0,0,0.2)';
  const labelColor = isDark ? '#8888aa' : '#5a5a7a';

  ctx.clearRect(0, 0, logicalW, logicalH);

  const chartW = logicalW - PAD.left - PAD.right;
  const chartH = logicalH - PAD.top  - PAD.bottom;
  const n      = labels.length;
  if (n === 0) return;

  // Find max value and nice interval
  let maxVal = 0;
  series.forEach(s => s.values.forEach(v => { if (v > maxVal) maxVal = v; }));

  const nGridLines = 4;
  let interval = maxVal > 0 ? maxVal / nGridLines : 1;
  const magnitude = Math.pow(10, Math.floor(Math.log10(interval || 1)));
  const nice = [0.5, 1, 2, 3, 4, 5, 6, 10];
  let niceInterval = magnitude;
  for (const f of nice) {
    if (f * magnitude >= interval) { niceInterval = f * magnitude; break; }
  }
  const yMax = niceInterval * nGridLines;
  const effectiveMax = yMax > 0 ? yMax : 1;

  // Grid + Y labels
  ctx.font = `11px -apple-system, sans-serif`;
  ctx.textBaseline = 'middle';
  ctx.textAlign    = 'right';

  for (let i = 0; i <= nGridLines; i++) {
    const val = (i / nGridLines) * effectiveMax;
    const y   = PAD.top + chartH - (i / nGridLines) * chartH;

    ctx.strokeStyle = gridColor;
    ctx.lineWidth   = 1;
    ctx.beginPath();
    ctx.moveTo(PAD.left, y);
    ctx.lineTo(PAD.left + chartW, y);
    ctx.stroke();

    let txt;
    if (effectiveMax <= 1) {
      txt = `${Math.round(val * 60)}m`;
    } else {
      txt = val % 1 === 0 ? `${val}h` : `${val.toFixed(1)}h`;
    }
    ctx.fillStyle = labelColor;
    ctx.fillText(txt, PAD.left - 4, y);
  }

  // X axis
  ctx.strokeStyle = axisColor;
  ctx.lineWidth   = 1;
  ctx.beginPath();
  ctx.moveTo(PAD.left, PAD.top + chartH);
  ctx.lineTo(PAD.left + chartW, PAD.top + chartH);
  ctx.stroke();

  // X labels
  const colW = chartW / Math.max(n - 1, 1);
  const labelEvery = Math.ceil((labels.length * 32) / chartW);
  ctx.textAlign    = 'center';
  ctx.textBaseline = 'top';
  ctx.font         = `10px -apple-system, sans-serif`;
  ctx.fillStyle    = labelColor;

  labels.forEach((lbl, i) => {
    if (i % labelEvery !== 0 && i !== labels.length - 1) return;
    const x = PAD.left + (n === 1 ? chartW / 2 : i * colW);
    ctx.save();
    ctx.translate(x, PAD.top + chartH + 15);
    ctx.rotate(-Math.PI / 4);
    ctx.fillText(lbl, 0, 0);
    ctx.restore();
  });

  // Lines + dots
  series.forEach(s => {
    const hasData = s.values.some(v => v > 0);
    if (!hasData) return;

    const points = s.values.map((v, i) => ({
      x: PAD.left + (n === 1 ? chartW / 2 : i * colW),
      y: PAD.top + chartH - (v / effectiveMax) * chartH,
    }));

    ctx.strokeStyle = s.color;
    ctx.lineWidth   = 2.5;
    ctx.lineJoin    = 'round';
    ctx.lineCap     = 'round';
    ctx.beginPath();
    points.forEach((p, i) => i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y));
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

// ── Render ────────────────────────────────
function render() {
  syncDayTip();

  const startDs = startInput()?.value;
  const endDs   = endInput()?.value;
  const canvas  = lineCanvas();
  const empty   = statsEmpty();
  const legend  = statsLegend();

  if (!startDs || !endDs || startDs > endDs || !canvas) {
    if (empty)  empty.classList.remove('hidden');
    if (canvas) canvas.style.display = 'none';
    if (legend) legend.innerHTML = '';
    return;
  }

  const categories = getCategories();
  if (categories.length === 0) {
    if (empty)  empty.classList.remove('hidden');
    if (canvas) canvas.style.display = 'none';
    return;
  }

  const periods = buildPeriods(startDs, endDs);
  _lastPeriods = periods; // 保存供点击跳转使用
  const series  = buildSeries(periods, categories);
  const activeSeries = series.filter(s => s.values.some(v => v > 0));
  const labels  = periods.map(p => p.label);

  if (activeSeries.length === 0) {
    if (empty)  empty.classList.remove('hidden');
    if (canvas) canvas.style.display = 'none';
    if (legend) legend.innerHTML = '<p style="color:var(--text-muted);font-size:.85rem;text-align:center;padding:8px 0">该时间段内没有记录</p>';
    return;
  }

  if (empty)  empty.classList.add('hidden');
  if (canvas) canvas.style.display = 'block';

  drawLineChart(canvas, activeSeries, labels);

  if (legend) {
    legend.innerHTML = '';
    activeSeries.forEach(s => {
      const totalH = s.values.reduce((a, b) => a + b, 0);
      const durTxt = totalH < 1
        ? `${Math.round(totalH * 60)} 分钟`
        : `${totalH.toFixed(1)} 小时`;
      const item = document.createElement('div');
      item.className = 'stats-legend-item';
      item.innerHTML = `
        <div style="display:flex;align-items:center;gap:0;position:relative;margin-right:10px">
          <div class="stats-legend-line" style="background:${s.color}"></div>
          <div class="stats-legend-dot"  style="background:${s.color}"></div>
        </div>
        <span class="stats-legend-name">${escapeHtml(s.name)}</span>
        <span style="font-size:.82rem;color:var(--text-secondary)">${durTxt}</span>
      `;
      legend.appendChild(item);
    });
  }
}

// ── Init ──────────────────────────────────
export function initStats() {
  startInput()?.addEventListener('change', render);
  endInput()?.addEventListener('change', render);
  granSelect()?.addEventListener('change', () => {
    _granularity = granSelect()?.value || 'day';
    render();
  });

  let _resizeTimer;
  window.addEventListener('resize', () => {
    clearTimeout(_resizeTimer);
    _resizeTimer = setTimeout(render, 200);
  });

  // ── Day-granularity: click X-axis label to jump to view-day ──
  const canvas = lineCanvas();
  if (!canvas) return;

  /**
   * 将画布上的 CSS 像素 x 坐标反算为 period 索引。
   * 返回 -1 表示点击位置不在有效数据区。
   */
  function hitIndex(clientX) {
    if (_granularity !== 'day' || _lastPeriods.length === 0) return -1;
    const rect    = canvas.getBoundingClientRect();
    const clickX  = clientX - rect.left;
    const logicalW = parseFloat(canvas.style.width) || canvas.offsetWidth;
    const chartW  = logicalW - PAD.left - PAD.right;
    const n       = _lastPeriods.length;
    if (clickX < PAD.left - 10 || clickX > PAD.left + chartW + 10) return -1;
    if (n === 1) return 0;
    const colW = chartW / (n - 1);
    const idx  = Math.round((clickX - PAD.left) / colW);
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
  const today  = new Date();
  const past30 = addDays(today, -29);

  const si = startInput();
  const ei = endInput();
  if (si && !si.value) si.value = toDateStr(past30);
  if (ei && !ei.value) ei.value = toDateStr(today);
  _granularity = granSelect()?.value || _granularity;
  syncDayTip();

  // Defer two frames so view is visible and canvas has real clientWidth
  requestAnimationFrame(() => requestAnimationFrame(render));
}

// ── Utility ───────────────────────────────
function escapeHtml(str) {
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
