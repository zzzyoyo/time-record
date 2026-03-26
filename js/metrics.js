// ============================================================
// metrics.js — Local metrics for AI summary payload
// ============================================================

import { getAiSettings, getCategories, getRecords } from './data.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const EXPLORER_MIN_CATEGORY_COUNT = 4;
const AI_FULL_RECORD_LIMIT = 300;
const AI_WINDOW_RECORD_LIMIT = 240;
const AI_RECENT_RECORD_BUDGET = 140;
const AI_MAX_DETAIL_LEN = 180;
const AI_TOP_EVENTS_PER_CATEGORY = 5;
const AI_TOP_EVENTS_GLOBAL = 10;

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
      name: cat?.name || '未知',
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

function normalizeDetailForAi(value) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

function serializeRecordForAi(record, categoryNameById) {
  const categoryNames = normalizeCategoryIds(record)
    .map(catId => categoryNameById.get(catId))
    .filter(Boolean);

  return {
    date: record.date,
    startTime: toClock(record.startTime),
    endTime: toClock(record.endTime),
    type: categoryNames,
    detail: normalizeDetailForAi(record.detail).slice(0, AI_MAX_DETAIL_LEN),
    durationMinutes: Number(minutes(record.endTime - record.startTime).toFixed(1)),
  };
}

function buildEventLayer(records, categories) {
  const categoryNameById = new Map(categories.map(cat => [cat.id, cat.name]));
  const aggregateMap = new Map();

  records.forEach(record => {
    const durationMs = Math.max(0, Number(record.endTime) - Number(record.startTime));
    if (durationMs <= 0) return;
    const detail = normalizeDetailForAi(record.detail) || '未填写详情';
    const categoryIds = normalizeCategoryIds(record);
    if (categoryIds.length === 0) {
      const key = `未知|${detail.toLowerCase()}`;
      const prev = aggregateMap.get(key) || {
        categoryName: '未知',
        event: detail,
        durationMs: 0,
        count: 0,
      };
      prev.durationMs += durationMs;
      prev.count += 1;
      aggregateMap.set(key, prev);
      return;
    }

    categoryIds.forEach(catId => {
      const categoryName = categoryNameById.get(catId) || '未知';
      const key = `${categoryName}|${detail.toLowerCase()}`;
      const prev = aggregateMap.get(key) || {
        categoryName,
        event: detail,
        durationMs: 0,
        count: 0,
      };
      prev.durationMs += durationMs;
      prev.count += 1;
      aggregateMap.set(key, prev);
    });
  });

  const byCategory = new Map();
  for (const item of aggregateMap.values()) {
    const list = byCategory.get(item.categoryName) || [];
    list.push(item);
    byCategory.set(item.categoryName, list);
  }

  const categorySummaries = [...byCategory.entries()]
    .map(([categoryName, events]) => {
      const totalMs = sum(events.map(event => event.durationMs));
      const topEvents = events
        .slice()
        .sort((a, b) => b.durationMs - a.durationMs || b.count - a.count)
        .slice(0, AI_TOP_EVENTS_PER_CATEGORY)
        .map(event => ({
          event: event.event,
          durationMinutes: Number(minutes(event.durationMs).toFixed(1)),
          count: event.count,
          ratio: totalMs > 0 ? Number((event.durationMs / totalMs).toFixed(4)) : 0,
        }));

      return {
        categoryName,
        totalMinutes: Number(minutes(totalMs).toFixed(1)),
        uniqueEventCount: events.length,
        topEvents,
      };
    })
    .sort((a, b) => b.totalMinutes - a.totalMinutes);

  const globalTopEvents = [...aggregateMap.values()]
    .sort((a, b) => b.durationMs - a.durationMs || b.count - a.count)
    .slice(0, AI_TOP_EVENTS_GLOBAL)
    .map(item => ({
      categoryName: item.categoryName,
      event: item.event,
      durationMinutes: Number(minutes(item.durationMs).toFixed(1)),
      count: item.count,
    }));

  return {
    byCategory: categorySummaries,
    globalTopEvents,
  };
}

function pickEvenlySpacedIndices(total, target) {
  const safeTotal = Math.max(0, Number(total) || 0);
  const safeTarget = Math.max(0, Number(target) || 0);
  if (safeTotal === 0 || safeTarget === 0) return [];
  if (safeTarget >= safeTotal) return Array.from({ length: safeTotal }, (_, idx) => idx);

  const indices = [];
  const step = (safeTotal - 1) / (safeTarget - 1);
  for (let i = 0; i < safeTarget; i++) {
    indices.push(Math.round(i * step));
  }
  return [...new Set(indices)].sort((a, b) => a - b);
}

function buildRecordsWindow(records, categories) {
  const categoryNameById = new Map(categories.map(cat => [cat.id, cat.name]));
  const serialized = records.map(record => serializeRecordForAi(record, categoryNameById));

  if (serialized.length <= AI_FULL_RECORD_LIMIT) {
    return {
      policy: 'full',
      totalCount: serialized.length,
      windowCount: serialized.length,
      droppedCount: 0,
      records: serialized,
    };
  }

  const selected = new Map();
  const recentStart = Math.max(0, records.length - AI_RECENT_RECORD_BUDGET);
  for (let i = recentStart; i < records.length; i++) {
    selected.set(i, true);
  }

  const categoryCovered = new Set();
  for (let i = records.length - 1; i >= 0; i--) {
    const categoryNames = normalizeCategoryIds(records[i])
      .map(catId => categoryNameById.get(catId))
      .filter(Boolean);
    categoryNames.forEach(name => {
      if (!categoryCovered.has(name)) {
        selected.set(i, true);
        categoryCovered.add(name);
      }
    });
    if (selected.size >= AI_WINDOW_RECORD_LIMIT) break;
  }

  if (selected.size < AI_WINDOW_RECORD_LIMIT) {
    const remaining = AI_WINDOW_RECORD_LIMIT - selected.size;
    const sampled = pickEvenlySpacedIndices(records.length, remaining + 30);
    sampled.forEach(idx => {
      if (selected.size < AI_WINDOW_RECORD_LIMIT) selected.set(idx, true);
    });
  }

  const indices = [...selected.keys()].sort((a, b) => a - b).slice(-AI_WINDOW_RECORD_LIMIT);
  const windowRecords = indices.map(idx => serialized[idx]);

  return {
    policy: 'sampled',
    totalCount: serialized.length,
    windowCount: windowRecords.length,
    droppedCount: Math.max(0, serialized.length - windowRecords.length),
    records: windowRecords,
  };
}

function buildHighlightDays(records, categories) {
  const categoryNameById = new Map(categories.map(cat => [cat.id, cat.name]));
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
      const serialized = serializeRecordForAi(record, categoryNameById);
      return {
        startTime: serialized.startTime,
        endTime: serialized.endTime,
        type: serialized.type,
        detail: serialized.detail,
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

function scoreForHigh(value, threshold, tolerance) {
  const safeTol = Math.max(1e-6, tolerance);
  if (value >= threshold) {
    return clamp(60 + ((value - threshold) / safeTol) * 40, 0, 100);
  }
  return clamp(60 - ((threshold - value) / safeTol) * 60, 0, 100);
}

function scoreForLow(value, threshold, tolerance) {
  const safeTol = Math.max(1e-6, tolerance);
  if (value <= threshold) {
    return clamp(60 + ((threshold - value) / safeTol) * 40, 0, 100);
  }
  return clamp(60 - ((value - threshold) / safeTol) * 60, 0, 100);
}

function normalizedEntropyFromRatios(ratios) {
  const values = (ratios || []).map(v => Number(v) || 0).filter(v => v > 0);
  if (values.length <= 1) return 0;
  const entropy = values.reduce((acc, p) => acc - p * Math.log(p), 0);
  return clamp(entropy / Math.log(values.length), 0, 1);
}

function buildPersonality(core, recordCount = 0) {

  const avgSession = Number(core?.attention?.avgRecordDurationMinutes || 0);
  const longRatio = Number(core?.attention?.longRecordRatio || 0);
  const shortRatio = Number(core?.attention?.shortRecordRatio || 0);
  const ratios = (core?.categoryTotals || []).map(item => Number(item?.ratio || 0));
  const activeTypeCount = (core?.categoryTotals || []).filter(item => Number(item?.durationMinutes || 0) > 0).length;
  const topCategoryRatio = ratios.length > 0 ? Math.max(...ratios) : 0;
  const secondCategoryRatio = ratios.length > 1
    ? [...ratios].sort((a, b) => b - a)[1]
    : 0;
  const dominanceGap = Math.max(0, topCategoryRatio - secondCategoryRatio);
  const balanceRatio = normalizedEntropyFromRatios(ratios);

  const concentrationScoreRaw = (
    scoreForHigh(avgSession, 45, 20) * 0.4 +
    scoreForHigh(longRatio, 0.25, 0.2) * 0.3 +
    scoreForLow(shortRatio, 0.4, 0.25) * 0.3
  );
  const concentrationScore = recordCount > 0
    ? Number(clamp(concentrationScoreRaw, 0, 100).toFixed(1))
    : 0;
  const deep = concentrationScore;

  const driven = (
    clamp(topCategoryRatio * 100, 0, 100) * 0.6 +
    clamp(dominanceGap * 100, 0, 100) * 0.4
  );

  const explorer = (
    scoreForHigh(activeTypeCount, EXPLORER_MIN_CATEGORY_COUNT, 3) * 0.45 +
    clamp(balanceRatio * 100, 0, 100) * 0.55
  );

  const confidences = {
    deep_worker: Number(clamp(deep, 0, 100).toFixed(1)),
    explorer: Number(clamp(explorer, 0, 100).toFixed(1)),
    driven: Number(clamp(driven, 0, 100).toFixed(1)),
  };

  const finalType = Object.entries(confidences)
    .sort((a, b) => b[1] - a[1])[0]?.[0] || 'explorer';

  return {
    type: recordCount > 0 ? finalType : 'explorer',
    confidence: recordCount > 0 ? confidences[finalType] : 0,
    confidences,
    metrics: {
      concentrationScore,
      avgSessionMinutes: Number(avgSession.toFixed(1)),
      longRatio: Number(longRatio.toFixed(4)),
      shortRatio: Number(shortRatio.toFixed(4)),
      activeTypeCount,
      topCategoryRatio: Number(topCategoryRatio.toFixed(4)),
      balanceRatio: Number(balanceRatio.toFixed(4)),
    },
  };
}

function buildCoreMetrics(records, categories, startDs, endDs, metricSettings) {
  const weights = metricSettings?.weights || {};
  const awakeHours = Number(metricSettings?.awakeHours || 16);
  const awakeDurationMs = Math.max(1, awakeHours) * 60 * 60 * 1000;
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

  const categoryTotals = buildCategoryTotals(records, categories);

  const dateRange = listDateRange(startDs, endDs);
  const streak = calcLongestStreak(activeDates);
  const activeDays = activeDates.length;
  const avgDailyRecords = activeDays > 0 ? records.length / activeDays : 0;
  const avgDailyDurationMs = activeDays > 0 ? totalDurationMs / activeDays : 0;
  const avgDailyTimeRatio = avgDailyDurationMs / awakeDurationMs;

  const stabilityScore = clamp(
    (streak / Math.max(1, dateRange.length)) * 45 +
    (clamp(avgDailyRecords / 8, 0, 1) * 25) +
    (avgDailyTimeRatio * 30),
    0,
    100
  );

  const balanceRatio = normalizedEntropyFromRatios(categoryTotals.totals.map(item => Number(item?.ratio || 0)));
  const balanceScore = clamp(balanceRatio * 100, 0, 100);

  const personality = buildPersonality({
    categoryTotals: categoryTotals.totals,
    attention: {
      avgRecordDurationMinutes: Number(minutes(avgDurationMs).toFixed(1)),
      shortRecordRatio: Number((shortCount / Math.max(1, records.length)).toFixed(4)),
      longRecordRatio: Number((longCount / Math.max(1, records.length)).toFixed(4)),
    },
  }, records.length);

  const concentrationScore = clamp(Number(personality?.metrics?.concentrationScore || 0), 0, 100);

  const qualityScore = clamp(
    (concentrationScore * Number(weights.concentration || 0) + stabilityScore * Number(weights.stability || 0) + balanceScore * Number(weights.balance || 0)) / 100,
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
    },
    stability: {
      streakDays: streak,
      avgDailyRecordCount: Number(avgDailyRecords.toFixed(2)),
      avgDailyTimeRatio: Number(avgDailyTimeRatio.toFixed(4)),
    },
    personality,
    scores: {
      concentration: Number(concentrationScore.toFixed(1)),
      balance: Number(balanceScore.toFixed(1)),
      stability: Number(stabilityScore.toFixed(1)),
      quality: Number(qualityScore.toFixed(1)),
      grade,
    },
  };
}

export function buildAiSummaryPayload(startDs, endDs, metricSettings) {
  const categories = getCategories();
  const records = getFinishedRecordsInRange(startDs, endDs);
  const profile = getAiSettings().profile || {};
  const awakeHours = Number(metricSettings?.awakeHours || 16);
  const normalizedWeights = {
    concentration: Number(metricSettings?.weights?.concentration || 40),
    stability: Number(metricSettings?.weights?.stability || 30),
    balance: Number(metricSettings?.weights?.balance || 30),
  };

  const core = buildCoreMetrics(records, categories, startDs, endDs, {
    weights: normalizedWeights,
    awakeHours,
  });
  const hourly = buildHourlyAverageMinutes(records, startDs, endDs);
  const highlightDays = buildHighlightDays(records, categories);
  const eventLayer = buildEventLayer(records, categories);
  const recordsWindow = buildRecordsWindow(records, categories);

  return {
    meta: {
      startDate: startDs,
      endDate: endDs,
      recordCount: records.length,
      recordInputPolicy: recordsWindow.policy,
      recordWindowCount: recordsWindow.windowCount,
      recordDroppedCount: recordsWindow.droppedCount,
      categoryCount: categories.length,
      nickname: String(profile.nickname || ''),
      occupation: String(profile.occupation || ''),
      description: String(profile.description || ''),
      weights: normalizedWeights,
      awakeHours: Number(awakeHours.toFixed(1)),
    },
    core,
    hourlyEnergy: {
      values: hourly.values,
      peakHours: hourly.peakHours,
      peakValue: Number(hourly.peakValue.toFixed(2)),
      activeDays: hourly.divisor,
    },
    eventLayer,
    recordsWindow,
    highlightDays,
  };
}
