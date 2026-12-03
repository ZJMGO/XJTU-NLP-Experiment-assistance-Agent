/* Keep the axes and labels in CSS pixels. Only the trend line scales with the plot. */
window.sequenceTrainingChart = function (rows, key, title, minimum, maximum, format) {
  const left = 4, right = 96, top = 12, bottom = 112;
  const points = rows.flatMap((row, index) => {
    if (!Number.isFinite(row[key])) return [];
    const x = rows.length === 1 ? 50 : left + index * (right - left) / (rows.length - 1);
    const y = bottom - (row[key] - minimum) / (maximum - minimum || 1) * (bottom - top);
    return [{x, y, epoch: Number(row.epoch), value: row[key]}];
  });
  const stride = Math.max(1, Math.ceil((points.length - 1) / 5));
  const markers = points.map(({x, y, epoch, value}, index) => {
    const label = index === points.length - 1 || (index % stride === 0 && points.length - 1 - index >= stride);
    return `<circle cx="${x}%" cy="${y}" r="3"><title>第 ${epoch} 轮：${format(value)}</title></circle>
      ${label ? `<text x="${x}%" y="133" text-anchor="middle">${epoch}</text>` : ''}`;
  }).join('');
  return `<div class="sequence-training-plot" role="img" aria-label="${title}逐轮变化，纵轴 ${format(minimum)} 至 ${format(maximum)}，完整数据见下表">
    <div class="sequence-y-labels" aria-hidden="true"><span>${format(maximum)}</span><span>${format(minimum)}</span></div>
    <svg class="sequence-plot" width="100%" height="142" aria-hidden="true">
      <line x1="0" x2="100%" y1="${top}" y2="${top}"></line>
      <line x1="0" x2="100%" y1="${bottom}" y2="${bottom}"></line>
      <svg width="100%" height="142" viewBox="0 0 100 142" preserveAspectRatio="none">
        <polyline points="${points.map(({x,y}) => `${x},${y}`).join(' ')}" vector-effect="non-scaling-stroke"></polyline>
      </svg>
      ${markers}
    </svg>
  </div>`;
};
