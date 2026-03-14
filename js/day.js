// ============================================================
// day.js — Day detail view: timeline + pie chart
// ============================================================

import { getRecords, getCategories, updateRecord, deleteRecord } from './data.js';
import { formatDuration } from './timer.js';
import { escapeHtml, showToast } from './utils.js';
import { navigateTo } from './router.js';
import { drawPieChart } from './chart.js';

let _currentDate = null;
let _editingRecordId = null;
let _backView = 'calendar'; // 返回时导航到哪个视图

// ── DOM refs ──────────────────────────────
const dayTitle   = () => document.getElementById('day-title');
const tabTimeline = () => document.getElementById('tab-timeline');
const tabPie     = () => document.getElementById('tab-pie');
const tlContainer = () => document.getElementById('timeline-container');
const pieCanvas  = () => document.getElementById('pie-canvas');
const pieLegend  = () => document.getElementById('pie-legend');
const pieEmpty   = () => document.getElementById('pie-empty');
const editModal  = () => document.getElementById('record-edit-modal');
const editCategory = () => document.getElementById('record-edit-category');
const editDetail = () => document.getElementById('record-edit-detail');

// ── Helpers ───────────────────────────────────
function formatDateTitle(ds) {
  const [y, m, d] = ds.split('-').map(Number);
  const date = new Date(y, m-1, d);
  const days = ['日','一','二','三','四','五','六'];
  return `${m}月${d}日 周${days[date.getDay()]}`;
}

function formatHHMM(ts) {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;
}

function closeEditModal() {
  _editingRecordId = null;
  const modal = editModal();
  if (modal) modal.classList.add('hidden');
}

function openEditModal(record, categories) {
  const modal = editModal();
  const catSel = editCategory();
  const detailInput = editDetail();
  if (!modal || !catSel || !detailInput) return;

  _editingRecordId = record.id;
  catSel.innerHTML = '';

  const recordCategoryIds = Array.isArray(record.categoryIds)
    ? record.categoryIds
    : (record.categoryId ? [record.categoryId] : []);

  categories.forEach(cat => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'edit-cat-btn' + (recordCategoryIds.includes(cat.id) ? ' selected' : '');
    btn.dataset.id = cat.id;
    btn.style.setProperty('--cat-color', cat.color);
    btn.innerHTML = `<span class="dot"></span><span class="cat-label">${escapeHtml(cat.name)}</span>`;
    btn.addEventListener('click', () => btn.classList.toggle('selected'));
    catSel.appendChild(btn);
  });

  detailInput.value = record.detail || '';
  modal.classList.remove('hidden');
}

function refreshCurrentDay() {
  if (!_currentDate) return;
  const records = getRecords(_currentDate);
  const categories = getCategories();
  renderTimeline(records, categories);
  renderPie(records, categories);
}

// ── Timeline ──────────────────────────────
function renderTimeline(records, categories) {
  const container = tlContainer();
  if (!container) return;
  container.innerHTML = '';

  // Build axis + grid
  const axis = document.createElement('div');
  axis.className = 'tl-axis';

  const grid = document.createElement('div');
  grid.className = 'tl-grid';

  const TOTAL_PX = 1200; // height for 24 hours
  const PX_PER_HOUR = TOTAL_PX / 24;

  // Hour labels & grid lines
  for (let h = 0; h <= 24; h++) {
    const top = h * PX_PER_HOUR;

    // Label
    const label = document.createElement('div');
    label.className = 'tl-hour-label';
    label.style.top = `${top}px`;
    label.textContent = h === 24 ? '' : `${String(h).padStart(2,'0')}:00`;
    axis.appendChild(label);

    // Grid line
    if (h < 24) {
      const line = document.createElement('div');
      line.className = 'tl-grid-line';
      line.style.top = `${top}px`;
      grid.appendChild(line);
    }
  }

  // Place events
  const [y, m, d] = _currentDate.split('-').map(Number);
  const dayStart = new Date(y, m-1, d, 0, 0, 0).getTime();
  const dayEnd   = dayStart + 86400000;

  const finishedRecords = records.filter(r => r.endTime);

  finishedRecords.forEach(rec => {
    const recCategoryIds = Array.isArray(rec.categoryIds)
      ? rec.categoryIds
      : (rec.categoryId ? [rec.categoryId] : []);
    const recCats = recCategoryIds
      .map(catId => categories.find(c => c.id === catId))
      .filter(Boolean);
    const colors = recCats.length > 0 ? recCats.map(c => c.color) : ['#888'];
    const catName = recCats.length > 0 ? recCats.map(c => c.name).join(' / ') : '未知';
    const segmentedBg = colors.length === 1
      ? colors[0]
      : `linear-gradient(90deg, ${colors.map((color, idx) => {
          const start = (idx / colors.length) * 100;
          const end = ((idx + 1) / colors.length) * 100;
          return `${color} ${start}%, ${color} ${end}%`;
        }).join(', ')})`;

    const start = Math.max(rec.startTime, dayStart);
    const end   = Math.min(rec.endTime, dayEnd);

    const topFrac  = (start - dayStart) / 86400000;
    const heightFrac = (end - start) / 86400000;

    const topPx    = topFrac * TOTAL_PX;
    const heightPx = Math.max(heightFrac * TOTAL_PX, 22);

    const ev = document.createElement('div');
    ev.className = 'tl-event';
    ev.style.top    = `${topPx}px`;
    ev.style.height = `${heightPx}px`;
    ev.style.background = segmentedBg;
    ev.style.opacity = '0.92';

    const dur = formatDuration(rec.endTime - rec.startTime);
    ev.innerHTML = `
      <div class="tl-event-name">${escapeHtml(catName)}</div>
      ${rec.detail ? `<div class="tl-event-detail">${escapeHtml(rec.detail)}</div>` : ''}
      <div class="tl-event-dur">${formatHHMM(rec.startTime)}–${formatHHMM(rec.endTime)} · ${dur}</div>
      <div class="tl-action-wrap">
        <button class="tl-action-btn tl-edit-btn" aria-label="编辑记录" title="编辑记录">✎</button>
        <button class="tl-action-btn tl-del-btn" aria-label="删除记录" title="删除记录">✕</button>
      </div>
    `;

    ev.querySelector('.tl-edit-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      openEditModal(rec, categories);
    });

    ev.querySelector('.tl-del-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!confirm('删除这条记录？')) return;
      deleteRecord(rec.id);
      refreshCurrentDay();
      showToast('已删除记录');
    });

    grid.appendChild(ev);
  });

  container.appendChild(axis);
  container.appendChild(grid);

  // Scroll to first event or current hour
  const hour = finishedRecords.length > 0
    ? new Date(Math.min(...finishedRecords.map(r => r.startTime))).getHours()
    : new Date().getHours();
  const scrollTarget = Math.max(0, hour - 1) * PX_PER_HOUR;
  setTimeout(() => {
    const card = container.closest('.view');
    if (card) card.scrollTop = scrollTarget;
  }, 80);
}

// ── Pie chart ─────────────────────────────
function renderPie(records, categories) {
  const canvas = pieCanvas();
  const legend = pieLegend();
  const empty  = pieEmpty();
  if (!canvas || !legend) return;

  legend.innerHTML = '';
  // canvas will be cleared inside drawPieChart

  const finished = records.filter(r => r.endTime);

  if (finished.length === 0) {
    if (empty) empty.classList.remove('hidden');
    canvas.style.display = 'none';
    return;
  }

  if (empty) empty.classList.add('hidden');
  canvas.style.display = '';

  // Aggregate by category (each event contributes to all its categories)
  const map = {};
  finished.forEach(rec => {
    const dur = rec.endTime - rec.startTime;
    const recCategoryIds = Array.isArray(rec.categoryIds)
      ? rec.categoryIds
      : (rec.categoryId ? [rec.categoryId] : []);
    recCategoryIds.forEach(catId => {
      map[catId] = (map[catId] || 0) + dur;
    });
  });

  const slices = Object.entries(map).map(([catId, ms]) => {
    const cat = categories.find(c => c.id === catId);
    return {
      label: cat ? cat.name : '未知',
      value: ms,          // milliseconds
      color: cat ? cat.color : '#888',
    };
  }).sort((a, b) => b.value - a.value);

  // Draw — HiDPI: scale canvas backing store, draw in logical (CSS) pixels
  const dpr  = window.devicePixelRatio || 1;
  const size = Math.min(280, window.innerWidth - 80);
  canvas.width  = size * dpr;
  canvas.height = size * dpr;
  canvas.style.width  = `${size}px`;
  canvas.style.height = `${size}px`;
  const ctx2 = canvas.getContext('2d');
  ctx2.setTransform(dpr, 0, 0, dpr, 0, 0);  // reset + scale, safe for repeated calls

  drawPieChart(canvas, slices.map(s => ({ ...s, value: s.value / 1000 })), size); // pass seconds + logical size

  // Legend
  slices.forEach(sl => {
    const item = document.createElement('div');
    item.className = 'legend-item';
    item.innerHTML = `
      <div class="legend-dot" style="background:${sl.color}"></div>
      <span class="legend-label">${escapeHtml(sl.label)}</span>
      <span class="legend-duration">${formatDuration(sl.value)}</span>
    `;
    legend.appendChild(item);
  });
}

// ── Tab switching ─────────────────────────
function switchTab(tabName) {
  document.querySelectorAll('.tab-pill').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });
  tabTimeline()?.classList.toggle('active', tabName === 'timeline');
  tabPie()?.classList.toggle('active', tabName === 'pie');
}

// ── Init ──────────────────────────────────
export function initDay() {
  document.getElementById('btn-back-calendar')?.addEventListener('click', () => {
    navigateTo(_backView);
  });

  document.querySelectorAll('.tab-pill').forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  document.getElementById('btn-cancel-record-edit')?.addEventListener('click', closeEditModal);
  editModal()?.querySelector('.modal-backdrop')?.addEventListener('click', closeEditModal);

  document.getElementById('btn-save-record-edit')?.addEventListener('click', () => {
    if (!_editingRecordId) return;
    const catSel = editCategory();
    const detailInput = editDetail();
    if (!catSel || !detailInput) return;

    const selectedCategoryIds = Array.from(catSel.querySelectorAll('.edit-cat-btn.selected'))
      .map(btn => btn.dataset.id)
      .filter(Boolean);
    if (selectedCategoryIds.length === 0) {
      showToast('请至少选择一个类型');
      return;
    }

    const updated = updateRecord(_editingRecordId, {
      categoryIds: selectedCategoryIds,
      detail: detailInput.value,
    });

    if (!updated) {
      showToast('保存失败');
      return;
    }

    closeEditModal();
    refreshCurrentDay();
    showToast('已更新记录');
  });
}

// ── Enter view ────────────────────────────
export function enterDay(payload) {
  // payload 可以是日期字符串（从日历跳入）或 { date, backView }（从其他视图跳入）
  const dateStr = (payload && typeof payload === 'object') ? payload.date : payload;
  _backView = (payload && typeof payload === 'object' && payload.backView) ? payload.backView : 'calendar';
  _currentDate = dateStr;

  const title = dayTitle();
  if (title) title.textContent = formatDateTitle(dateStr);

  // Reset to timeline tab
  switchTab('timeline');

  const records    = getRecords(dateStr);
  const categories = getCategories();

  renderTimeline(records, categories);
  renderPie(records, categories);
}


