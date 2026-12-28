// Invented entries so the Insights screen can be explored before real data exists. Never saved.
import { defaultState, emptyDay, uid } from './store.js';
import { todayStr, addDays, toNum, weekday } from './dates.js';

function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

export function sampleState() {
  const r = rng(7), gauss = () => (r() + r() + r() + r() - 2) / 0.58;
  const s = defaultState();
  const id = (list, label) => s.settings[list].find(x => x.label === label).id;
  for (const [label, when, varies] of [['Hormone therapy', 'am', false], ['Morning tablet', 'am', true], ['Daily pill', 'pm', false], ['Magnesium', 'pm', false], ['Pain relief', 'prn', false]]) s.settings.meds.push({ id: uid(), label, when, varies });
  const meds = s.settings.meds.map(m => m.id);
  const today = todayStr(), span = 170, first = addDays(today, -span + 1);
  const starts = []; let d = 9;
  for (const gapLen of [27, 24, 34, 29, 37, 26]) { starts.push(d); d += gapLen; }
  const changeDay = 96;
  let alcoholYesterday = false, missedYesterday = false;
  for (let i = 0; i < span; i++) {
    const date = addDays(first, i), day = emptyDay();
    const next = starts.find(x => x > i), last = [...starts].reverse().find(x => x <= i);
    const pre = next != null && next - i <= 8, since = last != null ? i - last : null;
    if (since != null && since < 5) day.flow = [3, 4, 3, 2, 1][since];
    const wd = weekday(date), weekend = wd === 0 || wd === 6;
    const nightSweat = r() < (pre ? 0.4 : 0.12);
    day.sleepH = Math.max(3.5, Math.min(9.5, Math.round((6.9 + gauss() * 0.9 - (pre ? 0.5 : 0) - (nightSweat ? 0.8 : 0)) * 2) / 2));
    day.sleepQ = Math.max(1, Math.min(5, Math.round(3 + (day.sleepH - 6.8) * 0.9 + gauss() * 0.5)));
    day.stress = Math.max(1, Math.min(5, Math.round((weekend ? 2 : 3.1) + gauss() * 0.9 + (pre ? 0.4 : 0))));
    const exercise = r() < 0.36, alcohol = r() < (weekend ? 0.35 : 0.1), headache = r() < (pre ? 0.3 : 0.08);
    let mood = 3.55 + (pre ? -1.25 : 0) + 0.32 * (day.sleepH - 7) - 0.3 * (day.stress - 3) + (exercise ? 0.5 : 0)
      + (alcoholYesterday ? -0.8 : 0) + (missedYesterday ? -1.1 : 0) + (headache ? -0.4 : 0) + (i > changeDay ? 0.3 : 0) + gauss() * 0.35;
    day.energy = Math.max(1, Math.min(5, Math.round(mood - 0.2 + gauss() * 0.5)));
    if (exercise) day.factors.push(id('factors', 'Exercise'));
    if (alcohol) day.factors.push(id('factors', 'Alcohol'));
    if (r() < 0.25) day.factors.push(id('factors', 'Time outdoors'));
    if (!weekend && day.stress >= 4) day.factors.push(id('factors', 'Hard work day'));
    if (headache) day.symptoms.push(id('symptoms', 'Headache'));
    if (nightSweat) day.symptoms.push(id('symptoms', 'Night sweats'));
    if (r() < 0.18) day.symptoms.push(id('symptoms', 'Hot flashes'));
    if (pre && r() < 0.5) day.symptoms.push(id('symptoms', 'Bloating'));
    if (since != null && since < 2) day.symptoms.push(id('symptoms', 'Cramps'));
    const eveningMissed = r() < 0.1;
    day.meds = [meds[0], meds[1]].filter(() => r() < 0.97);
    if (!eveningMissed) day.meds.push(meds[2], meds[3]);
    if (headache || (since != null && since < 2 && r() < 0.6)) day.meds.push(meds[4]);
    if (day.meds.includes(meds[1])) { const x = r(); if (x < 0.12) { day.amt[meds[1]] = -1; mood -= 0.7; } else if (x < 0.2) day.amt[meds[1]] = 1; }
    if (i === changeDay) day.changes.push({ id: uid(), medId: meds[0], note: 'dose raised' });
    const asleep = Math.max(3, day.sleepH - 0.2 + gauss() * 0.2);
    day.watch = { sleepH: Math.round(asleep * 100) / 100, awakeH: Math.round(Math.max(0.05, 0.35 + (nightSweat ? 0.5 : 0) + gauss() * 0.15) * 100) / 100,
      deepH: Math.round(asleep * (0.14 + gauss() * 0.02) * 100) / 100, remH: Math.round(asleep * (0.22 + gauss() * 0.03) * 100) / 100,
      rhr: Math.round(60 + (pre ? 3 : 0) + (alcoholYesterday ? 4 : 0) + gauss() * 2), hrv: Math.round(44 - (pre ? 5 : 0) - (alcoholYesterday ? 8 : 0) - 2 * (day.stress - 3) + gauss() * 4),
      temp: Math.round((36.2 + (next != null && next - i <= 13 ? 0.3 : 0) + gauss() * 0.1) * 100) / 100, tempUnit: 'C',
      exMin: Math.max(0, Math.round((exercise ? 42 : 9) + gauss() * 7)), steps: Math.max(900, Math.round((exercise ? 9800 : 5600) + gauss() * 1500)) };
    const count = r() < 0.2 ? 0 : (r() < 0.5 ? 1 : 2);
    for (let k = 0; k < count; k++) {
      const m = Math.max(1, Math.min(5, Math.round(mood + gauss() * (pre ? 0.9 : 0.4))));
      const fs = [];
      const pick = (label, p) => { if (r() < p) fs.push(id('feelings', label)); };
      if (m <= 2) { pick('Irritable', pre ? 0.8 : 0.3); pick('Anxious', pre ? 0.6 : 0.3); pick('Tearful', pre ? 0.45 : 0.1); pick('Low', 0.5); pick('Overwhelmed', 0.3); }
      else if (m === 3) { pick('Irritable', pre ? 0.5 : 0.1); pick('Anxious', 0.2); pick('Calm', 0.3); }
      else { pick('Calm', 0.5); pick('Content', 0.5); pick('Happy', 0.4); pick('Energised', 0.3); }
      day.checkins.push({ id: uid(), t: k === 0 ? '08:30' : '19:15', mood: m, feelings: fs, note: '' });
    }
    alcoholYesterday = alcohol; missedYesterday = eveningMissed;
    s.days[date] = day;
  }
  s.meta.created = first;
  return s;
}
export const _toNum = toNum;
