// ============================================================
// stats.js — Long-term statistics (type distribution + energy)
// ============================================================

import { getRecords, getCategories, getAiSettings, isAiSummaryConfigured, inspectProfileDescriptionRisk } from './data.js';
import { navigateTo } from './router.js';
import { drawPieChart } from './chart.js';
import { showToast } from './utils.js';
import { buildAiSummaryPayload } from './metrics.js';
import { cancelSummaryGeneration, generateSummaryReport } from './ai.js';
import { storageGet, storageSet } from './storage.js';
import { clearProfileDescriptionRiskHint, setProfileDescriptionRiskHint } from './settings.js';

let _mode = 'type';         // 'type' | 'record' | 'energy' | 'ai'
let _granularity = 'day';   // 'day' | 'week' | 'month'
let _lastPeriods = [];      // 最近一次渲染的 periods，供点击跳转使用
let _lastAiPayload = null;
let _lastAiReportMarkdown = '';
let _lastAiCacheKey = '';
let _isAiGenerating = false;
let _activeAiGeneratingRange = null;

const AI_REPORT_CACHE_KEY = 'ai_report_cache_v1';
const AI_REPORT_CACHE_LIMIT = 30;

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
const statsAiBlock    = () => document.getElementById('stats-ai-block');
const statsAiKpi      = () => document.getElementById('stats-ai-kpi');
const statsAiStatus   = () => document.getElementById('stats-ai-status');
const statsAiReportWrap = () => document.getElementById('stats-ai-report-wrap');
const statsAiReport   = () => document.getElementById('stats-ai-report');
const btnAiGenerate   = () => document.getElementById('btn-ai-generate');
const btnAiStop       = () => document.getElementById('btn-ai-stop');
const btnAiGoSettings = () => document.getElementById('btn-ai-go-settings');
const btnAiRegenerate = () => document.getElementById('btn-ai-regenerate');
const btnAiCopy       = () => document.getElementById('btn-ai-copy');
const btnAiDownload   = () => document.getElementById('btn-ai-download');

const KPI_FORMULAS = {
  stability: {
    title: '稳定性 (Stability)',
    equation: [
      '$$ \\text{Stability} = \\frac{\\text{Streak}}{\\text{Range}} \\cdot 45 + \\frac{\\text{Freq}}{8} \\cdot 25 + \\frac{\\text{AvgDuration}}{\\text{AwakeHours}}\\cdot 30 $$'
    ],
    note: '结合连续记录天数、日均记录次数和日均记录时长占比，衡量记录习惯是否稳定。',
  },
  quality: {
    title: '时间质量总分 (Quality)',
    equation: [
      '$$ Q = \\frac{F \\cdot w_S + S \\cdot w_{St} + B \\cdot w_B}{100} $$',
      'Grade: A ($\\ge 80$), B ($60-79$), C ($< 60$)'
    ],
    note: '总分基于专注程度(Focus)、稳定性(Stability)与均衡度(Balance)的三维加权结果。',
  },
  concentration: {
    title: '专注程度 (Focus)',
    equation: [
      '$$ Focus = f_{high}(\\text{AvgSession}) \\cdot 0.4 + f_{high}(\\text{LongRatio}) \\cdot 0.3 + f_{low}(\\text{ShortRatio}) \\cdot 0.3 $$'
    ],
    note: '结合记录平均时长、长时间块（大于60分钟）和短时间块（小于15分钟）的比例，衡量专注程度。f为分段记分函数。',
  },
  balance: {
    title: '均衡度 (Balance)',
    equation: [
      '$$ Balance = \\text{NormalizedEntropy}(P_1, P_2, \\dots) \\cdot 100 $$'
    ],
    note: '利用信息熵衡量时间结构，时间在不同类型上的分布越均匀，熵越高。',
  },
  personality: {
    title: '时间行为人格',
    equation: [
      '$$ \\text{Deep} = S $$',
      '$$ \\text{Driven} = \\text{TopRatio} \\cdot 0.6 + \\text{Gap} \\cdot 0.4 $$',
      '$$ \\text{Explorer} = \\text{Balance} \\cdot 0.55 + f(\\text{ActiveTypes}) \\cdot 0.45 $$',
      '$$ \\text{Final} = \\arg\\max(\\text{Deep}, \\text{Driven}, \\text{Explorer}) $$'
    ],
    note: '点击人格卡上的问号可查看三类置信度以及判定依据。',
  },
};

const PERSONALITY_PROFILES = {
  deep_worker: {
    key: 'deep_worker',
    shortLabel: 'Deep Worker',
    name: '深度型思考者',
    metric: '专注度很高',
    description: '你习惯长时间专注在单一任务上，这是一种非常稀缺的能力。',
    advice: '继续保持长时间专注，同时注意适当休息。',
  },
  explorer: {
    key: 'explorer',
    shortLabel: 'Explorer',
    name: '探索型生活者',
    metric: '时间分布均匀且多样',
    description: '你的时间分布在多种活动上，生活丰富多样。',
    advice: '可以适当增加深度专注时间。',
  },
  driven: {
    key: 'driven',
    shortLabel: 'Driven',
    name: '目标驱动者',
    metric: '时间分布集中在某一领域',
    description: '你的时间高度集中在某一目标上，执行力很强。',
    advice: '注意保持生活平衡。',
  },
};

const PERSONALITY_COLORS = {
  deep_worker: '#9B59B6',
  explorer: '#2ECC71',
  driven: '#3498DB',
};

const PERSONALITY_ORDER = ['deep_worker', 'explorer', 'driven'];
const PERSONALITY_IMAGE_MAP = {
  deep_worker: 'personality/deep-worker.png',
  explorer: 'personality/explorer.png',
  driven: 'personality/driven.png',
};

let _formulaAnchorBtn = null;
let _katexLoadPromise = null;

const KATEX_CSS_URL = 'https://cdn.jsdelivr.net/npm/katex@0.16.9/dist/katex.min.css';
const KATEX_JS_URL = 'https://cdn.jsdelivr.net/npm/katex@0.16.9/dist/katex.min.js';
const KATEX_AUTORENDER_URL = 'https://cdn.jsdelivr.net/npm/katex@0.16.9/dist/contrib/auto-render.min.js';

function loadStylesheetOnce(id, href) {
  if (document.getElementById(id)) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const link = document.createElement('link');
    link.id = id;
    link.rel = 'stylesheet';
    link.href = href;
    link.onload = () => resolve();
    link.onerror = () => reject(new Error(`Failed to load stylesheet: ${href}`));
    document.head.appendChild(link);
  });
}

function loadScriptOnce(id, src) {
  if (document.getElementById(id)) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.id = id;
    script.src = src;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`Failed to load script: ${src}`));
    document.head.appendChild(script);
  });
}

async function ensureKatexReady() {
  if (window.renderMathInElement) return true;
  if (!_katexLoadPromise) {
    _katexLoadPromise = (async () => {
      await loadStylesheetOnce('katex-css-lazy', KATEX_CSS_URL);
      await loadScriptOnce('katex-js-lazy', KATEX_JS_URL);
      await loadScriptOnce('katex-autorender-js-lazy', KATEX_AUTORENDER_URL);
      return Boolean(window.renderMathInElement);
    })().catch(() => false);
  }
  return _katexLoadPromise;
}

function formulaPopover() {
  return document.getElementById('stats-ai-formula-popover');
}

function ensureFormulaPopover() {
  let el = formulaPopover();
  if (el) return el;

  el = document.createElement('div');
  el.id = 'stats-ai-formula-popover';
  el.className = 'stats-ai-formula-popover hidden';
  el.innerHTML = `
    <div class="stats-ai-formula-title"></div>
    <div class="stats-ai-formula-eq"></div>
    <div class="stats-ai-formula-note"></div>
  `;
  document.body.appendChild(el);
  return el;
}

function closeFormulaPopover() {
  const pop = formulaPopover();
  if (!pop) return;
  pop.classList.add('hidden');
  pop.removeAttribute('data-placement');
  _formulaAnchorBtn = null;
}

async function openFormulaPopover(btn, key) {
  let conf = KPI_FORMULAS[key];
  if (key === 'personality-detail') {
    const title = String(btn.getAttribute('data-formula-title') || '').trim();
    const description = String(btn.getAttribute('data-formula-description') || '').trim();
    const advice = String(btn.getAttribute('data-formula-advice') || '').trim();
    const finalType = String(btn.getAttribute('data-formula-final-type') || '').trim();
    const confidence = Number(btn.getAttribute('data-formula-confidence') || 0);
    const confidenceMap = {
      deep_worker: Number(btn.getAttribute('data-formula-conf-deep-worker') || 0),
      explorer: Number(btn.getAttribute('data-formula-conf-explorer') || 0),
      driven: Number(btn.getAttribute('data-formula-conf-driven') || 0),
    };
    const metrics = {
      concentrationScore: Number(btn.getAttribute('data-formula-metric-concentration-score') || 0),
      avgSessionMinutes: Number(btn.getAttribute('data-formula-metric-avg-session-minutes') || 0),
      longRatio: Number(btn.getAttribute('data-formula-metric-long-ratio') || 0),
      shortRatio: Number(btn.getAttribute('data-formula-metric-short-ratio') || 0),
      activeTypeCount: Number(btn.getAttribute('data-formula-metric-active-type-count') || 0),
      topCategoryRatio: Number(btn.getAttribute('data-formula-metric-top-category-ratio') || 0),
      balanceRatio: Number(btn.getAttribute('data-formula-metric-balance-ratio') || 0),
    };
    if (title && description && advice) {
      const allConfidenceLines = PERSONALITY_ORDER.map(type => {
        const profile = PERSONALITY_PROFILES[type] || PERSONALITY_PROFILES.explorer;
        const value = Number.isFinite(confidenceMap[type]) ? confidenceMap[type].toFixed(1) : '0.0';
        return `$$ \\text{${profile.name}}(\\text{${profile.metric}}): ${value} $$`;
      });
      const metricLines = [
        `$$ \\text{Avg}: ${Number.isFinite(metrics.avgSessionMinutes) ? metrics.avgSessionMinutes.toFixed(1) : '0.0'} \\text{ min} $$`,
        `$$ \\text{LongRatio}: ${Number.isFinite(metrics.longRatio) ? (metrics.longRatio * 100).toFixed(1) : '0.0'} \\% $$`,
        `$$ \\text{ShortRatio}: ${Number.isFinite(metrics.shortRatio) ? (metrics.shortRatio * 100).toFixed(1) : '0.0'} \\% $$`,
        `$$ \\text{TopRatio}: ${Number.isFinite(metrics.topCategoryRatio) ? (metrics.topCategoryRatio * 100).toFixed(1) : '0.0'} \\% $$`,
      ];
      conf = {
        title,
        equation: [
          `共有如下三种人格类型，每种类型的置信度为：`,
          ...allConfidenceLines,
        ],
        note: `说明：${description}建议：${advice}`,
      };
    }
  }
  if (!conf) return;

  const pop = ensureFormulaPopover();
  const titleEl = pop.querySelector('.stats-ai-formula-title');
  const eqEl = pop.querySelector('.stats-ai-formula-eq');
  const noteEl = pop.querySelector('.stats-ai-formula-note');
  if (!titleEl || !eqEl || !noteEl) return;

  titleEl.textContent = conf.title;
  eqEl.innerHTML = conf.equation.map(line => `<div class="stats-ai-formula-line">${line}</div>`).join('');
  noteEl.textContent = conf.note;

  const katexReady = await ensureKatexReady();
  if (katexReady && window.renderMathInElement) {
    window.renderMathInElement(pop, {
      delimiters: [
        {left: '$$', right: '$$', display: false},
        {left: '$', right: '$', display: false}
      ],
      throwOnError: false
    });
  }

  pop.classList.remove('hidden');

  const btnRect = btn.getBoundingClientRect();
  const margin = 8;
  const maxWidth = Math.min(320, window.innerWidth - margin * 2);
  pop.style.maxWidth = `${maxWidth}px`;

  const popRect = pop.getBoundingClientRect();
  let left = btnRect.right + 10;
  if (left + popRect.width > window.innerWidth - margin) {
    left = window.innerWidth - popRect.width - margin;
  }
  if (left < margin) left = margin;

  let top = btnRect.bottom + 10;
  let placement = 'below';
  if (top + popRect.height > window.innerHeight - margin) {
    top = btnRect.top - popRect.height - 10;
    placement = 'above';
  }
  if (top < margin) {
    top = margin;
    placement = 'below';
  }

  const anchorX = Math.max(12, Math.min(popRect.width - 12, btnRect.left + btnRect.width / 2 - left));
  pop.style.left = `${Math.round(left)}px`;
  pop.style.top = `${Math.round(top)}px`;
  pop.style.setProperty('--anchor-x', `${Math.round(anchorX)}px`);
  pop.setAttribute('data-placement', placement);

  _formulaAnchorBtn = btn;
}

function renderPersonalityHtml(personality = null) {
  const type = String(personality?.type || 'explorer');
  const profile = PERSONALITY_PROFILES[type] || PERSONALITY_PROFILES.explorer;
  const imagePath = PERSONALITY_IMAGE_MAP[profile.key] || PERSONALITY_IMAGE_MAP.explorer;
  const confidence = Number(personality?.confidence || 0);
  const confidences = personality?.confidences || {};
  const deepConf = Number(confidences.deep_worker || 0);
  const explorerConf = Number(confidences.explorer || 0);
  const drivenConf = Number(confidences.driven || 0);
  const metrics = personality?.metrics || {};
  const concentrationScore = Number(metrics.concentrationScore || 0);
  const avgSessionMinutes = Number(metrics.avgSessionMinutes || 0);
  const longRatio = Number(metrics.longRatio || 0);
  const shortRatio = Number(metrics.shortRatio || 0);
  const activeTypeCount = Number(metrics.activeTypeCount || 0);
  const topCategoryRatio = Number(metrics.topCategoryRatio || 0);
  const balanceRatio = Number(metrics.balanceRatio || 0);
  return `
    <div class="stats-ai-personality" data-personality="${profile.key}">
      <div class="stats-ai-personality-art">
        <img
          class="stats-ai-personality-image"
          src="${escapeHtml(imagePath)}"
          alt="${escapeHtml(profile.name)}"
          loading="lazy"
          decoding="async"
        >
      </div>
      <div class="stats-ai-personality-foot">
        <div class="stats-ai-personality-name-wrap">
          <div class="stats-ai-personality-name" title="${escapeHtml(profile.shortLabel)}">${escapeHtml(profile.name)}</div>
          <button
            type="button"
            class="stats-ai-kpi-help stats-ai-personality-help"
            data-formula-key="personality-detail"
            data-formula-title="${escapeHtml(profile.name)}"
            data-formula-description="${escapeHtml(profile.description)}"
            data-formula-advice="${escapeHtml(profile.advice)}"
            data-formula-final-type="${escapeHtml(profile.name)}"
            data-formula-confidence="${Number.isFinite(confidence) ? confidence.toFixed(1) : '0.0'}"
            data-formula-conf-deep-worker="${Number.isFinite(deepConf) ? deepConf.toFixed(1) : '0.0'}"
            data-formula-conf-explorer="${Number.isFinite(explorerConf) ? explorerConf.toFixed(1) : '0.0'}"
            data-formula-conf-driven="${Number.isFinite(drivenConf) ? drivenConf.toFixed(1) : '0.0'}"
            data-formula-metric-concentration-score="${Number.isFinite(concentrationScore) ? concentrationScore.toFixed(1) : '0.0'}"
            data-formula-metric-avg-session-minutes="${Number.isFinite(avgSessionMinutes) ? avgSessionMinutes.toFixed(1) : '0.0'}"
            data-formula-metric-long-ratio="${Number.isFinite(longRatio) ? longRatio.toFixed(4) : '0.0000'}"
            data-formula-metric-short-ratio="${Number.isFinite(shortRatio) ? shortRatio.toFixed(4) : '0.0000'}"
            data-formula-metric-active-type-count="${Number.isFinite(activeTypeCount) ? activeTypeCount.toFixed(0) : '0'}"
            data-formula-metric-top-category-ratio="${Number.isFinite(topCategoryRatio) ? topCategoryRatio.toFixed(4) : '0.0000'}"
            data-formula-metric-balance-ratio="${Number.isFinite(balanceRatio) ? balanceRatio.toFixed(4) : '0.0000'}"
            aria-label="查看时间人格说明"
          >?</button>
        </div>
      </div>
    </div>
  `;
}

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
  setHidden(granGroup(), _mode === 'energy' || _mode === 'ai');
}

function syncDayTip() {
  const tip = statsDayTip();
  if (!tip) return;
  tip.classList.toggle('hidden', !(_mode !== 'energy' && _mode !== 'ai' && _granularity === 'day'));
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

function getInclusiveRangeDays(startDs, endDs) {
  const startTs = getDayStartTs(startDs);
  const endTs = getDayStartTs(endDs);
  const dayMs = 24 * 60 * 60 * 1000;
  return Math.floor((endTs - startTs) / dayMs) + 1;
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
  const aiBlock = statsAiBlock();
  const aiStatus = statsAiStatus();
  const aiReport = statsAiReport();

  if (legend) legend.innerHTML = '';
  if (peak) {
    peak.textContent = '';
    peak.classList.add('hidden');
  }
  if (pieBlock) pieBlock.classList.add('hidden');
  if (aiBlock) aiBlock.classList.add('hidden');
  if (aiStatus) {
    aiStatus.textContent = '';
    aiStatus.classList.add('hidden');
    aiStatus.classList.remove('is-error');
  }
  if (aiReport) {
    aiReport.textContent = '';
    aiReport.classList.add('hidden');
  }
  closeFormulaPopover();
}

function setAiStatus(message, isError = false, isLoading = false) {
  const el = statsAiStatus();
  if (!el) return;
  if (!message) {
    el.textContent = '';
    el.classList.add('hidden');
    el.classList.remove('is-error');
    el.classList.remove('is-loading');
    return;
  }
  el.textContent = message;
  el.classList.remove('hidden');
  el.classList.toggle('is-error', isError);
  el.classList.toggle('is-loading', isLoading);
}

function formatGeneratingRangeText() {
  const start = String(_activeAiGeneratingRange?.startDate || '').trim();
  const end = String(_activeAiGeneratingRange?.endDate || '').trim();
  if (!start || !end) return '';
  return `${start} ~ ${end}`;
}

function buildBackgroundGeneratingMessage() {
  const rangeText = formatGeneratingRangeText();
  if (!rangeText) {
    return 'AI 总结正在后台生成中，你可以继续浏览，点击“停止生成”可随时取消。';
  }
  return `AI 总结正在后台生成中（${rangeText}），你可以继续浏览，点击“停止生成”可随时取消。`;
}

function stopAiGenerationIfRunning(reason = '用户已停止当前生成。') {
  if (!_isAiGenerating) return false;
  const stopped = cancelSummaryGeneration();
  if (!stopped) return false;
  _isAiGenerating = false;
  _activeAiGeneratingRange = null;
  btnAiGenerate() && (btnAiGenerate().disabled = false);
  btnAiRegenerate() && (btnAiRegenerate().disabled = false);
  syncAiActionButtons();
  setAiStatus(reason);
  return true;
}

function notifyBackgroundGenerationHint(reason) {
  if (!_isAiGenerating) return;
  const rangeText = formatGeneratingRangeText();
  const text = rangeText
    ? `${String(reason || 'AI 总结将在后台继续生成。')}（当前任务：${rangeText}）`
    : String(reason || 'AI 总结将在后台继续生成。');
  showToast(text);
  if (_mode === 'ai') {
    setAiStatus(buildBackgroundGeneratingMessage(), false, true);
  }
}

function buildAiReportCacheKey(payload, settings) {
  if (!payload?.meta) return '';
  const meta = payload.meta;
  const fingerprint = [
    meta.startDate || '',
    meta.endDate || '',
    Number(meta.recordCount || 0),
    Number(meta.categoryCount || 0),
    Number(meta.awakeHours || 16),
    Number(meta.weights?.concentration || 0),
    Number(meta.weights?.stability || 0),
    Number(meta.weights?.balance || 0),
    String(meta.recordInputPolicy || 'sampled'),
    Number(meta.recordWindowCount || 0),
    Number(meta.recordDroppedCount || 0),
    String(settings?.baseURL || ''),
    String(settings?.modelName || ''),
  ];
  return fingerprint.join('|');
}

function getAiReportCacheMap() {
  const map = storageGet(AI_REPORT_CACHE_KEY, {});
  if (!map || typeof map !== 'object') return {};
  return map;
}

function readCachedAiReport(cacheKey) {
  if (!cacheKey) return '';
  const map = getAiReportCacheMap();
  const item = map[cacheKey];
  if (!item || typeof item !== 'object') return '';
  return String(item.markdown || '');
}

function writeCachedAiReport(cacheKey, markdown) {
  if (!cacheKey || !markdown) return;
  const map = getAiReportCacheMap();
  map[cacheKey] = {
    markdown,
    updatedAt: Date.now(),
  };

  const keys = Object.keys(map);
  if (keys.length > AI_REPORT_CACHE_LIMIT) {
    keys
      .map(key => ({ key, updatedAt: Number(map[key]?.updatedAt || 0) }))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(AI_REPORT_CACHE_LIMIT)
      .forEach(item => {
        delete map[item.key];
      });
  }

  storageSet(AI_REPORT_CACHE_KEY, map);
}

function syncAiActionButtons() {
  const hasReport = _lastAiReportMarkdown.length > 0;
  const configured = isAiSummaryConfigured();
  setHidden(btnAiGenerate(), hasReport || _isAiGenerating);
  setHidden(btnAiStop(), !_isAiGenerating);
  setHidden(btnAiGoSettings(), configured);
}

function renderAiReport(markdown) {
  const wrap = statsAiReportWrap();
  const report = statsAiReport();
  if (!report || !wrap) return;
  if (!markdown) {
    report.innerHTML = '';
    wrap.classList.add('hidden');
    report.classList.add('hidden');
    return;
  }
  report.innerHTML = markdownToHtml(markdown);
  wrap.classList.remove('hidden');
  report.classList.remove('hidden');
}

function renderAiKpis(payload) {
  const el = statsAiKpi();
  if (!el) return;
  if (!payload) {
    el.innerHTML = '';
    return;
  }

  const scores = payload.core.scores;
  const personality = payload.core.personality;
  const concentrationScore = Number(personality?.metrics?.concentrationScore || 0);
  const balanceScore = Number(personality?.metrics?.balanceRatio || 0) * 100;
  const grade = String(scores.grade || 'C');

  // Dynamic Color Logic
  const pType = personality?.type || 'explorer';
  const pColor = PERSONALITY_COLORS[pType] || PERSONALITY_COLORS.explorer;

  // Apply color to Generate Button
  const btn = btnAiGenerate();
  if (btn) {
    btn.style.backgroundColor = pColor;
    btn.style.borderColor = pColor;
  }

  function ringHtml({ key, label, value, colorClass }) {
    const safeValue = Math.max(0, Math.min(100, Number(value) || 0));
    return `
      <div class="stats-ai-kpi-item ${colorClass}">
        <div class="stats-ai-kpi-ring" style="--progress:${safeValue.toFixed(1)}">
          <svg class="stats-ai-kpi-svg" viewBox="0 0 120 120" aria-hidden="true">
          <circle class="stats-ai-kpi-track" cx="60" cy="60" r="52" pathLength="100"></circle>
          <circle class="stats-ai-kpi-fill" cx="60" cy="60" r="52" pathLength="100"></circle>
          </svg>
          <div class="stats-ai-kpi-center">
            <div class="stats-ai-kpi-value">${safeValue.toFixed(1)}</div>
            <div class="stats-ai-kpi-label-wrap">
              <div class="stats-ai-kpi-label">${label}</div>
              <button type="button" class="stats-ai-kpi-help" data-formula-key="${key}" aria-label="查看${label}公式">?</button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  el.innerHTML = `
    <div class="stats-ai-quality-card">
      <div class="stats-ai-quality-main">
        <div class="stats-ai-quality-head">
          <div class="stats-ai-kpi-label-wrap" style="position:relative">
            <div class="stats-ai-quality-title">时间质量总分</div>
            <button type="button" class="stats-ai-kpi-help" data-formula-key="quality" aria-label="查看时间质量总分公式">?</button>
          </div>
        </div>
        <div class="stats-ai-quality-score" style="color: ${pColor}">${Number(scores.quality || 0).toFixed(1)}<span>/100</span></div>
        <div class="stats-ai-quality-grade">等级 ${grade}</div>
      </div>
      <div class="stats-ai-quality-avatar-slot">${renderPersonalityHtml(personality)}</div>
    </div>
    <div class="stats-ai-kpi-subrow">
      ${ringHtml({ key: 'concentration', label: '专注度', value: concentrationScore, colorClass: 'is-focus' })}
      ${ringHtml({ key: 'balance', label: '均衡度', value: balanceScore, colorClass: 'is-fragment' })}
      ${ringHtml({ key: 'stability', label: '稳定性', value: scores.stability, colorClass: 'is-stability' })}
    </div>
  `;
}

function renderAiMode(startDs, endDs) {
  const line = lineCanvas();
  const energy = energyCanvas();
  clearExtraSections();
  setCanvasVisible(energy, false);
  setCanvasVisible(line, false);
  syncControlVisibility();
  syncDayTip();
  _lastPeriods = [];

  const aiBlock = statsAiBlock();
  if (!aiBlock) return;
  hideEmpty();
  aiBlock.classList.remove('hidden');

  const settings = getAiSettings();
  _lastAiPayload = buildAiSummaryPayload(startDs, endDs, {
    weights: settings.weights,
    awakeHours: settings.awakeHours,
  });
  const nextCacheKey = buildAiReportCacheKey(_lastAiPayload, settings);
  if (_lastAiCacheKey !== nextCacheKey) {
    _lastAiCacheKey = nextCacheKey;
    _lastAiReportMarkdown = readCachedAiReport(_lastAiCacheKey);
    if (_lastAiReportMarkdown) {
      setAiStatus('已加载本地缓存报告。');
    }
  }

  renderAiKpis(_lastAiPayload);
  syncAiActionButtons();
  renderAiReport(_lastAiReportMarkdown);

  if (_isAiGenerating) {
    setAiStatus(buildBackgroundGeneratingMessage(), false, true);
    return;
  }

  const rangeDays = getInclusiveRangeDays(startDs, endDs);
  if (rangeDays <= 7) {
    setAiStatus('时间范围不够：AI 总结仅支持超过 7 天的统计区间。', true);
    return;
  }

  if (_lastAiPayload.meta.recordCount === 0) {
    setAiStatus('当前时间范围没有已完成记录，仍可生成模板化总结。');
    return;
  }

  if (!isAiSummaryConfigured()) {
    setAiStatus('未完成 AI 设置：请先填写 API Key、Base URL 和 Model。', true);
    return;
  }

  if (!_lastAiReportMarkdown) {
    if (_isAiGenerating) {
      setAiStatus('AI 总结正在后台生成中，你可以继续浏览，点击“停止生成”可随时取消。');
      return;
    }
    const policy = String(_lastAiPayload?.meta?.recordInputPolicy || 'sampled');
    const dropped = Number(_lastAiPayload?.meta?.recordDroppedCount || 0);
    if (policy === 'full') {
      setAiStatus('点击“生成总结”开始生成报告。当前区间将使用全量事件记录。');
    } else if (dropped > 0) {
      const windowCount = Number(_lastAiPayload?.meta?.recordWindowCount || 0);
      setAiStatus(`点击“生成总结”开始生成报告。当前区间记录较多，已自动压缩为 ${windowCount} 条样本（总计 ${_lastAiPayload.meta.recordCount} 条）。`);
    } else {
      setAiStatus('点击“生成总结”开始生成报告。');
    }
  }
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
    showEmpty('暂无类型，请先在“设置”页创建类型');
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

  if (_mode === 'ai') {
    renderAiMode(startDs, endDs);
    return;
  }

  renderEnergyMode(records, startDs, endDs);
}

async function generateAiSummary() {
  const startDs = startInput()?.value;
  const endDs = endInput()?.value;
  if (!startDs || !endDs || startDs > endDs) {
    showToast('请先选择有效日期范围');
    return;
  }

  const rangeDays = getInclusiveRangeDays(startDs, endDs);
  if (rangeDays <= 7) {
    const message = '时间范围不够：请选择超过 7 天的区间后再生成 AI 总结';
    setAiStatus(message, true);
    showToast(message);
    return;
  }

  if (!isAiSummaryConfigured()) {
    setAiStatus('未完成 AI 设置，请前往设置页填写 API Key、Base URL 和 Model 后再生成。', true);
    showToast('请先完成 AI 设置');
    return;
  }

  const profileDescription = String(getAiSettings()?.profile?.description || '');
  const profileRisk = inspectProfileDescriptionRisk(profileDescription);
  if (!profileRisk.ok) {
    setProfileDescriptionRiskHint(profileRisk);
    setAiStatus('已拦截发送：个人描述包含敏感信息或提示词注入风险，请到“设置-个人信息”修改后重试。', true);
    showToast('个人描述存在风险内容，已阻止发送');
    return;
  }
  clearProfileDescriptionRiskHint();

  if (!_lastAiPayload || _lastAiPayload.meta.startDate !== startDs || _lastAiPayload.meta.endDate !== endDs) {
    const settings = getAiSettings();
    _lastAiPayload = buildAiSummaryPayload(startDs, endDs, {
      weights: settings.weights,
      awakeHours: settings.awakeHours,
    });
    _lastAiCacheKey = buildAiReportCacheKey(_lastAiPayload, settings);
    renderAiKpis(_lastAiPayload);
  }

  try {
    _isAiGenerating = true;
    _activeAiGeneratingRange = {
      startDate: String(_lastAiPayload?.meta?.startDate || ''),
      endDate: String(_lastAiPayload?.meta?.endDate || ''),
    };
    syncAiActionButtons();
    btnAiGenerate() && (btnAiGenerate().disabled = true);
    btnAiRegenerate() && (btnAiRegenerate().disabled = true);
    const policy = String(_lastAiPayload?.meta?.recordInputPolicy || 'sampled');
    const dropped = Number(_lastAiPayload?.meta?.recordDroppedCount || 0);
    const requestPayload = _lastAiPayload;
    const settings = getAiSettings();
    const requestCacheKey = buildAiReportCacheKey(requestPayload, settings);

    if (policy !== 'full' && dropped > 0) {
      const windowCount = Number(_lastAiPayload?.meta?.recordWindowCount || 0);
      setAiStatus(`正在生成总结，请稍候...（事件样本 ${windowCount}/${_lastAiPayload.meta.recordCount}）`, false, true);
    } else {
      setAiStatus('正在生成总结，请稍候...', false, true);
    }
    const result = await generateSummaryReport(requestPayload, settings);
    const requestMarkdown = String(result.markdown || '');
    writeCachedAiReport(requestCacheKey, requestMarkdown);

    const currentStart = String(startInput()?.value || '');
    const currentEnd = String(endInput()?.value || '');
    const isCurrentRange = currentStart === String(requestPayload?.meta?.startDate || '')
      && currentEnd === String(requestPayload?.meta?.endDate || '');

    if (isCurrentRange) {
      _lastAiCacheKey = requestCacheKey;
      _lastAiReportMarkdown = requestMarkdown;
      renderAiReport(_lastAiReportMarkdown);
      setHidden(statsAiReportWrap(), false);
      syncAiActionButtons();
      setAiStatus('总结已生成，可复制、下载或重新生成。');
    } else {
      const doneText = `后台生成完成：${requestPayload?.meta?.startDate || ''} ~ ${requestPayload?.meta?.endDate || ''}。当前正在查看其他日期，可切回查看结果。`;
      showToast(doneText);
      if (_mode === 'ai') {
        setAiStatus(doneText);
      }
    }
  } catch (error) {
    const message = String(error?.message || '生成失败，请稍后重试。');
    if (/已停止生成/.test(message)) {
      setAiStatus('已停止当前生成，你可以调整日期后重新生成。');
      return;
    }
    setAiStatus(message, true);
    showToast(message);
  } finally {
    _isAiGenerating = false;
    _activeAiGeneratingRange = null;
    btnAiGenerate() && (btnAiGenerate().disabled = false);
    btnAiRegenerate() && (btnAiRegenerate().disabled = false);
    syncAiActionButtons();
  }
}

function copyAiSummary() {
  if (!_lastAiReportMarkdown) return;
  navigator.clipboard?.writeText(_lastAiReportMarkdown)
    .then(() => showToast('已复制到剪贴板'))
    .catch(() => {
      setAiStatus('复制失败，请手动选中文本复制。', true);
      showToast('复制失败');
    });
}

function downloadAiSummary() {
  if (!_lastAiReportMarkdown) return;
  const startDs = startInput()?.value || 'start';
  const endDs = endInput()?.value || 'end';
  const fileName = `time-report-${startDs}-to-${endDs}.md`;
  const blob = new Blob([_lastAiReportMarkdown], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showToast('报告已下载');
}

// ── Init ──────────────────────────────────
export function initStats() {
  startInput()?.addEventListener('change', () => {
    notifyBackgroundGenerationHint('日期已变更，AI 总结将在后台继续生成。');
    render();
  });
  endInput()?.addEventListener('change', () => {
    notifyBackgroundGenerationHint('日期已变更，AI 总结将在后台继续生成。');
    render();
  });

  modeGroup()?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-mode]');
    if (!btn) return;
    const next = btn.getAttribute('data-mode');
    if (!next || next === _mode) return;
    if (next !== 'ai') notifyBackgroundGenerationHint('已切换视图，AI 总结将在后台继续生成。');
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

  btnAiGenerate()?.addEventListener('click', generateAiSummary);
  btnAiStop()?.addEventListener('click', () => {
    stopAiGenerationIfRunning('已停止当前生成，你可以调整日期后重新生成。');
  });
  btnAiGoSettings()?.addEventListener('click', () => navigateTo('settings'));
  btnAiRegenerate()?.addEventListener('click', generateAiSummary);
  btnAiCopy()?.addEventListener('click', copyAiSummary);
  btnAiDownload()?.addEventListener('click', downloadAiSummary);
  statsAiKpi()?.addEventListener('click', (e) => {
    const btn = e.target.closest('.stats-ai-kpi-help');
    if (!btn) return;

    const key = btn.getAttribute('data-formula-key');
    if (!key) return;

    if (_formulaAnchorBtn === btn && !formulaPopover()?.classList.contains('hidden')) {
      closeFormulaPopover();
      return;
    }
    openFormulaPopover(btn, key);
  });

  document.addEventListener('click', (e) => {
    const pop = formulaPopover();
    if (!pop || pop.classList.contains('hidden')) return;
    const inPopover = e.target.closest('#stats-ai-formula-popover');
    const inHelpBtn = e.target.closest('.stats-ai-kpi-help');
    if (!inPopover && !inHelpBtn) closeFormulaPopover();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeFormulaPopover();
  });

  let resizeTimer;
  window.addEventListener('resize', () => {
    closeFormulaPopover();
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(render, 200);
  });

  const canvas = lineCanvas();
  if (!canvas) return;

  function hitIndex(clientX) {
    if (_mode === 'energy' || _mode === 'ai' || _granularity !== 'day' || _lastPeriods.length === 0) return -1;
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
function inlineMarkdownToHtml(text) {
  let html = escapeHtml(text || '');
  html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/\*(.+?)\*/g, '<em>$1</em>');
  html = html.replace(/`([^`]+)`/g, '<code>$1</code>');
  return html;
}

function markdownToHtml(markdown) {
  const lines = String(markdown || '').replace(/\r\n/g, '\n').split('\n');
  const out = [];
  let inList = false;

  const closeListIfNeeded = () => {
    if (!inList) return;
    out.push('</ul>');
    inList = false;
  };

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    const trimmed = line.trim();

    if (!trimmed) {
      closeListIfNeeded();
      continue;
    }

    const h1 = trimmed.match(/^#\s+(.+)$/);
    if (h1) {
      closeListIfNeeded();
      out.push(`<h1>${inlineMarkdownToHtml(h1[1])}</h1>`);
      continue;
    }

    const h2 = trimmed.match(/^##\s+(.+)$/);
    if (h2) {
      closeListIfNeeded();
      out.push(`<h2>${inlineMarkdownToHtml(h2[1])}</h2>`);
      continue;
    }

    const h3 = trimmed.match(/^###\s+(.+)$/);
    if (h3) {
      closeListIfNeeded();
      out.push(`<h3>${inlineMarkdownToHtml(h3[1])}</h3>`);
      continue;
    }

    const li = trimmed.match(/^[-*]\s+(.+)$/);
    if (li) {
      if (!inList) {
        out.push('<ul>');
        inList = true;
      }
      out.push(`<li>${inlineMarkdownToHtml(li[1])}</li>`);
      continue;
    }

    const numbered = trimmed.match(/^\d+\.\s+(.+)$/);
    if (numbered) {
      if (!inList) {
        out.push('<ul>');
        inList = true;
      }
      out.push(`<li>${inlineMarkdownToHtml(numbered[1])}</li>`);
      continue;
    }

    closeListIfNeeded();
    out.push(`<p>${inlineMarkdownToHtml(trimmed)}</p>`);
  }

  closeListIfNeeded();
  return out.join('');
}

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
