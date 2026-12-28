// Reads the text file made by the "My Rhythm health" Shortcut and turns it into one summary per day.
// Each line is: Type|Start Date|End Date|Value|Unit. The reader is forgiving about names, dates and units.
import { ymd } from './dates.js';

const HOUR = 36e5;

function parseDate(s) {
  if (!s) return null;
  s = s.replace(/[\u202f\u00a0]/g, ' ').trim();
  let t = Date.parse(s);
  if (isNaN(t)) t = Date.parse(s.replace(' at ', ' '));
  return isNaN(t) ? null : t;
}
function parseNum(s) {
  if (s == null) return null;
  s = String(s).trim().replace(/[^\d.,-]/g, '');
  if (!s) return null;
  s = /^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.');
  const v = parseFloat(s);
  return isNaN(v) ? null : v;
}
function stage(value) {
  const v = String(value).toLowerCase();
  if (v.includes('in bed') || v === '0') return 'inbed';
  if (v.includes('awake') || v === '2') return 'awake';
  if (v.includes('rem') || v === '5') return 'rem';
  if (v.includes('core') || v === '3') return 'core';
  if (v.includes('deep') || v === '4') return 'deep';
  if (v.includes('asleep') || v.includes('unspecified') || v === '1') return 'asleep';
  return null;
}
function kindOf(type, value, unit) {
  const t = type.toLowerCase(), u = unit.toLowerCase();
  if (t.includes('temperature')) return 'temp';
  if (t.includes('sleep')) return 'sleep';
  if (t.includes('resting')) return 'rhr';
  if (t.includes('variability')) return 'hrv';
  if (t.includes('exercise')) return 'ex';
  if (t.includes('step')) return 'steps';
  // no usable type name: go by the unit, or by a sleep stage word in the value
  if (u.includes('°') || u.includes('deg')) return 'temp';
  if (u === 'ms') return 'hrv';
  if (u.includes('/min') || u === 'bpm') return 'rhr';
  if (u === 'min') return 'ex';
  if (u === 'count' || u === 'steps') return 'steps';
  if (isNaN(parseFloat(value)) && stage(value)) return 'sleep';
  return null;
}
// Total length of a set of time spans, counting overlapping stretches once.
function unionHours(spans) {
  if (!spans.length) return 0;
  spans = [...spans].sort((a, b) => a[0] - b[0]);
  let total = 0, [s, e] = spans[0];
  for (const [a, b] of spans.slice(1)) { if (a <= e) e = Math.max(e, b); else { total += e - s; s = a; e = b; } }
  return (total + e - s) / HOUR;
}
const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
const round = (v, p) => Math.round(v * p) / p;

export function parseHealth(text) {
  const raw = new Map(), count = { sleep: 0, rhr: 0, hrv: 0, temp: 0, ex: 0, steps: 0 };
  let unknown = 0, lines = 0, firstSleep = null, sample = null;
  const skip = line => { unknown++; if (!sample) sample = line.slice(0, 140); };
  const bucket = date => raw.get(date) || raw.set(date, { sleep: {}, rhr: [], hrv: [], temp: [], ex: [], steps: [] }).get(date);
  for (const line of String(text).split(/\r?\n/)) {
    if (!line.trim()) continue;
    lines++;
    const p = line.split(line.includes('|') ? '|' : '\t').map(x => x.trim());
    if (p.length < 4) { skip(line); continue; }
    const [type, startS, endS, value, unit = ''] = p, start = parseDate(startS), end = parseDate(endS) ?? start;
    const kind = start == null ? null : kindOf(type, value, unit);
    if (!kind) { skip(line); continue; }
    if (kind === 'sleep') {
      const st = stage(value);
      if (!st || end <= start) { skip(line); continue; }
      // a night belongs to the morning it ends on: anything starting after 6pm counts toward the next day
      const date = ymd(new Date(start + 6 * HOUR));
      (bucket(date).sleep[st] ||= []).push([start, end]);
      if (firstSleep == null || date < firstSleep) firstSleep = date;
    } else {
      const v = parseNum(value);
      if (v == null) { skip(line); continue; }
      const date = ymd(new Date(kind === 'temp' ? start + 6 * HOUR : start));
      bucket(date)[kind].push(kind === 'temp' ? { v, unit } : v);
    }
    count[kind]++;
  }
  const days = new Map(), have = { sleep: 0, heart: 0, temp: 0, activity: 0 };
  for (const [date, b] of raw) {
    const w = {}, s = b.sleep;
    const staged = [...(s.core || []), ...(s.deep || []), ...(s.rem || [])];
    const asleep = unionHours(staged.length ? staged : (s.asleep || []));
    if (asleep >= 0.5) {
      w.sleepH = round(asleep, 100);
      if (s.awake) w.awakeH = round(unionHours(s.awake), 100);
      if (staged.length) { w.deepH = round(unionHours(s.deep || []), 100); w.remH = round(unionHours(s.rem || []), 100); }
      have.sleep++;
    }
    if (b.rhr.length) w.rhr = Math.round(mean(b.rhr));
    if (b.hrv.length) w.hrv = Math.round(mean(b.hrv));
    if (b.rhr.length || b.hrv.length) have.heart++;
    if (b.temp.length) { w.temp = round(mean(b.temp.map(x => x.v)), 100); w.tempUnit = /f/i.test(b.temp[0].unit) ? 'F' : 'C'; have.temp++; }
    if (b.ex.length) w.exMin = Math.round(b.ex.reduce((x, y) => x + y, 0));
    if (b.steps.length) w.steps = Math.round(b.steps.reduce((x, y) => x + y, 0));
    if (b.ex.length || b.steps.length) have.activity++;
    if (Object.keys(w).length) days.set(date, w);
  }
  return { days, have, lines, unknown, firstSleep, sample };
}

// Put imported values onto the matching days. A newer file replaces older values for the same day.
export function mergeHealth(state, parsed, makeDay) {
  for (const [date, w] of parsed.days) {
    const day = state.days[date] || (state.days[date] = makeDay()), old = day.watch || {};
    // the oldest night in a file is often cut off part-way, so it never shortens a night already stored
    if (date === parsed.firstSleep && old.sleepH != null && w.sleepH != null && w.sleepH < old.sleepH) {
      for (const k of ['sleepH', 'awakeH', 'deepH', 'remH']) delete w[k];
    }
    day.watch = { ...old, ...w };
  }
}

export function describeImport(parsed) {
  const h = parsed.have, parts = [];
  if (h.sleep) parts.push(`${h.sleep} night${h.sleep === 1 ? '' : 's'} of sleep`);
  if (h.heart) parts.push(`${h.heart} day${h.heart === 1 ? '' : 's'} of heart data`);
  if (h.temp) parts.push(`${h.temp} wrist temperature reading${h.temp === 1 ? '' : 's'}`);
  if (h.activity) parts.push(`${h.activity} day${h.activity === 1 ? '' : 's'} of activity`);
  if (!parts.length) return null;
  const tail = parsed.unknown ? ` Lines not recognised: ${parsed.unknown} of ${parsed.lines}.` : '';
  return `Imported ${parts.join(', ')}.${tail}`;
}
