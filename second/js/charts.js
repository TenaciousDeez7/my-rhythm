// Small hand-drawn SVG charts. Colours: plum and honey are the two series colours, rosehip marks bleeding.
export const C = { a: '#6A4C93', b: '#B87A1E', ink: '#37222F', soft: '#7A6570', grid: '#E3D2BF', surface: '#FBF5EC', rose: '#A63D4F' };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const r1 = x => Math.round(x * 10) / 10;

// A line through mood (1 to 5) across ordered points; gaps where nothing was logged.
export function trendChart({ points, xDomain, xTicks = [], bands = [], markers = [], dots = true }) {
  const W = 340, H = 190, L = 26, R = 12, T = 22, B = 26;
  const [x0, x1] = xDomain, sx = x => L + (x1 === x0 ? 0.5 : (x - x0) / (x1 - x0)) * (W - L - R), sy = y => T + (5 - y) / 4 * (H - T - B);
  let g = '';
  for (const b of bands) {
    const bx = Math.max(L, sx(b.x0)), bw = Math.min(W - R, sx(b.x1)) - bx;
    if (bw > 0) g += `<rect x="${r1(bx)}" y="${T}" width="${r1(bw)}" height="${H - T - B}" fill="${C.rose}" opacity="0.13" rx="3"/>` +
      (b.label ? `<text x="${r1(bx + bw / 2)}" y="${T - 7}" text-anchor="middle" class="ct-note">${esc(b.label)}</text>` : '');
  }
  for (let y = 1; y <= 5; y++) g += `<line x1="${L}" x2="${W - R}" y1="${sy(y)}" y2="${sy(y)}" stroke="${C.grid}" stroke-width="1"/><text x="${L - 8}" y="${sy(y) + 4}" text-anchor="end" class="ct-axis">${y}</text>`;
  for (const m of markers) {
    const mx = r1(sx(m.x)), end = m.anchor || (mx > W - 60 ? 'end' : (mx < 60 ? 'start' : 'middle'));
    g += `<line x1="${mx}" x2="${mx}" y1="${T}" y2="${H - B}" stroke="${C.ink}" stroke-width="1" stroke-dasharray="3 3"/><text x="${mx}" y="${T - 7}" text-anchor="${end}" class="ct-note">${esc(m.label)}</text>`;
  }
  let path = '', pen = false;
  for (const p of points) { if (p.y == null) { pen = false; continue; } path += `${pen ? 'L' : 'M'}${r1(sx(p.x))} ${r1(sy(p.y))}`; pen = true; }
  g += `<path d="${path}" fill="none" stroke="${C.a}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
  const live = points.filter(p => p.y != null);
  if (dots && live.length <= 45) for (const p of live) g += `<circle cx="${r1(sx(p.x))}" cy="${r1(sy(p.y))}" r="4" fill="${C.a}" stroke="${C.surface}" stroke-width="2"/>`;
  else points.forEach((p, i) => { // a lone logged day between gaps would otherwise be invisible
    if (p.y != null && (points[i - 1]?.y ?? null) == null && (points[i + 1]?.y ?? null) == null) g += `<circle cx="${r1(sx(p.x))}" cy="${r1(sy(p.y))}" r="2.5" fill="${C.a}"/>`;
  });
  xTicks.forEach((t, i) => { g += `<text x="${r1(sx(t.x))}" y="${H - 7}" text-anchor="${i === 0 ? 'start' : (i === xTicks.length - 1 ? 'end' : 'middle')}" class="ct-axis">${esc(t.label)}</text>`; });
  g += `<g class="ct-hover" visibility="hidden"><line y1="${T}" y2="${H - B}" stroke="${C.soft}" stroke-width="1"/><circle r="5.5" fill="${C.a}" stroke="${C.surface}" stroke-width="2"/></g>`;
  const data = live.map(p => ({ px: r1(sx(p.x)), py: r1(sy(p.y)), tip: p.tip, v: p.y.toFixed(1) }));
  return `<div class="chart" data-points="${esc(JSON.stringify(data))}"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Line chart of average mood, 1 to 5">${g}</svg><div class="tip" hidden></div></div>`;
}

// Two values per row, side by side on one scale.
export function dumbbellChart({ rows, domain, ticks, aLabel, bLabel, pct }) {
  const W = 340, L = 44, R = 44, T = 8, rowH = 46, H = T + rows.length * rowH + 22;
  const sx = v => L + (v - domain[0]) / (domain[1] - domain[0]) * (W - L - R), f = v => pct ? `${Math.round(v)}%` : v.toFixed(1);
  let g = '';
  for (const t of ticks) g += `<line x1="${sx(t)}" x2="${sx(t)}" y1="${T}" y2="${H - 20}" stroke="${C.grid}" stroke-width="1"/><text x="${sx(t)}" y="${H - 5}" text-anchor="middle" class="ct-axis">${pct ? t + '%' : t}</text>`;
  rows.forEach((row, i) => {
    const y = T + i * rowH + 30, ax = sx(row.a), bx = sx(row.b), aLeft = ax <= bx;
    g += `<text x="10" y="${y - 16}" class="ct-row">${esc(row.label)}</text>`;
    g += `<line x1="${r1(ax)}" x2="${r1(bx)}" y1="${y}" y2="${y}" stroke="${C.soft}" stroke-width="2" opacity="0.5"/>`;
    g += `<circle cx="${r1(bx)}" cy="${y}" r="6.5" fill="${C.b}" stroke="${C.surface}" stroke-width="2"/><circle cx="${r1(ax)}" cy="${y}" r="6.5" fill="${C.a}" stroke="${C.surface}" stroke-width="2"/>`;
    const lab = (x, v, left) => `<text x="${r1(x + (left ? -11 : 11))}" y="${y + 4}" text-anchor="${left ? 'end' : 'start'}" class="ct-val">${f(v)}</text>`;
    if (Math.abs(ax - bx) < 6) g += `<text x="${r1(ax)}" y="${y - 12}" text-anchor="middle" class="ct-val">${f(row.a)}</text>`;
    else g += lab(ax, row.a, aLeft) + lab(bx, row.b, !aLeft);
  });
  const legend = `<div class="legend"><span><i style="background:${C.a}"></i>${esc(aLabel)}</span><span><i style="background:${C.b}"></i>${esc(bLabel)}</span></div>`;
  return `${legend}<div class="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(aLabel)} compared with ${esc(bLabel)}">${g}</svg></div>`;
}

// Columns from zero, for counts such as cycle length.
export function columnChart({ items, unit }) {
  const W = 340, H = 170, L = 8, R = 8, T = 22, B = 24, max = Math.max(...items.map(i => i.value)) * 1.08;
  const slot = (W - L - R) / items.length, bw = Math.min(30, slot - 6);
  let g = `<line x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}" stroke="${C.grid}" stroke-width="1"/>`;
  items.forEach((it, i) => {
    const h = it.value / max * (H - T - B), x = L + slot * i + (slot - bw) / 2, y = H - B - h;
    g += `<path d="M${r1(x)} ${H - B}V${r1(y + 4)}q0 -4 4 -4h${r1(bw - 8)}q4 0 4 4V${H - B}z" fill="${C.a}"/>`;
    g += `<text x="${r1(x + bw / 2)}" y="${r1(y - 6)}" text-anchor="middle" class="ct-val">${it.value}</text>`;
    g += `<text x="${r1(x + bw / 2)}" y="${H - 7}" text-anchor="middle" class="ct-axis">${esc(it.label)}</text>`;
  });
  return `<div class="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Column chart in ${esc(unit)}">${g}</svg></div>`;
}

export function drawChart(spec) {
  if (!spec) return '';
  return spec.type === 'trend' ? trendChart(spec) : spec.type === 'dumbbell' ? dumbbellChart(spec) : columnChart(spec);
}

// Touch or hover a line chart to read the nearest day.
export function wireCharts(root) {
  root.querySelectorAll('.chart[data-points]').forEach(el => {
    if (el.dataset.wired) return; el.dataset.wired = '1';
    const pts = JSON.parse(el.dataset.points), svg = el.querySelector('svg'), hover = el.querySelector('.ct-hover'), tip = el.querySelector('.tip');
    if (!pts.length) return;
    const show = e => {
      const box = svg.getBoundingClientRect(), vx = (e.clientX - box.left) / box.width * 340;
      let best = pts[0]; for (const p of pts) if (Math.abs(p.px - vx) < Math.abs(best.px - vx)) best = p;
      hover.setAttribute('visibility', 'visible');
      hover.querySelector('line').setAttribute('x1', best.px); hover.querySelector('line').setAttribute('x2', best.px);
      hover.querySelector('circle').setAttribute('cx', best.px); hover.querySelector('circle').setAttribute('cy', best.py);
      tip.hidden = false; tip.innerHTML = `<b>${best.v}</b> ${esc(best.tip || '')}`;
      const left = best.px / 340 * box.width;
      tip.style.left = `${Math.max(4, Math.min(box.width - tip.offsetWidth - 4, left - tip.offsetWidth / 2))}px`;
    };
    const hide = () => { hover.setAttribute('visibility', 'hidden'); tip.hidden = true; };
    el.addEventListener('pointerdown', show); el.addEventListener('pointermove', show); el.addEventListener('pointerleave', hide);
  });
}
