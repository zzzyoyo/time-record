// ============================================================
// metrics.js — Local metrics for AI summary payload
// ============================================================

import { getCategories, getRecords } from './data.js';

const DAY_MS = 24 * 60 * 60 * 1000;

const DEFAULT_ROI_MAP = {
  investment: ['学习', '工作', '运动'],
  consumption: ['娱乐'],
};

const HIGHLIGHT_WEIGHTS = {
  focus: 0.25,
  scatter: 0.15,
  early: 0.1,
  late: 0.1,
  concentration: 0.2,
  variety: 0.2,
};

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function toDateStr(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function getDayStartTs(ds) {
  const [y, m, d] = ds.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

function listDateRange(startDs, endDs) {
  const result = [];
  let cursor = getDayStartTs(startDs);
  const end = getDayStartTs(endDs);
  while (cursor <= end) {
    result.push(toDateStr(new Date(cursor)));
    cursor += DAY_MS;
  }
  return result;
}

function normalizeCategoryIds(record) {
  if (Array.isArray(record.categoryIds)) return record.categoryIds.filter(Boolean);
  if (record.categoryId) return [record.categoryId];
  return [];
}

function getFinishedRecordsInRange(startDs, endDs) {
  return getRecords()
    .filter(r => r.endTime && r.date >= startDs && r.date <= endDs)
    .sort((a, b) => a.startTime - b.startTime);
}

function sum(arr) {
  return arr.reduce((acc, val) => acc + val, 0);
}

function hours(ms) {
  return ms / 3600000;
}

function minutes(ms) {
  return ms / 60000;
}

function ratioToPct(value) {
  return Number((value * 100).toFixed(1));
}

function pickCategoryType(name) {
  const label = String(name || '').trim();
  if (!label) return 'neutral';
  if (DEFAULT_ROI_MAP.investment.some(item => label.includes(item))) return 'investment';
  if (DEFAULT_ROI_MAP.consumption.some(item => label.includes(item))) return 'consumption';
  return 'neutral';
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
    totalMs += mergedEnd - mergedStart;
    mergedStart = start;
    mergedEnd = end;
  }

  totalMs += mergedEnd - mergedStart;
  return totalMs / 60000;
}

function buildHourlyAverageMinutes(records, startDs, endDs) {
  const startTs = getDayStartTs(startDs);
  const endExclusiveTs = getDayStartTs(endDs) + DAY_MS;
  const hourIntervals = Array.from({ length: 24 }, () => []);
  const activeDates = new Set();

  records.forEach(r => {
    const dayStart = getDayStartTs(r.date);
    const dayEnd = dayStart + DAY_MS;
    const segStart = Math.max(r.startTime, dayStart, startTs);
    const segEnd = Math.min(r.endTime, dayEnd, endExclusiveTs);
    if (segEnd <= segStart) return;

    activeDates.add(r.date);
    let cursor = segStart;
    while (cursor < segEnd) {
      const cur = new Date(cursor);
      const nextHour = new Date(cur.getFullYear(), cur.getMonth(), cur.getDate(), cur.getHours() + 1, 0, 0, 0).getTime();
      const bucketEnd = Math.min(segEnd, nextHour);
      hourIntervals[cur.getHours()].push([cursor, bucketEnd]);
      cursor = bucketEnd;
    }
  });

  const totals = hourIntervals.map(calcMergedMinutes);
  const divisor = activeDates.size;
  const values = divisor > 0 ? totals.map(v => Number((v / divisor).toFixed(2))) : totals;
  const peakValue = values.reduce((m, v) => Math.max(m, v), 0);
  const peakHours = values
    .map((v, hour) => ({ v, hour }))
    .filter(item => peakValue > 0 && Math.abs(item.v - peakValue) < 1e-6)
    .map(item => item.hour);

  return { values, divisor, peakValue, peakHours };
}

function buildCategorySeriesDaily(records, categories, dateRange) {
  const byDate = {};
  records.forEach(record => {
    (byDate[record.date] = byDate[record.date] || []).push(record);
  });

  return categories.map(cat => {
    const values = dateRange.map(ds => {
      const dayRecords = byDate[ds] || [];
      const totalMs = dayRecords.reduce((acc, r) => {
        const ids = normalizeCategoryIds(r);
        if (!ids.includes(cat.id)) return acc;
        return acc + (r.endTime - r.startTime);
      }, 0);
      return Number(hours(totalMs).toFixed(2));
    });

    const first = values[0] || 0;
    const last = values[values.length - 1] || 0;
    const trend = last - first;
    const trendLabel = Math.abs(trend) < 0.5 ? '平稳' : (trend > 0 ? '上升' : '下降');

    return {
      categoryId: cat.id,
      name: cat.name,
      color: cat.color,
      values,
      trendLabel,
    };
  });
}

function buildCategoryTotals(records, categories) {
  const totalsMap = {};
  records.forEach(record => {
    const durationMs = record.endTime - record.startTime;
    normalizeCategoryIds(record).forEach(catId => {
      totalsMap[catId] = (totalsMap[catId] || 0) + durationMs;
    });
  });

  const totalMs = sum(Object.values(totalsMap));
  const totals = Object.entries(totalsMap).map(([catId, durationMs]) => {
    const cat = categories.find(c => c.id === catId);
    return {
      categoryId: catId,
      name: cat?.name || '未知',
      color: cat?.color || '#888888',
      durationMinutes: Number(minutes(durationMs).toFixed(1)),
      ratio: totalMs > 0 ? Number((durationMs / totalMs).toFixed(4)) : 0,
    };
  }).sort((a, b) => b.durationMinutes - a.durationMinutes);

  return { totals, totalMs };
}

function calcLongestStreak(dates) {
  if (dates.length === 0) return 0;
  const sorted = [...new Set(dates)].sort();
  let best = 1;
  let cur = 1;
  for (let i = 1; i < sorted.length; i++) {
    const prev = getDayStartTs(sorted[i - 1]);
    const now = getDayStartTs(sorted[i]);
    if (now - prev === DAY_MS) {
      cur += 1;
      best = Math.max(best, cur);
    } else {
      cur = 1;
    }
  }
  return best;
}

function normalizeMap(items, getValue, invert = false) {
  const values = items.map(getValue);
  const min = Math.min(...values);
  const max = Math.max(...values);
  return items.map(item => {
    if (!Number.isFinite(min) || !Number.isFinite(max) || Math.abs(max - min) < 1e-9) return 0.5;
    const raw = (getValue(item) - min) / (max - min);
    return invert ? 1 - raw : raw;
  });
}

function reasonTags(day) {
  const tags = [];
  if (day.normFocus >= 0.7) tags.push('专注高');
  if (day.normScatter >= 0.7) tags.push('节奏分散');
  if (day.normEarly >= 0.7) tags.push('开始早');
  if (day.normLate >= 0.7) tags.push('结束晚');
  if (day.normConcentration >= 0.7) tags.push('主题集中');
  if (day.normVariety >= 0.7) tags.push('类型丰富');
  return tags.length > 0 ? tags : ['节奏均衡'];
}

function toClock(ts) {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function buildHighlightDays(records, categories) {
  const byDay = {};
  records.forEach(record => {
    (byDay[record.date] = byDay[record.date] || []).push(record);
  });

  const days = Object.entries(byDay).map(([date, dayRecords]) => {
    const sorted = [...dayRecords].sort((a, b) => a.startTime - b.startTime);
    const durations = sorted.map(r => r.endTime - r.startTime);
    const avgDurationMin = durations.length > 0 ? minutes(sum(durations) / durations.length) : 0;

    let switches = 0;
    for (let i = 1; i < sorted.length; i++) {
      const prev = normalizeCategoryIds(sorted[i - 1]).join('|');
      const next = normalizeCategoryIds(sorted[i]).join('|');
      if (prev !== next) switches += 1;
    }

    const earliestStart = sorted[0]?.startTime || 0;
    const latestEnd = sorted.reduce((max, r) => Math.max(max, r.endTime), 0);

    const catDurationMap = {};
    sorted.forEach(record => {
      const duration = record.endTime - record.startTime;
      normalizeCategoryIds(record).forEach(catId => {
        catDurationMap[catId] = (catDurationMap[catId] || 0) + duration;
      });
    });

    const catDurations = Object.values(catDurationMap);
    const totalCatDuration = sum(catDurations);
    const concentration = totalCatDuration > 0 ? Math.max(...catDurations) / totalCatDuration : 0;
    const variety = Object.keys(catDurationMap).length;

    const serializableRecords = sorted.map(record => {
      const categoryNames = normalizeCategoryIds(record)
        .map(catId => categories.find(c => c.id === catId)?.name)
        .filter(Boolean);
      return {
        startTime: toClock(record.startTime),
        endTime: toClock(record.endTime),
        categories: categoryNames,
        detail: String(record.detail || '').trim(),
      };
    });

    return {
      date,
      avgDurationMin,
      switches,
      earliestMinute: earliestStart ? new Date(earliestStart).getHours() * 60 + new Date(earliestStart).getMinutes() : 1440,
      latestMinute: latestEnd ? new Date(latestEnd).getHours() * 60 + new Date(latestEnd).getMinutes() : 0,
      concentration,
      variety,
      records: serializableRecords,
    };
  });

  const focusNorm = normalizeMap(days, d => d.avgDurationMin);
  const scatterNorm = normalizeMap(days, d => d.switches);
  const earlyNorm = normalizeMap(days, d => d.earliestMinute, true);
  const lateNorm = normalizeMap(days, d => d.latestMinute);
  const concentrationNorm = normalizeMap(days, d => d.concentration);
  const varietyNorm = normalizeMap(days, d => d.variety);

  const scored = days.map((day, idx) => {
    const score = (
      focusNorm[idx] * HIGHLIGHT_WEIGHTS.focus +
      scatterNorm[idx] * HIGHLIGHT_WEIGHTS.scatter +
      earlyNorm[idx] * HIGHLIGHT_WEIGHTS.early +
      lateNorm[idx] * HIGHLIGHT_WEIGHTS.late +
      concentrationNorm[idx] * HIGHLIGHT_WEIGHTS.concentration +
      varietyNorm[idx] * HIGHLIGHT_WEIGHTS.variety
    ) * 100;

    const next = {
      ...day,
      normFocus: focusNorm[idx],
      normScatter: scatterNorm[idx],
      normEarly: earlyNorm[idx],
      normLate: lateNorm[idx],
      normConcentration: concentrationNorm[idx],
      normVariety: varietyNorm[idx],
      score: Number(score.toFixed(1)),
    };
    return {
      date: next.date,
      score: next.score,
      reasonTags: reasonTags(next),
      records: next.records,
    };
  }).sort((a, b) => b.score - a.score);

  return scored.slice(0, 3);
}

function buildCoreMetrics(records, categories, startDs, endDs, weights) {
  const durations = records.map(r => r.endTime - r.startTime);
  const totalDurationMs = sum(durations);
  const avgDurationMs = records.length > 0 ? totalDurationMs / records.length : 0;
  const shortCount = durations.filter(ms => ms < 15 * 60 * 1000).length;
  const longCount = durations.filter(ms => ms > 45 * 60 * 1000).length;

  const byDay = {};
  records.forEach(record => {
    (byDay[record.date] = byDay[record.date] || []).push(record);
  });

  const activeDates = Object.keys(byDay).sort();
  const switchesPerDay = activeDates.map(ds => {
    const dayRecords = [...(byDay[ds] || [])].sort((a, b) => a.startTime - b.startTime);
    let switches = 0;
    for (let i = 1; i < dayRecords.length; i++) {
      const prev = normalizeCategoryIds(dayRecords[i - 1]).join('|');
      const next = normalizeCategoryIds(dayRecords[i]).join('|');
      if (prev !== next) switches += 1;
    }
    return switches;
  });

  const categoryTotals = buildCategoryTotals(records, categories);
  const categoryRoleDurations = { investment: 0, consumption: 0, neutral: 0 };
  categoryTotals.totals.forEach(item => {
    const role = pickCategoryType(item.name);
    categoryRoleDurations[role] += item.durationMinutes;
  });
  const roiDenominator = categoryRoleDurations.investment + categoryRoleDurations.consumption;
  const roiRatio = roiDenominator > 0 ? categoryRoleDurations.investment / roiDenominator : 0;

  const dateRange = listDateRange(startDs, endDs);
  const streak = calcLongestStreak(activeDates);
  const activeDays = activeDates.length;
  const avgDailyRecords = activeDays > 0 ? records.length / activeDays : 0;
  const avgDailyDurationMs = activeDays > 0 ? totalDurationMs / activeDays : 0;
  const avgDailyTimeRatio = avgDailyDurationMs / DAY_MS;

  const avgSwitch = switchesPerDay.length > 0 ? sum(switchesPerDay) / switchesPerDay.length : 0;

  const focusScore = clamp(
    (minutes(avgDurationMs) / 60) * 55 +
    ((longCount / Math.max(1, records.length)) * 45),
    0,
    100
  );

  const fragmentLevel = clamp(
    (shortCount / Math.max(1, records.length)) * 70 +
    (avgSwitch / 10) * 30,
    0,
    100
  );

  const stabilityScore = clamp(
    (streak / Math.max(1, dateRange.length)) * 45 +
    (clamp(avgDailyRecords / 8, 0, 1) * 25) +
    (clamp(avgDailyTimeRatio / 0.5, 0, 1) * 30),
    0,
    100
  );

  const roiScore = clamp(roiRatio * 100, 0, 100);

  const qualityScore = clamp(
    (roiScore * weights.roi + focusScore * weights.focus + (100 - fragmentLevel) * weights.fragment + stabilityScore * weights.stability) / 100,
    0,
    100
  );

  let grade = 'C';
  if (qualityScore >= 80) grade = 'A';
  else if (qualityScore >= 60) grade = 'B';

  return {
    categoryTotals: categoryTotals.totals,
    categorySeriesDaily: buildCategorySeriesDaily(records, categories, dateRange),
    attention: {
      avgRecordDurationMinutes: Number(minutes(avgDurationMs).toFixed(1)),
      shortRecordRatio: Number((shortCount / Math.max(1, records.length)).toFixed(4)),
      longRecordRatio: Number((longCount / Math.max(1, records.length)).toFixed(4)),
      avgDailySwitchCount: Number(avgSwitch.toFixed(2)),
    },
    stability: {
      streakDays: streak,
      avgDailyRecordCount: Number(avgDailyRecords.toFixed(2)),
      avgDailyTimeRatio: Number(avgDailyTimeRatio.toFixed(4)),
    },
    roi: {
      investmentMinutes: Number(categoryRoleDurations.investment.toFixed(1)),
      consumptionMinutes: Number(categoryRoleDurations.consumption.toFixed(1)),
      neutralMinutes: Number(categoryRoleDurations.neutral.toFixed(1)),
      investmentRatio: Number(roiRatio.toFixed(4)),
    },
    scores: {
      roi: Number(roiScore.toFixed(1)),
      focus: Number(focusScore.toFixed(1)),
      fragmentation: Number(fragmentLevel.toFixed(1)),
      stability: Number(stabilityScore.toFixed(1)),
      quality: Number(qualityScore.toFixed(1)),
      grade,
    },
  };
}

export function buildAiSummaryPayload(startDs, endDs, weights) {
  const categories = getCategories();
  const records = getFinishedRecordsInRange(startDs, endDs);
  const normalizedWeights = {
    roi: Number(weights?.roi || 30),
    focus: Number(weights?.focus || 25),
    fragment: Number(weights?.fragment || 20),
    stability: Number(weights?.stability || 25),
  };

  const core = buildCoreMetrics(records, categories, startDs, endDs, normalizedWeights);
  const hourly = buildHourlyAverageMinutes(records, startDs, endDs);
  const highlightDays = buildHighlightDays(records, categories);

  return {
    meta: {
      startDate: startDs,
      endDate: endDs,
      recordCount: records.length,
      categoryCount: categories.length,
      weights: normalizedWeights,
      roiMap: {
        ...DEFAULT_ROI_MAP,
        policy: 'unknown-category-neutral',
      },
    },
    core,
    hourlyEnergy: {
      values: hourly.values,
      peakHours: hourly.peakHours,
      peakValue: Number(hourly.peakValue.toFixed(2)),
      activeDays: hourly.divisor,
    },
    highlightDays,
  };
}
