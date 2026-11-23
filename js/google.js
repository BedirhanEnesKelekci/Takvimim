// Google Takvim + Google Görevler bağlantısı.
// Tarayıcıdan doğrudan Google API'lerine konuşur. Yayındaki sitede oturum anahtarı
// sunucu fonksiyonundan (netlify/functions/auth.mjs) sessizce yenilenir.

import { GOOGLE_CLIENT_ID, AUTH_SERVER } from './config.js';
import { dayKey, startOfMonth, addMonths, addDays } from './dates.js';

const SCOPES = ['https://www.googleapis.com/auth/calendar', 'https://www.googleapis.com/auth/tasks'];
const K = { token: 'takvimim.g.token', meta: 'takvimim.g.meta', cache: 'takvimim.g.cache' };
const API = 'https://www.googleapis.com';
const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone;
const STALE = 5 * 60 * 1000; // 5 dakikadan eski veriyi yeniden çek

// Bizim renkler ↔ Google etkinlik renk kimlikleri
const TO_G = { blue: '9', red: '11', orange: '6', yellow: '5', green: '10', teal: '7', purple: '3', pink: '4', gray: '8' };
const FROM_G = { 1: 'blue', 2: 'green', 3: 'purple', 4: 'pink', 5: 'yellow', 6: 'orange', 7: 'teal', 8: 'gray', 9: 'blue', 10: 'green', 11: 'red' };
const RRULE = {
  daily: 'RRULE:FREQ=DAILY', weekdays: 'RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR',
  weekly: 'RRULE:FREQ=WEEKLY', monthly: 'RRULE:FREQ=MONTHLY', yearly: 'RRULE:FREQ=YEARLY',
};

const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* yer yok */ } };

let token = read(K.token, null);
let meta = read(K.meta, null) || freshMeta();
let cache = read(K.cache, null) || { events: [], tasks: [] };
let ranges = [];            // çekilmiş tarih aralıkları {from, to, at}
const inflight = new Map(); // süren istekler
let tokenClient = null, pending = null, gisPromise = null, expTimer = null, refreshing = null;
let lastError = null;
const listeners = new Set();

function freshMeta() { return { connected: false, email: null, calendars: [], hidden: {}, defaultCal: null }; }
const notify = () => listeners.forEach(fn => fn());
const saveMeta = () => write(K.meta, meta);
function saveCache() {
  const lo = Date.now() - 400 * 864e5, hi = Date.now() + 400 * 864e5;
  cache.events = cache.events.filter(e => Date.parse(e.end) > lo && Date.parse(e.start) < hi);
  write(K.cache, cache);
}

export const subscribe = fn => listeners.add(fn);
export const isConfigured = () => !!GOOGLE_CLIENT_ID;
const tokenValid = () => !!token && token.exp > Date.now();
export function status() {
  if (!meta.connected) return 'off';
  if (tokenValid()) return 'ok';
  // Sunucu varsa anahtar sessizce yenilenebilir; sadece sunucu "oturum yok" derse giriş gerekir
  return AUTH_SERVER && !meta.needsLogin ? 'ok' : 'expired';
}
export const info = () => ({ email: meta.email, calendars: meta.calendars, hidden: meta.hidden, defaultCal: meta.defaultCal, lastError });

class GoogleError extends Error {
  constructor(message, code) { super(message); this.code = code; }
}
const expiredError = () => new GoogleError('Google oturumunun süresi doldu. Yeniden bağlanman gerekiyor.', 'expired');

// ---------------- Oturum ----------------
export function preload() {
  if (AUTH_SERVER) return Promise.resolve(); // yayında açılır pencere kullanılmıyor
  if (!isConfigured()) return Promise.reject(new Error('Google istemci kimliği (Client ID) henüz girilmedi.'));
  if (!gisPromise) {
    gisPromise = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true;
      s.onload = () => res();
      s.onerror = () => { gisPromise = null; rej(new Error('Google giriş servisine ulaşılamadı. İnternet bağlantını kontrol et.')); };
      document.head.appendChild(s);
    });
  }
  return gisPromise;
}

function client() {
  if (tokenClient) return tokenClient;
  tokenClient = google.accounts.oauth2.initTokenClient({
    client_id: GOOGLE_CLIENT_ID,
    scope: SCOPES.join(' '),
    callback: resp => {
      const p = pending; pending = null;
      if (resp.error) return p?.reject(new Error(resp.error_description || resp.error));
      if (!google.accounts.oauth2.hasGrantedAllScopes(resp, ...SCOPES)) {
        return p?.reject(new Error('Takvim ve Görevler izinlerinin ikisini de işaretlemen gerekiyor.'));
      }
      setToken(resp.access_token, Number(resp.expires_in) || 3600);
      p?.resolve();
    },
    error_callback: err => {
      const p = pending; pending = null;
      const msg = err?.type === 'popup_closed' ? 'Giriş penceresi kapatıldı.'
        : err?.type === 'popup_failed_to_open' ? 'Giriş penceresi açılamadı. Tarayıcıda bu site için açılır pencerelere izin ver.'
          : (err?.message || 'Google girişi başarısız oldu.');
      p?.reject(new Error(msg));
    },
  });
  return tokenClient;
}

function setToken(access_token, expiresIn) {
  token = { access_token, exp: Date.now() + (expiresIn - 60) * 1000 };
  write(K.token, token);
  clearTimeout(expTimer);
  if (!AUTH_SERVER) expTimer = setTimeout(notify, token.exp - Date.now() + 500); // yerelde "oturum doldu" şeridini göster
}
if (!AUTH_SERVER && tokenValid()) expTimer = setTimeout(notify, token.exp - Date.now() + 500);

// Bir tıklamanın içinden çağrılmalı.
// Yayında: Google giriş sayfasına gider, dönüşte finishLogin() devam eder.
// Yerelde: Google giriş penceresi açılır.
export function connect() {
  if (AUTH_SERVER) {
    location.href = '/api/auth/start';
    return new Promise(() => {}); // sayfa yönleniyor
  }
  if (!window.google?.accounts?.oauth2) return preload().then(() => connect());
  return new Promise((resolve, reject) => {
    pending = { resolve, reject };
    const opts = { prompt: meta.connected ? '' : 'consent' };
    if (meta.email) opts.login_hint = meta.email;
    client().requestAccessToken(opts);
  }).then(async () => {
    const first = !meta.connected;
    await loadCalendars();
    meta.connected = true;
    saveMeta();
    ranges = [];
    await loadTasks().catch(e => { lastError = e.message; });
    lastError = null;
    notify();
    return first;
  });
}

// Google giriş sayfasından dönünce (?auth=ok / ?auth=error) çağrılır
export async function finishLogin() {
  const q = new URLSearchParams(location.search);
  const result = q.get('auth');
  if (!result) return null;
  history.replaceState(null, '', location.pathname);
  if (result !== 'ok') return { error: q.get('msg') || 'Google girişi tamamlanamadı.' };
  const first = !meta.connected;
  meta.connected = true;
  meta.needsLogin = false;
  token = null;
  saveMeta();
  try {
    await ensureToken();
    await loadCalendars();
    ranges = [];
    await loadTasks().catch(e => { lastError = e.message; });
    notify();
    return { first };
  } catch (e) { notify(); return { error: e.message }; }
}

export function disconnect() {
  if (AUTH_SERVER) fetch('/api/auth/logout', { method: 'POST', headers: { 'X-Takvimim': '1' } }).catch(() => {});
  try { if (token && window.google?.accounts?.oauth2) google.accounts.oauth2.revoke(token.access_token, () => {}); } catch { /* yoksay */ }
  token = null; meta = freshMeta(); cache = { events: [], tasks: [] }; ranges = [];
  [K.token, K.meta, K.cache].forEach(k => { try { localStorage.removeItem(k); } catch { /* yoksay */ } });
  notify();
}

// Geçerli bir erişim anahtarı yoksa sunucudan sessizce yenisini al
async function ensureToken() {
  if (tokenValid()) return;
  if (!AUTH_SERVER || meta.needsLogin) { notify(); throw expiredError(); }
  if (!refreshing) refreshing = serverRefresh().finally(() => { refreshing = null; });
  return refreshing;
}
async function serverRefresh() {
  let r;
  try {
    r = await fetch('/api/auth/refresh', { method: 'POST', headers: { 'X-Takvimim': '1' }, credentials: 'same-origin' });
  } catch {
    throw new GoogleError('Sunucuya ulaşılamadı. İnternet bağlantını kontrol et.', 'network');
  }
  const d = await r.json().catch(() => ({}));
  if (r.status === 401) { meta.needsLogin = true; saveMeta(); notify(); throw expiredError(); }
  if (!r.ok || !d.access_token) throw new GoogleError(d.error || 'Google oturumu yenilenemedi.', 'server');
  setToken(d.access_token, Number(d.expires_in) || 3600);
}

async function api(path, { method = 'GET', body } = {}, retried = false) {
  await ensureToken();
  let res;
  try {
    res = await fetch(API + path, {
      method,
      headers: { Authorization: `Bearer ${token.access_token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new GoogleError('Google’a ulaşılamadı. İnternet bağlantını kontrol et.', 'network');
  }
  if (res.status === 401) {
    token = null; write(K.token, null);
    if (AUTH_SERVER && !retried) return api(path, { method, body }, true); // anahtarı yenileyip bir kez daha dene
    notify(); throw expiredError();
  }
  if (method === 'DELETE' && res.status === 410) return null; // zaten silinmiş
  if (!res.ok) {
    let msg = res.statusText;
    try { msg = (await res.json()).error?.message || msg; } catch { /* yoksay */ }
    throw new GoogleError(msg, res.status);
  }
  return res.status === 204 ? null : res.json();
}

// ---------------- Takvimler ----------------
async function loadCalendars() {
  const d = await api('/calendar/v3/users/me/calendarList?maxResults=250');
  const known = new Set(meta.calendars.map(c => c.id));
  meta.calendars = (d.items || []).filter(c => !c.deleted).map(c => {
    if (!known.has(c.id) && !(c.id in meta.hidden)) meta.hidden[c.id] = !c.selected; // Google'daki görünürlüğü devral
    return {
      id: c.id,
      name: c.summaryOverride || c.summary || c.id,
      color: c.backgroundColor || '#4f6bed',
      primary: !!c.primary,
      writable: c.accessRole === 'owner' || c.accessRole === 'writer',
      defaultReminder: c.defaultReminders?.find(r => r.method === 'popup')?.minutes ?? null,
    };
  }).sort((a, b) => b.primary - a.primary || b.writable - a.writable || a.name.localeCompare(b.name, 'tr'));
  const primary = meta.calendars.find(c => c.primary);
  if (primary) { meta.email = primary.id; meta.hidden[primary.id] = false; }
  if (!meta.calendars.some(c => c.id === meta.defaultCal && c.writable)) meta.defaultCal = primary?.id || meta.calendars.find(c => c.writable)?.id || 'primary';
  saveMeta();
}

export function setHidden(calId, hidden) {
  meta.hidden[calId] = hidden;
  saveMeta();
  if (!hidden) ranges = [];
  notify();
}
export function setDefaultCal(calId) { meta.defaultCal = calId; saveMeta(); notify(); }

// ---------------- Etkinlikler ----------------
const localDate = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const calOf = id => meta.calendars.find(c => c.id === id) || { id, color: '#4f6bed', writable: true, defaultReminder: null };

function norm(e, cal) {
  const allDay = !!e.start?.date;
  const start = allDay ? localDate(e.start.date) : new Date(e.start.dateTime);
  const end = allDay ? localDate(e.end.date) : new Date(e.end.dateTime);
  const popup = e.reminders?.useDefault ? cal.defaultReminder : e.reminders?.overrides?.find(r => r.method === 'popup')?.minutes;
  return {
    id: `g|${cal.id}|${e.id}`, gid: e.id, calId: cal.id,
    title: e.summary || '(Başlıksız)',
    start: start.toISOString(), end: end.toISOString(), allDay,
    color: e.colorId ? FROM_G[e.colorId] : cal.color,
    location: e.location || '', notes: e.description || '',
    reminder: popup ?? null,
    repeat: e.recurrence ? 'series' : 'none',
    recurring: !!e.recurringEventId,
    readOnly: !cal.writable || e.eventType === 'birthday',
    fromGmail: e.eventType === 'fromGmail',
    link: e.htmlLink || '',
    source: 'google',
  };
}

export const getEvent = id => cache.events.find(e => e.id === id) || null;

export function occurrences(from, to) {
  ensureRange(from, to);
  const out = [];
  for (const e of cache.events) {
    if (meta.hidden[e.calId]) continue;
    const s = new Date(e.start), en = new Date(e.end);
    if (s < to && (en > from || (+en === +s && s >= from))) out.push({ ...e, start: s, end: en, occId: e.id });
  }
  return out.sort((a, b) => a.start - b.start || (b.allDay - a.allDay));
}

function ensureRange(from, to) {
  if (status() !== 'ok') return;
  const now = Date.now();
  if (ranges.some(r => r.from <= +from && r.to >= +to && now - r.at < STALE)) return;
  for (const r of inflight.values()) if (r.from <= +from && r.to >= +to) return;
  const pf = addDays(startOfMonth(from), -7);
  const pt = addDays(addMonths(startOfMonth(to), 1), 7);
  const key = `${+pf}-${+pt}`;
  if (inflight.has(key)) return;
  inflight.set(key, { from: +pf, to: +pt });
  fetchRange(pf, pt)
    .catch(err => {
      lastError = err.message;
      // Hata olursa 30 sn sonra yeniden dene (sonsuz döngüye girme)
      ranges.push({ from: +pf, to: +pt, at: Date.now() - STALE + 30000 });
      notify();
    })
    .finally(() => inflight.delete(key));
}

async function fetchRange(from, to) {
  const cals = meta.calendars.filter(c => !meta.hidden[c.id]);
  const results = await Promise.allSettled(cals.map(async cal => {
    const items = [];
    let pageToken = '';
    do {
      const q = new URLSearchParams({ singleEvents: 'true', orderBy: 'startTime', timeMin: from.toISOString(), timeMax: to.toISOString(), maxResults: '2500' });
      if (pageToken) q.set('pageToken', pageToken);
      const d = await api(`/calendar/v3/calendars/${encodeURIComponent(cal.id)}/events?${q}`);
      for (const e of d.items || []) if (e.status !== 'cancelled' && e.start) items.push(norm(e, cal));
      pageToken = d.nextPageToken || '';
    } while (pageToken);
    return { cal, items };
  }));
  const ok = results.filter(r => r.status === 'fulfilled').map(r => r.value);
  if (!ok.length && results.length) throw results[0].reason;
  const done = new Set(ok.map(r => r.cal.id));
  cache.events = cache.events.filter(e => !(done.has(e.calId) && Date.parse(e.start) < +to && Date.parse(e.end) > +from));
  for (const r of ok) cache.events.push(...r.items);
  ranges.push({ from: +from, to: +to, at: Date.now() });
  lastError = null;
  saveCache();
  notify();
}

export async function saveEvent(ev) {
  const existing = ev.id ? getEvent(ev.id) : null;
  const calId = existing ? existing.calId : (ev.calId || meta.defaultCal || 'primary');
  const s = new Date(ev.start), e = new Date(ev.end);
  const body = { summary: (ev.title || '').trim() || 'Adsız etkinlik', location: ev.location || '', description: ev.notes || '' };
  if (ev.allDay) {
    body.start = { date: dayKey(s) }; body.end = { date: dayKey(e) };
    if (existing) Object.assign(body.start, { dateTime: null, timeZone: null }), Object.assign(body.end, { dateTime: null, timeZone: null });
  } else {
    body.start = { dateTime: s.toISOString(), timeZone: TZ }; body.end = { dateTime: e.toISOString(), timeZone: TZ };
    if (existing) { body.start.date = null; body.end.date = null; }
  }
  const rem = ev.reminder === '' || ev.reminder == null ? null : Number(ev.reminder);
  body.reminders = { useDefault: false, overrides: rem == null ? [] : [{ method: 'popup', minutes: rem }] };
  if (TO_G[ev.color]) body.colorId = TO_G[ev.color];
  if (!existing?.recurring && RRULE[ev.repeat]) body.recurrence = [RRULE[ev.repeat]];

  const base = `/calendar/v3/calendars/${encodeURIComponent(calId)}/events`;
  const res = existing
    ? await api(`${base}/${encodeURIComponent(existing.gid)}`, { method: 'PATCH', body })
    : await api(base, { method: 'POST', body });
  const n = norm(res, calOf(calId));
  if (res.recurrence) { ranges = []; notify(); return n; } // tekrarları Google açsın, yeniden çek
  cache.events = cache.events.filter(x => x.id !== n.id);
  cache.events.push(n);
  saveCache();
  notify();
  return n;
}

export async function deleteEvent(id) {
  const [, calId, gid] = id.split('|');
  const removed = getEvent(id) || { id, calId, gid, title: 'Etkinlik' };
  await api(`/calendar/v3/calendars/${encodeURIComponent(calId)}/events/${encodeURIComponent(gid)}`, { method: 'DELETE' });
  const before = cache.events.length;
  cache.events = cache.events.filter(e => e.id !== id);
  if (cache.events.length === before) ranges = []; // bir seri silindiyse yeniden çek
  saveCache();
  notify();
  return removed;
}

// ---------------- Görevler (Google Tasks) ----------------
const TASKS = '/tasks/v1/lists/@default/tasks';
const normTask = t => ({
  id: `t|${t.id}`, gid: t.id, title: t.title || '(Başlıksız)',
  due: t.due ? t.due.slice(0, 10) : null,
  done: t.status === 'completed',
  doneAt: t.completed ? Date.parse(t.completed) : 0,
  createdAt: Date.parse(t.updated) || 0,
  source: 'google',
});

async function loadTasks() {
  const items = [];
  let pageToken = '';
  do {
    const q = new URLSearchParams({ showCompleted: 'true', showHidden: 'true', maxResults: '100' });
    if (pageToken) q.set('pageToken', pageToken);
    const d = await api(`${TASKS}?${q}`);
    items.push(...(d.items || []));
    pageToken = d.nextPageToken || '';
  } while (pageToken);
  cache.tasks = items.filter(t => !t.deleted && (t.title || '').trim()).map(normTask);
  saveCache();
}

export const allTasks = () => cache.tasks;

export async function addTask({ title, due = null }) {
  const body = { title: (title || '').trim() || 'Adsız görev' };
  if (due) body.due = `${due}T00:00:00.000Z`;
  const n = normTask(await api(TASKS, { method: 'POST', body }));
  cache.tasks.push(n);
  saveCache();
  notify();
  return n;
}

export async function updateTask(id, patch) {
  const t = cache.tasks.find(x => x.id === id);
  if (!t) return;
  const prev = { ...t };
  Object.assign(t, patch);
  if (patch.done === true) t.doneAt = Date.now();
  notify(); // iyimser güncelleme: arayüz hemen değişsin
  const body = {};
  if ('done' in patch) { body.status = patch.done ? 'completed' : 'needsAction'; if (!patch.done) body.completed = null; }
  if ('title' in patch) body.title = patch.title;
  if ('due' in patch) body.due = patch.due ? `${patch.due}T00:00:00.000Z` : null;
  try {
    await api(`${TASKS}/${encodeURIComponent(t.gid)}`, { method: 'PATCH', body });
    saveCache();
  } catch (e) { Object.assign(t, prev); notify(); throw e; }
}

export async function deleteTask(id) {
  const t = cache.tasks.find(x => x.id === id);
  if (!t) return null;
  cache.tasks = cache.tasks.filter(x => x.id !== id);
  notify();
  try {
    await api(`${TASKS}/${encodeURIComponent(t.gid)}`, { method: 'DELETE' });
    saveCache();
  } catch (e) { cache.tasks.push(t); notify(); throw e; }
  return t;
}

// Uygulamaya dönünce / birkaç dakikada bir çağrılır
export async function refresh() {
  if (status() !== 'ok') return;
  ranges = [];
  try { await loadTasks(); lastError = null; } catch (e) { lastError = e.message; }
  notify();
}
