import { load, save, flush, defaultState, emptyDay, dayHasContent, normalise, uid, askToKeep, DEFAULT_COLORS } from './store.js';
import { todayStr, addDays, toNum, fromNum, fmt, shortDate, nowTime } from './dates.js';
import { analyse, buildSeries, CONF_LABEL, f1 } from './insights.js';
import { drawChart, trendChart, wireCharts } from './charts.js';
import { sampleState } from './sample.js';
import { parseHealth, mergeHealth, describeImport } from './health.js';

const VERSION = '1.4';
const MOOD_WORD = ['', 'Rough', 'Low', 'Okay', 'Good', 'Great'];
const FLOW = ['None', 'Spotting', 'Light', 'Medium', 'Heavy'];
const LISTS = {
  feelings: { title: 'Feelings', ph: 'New feeling' },
  symptoms: { title: 'Body symptoms', ph: 'New symptom' },
  factors: { title: 'Things in your day', ph: 'New thing to track' },
  meds: { title: 'Medications and supplements', ph: 'Name, as you call it' },
};
const WHEN = { am: 'Morning', pm: 'Evening', prn: 'As needed' };
const AMOUNT = [[-1, 'Less'], [0, 'Usual'], [1, 'More']];

let real = null, state = null, demo = false, cache = null, seenToday = todayStr();
const newDraft = () => ({ mood: null, feelings: [], note: '', t: null, editId: null });
const ui = { view: 'today', date: todayStr(), month: null, draft: newDraft(), adding: null, open: new Set(), medOpen: new Set(), range: 90, changeForm: false };

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const getDay = date => state.days[date] || emptyDay();
const results = () => cache || (cache = analyse(state));
const lower = s => /^[A-Z0-9\s-]+$/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1);

function commit() { cache = null; if (!demo) { save(state); askToKeep(); } }
function mutDay(fn) {
  const d = state.days[ui.date] || (state.days[ui.date] = emptyDay());
  fn(d);
  if (!dayHasContent(d)) delete state.days[ui.date];
  commit();
}
let toastTimer;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 1800); }
const hours = h => `${Math.floor(h)}${h % 1 ? '½' : ''} hours`;
const hm = h => { const m = Math.round(h * 60); return m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : `${m}m`; };
const toggle = (arr, id) => { const i = arr.indexOf(id); if (i < 0) arr.push(id); else arr.splice(i, 1); };

/* ---------- colours ---------- */

const INK = '#37222F', WOOL = '#FBF5EC';
const COLOR_NAMES = [['m1', 'Rough'], ['m2', 'Low'], ['m3', 'Okay'], ['m4', 'Good'], ['m5', 'Great'], ['bleed', 'Bleeding'], ['body', 'Body'], ['day', 'Things in your day'], ['meds', 'Medications']];
const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const mixHex = (a, b, t) => { const x = rgb(a), y = rgb(b); return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join(''); };
const lum = hex => { const [r, g, b] = rgb(hex).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
const textOn = bg => contrast(INK, bg) >= contrast(WOOL, bg) ? INK : WOOL;
// Push the chosen colours into the page, with readable text and a slightly darker edge for each.
function applyColors() {
  const c = { ...DEFAULT_COLORS, ...(state.settings.colors || {}) }, root = document.documentElement.style;
  const set = (name, hex) => { root.setProperty(`--${name}`, hex); root.setProperty(`--on-${name}`, textOn(hex)); root.setProperty(`--edge-${name}`, mixHex(hex, INK, 0.3)); };
  for (const k of ['m1', 'm2', 'm3', 'm4', 'm5']) set(k, c[k]);
  set('body', c.body); set('day', c.day); set('meds', c.meds);
  root.setProperty('--rose', c.bleed); // the drops on the calendar and the thread of days
  [0.3, 0.5, 0.75, 1].forEach((t, i) => set(`bleed${i + 1}`, mixHex(WOOL, c.bleed, t))); // spotting is palest, heavy is the full colour
}

/* ---------- pieces shared by screens ---------- */

function chips(kind, selected, act) {
  const items = state.settings[kind].filter(i => !i.archived || selected.includes(i.id));
  const add = ui.adding === kind
    ? `<form class="add-form" data-form="add-item" data-kind="${kind}"><input name="label" placeholder="${LISTS[kind].ph}" maxlength="40" autocomplete="off" enterkeyhint="done" aria-label="${LISTS[kind].ph}"><button type="submit" class="btn small">Add</button><button type="button" class="link" data-act="cancel-add">Cancel</button></form>`
    : `<button class="chip add" data-act="add-item" data-kind="${kind}">+ Add</button>`;
  return `<div class="chips k-${kind}">${items.map(i => `<button class="chip${kind === 'feelings' ? ` t-${i.tone || 'neu'}` : ''}${selected.includes(i.id) ? ' on' : ''}" aria-pressed="${selected.includes(i.id)}" data-act="${act}" data-kind="${kind}" data-id="${i.id}">${esc(i.label)}</button>`).join('')}${add}</div>`;
}

function scale(key, label, val, lo, hi, reverse = false) {
  return `<div class="scale"><span class="scale-label">${label}</span>
    <div class="dots" role="radiogroup" aria-label="${label}, 1 is ${lo}, 5 is ${hi}">${[1, 2, 3, 4, 5].map(v => `<button class="${val === v ? `on v${reverse ? 6 - v : v}` : ''}" role="radio" aria-checked="${val === v}" data-act="scale" data-key="${key}" data-v="${v}">${v}</button>`).join('')}</div>
    <span class="scale-ends"><span>${lo}</span><span>${hi}</span></span></div>`;
}

function banners() {
  let h = '';
  if (demo) h += `<div class="banner demo"><p>You are looking at sample data. Your own entries are untouched.</p><button class="btn small" data-act="demo-off">Leave sample data</button></div>`;
  const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  if (!demo && !standalone && !state.meta.hideInstall && /iPhone|iPad|iPod/.test(navigator.userAgent)) {
    h += `<div class="banner"><p>Install this first: tap the Share button in Safari, then Add to Home Screen. Entries saved in Safari do not carry over to the installed app.</p><button class="link" data-act="hide-install">Hide</button></div>`;
  }
  const logged = Object.keys(state.days).length, last = state.meta.lastBackup;
  if (!demo && ui.view === 'today' && logged >= 7 && (!last || toNum(todayStr()) - toNum(last) > 14)) {
    h += `<div class="banner"><p>${last ? `Your last backup was on ${shortDate(last)}.` : `You have ${logged} days logged and no backup yet.`} Entries live only on this phone.</p><button class="btn small" data-act="backup">Save a backup file</button></div>`;
  }
  return h;
}

/* ---------- Today ---------- */

function ribbon(S) {
  const today = todayStr(), end = ui.date < addDays(today, -17) ? addDays(ui.date, 17) : today;
  let h = '';
  for (let k = 34; k >= 0; k--) {
    const date = addDays(end, -k), row = S.byN.get(toNum(date)), m = row && row.mood != null ? Math.round(row.mood) : 0;
    const label = `${fmt(date, { weekday: 'short', day: 'numeric', month: 'short' })}${m ? `, mood ${MOOD_WORD[m]}` : ', nothing logged'}${row && row.flow ? `, bleeding ${FLOW[row.flow].toLowerCase()}` : ''}`;
    h += `<button class="bead-day${date === ui.date ? ' sel' : ''}" data-act="go-date" data-date="${date}" aria-label="${label}"><span class="bead m${m}"></span><span class="num">${Number(date.slice(8))}</span>${row && row.flow ? `<i class="drop f${row.flow}"></i>` : ''}</button>`;
  }
  return `<div class="ribbon" id="ribbon"><div class="thread">${h}</div></div>`;
}

function cycleLine(S) {
  const n = toNum(ui.date), last = [...S.starts].reverse().find(s => s <= n);
  if (last == null) return 'Mark bleeding days below and the app will start tracking your cycle.';
  const next = S.starts.find(s => s > n), day = n - last + 1;
  return `Day ${day} since your period started on ${shortDate(fromNum(last))}${next ? `, ${next - n} day${next - n === 1 ? '' : 's'} before the next one` : ''}.`;
}

function composer(isToday) {
  const dr = ui.draft;
  let h = `<section class="block"><h2>${dr.editId ? 'Edit this check-in' : (isToday ? 'How are you right now?' : 'How were you feeling?')}</h2>
    <div class="moods" role="radiogroup" aria-label="Mood, 1 is rough, 5 is great">${[1, 2, 3, 4, 5].map(v => `<button class="mood m${v}${dr.mood === v ? ' on' : ''}" role="radio" aria-checked="${dr.mood === v}" data-act="draft-mood" data-v="${v}"><b>${v}</b><span>${MOOD_WORD[v]}</span></button>`).join('')}</div>`;
  if (dr.mood) {
    h += `<p class="hint">Tap any feelings that fit.</p>${chips('feelings', dr.feelings, 'draft-feeling')}
      <div class="row"><input class="grow" data-draft="note" value="${esc(dr.note)}" placeholder="A few words, if you like" maxlength="200" aria-label="Note for this check-in">
      <input type="time" data-draft="t" value="${esc(dr.t || nowTime())}" aria-label="Time of check-in"></div>
      <div class="row"><button class="btn" data-act="save-checkin">${dr.editId ? 'Save changes' : 'Save check-in'}</button><button class="link" data-act="cancel-draft">Cancel</button></div>`;
  }
  return h + '</section>';
}

function checkinList(d) {
  if (!d.checkins.length) return '';
  const name = id => { const f = state.settings.feelings.find(x => x.id === id); return f ? lower(f.label) : null; };
  return `<ul class="checkins">${[...d.checkins].sort((a, b) => (a.t || '').localeCompare(b.t || '')).map(c => `<li><span class="bead m${c.mood}"></span>
    <div class="grow"><b>${MOOD_WORD[c.mood]}</b> at ${esc(c.t || '')}${c.feelings.length ? `<br><span class="soft">${esc(c.feelings.map(name).filter(Boolean).join(', '))}</span>` : ''}${c.note ? `<br><span class="note">${esc(c.note)}</span>` : ''}</div>
    <button class="link" data-act="edit-checkin" data-id="${c.id}">Edit</button><button class="link" data-act="del-checkin" data-id="${c.id}">Remove</button></li>`).join('')}</ul>`;
}

function medChip(m, d) {
  const on = d.meds.includes(m.id);
  return `<button class="chip${on ? ' on' : ''}" aria-pressed="${on}" data-act="med-tag" data-id="${m.id}">${esc(m.label)}</button>`;
}
function medAdd(when) {
  return ui.adding === `meds:${when}`
    ? `<form class="add-form" data-form="add-med" data-when="${when}"><input name="label" placeholder="Name, as you call it" maxlength="40" autocomplete="off" enterkeyhint="next" aria-label="Name of a medication, ${WHEN[when].toLowerCase()}"><button type="submit" class="btn small">Add</button><button type="button" class="link" data-act="cancel-add">Done</button></form>`
    : `<button class="chip add" data-act="add-med" data-when="${when}">+ Add</button>`;
}
// For anything whose amount changes from day to day: asked only on days it was taken.
function amountRows(items, d) {
  return items.filter(m => m.varies).map(m => {
    const v = (d.amt || {})[m.id] || 0;
    return `<div class="vary"><span>${esc(m.label)} amount</span><div class="seg" role="radiogroup" aria-label="Amount of ${esc(m.label)}">${AMOUNT.map(([k, l]) => `<button class="${v === k ? 'on' : ''}" role="radio" aria-checked="${v === k}" data-act="med-amt" data-id="${m.id}" data-v="${k}">${l}</button>`).join('')}</div></div>`;
  }).join('');
}

function medsBlock(d) {
  const all = state.settings.meds, live = all.filter(m => !m.archived);
  const inGroup = w => all.filter(m => m.when === w && (!m.archived || d.meds.includes(m.id)));
  let h = `<section class="block"><h2>Medications and supplements</h2>`;
  if (!live.length) h += `<p class="hint">List what you take under morning, evening or as needed. After that, a whole group is one tap a day.</p>`;
  for (const w of ['am', 'pm']) {
    const items = inGroup(w), taken = items.filter(m => d.meds.includes(m.id)), n = items.length;
    const full = n > 0 && taken.length === n, part = taken.length > 0 && !full, adding = ui.adding === `meds:${w}`;
    const open = !n || part || adding || ui.medOpen.has(w);
    h += `<div class="medgroup">`;
    h += n ? `<button class="group-btn${full ? ' on' : ''}" aria-pressed="${full}" data-act="meds-group" data-when="${w}"><b>${WHEN[w]}</b><span>${full ? (n === 1 ? 'Taken' : `All ${n} taken`) : part ? `${taken.length} of ${n} taken. Tap to mark all` : (n === 1 ? 'Tap when taken' : `Tap when all ${n} are taken`)}</span></button>` : `<h3>${WHEN[w]}</h3>`;
    if (open) h += `<div class="chips k-meds">${items.map(m => medChip(m, d)).join('')}${medAdd(w)}</div>`;
    h += amountRows(taken, d);
    if (n && !part && !adding) h += `<button class="link" data-act="meds-open" data-when="${w}" aria-expanded="${open}">${open ? 'Hide the list' : (full ? 'Skipped one? Open the list' : 'Open the list to add or untick')}</button>`;
    h += `</div>`;
  }
  const prn = inGroup('prn');
  h += `<div class="medgroup"><h3>${WHEN.prn}</h3><div class="chips k-meds">${prn.map(m => medChip(m, d)).join('')}${medAdd('prn')}</div>${amountRows(prn.filter(m => d.meds.includes(m.id)), d)}</div>`;
  if (live.length) {
    if (!ui.changeForm) h += `<div class="row"><button class="btn small quiet" data-act="change-open">Note a lasting dose change</button></div>`;
    else {
      const opts = ['am', 'pm', 'prn'].map(w => { const ms = live.filter(m => m.when === w); return ms.length ? `<optgroup label="${WHEN[w]}">${ms.map(m => `<option value="${m.id}">${esc(m.label)}</option>`).join('')}</optgroup>` : ''; }).join('');
      h += `<form class="change-form" data-form="add-change"><label>Which one changed?<select name="med">${opts}</select></label>
        <label>What changed?<input name="note" placeholder="For example: started, stopped, 50 to 75" maxlength="60" autocomplete="off"></label>
        <p class="hint">Use this when a prescription changes. For one that goes up and down from day to day, switch on "Amount varies" for it in Settings.</p>
        <div class="row"><button class="btn small" type="submit">Save dose change</button><button type="button" class="link" data-act="change-close">Cancel</button></div></form>`;
    }
  }
  if (d.changes.length) {
    h += `<ul class="changes">${d.changes.map(c => { const m = all.find(x => x.id === c.medId); return `<li><span class="grow">Dose change: ${esc(m ? m.label : 'removed item')}${c.note ? `, ${esc(c.note)}` : ''}</span><button class="link" data-act="del-change" data-id="${c.id}">Remove</button></li>`; }).join('')}</ul>`;
  }
  return h + '</section>';
}

const factTiles = facts => `<dl class="facts">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`;
// Sleep detail from the watch sits inside the sleep section.
function sleepFacts(w) {
  const facts = [];
  if (w.deepH != null) facts.push(['Deep sleep', hm(w.deepH)]);
  if (w.remH != null) facts.push(['REM sleep', hm(w.remH)]);
  if (w.awakeH != null) facts.push(['Awake in the night', hm(w.awakeH)]);
  return facts.length ? factTiles(facts) : '';
}
// Heart and activity readings get a section of their own, away from sleep.
function bodyBlock(d, S) {
  const w = d.watch; if (!w) return '';
  const row = S.byN.get(toNum(ui.date)), dev = row && row.w.tempDev, facts = [];
  if (w.rhr != null) facts.push(['Resting heart rate', `${w.rhr} bpm`]);
  if (w.hrv != null) facts.push(['Heart rate variability', `${w.hrv} ms`]);
  if (w.temp != null) facts.push(['Wrist temperature', dev != null ? `${Math.abs(dev).toFixed(1)}° ${dev >= 0 ? 'above' : 'below'} your usual` : `${w.temp.toFixed(1)}°${w.tempUnit || ''}`]);
  if (w.exMin != null) facts.push(['Exercise', `${w.exMin} min`]);
  if (w.steps != null) facts.push(['Steps', w.steps.toLocaleString()]);
  return facts.length ? `<section class="block"><h2>Heart and activity</h2><p class="hint">From your watch.</p>${factTiles(facts)}</section>` : '';
}

function viewToday() {
  const d = getDay(ui.date), today = todayStr(), isToday = ui.date === today, S = results().series, watch = d.watch || {};
  return `<header class="day-head">
      <button class="nav-btn" data-act="shift-day" data-k="-1" aria-label="Previous day">&lsaquo;</button>
      <div><h1>${isToday ? 'Today' : fmt(ui.date, { weekday: 'long' })}</h1><p class="sub">${fmt(ui.date, { weekday: isToday ? 'long' : undefined, day: 'numeric', month: 'long', year: ui.date.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric' })}</p></div>
      <button class="nav-btn" data-act="shift-day" data-k="1" aria-label="Next day" ${isToday ? 'disabled' : ''}>&rsaquo;</button>
    </header>
    ${ribbon(S)}
    <p class="cycle-line">${cycleLine(S)}${isToday ? '' : ` <button class="link" data-act="go-date" data-date="${today}">Back to today</button>`}</p>
    ${composer(isToday)}${checkinList(d)}
    <section class="block"><h2>Bleeding</h2><div class="seg flow" role="radiogroup" aria-label="Bleeding">${FLOW.map((l, i) => `<button class="${d.flow === i ? `on b${i}` : ''}" role="radio" aria-checked="${d.flow === i}" data-act="flow" data-v="${i}">${l}</button>`).join('')}</div></section>
    <section class="block"><h2>${isToday ? 'Last night’s sleep' : 'Sleep the night before'}</h2>
      <div class="stepper"><button data-act="sleep" data-k="-0.5" aria-label="Half an hour less">&minus;</button><output>${d.sleepH != null ? hours(d.sleepH) : (watch.sleepH != null ? hm(watch.sleepH) : 'Not logged')}</output><button data-act="sleep" data-k="0.5" aria-label="Half an hour more">+</button>${d.sleepH == null ? '' : `<button class="link" data-act="sleep-clear">${watch.sleepH != null ? 'Use watch value' : 'Clear'}</button>`}</div>
      ${d.sleepH == null && watch.sleepH != null ? '<p class="hint">Filled in from your watch. Use the buttons if it got the night wrong.</p>' : ''}
      ${sleepFacts(watch)}
      ${scale('sleepQ', 'Quality', d.sleepQ, 'poor', 'great')}</section>
    <section class="block"><h2>Energy and stress</h2>${scale('energy', 'Energy', d.energy, 'drained', 'full')}${scale('stress', 'Stress', d.stress, 'calm', 'maxed out', true)}</section>
    <section class="block"><h2>Body</h2>${chips('symptoms', d.symptoms, 'tag')}</section>
    <section class="block"><h2>${isToday ? 'Today included' : 'The day included'}</h2>${chips('factors', d.factors, 'tag')}</section>
    ${bodyBlock(d, S)}
    ${medsBlock(d)}
    <section class="block"><h2>Note for the day</h2><textarea data-day="note" rows="3" maxlength="1000" placeholder="Anything worth remembering" aria-label="Note for the day">${esc(d.note)}</textarea></section>
    <p class="foot">Everything saves as you tap.</p>`;
}

/* ---------- Calendar ---------- */

function viewCalendar() {
  const m = ui.month || ui.date.slice(0, 7), [y, mo] = m.split('-').map(Number), today = todayStr();
  const first = new Date(y, mo - 1, 1), daysIn = new Date(y, mo, 0).getDate();
  const sunFirst = /-(US|CA|MX|JP|BR|PH|IL)$/.test(navigator.language || '');
  const names = sunFirst ? ['S', 'M', 'T', 'W', 'T', 'F', 'S'] : ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
  const offset = (first.getDay() - (sunFirst ? 0 : 1) + 7) % 7, S = results().series;
  let cells = '<i></i>'.repeat(offset), sum = 0, count = 0, bleed = 0;
  for (let dn = 1; dn <= daysIn; dn++) {
    const date = `${m}-${String(dn).padStart(2, '0')}`, row = S.byN.get(toNum(date)), mood = row && row.mood != null ? Math.round(row.mood) : 0;
    if (row && row.mood != null) { sum += row.mood; count++; }
    if (row && row.flow >= 1) bleed++;
    const future = date > today;
    cells += `<button class="cal-day m${mood}${date === today ? ' today' : ''}" ${future ? 'disabled' : ''} data-act="open-date" data-date="${date}" aria-label="${fmt(date, { day: 'numeric', month: 'long' })}${mood ? `, mood ${MOOD_WORD[mood]}` : ''}${row && row.flow ? ', bleeding' : ''}"><span>${dn}</span>${row && row.flow ? `<i class="drop f${row.flow}"></i>` : ''}${row && row.changes.length ? '<i class="mark"></i>' : ''}</button>`;
  }
  const nextMonth = new Date(y, mo, 1), canNext = `${nextMonth.getFullYear()}-${String(nextMonth.getMonth() + 1).padStart(2, '0')}` <= today.slice(0, 7);
  return `<header class="day-head">
      <button class="nav-btn" data-act="shift-month" data-k="-1" aria-label="Previous month">&lsaquo;</button>
      <div><h1>${first.toLocaleDateString(undefined, { month: 'long' })}</h1><p class="sub">${y}</p></div>
      <button class="nav-btn" data-act="shift-month" data-k="1" aria-label="Next month" ${canNext ? '' : 'disabled'}>&rsaquo;</button>
    </header>
    <div class="cal-grid names">${names.map(n => `<span>${n}</span>`).join('')}</div>
    <div class="cal-grid">${cells}</div>
    <p class="cycle-line">${count ? `Mood averaged ${f1(sum / count)} across ${count} logged day${count === 1 ? '' : 's'}${bleed ? `, with bleeding on ${bleed}` : ''}.` : 'Nothing logged this month. Tap a day to add to it.'}</p>
    <div class="key"><span class="key-title">Mood</span>${[1, 2, 3, 4, 5].map(v => `<span><i class="bead m${v}"></i>${MOOD_WORD[v]}</span>`).join('')}</div>
    <div class="key"><span><i class="drop f3 inline"></i>Bleeding</span><span><i class="mark inline"></i>Dose change</span></div>`;
}

/* ---------- Insights ---------- */

function overview(S) {
  const rows = S.rows.filter(r => r.mood != null);
  const end = toNum(todayStr()), start = ui.range ? end - ui.range + 1 : Math.min(rows[0].n, end - 29);
  const points = [], bands = [], markers = [];
  let run = null;
  for (let n = start; n <= end; n++) {
    const r = S.byN.get(n);
    points.push({ x: n, y: r && r.mood != null ? r.mood : null, tip: shortDate(fromNum(n)) });
    if (r && r.flow >= 1) { if (run) run.x1 = n + 0.5; else bands.push(run = { x0: n - 0.5, x1: n + 0.5 }); } else run = null;
    if (r && r.changes.length) markers.push({ x: n, label: 'Dose change' });
  }
  const tabs = [[30, '30 days'], [90, '90 days'], [0, 'All']].map(([v, l]) => `<button class="${ui.range === v ? 'on' : ''}" data-act="range" data-v="${v}" aria-pressed="${ui.range === v}">${l}</button>`).join('');
  return `<section class="block plain"><div class="seg slim">${tabs}</div>
    ${trendChart({ points, xDomain: [start, end], bands, markers, xTicks: [{ x: start, label: shortDate(fromNum(start)) }, { x: end, label: 'Today' }] })}
    <div class="legend"><span><i style="background:#6A4C93"></i>Average mood each day</span><span><i class="sq"></i>Bleeding</span></div></section>`;
}

function findingCard(f) {
  const open = ui.open.has(f.id), pips = { strong: 3, likely: 2, hint: 1, info: 0 }[f.conf];
  let body = '';
  if (open) {
    body = `<div class="finding-body">${drawChart(f.chart)}${f.detail ? `<p class="soft">${esc(f.detail)}</p>` : ''}
      ${f.table ? `<details><summary>See the numbers</summary><table><thead><tr>${f.table.head.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${f.table.rows.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></details>` : ''}</div>`;
  }
  return `<article class="finding"><p class="conf">${pips ? `<span class="pips" aria-hidden="true">${'<i class="on"></i>'.repeat(pips)}${'<i></i>'.repeat(3 - pips)}</span>` : ''}${CONF_LABEL[f.conf]}${f.days ? `, from ${f.days} days` : ''}</p>
    <p class="say">${esc(f.sentence)}</p>
    <button class="link" data-act="toggle-finding" data-id="${f.id}" aria-expanded="${open}">${open ? 'Hide the detail' : 'Show the detail'}</button>${body}</article>`;
}

function viewInsights() {
  const A = results();
  let h = `<header class="page-head"><h1>What moves your mood</h1></header>`;
  if (A.moodDays < 10) {
    h += `<section class="block plain"><p class="say">Patterns start to show after 10 days of check-ins. You have ${A.moodDays}.</p>
      <div class="progress" aria-hidden="true">${Array.from({ length: 10 }, (_, i) => `<i class="bead ${i < A.moodDays ? 'm4' : 'm0'}"></i>`).join('')}</div>
      <p class="soft">The more you log alongside mood (sleep, bleeding, symptoms, what you took), the more the app can compare.</p>
      ${demo ? '' : `<button class="btn quiet" data-act="demo-on">See it with sample data</button>`}</section>`;
    return h;
  }
  h += overview(A.series);
  h += A.findings.length ? `<h2 class="list-title">Patterns in your entries, strongest first</h2>${A.findings.map(findingCard).join('')}`
    : `<section class="block plain"><p class="say">Nothing stands out yet.</p><p class="soft">That can mean your mood has been steady, or that there are not enough days on each side of a comparison. Keep logging.</p></section>`;
  if (A.needPeriods) h += `<section class="block plain"><p class="soft">Cycle comparisons need two logged periods. Mark bleeding as Light or heavier on the days it happens.</p></section>`;
  if (A.noLink.length) h += `<section class="block plain"><h2>No clear link so far</h2><p class="soft">${esc(A.noLink.join(', '))}.</p></section>`;
  if (A.gathering.length) h += `<section class="block plain"><h2>Not enough days yet</h2><p class="soft">${esc(A.gathering.join(', '))}. Each needs more days on both sides of the comparison.</p></section>`;
  h += `<p class="foot">These are patterns in what you logged, not proof of cause and not medical advice. Things that happen together cannot be fully pulled apart, and small numbers of days can mislead.</p>`;
  return h;
}

/* ---------- Settings ---------- */

function listEditor(kind) {
  const tone = i => kind !== 'feelings' ? '' : `<select data-tone="${i.id}" aria-label="Kind of feeling">${[['neg', 'Unpleasant'], ['neu', 'Neutral'], ['pos', 'Pleasant']].map(([k, l]) => `<option value="${k}"${(i.tone || 'neu') === k ? ' selected' : ''}>${l}</option>`).join('')}</select>`;
  const rows = state.settings[kind].map(i => `<li class="${kind === 'feelings' ? 'med-row' : ''}${i.archived ? ' off' : ''}"><input value="${esc(i.label)}" data-rename="${kind}" data-id="${i.id}" maxlength="40" aria-label="Name" autocomplete="off"><button class="link" data-act="archive" data-kind="${kind}" data-id="${i.id}">${i.archived ? 'Show' : 'Hide'}</button>${tone(i)}</li>`).join('');
  return `<details class="editor"><summary>${LISTS[kind].title}<span class="soft">${state.settings[kind].filter(i => !i.archived).length} showing</span></summary>
    <ul>${rows}</ul>
    <form class="add-form" data-form="add-setting" data-kind="${kind}"><input name="label" placeholder="${LISTS[kind].ph}" maxlength="40" autocomplete="off" enterkeyhint="done" aria-label="${LISTS[kind].ph}"><button type="submit" class="btn small">Add</button></form></details>`;
}

function medEditor() {
  const pick = (cur, attr) => `<select ${attr} aria-label="When you take it">${Object.entries(WHEN).map(([k, l]) => `<option value="${k}"${k === cur ? ' selected' : ''}>${l}</option>`).join('')}</select>`;
  const rows = state.settings.meds.map(m => `<li class="med-row${m.archived ? ' off' : ''}"><input value="${esc(m.label)}" data-rename="meds" data-id="${m.id}" maxlength="40" aria-label="Name" autocomplete="off"><button class="link" data-act="archive" data-kind="meds" data-id="${m.id}">${m.archived ? 'Show' : 'Hide'}</button>
    ${pick(m.when, `data-med-when="${m.id}"`)}<label class="check"><input type="checkbox" data-med-varies="${m.id}"${m.varies ? ' checked' : ''}>Amount varies</label></li>`).join('');
  return `<details class="editor"><summary>${LISTS.meds.title}<span class="soft">${state.settings.meds.filter(i => !i.archived).length} showing</span></summary>
    <p class="soft">Switch on "Amount varies" for anything you sometimes take more or less of. The daily screen then asks Less, Usual or More, and it is kept separate from dose changes.</p>
    <ul>${rows}</ul>
    <form class="add-form wrap" data-form="add-setting-med"><input name="label" placeholder="${LISTS.meds.ph}" maxlength="40" autocomplete="off" enterkeyhint="done" aria-label="${LISTS.meds.ph}">${pick('am', 'name="when"')}<button type="submit" class="btn small">Add</button></form></details>`;
}

const HOWTO = `<details class="howto"><summary>How to set up the Shortcut</summary>
  <p class="soft">You build this once in Apple's Shortcuts app. Wording can differ a little between iOS versions.</p>
  <ol>
    <li>Open <b>Shortcuts</b>, tap <b>+</b>, and name the new shortcut <b>My Rhythm health</b>.</li>
    <li>Add the action <b>Find Health Samples</b>. Set the type to <b>Sleep</b>. Add a filter: <b>Start Date</b> is in the last <b>14 days</b>.</li>
    <li>Add the action <b>Add to Variable</b> and name the variable <b>Samples</b>.</li>
    <li>Repeat steps 2 and 3 for each of these types, always adding to <b>Samples</b>: <b>Resting Heart Rate</b>, <b>Heart Rate Variability</b>, <b>Wrist Temperature</b>, <b>Exercise Minutes</b>, <b>Steps</b>. For Exercise Minutes and Steps only, also set <b>Group by</b> to <b>Day</b>. Skip any type your phone does not list.</li>
    <li>Add <b>Repeat with Each</b> and set it to repeat over <b>Samples</b>.</li>
    <li>Inside the repeat, add a <b>Text</b> action with five pieces separated by the | character:<br><code>Type|Start Date|End Date|Value|Unit</code><br>Each piece is the <b>Repeat Item</b> variable: tap it and choose that detail. For both dates, set the date format to <b>ISO 8601</b> and switch on <b>Include ISO 8601 Time</b>.</li>
    <li>After <b>End Repeat</b>, add <b>Combine Text</b>: combine <b>Repeat Results</b> with <b>New Lines</b>.</li>
    <li>Add <b>Save File</b>. Switch off <b>Ask Where to Save</b>, set the name to <b>my-rhythm-health.txt</b>, and switch on <b>Overwrite If File Exists</b>.</li>
    <li>Run it. Allow access to Health when asked. The first run can take up to a minute.</li>
    <li>Back here, tap <b>Import the health file</b> and pick <b>my-rhythm-health.txt</b> from the Shortcuts folder in Files.</li>
  </ol>
  <p class="soft">To have the file refresh by itself, open the Automation tab in Shortcuts, add a <b>Time of Day</b> automation for each morning, choose <b>Run Immediately</b>, and have it run this shortcut. You still tap Import here to bring it in.</p>
</details>`;

function viewSettings() {
  let h = `<header class="page-head"><h1>Settings</h1></header>
    <section class="block plain"><h2>What you track</h2><p class="soft">Rename anything by typing over it. Hiding an item keeps its history and takes it off the daily screen.</p>
    ${['feelings', 'symptoms', 'factors'].map(listEditor).join('')}${medEditor()}</section>
    <section class="block plain"><h2>Colours</h2><p class="soft">Tap a swatch to change it. Bleeding uses lighter shades of its colour for lighter flow. Feelings follow the mood colours: pleasant ones take Good, unpleasant ones take Low.</p>
    <div class="swatches">${COLOR_NAMES.map(([k, l]) => `<label><input type="color" data-color="${k}" value="${esc((state.settings.colors || DEFAULT_COLORS)[k])}"><span>${l}</span></label>`).join('')}</div>
    <button class="link" data-act="reset-colors">Go back to the original colours</button></section>`;
  if (demo) return h + `<section class="block plain"><h2>Sample data</h2><p class="soft">Changes made here are thrown away when you leave.</p><button class="btn" data-act="demo-off">Leave sample data</button></section>`;
  const last = state.meta.lastBackup, logged = Object.keys(state.days).length;
  h += `<section class="block plain"><h2>Your entries</h2>
      <p class="soft">${logged} day${logged === 1 ? '' : 's'} logged. Everything is stored on this phone only and nothing is sent anywhere, so a backup file is the only other copy. ${last ? `Last backup: ${fmt(last, { day: 'numeric', month: 'long', year: 'numeric' })}.` : 'No backup saved yet.'}</p>
      <div class="stack"><button class="btn" data-act="backup">Save a backup file</button>
      <label class="btn quiet file">Restore from a backup file<input type="file" accept=".json,application/json" data-file="restore"></label>
      <button class="btn quiet" data-act="csv">Export as a spreadsheet</button></div></section>
    <section class="block plain"><h2>Apple Watch data</h2>
      <p class="soft">${state.meta.lastImport ? `${esc(state.meta.lastImport.text)} Last import: ${fmt(state.meta.lastImport.date, { day: 'numeric', month: 'long' })}.` : 'Bring in sleep, heart rate, wrist temperature and activity from Apple Health. A Shortcut on this phone writes them to a file, and you import the file here. Nothing is sent anywhere.'}</p>
      ${state.meta.lastImport && state.meta.lastImport.sample ? `<p class="soft">A line that could not be read: <code>${esc(state.meta.lastImport.sample)}</code></p>` : ''}
      <div class="stack"><label class="btn file">Import the health file<input type="file" accept=".txt,.csv,text/plain" data-file="health"></label>
      <button class="btn quiet" data-act="paste-health">Paste it from the clipboard instead</button></div>
      ${HOWTO}
      ${Object.values(state.days).some(d => d.watch) ? `<button class="link" data-act="clear-health">Remove all imported watch data</button>` : ''}</section>
    <section class="block plain"><h2>Sample data</h2><p class="soft">See how Insights looks with five months of invented entries. Your own entries stay as they are.</p><button class="btn quiet" data-act="demo-on">Explore with sample data</button></section>
    <section class="block plain"><h2>Start over</h2><button class="btn danger" data-act="wipe">Delete all my entries</button></section>
    <p class="foot">My Rhythm ${VERSION}</p>`;
  return h;
}

/* ---------- render ---------- */

const VIEWS = { today: viewToday, calendar: viewCalendar, insights: viewInsights, settings: viewSettings };
function render(keepScroll = true) {
  const y = scrollY;
  applyColors();
  $('#banner').innerHTML = banners();
  $('#view').innerHTML = VIEWS[ui.view]();
  document.querySelectorAll('#tabs button').forEach(b => { const on = b.dataset.view === ui.view; b.classList.toggle('on', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  wireCharts($('#view'));
  const rib = $('#ribbon'), sel = rib && rib.querySelector('.sel');
  if (sel) rib.scrollLeft = sel.offsetLeft - rib.clientWidth + sel.offsetWidth + 16;
  const addInput = $('.chips .add-form input'); if (addInput) addInput.focus();
  scrollTo(0, keepScroll ? y : 0);
}

/* ---------- saving out and reading in ---------- */

async function deliver(filename, text, type) {
  const file = new File([text], filename, { type });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file] }); return true; }
  } catch (e) { if (e.name === 'AbortError') return false; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = filename;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  return true;
}

function toCsv() {
  const name = (kind, ids) => ids.map(id => (state.settings[kind].find(x => x.id === id) || {}).label).filter(Boolean).join('; ');
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const head = ['Date', 'Average mood', 'Lowest', 'Highest', 'Check-ins', 'Feelings', 'Bleeding', 'Sleep hours', 'Sleep quality', 'Energy', 'Stress', 'Symptoms', 'In the day', 'Taken', 'Dose changes', 'Notes',
    'Watch: asleep (h)', 'Watch: awake (h)', 'Watch: deep (h)', 'Watch: REM (h)', 'Resting heart rate', 'Heart rate variability (ms)', 'Wrist temperature', 'Exercise (min)', 'Steps'];
  const S = buildSeries(state), lines = [head.map(q).join(',')];
  for (const r of S.rows) {
    const d = state.days[r.date];
    lines.push([r.date, r.mood == null ? '' : f1(r.mood), r.lo ?? '', r.hi ?? '', r.checkins, name('feelings', [...r.feelings]), FLOW[d.flow], r.sleepH ?? '', d.sleepQ ?? '', d.energy ?? '', d.stress ?? '',
      name('symptoms', d.symptoms), name('factors', d.factors),
      d.meds.map(id => { const m = state.settings.meds.find(x => x.id === id); return m ? m.label + ({ '-1': ' (less)', 1: ' (more)' }[d.amt[id]] || '') : null; }).filter(Boolean).join('; '),
      d.changes.map(c => `${(state.settings.meds.find(m => m.id === c.medId) || {}).label || ''} ${c.note || ''}`.trim()).join('; '),
      [d.note, ...d.checkins.map(c => c.note)].filter(Boolean).join(' | '),
      ...['sleepH', 'awakeH', 'deepH', 'remH', 'rhr', 'hrv', 'temp', 'exMin', 'steps'].map(k => (d.watch || {})[k] ?? '')].map(q).join(','));
  }
  return lines.join('\r\n');
}

/* ---------- actions ---------- */

const actions = {
  'tab'(el) { ui.view = el.dataset.view; ui.adding = null; if (ui.view === 'calendar') ui.month = ui.date.slice(0, 7); render(false); },
  'shift-day'(el) { const d = addDays(ui.date, Number(el.dataset.k)); if (d <= todayStr()) gotoDate(d); },
  'go-date'(el) { gotoDate(el.dataset.date); },
  'open-date'(el) { ui.view = 'today'; gotoDate(el.dataset.date, false); },
  'shift-month'(el) { const [y, m] = (ui.month || ui.date.slice(0, 7)).split('-').map(Number), d = new Date(y, m - 1 + Number(el.dataset.k), 1); ui.month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; render(); },
  'draft-mood'(el) { const v = Number(el.dataset.v); ui.draft.mood = v; if (!ui.draft.t) ui.draft.t = ui.date === todayStr() ? nowTime() : '12:00'; render(); },
  'draft-feeling'(el) { toggle(ui.draft.feelings, el.dataset.id); render(); },
  'cancel-draft'() { ui.draft = newDraft(); render(); },
  'save-checkin'() {
    const dr = ui.draft; if (!dr.mood) return;
    mutDay(d => {
      const entry = { id: dr.editId || uid(), t: dr.t || nowTime(), mood: dr.mood, feelings: [...dr.feelings], note: dr.note.trim() };
      const i = d.checkins.findIndex(c => c.id === entry.id);
      if (i < 0) d.checkins.push(entry); else d.checkins[i] = entry;
    });
    toast(dr.editId ? 'Changes saved' : 'Check-in saved'); ui.draft = newDraft(); render();
  },
  'edit-checkin'(el) { const c = getDay(ui.date).checkins.find(x => x.id === el.dataset.id); if (c) { ui.draft = { mood: c.mood, feelings: [...c.feelings], note: c.note || '', t: c.t, editId: c.id }; render(); scrollTo(0, 0); } },
  'del-checkin'(el) { if (confirm('Remove this check-in?')) { mutDay(d => { d.checkins = d.checkins.filter(c => c.id !== el.dataset.id); }); if (ui.draft.editId === el.dataset.id) ui.draft = newDraft(); render(); } },
  'flow'(el) { mutDay(d => { d.flow = Number(el.dataset.v); }); render(); },
  'sleep'(el) { mutDay(d => { const w = d.watch && d.watch.sleepH, base = d.sleepH ?? (w != null ? Math.round(w * 2) / 2 : null); d.sleepH = base == null ? 7 : Math.max(0, Math.min(14, base + Number(el.dataset.k))); }); render(); },
  'sleep-clear'() { mutDay(d => { d.sleepH = null; }); render(); },
  'scale'(el) { const k = el.dataset.key, v = Number(el.dataset.v); mutDay(d => { d[k] = d[k] === v ? null : v; }); render(); },
  'tag'(el) { mutDay(d => toggle(d[el.dataset.kind], el.dataset.id)); render(); },
  'add-item'(el) { ui.adding = el.dataset.kind; render(); },
  'cancel-add'() { ui.adding = null; render(); },
  'add-med'(el) { ui.adding = `meds:${el.dataset.when}`; render(); },
  'meds-open'(el) { const w = el.dataset.when; if (ui.medOpen.has(w)) ui.medOpen.delete(w); else ui.medOpen.add(w); render(); },
  'meds-group'(el) {
    const ids = state.settings.meds.filter(m => m.when === el.dataset.when && !m.archived).map(m => m.id);
    mutDay(d => {
      if (ids.every(id => d.meds.includes(id))) { d.meds = d.meds.filter(id => !ids.includes(id)); ids.forEach(id => delete d.amt[id]); }
      else ids.forEach(id => { if (!d.meds.includes(id)) d.meds.push(id); });
    });
    render();
  },
  'med-tag'(el) { const id = el.dataset.id; mutDay(d => { toggle(d.meds, id); if (!d.meds.includes(id)) delete d.amt[id]; }); render(); },
  'med-amt'(el) { const id = el.dataset.id, v = Number(el.dataset.v); mutDay(d => { if (v) d.amt[id] = v; else delete d.amt[id]; }); render(); },
  'change-open'() { ui.changeForm = true; render(); },
  'change-close'() { ui.changeForm = false; render(); },
  'del-change'(el) { mutDay(d => { d.changes = d.changes.filter(c => c.id !== el.dataset.id); }); render(); },
  'range'(el) { ui.range = Number(el.dataset.v); render(); },
  'toggle-finding'(el) { const id = el.dataset.id; if (ui.open.has(id)) ui.open.delete(id); else ui.open.add(id); render(); },
  'archive'(el) { const it = state.settings[el.dataset.kind].find(i => i.id === el.dataset.id); it.archived = !it.archived; commit(); rerenderKeepingOpen(); },
  'reset-colors'() { state.settings.colors = { ...DEFAULT_COLORS }; commit(); toast('Original colours restored'); rerenderKeepingOpen(); },
  'hide-install'() { state.meta.hideInstall = true; commit(); render(); },
  async 'backup'() {
    const ok = await deliver(`my-rhythm-backup-${todayStr()}.json`, JSON.stringify(state), 'application/json');
    if (ok) { state.meta.lastBackup = todayStr(); commit(); toast('Backup file made'); render(); }
  },
  async 'paste-health'() {
    try { importHealth(await navigator.clipboard.readText()); }
    catch { alert('The clipboard could not be read. Use Import the health file instead.'); }
  },
  'clear-health'() {
    if (!confirm('Remove all sleep, heart, temperature and activity data that came from your watch? Your own entries stay.')) return;
    for (const [date, d] of Object.entries(state.days)) { delete d.watch; if (!dayHasContent(d)) delete state.days[date]; }
    state.meta.lastImport = null; commit(); toast('Watch data removed'); render();
  },
  async 'csv'() { await deliver(`my-rhythm-${todayStr()}.csv`, toCsv(), 'text/csv'); },
  'demo-on'() { real = state; state = sampleState(); state.settings.colors = { ...real.settings.colors }; demo = true; cache = null; ui.open.clear(); ui.date = todayStr(); ui.draft = newDraft(); ui.view = 'insights'; render(false); },
  'demo-off'() { state = real; real = null; demo = false; cache = null; ui.open.clear(); ui.date = todayStr(); ui.draft = newDraft(); render(false); },
  'wipe'() {
    if (!confirm('Delete every entry on this phone? This cannot be undone unless you have a backup file.')) return;
    if (!confirm('Are you sure? All logged days will be deleted.')) return;
    const keep = state.settings; state = defaultState(); state.settings = keep; commit(); toast('All entries deleted'); render(false);
  },
};

function importHealth(text) {
  const parsed = parseHealth(text), summary = describeImport(parsed);
  if (!summary) {
    alert(parsed.lines ? `None of the ${parsed.lines} lines could be read as health data, so nothing was changed. The first unreadable line was:\n\n${parsed.sample}` : 'That file is empty, so nothing was changed.');
    return;
  }
  mergeHealth(state, parsed, emptyDay);
  state.meta.lastImport = { date: todayStr(), text: summary, sample: parsed.sample };
  commit(); toast('Watch data imported'); rerenderKeepingOpen();
}
function gotoDate(date, keep = true) { ui.date = date; ui.draft = newDraft(); ui.changeForm = false; ui.adding = null; render(keep); }
function rerenderKeepingOpen() {
  const open = [...document.querySelectorAll('details.editor')].map(d => d.open);
  render();
  document.querySelectorAll('details.editor').forEach((d, i) => { d.open = !!open[i]; });
}
function addMed(label, when) {
  label = label.trim(); if (!label) return null;
  const existing = state.settings.meds.find(i => i.label.toLowerCase() === label.toLowerCase());
  if (existing) { existing.archived = false; existing.when = when; return existing; }
  const it = { id: uid(), label, when, varies: false };
  state.settings.meds.push(it); return it;
}
function addItem(kind, label) {
  label = label.trim(); if (!label) return null;
  const existing = state.settings[kind].find(i => i.label.toLowerCase() === label.toLowerCase());
  if (existing) { existing.archived = false; return existing; }
  const it = { id: uid(), label }; if (kind === 'feelings') it.tone = 'neu';
  state.settings[kind].push(it); return it;
}

document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]'); if (!el || el.disabled) return;
  const fn = actions[el.dataset.act]; if (fn) fn(el);
});
document.addEventListener('submit', e => {
  const form = e.target.closest('[data-form]'); if (!form) return;
  e.preventDefault();
  const kind = form.dataset.kind, data = new FormData(form);
  if (form.dataset.form === 'add-item') {
    const it = addItem(kind, data.get('label') || '');
    if (it) { if (kind === 'feelings') { if (!ui.draft.feelings.includes(it.id)) ui.draft.feelings.push(it.id); commit(); } else mutDay(d => { if (!d[kind].includes(it.id)) d[kind].push(it.id); }); }
    ui.adding = null; render();
  } else if (form.dataset.form === 'add-med') { // stays open so a long list can be typed in one go
    if (addMed(data.get('label') || '', form.dataset.when)) commit();
    render();
  } else if (form.dataset.form === 'add-setting-med') {
    if (addMed(data.get('label') || '', data.get('when'))) { commit(); rerenderKeepingOpen(); }
  } else if (form.dataset.form === 'add-setting') {
    if (addItem(kind, data.get('label') || '')) { commit(); rerenderKeepingOpen(); }
  } else if (form.dataset.form === 'add-change') {
    mutDay(d => d.changes.push({ id: uid(), medId: data.get('med'), note: (data.get('note') || '').trim() }));
    ui.changeForm = false; toast('Dose change saved'); render();
  }
});
document.addEventListener('input', e => {
  const t = e.target;
  if (t.dataset.color) { state.settings.colors[t.dataset.color] = t.value; applyColors(); commit(); }
  else if (t.dataset.draft) ui.draft[t.dataset.draft] = t.value;
  else if (t.dataset.day) mutDay(d => { d[t.dataset.day] = t.value; });
});
document.addEventListener('change', async e => {
  const t = e.target;
  if (t.dataset.rename) {
    const it = state.settings[t.dataset.rename].find(i => i.id === t.dataset.id), v = t.value.trim();
    if (v) { it.label = v; commit(); toast('Renamed'); } else t.value = it.label;
  } else if (t.dataset.tone) {
    state.settings.feelings.find(f => f.id === t.dataset.tone).tone = t.value; commit();
  } else if (t.dataset.medWhen) {
    state.settings.meds.find(m => m.id === t.dataset.medWhen).when = t.value; commit(); toast('Moved');
  } else if (t.dataset.medVaries) {
    state.settings.meds.find(m => m.id === t.dataset.medVaries).varies = t.checked; commit();
  } else if (t.dataset.file === 'restore' && t.files[0]) {
    try {
      const next = normalise(JSON.parse(await t.files[0].text())), n = Object.keys(next.days).length;
      if (confirm(`Replace what is on this phone with the ${n} days in this backup?`)) { state = next; commit(); toast('Backup restored'); render(false); }
    } catch { alert('That file is not a My Rhythm backup, so nothing was changed.'); }
    t.value = '';
  } else if (t.dataset.file === 'health' && t.files[0]) {
    importHealth(await t.files[0].text());
    t.value = '';
  }
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { flush(); return; }
  const now = todayStr();
  if (now !== seenToday) { if (ui.date === seenToday) ui.date = now; seenToday = now; render(); }
});
addEventListener('pagehide', flush);

(async function start() {
  state = await load();
  render(false);
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
