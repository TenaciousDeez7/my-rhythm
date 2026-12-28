// Works out which logged things move with mood. Pure functions: no screen, no storage.
import { toNum, fromNum, shortDate } from './dates.js';

const mean = a => a.reduce((s, x) => s + x, 0) / a.length;
const variance = a => { if (a.length < 2) return 0; const m = mean(a); return a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1); };
export const f1 = x => (Math.round(x * 10) / 10).toFixed(1);
const pct = x => `${Math.round(x * 100)}%`;
const moods = rows => rows.filter(r => r.mood != null).map(r => r.mood);

// Difference between two groups of days, with a rough measure of how far it stands out from day-to-day noise.
function welch(a, b) {
  const ma = mean(a), mb = mean(b), diff = ma - mb;
  const se = Math.sqrt(variance(a) / a.length + variance(b) / b.length);
  const t = se > 0 ? diff / se : (diff === 0 ? 0 : Math.sign(diff) * 9);
  return { ma, mb, na: a.length, nb: b.length, diff, t };
}
function pearson(xs, ys) {
  const n = xs.length, mx = mean(xs), my = mean(ys);
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; syy += (ys[i] - my) ** 2; }
  if (!sxx || !syy) return { r: 0, t: 0, n };
  const r = sxy / Math.sqrt(sxx * syy);
  return { r, t: Math.abs(r) >= 1 ? 9 * Math.sign(r) : r * Math.sqrt((n - 2) / (1 - r * r)), n };
}
// The app runs dozens of comparisons, so the bar is set high to keep chance findings rare.
const confOf = t => { const a = Math.abs(t); return a >= 3.5 ? 'strong' : a >= 2.6 ? 'likely' : a >= 2 ? 'hint' : null; };
const MIN_GROUP = 4, MIN_DIFF = 0.3;

// Keep acronyms such as HRT as typed; lower-case ordinary words mid-sentence.
const mid = label => (/^[A-Z0-9\s-]+$/.test(label) || /^[A-Z][a-z]*[A-Z]/.test(label)) ? label : label.charAt(0).toLowerCase() + label.slice(1);

// A period starts on a day of light-or-heavier bleeding with none in the 7 days before it.
export function periodStarts(rows) {
  const starts = []; let last = -Infinity;
  for (const r of rows) if (r.flow >= 2) { if (r.n - last > 7) starts.push(r.n); last = r.n; }
  return starts;
}

export function buildSeries(state) {
  const rows = [];
  for (const date of Object.keys(state.days).sort()) {
    const d = state.days[date];
    const ms = (d.checkins || []).map(c => c.mood).filter(Boolean);
    const feelings = new Set();
    (d.checkins || []).forEach(c => (c.feelings || []).forEach(f => feelings.add(f)));
    const w = { ...(d.watch || {}) };
    rows.push({
      date, n: toNum(date), w,
      mood: ms.length ? mean(ms) : null,
      lo: ms.length ? Math.min(...ms) : null, hi: ms.length ? Math.max(...ms) : null,
      swing: ms.length > 1 ? Math.max(...ms) - Math.min(...ms) : null,
      checkins: ms.length,
      sleepH: d.sleepH ?? (w.sleepH != null ? Math.round(w.sleepH * 10) / 10 : null), sleepQ: d.sleepQ ?? null, energy: d.energy ?? null, stress: d.stress ?? null,
      flow: d.flow || 0,
      symptoms: new Set(d.symptoms || []), factors: new Set(d.factors || []), meds: new Set(d.meds || []),
      feelings, changes: d.changes || [], amt: d.amt || {},
    });
  }
  // Wrist temperature only means something against the wearer's own recent nights.
  const temps = [];
  for (const r of rows) if (r.w.temp != null) {
    if (temps.length >= 5) { const recent = temps.slice(-30).sort((a, b) => a - b); r.w.tempDev = r.w.temp - recent[Math.floor(recent.length / 2)]; }
    temps.push(r.w.temp);
  }
  const starts = periodStarts(rows);
  let si = -1;
  for (const r of rows) {
    while (si + 1 < starts.length && starts[si + 1] <= r.n) si++;
    r.cycleDay = si >= 0 ? r.n - starts[si] + 1 : null;
    r.toNext = si + 1 < starts.length ? starts[si + 1] - r.n : null;
    r.pre = r.toNext != null && r.toNext <= 7;                              // week before a period
    r.post = !r.pre && r.cycleDay != null && r.cycleDay >= 5 && r.cycleDay <= 11; // week after bleeding
    r.other = !r.pre && ((r.toNext != null && r.toNext > 7) || (r.toNext == null && r.cycleDay != null && r.cycleDay <= 11));
    const a = r.toNext != null && r.toNext <= 14 ? -r.toNext : null;
    const b = r.cycleDay != null && r.cycleDay <= 14 ? r.cycleDay - 1 : null;
    r.rel = a != null && b != null ? (r.toNext <= 7 ? a : b) : (a ?? b);
  }
  return { rows, starts, byN: new Map(rows.map(r => [r.n, r])) };
}

// Does a gap survive once the week before a period is set aside?
function overlapNote(S, withRows, withoutRows, raw) {
  if (S.rows.filter(r => r.pre && r.mood != null).length < MIN_GROUP) return '';
  let num = 0, den = 0;
  for (const key of ['pre', 'other']) {
    const a = moods(withRows.filter(r => r[key])), b = moods(withoutRows.filter(r => r[key]));
    if (a.length >= 2 && b.length >= 2) { const w = a.length + b.length; num += (mean(a) - mean(b)) * w; den += w; }
  }
  if (!den) return '';
  const adj = num / den;
  return Math.abs(adj) < 0.5 * Math.abs(raw) || Math.sign(adj) !== Math.sign(raw)
    ? ' Most of this gap fades once the week before your period is set aside, so the two probably overlap.'
    : ' It holds up outside the week before your period too.';
}

function pairChart(aLabel, bLabel, a, b) {
  return { type: 'dumbbell', rows: [{ label: 'Average mood', a, b }], domain: [1, 5], ticks: [1, 2, 3, 4, 5], aLabel, bLabel };
}
const pairTable = (aLabel, bLabel, w) => ({ head: ['', 'Average mood', 'Days'], rows: [[aLabel, f1(w.ma), w.na], [bLabel, f1(w.mb), w.nb]] });
const dir = d => d < 0 ? 'lower' : 'higher';
const gap = w => `${f1(Math.abs(w.diff))} ${dir(w.diff)}`;
const pairNums = w => `(${f1(w.ma)} against ${f1(w.mb)})`;

function cycleFinding(S) {
  const { rows, starts } = S;
  if (starts.length < 2) return null;
  const pre = moods(rows.filter(r => r.pre)), post = moods(rows.filter(r => r.post));
  if (pre.length < MIN_GROUP || post.length < MIN_GROUP) return null;
  const w = welch(pre, post);
  let cycles = 0, lower = 0; const trows = [];
  for (let i = 1; i < starts.length; i++) {
    const a = moods(rows.filter(r => r.post && r.n >= starts[i - 1] && r.n < starts[i]));
    const b = moods(rows.filter(r => r.pre && r.n >= starts[i] - 7 && r.n < starts[i]));
    if (a.length >= 2 && b.length >= 2) {
      cycles++; if (mean(b) < mean(a) - MIN_DIFF) lower++;
      trows.push([`Cycle from ${shortDate(fromNum(starts[i - 1]))}`, f1(mean(b)), f1(mean(a))]);
    }
  }
  const byRel = new Map();
  rows.forEach(r => { if (r.rel != null && r.mood != null) (byRel.get(r.rel) || byRel.set(r.rel, []).get(r.rel)).push(r.mood); });
  const points = [];
  for (let x = -14; x <= 13; x++) {
    const v = byRel.get(x);
    points.push({ x, y: v ? mean(v) : null, tip: x < 0 ? `${-x} day${x === -1 ? '' : 's'} before` : `Day ${x + 1} of period cycle` });
  }
  const chart = { type: 'trend', points, xDomain: [-14, 13], bands: [{ x0: -7.5, x1: -0.5, label: 'Week before' }],
    markers: [{ x: 0, label: 'Period starts', anchor: 'start' }], xTicks: [{ x: -14, label: '2 weeks before' }, { x: 0, label: 'Day 1' }, { x: 13, label: 'Day 14' }] };
  const table = { head: ['', 'Week before', 'Week after'], rows: trows };
  const conf = confOf(w.t);
  if (Math.abs(w.diff) >= MIN_DIFF && conf) {
    const seen = cycles >= 2 ? ` It showed up in ${lower} of your ${cycles} complete cycles.` : '';
    return { id: 'cycle', pin: true, conf, score: Math.abs(w.t) + 10, days: w.na + w.nb,
      sentence: `Your mood averages ${gap(w)} in the week before your period than in the week after it ${pairNums(w)}.${w.diff < 0 ? seen : ''}`,
      detail: 'The week before a period against the week after is the comparison clinicians use when assessing PMDD, and they usually ask for daily ratings across at least two cycles. Your spreadsheet export has every rating if you want to share them.',
      chart, table };
  }
  return { id: 'cycle', pin: true, conf: 'info', score: 1, days: w.na + w.nb,
    sentence: `So far your mood in the week before your period (${f1(w.ma)}) is about the same as in the week after it (${f1(w.mb)}).`,
    detail: 'This compares the 7 days before each period with days 5 to 11 after it starts.', chart, table };
}

function feelingsFinding(S, state) {
  const pre = S.rows.filter(r => r.pre && r.checkins), other = S.rows.filter(r => r.other && r.checkins);
  if (pre.length < MIN_GROUP || other.length < 8) return null;
  const hits = [];
  for (const f of state.settings.feelings) {
    const cp = pre.filter(r => r.feelings.has(f.id)).length, co = other.filter(r => r.feelings.has(f.id)).length;
    const pp = cp / pre.length, po = co / other.length;
    if (cp >= 3 && pp - po >= 0.25) hits.push({ label: f.label, pp, po });
  }
  if (!hits.length) return null;
  hits.sort((a, b) => (b.pp - b.po) - (a.pp - a.po));
  const top = hits.slice(0, 4);
  const parts = top.slice(0, 2).map(h => `${mid(h.label)} on ${pct(h.pp)} of days (${pct(h.po)} at other times)`);
  return { id: 'feelings-pre', conf: top[0].pp - top[0].po >= 0.4 ? 'strong' : 'likely', score: 2.5 + (top[0].pp - top[0].po) * 4, days: pre.length + other.length,
    sentence: `In the week before your period you log ${parts.join(', and ')}.`,
    detail: 'Each feeling counts once per day, however many check-ins mention it.',
    chart: { type: 'dumbbell', rows: top.map(h => ({ label: h.label, a: h.pp * 100, b: h.po * 100 })), domain: [0, 100], ticks: [0, 25, 50, 75, 100], pct: true, aLabel: 'Week before period', bLabel: 'Other days' },
    table: { head: ['Feeling', 'Week before', 'Other days'], rows: top.map(h => [h.label, pct(h.pp), pct(h.po)]) } };
}

function swingFinding(S) {
  const a = S.rows.filter(r => r.pre && r.swing != null).map(r => r.swing), b = S.rows.filter(r => r.other && r.swing != null).map(r => r.swing);
  if (a.length < MIN_GROUP || b.length < MIN_GROUP) return null;
  const w = welch(a, b), conf = confOf(w.t);
  if (!conf || Math.abs(w.diff) < MIN_DIFF) return null;
  return { id: 'swing', conf, score: Math.abs(w.t), days: w.na + w.nb,
    sentence: `Your mood swings ${w.diff > 0 ? 'more' : 'less'} within a day in the week before your period: ${f1(w.ma)} points between check-ins, against ${f1(w.mb)} at other times.`,
    detail: 'This uses days with two or more check-ins and measures the gap between the highest and lowest rating.',
    chart: { type: 'dumbbell', rows: [{ label: 'Gap between check-ins', a: w.ma, b: w.mb }], domain: [0, 4], ticks: [0, 1, 2, 3, 4], aLabel: 'Week before period', bLabel: 'Other days' },
    table: { head: ['', 'Average gap', 'Days'], rows: [['Week before period', f1(w.ma), w.na], ['Other days', f1(w.mb), w.nb]] } };
}

function sleepFinding(S, out) {
  const rows = S.rows.filter(r => r.sleepH != null && r.mood != null);
  if (!rows.length) return null;
  const bins = [['Under 5h', 0, 5], ['5 to 6h', 5, 6], ['6 to 7h', 6, 7], ['7 to 8h', 7, 8], ['8h or more', 8, 99]];
  const binned = bins.map(([label, lo, hi]) => ({ label, v: moods(rows.filter(r => r.sleepH >= lo && r.sleepH < hi)) }));
  const points = binned.map((b, i) => ({ x: i, y: b.v.length ? mean(b.v) : null, tip: `${b.label} (${b.v.length} nights)` }));
  const chart = { type: 'trend', points, xDomain: [0, 4], xTicks: [{ x: 0, label: 'Under 5h' }, { x: 2, label: '6 to 7h' }, { x: 4, label: '8h or more' }] };
  const table = { head: ['Sleep', 'Average mood', 'Nights'], rows: binned.map(b => [b.label, b.v.length ? f1(mean(b.v)) : 'none', b.v.length]) };
  const short = rows.filter(r => r.sleepH < 6), long = rows.filter(r => r.sleepH >= 7);
  if (short.length >= MIN_GROUP && long.length >= MIN_GROUP) {
    const w = welch(moods(short), moods(long)), conf = confOf(w.t);
    if (conf && Math.abs(w.diff) >= MIN_DIFF) {
      return { id: 'sleep', conf, score: Math.abs(w.t), days: rows.length,
        sentence: `After nights under 6 hours of sleep, your mood averages ${gap(w)} than after 7 hours or more ${pairNums(w)}.${overlapNote(S, short, long, w.diff)}`,
        detail: 'Sleep is the night before the day you rated.', chart, table };
    }
    out.noLink.push('Hours of sleep'); return null;
  }
  if (rows.length >= 10) {
    const p = pearson(rows.map(r => r.sleepH), rows.map(r => r.mood)), conf = confOf(p.t);
    if (conf && Math.abs(p.r) >= 0.3) {
      return { id: 'sleep', conf, score: Math.abs(p.t), days: rows.length,
        sentence: p.r > 0 ? 'Your mood tends to be better after longer nights of sleep.' : 'Your mood tends to be lower after longer nights of sleep.',
        detail: 'Sleep is the night before the day you rated.', chart, table };
    }
    out.noLink.push('Hours of sleep'); return null;
  }
  out.gathering.push('Hours of sleep'); return null;
}

function scaleFinding(S, key, name, out) {
  const rows = S.rows.filter(r => r[key] != null && r.mood != null);
  if (!rows.length) return null;
  const low = rows.filter(r => r[key] <= 2), high = rows.filter(r => r[key] >= 4);
  if (low.length < MIN_GROUP || high.length < MIN_GROUP) { out.gathering.push(name); return null; }
  const w = welch(moods(high), moods(low)), conf = confOf(w.t);
  if (!conf || Math.abs(w.diff) < MIN_DIFF) { out.noLink.push(name); return null; }
  const lv = [1, 2, 3, 4, 5].map(l => moods(rows.filter(r => r[key] === l)));
  const phrase = { stress: ['On high-stress days', 'on low-stress days'], energy: ['On high-energy days', 'on low-energy days'], sleepQ: ['After nights you rated as good sleep', 'after poor ones'] }[key];
  const extra = key === 'energy' ? ' Energy and mood often move together, so this may be one thing showing up twice.' : overlapNote(S, high, low, w.diff);
  return { id: key, conf, score: Math.abs(w.t), days: rows.length,
    sentence: `${phrase[0]} your mood averages ${f1(w.ma)}, against ${f1(w.mb)} ${phrase[1]}.${extra}`,
    detail: 'High means a rating of 4 or 5, low means 1 or 2.',
    chart: { type: 'trend', points: lv.map((v, i) => ({ x: i + 1, y: v.length ? mean(v) : null, tip: `${name} ${i + 1} (${v.length} days)` })), xDomain: [1, 5],
      xTicks: [{ x: 1, label: '1 low' }, { x: 3, label: '3' }, { x: 5, label: '5 high' }] },
    table: { head: [name, 'Average mood', 'Days'], rows: lv.map((v, i) => [i + 1, v.length ? f1(mean(v)) : 'none', v.length]) } };
}

function tagFindings(S, state, out) {
  const found = [];
  const logged = S.rows.filter(r => r.mood != null);
  for (const group of ['symptoms', 'factors']) {
    for (const it of state.settings[group]) {
      const used = S.rows.filter(r => r[group].has(it.id));
      if (!used.length) continue;
      const withR = logged.filter(r => r[group].has(it.id)), withoutR = logged.filter(r => !r[group].has(it.id));
      const cands = [];
      if (withR.length >= MIN_GROUP && withoutR.length >= MIN_GROUP) cands.push({ lag: 0, a: withR, b: withoutR, w: welch(moods(withR), moods(withoutR)) });
      if (group === 'factors') { // the day after
        const nextOf = rs => rs.map(r => S.byN.get(r.n + 1)).filter(r => r && r.mood != null);
        const a = nextOf(used), b = nextOf(S.rows.filter(r => !r[group].has(it.id)));
        if (a.length >= MIN_GROUP && b.length >= MIN_GROUP) cands.push({ lag: 1, a, b, w: welch(moods(a), moods(b)) });
      }
      if (!cands.length) { out.gathering.push(it.label); continue; }
      cands.sort((x, y) => Math.abs(y.w.t) - Math.abs(x.w.t));
      const c = cands[0], w = c.w, conf = confOf(w.t);
      if (!conf || Math.abs(w.diff) < MIN_DIFF) { out.noLink.push(it.label); continue; }
      const name = mid(it.label);
      let sentence, aLabel, bLabel;
      if (c.lag === 1) {
        sentence = `The day after ${name}, your mood averages ${gap(w)} ${pairNums(w)}.`;
        aLabel = `Day after ${name}`; bLabel = 'Other days';
      } else {
        sentence = `Your mood averages ${gap(w)} on days you logged ${name} ${pairNums(w)}.`;
        aLabel = `Days with ${name}`; bLabel = `Days without`;
      }
      sentence += overlapNote(S, c.a, c.b, w.diff);
      found.push({ id: `${group}-${it.id}`, conf, score: Math.abs(w.t), days: w.na + w.nb, sentence,
        detail: group === 'symptoms' ? 'A symptom and a low mood on the same day can share a cause, so read this as "these travel together".' : '',
        chart: pairChart(aLabel, bLabel, w.ma, w.mb), table: pairTable(aLabel, bLabel, w) });
    }
  }
  return found;
}

const MED_NOTE = 'Missed doses and hard days can go together for other reasons, so treat this as something to raise with your prescriber, not a verdict.';

// Medications: missed morning or evening groups, single items, as-needed items, and amounts that vary.
function medFindings(S, state, out) {
  const found = [], meds = state.settings.meds, hasMood = r => r && r.mood != null;
  if (!meds.length) return found;
  const span = new Map(); // first and last day each item was ticked
  for (const r of S.rows) for (const id of r.meds) { const sp = span.get(id); if (sp) sp[1] = r.n; else span.set(id, [r.n, r.n]); }
  const due = (m, n) => { const sp = span.get(m.id); return !!sp && n >= sp[0] && (!m.archived || n <= sp[1]); };
  const next = rs => rs.map(r => S.byN.get(r.n + 1)).filter(hasMood);
  const sig = rs => rs.map(r => r.n).join(',');
  const seen = new Set();
  // a = the unusual days, b = the comparison days; tries the same day and, if asked, the day after
  const test = (a, b, lagToo) => {
    const cands = [];
    const a0 = a.filter(hasMood), b0 = b.filter(hasMood);
    if (a0.length >= MIN_GROUP && b0.length >= MIN_GROUP) cands.push({ lag: 0, a: a0, b: b0, w: welch(moods(a0), moods(b0)) });
    if (lagToo) { const a1 = next(a), b1 = next(b); if (a1.length >= MIN_GROUP && b1.length >= MIN_GROUP) cands.push({ lag: 1, a: a1, b: b1, w: welch(moods(a1), moods(b1)) }); }
    cands.sort((x, y) => Math.abs(y.w.t) - Math.abs(x.w.t));
    return cands[0] || null;
  };
  const report = (id, name, c, same, after, aLabel, bLabel, detail = MED_NOTE) => {
    if (!c) { out.gathering.push(name); return; }
    const conf = confOf(c.w.t);
    if (!conf || Math.abs(c.w.diff) < MIN_DIFF) { out.noLink.push(name); return; }
    found.push({ id, conf, score: Math.abs(c.w.t), days: c.w.na + c.w.nb,
      sentence: `${c.lag ? after(c.w) : same(c.w)}${overlapNote(S, c.a, c.b, c.w.diff)}`, detail,
      chart: pairChart(c.lag ? `Day after: ${aLabel}` : aLabel, c.lag ? 'Other days' : bLabel, c.w.ma, c.w.mb),
      table: pairTable(c.lag ? `Day after: ${aLabel}` : aLabel, c.lag ? 'Other days' : bLabel, c.w) });
  };

  for (const [when, word] of [['am', 'morning'], ['pm', 'evening']]) {
    const members = meds.filter(m => m.when === when);
    if (members.length >= 2) {
      const missed = [], full = [];
      for (const r of S.rows) { const exp = members.filter(m => due(m, r.n)); if (exp.length) (exp.some(m => !r.meds.has(m.id)) ? missed : full).push(r); }
      if (missed.length) {
        seen.add(sig(missed));
        report(`meds-${when}`, `Missed ${word} medications`, test(missed, full, true),
          w => `On the ${w.na} days you missed some of your ${word} medications, your mood averaged ${gap(w)} ${pairNums(w)}.`,
          w => `The day after missing some of your ${word} medications, your mood averages ${gap(w)} ${pairNums(w)}.`,
          `Missed ${word} medications`, `Took them all`);
      }
    }
    for (const m of members) {
      const rows = S.rows.filter(r => due(m, r.n)), without = rows.filter(r => !r.meds.has(m.id)), withR = rows.filter(r => r.meds.has(m.id));
      if (!without.length || seen.has(sig(without))) continue; // never missed, or already covered by its group
      const name = mid(m.label);
      report(`meds-${m.id}`, `Missed ${name}`, test(without, withR, true),
        w => `On the ${w.na} days without ${name}, your mood averaged ${gap(w)} ${pairNums(w)}.`,
        w => `The day after a day without ${name}, your mood averages ${gap(w)} ${pairNums(w)}.`,
        `Days without ${name}`, `Days with ${name}`);
    }
  }
  for (const m of meds.filter(x => x.when === 'prn')) {
    const withR = S.rows.filter(r => r.meds.has(m.id)), without = S.rows.filter(r => !r.meds.has(m.id));
    if (!withR.length) continue;
    const name = mid(m.label);
    report(`meds-${m.id}`, m.label, test(withR, without, true),
      w => `On days you took ${name}, your mood averages ${gap(w)} ${pairNums(w)}.`,
      w => `The day after taking ${name}, your mood averages ${gap(w)} ${pairNums(w)}.`,
      `Days with ${name}`, `Days without`,
      'Something taken as needed is often taken because the day is already hard, so a lower mood here does not mean it made things worse.');
  }
  for (const m of meds.filter(x => x.varies)) {
    const taken = S.rows.filter(r => r.meds.has(m.id)), usual = taken.filter(r => !r.amt[m.id]), name = mid(m.label);
    for (const [k, word] of [[-1, 'less'], [1, 'more']]) {
      const rows = taken.filter(r => r.amt[m.id] === k);
      if (!rows.length) continue;
      report(`amt-${m.id}-${word}`, `${m.label} (${word} than usual)`, test(rows, usual, false),
        w => `On days you took ${word} ${name} than usual, your mood averages ${gap(w)} ${pairNums(w)}.`, null,
        `${word.charAt(0).toUpperCase() + word.slice(1)} than usual`, 'Usual amount',
        'Days on your usual amount are the comparison. If you pick a smaller or larger amount because of how the day is already going, that shows up here too.');
    }
  }
  return found;
}

const hm = h => { const m = Math.round(h * 60); return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m} minutes`; };
const WATCH = [
  ['awakeH', 'time awake in the night', hm],
  ['deepH', 'deep sleep', hm],
  ['remH', 'REM sleep', hm],
  ['rhr', 'resting heart rate', v => `${Math.round(v)} beats a minute`],
  ['hrv', 'heart rate variability', v => `${Math.round(v)} ms`],
  ['tempDev', 'overnight wrist temperature', v => `${Math.abs(v).toFixed(1)}° ${v >= 0 ? 'above' : 'below'} your usual`],
  ['exMin', 'exercise time', v => `${Math.round(v)} minutes`],
  ['steps', 'step count', v => `${Math.round(v).toLocaleString()} steps`],
];
const BODY_NOTE = 'Heart rate, heart rate variability and wrist temperature shift with illness, alcohol, poor sleep and hormones, so they usually point toward a cause and are not one themselves.';

// Watch measurements have no natural "high" or "low", so each is split by the wearer's own top and bottom third.
function watchFindings(S, out) {
  const found = [];
  for (const [key, name, show] of WATCH) {
    const rows = S.rows.filter(r => r.mood != null && r.w[key] != null);
    if (!rows.length) continue;
    const label = name.charAt(0).toUpperCase() + name.slice(1);
    if (rows.length < 12) { out.gathering.push(label); continue; }
    const vals = rows.map(r => r.w[key]).sort((a, b) => a - b);
    const lowCut = vals[Math.floor(vals.length / 3)], highCut = vals[Math.floor(vals.length * 2 / 3)];
    if (lowCut === highCut) { out.noLink.push(label); continue; }
    const high = rows.filter(r => r.w[key] >= highCut), low = rows.filter(r => r.w[key] <= lowCut);
    if (high.length < MIN_GROUP || low.length < MIN_GROUP) { out.gathering.push(label); continue; }
    const w = welch(moods(high), moods(low)), conf = confOf(w.t);
    if (!conf || Math.abs(w.diff) < MIN_DIFF) { out.noLink.push(label); continue; }
    found.push({ id: `watch-${key}`, conf, score: Math.abs(w.t), days: rows.length,
      sentence: `When your ${name} is in its highest third for you (${show(highCut)} or more), your mood averages ${gap(w)} than when it is in its lowest third ${pairNums(w)}.${overlapNote(S, high, low, w.diff)}`,
      detail: ['rhr', 'hrv', 'tempDev'].includes(key) ? BODY_NOTE : 'Measured by your watch and brought in from Apple Health.',
      chart: pairChart('Highest third', 'Lowest third', w.ma, w.mb),
      table: pairTable(`Highest third (${show(highCut)} or more)`, `Lowest third (${show(lowCut)} or less)`, w) });
  }
  return found;
}

function weekdayFinding(S, out) {
  const rows = S.rows.filter(r => r.mood != null);
  const isWe = r => { const wd = new Date(r.n * 864e5).getUTCDay(); return wd === 0 || wd === 6; };
  const we = rows.filter(isWe), wk = rows.filter(r => !isWe(r));
  if (we.length < MIN_GROUP || wk.length < MIN_GROUP) return null;
  const w = welch(moods(we), moods(wk)), conf = confOf(w.t);
  if (!conf || Math.abs(w.diff) < MIN_DIFF) { out.noLink.push('Weekday or weekend'); return null; }
  const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const by = names.map((_, i) => moods(rows.filter(r => new Date(r.n * 864e5).getUTCDay() === i)));
  const order = [1, 2, 3, 4, 5, 6, 0];
  return { id: 'weekday', conf, score: Math.abs(w.t), days: rows.length,
    sentence: `Your mood averages ${gap(w)} at weekends than on weekdays ${pairNums(w)}.`, detail: '',
    chart: { type: 'trend', points: order.map((d, i) => ({ x: i, y: by[d].length ? mean(by[d]) : null, tip: `${names[d]} (${by[d].length} days)` })), xDomain: [0, 6],
      xTicks: [{ x: 0, label: 'Mon' }, { x: 3, label: 'Thu' }, { x: 6, label: 'Sun' }] },
    table: { head: ['Day', 'Average mood', 'Days'], rows: order.map(d => [names[d], by[d].length ? f1(mean(by[d])) : 'none', by[d].length]) } };
}

function changeFindings(S, state) {
  const out = [];
  for (const r of S.rows) for (const ch of r.changes) {
    const win = (a, b) => S.rows.filter(x => x.n >= r.n + a && x.n <= r.n + b && x.mood != null);
    const before = win(-14, -1), after = win(1, 28);
    if (before.length < 5 || after.length < 5) continue;
    const w = welch(moods(after), moods(before));
    const med = state.settings.meds.find(m => m.id === ch.medId);
    const what = `${med ? mid(med.label) : 'a medication'}${ch.note ? ` (${ch.note})` : ''}`;
    const verdict = Math.abs(w.diff) < MIN_DIFF ? `your mood averaged ${f1(w.ma)}, about the same as the ${f1(w.mb)} of the 2 weeks before`
      : `your mood averaged ${f1(w.ma)}, ${w.diff > 0 ? 'up' : 'down'} from ${f1(w.mb)} in the 2 weeks before`;
    const points = [];
    for (let x = -14; x <= 28; x++) { const row = S.byN.get(r.n + x); points.push({ x, y: row && row.mood != null ? row.mood : null, tip: shortDate(fromNum(r.n + x)) }); }
    out.push({ id: `change-${ch.id}`, conf: 'info', score: 1.2 + Math.abs(w.t) / 10, days: w.na + w.nb,
      sentence: `In the 4 weeks after you changed ${what} on ${shortDate(r.date)}, ${verdict}.`,
      detail: 'Where your period fell in these weeks can explain a shift like this on its own, so check the calendar before reading much into it.',
      chart: { type: 'trend', points, xDomain: [-14, 28], markers: [{ x: 0, label: 'Change' }], xTicks: [{ x: -14, label: '2 weeks before' }, { x: 0, label: shortDate(r.date) }, { x: 28, label: '4 weeks after' }] },
      table: pairTable('4 weeks after', '2 weeks before', w) });
  }
  return out;
}

function lengthFinding(S) {
  const { starts } = S;
  if (starts.length < 3) return null;
  const lens = starts.slice(1).map((s, i) => s - starts[i]).slice(-8), from = starts.slice(-lens.length - 1);
  const lo = Math.min(...lens), hi = Math.max(...lens);
  return { id: 'lengths', conf: 'info', score: 0.5, days: null,
    sentence: lo === hi ? `Your last ${lens.length} cycles each ran ${lo} days.`
      : `Your last ${lens.length} cycles ran from ${lo} to ${hi} days, averaging ${Math.round(mean(lens))}.`,
    detail: hi - lo > 7 ? 'A spread this wide makes calendar predictions unreliable, which is why this app compares weeks around the periods you log and does not forecast.' : 'Cycle length is counted from the first day of one period to the first day of the next.',
    chart: { type: 'columns', items: lens.map((v, i) => ({ label: shortDate(fromNum(from[i])), value: v })), unit: 'days' },
    table: { head: ['Cycle starting', 'Days'], rows: lens.map((v, i) => [shortDate(fromNum(from[i])), v]) } };
}

// With no period dates to go on, look for a repeating rise and fall in mood itself.
function rhythmFinding(S) {
  const rows = S.rows.filter(r => r.mood != null);
  if (S.starts.length >= 2 || rows.length < 50 || rows[rows.length - 1].n - rows[0].n < 70) return null;
  const sm = new Map();
  for (const r of rows) { const near = [-2, -1, 0, 1, 2].map(k => S.byN.get(r.n + k)).filter(x => x && x.mood != null).map(x => x.mood); sm.set(r.n, mean(near)); }
  let best = null;
  for (let lag = 18; lag <= 40; lag++) {
    const xs = [], ys = [];
    for (const [n, v] of sm) if (sm.has(n + lag)) { xs.push(v); ys.push(sm.get(n + lag)); }
    if (xs.length < 25) continue;
    const p = pearson(xs, ys);
    if (!best || p.r > best.r) best = { lag, r: p.r };
  }
  if (!best || best.r < 0.35) return null;
  return { id: 'rhythm', conf: 'hint', score: 2, days: rows.length,
    sentence: `Your mood seems to rise and fall on a rhythm of about ${best.lag} days, even without period dates to go by.`,
    detail: 'This comes from comparing each day with the days that follow it at different gaps. Log bleeding days, if you have them, to check whether the rhythm follows your cycle.', chart: null, table: null };
}

export const CONF_LABEL = { strong: 'Strong pattern', likely: 'Likely pattern', hint: 'Early hint', info: 'For reference' };

export function analyse(state) {
  const S = buildSeries(state);
  const moodDays = S.rows.filter(r => r.mood != null).length;
  const out = { series: S, moodDays, findings: [], noLink: [], gathering: [], needPeriods: S.starts.length < 2 };
  if (moodDays < 10) return out;
  const add = f => { if (f) out.findings.push(f); };
  add(cycleFinding(S));
  add(feelingsFinding(S, state));
  add(swingFinding(S));
  add(sleepFinding(S, out));
  add(scaleFinding(S, 'sleepQ', 'Sleep quality', out));
  add(scaleFinding(S, 'stress', 'Stress', out));
  add(scaleFinding(S, 'energy', 'Energy', out));
  tagFindings(S, state, out).forEach(add);
  medFindings(S, state, out).forEach(add);
  watchFindings(S, out).forEach(add);
  add(weekdayFinding(S, out));
  changeFindings(S, state).forEach(add);
  add(rhythmFinding(S));
  add(lengthFinding(S));
  out.findings.sort((a, b) => b.score - a.score);
  return out;
}
