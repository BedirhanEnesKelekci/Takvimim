// Veri katmanı. Şimdilik her şey bu cihazda (localStorage) tutuluyor.
// 2. adımda aynı fonksiyonların arkasına Google Takvim bağlantısı gelecek,
// böylece arayüz kodunu değiştirmemize gerek kalmayacak.

import { addDays, addMonths, startOfDay, dayKey } from './dates.js';

const KEY = 'takvimim.v1';
const NOTIFIED_KEY = 'takvimim.notified';

export const COLORS = [
  { id: 'blue', hex: '#4f6bed', name: 'Mavi' },
  { id: 'red', hex: '#e5484d', name: 'Kırmızı' },
  { id: 'orange', hex: '#f76b15', name: 'Turuncu' },
  { id: 'yellow', hex: '#d9a000', name: 'Sarı' },
  { id: 'green', hex: '#30a46c', name: 'Yeşil' },
  { id: 'teal', hex: '#12a594', name: 'Turkuaz' },
  { id: 'purple', hex: '#8e4ec6', name: 'Mor' },
  { id: 'pink', hex: '#d6409f', name: 'Pembe' },
  { id: 'gray', hex: '#7c8496', name: 'Gri' },
];
export const colorHex = id => (COLORS.find(c => c.id === id) || COLORS[0]).hex;

const DEFAULT_SETTINGS = {
  theme: 'auto',          // auto | light | dark
  accent: 'blue',
  density: 'normal',      // compact | normal | wide
  weekStart: 1,           // 1 = Pazartesi, 0 = Pazar
  defaultView: 'auto',    // auto: masaüstünde hafta, telefonda 3 gün
  dayStart: 6,
  dayEnd: 24,
  showWeekends: true,
  showWeekNumbers: false,
  notify: false,
};

let state = load();
const listeners = new Set();

function uid() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const s = JSON.parse(raw);
      return { events: s.events || [], tasks: s.tasks || [], settings: { ...DEFAULT_SETTINGS, ...(s.settings || {}) } };
    }
  } catch { /* gizli sekme vb. */ }
  return { events: demoEvents(), tasks: demoTasks(), settings: { ...DEFAULT_SETTINGS } };
}

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* yer yoksa sessizce geç */ }
  listeners.forEach(fn => fn());
}

export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }

// ---------- Ayarlar ----------
export const settings = () => state.settings;
export function updateSettings(patch) { state.settings = { ...state.settings, ...patch }; save(); }

// ---------- Etkinlikler ----------
export const allEvents = () => state.events;
export const getEvent = id => state.events.find(e => e.id === id);

export function saveEvent(ev) {
  const clean = {
    id: ev.id || uid(),
    title: (ev.title || '').trim() || 'Adsız etkinlik',
    start: new Date(ev.start).toISOString(),
    end: new Date(ev.end).toISOString(),
    allDay: !!ev.allDay,
    color: ev.color || 'blue',
    repeat: ev.repeat || 'none',
    reminder: ev.reminder === '' || ev.reminder == null ? null : Number(ev.reminder),
    location: ev.location || '',
    notes: ev.notes || '',
    source: ev.source || 'local',
    demo: ev.demo || undefined,
  };
  const i = state.events.findIndex(e => e.id === clean.id);
  if (i >= 0) state.events[i] = clean; else state.events.push(clean);
  save();
  return clean;
}

export function deleteEvent(id) {
  const ev = getEvent(id);
  state.events = state.events.filter(e => e.id !== id);
  save();
  return ev;
}

// Belirli bir aralıktaki tüm etkinlik "örneklerini" döndürür (tekrarlayanlar açılır)
export function occurrences(from, to) {
  const out = [];
  for (const ev of state.events) {
    const s = new Date(ev.start), e = new Date(ev.end);
    const dur = Math.max(0, e - s);
    const push = os => {
      const oe = new Date(os.getTime() + dur);
      if (os < to && (oe > from || (dur === 0 && os >= from))) {
        out.push({ ...ev, start: os, end: oe, occId: `${ev.id}@${os.getTime()}` });
      }
    };
    if (!ev.repeat || ev.repeat === 'none') { push(s); continue; }

    // Uzun geçmişteki seriler için başa sar
    let i = 0;
    if (ev.repeat === 'daily' || ev.repeat === 'weekdays' || ev.repeat === 'weekly') {
      const step = ev.repeat === 'weekly' ? 7 : 1;
      const days = Math.floor((startOfDay(from) - startOfDay(s)) / 86400000) - Math.ceil(dur / 86400000) - 1;
      i = Math.max(0, Math.floor(days / step));
    }
    for (let n = 0; n < 1500; n++, i++) {
      let os;
      if (ev.repeat === 'daily' || ev.repeat === 'weekdays') os = addDays(s, i);
      else if (ev.repeat === 'weekly') os = addDays(s, i * 7);
      else if (ev.repeat === 'monthly') os = addMonths(s, i);
      else if (ev.repeat === 'yearly') os = addMonths(s, i * 12);
      else break;
      if (os >= to) break;
      if (ev.repeat === 'weekdays' && (os.getDay() === 0 || os.getDay() === 6)) continue;
      push(os);
    }
  }
  return out.sort((a, b) => a.start - b.start || (b.allDay - a.allDay));
}

// ---------- Görevler ----------
export const allTasks = () => state.tasks;

export function addTask({ title, due = null }) {
  const t = { id: uid(), title: (title || '').trim() || 'Adsız görev', due, done: false, createdAt: Date.now() };
  state.tasks.push(t);
  save();
  return t;
}
export function updateTask(id, patch) {
  const t = state.tasks.find(x => x.id === id);
  if (!t) return;
  Object.assign(t, patch);
  if (patch.done === true) t.doneAt = Date.now();
  save();
}
export function deleteTask(id) {
  const t = state.tasks.find(x => x.id === id);
  state.tasks = state.tasks.filter(x => x.id !== id);
  save();
  return t;
}
export function restoreTask(t) { state.tasks.push(t); save(); }
export function tasksOn(key) { return state.tasks.filter(t => t.due === key); }

// ---------- Hatırlatma kaydı ----------
export function wasNotified(occId) {
  try { return (JSON.parse(localStorage.getItem(NOTIFIED_KEY) || '{}'))[occId]; } catch { return false; }
}
export function markNotified(occId) {
  try {
    const m = JSON.parse(localStorage.getItem(NOTIFIED_KEY) || '{}');
    m[occId] = Date.now();
    const weekAgo = Date.now() - 7 * 864e5;
    for (const k in m) if (m[k] < weekAgo) delete m[k];
    localStorage.setItem(NOTIFIED_KEY, JSON.stringify(m));
  } catch { /* yoksay */ }
}

// ---------- Yedek / içe aktarma ----------
export function exportJSON() { return JSON.stringify(state, null, 2); }
export function importJSON(text) {
  const s = JSON.parse(text);
  if (!Array.isArray(s.events)) throw new Error('Geçersiz yedek dosyası');
  state = { events: s.events, tasks: s.tasks || [], settings: { ...DEFAULT_SETTINGS, ...(s.settings || {}) } };
  save();
}
export function clearDemo() {
  state.events = state.events.filter(e => !e.demo);
  state.tasks = state.tasks.filter(t => !t.demo);
  save();
}
export const hasDemo = () => state.events.some(e => e.demo) || state.tasks.some(t => t.demo);
export function resetAll() {
  state = { events: [], tasks: [], settings: { ...DEFAULT_SETTINGS } };
  save();
}

// Sitelerden inen .ics dosyalarını (Takvime ekle) okur, etkinlik listesi döndürür
export function parseICS(text) {
  const out = [];
  const lines = text.replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '').split('\n');
  const unescape = v => v.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1');
  const parseDate = (params, v) => {
    if (/^\d{8}$/.test(v)) return { date: new Date(+v.slice(0, 4), +v.slice(4, 6) - 1, +v.slice(6, 8)), allDay: true };
    const m = v.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z?)$/);
    if (!m) return null;
    const [, y, mo, d, h, mi, se = '0', z] = m;
    const date = z ? new Date(Date.UTC(+y, +mo - 1, +d, +h, +mi, +se)) : new Date(+y, +mo - 1, +d, +h, +mi, +se);
    return { date, allDay: false };
  };
  let cur = null;
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') { cur = {}; continue; }
    if (line === 'END:VEVENT') {
      if (cur?.start) {
        const start = cur.start.date;
        let end = cur.end?.date;
        if (!end) end = cur.start.allDay ? addDays(start, 1) : new Date(start.getTime() + 3600000);
        out.push({ title: cur.title, start, end, allDay: cur.start.allDay, location: cur.location, notes: cur.notes, repeat: cur.repeat, color: 'teal', reminder: null });
      }
      cur = null; continue;
    }
    if (!cur) continue;
    const idx = line.indexOf(':');
    if (idx < 0) continue;
    const [name, ...params] = line.slice(0, idx).split(';');
    const value = line.slice(idx + 1);
    switch (name.toUpperCase()) {
      case 'SUMMARY': cur.title = unescape(value); break;
      case 'LOCATION': cur.location = unescape(value); break;
      case 'DESCRIPTION': cur.notes = unescape(value); break;
      case 'DTSTART': cur.start = parseDate(params, value); break;
      case 'DTEND': cur.end = parseDate(params, value); break;
      case 'RRULE': {
        const f = (value.match(/FREQ=(\w+)/) || [])[1];
        cur.repeat = { DAILY: 'daily', WEEKLY: 'weekly', MONTHLY: 'monthly', YEARLY: 'yearly' }[f] || 'none';
        break;
      }
    }
  }
  return out;
}

// Google'a taşınacak (örnek olmayan) yerel veriler
export const migratable = () => ({
  events: state.events.filter(e => !e.demo),
  tasks: state.tasks.filter(t => !t.demo && !t.done),
});
export function removeLocal(eventIds, taskIds) {
  const ev = new Set(eventIds), tk = new Set(taskIds);
  state.events = state.events.filter(e => !ev.has(e.id));
  state.tasks = state.tasks.filter(t => !tk.has(t.id));
  save();
}

// ---------- İlk açılış için örnek veriler ----------
function demoEvents() {
  const t = startOfDay(new Date());
  const at = (dayOffset, h, m = 0) => { const d = addDays(t, dayOffset); d.setHours(h, m, 0, 0); return d; };
  const mk = (title, s, e, extra = {}) => ({
    id: uid(), title, start: s.toISOString(), end: e.toISOString(), allDay: false, color: 'blue',
    repeat: 'none', reminder: null, location: '', notes: '', source: 'local', demo: true, ...extra,
  });
  return [
    mk('Sabah koşusu', at(0, 7, 30), at(0, 8, 15), { color: 'green', repeat: 'weekdays' }),
    mk('Proje toplantısı', at(0, 10), at(0, 11), { color: 'blue', location: 'Zoom', reminder: 10 }),
    mk('Öğle yemeği · Elif', at(1, 12, 30), at(1, 13, 30), { color: 'orange' }),
    mk('Diş hekimi', at(2, 15), at(2, 16), { color: 'red', reminder: 60, location: 'Nişantaşı' }),
    mk('Spor salonu', at(-1, 19), at(-1, 20, 30), { color: 'purple', repeat: 'weekly' }),
    mk('Kod gözden geçirme', at(0, 10, 30), at(0, 11, 30), { color: 'teal' }),
    mk('Annemin doğum günü', addDays(t, 4), addDays(t, 5), { allDay: true, color: 'pink', repeat: 'yearly' }),
    mk('Film gecesi', at(3, 21), at(3, 23), { color: 'yellow' }),
  ];
}
function demoTasks() {
  const t = startOfDay(new Date());
  return [
    { id: uid(), title: 'Elektrik faturasını öde', due: dayKey(t), done: false, createdAt: Date.now(), demo: true },
    { id: uid(), title: 'Kargoyu teslim al', due: dayKey(addDays(t, 1)), done: false, createdAt: Date.now(), demo: true },
    { id: uid(), title: 'Tatil için otel bak', due: null, done: false, createdAt: Date.now(), demo: true },
  ];
}
