// Dates are stored as 'YYYY-MM-DD' strings in the phone's local calendar.
const pad = n => String(n).padStart(2, '0');
export const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const todayStr = () => ymd(new Date());
export const toNum = s => { const [y, m, d] = s.split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / 864e5); };
export const fromNum = n => new Date(n * 864e5).toISOString().slice(0, 10);
export const addDays = (s, k) => fromNum(toNum(s) + k);
export const parseLocal = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const nowTime = () => { const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
export const fmt = (s, opts) => parseLocal(s).toLocaleDateString(undefined, opts);
export const shortDate = s => fmt(s, { day: 'numeric', month: 'short' });
export const weekday = s => parseLocal(s).getDay(); // 0 = Sunday
