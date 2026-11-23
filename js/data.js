// Arayüzün konuştuğu tek kapı. Google bağlıysa veriler Google'dan,
// değilse bu cihazdan (yerel mod) gelir. Arayüz farkı bilmek zorunda değil.

import * as L from './store.js';
import * as G from './google.js';

export { G as google };
export const {
  COLORS, settings, updateSettings, wasNotified, markNotified,
  exportJSON, importJSON, clearDemo, hasDemo, resetAll,
} = L;

export const isGoogle = () => G.status() !== 'off';
export const colorHex = c => (typeof c === 'string' && c.startsWith('#') ? c : L.colorHex(c));

export function subscribe(fn) { L.subscribe(fn); G.subscribe(fn); }

// ---- Etkinlikler ----
export const occurrences = (from, to) => (isGoogle() ? G.occurrences(from, to) : L.occurrences(from, to));
export const getEvent = id => (String(id).startsWith('g|') ? G.getEvent(id) : L.getEvent(id));
export async function saveEvent(ev) { return isGoogle() ? G.saveEvent(ev) : L.saveEvent(ev); }
export async function deleteEvent(id) { return String(id).startsWith('g|') ? G.deleteEvent(id) : L.deleteEvent(id); }
// Silineni geri getir (Google'da yeni etkinlik olarak yeniden oluşturulur)
export async function restoreEvent(ev) { return ev.source === 'google' ? G.saveEvent({ ...ev, id: undefined, repeat: 'none' }) : L.saveEvent(ev); }

// ---- Görevler ----
export const allTasks = () => (isGoogle() ? G.allTasks() : L.allTasks());
export const tasksOn = key => allTasks().filter(t => t.due === key);
export async function addTask(t) { return isGoogle() ? G.addTask(t) : L.addTask(t); }
export async function updateTask(id, patch) { return String(id).startsWith('t|') ? G.updateTask(id, patch) : L.updateTask(id, patch); }
export async function deleteTask(id) { return String(id).startsWith('t|') ? G.deleteTask(id) : L.deleteTask(id); }
export async function restoreTask(t) { return t.source === 'google' ? G.addTask({ title: t.title, due: t.due }) : L.restoreTask(t); }

// ---- İçe aktarma ----
export async function importICS(text) {
  const list = L.parseICS(text);
  for (const ev of list) await saveEvent(ev);
  return list.length;
}

// Bu cihazdaki (örnek olmayan) etkinlik ve görevleri Google'a taşır
export const migratable = () => L.migratable();
export async function migrateToGoogle(onProgress) {
  const { events, tasks } = L.migratable();
  const doneEv = [], doneTk = [];
  try {
    for (const ev of events) { await G.saveEvent({ ...ev, id: undefined }); doneEv.push(ev.id); onProgress?.(doneEv.length + doneTk.length); }
    for (const t of tasks) { await G.addTask({ title: t.title, due: t.due }); doneTk.push(t.id); onProgress?.(doneEv.length + doneTk.length); }
  } finally {
    L.removeLocal(doneEv, doneTk); // yarıda kesilirse taşınanlar iki kez taşınmasın
  }
  return { events: doneEv.length, tasks: doneTk.length };
}
