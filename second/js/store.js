// Everything the app knows lives in one object, saved on this device only.
import { todayStr } from './dates.js';

// This copy keeps its entries under its own name, apart from the original app's.
const DB = 'my-rhythm-second', STORE = 'kv', KEY = 'state', LS = 'my-rhythm-second-state';
export const uid = () => Math.random().toString(36).slice(2, 10);
const item = (label, extra = {}) => ({ id: uid(), label, ...extra });

// Colours the wearer can change in Settings. m1 to m5 are the mood scale from Rough to Great.
export const DEFAULT_COLORS = { m1: '#C68A2E', m2: '#DDB56D', m3: '#C4B8AB', m4: '#B5CDA3', m5: '#7FA772',
  bleed: '#B8505F', body: '#E2BD74', day: '#EBD89B', meds: '#A3C4D6' };

export function defaultState() {
  return {
    v: 1,
    settings: {
      feelings: [
        item('Anxious', { tone: 'neg' }), item('Irritable', { tone: 'neg' }), item('Low', { tone: 'neg' }),
        item('Tearful', { tone: 'neg' }), item('Overwhelmed', { tone: 'neg' }), item('Angry', { tone: 'neg' }),
        item('Hopeless', { tone: 'neg' }), item('Numb', { tone: 'neg' }), item('On edge', { tone: 'neg' }),
        item('Calm', { tone: 'pos' }), item('Content', { tone: 'pos' }), item('Happy', { tone: 'pos' }),
        item('Energised', { tone: 'pos' }), item('Confident', { tone: 'pos' }), item('Affectionate', { tone: 'pos' }),
      ],
      symptoms: ['Cramps', 'Headache', 'Bloating', 'Breast tenderness', 'Cravings', 'Hot flashes', 'Night sweats',
        'Brain fog', 'Joint aches', 'Fatigue', 'Nausea', 'Heart flutters'].map(l => item(l)),
      factors: ['Exercise', 'Time outdoors', 'Social time', 'Alcohol', 'Extra caffeine', 'Hard work day',
        'Conflict', 'Skipped meals', 'Travel'].map(l => item(l)),
      meds: [],
      colors: { ...DEFAULT_COLORS },
    },
    days: {},
    meta: { created: todayStr(), lastBackup: null, hideInstall: false, lastImport: null },
  };
}

export const emptyDay = () => ({ flow: 0, sleepH: null, sleepQ: null, energy: null, stress: null,
  symptoms: [], factors: [], meds: [], amt: {}, changes: [], note: '', checkins: [] });

export function dayHasContent(d) {
  return !!(d && (d.checkins.length || d.flow || d.sleepH != null || d.sleepQ || d.energy || d.stress ||
    d.symptoms.length || d.factors.length || d.meds.length || d.changes.length || d.note || d.watch));
}

// Fill in anything missing so older backups and future versions keep loading.
export function normalise(s) {
  const base = defaultState();
  if (!s || typeof s !== 'object' || typeof s.days !== 'object' || !s.settings) throw new Error('Not a My Rhythm backup');
  for (const k of ['feelings', 'symptoms', 'factors', 'meds']) if (!Array.isArray(s.settings[k])) s.settings[k] = base.settings[k];
  // Each medication belongs to a time of day: am, pm, or prn (as needed).
  for (const m of s.settings.meds) if (!['am', 'pm', 'prn'].includes(m.when)) m.when = 'am';
  s.settings.colors = { ...DEFAULT_COLORS, ...(s.settings.colors || {}) };
  s.meta = { ...base.meta, ...(s.meta || {}) };
  for (const date of Object.keys(s.days)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { delete s.days[date]; continue; }
    s.days[date] = { ...emptyDay(), ...s.days[date] };
  }
  s.v = 1;
  return s;
}

function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function idbGet() {
  const db = await idb();
  return new Promise((res, rej) => { const q = db.transaction(STORE).objectStore(STORE).get(KEY); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
}
async function idbSet(v) {
  const db = await idb();
  return new Promise((res, rej) => { const tx = db.transaction(STORE, 'readwrite'); tx.objectStore(STORE).put(v, KEY); tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); });
}

export async function load() {
  let s = null;
  try { s = await idbGet(); } catch { /* fall through */ }
  if (!s) { try { s = JSON.parse(localStorage.getItem(LS)); } catch { /* none */ } }
  if (!s) return defaultState();
  try { return normalise(s); } catch { return defaultState(); }
}

let timer = null, pending = null;
export function save(state) {
  pending = state;
  clearTimeout(timer);
  timer = setTimeout(flush, 250);
}
export async function flush() {
  if (!pending) return;
  const s = pending; pending = null;
  try { await idbSet(JSON.parse(JSON.stringify(s))); }
  catch { try { localStorage.setItem(LS, JSON.stringify(s)); } catch { /* storage unavailable */ } }
}
export async function askToKeep() {
  try { return !!(navigator.storage && navigator.storage.persist && await navigator.storage.persist()); } catch { return false; }
}
