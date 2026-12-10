// Время и даты. Все даты в данных хранятся как «настенные» в часовом поясе сайта:
// дата "YYYY-MM-DD", время "HH:MM".

export const DEFAULT_TZ = "Asia/Almaty";

const fmtCache = new Map();
function fmt(tz) {
  if (!fmtCache.has(tz)) {
    fmtCache.set(tz, new Intl.DateTimeFormat("en-CA", {
      timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
    }));
  }
  return fmtCache.get(tz);
}

export function validTz(tz) {
  try { fmt(tz); return true; } catch { return false; }
}

// Части времени в поясе tz для момента utcMs.
export function partsAt(tz, utcMs = Date.now()) {
  const p = {};
  for (const x of fmt(tz).formatToParts(new Date(utcMs))) p[x.type] = x.value;
  const y = +p.year, m = +p.month, d = +p.day, h = +p.hour, mi = +p.minute, s = +p.second;
  return {
    y, m, d, h, mi, s,
    date: `${p.year}-${p.month}-${p.day}`,
    time: `${p.hour}:${p.minute}`,
    min: h * 60 + mi,
  };
}

function offsetMin(tz, utcMs) {
  const p = partsAt(tz, utcMs);
  return Math.round((Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s) - Math.floor(utcMs / 1000) * 1000) / 60000);
}

// «Настенное» время в поясе tz → момент UTC (мс).
export function wallToUtc(date, time, tz) {
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = (time || "00:00").split(":").map(Number);
  const base = Date.UTC(y, m - 1, d, hh, mm);
  let guess = base;
  for (let i = 0; i < 3; i++) guess = base - offsetMin(tz, guess) * 60000;
  return guess;
}

export function addDays(date, n) {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
// 1 = понедельник … 7 = воскресенье
export function dow(date) {
  const w = new Date(date + "T00:00:00Z").getUTCDay();
  return w === 0 ? 7 : w;
}
export function weekStart(date) {
  return addDays(date, 1 - dow(date));
}
export const toMin = (t) => {
  const [h, m] = String(t || "0:0").split(":").map(Number);
  return h * 60 + m;
};
export const fromMin = (n) => {
  n = Math.max(0, Math.min(24 * 60 - 1, Math.round(n)));
  return String(Math.floor(n / 60)).padStart(2, "0") + ":" + String(n % 60).padStart(2, "0");
};

const MONTHS_GEN = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
const DOW_SHORT = ["пн", "вт", "ср", "чт", "пт", "сб", "вс"];
export function humanDate(date) {
  const [, m, d] = date.split("-").map(Number);
  return `${DOW_SHORT[dow(date) - 1]}, ${d} ${MONTHS_GEN[m - 1]}`;
}

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
