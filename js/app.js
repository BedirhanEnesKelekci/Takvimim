import * as D from './dates.js';
import * as S from './data.js';
const G = S.google;
import { parseQuick, describe } from './nlp.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const isMobile = () => matchMedia('(max-width: 640px)').matches;
const VIEWS = ['day', '3day', 'week', 'month', 'year', 'agenda'];
const HOUR_H = { compact: 36, normal: 48, wide: 64 };

const ui = {
  view: initialView(),
  cursor: D.startOfDay(new Date()),
  mini: null,
  kind: 'event',
  showDone: false,
  scrollKey: '',
};

function initialView() {
  try { const v = sessionStorage.getItem('takvimim.view'); if (VIEWS.includes(v)) return v; } catch { /* yoksay */ }
  const d = S.settings().defaultView;
  if (VIEWS.includes(d)) return d;
  return matchMedia('(max-width: 640px)').matches ? '3day' : 'week';
}

// ================= Genel çizim =================
function render() {
  applyTheme();
  $('#title').textContent = titleText();
  $$('#viewSeg button').forEach(b => b.classList.toggle('on', b.dataset.view === ui.view));
  renderSidebar();
  renderBanner();
  renderView();
}

function applyTheme() {
  const s = S.settings();
  const root = document.documentElement;
  if (s.theme === 'auto') delete root.dataset.theme; else root.dataset.theme = s.theme;
  root.dataset.density = s.density;
  root.style.setProperty('--accent', S.colorHex(s.accent));
}

function titleText() {
  const c = ui.cursor;
  switch (ui.view) {
    case 'day': return isMobile() ? `${D.fmtShort(c)} ${c.getFullYear()}` : D.fmtLong(c);
    case 'month': return `${D.MONTHS[c.getMonth()]} ${c.getFullYear()}`;
    case 'year': return String(c.getFullYear());
    case 'agenda': return 'Ajanda';
    default: {
      const days = visibleDays();
      const a = days[0], b = days[days.length - 1];
      if (a.getMonth() === b.getMonth()) return `${a.getDate()}–${b.getDate()} ${D.MONTHS[a.getMonth()]} ${b.getFullYear()}`;
      if (a.getFullYear() === b.getFullYear()) return `${D.fmtShort(a)} – ${D.fmtShort(b)} ${b.getFullYear()}`;
      return `${D.fmtShort(a)} ${a.getFullYear()} – ${D.fmtShort(b)} ${b.getFullYear()}`;
    }
  }
}

function visibleDays() {
  const s = S.settings();
  if (ui.view === 'day') return [ui.cursor];
  if (ui.view === '3day') return [0, 1, 2].map(i => D.addDays(ui.cursor, i));
  const start = D.startOfWeek(ui.cursor, s.weekStart);
  let days = Array.from({ length: 7 }, (_, i) => D.addDays(start, i));
  if (!s.showWeekends) days = days.filter(d => d.getDay() !== 0 && d.getDay() !== 6);
  return days;
}

function navigate(dir) {
  const c = ui.cursor;
  const step = { day: () => D.addDays(c, dir), '3day': () => D.addDays(c, 3 * dir), week: () => D.addDays(c, 7 * dir),
    month: () => D.addMonths(new Date(c.getFullYear(), c.getMonth(), 1), dir), year: () => D.addMonths(c, 12 * dir), agenda: () => D.addDays(c, 14 * dir) };
  ui.cursor = D.startOfDay(step[ui.view]());
  render();
}
function setView(v, date) {
  ui.view = v;
  if (date) ui.cursor = D.startOfDay(date);
  try { sessionStorage.setItem('takvimim.view', v); } catch { /* yoksay */ }
  render();
}
function goToday() { ui.cursor = D.startOfDay(new Date()); ui.mini = null; render(); }

// ================= Kenar çubuğu =================
function renderSidebar() {
  const sb = $('#sidebar');
  const keepFocus = document.activeElement?.id === 'taskInput';
  const draft = $('#taskInput')?.value || '';
  sb.innerHTML = `
    <button class="btn primary block" data-act="new-event">+ Yeni etkinlik</button>
    ${miniMonth(ui.mini || ui.cursor, { nav: true })}
    <section class="side-section">
      <h3>Görevler <span>${S.allTasks().filter(t => !t.done).length || ''}</span></h3>
      <form class="task-form" id="taskForm" autocomplete="off"><input id="taskInput" placeholder="Görev ekle (ör. yarın faturayı öde)" enterkeyhint="done"></form>
      ${taskList()}
    </section>
    ${calendarList()}
    ${connBox()}
  `;
  const inp = $('#taskInput');
  inp.value = draft;
  if (keepFocus) inp.focus();
}

function calendarList() {
  if (!S.isGoogle()) return '';
  const { calendars, hidden } = G.info();
  if (!calendars.length) return '';
  return `<section class="side-section"><h3>Takvimler</h3><div class="cal-list">${calendars.map(c =>
    `<label class="cal-item" style="--c:${c.color}"><input type="checkbox" data-cal="${esc(c.id)}" ${hidden[c.id] ? '' : 'checked'}><span>${esc(c.primary ? `${c.name} (ana)` : c.name)}</span></label>`).join('')}</div></section>`;
}

function connBox() {
  const st = G.status();
  if (st === 'ok') {
    const { email, lastError } = G.info();
    return `<div class="conn"><span class="dot ok"></span><b>Google’a bağlı</b><br>${esc(email || '')}
      ${lastError ? `<span class="err">Son eşitleme hatası: ${esc(lastError)}</span>` : ''}
      <br><button class="btn" data-act="g-refresh">Şimdi eşitle</button></div>`;
  }
  if (st === 'expired') {
    return `<div class="conn"><span class="dot warn"></span><b>Google oturumu doldu</b><br>Görünen bilgiler son eşitlemeden. Değişiklik yapmak için yeniden bağlan.
      <br><button class="btn primary" data-act="g-connect">Yeniden bağlan</button></div>`;
  }
  if (!G.isConfigured()) {
    return '<div class="conn"><span class="dot"></span><b>Yerel mod</b>: veriler bu cihazda. Google bağlantısı için önce kurulumdaki istemci kimliğini (Client ID) girmemiz gerekiyor.</div>';
  }
  return `<div class="conn"><span class="dot"></span><b>Yerel mod</b>: veriler sadece bu cihazda. Google’a bağlanınca etkinlikler ve görevler tüm cihazlarında eşitlenir.
    <br><button class="btn primary" data-act="g-connect">Google’a bağlan</button></div>`;
}

function renderBanner() {
  const b = $('#gBanner');
  if (G.status() === 'expired') {
    b.hidden = false;
    b.innerHTML = '<span>Google oturumu doldu. Takvimi güncel tutmak için tek dokunuşla yeniden bağlan.</span><button class="btn primary" data-act="g-connect">Yeniden bağlan</button>';
  } else b.hidden = true;
}

async function connectGoogle() {
  try { afterConnect(await G.connect()); } catch (e) { toast(e.message); }
}
function afterConnect(first) {
  toast(first ? 'Google’a bağlandı! Etkinlikler yükleniyor…' : 'Google oturumu yenilendi');
  // Bağlanmadan önce bu cihaza eklenenler varsa aktarmayı öner
  if (first && S.migratable().events.length + S.migratable().tasks.length) {
    setTimeout(() => { renderSettings(); settingsDlg.showModal(); }, 600);
  }
}

// Google hatalarını kullanıcıya anlaşılır göster
function fail(err) {
  if (err?.code === 'expired') toast(err.message, { label: 'Bağlan', fn: connectGoogle });
  else toast(err?.message ? `Olmadı: ${err.message}` : 'Bir şeyler ters gitti');
  console.warn(err);
}

function miniMonth(ref, { nav = false, year = false } = {}) {
  const s = S.settings();
  const first = D.startOfMonth(ref);
  const start = D.startOfWeek(first, s.weekStart);
  const rows = Math.ceil((D.dayDiff(start, first) + D.daysInMonth(first)) / 7);
  const busy = busyDays(start, D.addDays(start, rows * 7));
  const dows = Array.from({ length: 7 }, (_, i) => `<div class="dow">${D.DAY_SHORT[(s.weekStart + i) % 7][0]}</div>`).join('');
  let cells = '';
  for (let i = 0; i < rows * 7; i++) {
    const d = D.addDays(start, i);
    const k = D.dayKey(d);
    const cls = [d.getMonth() !== first.getMonth() && 'out', D.isToday(d) && 'today',
      !year && D.sameDay(d, ui.cursor) && 'sel', busy.has(k) && 'has'].filter(Boolean).join(' ');
    cells += (year && d.getMonth() !== first.getMonth())
      ? '<span></span>'
      : `<button class="${cls}" data-goto="${k}"${year ? ' data-to-view="day"' : ''} aria-label="${D.fmtLong(d)}">${d.getDate()}</button>`;
  }
  const head = nav
    ? `<div class="mini-head"><strong>${D.MONTHS[first.getMonth()]} ${first.getFullYear()}</strong><span>
        <button class="icon-btn" data-act="mini-prev" aria-label="Önceki ay">‹</button><button class="icon-btn" data-act="mini-next" aria-label="Sonraki ay">›</button></span></div>`
    : '';
  return `<div class="mini">${head}<div class="mini-grid">${dows}${cells}</div></div>`;
}

function busyDays(from, to) {
  const set = new Set();
  for (const o of S.occurrences(from, to)) {
    let d = D.startOfDay(o.start);
    const lastMs = o.allDay ? o.end.getTime() - 1 : Math.max(o.start.getTime(), o.end.getTime() - 1);
    for (let i = 0; i < 60 && d.getTime() <= lastMs; i++, d = D.addDays(d, 1)) set.add(D.dayKey(d));
  }
  for (const t of S.allTasks()) if (t.due && !t.done) set.add(t.due);
  return set;
}

function taskList() {
  const todayK = D.dayKey(new Date());
  const tomorrowK = D.dayKey(D.addDays(new Date(), 1));
  const open = S.allTasks().filter(t => !t.done).sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999') || a.createdAt - b.createdAt);
  const done = S.allTasks().filter(t => t.done).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
  const groups = [
    ['Gecikmiş', open.filter(t => t.due && t.due < todayK), 'overdue'],
    ['Bugün', open.filter(t => t.due === todayK)],
    ['Yarın', open.filter(t => t.due === tomorrowK)],
    ['Yakında', open.filter(t => t.due && t.due > tomorrowK)],
    ['Tarihsiz', open.filter(t => !t.due)],
  ];
  let html = groups.filter(g => g[1].length).map(([lbl, items, cls]) =>
    `<div class="task-group"><div class="lbl ${cls || ''}">${lbl}</div>${items.map(taskRow).join('')}</div>`).join('');
  if (!open.length) html += '<div class="task-group"><div class="lbl">Açık görev yok. Harika!</div></div>';
  if (done.length) {
    html += `<button class="link-btn" data-act="toggle-done">${ui.showDone ? 'Tamamlananları gizle' : `Tamamlananlar (${done.length})`}</button>`;
    if (ui.showDone) html += `<div class="task-group">${done.slice(0, 30).map(taskRow).join('')}</div>`;
  }
  return html;
}
function taskRow(t) {
  const due = t.due && !t.done ? `<div class="due">${D.relDay(D.fromKey(t.due))}</div>` : '';
  return `<div class="task ${t.done ? 'done' : ''}" data-task="${t.id}">
    <button class="chk" data-act="task-toggle" aria-label="${t.done ? 'Geri al' : 'Tamamla'}"></button>
    <div class="t">${esc(t.title)}${due}</div>
    <button class="x" data-act="task-del" aria-label="Sil">×</button></div>`;
}

// ================= Görünümler =================
function renderView() {
  const el = $('#view');
  if (ui.view === 'month') el.innerHTML = monthView();
  else if (ui.view === 'year') el.innerHTML = yearView();
  else if (ui.view === 'agenda') el.innerHTML = agendaView();
  else el.innerHTML = timeGrid(visibleDays());

  // Saat görünümlerinde ilk açılışta şu anki saate kaydır
  const key = `${ui.view}|${D.dayKey(ui.cursor)}`;
  if (key !== ui.scrollKey) {
    ui.scrollKey = key;
    if (['day', '3day', 'week'].includes(ui.view)) {
      const s = S.settings();
      const h = Math.max(s.dayStart, Math.min(new Date().getHours() - 1, s.dayEnd - 6));
      el.scrollTop = (h - s.dayStart) * hourH();
    } else el.scrollTop = 0;
  }
}
const hourH = () => HOUR_H[S.settings().density] || 48;

function timeGrid(days) {
  const s = S.settings();
  const H0 = s.dayStart, H1 = s.dayEnd, hh = hourH();
  const from = days[0], to = D.addDays(days[days.length - 1], 1);
  const occs = S.occurrences(from, to);
  const now = new Date();

  const head = days.map(d => `
    <button class="tg-dayhead ${D.isToday(d) ? 'today' : ''} ${d.getDay() % 6 === 0 ? 'weekend' : ''}" data-goto="${D.dayKey(d)}" data-to-view="day">
      <span class="dow">${D.DAY_SHORT[d.getDay()]}</span><span class="dnum">${d.getDate()}</span></button>`).join('');
  const gutter = s.showWeekNumbers && days.length > 1 ? `<div class="wk">H${D.isoWeek(days[0])}</div>` : '<div></div>';

  const allday = days.map(d => {
    const dEnd = D.addDays(d, 1);
    const items = occs.filter(o => o.allDay && o.start < dEnd && o.end > d).map(o => chip(o, { fill: true }));
    const tasks = S.tasksOn(D.dayKey(d)).map(taskChip);
    return `<div class="tg-adcell" data-date="${D.dayKey(d)}">${items.join('')}${tasks.join('')}</div>`;
  }).join('');

  let hours = '';
  for (let h = H0 + 1; h < H1; h++) hours += `<span style="top:${(h - H0) * hh}px">${D.pad(h)}:00</span>`;

  const cols = days.map(d => {
    const dayStartMs = d.getTime() + H0 * 3600000;
    const dayEndMs = d.getTime() + H1 * 3600000;
    const items = occs.filter(o => !o.allDay && o.start.getTime() < dayEndMs && o.end.getTime() > dayStartMs)
      .map(o => ({ o, s: Math.max(o.start.getTime(), dayStartMs), e: Math.max(Math.min(o.end.getTime(), dayEndMs), Math.max(o.start.getTime(), dayStartMs) + 20 * 60000) }));
    layoutLanes(items);
    const blocks = items.map(({ o, s: st, e, lane, cols }) => {
      const top = (st - dayStartMs) / 3600000 * hh;
      const height = Math.max(18, (e - st) / 3600000 * hh - 2);
      const w = 100 / cols;
      const short = height < 34;
      const timeTxt = `${D.fmtTime(o.start)}–${D.fmtTime(o.end)}`;
      return `<button class="ev ${short ? 'short' : ''} ${o.end < now ? 'past' : ''}" data-ev="${o.id}"
        style="--c:${S.colorHex(o.color)};top:${top}px;height:${height}px;left:calc(${lane * w}% + 1px);width:calc(${w}% - 3px)"
        title="${esc(o.title)} · ${timeTxt}">
        <span class="et">${short ? `${D.fmtTime(o.start)} ` : ''}${esc(o.title)}</span>
        ${short ? '' : `<span class="em">${timeTxt}${o.location ? ` · ${esc(o.location)}` : ''}</span>`}</button>`;
    }).join('');
    let nowLine = '';
    if (D.isToday(d)) {
      const mins = now.getHours() * 60 + now.getMinutes();
      if (mins >= H0 * 60 && mins <= H1 * 60) nowLine = `<div class="now-line" style="top:${(mins - H0 * 60) / 60 * hh}px"></div>`;
    }
    return `<div class="tg-col ${D.isToday(d) ? 'today' : ''}" data-date="${D.dayKey(d)}" style="height:${(H1 - H0) * hh}px">${blocks}${nowLine}</div>`;
  }).join('');

  return `<div class="tg" style="--cols:${days.length}">
    <div class="tg-top">
      <div class="tg-row">${gutter}${head}</div>
      <div class="tg-row tg-allday"><div class="gl">tüm gün</div>${allday}</div>
    </div>
    <div class="tg-body"><div class="tg-hours">${hours}</div>${cols}</div>
  </div>`;
}

// Çakışan etkinlikleri yan yana dizer
function layoutLanes(items) {
  items.sort((a, b) => a.s - b.s || b.e - a.e);
  let cluster = [], lanes = [], clusterEnd = -Infinity;
  const flush = () => { cluster.forEach(it => { it.cols = lanes.length; }); cluster = []; lanes = []; clusterEnd = -Infinity; };
  for (const it of items) {
    if (cluster.length && it.s >= clusterEnd) flush();
    let lane = lanes.findIndex(end => end <= it.s);
    if (lane === -1) { lane = lanes.length; lanes.push(it.e); } else lanes[lane] = it.e;
    it.lane = lane;
    cluster.push(it);
    clusterEnd = Math.max(clusterEnd, it.e);
  }
  flush();
}

function chip(o, { fill = false } = {}) {
  const past = o.end < new Date();
  const tm = !o.allDay ? `<span class="tm">${D.fmtTime(o.start)}</span>` : '';
  return `<button class="chip ${fill || o.allDay ? 'fill' : ''} ${past ? 'past' : ''}" data-ev="${o.id}" style="--c:${S.colorHex(o.color)}" title="${esc(o.title)}">
    ${o.allDay ? '' : '<span class="cd"></span>'}${tm}<span class="ct">${esc(o.title)}</span></button>`;
}
function taskChip(t) {
  return `<button class="chip task ${t.done ? 'done' : ''}" data-task-chip="${t.id}" title="Görev: ${esc(t.title)} (tıkla: tamamla)">
    <span class="cd"></span><span class="ct">${esc(t.title)}</span></button>`;
}

function monthView() {
  const s = S.settings();
  const first = D.startOfMonth(ui.cursor);
  const start = D.startOfWeek(first, s.weekStart);
  const rows = Math.ceil((D.dayDiff(start, first) + D.daysInMonth(first)) / 7);
  const end = D.addDays(start, rows * 7);
  const occs = S.occurrences(start, end);
  const byDay = new Map();
  for (const o of occs) {
    let d = D.startOfDay(o.start);
    const lastMs = o.allDay ? o.end.getTime() - 1 : Math.max(o.start.getTime(), o.end.getTime() - 1);
    for (let i = 0; i < 42 && d.getTime() <= lastMs; i++, d = D.addDays(d, 1)) {
      const k = D.dayKey(d);
      if (!byDay.has(k)) byDay.set(k, []);
      byDay.get(k).push(o);
    }
  }
  const max = isMobile() ? 3 : 4;
  const head = Array.from({ length: 7 }, (_, i) => `<div>${D.DAY_SHORT[(s.weekStart + i) % 7]}</div>`).join('');
  let cells = '';
  for (let i = 0; i < rows * 7; i++) {
    const d = D.addDays(start, i);
    const k = D.dayKey(d);
    const items = (byDay.get(k) || []).map(o => chip(o));
    const tasks = S.tasksOn(k).filter(t => !t.done).map(taskChip);
    const all = [...items, ...tasks];
    const shown = all.slice(0, all.length > max ? max - 1 : max);
    const more = all.length - shown.length;
    cells += `<div class="mcell ${d.getMonth() !== first.getMonth() ? 'out' : ''} ${D.isToday(d) ? 'today' : ''}" data-goto="${k}" data-to-view="day">
      <span class="mn">${d.getDate()}</span>${shown.join('')}${more > 0 ? `<button class="more" data-goto="${k}" data-to-view="day">+${more} daha</button>` : ''}</div>`;
  }
  return `<div class="mv"><div class="mv-head">${head}</div><div class="mv-grid" style="grid-template-rows:repeat(${rows},minmax(0,1fr))">${cells}</div></div>`;
}

function yearView() {
  const y = ui.cursor.getFullYear();
  const now = new Date();
  let html = '';
  for (let m = 0; m < 12; m++) {
    const ref = new Date(y, m, 1);
    const cur = now.getFullYear() === y && now.getMonth() === m;
    html += `<div class="ym ${cur ? 'cur' : ''}"><h4><button data-goto="${D.dayKey(ref)}" data-to-view="month">${D.MONTHS[m]}</button></h4>${miniMonth(ref, { year: true })}</div>`;
  }
  return `<div class="yv">${html}</div>`;
}

function agendaView() {
  const from = ui.cursor, to = D.addDays(from, 60);
  const occs = S.occurrences(from, to);
  const todayK = D.dayKey(new Date());
  const byDay = new Map();
  const add = (k, item) => { if (!byDay.has(k)) byDay.set(k, []); byDay.get(k).push(item); };
  for (const o of occs) {
    // Çok günlü etkinlikler her gününde görünsün
    let d = D.startOfDay(o.start < from ? from : o.start);
    const lastMs = o.allDay ? o.end.getTime() - 1 : Math.max(o.start.getTime(), o.end.getTime() - 1);
    for (let i = 0; i < 60 && d.getTime() <= lastMs && d < to; i++, d = D.addDays(d, 1)) add(D.dayKey(d), { o });
  }
  for (const t of S.allTasks()) {
    if (t.done || !t.due) continue;
    let k = t.due;
    if (k < todayK && D.dayKey(from) <= todayK) k = todayK; // gecikmişleri bugüne topla
    if (k >= D.dayKey(from) && k < D.dayKey(to)) add(k, { t, overdue: t.due < todayK });
  }
  const keys = [...byDay.keys()].sort();
  if (!keys.length) return '<div class="av"><p class="empty">Önümüzdeki 60 günde planlanmış bir şey yok.<br>Yukarıdaki hızlı ekle kutusunu dene.</p></div>';
  return `<div class="av">${keys.map(k => {
    const d = D.fromKey(k);
    const items = byDay.get(k).map(({ o, t, overdue }) => {
      if (t) return `<button class="ag-item task" data-task-chip="${t.id}"><span class="tm">${overdue ? 'Gecikmiş' : 'Görev'}</span><span class="cd"></span><span class="tt">${esc(t.title)}</span></button>`;
      const tm = o.allDay ? 'Tüm gün' : `${D.fmtTime(o.start)}–${D.fmtTime(o.end)}`;
      return `<button class="ag-item" data-ev="${o.id}" style="--c:${S.colorHex(o.color)}"><span class="tm">${tm}</span><span class="cd"></span>
        <span class="tt">${esc(o.title)}${o.location ? `<span class="loc">${esc(o.location)}</span>` : ''}</span></button>`;
    }).join('');
    const diff = D.dayDiff(new Date(), d);
    const big = diff === 0 ? 'Bugün' : diff === 1 ? 'Yarın' : D.DAY_NAMES[d.getDay()];
    const small = `${diff === 0 || diff === 1 ? `${D.DAY_NAMES[d.getDay()]}, ` : ''}${d.getDate()} ${D.MONTHS[d.getMonth()]}${d.getFullYear() !== new Date().getFullYear() ? ` ${d.getFullYear()}` : ''}`;
    return `<div class="ag-day"><div class="ag-date ${k === todayK ? 'today' : ''}">${big}<small>${small}</small></div><div class="ag-items">${items}</div></div>`;
  }).join('')}</div>`;
}

// ================= Etkinlik düzenleyici =================
const editor = $('#editor');
const edForm = $('#edForm');
let editing = null;

function openEditor(ev) {
  editing = ev;
  const isNew = !ev.id;
  $('#edHeading').textContent = isNew ? 'Yeni etkinlik' : 'Etkinliği düzenle';
  const f = edForm.elements;
  const start = new Date(ev.start), end = new Date(ev.end);
  f.title.value = ev.title || '';
  f.allDay.checked = !!ev.allDay;
  f.sd.value = D.dayKey(start);
  f.st.value = D.fmtTime(start);
  const endShown = ev.allDay ? D.addDays(end, -1) : end;
  f.ed.value = D.dayKey(endShown < start ? start : endShown);
  f.et.value = D.fmtTime(end);
  f.repeat.value = ['daily', 'weekdays', 'weekly', 'monthly', 'yearly'].includes(ev.repeat) ? ev.repeat : 'none';
  const rem = ev.reminder == null ? '' : String(ev.reminder);
  if (![...f.reminder.options].some(o => o.value === rem)) f.reminder.add(new Option(`${rem} dk önce`, rem));
  f.reminder.value = rem;
  f.location.value = ev.location || '';
  f.notes.value = ev.notes || '';
  edForm.dataset.color = ev.color || 'blue';
  $('#edColors').innerHTML = S.COLORS.map(c =>
    `<button type="button" data-color="${c.id}" style="--c:${c.hex}" class="${c.id === edForm.dataset.color ? 'on' : ''}" aria-label="${c.name}"></button>`).join('');
  const google = S.isGoogle();
  const ro = !!ev.readOnly;
  edForm.classList.toggle('ro', ro);
  $('#edReadOnly').hidden = !ro;
  $('button[type="submit"]', edForm).hidden = ro;
  $('#edDelete').hidden = isNew || ro;
  // Takvim seçimi: sadece Google'da yeni etkinlik oluştururken
  const calRow = $('#edCalRow');
  calRow.hidden = !(google && isNew);
  if (google && isNew) {
    const { calendars, defaultCal } = G.info();
    f.cal.innerHTML = calendars.filter(c => c.writable).map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
    f.cal.value = ev.calId || defaultCal;
  }
  // Tekrar bilgisi
  const hint = $('#edRepeatHint');
  f.repeat.disabled = !!ev.recurring;
  if (ev.recurring) { hint.textContent = 'Tekrarlayan bir etkinliğin tek bir günü. Değişiklikler sadece bu güne uygulanır; serinin tamamı için Google Takvim’de aç.'; hint.hidden = false; }
  else if (!isNew && ev.source !== 'google' && ev.repeat && ev.repeat !== 'none') { hint.textContent = 'Tekrarlayan etkinlik: değişiklik tüm seriye uygulanır.'; hint.hidden = false; }
  else if (ev.fromGmail) { hint.textContent = 'Bu etkinliği Gmail otomatik ekledi. Google bazı alanlarının değiştirilmesine izin vermeyebilir.'; hint.hidden = false; }
  else hint.hidden = true;
  const link = $('#edLink');
  link.hidden = !ev.link;
  if (ev.link) link.href = ev.link;
  $('#edError').hidden = true;
  syncAllDay();
  editor.showModal();
  if (isNew) f.title.focus();
}
function syncAllDay() {
  const off = edForm.elements.allDay.checked;
  $$('.tf', edForm).forEach(l => l.classList.toggle('off', off));
}
edForm.elements.allDay.addEventListener('change', syncAllDay);
// Başlangıç değişince bitişi aynı süre kadar kaydır
let lastStart = null;
['sd', 'st'].forEach(n => {
  edForm.elements[n].addEventListener('focus', () => { lastStart = readStart(); });
  edForm.elements[n].addEventListener('change', () => {
    const ns = readStart(); const f = edForm.elements;
    if (!lastStart || !ns) return;
    const end = D.fromKey(f.ed.value, f.et.value);
    const moved = new Date(end.getTime() + (ns - lastStart));
    f.ed.value = D.dayKey(moved); f.et.value = D.fmtTime(moved);
    lastStart = ns;
  });
});
function readStart() { const f = edForm.elements; return f.sd.value ? D.fromKey(f.sd.value, f.st.value) : null; }

$('#edColors').addEventListener('click', e => {
  const b = e.target.closest('[data-color]');
  if (!b) return;
  edForm.dataset.color = b.dataset.color;
  $$('#edColors button').forEach(x => x.classList.toggle('on', x === b));
});
edForm.addEventListener('submit', async e => {
  e.preventDefault();
  if (editing?.readOnly) return;
  const f = edForm.elements;
  const err = $('#edError');
  if (!f.sd.value || !f.ed.value) { err.textContent = 'Lütfen tarih seç.'; err.hidden = false; return; }
  const allDay = f.allDay.checked;
  let start, end;
  if (allDay) { start = D.fromKey(f.sd.value); end = D.addDays(D.fromKey(f.ed.value), 1); }
  else { start = D.fromKey(f.sd.value, f.st.value || '09:00'); end = D.fromKey(f.ed.value, f.et.value || '10:00'); }
  if (end <= start && !allDay) { err.textContent = 'Bitiş, başlangıçtan sonra olmalı.'; err.hidden = false; return; }
  if (end <= start) end = D.addDays(start, 1);
  const btn = $('button[type="submit"]', edForm);
  btn.disabled = true;
  try {
    const saved = await S.saveEvent({ ...editing, title: f.title.value, allDay, start, end, repeat: f.repeat.value, reminder: f.reminder.value,
      location: f.location.value, notes: f.notes.value, color: edForm.dataset.color, demo: editing.demo,
      calId: editing.id ? editing.calId : (f.cal.value || undefined) });
    editor.close();
    toast(editing.id ? 'Etkinlik güncellendi' : `Eklendi: ${saved.title}`);
  } catch (ex) {
    err.textContent = ex.message || 'Kaydedilemedi'; err.hidden = false;
    if (ex.code === 'expired') fail(ex);
  } finally { btn.disabled = false; }
});
$('#edDelete').addEventListener('click', async () => {
  if (!editing?.id) return;
  try {
    const removed = await S.deleteEvent(editing.id);
    editor.close();
    toast(`Silindi: ${removed.title}`, { label: 'Geri al', fn: () => S.restoreEvent(removed).catch(fail) });
  } catch (ex) { fail(ex); }
});
$$('[data-close]').forEach(b => b.addEventListener('click', () => b.closest('dialog').close()));
$$('dialog').forEach(d => d.addEventListener('click', e => { if (e.target === d) d.close(); }));

function newEventAt(date, minutes) {
  const start = new Date(date); start.setHours(0, minutes, 0, 0);
  openEditor({ start, end: new Date(start.getTime() + 3600000), allDay: false, color: 'blue', repeat: 'none' });
}

// ================= Hızlı ekle =================
const qaInput = $('#qaInput');
const qaPreview = $('#qaPreview');
function currentParse() {
  const v = qaInput.value.trim();
  return v ? parseQuick(v, { kind: ui.kind }) : null;
}
function updatePreview() {
  const p = currentParse();
  if (!p) { qaPreview.hidden = true; return; }
  qaPreview.hidden = false;
  qaPreview.innerHTML = `<span>${p.kind === 'task' ? 'Görev' : 'Etkinlik'}:</span><span class="pill title">${esc(p.title)}</span>${describe(p).map(x => `<span class="pill">${esc(x)}</span>`).join('')}<span>· Enter ile ekle</span>`;
}
qaInput.addEventListener('input', updatePreview);
qaInput.addEventListener('keydown', e => { if (e.key === 'Escape') { qaInput.value = ''; updatePreview(); qaInput.blur(); } });
$('#qaKind').addEventListener('click', e => {
  const b = e.target.closest('[data-kind]');
  if (!b) return;
  ui.kind = b.dataset.kind;
  $$('#qaKind button').forEach(x => x.classList.toggle('on', x === b));
  qaInput.placeholder = ui.kind === 'task' ? 'Görev ekle: cuma faturayı öde' : 'Hızlı ekle: yarın 15’te dişçi';
  updatePreview();
  qaInput.focus();
});
$('#qaForm').addEventListener('submit', async e => {
  e.preventDefault();
  const p = currentParse();
  if (!p) { qaInput.focus(); return; }
  const text = qaInput.value;
  qaInput.value = '';
  updatePreview();
  try { await addParsed(p); }
  catch (ex) { qaInput.value = text; updatePreview(); fail(ex); } // hata olursa yazılanı geri koy
});
async function addParsed(p) {
  if (p.kind === 'task') {
    const t = await S.addTask({ title: p.title, due: p.due ? D.dayKey(p.due) : null });
    toast(`Görev eklendi: ${t.title}`, { label: 'Geri al', fn: () => S.deleteTask(t.id).catch(fail) });
    return;
  }
  const ev = await S.saveEvent({ title: p.title, start: p.start, end: p.end, allDay: p.allDay, repeat: p.repeat, reminder: p.reminder, color: 'blue' });
  // Yeni etkinlik görünmüyorsa oraya git
  if (!isVisible(p.start)) { ui.cursor = D.startOfDay(p.start); render(); }
  toast(`Eklendi: ${ev.title} · ${describe(p).slice(0, 2).join(', ')}`, { label: 'Geri al', fn: () => S.deleteEvent(ev.id).catch(fail) });
}
function isVisible(date) {
  if (ui.view === 'month') return date.getMonth() === ui.cursor.getMonth() && date.getFullYear() === ui.cursor.getFullYear();
  if (ui.view === 'year') return date.getFullYear() === ui.cursor.getFullYear();
  if (ui.view === 'agenda') return date >= ui.cursor && date < D.addDays(ui.cursor, 60);
  return visibleDays().some(d => D.sameDay(d, date));
}
$('#qaHelp').addEventListener('click', e => { e.stopPropagation(); $('#qaHelpBox').hidden = !$('#qaHelpBox').hidden; });
document.addEventListener('click', e => { if (!e.target.closest('#qaHelpBox, #qaHelp')) $('#qaHelpBox').hidden = true; });

// ================= Tıklama yönetimi =================
document.addEventListener('click', e => {
  const t = e.target;
  const act = t.closest('[data-act]')?.dataset.act;
  if (act) return handleAct(act, t);

  const evBtn = t.closest('[data-ev]');
  if (evBtn) {
    e.stopPropagation();
    const ev = S.getEvent(evBtn.dataset.ev);
    if (ev) openEditor(ev);
    return;
  }
  const tc = t.closest('[data-task-chip]');
  if (tc) { toggleTask(tc.dataset.taskChip); return; }

  const go = t.closest('[data-goto]');
  if (go) {
    const date = D.fromKey(go.dataset.goto);
    closeDrawer();
    if (go.dataset.toView) setView(go.dataset.toView, date);
    else { ui.cursor = date; ui.mini = null; render(); }
    return;
  }
  const col = t.closest('.tg-col');
  if (col) {
    const y = e.clientY - col.getBoundingClientRect().top;
    const s = S.settings();
    const mins = s.dayStart * 60 + Math.floor((y / hourH()) * 2) * 30;
    newEventAt(D.fromKey(col.dataset.date), Math.min(mins, s.dayEnd * 60 - 30));
    return;
  }
  const ad = t.closest('.tg-adcell');
  if (ad) {
    const d = D.fromKey(ad.dataset.date);
    openEditor({ start: d, end: D.addDays(d, 1), allDay: true, color: 'blue', repeat: 'none' });
  }
});

function handleAct(act, t) {
  switch (act) {
    case 'new-event': {
      closeDrawer();
      const now = new Date();
      const base = D.sameDay(ui.cursor, now) || ui.view === 'month' || ui.view === 'year' ? now : ui.cursor;
      const mins = D.sameDay(base, now) ? Math.ceil((now.getHours() * 60 + now.getMinutes() + 1) / 30) * 30 : 9 * 60;
      newEventAt(D.startOfDay(base), mins);
      break;
    }
    case 'mini-prev': ui.mini = D.addMonths(D.startOfMonth(ui.mini || ui.cursor), -1); renderSidebar(); break;
    case 'mini-next': ui.mini = D.addMonths(D.startOfMonth(ui.mini || ui.cursor), 1); renderSidebar(); break;
    case 'toggle-done': ui.showDone = !ui.showDone; renderSidebar(); break;
    case 'task-toggle': toggleTask(t.closest('[data-task]').dataset.task); break;
    case 'task-del':
      S.deleteTask(t.closest('[data-task]').dataset.task)
        .then(removed => removed && toast(`Görev silindi: ${removed.title}`, { label: 'Geri al', fn: () => S.restoreTask(removed).catch(fail) }))
        .catch(fail);
      break;
    case 'g-connect': connectGoogle(); break;
    case 'g-refresh': G.refresh().then(() => toast('Eşitlendi')); break;
  }
}
function toggleTask(id) {
  const task = S.allTasks().find(x => x.id === id);
  if (!task) return;
  const done = !task.done;
  S.updateTask(id, { done })
    .then(() => { if (done) toast(`Tamamlandı: ${task.title}`, { label: 'Geri al', fn: () => S.updateTask(id, { done: false }).catch(fail) }); })
    .catch(fail);
}

document.addEventListener('submit', e => {
  if (e.target.id !== 'taskForm') return;
  e.preventDefault();
  const inp = $('#taskInput');
  const v = inp.value.trim();
  if (!v) return;
  const p = parseQuick(v, { kind: 'task' });
  inp.value = '';
  S.addTask({ title: p.title, due: p.due ? D.dayKey(p.due) : null })
    .then(() => $('#taskInput')?.focus())
    .catch(ex => { const i = $('#taskInput'); if (i) i.value = v; fail(ex); });
});

document.addEventListener('change', e => {
  const cb = e.target.closest('[data-cal]');
  if (cb) G.setHidden(cb.dataset.cal, !cb.checked);
});

// Üst çubuk
$('#btnToday').addEventListener('click', goToday);
$('#btnPrev').addEventListener('click', () => navigate(-1));
$('#btnNext').addEventListener('click', () => navigate(1));
$('#viewSeg').addEventListener('click', e => { const b = e.target.closest('[data-view]'); if (b) setView(b.dataset.view); });
$('#btnMenu').addEventListener('click', () => $('#app').classList.add('drawer-open'));
$('#scrim').addEventListener('click', closeDrawer);
function closeDrawer() { $('#app').classList.remove('drawer-open'); }

// Klavye kısayolları
document.addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.target.closest('input, textarea, select, dialog')) return;
  const map = { t: goToday, ArrowLeft: () => navigate(-1), ArrowRight: () => navigate(1), j: () => navigate(1), k: () => navigate(-1),
    d: () => setView('day'), '3': () => setView('3day'), w: () => setView('week'), m: () => setView('month'), y: () => setView('year'), a: () => setView('agenda'),
    n: () => qaInput.focus(), '/': () => qaInput.focus() };
  const fn = map[e.key];
  if (fn) { e.preventDefault(); fn(); }
});

// Telefonda sağa/sola kaydırarak gezinme
let touch = null;
$('#view').addEventListener('touchstart', e => { if (e.touches.length === 1) touch = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() }; }, { passive: true });
$('#view').addEventListener('touchend', e => {
  if (!touch) return;
  const dx = e.changedTouches[0].clientX - touch.x, dy = e.changedTouches[0].clientY - touch.y;
  if (Math.abs(dx) > 70 && Math.abs(dy) < 50 && Date.now() - touch.t < 600) navigate(dx < 0 ? 1 : -1);
  touch = null;
}, { passive: true });

// ================= Ayarlar =================
const settingsDlg = $('#settings');
$('#btnSettings').addEventListener('click', () => { renderSettings(); settingsDlg.showModal(); });

function renderSettings() {
  const s = S.settings();
  const opt = (v, label, cur) => `<option value="${v}" ${String(cur) === String(v) ? 'selected' : ''}>${label}</option>`;
  const hours = (cur, from, to) => Array.from({ length: to - from + 1 }, (_, i) => opt(from + i, `${D.pad(from + i)}:00`, cur)).join('');
  const notifState = !('Notification' in window) ? 'Bu tarayıcı desteklemiyor'
    : Notification.permission === 'granted' ? 'İzin verildi' : Notification.permission === 'denied' ? 'Engellendi (tarayıcı ayarlarından aç)' : 'Henüz izin verilmedi';
  $('#settingsBody').innerHTML = `
    ${googleSettings()}
    <div class="set-group">
      <h4>Görünüm</h4>
      <div class="set-row"><span>Tema</span><select data-set="theme">${opt('auto', 'Sistem', s.theme)}${opt('light', 'Açık', s.theme)}${opt('dark', 'Koyu', s.theme)}</select></div>
      <div class="set-row"><span>Vurgu rengi</span><div class="swatches" id="accentSw">${S.COLORS.map(c => `<button type="button" data-accent="${c.id}" style="--c:${c.hex}" class="${c.id === s.accent ? 'on' : ''}" aria-label="${c.name}"></button>`).join('')}</div></div>
      <div class="set-row"><span>Yoğunluk<small>Saat satırlarının yüksekliği</small></span><select data-set="density">${opt('compact', 'Sıkı', s.density)}${opt('normal', 'Normal', s.density)}${opt('wide', 'Geniş', s.density)}</select></div>
      <div class="set-row"><span>Açılış görünümü</span><select data-set="defaultView">${opt('auto', 'Otomatik', s.defaultView)}${opt('day', 'Gün', s.defaultView)}${opt('3day', '3 Gün', s.defaultView)}${opt('week', 'Hafta', s.defaultView)}${opt('month', 'Ay', s.defaultView)}${opt('agenda', 'Ajanda', s.defaultView)}</select></div>
    </div>
    <div class="set-group">
      <h4>Takvim</h4>
      <div class="set-row"><span>Hafta başlangıcı</span><select data-set="weekStart" data-num>${opt(1, 'Pazartesi', s.weekStart)}${opt(0, 'Pazar', s.weekStart)}</select></div>
      <div class="set-row"><span>Gün başlangıcı</span><select data-set="dayStart" data-num>${hours(s.dayStart, 0, 12)}</select></div>
      <div class="set-row"><span>Gün bitişi</span><select data-set="dayEnd" data-num>${hours(s.dayEnd, 13, 24)}</select></div>
      <label class="set-row check"><span>Hafta görünümünde hafta sonu</span><input type="checkbox" data-set="showWeekends" ${s.showWeekends ? 'checked' : ''}></label>
      <label class="set-row check"><span>Hafta numaraları</span><input type="checkbox" data-set="showWeekNumbers" ${s.showWeekNumbers ? 'checked' : ''}></label>
    </div>
    <div class="set-group">
      <h4>Hatırlatıcılar</h4>
      <div class="set-row"><span>Bildirimler<small>${notifState}. Uygulama açıkken çalışır.${S.isGoogle() ? ' Telefonda Google Takvim uygulaması kuruluysa hatırlatmalar oradan da gelir.' : ''}</small></span><button class="btn" id="btnNotif">İzin iste</button></div>
    </div>
    <div class="set-group">
      <h4>Veriler</h4>
      <div class="set-row"><span>Takvim dosyası içe aktar (.ics)<small>Sitelerden indirdiğin "Takvime ekle" dosyaları${S.isGoogle() ? '. Google Takvim’ine eklenir' : ''}</small></span><label class="btn" style="display:inline-grid;place-items:center">Dosya seç<input type="file" id="icsFile" accept=".ics,text/calendar" hidden></label></div>
      <div class="set-btns">
        <button class="btn" id="btnExport">Yedek indir</button>
        <label class="btn" style="display:inline-grid;place-items:center">Yedekten yükle<input type="file" id="jsonFile" accept=".json,application/json" hidden></label>
        ${S.hasDemo() ? '<button class="btn" id="btnDemo">Örnek verileri sil</button>' : ''}
        <button class="btn danger" id="btnReset">Her şeyi sıfırla</button>
      </div>
    </div>
    <p class="hint">Kısayollar: <b>T</b> bugün · <b>← →</b> önceki/sonraki · <b>D 3 W M Y A</b> görünümler · <b>N</b> hızlı ekle</p>`;
}
settingsDlg.addEventListener('change', async e => {
  const el = e.target;
  if (el.name === 'gDefaultCal') { G.setDefaultCal(el.value); return; }
  if (el.dataset.set) {
    const v = el.type === 'checkbox' ? el.checked : el.hasAttribute('data-num') ? Number(el.value) : el.value;
    S.updateSettings({ [el.dataset.set]: v });
    if (el.dataset.set === 'defaultView' && VIEWS.includes(v)) setView(v);
    if (el.dataset.set === 'dayStart' || el.dataset.set === 'density') ui.scrollKey = '';
    render();
  }
  if (el.id === 'icsFile' && el.files[0]) {
    try { const n = await S.importICS(await el.files[0].text()); toast(n ? `${n} etkinlik içe aktarıldı` : 'Dosyada etkinlik bulunamadı'); }
    catch (ex) { fail(ex); }
    el.value = '';
  }
  if (el.id === 'jsonFile' && el.files[0]) {
    try { S.importJSON(await el.files[0].text()); toast('Yedek yüklendi'); renderSettings(); }
    catch { toast('Bu dosya geçerli bir yedek değil'); }
    el.value = '';
  }
});
settingsDlg.addEventListener('click', async e => {
  const t = e.target;
  const acc = t.closest('[data-accent]');
  if (acc) { S.updateSettings({ accent: acc.dataset.accent }); renderSettings(); return; }
  if (t.id === 'btnNotif') {
    if (!('Notification' in window)) { toast('Bu tarayıcı bildirim desteklemiyor. iPhone’da önce uygulamayı ana ekrana ekle.'); return; }
    const r = await Notification.requestPermission();
    S.updateSettings({ notify: r === 'granted' });
    renderSettings();
  }
  if (t.id === 'btnGConnect') { settingsDlg.close(); connectGoogle(); return; }
  if (t.id === 'btnGDisconnect') {
    if (confirm('Google bağlantısı kesilsin mi? Google’daki verilerin silinmez; bu cihaz yerel moda döner.')) { G.disconnect(); renderSettings(); toast('Google bağlantısı kesildi'); }
    return;
  }
  if (t.id === 'btnMigrate') {
    t.disabled = true;
    const total = S.migratable().events.length + S.migratable().tasks.length;
    try {
      const r = await S.migrateToGoogle(n => { t.textContent = `Aktarılıyor… ${n}/${total}`; });
      toast(`${r.events} etkinlik ve ${r.tasks} görev Google’a aktarıldı`);
    } catch (ex) { fail(ex); }
    renderSettings();
    return;
  }
  if (t.id === 'btnExport') {
    const blob = new Blob([S.exportJSON()], { type: 'application/json' });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `takvimim-yedek-${D.dayKey(new Date())}.json` });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  if (t.id === 'btnDemo') { S.clearDemo(); toast('Örnek veriler silindi'); renderSettings(); }
  if (t.id === 'btnReset' && confirm('Tüm etkinlikler, görevler ve ayarlar silinecek. Emin misin?')) { S.resetAll(); renderSettings(); toast('Her şey sıfırlandı'); }
});

function googleSettings() {
  const st = G.status();
  if (!G.isConfigured()) {
    return `<div class="set-group"><h4>Google</h4><p class="hint">Google bağlantısı için <b>js/config.js</b> dosyasına Google Cloud’dan aldığın istemci kimliği (Client ID) girilmeli.</p></div>`;
  }
  if (st === 'off') {
    return `<div class="set-group"><h4>Google</h4>
      <div class="set-row"><span>Google Takvim ve Görevler<small>Bağlanınca etkinlikler, görevler ve Gmail’den gelen rezervasyonlar tüm cihazlarında eşitlenir.</small></span><button class="btn primary" id="btnGConnect">Bağlan</button></div></div>`;
  }
  const { email, calendars, defaultCal } = G.info();
  const { events, tasks } = S.migratable();
  const n = events.length + tasks.length;
  return `<div class="set-group"><h4>Google</h4>
    <div class="set-row"><span>${st === 'ok' ? 'Bağlı' : 'Oturum doldu'}<small>${esc(email || '')}</small></span>
      ${st === 'ok' ? '' : '<button class="btn primary" id="btnGConnect">Yeniden bağlan</button>'}<button class="btn" id="btnGDisconnect">Bağlantıyı kes</button></div>
    <div class="set-row"><span>Yeni etkinlikler şu takvime</span><select name="gDefaultCal">${calendars.filter(c => c.writable).map(c => `<option value="${esc(c.id)}" ${c.id === defaultCal ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
    ${n ? `<div class="set-row"><span>Bu cihazdaki ${events.length} etkinlik ve ${tasks.length} görev<small>Google’a bağlanmadan önce eklediklerin. Aktarınca tüm cihazlarında görünür.</small></span><button class="btn primary" id="btnMigrate">Google’a aktar</button></div>` : ''}
  </div>`;
}

// ================= Bildirim balonu =================
function toast(msg, action) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = `<span>${esc(msg)}</span>`;
  if (action) {
    const b = document.createElement('button');
    b.textContent = action.label;
    b.onclick = () => { action.fn(); el.remove(); };
    el.appendChild(b);
  }
  $('#toasts').appendChild(el);
  setTimeout(() => el.remove(), action ? 6000 : 3500);
}

// ================= Hatırlatıcılar =================
async function checkReminders() {
  const now = Date.now();
  const occs = S.occurrences(new Date(now - 3600000), new Date(now + 2 * 864e5));
  for (const o of occs) {
    if (o.reminder == null) continue;
    const at = o.start.getTime() - o.reminder * 60000;
    if (now >= at && now < o.start.getTime() + 10 * 60000 && !S.wasNotified(o.occId)) {
      S.markNotified(o.occId);
      const when = o.allDay ? D.relDay(o.start) : `${D.relDay(o.start)} ${D.fmtTime(o.start)}`;
      toast(`Hatırlatma: ${o.title} · ${when}`);
      if ('Notification' in window && Notification.permission === 'granted') {
        const body = `${when}${o.location ? ` · ${o.location}` : ''}`;
        try {
          const reg = await navigator.serviceWorker?.getRegistration();
          if (reg) reg.showNotification(o.title, { body, icon: 'icons/icon-192.png', tag: o.occId });
          else new Notification(o.title, { body, tag: o.occId });
        } catch { /* yoksay */ }
      }
    }
  }
}

// ================= Başlat =================
S.subscribe(render);
render();
let lastSync = Date.now();
setInterval(() => {
  if (Date.now() - lastSync > 5 * 60000 && !document.hidden) { lastSync = Date.now(); G.refresh(); }
  // Şimdi çizgisini ve "geçmiş" durumunu güncel tut (yazarken çizim yapma)
  if (!document.activeElement?.matches('input, textarea, select') && !document.querySelector('dialog[open]')) renderView();
  checkReminders();
}, 30000);
checkReminders();
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  if (Date.now() - lastSync > 60000) { lastSync = Date.now(); G.refresh(); }
  render(); checkReminders();
});
// Google giriş sayfasından dönüldüyse girişi tamamla; değilse güncel verileri çek
G.finishLogin().then(r => {
  if (!r) { if (G.status() === 'ok') G.refresh(); return; }
  if (r.error) toast(r.error);
  else afterConnect(r.first);
});
// Google giriş betiğini önceden yükle (giriş penceresi tıklamada anında açılsın)
if (G.isConfigured()) G.preload().catch(() => { /* çevrimdışı olabilir */ });
matchMedia('(max-width: 640px)').addEventListener('change', render);

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => { /* yoksay */ });
}
