// Общая часть сервера: хранилище, права доступа, проверка данных, сводки.
import { getStore } from "@netlify/blobs";
import crypto from "node:crypto";
import { DEFAULT_TZ, DATE_RE, TIME_RE, partsAt, addDays, weekStart, humanDate, toMin, validTz } from "./time.mjs";
import { esc } from "./notify.mjs";

export const KINDS = ["tasks", "events", "requests", "protocols"];
export const ROLES = ["admin", "ceo", "member"];
export const ROLE_NAMES = { admin: "Ассистент (администратор)", ceo: "Генеральный директор", member: "Сотрудник" };

export const store = () => getStore({ name: "ceo-assistant", consistency: "strong" });
export const newId = () => crypto.randomBytes(9).toString("base64url");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- Коллекции: одна запись на вид данных, запись с проверкой версии ----------
export async function readCol(st, kind) {
  const r = await st.getWithMetadata("col/" + kind, { type: "json" });
  return { data: r?.data || { rev: 0, items: {} }, etag: r?.etag };
}
export async function readAll(st) {
  const out = {};
  await Promise.all(KINDS.map(async (k) => { out[k] = (await readCol(st, k)).data; }));
  return out;
}
export class HttpError extends Error {
  constructor(status, code, message, extra) { super(message); this.status = status; this.code = code; this.extra = extra; }
}
// fn(data) меняет data.items и возвращает результат; при гонке повторяется на свежих данных.
export async function mutateCol(st, kind, fn) {
  for (let i = 0; i < 10; i++) {
    const { data, etag } = await readCol(st, kind);
    const res = await fn(data);
    data.rev = (data.rev || 0) + 1;
    data.updated = Date.now();
    const w = await st.setJSON("col/" + kind, data, etag ? { onlyIfMatch: etag } : { onlyIfNew: true });
    if (w?.modified !== false) return res;
    await sleep(20 + Math.random() * 150 * (i + 1));
  }
  throw new HttpError(503, "busy", "Сервер занят, попробуйте ещё раз.");
}

// ---------- Пользователи ----------
export async function allUsers(st) {
  const { blobs } = await st.list({ prefix: "users/" });
  const list = await Promise.all(blobs.map((b) => st.get(b.key, { type: "json" })));
  return list.filter(Boolean);
}
export const isManager = (u) => u && (u.role === "admin" || u.role === "ceo");
export const publicUser = (u) => ({
  login: u.login, name: u.name || u.login, title: u.title || "", dept: u.dept || "", role: u.role,
  tg: !!u.tg, active: u.active !== false,
});

// ---------- Настройки сайта ----------
export async function getSettings(st) {
  const s = (await st.get("meta/settings", { type: "json" })) || {};
  return {
    tz: validTz(s.tz || "") ? s.tz : (process.env.APP_TZ && validTz(process.env.APP_TZ) ? process.env.APP_TZ : DEFAULT_TZ),
    company: s.company || "",
    workStart: s.workStart || "09:00",
    workEnd: s.workEnd || "19:00",
    digestTime: s.digestTime || "08:30",
    reportDay: s.reportDay ?? 5,
    reportTime: s.reportTime || "17:00",
    icsImports: Array.isArray(s.icsImports) ? s.icsImports : [],
    tgSecret: s.tgSecret || "",
  };
}
export async function saveSettings(st, patch) {
  const cur = (await st.get("meta/settings", { type: "json" })) || {};
  const next = { ...cur, ...patch };
  await st.setJSON("meta/settings", next);
  return next;
}

// ---------- Проверка данных ----------
const str = (v, max) => String(v ?? "").slice(0, max).trim();
const strMulti = (v, max) => String(v ?? "").replace(/\r\n?/g, "\n").slice(0, max);
const oneOf = (v, list, def) => (list.includes(v) ? v : def);
const date = (v) => (DATE_RE.test(String(v || "")) ? v : "");
const time = (v) => (TIME_RE.test(String(v || "")) ? v : "");
const logins = (v, known) => [...new Set((Array.isArray(v) ? v : []).map(String).filter((l) => known.has(l)))].slice(0, 50);

export const PRIOS = ["high", "mid", "low"];
export const STATUSES = ["todo", "doing", "ceo", "done"];
export const EVENT_KINDS = ["in", "out", "doc", "trip", "personal"];

// Приводит поля patch к допустимым значениям. Возвращает только известные поля.
export function cleanFields(kind, p, known) {
  const o = {};
  const has = (k) => Object.prototype.hasOwnProperty.call(p, k);
  if (kind === "tasks") {
    if (has("title")) o.title = str(p.title, 300);
    if (has("desc")) o.desc = strMulti(p.desc, 5000);
    if (has("assignee")) o.assignee = known.has(p.assignee) ? p.assignee : "";
    if (has("due")) o.due = date(p.due);
    if (has("dueTime")) o.dueTime = time(p.dueTime);
    if (has("prio")) o.prio = oneOf(p.prio, PRIOS, "low");
    if (has("status")) o.status = oneOf(p.status, STATUSES, "todo");
    if (has("tags")) o.tags = (Array.isArray(p.tags) ? p.tags : []).map((t) => str(t, 30).toLowerCase()).filter(Boolean).slice(0, 10);
    if (has("watchers")) o.watchers = logins(p.watchers, known);
  } else if (kind === "events") {
    if (has("title")) o.title = str(p.title, 300);
    if (has("date")) o.date = date(p.date);
    if (has("start")) o.start = time(p.start);
    if (has("end")) o.end = time(p.end);
    if (has("allDay")) o.allDay = !!p.allDay;
    if (has("kind")) o.kind = oneOf(p.kind, EVENT_KINDS, "in");
    if (has("place")) o.place = str(p.place, 200);
    if (has("participants")) o.participants = logins(p.participants, known);
    if (has("notes")) o.notes = strMulti(p.notes, 5000);
    if (has("private")) o.private = !!p.private;
    if (has("remind")) o.remind = Math.max(0, Math.min(1440, parseInt(p.remind, 10) || 0));
  } else if (kind === "requests") {
    if (has("title")) o.title = str(p.title, 300);
    if (has("duration")) o.duration = Math.max(10, Math.min(480, parseInt(p.duration, 10) || 30));
    if (has("options")) o.options = (Array.isArray(p.options) ? p.options : []).slice(0, 3)
      .map((x) => ({ date: date(x?.date), start: time(x?.start) })).filter((x) => x.date);
    if (has("note")) o.note = strMulti(p.note, 2000);
    if (has("participants")) o.participants = logins(p.participants, known);
  } else if (kind === "protocols") {
    if (has("title")) o.title = str(p.title, 300);
    if (has("date")) o.date = date(p.date);
    if (has("eventId")) o.eventId = str(p.eventId, 40);
    if (has("participants")) o.participants = logins(p.participants, known);
    if (has("notes")) o.notes = strMulti(p.notes, 20000);
    if (has("decisions")) o.decisions = (Array.isArray(p.decisions) ? p.decisions : []).slice(0, 60).map((d) => ({
      id: str(d?.id, 20) || newId(),
      text: str(d?.text, 500),
      assignee: known.has(d?.assignee) ? d.assignee : "",
      due: date(d?.due),
      taskId: str(d?.taskId, 20),
    })).filter((d) => d.text);
  }
  return o;
}

export function validateItem(kind, it) {
  if (!it.title) return "Напишите название.";
  if (kind === "events") {
    if (!it.date) return "Укажите дату.";
    if (!it.allDay) {
      if (!it.start || !it.end) return "Укажите время начала и конца.";
      if (toMin(it.end) <= toMin(it.start)) return "Конец встречи должен быть позже начала.";
    }
  }
  return null;
}

// ---------- Кто что видит ----------
export function canSee(kind, it, u) {
  if (isManager(u)) return true;
  if (kind === "tasks") return it.assignee === u.login || it.creator === u.login || (it.watchers || []).includes(u.login);
  if (kind === "events") return true; // чужие встречи видны как «Занято»
  if (kind === "requests") return it.from === u.login;
  if (kind === "protocols") return it.creator === u.login || (it.participants || []).includes(u.login);
  return false;
}
export function viewFor(kind, it, u) {
  if (kind !== "events" || isManager(u)) return it;
  const mine = !it.private && ((it.participants || []).includes(u.login) || it.creator === u.login);
  if (mine) return it;
  return { id: it.id, date: it.date, start: it.start, end: it.end, allDay: !!it.allDay, kind: "busy", title: "Занято", busy: true };
}
// Какие поля может менять пользователь
export function editableFields(kind, it, u) {
  if (isManager(u)) return null; // все
  if (kind === "tasks") {
    if (it.creator === u.login) return null;
    if (it.assignee === u.login) return ["status", "desc"];
    return [];
  }
  if (kind === "requests") return it.from === u.login && it.status === "new" ? ["title", "duration", "options", "note", "participants"] : [];
  if (kind === "protocols") return it.creator === u.login ? null : [];
  return [];
}
export function canCreate(kind, u) {
  if (kind === "events") return isManager(u);
  return true;
}
export function canDelete(kind, it, u) {
  if (isManager(u)) return true;
  if (kind === "tasks" || kind === "protocols") return it.creator === u.login;
  if (kind === "requests") return it.from === u.login;
  return false;
}

// ---------- Внешние календари (кэш) ----------
export async function externalEvents(st, settings) {
  const res = [];
  await Promise.all(settings.icsImports.map(async (imp) => {
    const c = await st.get("ics/" + imp.id, { type: "json" });
    if (c?.events) res.push(...c.events.map((e) => ({ ...e, sourceName: imp.name })));
  }));
  return res;
}

// ---------- Тексты сводок ----------
const PRIO_MARK = { high: "🔴", mid: "🟠", low: "⚪️" };
const evLine = (e) => `${e.allDay ? "весь день" : e.start + "–" + e.end} · ${esc(e.title)}${e.place ? " (" + esc(e.place) + ")" : ""}`;

export function dayDigest(u, cols, users, settings, date, ext = []) {
  const byLogin = Object.fromEntries(users.map((x) => [x.login, x]));
  const evs = Object.values(cols.events.items).filter((e) => e.date === date).map((e) => viewFor("events", e, u))
    .filter((e) => isManager(u) || !e.busy)
    .concat(isManager(u) ? ext.filter((e) => e.date === date) : [])
    .sort((a, b) => (a.allDay ? "00:00" : a.start).localeCompare(b.allDay ? "00:00" : b.start));
  const tasks = Object.values(cols.tasks.items).filter((t) => t.status !== "done" && t.assignee === u.login && t.due && t.due <= date)
    .sort((a, b) => a.due.localeCompare(b.due) || PRIOS.indexOf(a.prio) - PRIOS.indexOf(b.prio));
  const lines = [`<b>${esc(humanDate(date))}</b>`];
  if (evs.length) { lines.push("", "<b>Встречи:</b>"); evs.forEach((e) => lines.push("• " + evLine(e))); }
  if (tasks.length) {
    lines.push("", "<b>Ваши задачи на сегодня и просроченные:</b>");
    tasks.slice(0, 20).forEach((t) => lines.push(`${PRIO_MARK[t.prio] || "•"} ${esc(t.title)}${t.due < date ? " — <i>просрочено с " + esc(t.due.slice(8, 10) + "." + t.due.slice(5, 7)) + "</i>" : ""}`));
  }
  if (isManager(u)) {
    const waiting = Object.values(cols.tasks.items).filter((t) => t.status === "ceo").length;
    const reqs = Object.values(cols.requests.items).filter((r) => r.status === "new").length;
    if (waiting || reqs) lines.push("", `Ждут решения CEO: <b>${waiting}</b> · Новых запросов на встречу: <b>${reqs}</b>`);
  }
  const empty = !evs.length && !tasks.length;
  if (empty) lines.push("", "Встреч и срочных задач нет.");
  return { html: lines.join("\n"), empty, byLogin };
}

export function weekReport(cols, users, settings, anyDate) {
  const ws = weekStart(anyDate), we = addDays(ws, 6);
  const tz = settings.tz;
  const inWeek = (ms) => { if (!ms) return false; const d = partsAt(tz, ms).date; return d >= ws && d <= we; };
  const tasks = Object.values(cols.tasks.items);
  const today = partsAt(tz).date;
  const done = tasks.filter((t) => t.status === "done" && inWeek(t.doneAt));
  const created = tasks.filter((t) => inWeek(t.created));
  const overdue = tasks.filter((t) => t.status !== "done" && t.due && t.due < (today < we ? today : addDays(we, 1)));
  const waiting = tasks.filter((t) => t.status === "ceo");
  const events = Object.values(cols.events.items).filter((e) => e.date >= ws && e.date <= we);
  const meetMin = events.filter((e) => !e.allDay).reduce((s, e) => s + Math.max(0, toMin(e.end) - toMin(e.start)), 0);
  const names = Object.fromEntries(users.map((u) => [u.login, u.name || u.login]));
  const per = {};
  for (const t of tasks) {
    if (!t.assignee) continue;
    const p = (per[t.assignee] ||= { done: 0, open: 0, overdue: 0 });
    if (t.status === "done") { if (inWeek(t.doneAt)) p.done++; } else { p.open++; if (overdue.includes(t)) p.overdue++; }
  }
  const lines = [
    `<b>Отчёт за неделю ${ws.slice(8, 10)}.${ws.slice(5, 7)} – ${we.slice(8, 10)}.${we.slice(5, 7)}</b>`, "",
    `✅ Выполнено задач: <b>${done.length}</b>`,
    `🆕 Новых задач: <b>${created.length}</b>`,
    `⏰ Просрочено сейчас: <b>${overdue.length}</b>`,
    `🤝 Встреч: <b>${events.length}</b> (${Math.round(meetMin / 6) / 10} ч)`,
    `⏳ Ждут решения CEO: <b>${waiting.length}</b>`,
  ];
  if (done.length) { lines.push("", "<b>Сделано:</b>"); done.slice(0, 15).forEach((t) => lines.push(`• ${esc(t.title)} — ${esc(names[t.assignee] || "")}`)); }
  if (overdue.length) { lines.push("", "<b>Просрочено:</b>"); overdue.slice(0, 15).forEach((t) => lines.push(`• ${esc(t.title)} — ${esc(names[t.assignee] || "")}, срок ${t.due.slice(8, 10)}.${t.due.slice(5, 7)}`)); }
  const people = Object.entries(per).filter(([, p]) => p.done || p.open);
  if (people.length) { lines.push("", "<b>По сотрудникам</b> (сделано / открыто / просрочено):"); people.forEach(([l, p]) => lines.push(`• ${esc(names[l] || l)}: ${p.done} / ${p.open} / ${p.overdue}`)); }
  return { html: lines.join("\n"), ws, we };
}
