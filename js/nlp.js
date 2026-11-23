// Kural tabanlı Türkçe "hızlı ekle" ayrıştırıcısı.
// Örnek: "haftaya salı akşam 8 annemle yemek" → { başlık: "Annemle yemek", salı 20:00–21:00 }

import { addDays, addMonths, startOfDay, startOfWeek, fmtTime, relDay } from './dates.js';

const L = 'a-zçğıöşüâîû';
const B = `(?<![${L}0-9])`;          // kelime başı
const E = `(?![${L}0-9])`;           // kelime sonu
const SUF = `(?:['’]?[${L}]{0,5})`;  // Türkçe ekler: salıya, cumaya, aralıkta...
const T = '(\\d{1,2})(?:[:.](\\d{2}))?';
const DAYS_RE = '(pazartesi|salı|çarşamba|perşembe|cumartesi|cuma|pazar)';
const DAY_NUM = { pazar: 0, pazartesi: 1, salı: 2, çarşamba: 3, perşembe: 4, cuma: 5, cumartesi: 6 };
const MONTHS = ['ocak', 'şubat', 'mart', 'nisan', 'mayıs', 'haziran', 'temmuz', 'ağustos', 'eylül', 'ekim', 'kasım', 'aralık'];
const MONTHS_RE = `(${MONTHS.join('|')})`;
const R = s => new RegExp(s, 'u');

const PERIOD_DEFAULT = { am: 9 * 60, noon: 12 * 60, afternoon: 14 * 60, pm: 19 * 60, night: 22 * 60 };
const PERIOD_OF = w => {
  if (w.startsWith('sabah')) return 'am';
  if (w.startsWith('öğleden')) return 'afternoon';
  if (w.startsWith('öğle')) return 'noon';
  if (w.startsWith('akşam')) return 'pm';
  if (w.startsWith('gece')) return 'night';
  return null;
};
const num = w => (w === 'yarım' ? 0.5 : w === 'bir' ? 1 : parseFloat(String(w).replace(',', '.')));

export function parseQuick(input, opts = {}) {
  const now = opts.now || new Date();
  const today = startOfDay(now);
  let orig = input;
  let low = input.toLocaleLowerCase('tr');

  // Eşleşen parçayı hem küçük harfli hem orijinal metinden boşlukla siler
  const take = (re, ok) => {
    const m = re.exec(low);
    if (!m || (ok && !ok(m))) return null;
    const blank = ' '.repeat(m[0].length);
    low = low.slice(0, m.index) + blank + low.slice(m.index + m[0].length);
    orig = orig.slice(0, m.index) + blank + orig.slice(m.index + m[0].length);
    return m;
  };

  let kind = opts.kind || 'event';
  let date = null, explicitDate = false, exact = null;
  let startMin = null, endMin = null, durMin = null;
  let allDay = false, repeat = 'none', reminder = null, period = null;
  const raw = { start: null, end: null };
  const okT = (h, mi) => +h <= 24 && (mi == null || +mi < 60);

  // 1) Görev mi?
  if (take(/^\s*(görev|yapılacak|todo)\s*[:\-]?\s+/u)) kind = 'task';

  // 2) Hatırlatma: "30 dk önce hatırlat"
  let m = take(R(`${B}(\\d+|yarım|bir)\\s*(dk|dakika|sa|saat|gün)\\s*önce(?:den)?\\s*hatırlat${SUF}${E}`));
  if (m) reminder = Math.round(num(m[1]) * ({ dk: 1, dakika: 1, sa: 60, saat: 60, gün: 1440 }[m[2]]));

  // 3) Tüm gün
  if (take(R(`${B}(?:tüm|bütün)\\s+gün${E}`))) allDay = true;

  // 4) Tekrar
  if (take(R(`${B}hafta\\s*içi(?:\\s+her\\s+gün)?${E}`))) repeat = 'weekdays';
  else if ((m = take(R(`${B}her\\s+${DAYS_RE}${SUF}${E}`)))) {
    repeat = 'weekly';
    date = nextWeekday(today, DAY_NUM[m[1]], true);
  } else if ((m = take(R(`${B}her\\s+(gün|hafta|ay|yıl|sene)${E}`)))) {
    repeat = { gün: 'daily', hafta: 'weekly', ay: 'monthly', yıl: 'yearly', sene: 'yearly' }[m[1]];
  }

  // 5) "2 saat sonra", "3 gün sonra"
  if ((m = take(R(`${B}(\\d+(?:[.,]\\d+)?|yarım|bir)\\s*(dakika|dk|saat|gün|hafta|ay)\\s+sonra${E}`)))) {
    const n = num(m[1]);
    if (m[2] === 'dakika' || m[2] === 'dk') exact = new Date(now.getTime() + n * 60000);
    else if (m[2] === 'saat') exact = new Date(now.getTime() + n * 3600000);
    else if (m[2] === 'gün') date = addDays(today, Math.round(n));
    else if (m[2] === 'hafta') date = addDays(today, Math.round(n * 7));
    else if (m[2] === 'ay') date = addMonths(today, Math.round(n));
    if (exact) { exact.setSeconds(0, 0); }
    explicitDate = true;
  }

  // 6) Haftaya / gün adları
  if (!date && (m = take(R(`${B}(?:haftaya|gelecek\\s+hafta(?:ki)?|önümüzdeki\\s+hafta(?:ki)?)\\s+${DAYS_RE}${SUF}(?:\\s+günü${SUF})?${E}`)))) {
    const wd = DAY_NUM[m[1]];
    date = addDays(startOfWeek(today, 1), 7 + ((wd + 6) % 7));
    explicitDate = true;
  }
  if (!date && (m = take(R(`${B}(?:(gelecek|önümüzdeki|bu)\\s+)?${DAYS_RE}${SUF}(?:\\s+günü${SUF})?${E}`)))) {
    date = nextWeekday(today, DAY_NUM[m[2]], m[1] !== 'gelecek' && m[1] !== 'önümüzdeki');
    explicitDate = true;
  }
  if (!date && take(R(`${B}(?:haftaya|gelecek\\s+hafta|önümüzdeki\\s+hafta)${E}`))) { date = addDays(today, 7); explicitDate = true; }
  if (!date && take(R(`${B}(?:gelecek|önümüzdeki)\\s+ay${E}`))) { date = addMonths(today, 1); explicitDate = true; }

  // 7) Açık tarihler: 2026-12-25, 25.12.2026, 25/12, 25 aralık (2026)
  if (!date) {
    const fix = (y, mo, d) => {
      const dt = new Date(y, mo, d);
      return dt.getMonth() === mo && dt.getDate() === d ? dt : null;
    };
    const valid = (y, mo, d) => !!fix(y, mo, d);
    if ((m = take(R(`${B}(\\d{4})-(\\d{1,2})-(\\d{1,2})${E}`), m => valid(+m[1], m[2] - 1, +m[3])))) {
      date = fix(+m[1], m[2] - 1, +m[3]);
    } else if ((m = take(R(`${B}(\\d{1,2})[./](\\d{1,2})[./](\\d{2,4})${SUF}${E}`), m => valid(yr(m[3]), m[2] - 1, +m[1])))) {
      date = fix(yr(m[3]), m[2] - 1, +m[1]);
    } else if ((m = take(R(`${B}(\\d{1,2})/(\\d{1,2})${SUF}${E}`), m => valid(now.getFullYear(), m[2] - 1, +m[1])))) {
      date = rollYear(fix(now.getFullYear(), m[2] - 1, +m[1]), today);
    } else if ((m = take(R(`${B}(\\d{1,2})\\s+${MONTHS_RE}${SUF}(?:\\s+(\\d{4}))?${E}`), m => valid(m[3] ? +m[3] : now.getFullYear(), MONTHS.indexOf(m[2]), +m[1])))) {
      const mo = MONTHS.indexOf(m[2]);
      date = m[3] ? fix(+m[3], mo, +m[1]) : rollYear(fix(now.getFullYear(), mo, +m[1]), today);
    }
    if (date) explicitDate = true;
  }

  // 8) Bugün / yarın / öbür gün / bu akşam
  if (!date) {
    if ((m = take(R(`${B}bu\\s+(akşam|sabah|gece)(?:\\s+(?:saat\\s*)?${T}(?:['’]?[${L}]{0,4}))?${E}`), m => !m[2] || okT(m[2], m[3])))) {
      date = today; period = PERIOD_OF(m[1]);
      if (m[2]) raw.start = [m[2], m[3]];
    } else if (take(R(`${B}bugün${SUF}${E}`))) date = today;
    else if (take(R(`${B}yarın${SUF}${E}`))) date = addDays(today, 1);
    else if (take(R(`${B}(?:öbür\\s*gün|ertesi\\s+gün)${SUF}${E}`))) date = addDays(today, 2);
    if (date) explicitDate = true;
  }

  // 9) Saat aralığı: "10-12", "10:00–11:30", "14'ten 16'ya (kadar)"
  if ((m = take(R(`${B}(?:saat\\s+)?${T}\\s*[-–]\\s*${T}(?:['’]?[${L}]{0,4})?(?:\\s+aras[ıi]${SUF})?${E}`), m => okT(m[1], m[2]) && okT(m[3], m[4])))
    || (m = take(R(`${B}(?:saat\\s+)?${T}\\s*['’]?(?:dan|den|tan|ten)\\s+${T}\\s*['’]?(?:ya|ye|a|e)?(?:\\s+kadar)?${E}`), m => okT(m[1], m[2]) && okT(m[3], m[4])))) {
    raw.start = [m[1], m[2]]; raw.end = [m[3], m[4]];
  }

  // 10) Gün dilimi: "akşam 8", "sabah 9:30", ya da yalnız "akşam"
  //     "akşam yemeği" gibi ifadelerde kelime başlıkta kalır, sadece saat ipucu olarak kullanılır.
  const PER = '(sabah|öğleden\\s+sonra|öğlen|öğle|akşam|gece)';
  if (!raw.start && (m = take(R(`${B}${PER}${SUF}\\s+(?:saat\\s*)?${T}${SUF}${E}`), m => okT(m[2], m[3])))) {
    period = PERIOD_OF(m[1]); raw.start = [m[2], m[3]];
  } else if (!period) {
    const hint = R(`${B}${PER}(?=\\s+(?:yemeği|kahvaltısı|kahvaltı))`).exec(low);
    if (hint) period = PERIOD_OF(hint[1]);
    else if ((m = take(R(`${B}${PER}${SUF}${E}`)))) period = PERIOD_OF(m[1]);
  }

  // 11) Süre: "2 saat", "1,5 saat", "90 dk", "yarım saat"
  if ((m = take(R(`${B}(\\d+(?:[.,]\\d+)?|yarım|bir)\\s*(saat|sa|dakika|dk)(?:lık|lik)?(?:\\s+(?:sürecek|sürer|boyunca))?${E}`)))) {
    durMin = Math.round(num(m[1]) * (m[2] === 'saat' || m[2] === 'sa' ? 60 : 1));
  }

  // 12) Tek saat: "saat 3", "15'te", "10:30'da", "15:30"
  if (!raw.start) {
    if ((m = take(R(`${B}saat\\s*${T}${SUF}${E}`), m => okT(m[1], m[2])))
      || (m = take(R(`${B}${T}\\s*['’]?(?:[dt][ae])${E}`), m => okT(m[1], m[2])))
      || (m = take(R(`${B}(\\d{1,2})[:.](\\d{2})${SUF}${E}`), m => okT(m[1], m[2])))) {
      raw.start = [m[1], m[2]];
    }
  }

  // Saatleri gün dilimine göre düzelt (ör. "akşam 8" → 20:00, "3'te" → 15:00)
  const toMin = ([hs, ms]) => {
    let h = +hs; const mi = +(ms || 0);
    if (period === 'pm' || period === 'afternoon') { if (h < 12) h += 12; }
    else if (period === 'noon') { if (h <= 5) h += 12; }
    else if (period === 'night') { if (h >= 6 && h < 12) h += 12; else if (h === 12) h = 0; }
    else if (period !== 'am' && hs.length === 1 && h >= 1 && h <= 6) h += 12;
    return Math.min(h, 24) * 60 + mi;
  };
  if (raw.start) startMin = toMin(raw.start);
  if (raw.end) {
    endMin = toMin(raw.end);
    if (endMin <= startMin) endMin += endMin + 720 > startMin && endMin + 720 <= 1440 ? 720 : 1440;
  }
  if (startMin == null && !exact && period && !allDay) startMin = PERIOD_DEFAULT[period];

  // Tarihi tamamla
  const timed = !allDay && (startMin != null || exact);
  if (!date) {
    date = today;
    if (timed && !exact && kind === 'event' && repeat === 'none' && today.getTime() + startMin * 60000 < now.getTime()) date = addDays(today, 1);
  }

  let start, end;
  if (exact) { start = exact; end = new Date(exact.getTime() + (durMin || 60) * 60000); }
  else if (timed) {
    start = new Date(date.getTime()); start.setHours(0, startMin, 0, 0);
    end = new Date(date.getTime());
    end.setHours(0, endMin != null ? endMin : startMin + (durMin || 60), 0, 0);
  } else { start = date; end = addDays(date, 1); }

  // Başlığı temizle
  let title = orig.replace(/\s+/g, ' ').trim();
  const JUNK_START = '(?:saat|günü|de|da|te|ta|için|ile|ve)';
  const JUNK_END = '(?:saat|de|da|te|ta)'; // "doğum günü", "Elif ile" sonda anlamlı kalır
  for (let i = 0; i < 4; i++) {
    title = title
      .replace(R(`^(?:${JUNK_START}(?:\\s+|$)|[,\\-–:'’]\\s*)+`), '')
      .replace(R(`(?:(?:^|\\s+)${JUNK_END}|\\s*[,\\-–:'’])+$`), '')
      .trim();
  }
  if (title) title = title[0].toLocaleUpperCase('tr') + title.slice(1);

  const hasWhen = explicitDate || timed || repeat !== 'none';
  return {
    kind,
    title: title || (kind === 'task' ? 'Yeni görev' : 'Yeni etkinlik'),
    start, end,
    allDay: !timed,
    repeat, reminder,
    due: kind === 'task' && hasWhen ? start : null,
    hasWhen,
  };
}

function yr(s) { const y = +s; return s.length === 2 ? 2000 + y : y; }
function rollYear(d, today) { return d && d < today ? new Date(d.getFullYear() + 1, d.getMonth(), d.getDate()) : d; }
function nextWeekday(today, wd, includeToday) {
  let diff = (wd - today.getDay() + 7) % 7;
  if (diff === 0 && !includeToday) diff = 7;
  return addDays(today, diff);
}

const REPEAT_TXT = { daily: 'her gün', weekdays: 'hafta içi her gün', weekly: 'her hafta', monthly: 'her ay', yearly: 'her yıl' };

// Önizleme metni: "Yarın · 15:00–16:00 · her hafta"
export function describe(p) {
  const parts = [];
  if (p.kind === 'task') {
    parts.push(p.due ? relDay(p.due) : 'Tarihsiz');
  } else {
    parts.push(relDay(p.start));
    parts.push(p.allDay ? 'Tüm gün' : `${fmtTime(p.start)}–${fmtTime(p.end)}`);
  }
  if (p.repeat !== 'none') parts.push(REPEAT_TXT[p.repeat]);
  if (p.reminder != null) parts.push(p.reminder >= 60 && p.reminder % 60 === 0 ? `${p.reminder / 60} saat önce hatırlat` : `${p.reminder} dk önce hatırlat`);
  return parts;
}
export { REPEAT_TXT };
