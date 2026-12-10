// Календари в формате iCalendar (.ics):
//  - parseIcs: читает чужой календарь (Google, Outlook, iCloud) и раскладывает события,
//    включая повторяющиеся, по датам в часовом поясе сайта;
//  - buildIcs: отдаёт наши встречи как календарь для подписки.
import { partsAt, wallToUtc, addDays, dow, validTz, fromMin } from "./time.mjs";

// Частые названия поясов Windows (Outlook) → IANA.
const WIN_TZ = {
  "Central Asia Standard Time": "Asia/Almaty",
  "West Asia Standard Time": "Asia/Tashkent",
  "Ekaterinburg Standard Time": "Asia/Yekaterinburg",
  "Russian Standard Time": "Europe/Moscow",
  "Russia Time Zone 3": "Europe/Samara",
  "N. Central Asia Standard Time": "Asia/Novosibirsk",
  "Arabian Standard Time": "Asia/Dubai",
  "Turkey Standard Time": "Europe/Istanbul",
  "UTC": "UTC",
  "GMT Standard Time": "Europe/London",
  "W. Europe Standard Time": "Europe/Berlin",
  "Central Europe Standard Time": "Europe/Budapest",
  "Eastern Standard Time": "America/New_York",
  "Pacific Standard Time": "America/Los_Angeles",
  "China Standard Time": "Asia/Shanghai",
  "Korea Standard Time": "Asia/Seoul",
  "Tokyo Standard Time": "Asia/Tokyo",
};
function ianaOf(tzid, fallback) {
  if (!tzid) return fallback;
  const t = tzid.replace(/^"|"$/g, "").replace(/^\/[^/]*\/[^/]*\//, "");
  if (WIN_TZ[t]) return WIN_TZ[t];
  return validTz(t) ? t : fallback;
}

function unescapeText(s) {
  return String(s || "").replace(/\\n/gi, "\n").replace(/\\([,;\\])/g, "$1").trim();
}

// Возвращает список VEVENT: { props: { NAME: [{ params, value }] } }
function readEvents(text) {
  const lines = String(text).replace(/\r\n?/g, "\n").split("\n");
  const unfolded = [];
  for (const l of lines) {
    if ((l.startsWith(" ") || l.startsWith("\t")) && unfolded.length) unfolded[unfolded.length - 1] += l.slice(1);
    else unfolded.push(l);
  }
  const events = [];
  let cur = null, depth = 0;
  for (const line of unfolded) {
    if (line === "BEGIN:VEVENT") { cur = {}; depth = 0; continue; }
    if (!cur) continue;
    if (line.startsWith("BEGIN:")) { depth++; continue; }
    if (line.startsWith("END:")) {
      if (line === "END:VEVENT" && depth === 0) { events.push(cur); cur = null; } else depth--;
      continue;
    }
    if (depth > 0) continue; // VALARM и т.п.
    const i = line.indexOf(":");
    if (i < 0) continue;
    const head = line.slice(0, i), value = line.slice(i + 1);
    const [name, ...ps] = head.split(";");
    const params = {};
    for (const p of ps) {
      const j = p.indexOf("=");
      if (j > 0) params[p.slice(0, j).toUpperCase()] = p.slice(j + 1);
    }
    const key = name.toUpperCase();
    (cur[key] ||= []).push({ params, value });
  }
  return events;
}

// Значение даты-времени → { allDay, date, time, tz } в «настенном» времени своего пояса
function readDt(prop, siteTz) {
  if (!prop) return null;
  const v = prop.value.trim();
  const m = v.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/);
  if (!m) return null;
  const date = `${m[1]}-${m[2]}-${m[3]}`;
  if (!m[4] || prop.params.VALUE === "DATE") return { allDay: true, date };
  const time = `${m[4]}:${m[5]}`;
  if (m[7]) return { allDay: false, date, time, tz: "UTC" };
  return { allDay: false, date, time, tz: ianaOf(prop.params.TZID, siteTz) };
}

function durationMs(v) {
  const m = String(v || "").match(/^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
  if (!m) return null;
  const ms = ((+m[2] || 0) * 7 * 86400 + (+m[3] || 0) * 86400 + (+m[4] || 0) * 3600 + (+m[5] || 0) * 60 + (+m[6] || 0)) * 1000;
  return m[1] === "-" ? -ms : ms;
}

function parseRrule(v) {
  const r = {};
  for (const part of String(v).split(";")) {
    const [k, val] = part.split("=");
    if (k && val) r[k.toUpperCase()] = val;
  }
  return r;
}
const DAY_CODES = { MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6, SU: 7 };

function addMonths(date, n) {
  let [y, m, d] = date.split("-").map(Number);
  m += n;
  y += Math.floor((m - 1) / 12);
  m = ((m - 1) % 12 + 12) % 12 + 1;
  return { y, m, d };
}
const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const ymd = (y, m, d) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

// N-й день недели месяца: "2TU", "-1FR"
function nthWeekday(y, m, spec) {
  const mm = spec.match(/^([+-]?\d+)?(MO|TU|WE|TH|FR|SA|SU)$/);
  if (!mm) return [];
  const wd = DAY_CODES[mm[2]];
  const all = [];
  for (let d = 1; d <= daysIn(y, m); d++) if (dow(ymd(y, m, d)) === wd) all.push(ymd(y, m, d));
  if (!mm[1]) return all;
  const n = +mm[1];
  const pick = n > 0 ? all[n - 1] : all[all.length + n];
  return pick ? [pick] : [];
}

// Даты повторений (в «настенных» датах начала), не больше limit штук, до toDate.
function expandDates(start, rr, toDate) {
  const freq = rr.FREQ;
  const interval = Math.max(1, +rr.INTERVAL || 1);
  const count = rr.COUNT ? +rr.COUNT : Infinity;
  let until = null;
  if (rr.UNTIL) {
    const u = rr.UNTIL.match(/^(\d{4})(\d{2})(\d{2})/);
    if (u) until = `${u[1]}-${u[2]}-${u[3]}`;
  }
  const end = until && until < toDate ? until : toDate;
  const out = [];
  const push = (d) => { if (d >= start && d <= end && out.length < count) out.push(d); };
  const byDay = rr.BYDAY ? rr.BYDAY.split(",") : null;
  const byMonthDay = rr.BYMONTHDAY ? rr.BYMONTHDAY.split(",").map(Number) : null;
  let guard = 0;
  if (freq === "DAILY") {
    for (let d = start; d <= end && out.length < count && guard++ < 3000; d = addDays(d, interval)) {
      if (!byDay || byDay.some((b) => DAY_CODES[b.slice(-2)] === dow(d))) push(d);
    }
  } else if (freq === "WEEKLY") {
    const days = byDay ? byDay.map((b) => DAY_CODES[b.slice(-2)]).filter(Boolean).sort() : [dow(start)];
    for (let w = addDays(start, 1 - dow(start)); w <= end && out.length < count && guard++ < 1000; w = addDays(w, 7 * interval)) {
      for (const wd of days) push(addDays(w, wd - 1));
    }
  } else if (freq === "MONTHLY") {
    for (let i = 0; out.length < count && guard++ < 400; i += interval) {
      const { y, m } = addMonths(start, i);
      const first = ymd(y, m, 1);
      if (first > end) break;
      let cand;
      if (byDay) cand = byDay.flatMap((b) => nthWeekday(y, m, b));
      else if (byMonthDay) cand = byMonthDay.map((n) => (n > 0 ? n : daysIn(y, m) + n + 1)).filter((n) => n >= 1 && n <= daysIn(y, m)).map((n) => ymd(y, m, n));
      else {
        const d = +start.slice(8, 10);
        cand = d <= daysIn(y, m) ? [ymd(y, m, d)] : [];
      }
      cand.sort().forEach(push);
    }
  } else if (freq === "YEARLY") {
    const [sy, sm, sd] = start.split("-").map(Number);
    for (let y = sy; out.length < count && guard++ < 50; y += interval) {
      const d = ymd(y, sm, sd);
      if (d > end) break;
      if (sd <= daysIn(y, sm)) push(d);
    }
  } else {
    push(start);
  }
  return out;
}

// Разбор календаря → события сайта в окне [fromDate, toDate] в поясе siteTz.
export function parseIcs(text, { siteTz, fromDate, toDate, source }) {
  const raw = readEvents(text);
  const overrides = new Map(); // uid|recId → event
  const out = [];
  const emit = (uid, summary, location, startUtcOrDate, dur, allDay, keyBase) => {
    if (allDay) {
      const days = Math.max(1, Math.min(14, Math.round(dur / 86400000) || 1));
      for (let i = 0; i < days; i++) {
        const date = addDays(startUtcOrDate, i);
        if (date < fromDate || date > toDate) continue;
        out.push({ id: `${source}:${keyBase}:${date}`, title: summary, place: location, date, allDay: true, start: "00:00", end: "23:59", external: source });
      }
      return;
    }
    const s = partsAt(siteTz, startUtcOrDate);
    if (s.date < fromDate || s.date > toDate) return;
    const e = partsAt(siteTz, startUtcOrDate + Math.max(dur, 0));
    const end = e.date === s.date ? e.time : "23:59";
    out.push({ id: `${source}:${keyBase}`, title: summary, place: location, date: s.date, start: s.time, end: end === s.time ? fromMin(s.min + 30) : end, allDay: false, external: source });
  };

  for (const ev of raw) {
    const rid = ev["RECURRENCE-ID"]?.[0];
    if (rid) {
      const uid = ev.UID?.[0]?.value || "";
      const r = readDt(rid, siteTz);
      if (r) overrides.set(uid + "|" + (r.allDay ? r.date : wallToUtc(r.date, r.time, r.tz)), ev);
    }
  }

  const handleOne = (ev) => {
    if ((ev.STATUS?.[0]?.value || "").toUpperCase() === "CANCELLED") return;
    const st = readDt(ev.DTSTART?.[0], siteTz);
    if (!st) return;
    const en = readDt(ev.DTEND?.[0], siteTz);
    const summary = unescapeText(ev.SUMMARY?.[0]?.value) || "Без названия";
    const location = unescapeText(ev.LOCATION?.[0]?.value).slice(0, 200);
    let dur;
    if (st.allDay) {
      dur = en ? (Date.parse(en.date + "T00:00:00Z") - Date.parse(st.date + "T00:00:00Z")) : 86400000;
    } else {
      const s = wallToUtc(st.date, st.time, st.tz);
      dur = en && !en.allDay ? wallToUtc(en.date, en.time, en.tz) - s : (durationMs(ev.DURATION?.[0]?.value) ?? 3600000);
    }
    return { st, dur, summary, location };
  };

  for (const ev of raw) {
    if (ev["RECURRENCE-ID"]) continue;
    const uid = ev.UID?.[0]?.value || Math.random().toString(36).slice(2);
    const base = handleOne(ev);
    if (!base) continue;
    const { st, dur, summary, location } = base;
    const rrule = ev.RRULE?.[0]?.value;
    if (!rrule) {
      emit(uid, summary, location, st.allDay ? st.date : wallToUtc(st.date, st.time, st.tz), dur, st.allDay, uid);
      continue;
    }
    const ex = new Set();
    for (const p of ev.EXDATE || []) {
      for (const v of p.value.split(",")) {
        const d = readDt({ params: p.params, value: v }, siteTz);
        if (d) ex.add(d.allDay ? d.date : wallToUtc(d.date, d.time, d.tz));
      }
    }
    // Окно в датах исходного пояса с запасом на сдвиг поясов
    const dates = expandDates(st.date, parseRrule(rrule), addDays(toDate, 2));
    for (const d of dates) {
      if (d < addDays(fromDate, -2)) continue;
      const key = st.allDay ? d : wallToUtc(d, st.time, st.tz);
      if (ex.has(key)) continue;
      const ov = overrides.get(uid + "|" + key);
      if (ov) {
        const o = handleOne(ov);
        if (o) emit(uid, o.summary, o.location, o.st.allDay ? o.st.date : wallToUtc(o.st.date, o.st.time, o.st.tz), o.dur, o.st.allDay, uid + ":" + key);
        continue;
      }
      emit(uid, summary, location, key, dur, st.allDay, uid + ":" + key);
    }
  }
  out.sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
  const seen = new Set();
  return out.filter((e) => (seen.has(e.id) ? false : seen.add(e.id)));
}

// ---------- Выгрузка ----------
const escText = (s) => String(s || "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const utcStamp = (ms) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
function fold(line) {
  const out = [];
  let s = line;
  // Режем по 70 символов (байты для кириллицы больше, но клиенты это переносят)
  while (s.length > 70) { out.push(s.slice(0, 70)); s = " " + s.slice(70); }
  out.push(s);
  return out.join("\r\n");
}

export function buildIcs(events, { tz, name }) {
  const now = utcStamp(Date.now());
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//CEO Assistant//RU", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "X-WR-CALNAME:" + escText(name), "X-WR-TIMEZONE:" + tz, "REFRESH-INTERVAL;VALUE=DURATION:PT15M", "X-PUBLISHED-TTL:PT15M",
  ];
  for (const e of events) {
    lines.push("BEGIN:VEVENT", "UID:" + e.id + "@ceo-assistant", "DTSTAMP:" + now);
    if (e.allDay) {
      lines.push("DTSTART;VALUE=DATE:" + e.date.replace(/-/g, ""), "DTEND;VALUE=DATE:" + addDays(e.date, 1).replace(/-/g, ""));
    } else {
      lines.push("DTSTART:" + utcStamp(wallToUtc(e.date, e.start, tz)), "DTEND:" + utcStamp(wallToUtc(e.date, e.end, tz)));
    }
    lines.push("SUMMARY:" + escText(e.title));
    if (e.place) lines.push("LOCATION:" + escText(e.place));
    if (e.notes) lines.push("DESCRIPTION:" + escText(e.notes));
    if (e.remind > 0 && !e.allDay) lines.push("BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:" + escText(e.title), "TRIGGER:-PT" + e.remind + "M", "END:VALARM");
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}
