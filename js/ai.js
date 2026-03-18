// ============================================================
// ai.js — Local mock AI summary generator
// ============================================================

function hourLabel(hour) {
  return `${String(hour).padStart(2, '0')}:00-${String((hour + 1) % 24).padStart(2, '0')}:00`;
}

function pct(value) {
  return `${(value * 100).toFixed(1)}%`;
}

function scoreLine(title, value) {
  return `- ${title}：${value}`;
}

function pickToneVariant() {
  const list = [
    '从你的记录里，我看到了很强的自我管理意识。',
    '这份记录呈现出清晰的节奏感，也有值得优化的空间。',
    '你的时间使用画像已经很完整，接下来重点是持续微调。',
  ];
  const index = Math.floor(Math.random() * list.length);
  return list[index];
}

export async function generateSummaryReport(payload, settings) {
  const kpi = payload.core.scores;
  const roi = payload.core.roi;
  const attention = payload.core.attention;
  const stability = payload.core.stability;
  const peakHours = payload.hourlyEnergy.peakHours.map(hourLabel).join('、') || '暂无明显峰值';
  const topCategories = payload.core.categoryTotals.slice(0, 3)
    .map(item => `${item.name} ${pct(item.ratio)}`)
    .join('，') || '暂无数据';

  const highlightTop = payload.highlightDays.map(day => {
    const tags = day.reasonTags.join(' / ');
    const lines = day.records.slice(0, 5).map(item => `  - ${item.startTime}-${item.endTime}｜${item.categories.join(' / ') || '未分类'}｜${item.detail || '无详情'}`);
    return [`- ${day.date}（评分 ${day.score}，${tags}）`, ...lines].join('\n');
  }).join('\n');

  const header = [
    `# 时间质量分析报告`,
    ``,
    `时间范围：${payload.meta.startDate} ~ ${payload.meta.endDate}`,
    `模型标识：${settings.modelName || 'mock-local'}`,
    ``,
    pickToneVariant(),
    ``,
    `## 关键结论`,
    scoreLine('总时间质量分', `${kpi.quality.toFixed(1)} / 100（等级 ${kpi.grade}）`),
    scoreLine('ROI（投资占比）', pct(roi.investmentRatio)),
    scoreLine('专注度', `${kpi.focus.toFixed(1)} / 100`),
    scoreLine('碎片化程度', `${kpi.fragmentation.toFixed(1)} / 100`),
    scoreLine('稳定性', `${kpi.stability.toFixed(1)} / 100`),
    ``,
    `## 结构洞察`,
    `- 类型时长占比 Top3：${topCategories}`,
    `- 高能时段：${peakHours}，峰值约 ${payload.hourlyEnergy.peakValue.toFixed(1)} 分钟/小时（按活跃日均值）`,
    `- 平均单条记录时长：${attention.avgRecordDurationMinutes.toFixed(1)} 分钟`,
    `- 短时记录占比（<15 分钟）：${pct(attention.shortRecordRatio)}；长时记录占比（>45 分钟）：${pct(attention.longRecordRatio)}`,
    `- 日均类型切换：${attention.avgDailySwitchCount.toFixed(2)} 次`,
    `- 连续记录天数：${stability.streakDays} 天；日均记录次数：${stability.avgDailyRecordCount.toFixed(2)} 次`,
    ``,
    `## 突出日 Top3`,
    highlightTop || '- 暂无突出日样本',
    ``,
    `## 可执行建议`,
    `1. 将高 ROI 类型优先放在你的高能时段（${peakHours}），把最难任务固定到这个窗口。`,
    `2. 试着把短时记录占比每周下降 5%，可通过“相近任务打包 + 单次专注至少 25 分钟”实现。`,
    `3. 如果你想把等级提升到下一档，建议优先提升稳定性：把连续记录天数目标设为当前 +3 天。`,
    ``,
    `## 说明`,
    `- 本报告为本地 Mock 生成，核心指标由本地代码预先计算后再整合文本。`,
  ];

  return {
    markdown: header.join('\n'),
  };
}
