// ============================================================
// chart.js — Native Canvas pie chart (zero dependencies)
// ============================================================

/**
 * Draw a pie chart on a <canvas> element.
 *
 * @param {HTMLCanvasElement} canvas
 * @param {Array<{label: string, value: number, color: string}>} slices
 * @param {number} [logicalSize] - CSS pixel size; if omitted, falls back to canvas.width
 */
export function drawPieChart(canvas, slices, logicalSize) {
  const ctx = canvas.getContext('2d');
  // Use logical (CSS) size so coordinates are correct regardless of dpr scaling
  const W = logicalSize || canvas.width;
  const H = logicalSize || canvas.height;
  ctx.clearRect(0, 0, W, H);

  const total = slices.reduce((s, sl) => s + sl.value, 0);
  if (total === 0 || slices.length === 0) return;

  const cx = W / 2;
  const cy = H / 2;
  const radius = Math.min(cx, cy) - 16;
  const innerRadius = radius * 0.48;  // donut hole

  let startAngle = -Math.PI / 2;

  slices.forEach(sl => {
    const sweep = (sl.value / total) * 2 * Math.PI;
    const endAngle = startAngle + sweep;

    // Arc (donut slice)
    ctx.beginPath();
    ctx.moveTo(cx + innerRadius * Math.cos(startAngle), cy + innerRadius * Math.sin(startAngle));
    ctx.arc(cx, cy, radius, startAngle, endAngle);
    ctx.arc(cx, cy, innerRadius, endAngle, startAngle, true);
    ctx.closePath();
    ctx.fillStyle = sl.color;
    ctx.fill();

    // Thin separator line
    ctx.beginPath();
    ctx.moveTo(cx + innerRadius * Math.cos(startAngle), cy + innerRadius * Math.sin(startAngle));
    ctx.lineTo(cx + radius * Math.cos(startAngle), cy + radius * Math.sin(startAngle));
    ctx.strokeStyle = 'rgba(0,0,0,0.25)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    startAngle = endAngle;
  });

  // Center text: total duration
  const totalMin = Math.round(total / 60);
  let centerText, subText;
  if (totalMin < 60) {
    centerText = String(totalMin);
    subText = '分钟';
  } else {
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    centerText = m > 0 ? `${h}h${m}m` : `${h}`;
    subText = m > 0 ? '' : '小时';
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Canvas doesn't support CSS variables — resolve from body class
  const isDark = document.body.classList.contains('theme-dark');
  const colorPrimary   = isDark ? '#e8e8f0' : '#1a1a2e';
  const colorSecondary = isDark ? '#8888aa' : '#5a5a7a';

  ctx.fillStyle = colorPrimary;
  let centerFontSize = Math.round(radius * 0.24);
  const minCenterFontSize = 12;
  const maxCenterTextWidth = innerRadius * 1.6;
  while (centerFontSize > minCenterFontSize) {
    ctx.font = `bold ${centerFontSize}px -apple-system, sans-serif`;
    if (ctx.measureText(centerText).width <= maxCenterTextWidth) break;
    centerFontSize -= 1;
  }
  ctx.font = `bold ${centerFontSize}px -apple-system, sans-serif`;
  ctx.fillText(centerText, cx, cy - 8);

  ctx.fillStyle = colorSecondary;
  ctx.font = `${Math.round(radius * 0.14)}px -apple-system, sans-serif`;
  ctx.fillText(subText, cx, cy + radius * 0.2);
}
