// Pure functions of the spending ledger, shared by the page and test_ledger.js (no DOM, no storage).
// Entry: { id, date:'YYYY-MM-DD', type:'out'|'in', cat, won, memo, at (ms, last change) }. Cash amounts only; an old 'meso' value is kept but not shown.
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const pad = n => String(n).padStart(2, '0');
const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());   // local date, not UTC
const toDate = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = toDate(s); d.setDate(d.getDate() + n); return ymd(d); };
const daysBetween = (a, b) => Math.round((toDate(b) - toDate(a)) / 864e5) + 1;               // both ends counted
const validDate = s => DATE_RE.test(s) && ymd(toDate(s)) === s;

// "12,000" -> 12000, "1.5만" -> 15000, "3만5천" -> 35000. NaN when it is not a number.
function parseWon(s) {
  const t = String(s).replace(/[,\s원]/g, '');
  if (!t) return NaN;
  if (/^\d+(\.\d+)?$/.test(t)) return Math.round(+t);
  const m = t.match(/^(?:(\d+(?:\.\d+)?)만)?(?:(\d+(?:\.\d+)?)천)?(\d+)?$/);
  return m && (m[1] || m[2]) ? Math.round((+m[1] || 0) * 1e4 + (+m[2] || 0) * 1e3 + (+m[3] || 0)) : NaN;
}

// Returns a clean entry or null, used for the form and for every imported row.
function cleanEntry(e) {
  if (!e || typeof e !== 'object') return null;
  const won = Math.round(Number(e.won)), meso = Number(e.meso);
  if (!validDate(String(e.date)) || !(won > 0) || !['out', 'in'].includes(e.type)) return null;
  return { id: String(e.id || '').slice(0, 40), date: e.date, type: e.type, cat: String(e.cat || '기타').trim().slice(0, 20) || '기타',
           won, meso: meso > 0 ? meso : null, memo: String(e.memo || '').slice(0, 200), at: Number(e.at) || 0 };
}

function inRange(entries, from, to) { return entries.filter(e => e.date >= from && e.date <= to); }

function summarize(entries, from, to) {
  const r = { out: 0, in: 0, net: 0, count: 0, spendDays: 0, days: daysBetween(from, to), perDay: 0, cats: [], max: null };
  const cat = {}, days = new Set();
  for (const e of inRange(entries, from, to)) {
    r.count++;
    if (e.type === 'in') { r.in += e.won; continue; }
    r.out += e.won; days.add(e.date);
    cat[e.cat] = (cat[e.cat] || 0) + e.won;
    if (!r.max || e.won > r.max.won) r.max = e;
  }
  r.net = r.out - r.in; r.spendDays = days.size; r.perDay = r.out / r.days;
  r.cats = Object.entries(cat).map(([name, won]) => ({ name, won, share: won / r.out })).sort((a, b) => b.won - a.won);
  return r;
}

const monthRange = ym => { const [y, m] = ym.split('-').map(Number); return [ym + '-01', ymd(new Date(y, m, 0))]; };
const addMonths = (ym, n) => { const [y, m] = ym.split('-').map(Number); return ymd(new Date(y, m - 1 + n, 1)).slice(0, 7); };

// Bars for the chosen period: one per day up to 31 days, otherwise one per month (the last 12), counting only days inside the period.
function trend(entries, a, b) {
  const byDay = daysBetween(a, b) <= 31, keys = [];
  if (byDay) for (let d = a; d <= b; d = addDays(d, 1)) keys.push(d);
  else for (let m = a.slice(0, 7); m <= b.slice(0, 7); m = addMonths(m, 1)) keys.push(m);
  const bars = (byDay ? keys : keys.slice(-12)).map(k => ({ k, won: 0 })), at = Object.fromEntries(bars.map(x => [x.k, x]));
  for (const e of inRange(entries, a, b)) { const x = at[byDay ? e.date : e.date.slice(0, 7)]; if (x && e.type === 'out') x.won += e.won; }
  return { byDay, bars };
}

// Every date of the weeks that cover the month, so a drag can run into the neighbouring months.
function calendarDays(ym) {
  const [a, b] = monthRange(ym), out = [], end = addDays(b, 6 - toDate(b).getDay());
  for (let d = addDays(a, -toDate(a).getDay()); d <= end; d = addDays(d, 1)) out.push(d);
  return out;
}

// Maple week runs Thursday to Wednesday.
const mapleWeek = d => { const a = addDays(d, -((toDate(d).getDay() + 3) % 7)); return [a, addDays(a, 6)]; };

// Challengers World growth periods from the official notices. A season closes before maintenance on its end date,
// so its last day here is the day before: season 4 News/Update/805 (6/18 - 9/17), season 5 News/Update/819 (12/17 - 3/18).
const SEASONS = [{ n: 4, a: '2026-06-18', b: '2026-09-16' }, { n: 5, a: '2026-12-17', b: '2027-03-17' }];

// Seasons and the off-seasons between them, without gaps or overlap. After the last known season the off-season runs to today.
function seasonPeriods(today) {
  const out = [];
  SEASONS.forEach((s, i) => {
    out.push({ k: 's' + s.n, name: '챌린저스 시즌 ' + s.n, short: '시즌 ' + s.n, a: s.a, b: s.b });
    const next = SEASONS[i + 1], a = addDays(s.b, 1), b = next ? addDays(next.a, -1) : today;
    if (a <= b) out.push({ k: 'off' + s.n, name: '비수기 (시즌 ' + s.n + ' 뒤)', short: i ? '비수기 ' + (i + 1) : '비수기', a, b });
  });
  return out.filter(p => p.a <= today);
}

// Last day to count for a daily mean: days that have not come yet are left out unless they hold records.
function countedEnd(entries, a, b, today) {
  const last = inRange(entries, a, b).reduce((m, e) => e.date > m ? e.date : m, a), t = today > last ? today : last;
  return t < b ? t : b;
}

// Period to compare with: same days one year / one month earlier, otherwise the window of equal length just before.
function prevRange(a, b) {
  const shift = (d, n) => { const ym = addMonths(d.slice(0, 7), n), end = monthRange(ym)[1], x = ym + d.slice(7); return x < end ? x : end; };
  if (a.endsWith('-01-01') && a.slice(0, 4) === b.slice(0, 4) && a.slice(0, 7) !== b.slice(0, 7)) return [shift(a, -12), shift(b, -12)];
  if (a.endsWith('-01') && a.slice(0, 7) === b.slice(0, 7))
    return b === monthRange(b.slice(0, 7))[1] ? monthRange(addMonths(a.slice(0, 7), -1)) : [shift(a, -1), shift(b, -1)];
  return [addDays(a, -daysBetween(a, b)), addDays(a, -1)];
}

// Backup merge: same id keeps the newer change, so importing the same file twice adds nothing.
function mergeEntries(cur, incoming) {
  const map = new Map(cur.map(e => [e.id, e])); let added = 0, updated = 0, bad = 0;
  for (const raw of incoming) {
    const e = cleanEntry(raw);
    if (!e || !e.id) { bad++; continue; }
    const old = map.get(e.id);
    if (!old) { map.set(e.id, e); added++; } else if (e.at > old.at) { map.set(e.id, e); updated++; }
  }
  return { entries: [...map.values()], added, updated, bad };
}

// CSV with BOM so Excel reads Korean; a leading = + - @ is quoted so Excel never runs a memo as a formula.
function toCsv(entries) {
  const cell = v => { let s = String(v ?? ''); if (typeof v === 'string' && /^[=+\-@\t]/.test(s)) s = "'" + s;
                      return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const rows = [['날짜', '구분', '분류', '금액 (원)', '메모']];
  for (const e of [...entries].sort((a, b) => a.date.localeCompare(b.date) || a.at - b.at))
    rows.push([e.date, e.type === 'out' ? '지출' : '회수', e.cat, e.won, e.memo]);
  return '\ufeff' + rows.map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

if (typeof module !== 'undefined') module.exports = { ymd, toDate, addDays, daysBetween, validDate, parseWon, cleanEntry, inRange,
  summarize, monthRange, addMonths, trend, calendarDays, mapleWeek, seasonPeriods, countedEnd, prevRange, mergeEntries, toCsv };
