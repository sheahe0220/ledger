// Page logic. Records live only in this browser's localStorage; nothing is sent anywhere (see the CSP in index.html).
const VERSION = 4;   // same number as CACHE in sw.js and ?v= in index.html, so old and new files never mix
const KEY = 'mapleLedger_v1', TKEY = 'ledgerTheme';
const DEF_CATS = { out: ['메소 구매', '메이플포인트 충전', '캐시 아이템', '패키지 · 패스', 'PC방', '기타'], in: ['메소 판매', '아이템 판매', '환불', '기타'] };
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const n0 = x => Math.round(x).toLocaleString('ko-KR');
const won = x => n0(x) + '원';
const short = x => x < 1e4 ? n0(x) : (x < 1e6 ? Math.round(x / 1e3) / 10 : n0(x / 1e4)) + '만';
const DOW = ['일', '월', '화', '수', '목', '금', '토'];
const dayName = s => { const d = toDate(s); return (d.getMonth() + 1) + '월 ' + d.getDate() + '일 (' + DOW[d.getDay()] + ')'; };
const today = () => ymd(new Date());
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

let S = blank(), tab = 'cal', ym = today().slice(0, 7), sel = today(), preset = 'month', range = null, limit = 100, edit = null, form = {};
function blank() { return { entries: [], cats: structuredClone(DEF_CATS), budget: 0, lastBackup: 0 }; }

// ---------- storage ----------
function load() {
  let raw = null;
  try { raw = localStorage.getItem(KEY); } catch (e) { return warn('이 브라우저가 저장을 막고 있어 기록이 남지 않습니다. 시크릿 모드라면 일반 창에서 여세요.'); }
  if (!raw) { S = blank(); return; }
  try {
    const d = JSON.parse(raw), list = d.entries.map(cleanEntry);
    S = { ...blank(), ...d, entries: list.filter(Boolean) };
    if (list.includes(null)) { localStorage.setItem(KEY + '_broken', raw); warn('읽지 못한 기록 ' + list.filter(e => !e).length + '건이 있어 원본을 따로 남겨 두었습니다.'); }
  } catch (e) {
    try { localStorage.setItem(KEY + '_broken', raw); } catch (e2) { /* original stays under KEY until the next save */ }
    S = blank(); warn('저장된 기록을 읽지 못했습니다. 원본은 따로 남겨 두었습니다. 백업 파일이 있으면 설정에서 불러오세요.');
  }
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(S)); return true; }
  catch (e) { warn('저장하지 못했습니다. 기기 저장 공간을 확인하고, 설정에서 백업부터 저장하세요.'); return false; }
}
function warn(t) { $('warn').textContent = t; $('warn').hidden = false; }
let tid = 0;
function toast(text, label, fn) {
  const t = $('toast'), b = t.querySelector('button'); t.querySelector('span').textContent = text;
  b.hidden = !label; b.textContent = label || ''; b.onclick = () => { t.hidden = true; fn(); };
  t.hidden = false; clearTimeout(tid); tid = setTimeout(() => { t.hidden = true; }, label ? 7000 : 3000);
}

// ---------- shared pieces ----------
const stat = (k, v, c = '') => '<div class="stat"><div class="k">' + k + '</div><div class="v ' + c + '">' + v + '</div></div>';
function item(e) {
  const sub = esc(e.memo);
  return '<button class="item" data-id="' + esc(e.id) + '"><span class="m">' + esc(e.cat) + (sub ? '<br><span class="s">' + sub + '</span>' : '') + '</span><span class="w ' + (e.type === 'in' ? 'in' : '') + '">' + (e.type === 'in' ? '+' : '') + won(e.won) + '</span></button>';
}
const catBars = r => r.cats.map(c => '<div class="cbar"><div class="t"><span>' + esc(c.name) + '</span><span><b>' + won(c.won) + '</b> · ' + Math.round(c.share * 100) + ' %</span></div><div class="track"><i style="width:' + c.won / r.cats[0].won * 100 + '%"></i></div></div>').join('');
function grouped(list, max) {   // newest first, one heading per date
  let prev = '', h = '';
  for (const e of list.slice(0, max)) { if (e.date !== prev) { h += '<div class="dhead">' + e.date.slice(0, 4) + '년 ' + dayName(e.date) + '</div>'; prev = e.date; } h += item(e); }
  return h;
}
const newest = (a, b) => b.date.localeCompare(a.date) || b.at - a.at;

// ---------- calendar ----------
function renderCal() {
  const [a, b] = monthRange(ym), r = summarize(S.entries, a, b);
  $('mTitle').textContent = ym.slice(0, 4) + '년 ' + (+ym.slice(5)) + '월';
  $('mStats').innerHTML = stat('지출', won(r.out)) + stat('회수', won(r.in), 'in') + stat('실제 쓴 돈 (지출 - 회수)', won(r.net)) + stat('기록', r.count + '건');
  const p = S.budget ? r.out / S.budget : 0, left = S.budget - r.out;
  $('budgetBox').innerHTML = S.budget ? '<div class="cbar"><div class="t"><span>예산 ' + won(S.budget) + '의 ' + Math.round(p * 100) + ' %</span><span class="' + (left < 0 ? 'bad' : '') + '">' + (left < 0 ? won(-left) + ' 초과' : won(left) + ' 남음') + '</span></div><div class="track"><i class="' + (left < 0 ? 'over' : '') + '" style="width:' + Math.min(100, p * 100) + '%"></i></div></div>'
    + (left > 0 && today().startsWith(ym) ? '<p class="note">남은 ' + daysBetween(today(), b) + '일(오늘 포함) 동안 하루 ' + won(Math.floor(left / daysBetween(today(), b))) + '까지 쓸 수 있습니다.</p>' : '') : '';
  // Records live only on this device, so remind when 10 or more changed since the last backup.
  const fresh = S.entries.filter(e => e.at > S.lastBackup).length;
  $('bkp').hidden = fresh < 10; $('bkp').textContent = '백업하지 않은 기록이 ' + fresh + '건 있습니다. 설정에서 백업을 저장하세요.';
  const days = calendarDays(ym), sum = {};
  for (const e of inRange(S.entries, days[0], days.at(-1))) { const s = sum[e.date] ||= { out: 0, in: 0 }; s[e.type] += e.won; }
  $('grid').innerHTML = DOW.map((d, i) => '<div class="dow ' + (i === 0 ? 'sun' : i === 6 ? 'sat' : '') + '">' + d + '</div>').join('')
    + days.map((d, i) => {
      const s = sum[d], cls = [s ? 'has' : '', d === today() ? 'today' : '', d.startsWith(ym) ? '' : 'dim'].join(' ');
      return '<button data-d="' + d + '" class="' + cls + '" aria-label="' + dayName(d) + (s ? ' 지출 ' + won(s.out) : '') + '"><span class="d ' + (i % 7 === 0 ? 'sun' : i % 7 === 6 ? 'sat' : '') + '">' + (+d.slice(8)) + '</span>'
        + (s && s.out ? '<span class="a">' + short(s.out) + '</span>' : '') + (s && s.in ? '<span class="a in">+' + short(s.in) + '</span>' : '') + '</button>';
    }).join('');
  paint(R); renderDay();
}
function renderDay() {
  const [a, b] = R || [sel, sel], es = inRange(S.entries, a, b).sort(newest), r = summarize(es, a, b);
  $('dTitle').textContent = R ? dayName(a) + ' - ' + dayName(b) : dayName(sel);
  $('dSum').textContent = R ? r.days + '일' : es.length ? '지출 ' + won(r.out) + (r.in ? ' · 회수 ' + won(r.in) : '') : '';
  if (!R) { $('dList').innerHTML = es.map(item).join('') || '<p class="note">기록이 없습니다. + 기록을 누르면 이 날짜로 적습니다.</p>'; return; }
  const n = daysBetween(a, countedEnd(S.entries, a, b, today()));
  $('dList').innerHTML = '<div class="stats">' + stat('지출', won(r.out)) + stat('회수', won(r.in), 'in') + stat('실제 쓴 돈 (지출 - 회수)', won(r.net)) + stat('하루 평균 지출 (' + n + '일)', won(r.out / n)) + '</div>'
    + catBars(r)
    + '<div class="row" style="margin-top:12px"><button class="btn" data-act="stat">통계에서 보기</button><button class="btn" data-act="clear">선택 해제</button></div>' + grouped(es, 50)
    + (es.length > 50 ? '<p class="note">최근 50건만 보입니다. 나머지는 내역에서 볼 수 있습니다.</p>' : '');
}
function goMonth(m) { ym = m; if (!R) sel = today().startsWith(m) ? today() : m + '-01'; renderCal(); }

// ---------- drag over days ----------
// Phone: a sideways drag selects at once; an up/down drag scrolls the page unless the finger rested on a day first.
let R = null, drag = null, dragEnd = 0;
const HOLD_MS = 280, MOVE_PX = 8, order = (a, b) => a <= b ? [a, b] : [b, a];
const cellAt = (x, y) => { const el = document.elementFromPoint(x, y), c = el && el.closest('#grid [data-d]'); return c ? c.dataset.d : null; };
// Only classes change while dragging: replacing the touched button would end the browser's touch events.
function paint(r) {
  document.querySelectorAll('#grid [data-d]').forEach(b => { const d = b.dataset.d; b.classList.toggle('r', !!r && d >= r[0] && d <= r[1]); b.classList.toggle('sel', !r && d === sel); });
  const show = !!r && tab === 'cal'; $('rbar').hidden = !show; document.body.classList.toggle('ranged', show);
  if (!show) return;
  const s = summarize(S.entries, r[0], r[1]);
  $('rText').innerHTML = '<span>' + md(r[0]) + ' - ' + md(r[1]) + ' · ' + s.days + '일 · ' + s.count + '건</span><b>지출 ' + won(s.out) + '</b>' + (s.in ? ' · 회수 ' + won(s.in) : '');
}
function clearRange() { R = null; renderCal(); }
function beginDrag(buzz) {
  clearTimeout(drag.timer); drag.on = true; paint(order(drag.from, drag.to));
  try { $('grid').setPointerCapture(drag.id); } catch (e) { /* pointer already gone: pointercancel follows */ }
  if (buzz && navigator.vibrate && navigator.userActivation && navigator.userActivation.hasBeenActive) navigator.vibrate(15);
}
function stopDrag(keep) {
  if (!drag) return; const g = drag; drag = null; clearTimeout(g.timer); if (!g.on) return;
  dragEnd = Date.now();
  if (keep) { const r = order(g.from, g.to); sel = r[1]; R = r[0] === r[1] ? null : r; }
  renderCal();
}
$('grid').addEventListener('pointerdown', e => {
  const c = e.target.closest('[data-d]'); if (!c || e.button !== 0 || !e.isPrimary) return;
  drag = { id: e.pointerId, from: c.dataset.d, to: c.dataset.d, x: e.clientX, y: e.clientY, on: false, mouse: e.pointerType === 'mouse' };
  if (!drag.mouse) drag.timer = setTimeout(() => { if (drag && !drag.on) beginDrag(true); }, HOLD_MS);
});
$('grid').addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.id) return;
  const dx = Math.abs(e.clientX - drag.x), dy = Math.abs(e.clientY - drag.y);
  if (!drag.on) {
    if (Math.max(dx, dy) < MOVE_PX) return;
    if (!drag.mouse && dy >= dx) { stopDrag(false); return; }   // a scroll, leave it to the browser
    beginDrag(false);
  }
  const d = cellAt(e.clientX, e.clientY); if (d && d !== drag.to) { drag.to = d; paint(order(drag.from, d)); }
});
$('grid').addEventListener('pointerup', e => { if (drag && e.pointerId === drag.id) stopDrag(true); });
$('grid').addEventListener('pointercancel', e => { if (drag && e.pointerId === drag.id) stopDrag(false); });
$('grid').addEventListener('touchmove', e => { if (drag && drag.on && e.cancelable) e.preventDefault(); }, { passive: false });
$('grid').addEventListener('contextmenu', e => e.preventDefault());   // long press must not open a menu

// ---------- statistics ----------
const PRESETS = { week: '이번 주', month: '이번 달', last: '지난달', year: '올해', all: '전체' };
const dot = d => d.replaceAll('-', '.'), md = d => (+d.slice(5, 7)) + '.' + (+d.slice(8));
function presetRange(k) {
  const p = seasonPeriods(today()).find(p => p.k === k); if (p) return [p.a, p.b];
  const t = today(), m = t.slice(0, 7), ds = S.entries.map(e => e.date).sort();
  return { week: mapleWeek(t), month: monthRange(m), last: monthRange(addMonths(m, -1)), year: [t.slice(0, 4) + '-01-01', t.slice(0, 4) + '-12-31'],
           all: ds.length ? [ds[0], ds.at(-1) > t ? ds.at(-1) : t] : [t, t] }[k];
}
function renderStat() {
  if (preset) range = presetRange(preset);
  const [a, b] = range, t = today(), sp = seasonPeriods(t);
  $('from').value = a; $('to').value = b; if (!preset) $('pick').open = true;
  $('presets').innerHTML = [...Object.entries(PRESETS), ...sp.map(p => [p.k, p.short])].map(([k, v]) => '<button data-p="' + k + '" class="' + (k === preset ? 'on' : '') + '">' + v + '</button>').join('');
  const r = summarize(S.entries, a, b), upto = countedEnd(S.entries, a, b, t), days = daysBetween(a, upto), week = preset === 'week' ? ' (목-수)' : '';
  $('sTitle').textContent = dot(a) + ' - ' + dot(b) + week + ' 쓴 돈';
  $('sOut').textContent = won(r.out);
  $('sNet').innerHTML = r.in ? '회수 <span class="in">' + won(r.in) + '</span>을 빼면 <b>' + won(r.net) + '</b>' : '';
  // Compared with the same days before; silent when that period holds no records.
  const pr = prevRange(a, upto), po = summarize(S.entries, pr[0], pr[1]), diff = r.out - po.out, f = pr[0].slice(0, 4) === t.slice(0, 4) ? md : dot;
  $('sPrev').textContent = preset === 'all' || !po.count || a > t ? '' : f(pr[0]) + ' - ' + f(pr[1]) + (diff ? '보다 ' + won(Math.abs(diff)) + (diff > 0 ? ' 더' : ' 덜') + ' 썼습니다' : '과 같은 금액입니다');
  $('sStats').innerHTML = stat('하루 평균 (' + days + '일)', won(r.out / days)) + stat('돈을 쓴 날', r.spendDays + '일');
  $('sNote').textContent = r.max ? '가장 큰 지출: ' + md(r.max.date) + ' ' + r.max.cat + ' ' + won(r.max.won) : '이 기간에는 지출 기록이 없습니다.';
  $('sCats').innerHTML = catBars(r) || '<p class="note">지출 기록이 없습니다.</p>';
  renderTrend(a, b);
  const rows = sp.map(p => { const s = summarize(S.entries, p.a, p.b), n = daysBetween(p.a, countedEnd(S.entries, p.a, p.b, t)); return { ...p, s, per: s.out / n }; }), most = Math.max(1, ...rows.map(x => x.per));
  $('sSeasons').innerHTML = rows.map(x => '<button class="cbar ' + (x.k === preset ? 'on' : '') + '" data-p="' + x.k + '"><span class="t"><span>' + x.short + ' <span class="s">' + md(x.a) + ' - ' + md(x.b) + '</span></span><span><b>' + won(x.s.out) + '</b></span></span><span class="track" style="display:block"><i style="width:' + x.per / most * 100 + '%"></i></span><span class="s">하루 ' + won(x.per) + '</span></button>').join('');
}
let bars = [];
function renderTrend(a, b) {
  const tr = trend(S.entries, a, b), top = Math.max(1, ...tr.bars.map(x => x.won)); bars = tr.bars;
  $('tTitle').textContent = tr.byDay ? '날짜별 지출' : '월별 지출';
  $('trend').innerHTML = bars.map(x => '<i style="height:' + (x.won ? Math.max(3, x.won / top * 128) : 0) + 'px"></i>').join('');
  const step = tr.byDay ? Math.ceil(bars.length / 7) : 1;
  $('tAxis').innerHTML = bars.map((x, i) => '<span>' + (i % step ? '' : '<b>' + (tr.byDay ? (i === 0 || x.k.endsWith('-01') ? md(x.k) : +x.k.slice(8)) : (+x.k.slice(5)) + '월') + '</b>') + '</span>').join('');
  $('trend').setAttribute('aria-label', $('tTitle').textContent + ' ' + bars.filter(x => x.won).map(x => x.k + ' ' + won(x.won)).join(', '));
  pickBar(bars.findIndex(x => x.won === top));
}
function pickBar(i) {   // the largest bar first, then whichever bar the finger is on
  [...$('trend').children].forEach((el, k) => el.classList.toggle('on', k === i));
  const x = bars[i]; $('tVal').textContent = x ? (x.k.length > 7 ? dayName(x.k) : (+x.k.slice(5)) + '월') + ' ' + won(x.won) : '';
}
const barAt = e => { const r = $('trend').getBoundingClientRect(); pickBar(Math.max(0, Math.min(bars.length - 1, Math.floor((e.clientX - r.left) / r.width * bars.length)))); };
$('trend').addEventListener('pointerdown', barAt);
$('trend').addEventListener('pointermove', e => { if (e.pointerType === 'mouse' || e.buttons) barAt(e); });

// ---------- list ----------
function renderList() {
  const q = $('q').value.trim().toLowerCase(), t = $('ft').value;
  const all = S.entries.filter(e => (!t || e.type === t) && (!q || (e.memo + ' ' + e.cat).toLowerCase().includes(q))).sort(newest);
  const sum = k => all.reduce((s, e) => s + (e.type === k ? e.won : 0), 0);
  $('lSum').textContent = all.length + '건 · 지출 ' + won(sum('out')) + ' · 회수 ' + won(sum('in'));
  $('lItems').innerHTML = grouped(all, limit) || '<p class="note">기록이 없습니다.</p>'; $('more').hidden = all.length <= limit;
}

// ---------- settings ----------
function renderSet() {
  $('budget').value = S.budget ? n0(S.budget) : '';
  $('cats').innerHTML = ['out', 'in'].map(t => '<label style="margin-top:8px">' + (t === 'out' ? '지출' : '회수') + ' (누르면 삭제)</label><div class="chips">' + S.cats[t].map((c, i) => '<button data-t="' + t + '" data-i="' + i + '">' + esc(c) + ' ✕</button>').join('') + '</div>').join('');
  $('bNote').textContent = '기록 ' + S.entries.length + '건 · 마지막 백업 ' + (S.lastBackup ? ymd(new Date(S.lastBackup)) : '없음');
  $('ver').textContent = '앱 판 ' + VERSION + '. 새 판이 나오면 저절로 바뀝니다.';
  const cur = localStorage.getItem(TKEY) || 'auto';
  $('themes').innerHTML = [['auto', '폰 설정 따름'], ['light', '라이트'], ['dark', '다크']].map(([k, v]) => '<button data-k="' + k + '" class="' + (k === cur ? 'on' : '') + '">' + v + '</button>').join('');
}
function applyTheme() {
  let t = 'auto'; try { t = localStorage.getItem(TKEY) || 'auto'; } catch (e) { /* storage blocked: follow the system */ }
  if (t === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
  document.querySelector('meta[name=theme-color]').content = getComputedStyle(document.body).backgroundColor;
}

const RENDER = { cal: renderCal, stat: renderStat, list: renderList, set: renderSet };
function render() { RENDER[tab](); }
function setTab(t) {
  tab = t; for (const k in RENDER) $(k).hidden = k !== t;
  document.querySelectorAll('nav [data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
  render(); if (t !== 'cal') paint(R); scrollTo(0, 0);
}

// ---------- entry form ----------
function openForm(e) {
  edit = e || null; form = { type: e ? e.type : 'out', cat: e ? e.cat : S.cats.out[0] };
  $('fTitle').textContent = e ? '기록 고치기' : '새 기록'; $('fDel').hidden = !e; $('fErr').hidden = true;
  $('fDate').value = e ? e.date : tab === 'cal' ? sel : today();
  $('fWon').value = e ? n0(e.won) : ''; $('fMemo').value = e ? e.memo : '';
  const seen = new Set(), recent = e ? [] : [...S.entries].sort((a, b) => b.at - a.at).filter(x => { const k = [x.type, x.cat, x.won, x.memo].join('|'); return !seen.has(k) && seen.add(k); }).slice(0, 3);
  $('fRecent').hidden = !recent.length;
  $('fRecent').querySelector('.chips').innerHTML = recent.map(x => '<button type="button" data-r="' + esc(x.id) + '">' + (x.type === 'in' ? '+' : '') + esc(x.cat) + ' ' + won(x.won) + (x.memo ? ' · ' + esc(x.memo.slice(0, 8)) : '') + '</button>').join('');
  drawForm(); $('dlg').showModal(); $('dlg').scrollTop = 0;
}
function drawForm() {
  document.querySelectorAll('#fType button').forEach(b => b.classList.toggle('on', b.dataset.v === form.type));
  const cats = S.cats[form.type].includes(form.cat) || !edit ? S.cats[form.type] : [...S.cats[form.type], form.cat];
  $('fCats').innerHTML = cats.map(c => '<button type="button" data-c="' + esc(c) + '" class="' + (c === form.cat ? 'on' : '') + '">' + esc(c) + '</button>').join('');
}
function submit(ev) {
  ev.preventDefault();
  const w = parseWon($('fWon').value);
  const err = !validDate($('fDate').value) ? '날짜를 골라 주세요.' : !(w > 0) ? '금액을 숫자로 넣어 주세요. 3만5천처럼 적어도 됩니다.' : '';
  if (err) { $('fErr').textContent = err; $('fErr').hidden = false; return; }
  const e = cleanEntry({ id: edit ? edit.id : newId(), date: $('fDate').value, type: form.type, cat: form.cat, won: w, meso: edit ? edit.meso : null, memo: $('fMemo').value.trim(), at: Date.now() });
  const before = S.entries;
  S.entries = edit ? before.map(x => x.id === e.id ? e : x) : [...before, e];
  if (!save()) { S.entries = before; $('fErr').textContent = '저장하지 못했습니다. 기기 저장 공간을 확인해 주세요.'; $('fErr').hidden = false; return; }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});   // ask the browser not to evict the records
  if (R && (e.date < R[0] || e.date > R[1])) R = null;   // keep the chosen period while editing inside it
  sel = e.date; if (!R) ym = e.date.slice(0, 7); $('dlg').close(); render(); toast('저장했습니다. ' + e.cat + ' ' + won(e.won));
}
function removeEntry() {
  const gone = edit; S.entries = S.entries.filter(e => e.id !== gone.id); if (!save()) { S.entries.push(gone); return; }
  $('dlg').close(); render();
  toast('지웠습니다.', '되돌리기', () => { S.entries.push(gone); save(); render(); });
}

// ---------- backup ----------
async function giveFile(name, type, text) {
  const file = new File([text], name, { type });
  // iPhone home-screen apps cannot save downloads reliably; Android puts them in the Downloads folder.
  if (/iPhone|iPad/.test(navigator.userAgent) && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true; } catch (e) { if (e.name === 'AbortError') return false; }   // other errors: download instead
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 6e4); return true;
}
async function backup() {
  const at = Date.now();
  if (await giveFile('메이플가계부_백업_' + today() + '.json', 'application/json', JSON.stringify({ app: 'mapleLedger', ...S, lastBackup: at }))) { S.lastBackup = at; save(); renderSet(); }
}
async function restore(file) {
  let d; try { d = JSON.parse(await file.text()); } catch (e) { d = null; }
  if (!d || d.app !== 'mapleLedger' || !Array.isArray(d.entries)) return toast('이 가계부의 백업 파일이 아닙니다.');
  const before = S, r = mergeEntries(S.entries, d.entries), cats = {};
  for (const t of ['out', 'in']) cats[t] = [...new Set([...S.cats[t], ...((d.cats && Array.isArray(d.cats[t])) ? d.cats[t].map(c => String(c).slice(0, 20)) : [])])];
  S = { ...S, entries: r.entries, cats, budget: S.budget || Math.max(0, Number(d.budget) || 0) };
  if (!save()) { S = before; return; }
  renderSet(); toast('불러왔습니다. 추가 ' + r.added + '건, 갱신 ' + r.updated + '건' + (r.bad ? ', 읽지 못함 ' + r.bad + '건' : ''));
}

// ---------- events ----------
const on = (id, f, ev = 'click') => $(id).addEventListener(ev, f);
const pick = (id, attr, f) => on(id, e => { const b = e.target.closest('[data-' + attr + ']'); if (b) f(b.dataset[attr], b); });
document.querySelectorAll('nav [data-tab]').forEach(b => b.addEventListener('click', () => setTab(b.dataset.tab)));
on('prev', () => goMonth(addMonths(ym, -1))); on('next', () => goMonth(addMonths(ym, 1))); on('goToday', () => { R = null; goMonth(today().slice(0, 7)); });
on('grid', e => {
  const c = e.target.closest('[data-d]'); if (!c || Date.now() - dragEnd < 80) return;   // the click that follows a drag
  const d = c.dataset.d; if (e.shiftKey && d !== sel) { R = order(sel, d); renderCal(); return; }
  R = null; sel = d; ym = d.slice(0, 7); renderCal();
});
pick('dList', 'act', a => { if (a === 'clear') return clearRange(); preset = null; range = [...R]; setTab('stat'); });
on('rClose', clearRange); on('rText', () => $('dCard').scrollIntoView({ block: 'start' }));
pick('fRecent', 'r', v => {
  const x = S.entries.find(e => e.id === v); if (!x) return;
  form = { type: x.type, cat: x.cat }; $('fWon').value = n0(x.won); $('fMemo').value = x.memo; drawForm();
});
['dList', 'lItems'].forEach(id => pick(id, 'id', v => { const e = S.entries.find(x => x.id === v); if (e) openForm(e); }));
['presets', 'sSeasons'].forEach(id => pick(id, 'p', p => { preset = p; renderStat(); if (id === 'sSeasons') scrollTo(0, 0); }));
['from', 'to'].forEach(id => on(id, () => {
  const a = $('from').value, b = $('to').value; if (!validDate(a) || !validDate(b)) return;
  preset = null; range = a <= b ? [a, b] : [b, a]; renderStat();
}, 'change'));
on('q', () => { limit = 100; renderList(); }, 'input'); on('ft', () => { limit = 100; renderList(); }, 'change'); on('more', () => { limit += 100; renderList(); });
on('add', () => openForm()); on('form', submit, 'submit'); on('fCancel', () => $('dlg').close()); on('fDel', removeEntry);
pick('fType', 'v', v => { if (v !== form.type) { form = { type: v, cat: S.cats[v][0] }; drawForm(); } });
pick('fCats', 'c', c => { form.cat = c; drawForm(); });
pick('fQuick', 'v', v => { $('fWon').value = +v ? n0((parseWon($('fWon').value) || 0) + +v) : ''; });
on('fWon', e => { const el = e.target, d = el.value.replace(/,/g, ''); if (/^\d+$/.test(d) && el.selectionStart === el.value.length) el.value = n0(+d); }, 'input');   // commas while typing
on('saveBudget', () => { const t = $('budget').value.trim(), w = t ? parseWon(t) : 0; if (Number.isNaN(w)) return toast('예산을 숫자로 넣어 주세요.'); S.budget = w; if (save()) { renderSet(); toast('저장했습니다.'); } });
on('addCat', () => { const t = $('catType').value, c = $('catName').value.trim(); if (!c) return; if (S.cats[t].includes(c)) return toast('이미 있는 분류입니다.'); S.cats[t].push(c); save(); $('catName').value = ''; renderSet(); });
pick('cats', 'i', (i, b) => { const t = b.dataset.t, old = [...S.cats[t]]; if (old.length < 2) return toast('분류는 하나 이상 있어야 합니다.'); S.cats[t].splice(+i, 1); save(); renderSet(); toast('분류를 지웠습니다.', '되돌리기', () => { S.cats[t] = old; save(); render(); }); });
on('backup', backup); on('restore', () => $('file').click()); on('file', e => { if (e.target.files[0]) restore(e.target.files[0]); e.target.value = ''; }, 'change');
on('csv', () => giveFile('메이플가계부_' + today() + '.csv', 'text/csv', toCsv(S.entries)));
on('wipe', () => { if (!confirm('기록 ' + S.entries.length + '건을 모두 지울까요?')) return; const old = S; S = { ...S, entries: [] }; if (!save()) { S = old; return; } render(); toast('모두 지웠습니다.', '되돌리기', () => { S = old; save(); render(); }); });
pick('themes', 'k', k => { if (k === 'auto') localStorage.removeItem(TKEY); else localStorage.setItem(TKEY, k); applyTheme(); renderSet(); });
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
addEventListener('storage', e => { if (e.key === KEY) { load(); render(); } });   // another tab changed the records

load(); applyTheme(); setTab('cal');
// A new version takes over by itself: check when the app comes back to the front, reload once it is ready (never while a form is open).
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  let had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!had) { had = true; return; }   // first visit, nothing to replace
    if ($('dlg').open) $('dlg').addEventListener('close', () => setTimeout(() => location.reload(), 0), { once: true }); else location.reload();
  });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => {
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });   // offline: keep the current version
  }).catch(() => {});
}
