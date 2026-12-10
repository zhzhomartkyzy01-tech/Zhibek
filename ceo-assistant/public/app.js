// «Ассистент CEO»: задачи команды, расписание директора, запросы на встречу, протоколы, отчёты.
import { parseQuick } from "./quick.js";

// ---------- Утилиты ----------
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pad = (n) => String(n).padStart(2, "0");
const toMin = (t) => { const [h, m] = String(t || "0:0").split(":").map(Number); return h * 60 + m; };
const fromMin = (n) => { n = Math.max(0, Math.min(1439, Math.round(n))); return pad(Math.floor(n / 60)) + ":" + pad(n % 60); };
const addDays = (d, n) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const dowOf = (d) => { const w = new Date(d + "T00:00:00Z").getUTCDay(); return w === 0 ? 7 : w; };
const weekStart = (d) => addDays(d, 1 - dowOf(d));
const MONTHS = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
const MONTHS_N = ["Январь", "Февраль", "Март", "Апрель", "Май", "Июнь", "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь"];
const DOW = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
const DOW_FULL = ["Понедельник", "Вторник", "Среда", "Четверг", "Пятница", "Суббота", "Воскресенье"];
const dShort = (d) => (d ? `${+d.slice(8, 10)} ${MONTHS[+d.slice(5, 7) - 1].slice(0, 3)}` : "");
const dLong = (d) => (d ? `${DOW[dowOf(d) - 1].toLowerCase()}, ${+d.slice(8, 10)} ${MONTHS[+d.slice(5, 7) - 1]}` : "");
const dDots = (d) => (d ? d.slice(8, 10) + "." + d.slice(5, 7) + "." + d.slice(0, 4) : "");
const durText = (m) => (m >= 60 ? `${Math.floor(m / 60)} ч${m % 60 ? " " + (m % 60) + " мин" : ""}` : m + " мин");
const plural = (n, a, b, c) => { const k = Math.abs(n) % 100, k1 = k % 10; return k > 10 && k < 20 ? c : k1 > 1 && k1 < 5 ? b : k1 === 1 ? a : c; };

function partsAt(tz, ms = Date.now()) {
  try {
    const p = {};
    for (const x of new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(ms))) p[x.type] = x.value;
    return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}`, min: +p.hour * 60 + +p.minute };
  } catch { const d = new Date(); return { date: d.toISOString().slice(0, 10), time: pad(d.getHours()) + ":" + pad(d.getMinutes()), min: d.getHours() * 60 + d.getMinutes() }; }
}
const now = () => partsAt(S.settings.tz || "Asia/Almaty");
const today = () => now().date;

const ICON = {
  home: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  tasks: '<path d="M9 11l3 3 8-8"/><path d="M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9"/>',
  cal: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  req: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  prot: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/>',
  people: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  rep: '<path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 6-6"/>',
  set: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  more: '<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  x: '<path d="M18 6L6 18M6 6l12 12"/>',
  left: '<path d="M15 18l-6-6 6-6"/>',
  right: '<path d="M9 18l6-6-6-6"/>',
  bolt: '<path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"/>',
  chat: '<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>',
};
const ic = (n, size = 18) => `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICON[n]}</svg>`;

const PRIO = { high: "Срочно", mid: "Важно", low: "Обычно" };
const STATUS = { todo: "К выполнению", doing: "В работе", ceo: "Ждёт решения CEO", done: "Готово" };
const KIND = { in: "Внутренняя встреча", out: "Внешняя: клиенты, партнёры", doc: "Документы и подписи", trip: "Поездка", personal: "Личное" };
const ROLE = { admin: "Ассистент (администратор)", ceo: "Генеральный директор", member: "Сотрудник" };
const REQ_STATUS = { new: "Ждёт ответа", accepted: "Назначена", declined: "Отклонён", cancelled: "Отменён" };

// ---------- Состояние ----------
const LS = { token: "ceo.token", cache: "ceo.cache", ui: "ceo.ui" };
const S = {
  token: localStorage.getItem(LS.token) || "",
  me: null, users: [], settings: {}, revs: {}, external: [], icsStatus: {},
  cols: { tasks: [], events: [], requests: [], protocols: [] },
  ui: Object.assign({ taskView: "board", calView: innerWidth < 760 ? "day" : "week", homeScope: "all", showDone: false, who: "", prio: "", q: "" }, JSON.parse(localStorage.getItem(LS.ui) || "{}")),
  calDate: null, repDate: null, online: true, draft: null, draftDirty: false, adminUsers: null, slotDur: 60,
};
const saveUi = () => localStorage.setItem(LS.ui, JSON.stringify({ taskView: S.ui.taskView, calView: S.ui.calView, homeScope: S.ui.homeScope, showDone: S.ui.showDone }));
const isMgr = () => S.me && (S.me.role === "admin" || S.me.role === "ceo");
const isAdmin = () => S.me?.role === "admin";
const userBy = (l) => S.users.find((u) => u.login === l);
const uname = (l) => userBy(l)?.name || l || "—";
const initials = (l) => { const n = uname(l).trim().split(/\s+/); return ((n[0]?.[0] || "") + (n[1]?.[0] || "")).toUpperCase() || "?"; };
const ava = (l, cls = "") => `<span class="ava ${cls}" title="${esc(uname(l))}">${esc(initials(l))}</span>`;
const activeUsers = () => S.users.filter((u) => u.active !== false);

// ---------- Сервер ----------
async function api(path, { method = "GET", body } = {}) {
  let r;
  try {
    r = await fetch("/api/" + path, {
      method,
      headers: { ...(S.token ? { authorization: "Bearer " + S.token } : {}), ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    setOnline(false);
    throw new Error("Нет связи с сервером. Проверьте интернет.");
  }
  setOnline(true);
  const d = await r.json().catch(() => ({}));
  if (r.status === 401 && S.token && path !== "login") { logout(); throw new Error(d.message || "Сеанс истёк. Войдите снова."); }
  if (!r.ok) { const e = new Error(d.message || "Что-то пошло не так."); e.code = d.error; throw e; }
  return d;
}
function setOnline(v) {
  if (S.online === v) return;
  S.online = v;
  const el = $("#offline");
  if (el) el.classList.toggle("hidden", v);
}

let syncing = false;
async function sync(full = false) {
  if (!S.token || syncing) return;
  syncing = true;
  try {
    const d = await api("sync?revs=" + encodeURIComponent(JSON.stringify(full ? {} : S.revs)));
    let changed = full;
    for (const k of Object.keys(d.cols)) { S.cols[k] = d.cols[k]; changed = true; }
    if (JSON.stringify(d.users) !== JSON.stringify(S.users)) changed = true;
    if (JSON.stringify(d.external) !== JSON.stringify(S.external)) changed = true;
    Object.assign(S, { revs: d.revs, users: d.users, me: d.me, settings: d.settings, external: d.external || [], icsStatus: d.icsStatus || {} });
    try { localStorage.setItem(LS.cache, JSON.stringify({ revs: S.revs, cols: S.cols, users: S.users, me: S.me, settings: S.settings, external: S.external })); } catch {}
    if (changed) softRender();
  } catch (e) {
    if (full) toast(e.message, true);
  } finally { syncing = false; }
}
// Не перерисовываем, пока человек что-то печатает на странице
function softRender() {
  const a = document.activeElement;
  if ((a && $("main")?.contains(a) && /INPUT|TEXTAREA|SELECT/.test(a.tagName)) || S.draftDirty) { S.pending = true; return; }
  render();
}
function upsert(kind, item) {
  const list = S.cols[kind];
  const i = list.findIndex((x) => x.id === item.id);
  if (i >= 0) list[i] = item; else list.push(item);
}
function remove(kind, id) { S.cols[kind] = S.cols[kind].filter((x) => x.id !== id); }
async function saveItem(kind, id, data) {
  const d = id ? await api(`items/${kind}/${id}`, { method: "PATCH", body: { patch: data } }) : await api(`items/${kind}`, { method: "POST", body: { item: data } });
  upsert(kind, d.item);
  return d.item;
}

function toast(msg, err = false) {
  const t = document.createElement("div");
  t.className = "toast" + (err ? " err" : "");
  t.textContent = msg;
  $("#toasts").append(t);
  setTimeout(() => t.remove(), err ? 5000 : 2800);
}
function logout() {
  S.token = ""; S.me = null;
  localStorage.removeItem(LS.token); localStorage.removeItem(LS.cache);
  S.cols = { tasks: [], events: [], requests: [], protocols: [] }; S.revs = {};
  closeModal();
  render();
}

// ---------- Вход ----------
async function renderAuth() {
  const app = $("#app");
  app.innerHTML = `<div class="auth"><div class="mute">Загрузка…</div></div>`;
  let st = { hasUsers: true };
  try { st = await api("status"); } catch (e) { toast(e.message, true); }
  const first = !st.hasUsers;
  app.innerHTML = `<div class="auth"><form class="card" id="authForm">
    <div class="row"><div class="logo">A</div><div><h1 style="font-size:22px">Ассистент CEO</h1><div class="mute small">${esc(st.company || "Задачи и расписание команды")}</div></div></div>
    ${first ? `<div class="info">Сайт пустой. Создайте <b>аккаунт администратора</b> (обычно это ассистент). Остальным вы потом создадите логины в «Настройках».</div>
      <label class="f">Компания<input class="inp" name="company" placeholder="ТОО «Название»" autocomplete="organization"></label>
      <label class="f">Ваше имя<input class="inp" name="name" required placeholder="Имя Фамилия" autocomplete="name"></label>` : ""}
    <label class="f">Логин<input class="inp" name="login" required autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="например, asel"></label>
    <label class="f">Пароль<input class="inp" name="password" type="password" required autocomplete="${first ? "new-password" : "current-password"}" minlength="6"></label>
    <button class="btn pri" type="submit">${first ? "Создать и войти" : "Войти"}</button>
    ${first ? "" : `<div class="mute small">Нет логина? Попросите ассистента директора создать вам аккаунт.</div>`}
  </form></div>`;
  $("#authForm").onsubmit = async (ev) => {
    ev.preventDefault();
    const f = Object.fromEntries(new FormData(ev.target));
    const btn = ev.target.querySelector("button");
    btn.disabled = true;
    try {
      const d = await api(first ? "setup" : "login", { method: "POST", body: f });
      S.token = d.token; S.me = d.me;
      localStorage.setItem(LS.token, d.token);
      await sync(true);
      if (!location.hash) location.hash = "#/home";
      render();
    } catch (e) { toast(e.message, true); btn.disabled = false; }
  };
}

// ---------- Каркас ----------
const NAV = [
  ["home", "Главная", "home"], ["tasks", "Задачи", "tasks"], ["calendar", "Расписание", "cal"], ["requests", "Запросы", "req"],
  ["protocols", "Протоколы", "prot"], ["people", "Сотрудники", "people"], ["reports", "Отчёты", "rep", true], ["settings", "Настройки", "set"],
];
function route() {
  const [page = "home", id = ""] = location.hash.replace(/^#\/?/, "").split("/");
  return { page: NAV.some((n) => n[0] === page) ? page : "home", id: decodeURIComponent(id) };
}
function badges() {
  const t = today();
  const b = {};
  if (isMgr()) b.requests = S.cols.requests.filter((r) => r.status === "new").length;
  else b.requests = 0;
  b.tasks = S.cols.tasks.filter((x) => x.status !== "done" && x.assignee === S.me.login && x.due && x.due <= t).length;
  return b;
}
function renderShell() {
  const { page } = route();
  const b = badges();
  const items = NAV.filter((n) => !n[3] || isMgr());
  const link = (n, cls = "") => `<a href="#/${n[0]}" class="${page === n[0] ? "on" : ""} ${cls}" ${page === n[0] ? 'aria-current="page"' : ""}>${ic(n[2])}<span>${n[1]}</span>${b[n[0]] ? `<span class="badge">${b[n[0]]}</span>` : ""}</a>`;
  const mobile = ["home", "tasks", "calendar", "protocols"].map((k) => NAV.find((n) => n[0] === k));
  const moreOn = !["home", "tasks", "calendar", "protocols"].includes(page);
  return `<nav class="side" aria-label="Меню">
      <div class="brand"><div class="logo">A</div><div><b>Ассистент CEO</b><span>${esc(S.settings.company || "")}</span></div></div>
      <div class="nav">${items.map((n) => link(n)).join("")}</div>
      <div class="who"><b>${esc(S.me.name)}</b>${esc(ROLE[S.me.role])}</div>
    </nav>
    <main id="main"></main>
    <nav class="bnav" aria-label="Меню">${mobile.map((n) => link(n)).join("")}
      <a href="#" data-act="more" class="${moreOn ? "on" : ""}">${ic("more")}<span>Ещё</span>${b.requests ? `<span class="badge">${b.requests}</span>` : ""}</a></nav>`;
}
function render() {
  S.pending = false;
  if (!S.token || !S.me) { renderAuth(); return; }
  const { page, id } = route();
  const sy = window.scrollY;
  const calTop = S.lastPage === page ? $("#calScroll")?.scrollTop : null;
  $("#app").innerHTML = renderShell();
  const main = $("#main");
  const V = { home: vHome, tasks: vTasks, calendar: vCalendar, requests: vRequests, protocols: vProtocols, people: vPeople, reports: vReports, settings: vSettings };
  main.innerHTML = `<div class="page"><div id="offline" class="offline ${S.online ? "hidden" : ""}">Нет связи с сервером. Показаны последние сохранённые данные.</div>${V[page](id)}</div>`;
  if (calTop != null) S.keepScroll = true;
  after[page]?.(id);
  if (calTop != null && $("#calScroll")) $("#calScroll").scrollTop = calTop;
  window.scrollTo(0, sy);
  S.keepScroll = false;
  S.lastPage = page;
  document.title = (NAV.find((n) => n[0] === page)?.[1] || "") + " · Ассистент CEO";
}
const after = {};

// ---------- Быстрая запись ----------
function quickBar(placeholder) {
  return `<div class="quick noprint">
    <div class="row">${ic("bolt")}<input id="quick" aria-label="Быстрая запись" placeholder="${esc(placeholder || "Быстро: «завтра 15:00 встреча с банком» или «отчёт до пятницы @мадина !»")}" autocomplete="off">
    <button class="btn pri sm" data-act="quickAdd">Добавить</button></div>
    <div class="qprev" id="qprev"><span>Пишите как заметку: дата, время, @сотрудник, ! — срочно, #тег. Enter — сохранить.</span></div>
  </div>`;
}
let quickForce = null;
function quickParse() {
  const v = $("#quick")?.value || "";
  if (!v.trim()) return null;
  const q = parseQuick(v, { today: today(), users: activeUsers(), me: S.me.login });
  if (quickForce) {
    q.type = quickForce;
    if (q.type === "event") { q.date ||= today(); q.participants = q.mentions; if (q.start && !q.end) q.end = fromMin(toMin(q.start) + (q.duration || 60)); }
    else { q.assignee = q.mentions[0] || S.me.login; q.due = q.date; q.dueTime = q.start; }
  }
  return q;
}
function quickPreview() {
  const box = $("#qprev");
  if (!box) return;
  const q = quickParse();
  if (!q) { quickForce = null; box.innerHTML = `<span>Пишите как заметку: дата, время, @сотрудник, ! — срочно, #тег. Enter — сохранить.</span>`; return; }
  const parts = [];
  const isEv = q.type === "event";
  const typeLabel = isEv ? (isMgr() ? "Встреча" : "Запрос на встречу") : "Задача";
  parts.push(`<button type="button" class="pill qtype ${isEv ? "k-in" : "s-todo"}" data-act="quickType" title="Нажмите, чтобы сменить тип">${typeLabel} ⇄</button>`);
  parts.push(`<b style="color:var(--ink)">${esc(q.title || "…")}</b>`);
  if (isEv) {
    parts.push(`<span class="pill p-low">${esc(dLong(q.date))}</span>`);
    parts.push(q.start ? `<span class="pill p-low">${q.start}–${q.end}</span>` : `<span class="pill p-mid">укажите время</span>`);
    if (q.participants?.length) parts.push(`<span>${q.participants.map(uname).map(esc).join(", ")}</span>`);
  } else {
    parts.push(`<span class="pill p-${q.prio}">${PRIO[q.prio]}</span>`);
    parts.push(`<span class="pill p-low">${q.due ? "до " + esc(dLong(q.due)) + (q.dueTime ? " " + q.dueTime : "") : "без срока"}</span>`);
    parts.push(`<span>→ ${esc(q.assignee === S.me.login ? "мне" : uname(q.assignee))}</span>`);
  }
  if (q.tags.length) parts.push(q.tags.map((t) => `<span>#${esc(t)}</span>`).join(" "));
  if (q.unknown.length) parts.push(`<span class="late">Не нашёл: @${q.unknown.map(esc).join(", @")}</span>`);
  box.innerHTML = parts.join("");
}
async function quickAdd() {
  const q = quickParse();
  if (!q) { $("#quick")?.focus(); return; }
  if (!q.title) { toast("Напишите, что нужно сделать.", true); return; }
  const input = $("#quick");
  try {
    if (q.type === "event") {
      if (!isMgr()) { openRequest({ title: q.title, options: [{ date: q.date, start: q.start || "" }], duration: q.start && q.end ? toMin(q.end) - toMin(q.start) : 30 }); input.value = ""; quickForce = null; quickPreview(); return; }
      if (!q.start) { openEvent(null, { title: q.title, date: q.date, participants: q.participants }); input.value = ""; quickForce = null; quickPreview(); return; }
      await saveItem("events", null, { title: q.title, date: q.date, start: q.start, end: q.end, participants: q.participants, kind: /звон|zoom|зум/i.test(q.title) ? "out" : "in" });
      toast(`Встреча добавлена: ${dShort(q.date)}, ${q.start}`);
    } else {
      await saveItem("tasks", null, { title: q.title, assignee: q.assignee, due: q.due || "", dueTime: q.dueTime || "", prio: q.prio, tags: q.tags });
      toast(q.assignee === S.me.login ? "Задача записана" : "Задача отправлена: " + uname(q.assignee));
    }
    input.value = ""; quickForce = null;
    render();
    $("#quick")?.focus();
  } catch (e) { toast(e.message, true); }
}

// ---------- Задачи: общие части ----------
const isLate = (t) => t.status !== "done" && t.due && t.due < today();
const canEditTask = (t) => !t.id || isMgr() || t.creator === S.me.login;
const canMoveTask = (t) => canEditTask(t) || t.assignee === S.me.login;
function dueLabel(t) {
  if (!t.due) return "";
  const d = today();
  const txt = t.due === d ? "Сегодня" : t.due === addDays(d, 1) ? "Завтра" : t.due === addDays(d, -1) ? "Вчера" : dShort(t.due);
  return `<span class="${isLate(t) ? "late" : ""}">${txt}${t.dueTime ? " " + t.dueTime : ""}</span>`;
}
function taskCard(t) {
  return `<button class="tcard" data-act="task" data-id="${t.id}" ${canMoveTask(t) ? 'draggable="true"' : ""}>
    <div class="t">${esc(t.title)}</div>
    <div class="m"><span class="pill p-${t.prio}">${PRIO[t.prio]}</span>${dueLabel(t)}
      ${(t.tags || []).slice(0, 2).map((x) => `<span>#${esc(x)}</span>`).join("")}
      ${t.comments?.length ? `<span title="Комментарии">${ic("chat", 13)} ${t.comments.length}</span>` : ""}
      <span style="margin-left:auto">${t.assignee ? ava(t.assignee) : ""}</span></div>
  </button>`;
}
function sortTasks(list) {
  const pr = { high: 0, mid: 1, low: 2 };
  return list.slice().sort((a, b) => (a.due || "9999").localeCompare(b.due || "9999") || pr[a.prio] - pr[b.prio] || a.created - b.created);
}
function taskViews(list, view, { compact = false } = {}) {
  if (!list.length && view !== "board") return `<div class="card empty">Задач нет. Запишите первую в строке выше.</div>`;
  if (view === "list") {
    const order = { doing: 0, ceo: 1, todo: 2, done: 3 };
    const rows = sortTasks(list).sort((a, b) => order[a.status] - order[b.status]);
    return `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Задача</th><th>Ответственный</th><th>Срок</th><th>Приоритет</th><th>Статус</th></tr></thead><tbody>
      ${rows.map((t) => `<tr class="click ${t.status === "done" ? "done" : ""}" data-act="task" data-id="${t.id}" tabindex="0">
        <td style="font-weight:500">${esc(t.title)}</td><td><span class="row" style="gap:8px;flex-wrap:nowrap">${t.assignee ? ava(t.assignee) + esc(uname(t.assignee)) : "—"}</span></td>
        <td>${dueLabel(t) || '<span class="mute">—</span>'}</td><td><span class="pill p-${t.prio}">${PRIO[t.prio]}</span></td><td><span class="pill s-${t.status}">${STATUS[t.status]}</span></td></tr>`).join("")}
      </tbody></table></div>`;
  }
  if (view === "people") {
    const by = {};
    for (const t of list) (by[t.assignee || ""] ||= []).push(t);
    const logins = Object.keys(by).sort((a, b) => uname(a).localeCompare(uname(b)));
    return logins.map((l) => {
      const ts = sortTasks(by[l]);
      const late = ts.filter(isLate).length;
      return `<div class="card tight"><div class="row sp" style="margin-bottom:10px"><div class="row">${l ? ava(l, "lg") : ""}<div><b>${esc(l ? uname(l) : "Без ответственного")}</b><div class="mute small">${esc(userBy(l)?.title || "")}</div></div></div>
        <div class="small mute">Открыто: <b style="color:var(--ink)">${ts.filter((t) => t.status !== "done").length}</b>${late ? ` · <span class="late">просрочено: ${late}</span>` : ""}</div></div>
        <div class="list">${ts.map((t) => `<div class="li"><span class="pill s-${t.status}" style="min-width:0">${STATUS[t.status]}</span><button class="btn ghost sm grow" style="justify-content:flex-start;white-space:normal;text-align:left" data-act="task" data-id="${t.id}">${esc(t.title)}</button>${dueLabel(t)}</div>`).join("")}</div></div>`;
    }).join("");
  }
  const cols = compact ? ["todo", "doing", "ceo"] : ["todo", "doing", "ceo", "done"];
  return `<div class="board ${compact ? "c3" : ""}">${cols.map((st) => {
    const items = sortTasks(list.filter((t) => t.status === st));
    if (st === "done") items.sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
    return `<div class="bcol" data-drop="${st}"><div class="ttl"><span>${STATUS[st]}</span><span class="mute">${items.length}</span></div>
      ${items.map(taskCard).join("") || `<div class="empty small" style="padding:10px">Пусто</div>`}</div>`;
  }).join("")}</div>`;
}
function bindBoard() {
  let dragId = null;
  for (const c of $$(".tcard[draggable=true]")) {
    c.addEventListener("dragstart", (e) => { dragId = c.dataset.id; e.dataTransfer.setData("text/plain", dragId); e.dataTransfer.effectAllowed = "move"; });
  }
  for (const col of $$("[data-drop]")) {
    col.addEventListener("dragover", (e) => { if (dragId) { e.preventDefault(); col.classList.add("drop"); } });
    col.addEventListener("dragleave", () => col.classList.remove("drop"));
    col.addEventListener("drop", async (e) => {
      e.preventDefault(); col.classList.remove("drop");
      const t = S.cols.tasks.find((x) => x.id === dragId);
      dragId = null;
      if (!t || t.status === col.dataset.drop) return;
      try { await saveItem("tasks", t.id, { status: col.dataset.drop }); S.keepScroll = true; render(); toast(`«${t.title}» → ${STATUS[col.dataset.drop]}`); } catch (err) { toast(err.message, true); }
    });
  }
}

// ---------- Главная ----------
function freeWindows(date, list) {
  const ws = toMin(S.settings.workStart || "09:00"), we = toMin(S.settings.workEnd || "19:00");
  const nowP = now();
  let from = ws;
  if (date === nowP.date) from = Math.max(ws, Math.ceil(nowP.min / 15) * 15);
  if (date < nowP.date) return [];
  const busy = list.filter((e) => !e.allDay).map((e) => [toMin(e.start), toMin(e.end)]).sort((a, b) => a[0] - b[0]);
  const out = [];
  let cur = from;
  for (const [s, e] of busy) {
    if (s > cur && s - cur >= 30) out.push([cur, Math.min(s, we)]);
    cur = Math.max(cur, e);
    if (cur >= we) break;
  }
  if (we - cur >= 30) out.push([cur, we]);
  return out.filter(([a, b]) => b - a >= 30);
}
function eventsOn(date) {
  return [...S.cols.events, ...S.external.map((e) => ({ ...e, ext: true }))].filter((e) => e.date === date)
    .sort((a, b) => (a.allDay ? -1 : 0) - (b.allDay ? -1 : 0) || a.start.localeCompare(b.start));
}
function evClass(e) { return e.busy ? "k-busy" : e.ext ? "k-ext" : "k-" + (e.kind || "in"); }
function agenda(date) {
  const evs = eventsOn(date);
  const free = freeWindows(date, evs);
  const rows = [
    ...evs.map((e) => ({ t: e.allDay ? -1 : toMin(e.start), html: `<div class="ag"><span class="tm">${e.allDay ? "день" : e.start}</span><button class="ev ${evClass(e)}" ${e.busy || e.ext ? (e.ext ? `data-act="extinfo" data-id="${esc(e.id)}"` : "disabled") : `data-act="event" data-id="${e.id}"`}><b>${esc(e.title)}</b><span>${e.allDay ? "весь день" : e.start + "–" + e.end}${e.place ? " · " + esc(e.place) : ""}${e.ext ? " · " + esc(e.sourceName || "внешний календарь") : ""}</span></button></div>` })),
    ...free.map(([a, b]) => ({ t: a, html: `<div class="ag"><span class="tm">${fromMin(a)}</span><button class="ev k-free" data-act="slot" data-date="${date}" data-min="${a}" data-end="${b}">Свободно · ${durText(b - a)}</button></div>` })),
  ].sort((a, b) => a.t - b.t);
  return rows.length ? `<div class="agenda">${rows.map((r) => r.html).join("")}</div>` : `<div class="empty">Встреч нет</div>`;
}
function vHome() {
  const t = today();
  const mgr = isMgr();
  const scopeAll = mgr && S.ui.homeScope !== "mine";
  const scope = S.cols.tasks.filter((x) => (scopeAll ? true : x.assignee === S.me.login || x.creator === S.me.login));
  const open = scope.filter((x) => x.status !== "done");
  const dueToday = open.filter((x) => x.due === t).length;
  const late = open.filter((x) => x.due && x.due < t).length;
  const meet = S.cols.events.filter((e) => e.date === t && !e.busy).length + (mgr ? S.external.filter((e) => e.date === t).length : 0);
  const waiting = S.cols.tasks.filter((x) => x.status === "ceo").length;
  const newReq = S.cols.requests.filter((r) => r.status === "new");
  const h = +now().time.slice(0, 2);
  const hello = h < 5 ? "Доброй ночи" : h < 12 ? "Доброе утро" : h < 18 ? "Добрый день" : "Добрый вечер";
  const view = S.ui.taskView === "people" && !mgr ? "board" : S.ui.taskView;
  const recentDone = scope.filter((x) => x.status === "done" && x.doneAt && Date.now() - x.doneAt < 3 * 864e5);
  return `<header class="head"><div><div class="mute">${esc(DOW_FULL[dowOf(t) - 1])}, ${+t.slice(8, 10)} ${MONTHS[+t.slice(5, 7) - 1]}</div>
      <h1>${hello}, ${esc(S.me.name.split(" ")[0])}!</h1></div>
      <div class="row noprint"><button class="btn" data-act="${mgr ? "newEvent" : "newRequest"}">${ic("plus")} ${mgr ? "Встреча" : "Запросить встречу"}</button><button class="btn pri" data-act="newTask">${ic("plus")} Новая задача</button></div></header>
    ${quickBar()}
    <section class="stats" aria-label="Сводка">
      <a class="stat" href="#/tasks"><div class="l">${scopeAll ? "Задач на сегодня" : "Мои задачи на сегодня"}</div><div class="v">${dueToday}</div></a>
      <a class="stat" href="#/tasks"><div class="l">Просрочено</div><div class="v" style="color:${late ? "var(--red)" : "inherit"}">${late}</div></a>
      <a class="stat" href="#/calendar"><div class="l">${mgr ? "Встреч сегодня" : "Мои встречи сегодня"}</div><div class="v">${meet}</div></a>
      ${mgr ? `<a class="stat" href="#/tasks"><div class="l">Ждут решения CEO</div><div class="v">${waiting}</div></a>`
        : `<a class="stat" href="#/tasks"><div class="l">Мои открытые задачи</div><div class="v">${open.length}</div></a>`}
    </section>
    <div class="cols">
      <section class="main" aria-label="Задачи">
        <div class="row sp"><h2>Задачи</h2><div class="row">
          ${mgr ? `<div class="seg" role="group" aria-label="Чьи задачи"><button class="${scopeAll ? "on" : ""}" data-act="homeScope" data-v="all">Все</button><button class="${!scopeAll ? "on" : ""}" data-act="homeScope" data-v="mine">Мои</button></div>` : ""}
          <div class="seg" role="group" aria-label="Вид">${[["board", "Доска"], ["list", "Список"], ...(mgr ? [["people", "По сотрудникам"]] : [])].map(([k, l]) => `<button class="${view === k ? "on" : ""}" data-act="taskView" data-v="${k}">${l}</button>`).join("")}</div></div></div>
        ${taskViews(view === "board" ? open : [...open, ...recentDone], view, { compact: true })}
      </section>
      <aside class="aside">
        <div class="card"><div class="row sp" style="margin-bottom:12px"><h2>${mgr ? "Расписание CEO" : "Мой день"}</h2><a href="#/calendar" class="small" style="font-weight:500;text-decoration:none">Вся неделя →</a></div>${agenda(t)}</div>
        ${mgr && newReq.length ? `<div class="card"><h2 style="margin-bottom:10px">Запросы на встречу</h2>${newReq.slice(0, 4).map(reqMini).join("")}${newReq.length > 4 ? `<a href="#/requests" class="small">Все запросы (${newReq.length}) →</a>` : ""}</div>` : ""}
        ${agendaTomorrow(t)}
      </aside>
    </div>`;
}
function agendaTomorrow(t) {
  const d = addDays(t, dowOf(t) === 5 ? 3 : 1);
  const evs = eventsOn(d).filter((e) => !e.busy);
  if (!evs.length) return "";
  return `<div class="card"><h2 style="margin-bottom:10px">${dowOf(t) === 5 ? "В понедельник" : "Завтра"}</h2><div class="list">${evs.map((e) => `<div class="li small"><b style="width:44px">${e.allDay ? "день" : e.start}</b><span class="grow">${esc(e.title)}</span></div>`).join("")}</div></div>`;
}
after.home = () => { bindBoard(); bindQuick(); };
function bindQuick() {
  const q = $("#quick");
  if (!q) return;
  q.addEventListener("input", () => { quickForce = null; quickPreview(); });
  q.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); quickAdd(); } });
}

// ---------- Страница задач ----------
function vTasks() {
  const mgr = isMgr();
  const { who, prio, q, showDone } = S.ui;
  const view = S.ui.taskView === "people" && !mgr ? "board" : S.ui.taskView;
  let list = S.cols.tasks.slice();
  if (who === "_me") list = list.filter((t) => t.assignee === S.me.login);
  else if (who === "_byme") list = list.filter((t) => t.creator === S.me.login);
  else if (who) list = list.filter((t) => t.assignee === who);
  if (prio) list = list.filter((t) => t.prio === prio);
  if (q) { const s = q.toLowerCase(); list = list.filter((t) => (t.title + " " + t.desc + " " + (t.tags || []).join(" ") + " " + uname(t.assignee)).toLowerCase().includes(s)); }
  if (!showDone) list = list.filter((t) => t.status !== "done" || (t.doneAt && Date.now() - t.doneAt < 7 * 864e5));
  const late = list.filter(isLate).length;
  return `<header class="head"><div><h1>Задачи</h1><div class="mute">${list.filter((t) => t.status !== "done").length} открытых${late ? ` · <span class="late">${late} ${plural(late, "просрочена", "просрочены", "просрочено")}</span>` : ""}</div></div>
      <div class="row noprint"><button class="btn pri" data-act="newTask">${ic("plus")} Новая задача</button></div></header>
    ${quickBar()}
    <div class="row noprint">
      <input class="inp" style="max-width:260px" id="tq" placeholder="Поиск" aria-label="Поиск задач" value="${esc(q)}">
      <select class="inp" style="max-width:220px" id="twho" aria-label="Ответственный">
        <option value="">Все задачи</option><option value="_me" ${who === "_me" ? "selected" : ""}>Мои</option><option value="_byme" ${who === "_byme" ? "selected" : ""}>Поручил я</option>
        ${mgr ? activeUsers().map((u) => `<option value="${esc(u.login)}" ${who === u.login ? "selected" : ""}>${esc(u.name)}</option>`).join("") : ""}
      </select>
      <select class="inp" style="max-width:160px" id="tprio" aria-label="Приоритет"><option value="">Любой приоритет</option>${Object.entries(PRIO).map(([k, v]) => `<option value="${k}" ${prio === k ? "selected" : ""}>${v}</option>`).join("")}</select>
      <label class="chk"><input type="checkbox" id="tdone" ${showDone ? "checked" : ""}> Все выполненные</label>
      <div class="seg" style="margin-left:auto" role="group" aria-label="Вид">${[["board", "Доска"], ["list", "Список"], ...(mgr ? [["people", "По сотрудникам"]] : [])].map(([k, l]) => `<button class="${view === k ? "on" : ""}" data-act="taskView" data-v="${k}">${l}</button>`).join("")}</div>
    </div>
    ${taskViews(list, view)}
    <div class="mute small noprint">Карточки можно перетаскивать между колонками.</div>`;
}
after.tasks = () => {
  bindBoard(); bindQuick();
  const tq = $("#tq");
  let timer;
  tq.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(() => { S.ui.q = tq.value; render(); const n = $("#tq"); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 250); });
  $("#twho").onchange = (e) => { S.ui.who = e.target.value; render(); };
  $("#tprio").onchange = (e) => { S.ui.prio = e.target.value; render(); };
  $("#tdone").onchange = (e) => { S.ui.showDone = e.target.checked; saveUi(); render(); };
};

// ---------- Модальные окна ----------
let modalClose = null;
function openModal(html, { wide = false, onClose } = {}) {
  closeModal();
  const ov = document.createElement("div");
  ov.className = "ov";
  ov.innerHTML = `<div class="modal ${wide ? "wide" : ""}" role="dialog" aria-modal="true">${html}</div>`;
  ov.addEventListener("mousedown", (e) => { if (e.target === ov) closeModal(); });
  document.body.append(ov);
  document.body.style.overflow = "hidden";
  modalClose = onClose || null;
  setTimeout(() => ov.querySelector("[autofocus], input:not([type=checkbox]):not([disabled]), textarea, select")?.focus(), 30);
  return ov.firstElementChild;
}
function closeModal() {
  const ov = $(".ov");
  if (!ov) return;
  ov.remove();
  document.body.style.overflow = "";
  const cb = modalClose; modalClose = null;
  cb?.();
  if (S.pending) render();
}
const mhead = (title) => `<div class="mh"><h2>${title}</h2><button class="btn ghost ibtn" data-act="close" aria-label="Закрыть">${ic("x")}</button></div>`;
function peoplePick(name, selected = [], { disabled = false, exclude = [] } = {}) {
  const list = activeUsers().filter((u) => !exclude.includes(u.login));
  return `<div class="people-pick">${list.map((u) => `<label>${ava(u.login)}<input type="checkbox" name="${name}" value="${esc(u.login)}" ${selected.includes(u.login) ? "checked" : ""} ${disabled ? "disabled" : ""}>${esc(u.name)}</label>`).join("")}</div>`;
}
const userOptions = (sel, { empty = "" } = {}) => (empty ? `<option value="">${esc(empty)}</option>` : "") + activeUsers().map((u) => `<option value="${esc(u.login)}" ${sel === u.login ? "selected" : ""}>${esc(u.name)}${u.login === S.me.login ? " (я)" : ""}</option>`).join("");
const val = (m, n) => m.querySelector(`[name="${n}"]`)?.value ?? "";
const checked = (m, n) => $$(`[name="${n}"]:checked`, m).map((x) => x.value);

// ---------- Задача ----------
function openTask(id, preset = {}) {
  const t = id ? S.cols.tasks.find((x) => x.id === id) : { title: "", desc: "", assignee: S.me.login, due: "", dueTime: "", prio: "low", status: "todo", tags: [], watchers: [], comments: [], ...preset };
  if (!t) { toast("Задача не найдена", true); return; }
  const full = canEditTask(t), st = canMoveTask(t);
  const dis = full ? "" : "disabled";
  const prot = t.protocolId && S.cols.protocols.find((p) => p.id === t.protocolId);
  const m = openModal(`${mhead(id ? "Задача" : "Новая задача")}
    <label class="f">Что сделать<input class="inp" name="title" value="${esc(t.title)}" ${dis} maxlength="300" ${full ? "autofocus" : ""}></label>
    <div class="grid2">
      <label class="f">Ответственный<select class="inp" name="assignee" ${dis}>${userOptions(t.assignee, { empty: "Не назначен" })}</select></label>
      <label class="f">Статус<select class="inp" name="status" ${st ? "" : "disabled"}>${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${t.status === k ? "selected" : ""}>${v}</option>`).join("")}</select></label>
    </div>
    <div class="grid3">
      <label class="f">Срок<input class="inp" type="date" name="due" value="${esc(t.due)}" ${dis}></label>
      <label class="f">Время (необязательно)<input class="inp" type="time" name="dueTime" value="${esc(t.dueTime)}" ${dis}></label>
      <label class="f">Приоритет<select class="inp" name="prio" ${dis}>${Object.entries(PRIO).map(([k, v]) => `<option value="${k}" ${t.prio === k ? "selected" : ""}>${v}</option>`).join("")}</select></label>
    </div>
    <label class="f">Подробности<textarea class="inp" name="desc" ${st ? "" : "disabled"} maxlength="5000">${esc(t.desc)}</textarea></label>
    <label class="f">Теги через запятую<input class="inp" name="tags" value="${esc((t.tags || []).join(", "))}" ${dis} placeholder="договор, совет директоров"></label>
    ${full ? `<details><summary class="small mute" style="cursor:pointer;padding:6px 0">Наблюдатели — тоже видят задачу и получают комментарии</summary>${peoplePick("watchers", t.watchers || [])}</details>` : ""}
    ${id ? `<div class="mute small">Поставил(а): ${esc(uname(t.creator))} · ${new Date(t.created).toLocaleDateString("ru-RU")}${prot ? ` · из протокола <a href="#/protocols/${prot.id}" data-act="close">«${esc(prot.title)}»</a>` : ""}</div>` : ""}
    ${id ? `<div><h3 style="margin-bottom:8px">Комментарии</h3><div class="comments">${(t.comments || []).map((c) => `<div class="cmt">${ava(c.by)}<div class="b"><div class="small mute">${esc(uname(c.by))} · ${new Date(c.at).toLocaleString("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</div>${esc(c.text)}</div></div>`).join("") || '<div class="mute small">Пока нет</div>'}</div>
      <div class="row" style="margin-top:10px;flex-wrap:nowrap"><input class="inp" name="comment" placeholder="Написать комментарий…" maxlength="2000"><button class="btn" data-act="taskComment" data-id="${id}">Отправить</button></div></div>` : ""}
    <div class="foot">${id && (isMgr() || t.creator === S.me.login) ? `<button class="btn danger left" data-act="taskDelete" data-id="${id}">Удалить</button>` : ""}
      <button class="btn" data-act="close">Отмена</button>${full || st ? `<button class="btn pri" data-act="taskSave" data-id="${id || ""}">Сохранить</button>` : ""}</div>`);
  m.querySelector('[name="comment"]')?.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); m.querySelector('[data-act="taskComment"]').click(); } });
}
async function taskSave(btn) {
  const m = btn.closest(".modal");
  const id = btn.dataset.id;
  const t = id ? S.cols.tasks.find((x) => x.id === id) : {};
  const data = {};
  if (canEditTask(t)) {
    Object.assign(data, {
      title: val(m, "title").trim(), assignee: val(m, "assignee"), due: val(m, "due"), dueTime: val(m, "dueTime"), prio: val(m, "prio"),
      tags: val(m, "tags").split(",").map((x) => x.trim().replace(/^#/, "")).filter(Boolean), watchers: checked(m, "watchers"),
    });
    if (!data.title) { toast("Напишите, что нужно сделать.", true); return; }
  }
  data.status = val(m, "status"); data.desc = val(m, "desc");
  if (id) for (const k of Object.keys(data)) if (JSON.stringify(data[k]) === JSON.stringify(t[k] ?? (Array.isArray(data[k]) ? [] : ""))) delete data[k];
  btn.disabled = true;
  try {
    if (!id || Object.keys(data).length) await saveItem("tasks", id || null, data);
    closeModal(); S.keepScroll = true; render(); toast("Сохранено");
  } catch (e) { toast(e.message, true); btn.disabled = false; }
}

// ---------- Встреча ----------
function conflicts(date, start, end, exceptId) {
  if (!date || !start || !end) return [];
  const a = toMin(start), b = toMin(end);
  return eventsOn(date).filter((e) => e.id !== exceptId && !e.allDay && toMin(e.start) < b && toMin(e.end) > a);
}
function openEvent(id, preset = {}) {
  const e = id ? S.cols.events.find((x) => x.id === id) : { title: "", date: today(), start: "10:00", end: "11:00", allDay: false, kind: "in", place: "", participants: [], notes: "", private: false, remind: 15, ...preset };
  if (!e) { toast("Встреча не найдена", true); return; }
  if (preset.start && !preset.end) e.end = fromMin(toMin(preset.start) + 60);
  const edit = isMgr();
  const dis = edit ? "" : "disabled";
  const prot = id && S.cols.protocols.find((p) => p.eventId === id);
  const req = e.requestId && S.cols.requests.find((r) => r.id === e.requestId);
  const m = openModal(`${mhead(id ? (edit ? "Встреча" : esc(e.title)) : "Новая встреча")}
    <label class="f">Название<input class="inp" name="title" value="${esc(e.title)}" ${dis} maxlength="300" autofocus></label>
    <div class="grid3">
      <label class="f">Дата<input class="inp" type="date" name="date" value="${esc(e.date)}" ${dis}></label>
      <label class="f">Начало<input class="inp" type="time" name="start" value="${esc(e.start)}" ${dis} ${e.allDay ? "disabled" : ""} step="300"></label>
      <label class="f">Конец<input class="inp" type="time" name="end" value="${esc(e.end)}" ${dis} ${e.allDay ? "disabled" : ""} step="300"></label>
    </div>
    <div class="row"><label class="chk"><input type="checkbox" name="allDay" ${e.allDay ? "checked" : ""} ${dis}> Весь день</label>
      ${edit ? `<label class="chk"><input type="checkbox" name="private" ${e.private ? "checked" : ""}> Скрыть от сотрудников (будет видно «Занято»)</label>` : ""}</div>
    <div id="conf"></div>
    <div class="grid2">
      <label class="f">Тип<select class="inp" name="kind" ${dis}>${Object.entries(KIND).map(([k, v]) => `<option value="${k}" ${e.kind === k ? "selected" : ""}>${v}</option>`).join("")}</select></label>
      <label class="f">Место или ссылка<input class="inp" name="place" value="${esc(e.place)}" ${dis} placeholder="Переговорная 1, Zoom…"></label>
    </div>
    <div class="f" style="display:flex;flex-direction:column;gap:6px"><span class="small mute" style="font-weight:500">Участники — получат приглашение и напоминание</span>${peoplePick("participants", e.participants || [], { disabled: !edit })}</div>
    <div class="grid2">
      <label class="f">Напомнить<select class="inp" name="remind" ${dis}>${[[0, "Не напоминать"], [5, "За 5 минут"], [10, "За 10 минут"], [15, "За 15 минут"], [30, "За 30 минут"], [60, "За час"], [120, "За 2 часа"], [1440, "За день"]].map(([k, v]) => `<option value="${k}" ${+e.remind === k ? "selected" : ""}>${v}</option>`).join("")}</select></label>
      <div></div>
    </div>
    <label class="f">Заметки, повестка<textarea class="inp" name="notes" ${dis} maxlength="5000">${esc(e.notes)}</textarea></label>
    ${req ? `<div class="mute small">Назначена по запросу: ${esc(uname(req.from))}</div>` : ""}
    <div class="foot">${id && edit ? `<button class="btn danger left" data-act="eventDelete" data-id="${id}">Удалить</button>` : ""}
      ${id ? (prot ? `<a class="btn" href="#/protocols/${prot.id}" data-act="close">Протокол встречи</a>` : `<button class="btn" data-act="protFromEvent" data-id="${id}">Записать протокол</button>`) : ""}
      ${edit ? `<button class="btn" data-act="close">Отмена</button><button class="btn pri" data-act="eventSave" data-id="${id || ""}">Сохранить</button>` : `<button class="btn" data-act="close">Закрыть</button>`}</div>`);
  const upd = () => {
    const ad = m.querySelector('[name="allDay"]').checked;
    if (edit) { m.querySelector('[name="start"]').disabled = ad; m.querySelector('[name="end"]').disabled = ad; }
    const c = ad ? [] : conflicts(val(m, "date"), val(m, "start"), val(m, "end"), id);
    $("#conf", m).innerHTML = c.length ? `<div class="warn">Пересекается: ${c.map((x) => `${esc(x.title)} (${x.start}–${x.end})`).join(", ")}</div>` : "";
  };
  if (edit) {
    let lastStart = val(m, "start");
    m.querySelector('[name="start"]').addEventListener("change", (ev) => {
      // Сдвигаем конец вместе с началом, сохраняя длительность
      const d = toMin(val(m, "end")) - toMin(lastStart);
      if (d > 0 && ev.target.value) m.querySelector('[name="end"]').value = fromMin(toMin(ev.target.value) + d);
      lastStart = ev.target.value; upd();
    });
    for (const n of ["date", "end", "allDay"]) m.querySelector(`[name="${n}"]`).addEventListener("change", upd);
  }
  upd();
}
async function eventSave(btn) {
  const m = btn.closest(".modal");
  const id = btn.dataset.id;
  const allDay = m.querySelector('[name="allDay"]').checked;
  const data = {
    title: val(m, "title").trim(), date: val(m, "date"), start: allDay ? "00:00" : val(m, "start"), end: allDay ? "23:59" : val(m, "end"), allDay,
    kind: val(m, "kind"), place: val(m, "place"), participants: checked(m, "participants"), notes: val(m, "notes"),
    private: !!m.querySelector('[name="private"]')?.checked, remind: +val(m, "remind"),
  };
  btn.disabled = true;
  try {
    await saveItem("events", id || null, data);
    closeModal(); S.calDate = data.date; S.keepScroll = true; render(); toast("Встреча сохранена");
  } catch (e) { toast(e.message, true); btn.disabled = false; }
}

// ---------- Запросы на встречу ----------
function openRequest(preset = {}) {
  const DURS = [15, 30, 45, 60, 90, 120];
  const pd = DURS.filter((d) => d <= (preset.duration || 30)).pop() || 30;
  const opts = (preset.options || []).concat([{}, {}, {}]).slice(0, 3);
  openModal(`${mhead("Запрос на встречу с директором")}
    <div class="info">Предложите удобное время — ассистент подтвердит или предложит другое. Ответ придёт в Telegram или на почту.</div>
    <label class="f">Тема<input class="inp" name="title" value="${esc(preset.title || "")}" maxlength="300" autofocus placeholder="Например: согласовать договор с поставщиком"></label>
    <label class="f">Сколько нужно времени<select class="inp" name="duration">${DURS.map((d) => `<option value="${d}" ${pd === d ? "selected" : ""}>${durText(d)}</option>`).join("")}</select></label>
    <div class="f" style="display:flex;flex-direction:column;gap:8px"><span class="small mute" style="font-weight:500">Удобные варианты (до трёх)</span>
      ${opts.map((o, i) => `<div class="grid2"><input class="inp" type="date" name="od${i}" value="${esc(o.date || "")}" aria-label="Дата, вариант ${i + 1}"><input class="inp" type="time" name="ot${i}" value="${esc(o.start || "")}" aria-label="Время, вариант ${i + 1}" step="300"></div>`).join("")}</div>
    <details><summary class="small mute" style="cursor:pointer;padding:6px 0">Кого ещё позвать</summary>${peoplePick("participants", preset.participants || [], { exclude: [S.me.login] })}</details>
    <label class="f">Комментарий<textarea class="inp" name="note" maxlength="2000" placeholder="Что нужно обсудить, какие документы подготовить">${esc(preset.note || "")}</textarea></label>
    <div class="foot"><button class="btn" data-act="close">Отмена</button><button class="btn pri" data-act="requestSave">Отправить запрос</button></div>`);
}
async function requestSave(btn) {
  const m = btn.closest(".modal");
  const options = [0, 1, 2].map((i) => ({ date: val(m, "od" + i), start: val(m, "ot" + i) })).filter((o) => o.date);
  const data = { title: val(m, "title").trim(), duration: +val(m, "duration"), options, note: val(m, "note"), participants: checked(m, "participants") };
  if (!data.title) { toast("Напишите тему встречи.", true); return; }
  btn.disabled = true;
  try { await saveItem("requests", null, data); closeModal(); render(); toast("Запрос отправлен ассистенту"); }
  catch (e) { toast(e.message, true); btn.disabled = false; }
}
function reqMini(r) {
  return `<div class="list"><div class="li" style="flex-direction:column;align-items:stretch;gap:8px">
    <div><b>${esc(uname(r.from))}</b> · ${esc(r.title)} <span class="mute">(${durText(r.duration)})</span></div>
    ${r.options?.length ? `<div class="small mute">Удобно: ${r.options.map((o) => esc(dShort(o.date)) + (o.start ? " " + o.start : "")).join("; ")}</div>` : ""}
    <div class="row"><button class="btn pri sm" data-act="reqAccept" data-id="${r.id}">Назначить</button><button class="btn sm" data-act="reqDecline" data-id="${r.id}">Отклонить</button></div></div></div>`;
}
function openAccept(id) {
  const r = S.cols.requests.find((x) => x.id === id);
  if (!r) return;
  const nextSlot = findSlots(r.duration, 1)[0];
  const choices = [...(r.options || []).filter((o) => o.date && o.start), ...(nextSlot ? [{ date: nextSlot.date, start: fromMin(nextSlot.start), auto: true }] : [])];
  const m = openModal(`${mhead("Назначить встречу")}
    <div><b>${esc(r.title)}</b><div class="mute small">${esc(uname(r.from))} · ${durText(r.duration)}${r.participants?.length ? " · ещё: " + r.participants.map(uname).map(esc).join(", ") : ""}</div>${r.note ? `<div class="small" style="margin-top:6px;white-space:pre-wrap">${esc(r.note)}</div>` : ""}</div>
    <div class="f" style="display:flex;flex-direction:column;gap:6px"><span class="small mute" style="font-weight:500">Когда</span>
      ${choices.map((o, i) => { const c = conflicts(o.date, o.start, fromMin(toMin(o.start) + r.duration)); return `<label class="chk"><input type="radio" name="pick" value="${i}" ${i === 0 ? "checked" : ""}> ${esc(dLong(o.date))}, ${o.start}–${fromMin(toMin(o.start) + r.duration)} ${o.auto ? '<span class="pill s-done">ближайшее свободное</span>' : c.length ? `<span class="pill p-high">занято: ${esc(c[0].title)}</span>` : '<span class="pill s-done">свободно</span>'}</label>`; }).join("")}
      <label class="chk"><input type="radio" name="pick" value="custom" ${choices.length ? "" : "checked"}> Другое время</label>
      <div class="grid2"><input class="inp" type="date" name="cd" value="${today()}" aria-label="Дата"><input class="inp" type="time" name="ct" value="${S.settings.workStart || "10:00"}" step="300" aria-label="Время"></div>
    </div>
    <label class="f">Ответ сотруднику (необязательно)<input class="inp" name="reply" maxlength="1000" placeholder="Возьмите с собой договор"></label>
    <div class="foot"><button class="btn" data-act="close">Отмена</button><button class="btn pri" data-act="reqAcceptGo" data-id="${id}">Назначить</button></div>`);
  m._choices = choices;
  for (const n of ["cd", "ct"]) m.querySelector(`[name="${n}"]`).addEventListener("focus", () => { m.querySelector('[name="pick"][value="custom"]').checked = true; });
}
async function reqAcceptGo(btn) {
  const m = btn.closest(".modal");
  const pick = m.querySelector('[name="pick"]:checked')?.value;
  const o = pick === "custom" || pick == null ? { date: val(m, "cd"), start: val(m, "ct") } : m._choices[+pick];
  if (!o?.date || !o?.start) { toast("Выберите дату и время.", true); return; }
  btn.disabled = true;
  try {
    const d = await api(`items/requests/${btn.dataset.id}/accept`, { method: "POST", body: { date: o.date, start: o.start, reply: val(m, "reply") } });
    upsert("requests", d.item); if (d.event) upsert("events", d.event);
    closeModal(); render(); toast("Встреча назначена, сотрудник получит уведомление");
  } catch (e) { toast(e.message, true); btn.disabled = false; }
}
function openDecline(id) {
  openModal(`${mhead("Отклонить запрос")}
    <label class="f">Причина или предложение (сотрудник увидит)<textarea class="inp" name="reply" maxlength="1000" autofocus placeholder="На этой неделе нет окон. Давайте решим вопрос с финдиректором."></textarea></label>
    <div class="foot"><button class="btn" data-act="close">Отмена</button><button class="btn danger" data-act="reqDeclineGo" data-id="${id}">Отклонить</button></div>`);
}
function vRequests() {
  const mgr = isMgr();
  const list = S.cols.requests.slice().sort((a, b) => (a.status === "new" ? 0 : 1) - (b.status === "new" ? 0 : 1) || b.created - a.created);
  const fresh = list.filter((r) => r.status === "new");
  const old = list.filter((r) => r.status !== "new").slice(0, 50);
  const row = (r) => `<div class="card tight" style="display:flex;flex-direction:column;gap:8px">
    <div class="row sp"><div><b>${esc(r.title)}</b> <span class="mute">· ${durText(r.duration)}</span></div><span class="pill ${r.status === "new" ? "s-ceo" : r.status === "accepted" ? "s-done" : "s-todo"}">${REQ_STATUS[r.status] || r.status}</span></div>
    <div class="small mute">${mgr ? "От: " + esc(uname(r.from)) + " · " : ""}${new Date(r.created).toLocaleDateString("ru-RU", { day: "numeric", month: "long" })}${r.options?.length ? " · удобно: " + r.options.map((o) => esc(dShort(o.date)) + (o.start ? " " + o.start : "")).join("; ") : ""}</div>
    ${r.note ? `<div class="small" style="white-space:pre-wrap">${esc(r.note)}</div>` : ""}
    ${r.status === "accepted" && r.eventId ? (() => { const e = S.cols.events.find((x) => x.id === r.eventId); return e ? `<div class="small"><b>Назначено:</b> ${esc(dLong(e.date))}, ${e.start}–${e.end}</div>` : ""; })() : ""}
    ${r.reply ? `<div class="small"><b>Ответ:</b> ${esc(r.reply)}</div>` : ""}
    <div class="row">${mgr && r.status === "new" ? `<button class="btn pri sm" data-act="reqAccept" data-id="${r.id}">Назначить</button><button class="btn sm" data-act="reqDecline" data-id="${r.id}">Отклонить</button>` : ""}
      ${!mgr && r.status === "new" ? `<button class="btn sm" data-act="reqCancel" data-id="${r.id}">Отменить запрос</button>` : ""}</div></div>`;
  return `<header class="head"><div><h1>Запросы на встречу</h1><div class="mute">${mgr ? "Сотрудники просят время у директора — назначьте или отклоните." : "Попросите время у директора — ассистент подтвердит."}</div></div>
    <div class="row"><button class="btn pri" data-act="newRequest">${ic("plus")} Запросить встречу</button></div></header>
    <h2>Ждут ответа (${fresh.length})</h2>
    ${fresh.map(row).join("") || `<div class="card empty">Новых запросов нет</div>`}
    ${old.length ? `<h2>История</h2>${old.map(row).join("")}` : ""}`;
}

// ---------- Календарь ----------
function findSlots(duration, count = 8) {
  const out = [];
  let d = today();
  for (let i = 0; i < 21 && out.length < count; i++, d = addDays(d, 1)) {
    if (dowOf(d) > 5) continue;
    for (const [a, b] of freeWindows(d, eventsOn(d))) {
      if (b - a >= duration) { out.push({ date: d, start: a, end: b }); if (out.length >= count) break; }
    }
  }
  return out;
}
function layoutDay(evs) {
  // Раскладка пересекающихся встреч по колонкам
  const items = evs.filter((e) => !e.allDay).map((e) => ({ e, s: toMin(e.start), f: Math.max(toMin(e.end), toMin(e.start) + 15) })).sort((a, b) => a.s - b.s || b.f - a.f);
  const groups = [];
  let g = null, gEnd = -1;
  for (const it of items) {
    if (!g || it.s >= gEnd) { g = []; groups.push(g); gEnd = -1; }
    g.push(it); gEnd = Math.max(gEnd, it.f);
  }
  for (const grp of groups) {
    const colsEnd = [];
    for (const it of grp) {
      let c = colsEnd.findIndex((end) => end <= it.s);
      if (c < 0) { c = colsEnd.length; colsEnd.push(0); }
      colsEnd[c] = it.f; it.col = c;
    }
    for (const it of grp) it.n = colsEnd.length;
  }
  return items;
}
function vCalendar() {
  const mgr = isMgr();
  const t = today();
  const anchor = S.calDate || t;
  const view = S.ui.calView;
  let title, body;
  if (view === "month") {
    const first = anchor.slice(0, 8) + "01";
    title = `${MONTHS_N[+anchor.slice(5, 7) - 1]} ${anchor.slice(0, 4)}`;
    const start = weekStart(first);
    const cells = [];
    for (let i = 0; i < 42; i++) {
      const d = addDays(start, i);
      if (i >= 35 && d.slice(0, 7) !== anchor.slice(0, 7)) break;
      const evs = eventsOn(d);
      cells.push(`<div class="mday ${d.slice(0, 7) !== anchor.slice(0, 7) ? "out" : ""} ${d === t ? "today" : ""}" data-act="gotoDay" data-date="${d}" role="button" tabindex="0" aria-label="${esc(dLong(d))}, встреч: ${evs.length}">
        <span class="n">${+d.slice(8, 10)}</span>
        ${evs.slice(0, 3).map((e) => `<span class="chip ${evClass(e)}">${e.allDay ? "" : e.start + " "}${esc(e.title)}</span>`).join("")}
        ${evs.length > 3 ? `<span class="small mute" style="padding-left:4px">ещё ${evs.length - 3}</span>` : ""}</div>`);
    }
    body = `<div class="month">${DOW.map((d) => `<div class="mh">${d}</div>`).join("")}${cells.join("")}</div>`;
  } else {
    let days;
    if (view === "day") days = [anchor];
    else {
      const ws = weekStart(anchor);
      days = [0, 1, 2, 3, 4, 5, 6].map((i) => addDays(ws, i));
      const wk = days.slice(5).some((d) => eventsOn(d).length);
      if (!wk && !S.ui.weekend) days = days.slice(0, 5);
    }
    title = view === "day" ? `${DOW_FULL[dowOf(anchor) - 1]}, ${+anchor.slice(8, 10)} ${MONTHS[+anchor.slice(5, 7) - 1]}`
      : `${+days[0].slice(8, 10)} ${days[0].slice(5, 7) !== days[days.length - 1].slice(5, 7) ? MONTHS[+days[0].slice(5, 7) - 1] : ""} – ${+days[days.length - 1].slice(8, 10)} ${MONTHS[+days[days.length - 1].slice(5, 7) - 1]} ${days[0].slice(0, 4)}`;
    const H0 = Math.min(7, Math.floor(toMin(S.settings.workStart || "09:00") / 60) - 1), H1 = Math.max(21, Math.ceil(toMin(S.settings.workEnd || "19:00") / 60) + 1);
    const HH = 52, ppm = HH / 60;
    const tpl = `56px repeat(${days.length}, minmax(0,1fr))`;
    const nowP = now();
    const hasAllDay = days.some((d) => eventsOn(d).some((e) => e.allDay));
    body = `<div class="cal" id="calScroll"><div class="cal-in" style="--hh:${HH}px;${view === "day" ? "min-width:0" : ""}">
      <div class="cal-head" style="grid-template-columns:${tpl}"><div style="border:0"></div>${days.map((d) => `<div class="${d === t ? "today" : ""}"><div class="dw">${DOW[dowOf(d) - 1]}</div><div class="dn">${+d.slice(8, 10)}</div></div>`).join("")}</div>
      ${hasAllDay ? `<div class="cal-allday" style="grid-template-columns:${tpl}"><div class="small mute" style="border:0;padding:4px 6px">весь день</div>${days.map((d) => `<div>${eventsOn(d).filter((e) => e.allDay).map((e) => `<button class="chip ${evClass(e)}" ${e.busy ? "disabled" : e.ext ? `data-act="extinfo" data-id="${esc(e.id)}"` : `data-act="event" data-id="${e.id}"`}>${esc(e.title)}</button>`).join("")}</div>`).join("")}</div>` : ""}
      <div class="cal-body" style="grid-template-columns:${tpl}">
        <div class="hrs">${Array.from({ length: H1 - H0 }, (_, i) => `<div style="height:${HH}px">${i ? pad(H0 + i) + ":00" : ""}</div>`).join("")}</div>
        ${days.map((d) => {
          const items = layoutDay(eventsOn(d));
          const slots = Array.from({ length: (H1 - H0) * 2 }, (_, i) => `<button class="slot" style="top:${i * HH / 2}px;height:${HH / 2}px" data-act="slot" data-date="${d}" data-min="${H0 * 60 + i * 30}" aria-label="${esc(dLong(d))}, ${fromMin(H0 * 60 + i * 30)}" tabindex="-1"></button>`).join("");
          const evs = items.map(({ e, s, f, col, n }) => {
            const top = Math.max(0, (s - H0 * 60) * ppm), h = Math.max(18, (f - s) * ppm - 2);
            const w = 100 / n;
            const short = h < 34;
            return `<button class="cev ${evClass(e)}" style="top:${top}px;height:${h}px;left:calc(${col * w}% + 2px);width:calc(${w}% - 4px)" ${e.busy ? 'disabled aria-label="Занято"' : e.ext ? `data-act="extinfo" data-id="${esc(e.id)}"` : `data-act="event" data-id="${e.id}"`}>
              <b>${esc(e.title)}</b>${short ? "" : `<span>${e.start}–${e.end}${e.place ? " · " + esc(e.place) : ""}</span>`}</button>`;
          }).join("");
          const nl = d === nowP.date && nowP.min >= H0 * 60 && nowP.min <= H1 * 60 ? `<div class="nowline" style="top:${(nowP.min - H0 * 60) * ppm}px"></div>` : "";
          return `<div class="dcol ${d === t ? "today" : ""}" style="height:${(H1 - H0) * HH}px">${slots}${evs}${nl}</div>`;
        }).join("")}
      </div></div></div>`;
    S._calH0 = H0; S._calHH = HH;
  }
  const newReq = S.cols.requests.filter((r) => r.status === "new");
  const slots = findSlots(S.slotDur, 6);
  return `<header class="head"><div class="row"><h1>${mgr ? "Расписание CEO" : "Расписание"}</h1></div>
      <div class="row noprint">${mgr ? `<button class="btn pri" data-act="newEvent">${ic("plus")} Встреча</button>` : `<button class="btn pri" data-act="newRequest">${ic("plus")} Запросить встречу</button>`}</div></header>
    ${mgr ? quickBar("Быстро: «пт 10:00-11:30 звонок инвестору @данияр»") : ""}
    <div class="row sp noprint">
      <div class="row"><button class="btn ibtn" data-act="calPrev" aria-label="Назад">${ic("left")}</button><button class="btn" data-act="calToday">Сегодня</button><button class="btn ibtn" data-act="calNext" aria-label="Вперёд">${ic("right")}</button><b style="font-size:16px;padding:0 6px">${esc(title)}</b></div>
      <div class="seg" role="group" aria-label="Вид">${[["day", "День"], ["week", "Неделя"], ["month", "Месяц"]].map(([k, l]) => `<button class="${view === k ? "on" : ""}" data-act="calView" data-v="${k}">${l}</button>`).join("")}</div>
    </div>
    <div class="cols">
      <section class="main" aria-label="Календарь">${body}
        <div class="mute small noprint">${mgr ? "Нажмите на пустое место в календаре, чтобы добавить встречу." : "Нажмите на пустое место, чтобы попросить это время у директора. Чужие встречи показаны как «Занято»."}</div></section>
      <aside class="aside noprint">
        <div class="card"><div class="row sp" style="margin-bottom:10px"><h2>Свободные окна</h2>
          <select class="inp" style="width:auto;min-height:36px;padding:4px 8px" id="slotDur" aria-label="Длительность">${[30, 60, 90, 120].map((d) => `<option value="${d}" ${S.slotDur === d ? "selected" : ""}>${durText(d)}</option>`).join("")}</select></div>
          <div class="list">${slots.map((s) => `<div class="li"><button class="btn ghost sm grow" style="justify-content:flex-start" data-act="slot" data-date="${s.date}" data-min="${s.start}" data-dur="${S.slotDur}"><b>${esc(dShort(s.date))}, ${DOW[dowOf(s.date) - 1].toLowerCase()}</b>&nbsp;${fromMin(s.start)}–${fromMin(s.end)}</button></div>`).join("") || '<div class="empty">Нет окон в ближайшие 3 недели</div>'}</div>
          <div class="mute small" style="margin-top:6px">Рабочее время ${esc(S.settings.workStart)}–${esc(S.settings.workEnd)}, будни.</div></div>
        ${mgr ? `<div class="card"><h2 style="margin-bottom:10px">Запросы на встречу</h2>${newReq.map(reqMini).join("") || '<div class="empty small">Новых нет</div>'}</div>` : ""}
        <div class="card"><h2 style="margin-bottom:10px">Обозначения</h2><div class="legend">
          <div><i style="background:#2F5BEA"></i>Внутренние встречи</div><div><i style="background:#C2410C"></i>Внешние: клиенты, партнёры</div>
          <div><i style="background:#15803D"></i>Документы и подписи</div><div><i style="background:#6B7280"></i>Поездки и личное</div>
          ${S.external.length || S.settings.icsImports?.length ? `<div><i style="background:#6D4AC4"></i>Из внешних календарей${S.settings.icsImports?.length ? ": " + S.settings.icsImports.map((i) => esc(i.name)).join(", ") : ""}</div>` : ""}
          <div><i style="border:1.5px dashed #8A93A8"></i>Свободное окно</div></div>
          <a href="#/settings" class="small" style="display:inline-block;margin-top:10px">Синхронизация с Google / Outlook →</a></div>
      </aside>
    </div>`;
}
after.calendar = () => {
  bindQuick();
  $("#slotDur").onchange = (e) => { S.slotDur = +e.target.value; render(); };
  const sc = $("#calScroll");
  if (sc && !S.keepScroll) {
    const ws = toMin(S.settings.workStart || "09:00");
    const target = (S.calDate || today()) === today() ? Math.min(Math.max(ws, Math.floor((now().min - 60) / 60) * 60), 17 * 60) : ws;
    sc.scrollTop = Math.max(0, (target - S._calH0 * 60) * S._calHH / 60 - 10);
  }
};

// ---------- Протоколы ----------
function vProtocols(id) {
  if (id) return vProtocolEdit(id);
  const list = S.cols.protocols.slice().sort((a, b) => (b.date || "").localeCompare(a.date || "") || b.created - a.created);
  return `<header class="head"><div><h1>Протоколы встреч</h1><div class="mute">Записывайте решения — из них сразу получаются задачи с ответственными и сроками.</div></div>
    <div class="row"><button class="btn pri" data-act="newProtocol">${ic("plus")} Новый протокол</button></div></header>
    ${list.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Встреча</th><th>Дата</th><th>Участники</th><th>Решения</th></tr></thead><tbody>
      ${list.map((p) => { const ds = p.decisions || []; const done = ds.filter((d) => S.cols.tasks.find((t) => t.id === d.taskId)?.status === "done").length;
        return `<tr class="click" data-act="openProt" data-id="${p.id}" tabindex="0"><td style="font-weight:500">${esc(p.title)}</td><td>${esc(dDots(p.date))}</td><td><span class="row" style="gap:3px;flex-wrap:nowrap">${(p.participants || []).slice(0, 6).map((l) => ava(l)).join("")}</span></td><td>${ds.length ? `${done} из ${ds.length} выполнено` : '<span class="mute">—</span>'}</td></tr>`; }).join("")}
    </tbody></table></div>` : `<div class="card empty">Протоколов пока нет. Создайте первый или откройте встречу в расписании и нажмите «Записать протокол».</div>`}`;
}
function newDraft(preset = {}) {
  return { id: "", title: "", date: today(), eventId: "", participants: [S.me.login], notes: "", decisions: [], creator: S.me.login, ...preset };
}
function vProtocolEdit(id) {
  if (!S.draft || S.draft.id !== (id === "new" ? "" : id)) {
    if (id === "new") S.draft = newDraft();
    else {
      const p = S.cols.protocols.find((x) => x.id === id);
      if (!p) return `<div class="card empty">Протокол не найден. <a href="#/protocols">К списку</a></div>`;
      S.draft = JSON.parse(JSON.stringify(p));
    }
    S.draftDirty = false;
  }
  const p = S.draft;
  const canEdit = isMgr() || p.creator === S.me.login;
  const dis = canEdit ? "" : "disabled";
  const recent = S.cols.events.filter((e) => !e.busy && e.date <= addDays(today(), 7) && e.date >= addDays(today(), -30)).sort((a, b) => b.date.localeCompare(a.date) || b.start.localeCompare(a.start));
  return `<header class="head"><div><a href="#/protocols" class="small" style="text-decoration:none">← Все протоколы</a><h1 style="margin-top:4px">${p.id ? "Протокол встречи" : "Новый протокол"}</h1></div>
      <div class="row noprint"><span class="small mute" id="dirtyMark">${S.draftDirty ? "Есть несохранённые изменения" : p.id ? "Сохранено" : ""}</span>
      <button class="btn" data-act="protCopy">Скопировать текст</button><button class="btn" data-act="print">Печать</button>
      ${canEdit ? `<button class="btn pri" data-act="protSave">Сохранить</button>` : ""}</div></header>
    <div class="card" style="display:flex;flex-direction:column;gap:14px">
      <div class="grid3">
        <label class="f" style="grid-column:span 2">Тема встречи<input class="inp" data-f="title" value="${esc(p.title)}" ${dis} placeholder="Совет директоров" maxlength="300"></label>
        <label class="f">Дата<input class="inp" type="date" data-f="date" value="${esc(p.date)}" ${dis}></label>
      </div>
      ${canEdit ? `<label class="f">Связать со встречей из расписания<select class="inp" data-f="eventId"><option value="">— не связывать —</option>${recent.map((e) => `<option value="${e.id}" ${p.eventId === e.id ? "selected" : ""}>${esc(dShort(e.date))} ${e.start} · ${esc(e.title)}</option>`).join("")}</select></label>` : ""}
      <div class="f" style="display:flex;flex-direction:column;gap:6px"><span class="small mute" style="font-weight:500">Участники</span>${peoplePick("pp", p.participants || [], { disabled: !canEdit })}</div>
      <label class="f">Ход встречи, что обсуждали<textarea class="inp" data-f="notes" style="min-height:160px" ${dis} maxlength="20000" placeholder="Кратко по пунктам…">${esc(p.notes)}</textarea></label>
    </div>
    <div class="card" style="display:flex;flex-direction:column;gap:10px">
      <div class="row sp"><h2>Решения и поручения</h2>${canEdit ? `<button class="btn pri" data-act="protTasks">Создать задачи из решений</button>` : ""}</div>
      <div class="mute small">Каждое решение с ответственным станет задачей. Статус выполнения виден здесь же.</div>
      ${(p.decisions || []).map((d, i) => {
        const t = d.taskId && S.cols.tasks.find((x) => x.id === d.taskId);
        return `<div class="dec"><input class="inp" data-d="${i}" data-k="text" value="${esc(d.text)}" placeholder="Что решили / что сделать" ${dis || (d.taskId ? "disabled" : "")} aria-label="Решение ${i + 1}">
          <select class="inp" data-d="${i}" data-k="assignee" ${dis || (d.taskId ? "disabled" : "")} aria-label="Ответственный">${userOptions(d.assignee, { empty: "Ответственный" })}</select>
          <input class="inp" type="date" data-d="${i}" data-k="due" value="${esc(d.due)}" ${dis || (d.taskId ? "disabled" : "")} aria-label="Срок">
          ${d.taskId ? (t ? `<button class="btn sm" data-act="task" data-id="${t.id}" title="Открыть задачу"><span class="pill s-${t.status}">${STATUS[t.status]}</span></button>` : `<span class="small mute">задача удалена</span>`)
            : canEdit ? `<button class="btn ghost ibtn" data-act="decDel" data-i="${i}" aria-label="Удалить решение">${ic("x")}</button>` : "<span></span>"}</div>`;
      }).join("")}
      ${canEdit ? `<div><button class="btn sm" data-act="decAdd">${ic("plus", 15)} Добавить решение</button></div>` : ""}
    </div>
    ${p.id && canEdit ? `<div class="noprint"><button class="btn danger sm" data-act="protDelete">Удалить протокол</button></div>` : ""}`;
}
after.protocols = (id) => {
  if (!id) return;
  const main = $("#main");
  const mark = () => { if (!S.draftDirty) { S.draftDirty = true; const m = $("#dirtyMark"); if (m) m.textContent = "Есть несохранённые изменения"; } };
  main.addEventListener("input", (e) => {
    const el = e.target;
    if (el.dataset.f) { S.draft[el.dataset.f] = el.value; mark(); }
    if (el.dataset.d != null) { S.draft.decisions[+el.dataset.d][el.dataset.k] = el.value; mark(); }
    if (el.name === "pp") { S.draft.participants = checked(main, "pp"); mark(); }
  });
  main.addEventListener("change", (e) => {
    const el = e.target;
    if (el.dataset.f === "eventId" && el.value) {
      const ev = S.cols.events.find((x) => x.id === el.value);
      if (ev) {
        if (!S.draft.title) S.draft.title = ev.title;
        S.draft.date = ev.date;
        S.draft.participants = [...new Set([...(S.draft.participants || []), ...(ev.participants || [])])];
        renderDraft();
      }
    }
  });
};
function renderDraft() { const d = S.draftDirty; S.draftDirty = false; render(); S.draftDirty = d; const m = $("#dirtyMark"); if (m && d) m.textContent = "Есть несохранённые изменения"; }
async function protSave(silent) {
  const p = S.draft;
  if (!p.title.trim()) { toast("Напишите тему встречи.", true); return null; }
  const data = { title: p.title, date: p.date, eventId: p.eventId || "", participants: p.participants, notes: p.notes, decisions: p.decisions.filter((d) => d.text.trim() || d.taskId) };
  const item = await saveItem("protocols", p.id || null, data);
  S.draft = JSON.parse(JSON.stringify(item)); S.draftDirty = false;
  if (!p.id) history.replaceState(null, "", "#/protocols/" + item.id);
  if (!silent) toast("Протокол сохранён");
  return item;
}
function protText(p) {
  const L = [`ПРОТОКОЛ ВСТРЕЧИ`, `${p.title}`, `Дата: ${dDots(p.date)}`, `Участники: ${(p.participants || []).map(uname).join(", ")}`, ""];
  if (p.notes?.trim()) L.push("Обсуждали:", p.notes.trim(), "");
  const ds = (p.decisions || []).filter((d) => d.text.trim());
  if (ds.length) { L.push("Решения:"); ds.forEach((d, i) => L.push(`${i + 1}. ${d.text}${d.assignee ? " — " + uname(d.assignee) : ""}${d.due ? ", срок " + dDots(d.due) : ""}`)); }
  return L.join("\n");
}

// ---------- Сотрудники ----------
function vPeople() {
  const mgr = isMgr();
  const t = today(), ws = weekStart(t);
  const users = activeUsers().slice().sort((a, b) => ["admin", "ceo", "member"].indexOf(a.role) - ["admin", "ceo", "member"].indexOf(b.role) || a.name.localeCompare(b.name));
  return `<header class="head"><div><h1>Сотрудники</h1><div class="mute">${users.length} ${plural(users.length, "человек", "человека", "человек")}${mgr ? " · нажмите на карточку, чтобы увидеть задачи" : ""}</div></div>
    ${isAdmin() ? `<a class="btn" href="#/settings">Добавить сотрудника</a>` : ""}</header>
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:14px">
    ${users.map((u) => {
      const ts = S.cols.tasks.filter((x) => x.assignee === u.login);
      const open = ts.filter((x) => x.status !== "done").length, late = ts.filter(isLate).length;
      const doneW = ts.filter((x) => x.status === "done" && x.doneAt && partsAt(S.settings.tz, x.doneAt).date >= ws).length;
      return `<${mgr ? `button data-act="personTasks" data-login="${esc(u.login)}"` : "div"} class="card" style="display:flex;flex-direction:column;gap:10px;text-align:left;${mgr ? "cursor:pointer" : ""}">
        <div class="row" style="flex-wrap:nowrap">${ava(u.login, "lg")}<div style="min-width:0"><b>${esc(u.name)}</b><div class="mute small">${esc([u.title, u.dept].filter(Boolean).join(" · ") || ROLE[u.role])}</div></div></div>
        ${mgr ? `<div class="small">Открыто: <b>${open}</b> · ${late ? `<span class="late">просрочено: ${late}</span>` : "просрочек нет"} · за неделю сделано: <b>${doneW}</b></div>` : ""}
        <div class="small mute">${u.tg ? "Telegram подключён" : "Telegram не подключён"}</div></${mgr ? "button" : "div"}>`;
    }).join("")}</div>`;
}

// ---------- Отчёты ----------
function reportData(anchor) {
  const ws = weekStart(anchor), we = addDays(ws, 6), t = today();
  const inW = (ms) => { if (!ms) return false; const d = partsAt(S.settings.tz, ms).date; return d >= ws && d <= we; };
  const tasks = S.cols.tasks;
  const cut = t < we ? t : addDays(we, 1);
  const done = tasks.filter((x) => x.status === "done" && inW(x.doneAt));
  const created = tasks.filter((x) => inW(x.created));
  const overdue = tasks.filter((x) => x.status !== "done" && x.due && x.due < cut);
  const waiting = tasks.filter((x) => x.status === "ceo");
  const evs = S.cols.events.filter((e) => e.date >= ws && e.date <= we);
  const meetMin = evs.filter((e) => !e.allDay).reduce((s, e) => s + Math.max(0, toMin(e.end) - toMin(e.start)), 0);
  const per = {};
  for (const x of tasks) {
    if (!x.assignee) continue;
    const p = (per[x.assignee] ||= { done: 0, open: 0, late: 0 });
    if (x.status === "done") { if (inW(x.doneAt)) p.done++; } else { p.open++; if (overdue.includes(x)) p.late++; }
  }
  const byKind = {};
  for (const e of evs) byKind[e.kind || "in"] = (byKind[e.kind || "in"] || 0) + 1;
  const reqs = S.cols.requests.filter((r) => inW(r.created));
  return { ws, we, done, created, overdue, waiting, evs, meetMin, per, byKind, reqs };
}
function vReports() {
  if (!isMgr()) return `<div class="card empty">Отчёты доступны директору и ассистенту.</div>`;
  const r = reportData(S.repDate || today());
  const rows = Object.entries(r.per).filter(([, p]) => p.done || p.open).sort((a, b) => b[1].done - a[1].done);
  const max = Math.max(1, ...rows.map(([, p]) => p.done + p.open));
  return `<header class="head"><div><h1>Отчёт за неделю</h1><div class="mute">${+r.ws.slice(8, 10)} ${MONTHS[+r.ws.slice(5, 7) - 1]} – ${+r.we.slice(8, 10)} ${MONTHS[+r.we.slice(5, 7) - 1]} ${r.we.slice(0, 4)}</div></div>
    <div class="row noprint"><button class="btn ibtn" data-act="repPrev" aria-label="Прошлая неделя">${ic("left")}</button><button class="btn" data-act="repToday">Эта неделя</button><button class="btn ibtn" data-act="repNext" aria-label="Следующая неделя">${ic("right")}</button>
      <button class="btn" data-act="repCopy">Скопировать текст</button><button class="btn" data-act="print">Печать / PDF</button>${isAdmin() ? `<button class="btn pri" data-act="repSend">Отправить директору</button>` : ""}</div></header>
    <div class="kpi-row">
      <div class="stat"><div class="l">Выполнено задач</div><div class="v" style="color:var(--grn)">${r.done.length}</div></div>
      <div class="stat"><div class="l">Новых задач</div><div class="v">${r.created.length}</div></div>
      <div class="stat"><div class="l">Просрочено</div><div class="v" style="color:${r.overdue.length ? "var(--red)" : "inherit"}">${r.overdue.length}</div></div>
      <div class="stat"><div class="l">Встреч</div><div class="v">${r.evs.length}<span class="small mute" style="font-weight:500"> · ${durText(r.meetMin)}</span></div></div>
      <div class="stat"><div class="l">Ждут решения CEO</div><div class="v">${r.waiting.length}</div></div>
    </div>
    <div class="cols">
      <div class="main">
        <div class="card"><h2 style="margin-bottom:8px">Сделано за неделю</h2><div class="list">${r.done.map((x) => `<div class="li"><span class="pill s-done">✓</span><button class="btn ghost sm grow" style="justify-content:flex-start;white-space:normal;text-align:left" data-act="task" data-id="${x.id}">${esc(x.title)}</button><span class="small mute">${esc(uname(x.assignee))}</span></div>`).join("") || '<div class="empty">Пока ничего</div>'}</div></div>
        <div class="card"><h2 style="margin-bottom:8px">Просрочено</h2><div class="list">${r.overdue.map((x) => `<div class="li"><span class="pill p-high">${esc(dShort(x.due))}</span><button class="btn ghost sm grow" style="justify-content:flex-start;white-space:normal;text-align:left" data-act="task" data-id="${x.id}">${esc(x.title)}</button><span class="small mute">${esc(uname(x.assignee))}</span></div>`).join("") || '<div class="empty">Просрочек нет 👍</div>'}</div></div>
        ${r.waiting.length ? `<div class="card"><h2 style="margin-bottom:8px">Ждут решения CEO</h2><div class="list">${r.waiting.map((x) => `<div class="li"><button class="btn ghost sm grow" style="justify-content:flex-start;white-space:normal;text-align:left" data-act="task" data-id="${x.id}">${esc(x.title)}</button><span class="small mute">${esc(uname(x.assignee))}</span></div>`).join("")}</div></div>` : ""}
      </div>
      <div class="aside">
        <div class="card"><h2 style="margin-bottom:10px">По сотрудникам</h2>
          ${rows.map(([l, p]) => `<div style="margin-bottom:12px"><div class="row sp small"><b>${esc(uname(l))}</b><span class="mute">сделано ${p.done} · открыто ${p.open}${p.late ? ` · <span class="late">${p.late} просроч.</span>` : ""}</span></div>
            <div style="display:flex;height:8px;border-radius:4px;overflow:hidden;background:#EEF0F5;margin-top:5px" role="img" aria-label="Сделано ${p.done}, открыто ${p.open}"><div style="width:${p.done / max * 100}%;background:#15803D"></div><div style="width:${(p.open - p.late) / max * 100}%;background:#9DB0EE"></div><div style="width:${p.late / max * 100}%;background:#C2410C"></div></div></div>`).join("") || '<div class="empty">Нет задач</div>'}
          <div class="legend small" style="flex-direction:row;flex-wrap:wrap;gap:12px;margin-top:6px"><span><i style="background:#15803D"></i>сделано</span><span><i style="background:#9DB0EE"></i>в работе</span><span><i style="background:#C2410C"></i>просрочено</span></div></div>
        <div class="card"><h2 style="margin-bottom:10px">Встречи по типам</h2><div class="list">${Object.entries(r.byKind).map(([k, n]) => `<div class="li small"><span class="grow">${esc(KIND[k] || k)}</span><b>${n}</b></div>`).join("") || '<div class="empty">Встреч не было</div>'}</div>
          <div class="small mute" style="margin-top:8px">Запросов на встречу: ${r.reqs.length}</div></div>
      </div>
    </div>`;
}
function reportText(r) {
  const L = [`Отчёт за неделю ${dDots(r.ws)} – ${dDots(r.we)}`, "", `Выполнено задач: ${r.done.length}`, `Новых задач: ${r.created.length}`, `Просрочено: ${r.overdue.length}`, `Встреч: ${r.evs.length} (${durText(r.meetMin)})`, `Ждут решения CEO: ${r.waiting.length}`];
  if (r.done.length) { L.push("", "Сделано:"); r.done.forEach((x) => L.push(`• ${x.title} — ${uname(x.assignee)}`)); }
  if (r.overdue.length) { L.push("", "Просрочено:"); r.overdue.forEach((x) => L.push(`• ${x.title} — ${uname(x.assignee)}, срок ${dDots(x.due)}`)); }
  if (r.waiting.length) { L.push("", "Ждут решения CEO:"); r.waiting.forEach((x) => L.push(`• ${x.title}`)); }
  return L.join("\n");
}

// ---------- Настройки ----------
function vSettings() {
  const me = S.me, s = S.settings;
  const feed = me.feed ? `${location.origin}/api/feed/${me.login}/${me.feed}.ics` : "";
  return `<header class="head"><div><h1>Настройки</h1><div class="mute">${esc(me.name)} · ${esc(ROLE[me.role])}</div></div><button class="btn" data-act="logout">Выйти</button></header>
    <div class="cols"><div class="main">
    <section class="card" style="display:flex;flex-direction:column;gap:12px"><h2>Профиль</h2>
      <div class="grid3"><label class="f">Имя и фамилия<input class="inp" id="pName" value="${esc(me.name)}" maxlength="80"></label>
        <label class="f">Должность<input class="inp" id="pTitle" value="${esc(me.title)}" maxlength="80"></label>
        <label class="f">Отдел<input class="inp" id="pDept" value="${esc(me.dept)}" maxlength="80"></label></div>
      <label class="f">Почта (для уведомлений)<input class="inp" id="pEmail" type="email" value="${esc(me.email)}" maxlength="120" placeholder="name@company.kz"></label>
      <div><button class="btn pri" data-act="saveProfile">Сохранить профиль</button></div></section>

    <section class="card" style="display:flex;flex-direction:column;gap:12px"><h2>Уведомления</h2>
      <div class="mute small">Новые задачи, приглашения на встречи, напоминания за 15 минут, утренняя сводка в ${esc(s.digestTime)}.</div>
      ${s.hasTelegram ? (me.tg ? `<div class="row"><span class="pill s-done">Telegram подключён</span><button class="btn sm" data-act="tgUnlink">Отключить</button></div>`
        : `<div class="row"><button class="btn pri" data-act="tgLink">Подключить Telegram</button><span class="mute small">Откроется бот — нажмите в нём «Start».</span></div><div id="tgBox"></div>`)
        : `<div class="info">Telegram-бот ещё не настроен. ${isAdmin() ? "Инструкция ниже, в разделе «Telegram-бот»." : "Попросите ассистента его подключить."}</div>`}
      <label class="chk"><input type="checkbox" id="nTg" ${me.notify?.tg !== false ? "checked" : ""}> Присылать в Telegram</label>
      <label class="chk"><input type="checkbox" id="nEmail" ${me.notify?.email ? "checked" : ""} ${s.hasEmail ? "" : "disabled"}> Присылать на почту ${s.hasEmail ? "" : '<span class="mute small">(почта не настроена администратором)</span>'}</label>
      <div class="row"><button class="btn" data-act="saveNotify">Сохранить</button><button class="btn" data-act="testNotify">Прислать проверку</button></div></section>

    <section class="card" style="display:flex;flex-direction:column;gap:12px"><h2>Расписание у вас в телефоне</h2>
      <div class="mute small">Подпишитесь на эту ссылку в Google Календаре, на iPhone или в Outlook — встречи будут появляться там сами (обновление раз в 15–60 минут, зависит от приложения). ${isMgr() ? "Здесь всё расписание директора." : "Здесь ваши встречи."}</div>
      <div class="code" id="feedUrl">${esc(feed)}</div>
      <div class="row"><button class="btn" data-act="copyFeed">Скопировать ссылку</button><a class="btn" href="${esc(feed.replace(/^https?:/, "webcal:"))}">Открыть на iPhone / Mac</a><button class="btn ghost sm" data-act="regenFeed">Сделать новую ссылку</button></div>
      <details><summary class="small" style="cursor:pointer">Как подписаться</summary><div class="info" style="margin-top:8px"><b>Google Календарь</b> (на компьютере): слева «Другие календари» → «+» → «Добавить по URL» → вставьте ссылку.<br>
        <b>iPhone</b>: нажмите «Открыть на iPhone» или Настройки → Календарь → Учётные записи → Новая → Другое → «Подписной календарь».<br>
        <b>Outlook</b>: Календарь → «Добавить календарь» → «Подписаться из Интернета».<br>Ссылка секретная: если она попала не к тем людям, нажмите «Сделать новую ссылку».</div></details></section>

    <section class="card" style="display:flex;flex-direction:column;gap:12px"><h2>Пароль</h2>
      <div class="grid2"><label class="f">Текущий пароль<input class="inp" type="password" id="pwOld" autocomplete="current-password"></label>
      <label class="f">Новый пароль<input class="inp" type="password" id="pwNew" autocomplete="new-password" minlength="6"></label></div>
      <div><button class="btn" data-act="changePw">Сменить пароль</button></div></section>
    </div>
    <div class="aside">${isAdmin() ? adminPanels() : `<div class="card"><h2>Подсказки</h2><div class="small" style="margin-top:8px;line-height:1.6">• В строке быстрой записи пишите как заметку: <i>«отчёт до пятницы !»</i>.<br>• В Telegram-боте можно писать так же — задача запишется сама.<br>• Команды бота: /today, /tasks.</div></div>`}</div></div>`;
}
function adminPanels() {
  const s = S.settings;
  const users = S.adminUsers;
  return `<section class="card" style="display:flex;flex-direction:column;gap:12px"><h2>Аккаунты</h2>
      ${users ? `<div class="list">${users.map((u) => `<div class="li">${ava(u.login)}<div class="grow" style="min-width:0"><b>${esc(u.name)}</b> <span class="mute small">${esc(u.login)}${u.active === false ? " · отключён" : ""}</span><div class="small mute">${esc(ROLE[u.role])}${u.tg ? " · Telegram ✓" : ""}</div></div>
        <button class="btn sm" data-act="editUser" data-login="${esc(u.login)}">Изменить</button></div>`).join("")}</div>` : `<div class="mute small">Загрузка…</div>`}
      <details ${users && users.length < 2 ? "open" : ""}><summary style="cursor:pointer;font-weight:500">Добавить сотрудника</summary>
        <div style="display:flex;flex-direction:column;gap:10px;margin-top:10px">
        <div class="grid2"><label class="f">Имя и фамилия<input class="inp" id="nuName"></label><label class="f">Должность<input class="inp" id="nuTitle"></label></div>
        <div class="grid2"><label class="f">Логин (латиницей)<input class="inp" id="nuLogin" autocapitalize="none" spellcheck="false" placeholder="daniyar"></label><label class="f">Пароль<input class="inp" id="nuPw" placeholder="не короче 6 символов"></label></div>
        <label class="f">Роль<select class="inp" id="nuRole"><option value="member">Сотрудник — видит свои задачи, просит встречи</option><option value="ceo">Генеральный директор — видит всё</option><option value="admin">Ассистент (администратор) — видит всё, управляет аккаунтами</option></select></label>
        <div><button class="btn pri" data-act="addUser">Создать аккаунт</button></div>
        <div class="mute small">Передайте человеку адрес сайта, логин и пароль. Пароль он сможет сменить в настройках.</div></div></details></section>

    <section class="card" style="display:flex;flex-direction:column;gap:12px"><h2>Компания и рабочее время</h2>
      <label class="f">Название<input class="inp" id="sCompany" value="${esc(s.company)}"></label>
      <div class="grid2"><label class="f">Рабочий день с<input class="inp" type="time" id="sWs" value="${esc(s.workStart)}"></label><label class="f">до<input class="inp" type="time" id="sWe" value="${esc(s.workEnd)}"></label></div>
      <div class="grid2"><label class="f">Утренняя сводка в<input class="inp" type="time" id="sDigest" value="${esc(s.digestTime)}"></label>
        <label class="f">Часовой пояс<select class="inp" id="sTz">${["Asia/Almaty", "Asia/Aqtobe", "Asia/Tashkent", "Asia/Bishkek", "Europe/Moscow", "Asia/Dubai", "Europe/Istanbul", "UTC"].concat(s.tz ? [s.tz] : []).filter((v, i, a) => a.indexOf(v) === i).map((z) => `<option ${z === s.tz ? "selected" : ""}>${z}</option>`).join("")}</select></label></div>
      <div class="grid2"><label class="f">Отчёт директору<select class="inp" id="sRepDay">${[[0, "Не отправлять"], ...DOW_FULL.map((d, i) => [i + 1, "по: " + d.toLowerCase()])].map(([k, v]) => `<option value="${k}" ${+s.reportDay === k ? "selected" : ""}>${v}</option>`).join("")}</select></label>
        <label class="f">во сколько<input class="inp" type="time" id="sRepTime" value="${esc(s.reportTime)}"></label></div>
      <div><button class="btn pri" data-act="saveSite">Сохранить</button></div></section>

    <section class="card" style="display:flex;flex-direction:column;gap:12px"><h2>Google / Outlook календари</h2>
      <div class="mute small">Подключите календарь директора — его встречи появятся в расписании (фиолетовым) и будут учитываться при поиске свободного времени. Обновляется каждые 15 минут.</div>
      ${(s.icsImports || []).map((i) => { const st = S.icsStatus[i.id]; return `<div class="li" style="display:flex;gap:10px;align-items:center;border-top:1px solid var(--line2);padding-top:10px"><div class="grow"><b>${esc(i.name)}</b><div class="small ${st?.error ? "late" : "mute"}">${st ? (st.error ? "Ошибка: " + esc(st.error) : `${st.count} событий · обновлено ${new Date(st.fetched).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}`) : "ещё не загружен"}</div></div><button class="btn sm danger" data-act="icsDel" data-id="${esc(i.id)}">Убрать</button></div>`; }).join("")}
      <div class="grid2"><label class="f">Название<input class="inp" id="icsName" placeholder="Google — директор"></label><label class="f">Ссылка iCal (.ics)<input class="inp" id="icsUrl" placeholder="https://calendar.google.com/…/basic.ics"></label></div>
      <div class="row"><button class="btn pri" data-act="icsAdd">Подключить</button>${s.icsImports?.length ? `<button class="btn" data-act="icsRefresh">Обновить сейчас</button>` : ""}</div>
      <details><summary class="small" style="cursor:pointer">Где взять ссылку</summary><div class="info" style="margin-top:8px">
        <b>Google</b>: calendar.google.com → ⚙ Настройки → слева выберите календарь → «Интеграция календаря» → <b>«Закрытый адрес в формате iCal»</b> → копировать.<br>
        <b>Outlook / Microsoft 365</b>: Параметры → Календарь → Общие календари → «Опубликовать календарь» → выберите «Все сведения» → ссылка <b>ICS</b>.<br>
        <b>iCloud</b>: в приложении Календарь нажмите «поделиться» у календаря → «Публичный календарь» → скопировать ссылку.<br>
        А чтобы наши встречи появились в Google/Outlook, используйте ссылку из блока «Расписание у вас в телефоне».</div></details></section>

    <section class="card" style="display:flex;flex-direction:column;gap:12px"><h2>Telegram-бот</h2>
      ${s.hasTelegram ? (s.tgReady ? `<div class="row"><span class="pill s-done">Бот работает</span><button class="btn sm" data-act="tgSetup">Переподключить</button></div>` : `<div class="warn">Токен есть, осталось включить бота.</div><div><button class="btn pri" data-act="tgSetup">Включить бота</button></div>`)
        : `<div class="info"><ol><li>В Telegram откройте <b>@BotFather</b> → /newbot → придумайте имя. Он пришлёт <b>токен</b>.</li>
          <li>Netlify → ваш сайт → Site configuration → Environment variables → добавьте <b>TELEGRAM_BOT_TOKEN</b> = токен.</li>
          <li>Deploys → «Trigger deploy». Потом вернитесь сюда и нажмите «Включить бота».</li></ol></div>`}
      <div class="mute small">Бот присылает задачи, напоминания, утреннюю сводку и отчёт. В нём можно записывать задачи обычным текстом.</div>
      <h3 style="margin-top:6px">Почта</h3>
      <div class="mute small">${s.hasEmail ? "Почта настроена." : "Необязательно. Чтобы письма уходили на почту, зарегистрируйтесь на resend.com и добавьте в Netlify переменные RESEND_API_KEY и MAIL_FROM (например, «Ассистент &lt;bot@вашдомен.kz&gt;»)."}</div></section>`;
}
after.settings = async () => {
  if (isAdmin() && !S.adminUsers) {
    try { S.adminUsers = (await api("admin/users")).users; softRender(); } catch (e) { toast(e.message, true); }
  }
};
function openUser(login) {
  const u = S.adminUsers?.find((x) => x.login === login);
  if (!u) return;
  const self = u.login === S.me.login;
  openModal(`${mhead(esc(u.name))}
    <div class="grid2"><label class="f">Имя и фамилия<input class="inp" name="name" value="${esc(u.name)}"></label><label class="f">Должность<input class="inp" name="title" value="${esc(u.title)}"></label></div>
    <div class="grid2"><label class="f">Отдел<input class="inp" name="dept" value="${esc(u.dept)}"></label>
      <label class="f">Роль<select class="inp" name="role" ${self ? "disabled" : ""}>${Object.entries(ROLE).map(([k, v]) => `<option value="${k}" ${u.role === k ? "selected" : ""}>${v}</option>`).join("")}</select></label></div>
    <label class="f">Новый пароль (если забыл)<input class="inp" name="pw" placeholder="оставьте пустым, чтобы не менять"></label>
    ${self ? "" : `<label class="chk"><input type="checkbox" name="active" ${u.active !== false ? "checked" : ""}> Аккаунт активен (снимите, чтобы закрыть доступ уволенному)</label>`}
    <div class="foot">${self ? "" : `<button class="btn danger left" data-act="delUser" data-login="${esc(u.login)}">Удалить</button>`}<button class="btn" data-act="close">Отмена</button><button class="btn pri" data-act="saveUser" data-login="${esc(u.login)}">Сохранить</button></div>`);
}
async function reloadAdminUsers() { try { S.adminUsers = (await api("admin/users")).users; } catch {} await sync(true); render(); }

// ---------- Меню «Ещё» на телефоне ----------
function openMore() {
  const b = badges();
  openModal(`${mhead("Меню")}<div class="list">${NAV.filter((n) => !["home", "tasks", "calendar", "protocols"].includes(n[0]) && (!n[3] || isMgr())).map((n) => `<div class="li"><a class="btn ghost grow" style="justify-content:flex-start" href="#/${n[0]}" data-act="close">${ic(n[2])} ${n[1]}${b[n[0]] ? ` <span class="badge">${b[n[0]]}</span>` : ""}</a></div>`).join("")}</div>`);
}

// ---------- Действия ----------
const copy = async (text) => { try { await navigator.clipboard.writeText(text); toast("Скопировано"); } catch { toast("Не получилось скопировать", true); } };
const go = (fn) => async (el, e) => { try { await fn(el, e); } catch (err) { toast(err.message, true); } };
const ACT = {
  close: () => closeModal(),
  more: (el, e) => { e.preventDefault(); openMore(); },
  logout: () => { if (confirm("Выйти из аккаунта на этом устройстве?")) logout(); },
  print: () => print(),
  quickAdd: () => quickAdd(),
  quickType: () => { const q = quickParse(); quickForce = q?.type === "event" ? "task" : "event"; quickPreview(); $("#quick").focus(); },
  taskView: (el) => { S.ui.taskView = el.dataset.v; saveUi(); render(); },
  homeScope: (el) => { S.ui.homeScope = el.dataset.v; saveUi(); render(); },
  newTask: () => openTask(null),
  task: (el) => openTask(el.dataset.id),
  taskSave: (el) => taskSave(el),
  taskDelete: go(async (el) => {
    if (!confirm("Удалить задачу?")) return;
    await api("items/tasks/" + el.dataset.id, { method: "DELETE" }); remove("tasks", el.dataset.id); closeModal(); render(); toast("Задача удалена");
  }),
  taskComment: go(async (el) => {
    const m = el.closest(".modal"); const inp = m.querySelector('[name="comment"]');
    if (!inp.value.trim()) return;
    el.disabled = true;
    const d = await api(`items/tasks/${el.dataset.id}/comment`, { method: "POST", body: { text: inp.value } });
    upsert("tasks", d.item); openTask(el.dataset.id); softRender();
  }),
  newEvent: () => openEvent(null, { date: S.calDate && S.calDate >= today() ? S.calDate : today(), start: fromMin(Math.max(toMin(S.settings.workStart || "09:00"), Math.ceil((now().min + 1) / 30) * 30)) }),
  event: (el) => openEvent(el.dataset.id),
  eventSave: (el) => eventSave(el),
  eventDelete: go(async (el) => {
    if (!confirm("Удалить встречу?")) return;
    await api("items/events/" + el.dataset.id, { method: "DELETE" }); remove("events", el.dataset.id); closeModal(); S.keepScroll = true; render(); toast("Встреча удалена");
  }),
  extinfo: (el) => {
    const e = S.external.find((x) => x.id === el.dataset.id);
    if (!e) return;
    openModal(`${mhead(esc(e.title))}<div>${esc(dLong(e.date))}${e.allDay ? ", весь день" : `, ${e.start}–${e.end}`}</div>${e.place ? `<div class="mute">${esc(e.place)}</div>` : ""}
      <div class="info">Эта встреча из внешнего календаря «${esc(e.sourceName || "")}». Изменить её можно только там.</div><div class="foot"><button class="btn" data-act="close">Закрыть</button></div>`);
  },
  slot: (el) => {
    const date = el.dataset.date, min = +el.dataset.min;
    const dur = +(el.dataset.dur || 60);
    const end = el.dataset.end ? Math.min(+el.dataset.end, min + dur) : min + dur;
    if (isMgr()) openEvent(null, { date, start: fromMin(min), end: fromMin(end) });
    else openRequest({ options: [{ date, start: fromMin(min) }], duration: Math.min(120, end - min) });
  },
  newRequest: () => openRequest(),
  requestSave: (el) => requestSave(el),
  reqAccept: (el) => openAccept(el.dataset.id),
  reqAcceptGo: (el) => reqAcceptGo(el),
  reqDecline: (el) => openDecline(el.dataset.id),
  reqDeclineGo: go(async (el) => {
    const m = el.closest(".modal");
    const d = await api(`items/requests/${el.dataset.id}/decline`, { method: "POST", body: { reply: val(m, "reply") } });
    upsert("requests", d.item); closeModal(); render(); toast("Запрос отклонён");
  }),
  reqCancel: go(async (el) => {
    if (!confirm("Отменить запрос?")) return;
    const d = await api(`items/requests/${el.dataset.id}`, { method: "PATCH", body: { patch: { status: "cancelled" } } });
    upsert("requests", d.item); render();
  }),
  calView: (el) => { S.ui.calView = el.dataset.v; saveUi(); render(); },
  calToday: () => { S.calDate = today(); render(); },
  calPrev: () => { S.calDate = shiftCal(-1); render(); },
  calNext: () => { S.calDate = shiftCal(1); render(); },
  gotoDay: (el) => { S.calDate = el.dataset.date; S.ui.calView = "day"; render(); },
  newProtocol: () => { location.hash = "#/protocols/new"; },
  openProt: (el) => { location.hash = "#/protocols/" + el.dataset.id; },
  protFromEvent: (el) => {
    const e = S.cols.events.find((x) => x.id === el.dataset.id);
    closeModal();
    S.draft = newDraft({ title: e.title, date: e.date, eventId: e.id, participants: [...new Set([S.me.login, ...(e.participants || [])])] });
    S.draftDirty = true;
    location.hash = "#/protocols/new";
  },
  decAdd: () => { S.draft.decisions.push({ id: Math.random().toString(36).slice(2, 12), text: "", assignee: "", due: "", taskId: "" }); S.draftDirty = true; renderDraft(); $$("[data-k=text]").pop()?.focus(); },
  decDel: (el) => { S.draft.decisions.splice(+el.dataset.i, 1); S.draftDirty = true; renderDraft(); },
  protSave: go(async () => { if (await protSave()) render(); }),
  protTasks: go(async () => {
    if (!S.draft.decisions.some((d) => !d.taskId && d.text.trim())) { toast("Нет новых решений. Добавьте решение и ответственного.", true); return; }
    const p = await protSave(true);
    if (!p) return;
    const d = await api(`items/protocols/${p.id}/make-tasks`, { method: "POST" });
    for (const t of d.tasks || []) upsert("tasks", t);
    upsert("protocols", d.item); S.draft = JSON.parse(JSON.stringify(d.item));
    render(); toast(`Создано задач: ${d.created}. Ответственные получат уведомления.`);
  }),
  protCopy: () => copy(protText(S.draft)),
  protDelete: go(async () => {
    if (!confirm("Удалить протокол? Созданные из него задачи останутся.")) return;
    await api("items/protocols/" + S.draft.id, { method: "DELETE" }); remove("protocols", S.draft.id); S.draft = null; S.draftDirty = false; location.hash = "#/protocols";
  }),
  personTasks: (el) => { S.ui.who = el.dataset.login; S.ui.taskView = "list"; location.hash = "#/tasks"; },
  repPrev: () => { S.repDate = addDays(S.repDate || today(), -7); render(); },
  repNext: () => { S.repDate = addDays(S.repDate || today(), 7); render(); },
  repToday: () => { S.repDate = today(); render(); },
  repCopy: () => copy(reportText(reportData(S.repDate || today()))),
  repSend: go(async () => { await api("admin/report/send", { method: "POST", body: { date: S.repDate || today() } }); toast("Отчёт отправлен директору"); }),
  saveProfile: go(async () => {
    const d = await api("me", { method: "PUT", body: { name: $("#pName").value, title: $("#pTitle").value, dept: $("#pDept").value, email: $("#pEmail").value } });
    S.me = d.me; await sync(true); toast("Профиль сохранён");
  }),
  saveNotify: go(async () => { const d = await api("me", { method: "PUT", body: { notify: { tg: $("#nTg").checked, email: $("#nEmail").checked } } }); S.me = d.me; toast("Сохранено"); }),
  testNotify: go(async () => { await api("notify/test", { method: "POST" }); toast("Отправлено — проверьте Telegram или почту"); }),
  tgLink: go(async () => {
    const d = await api("tg/link", { method: "POST" });
    $("#tgBox").innerHTML = d.link ? `<div class="info">Если Telegram не открылся, <a href="${esc(d.link)}" target="_blank" rel="noopener">нажмите сюда</a>. Потом вернитесь и нажмите «Проверить».<div style="margin-top:8px"><button class="btn sm" data-act="tgCheck">Проверить</button></div></div>`
      : `<div class="info">Найдите бота в Telegram и отправьте ему: <span class="code">/start ${esc(d.code)}</span></div>`;
    if (d.link) window.open(d.link, "_blank", "noopener");
  }),
  tgCheck: go(async () => { await sync(true); toast(S.me.tg ? "Telegram подключён!" : "Пока не подключён — нажмите «Start» в боте", !S.me.tg); render(); }),
  tgUnlink: go(async () => { const d = await api("tg/unlink", { method: "POST" }); S.me = d.me; render(); }),
  copyFeed: () => copy($("#feedUrl").textContent),
  regenFeed: go(async () => { if (!confirm("Старая ссылка перестанет работать. Продолжить?")) return; const d = await api("feed/regenerate", { method: "POST" }); S.me = d.me; render(); toast("Новая ссылка готова — подпишитесь заново"); }),
  changePw: go(async () => {
    const d = await api("password", { method: "POST", body: { old: $("#pwOld").value, password: $("#pwNew").value } });
    S.token = d.token; localStorage.setItem(LS.token, d.token); $("#pwOld").value = $("#pwNew").value = ""; toast("Пароль изменён. На других устройствах нужно войти заново.");
  }),
  addUser: go(async () => {
    await api("admin/users", { method: "POST", body: { name: $("#nuName").value, title: $("#nuTitle").value, login: $("#nuLogin").value, password: $("#nuPw").value, role: $("#nuRole").value } });
    toast("Аккаунт создан: " + $("#nuLogin").value.trim().toLowerCase()); await reloadAdminUsers();
  }),
  editUser: (el) => openUser(el.dataset.login),
  saveUser: go(async (el) => {
    const m = el.closest(".modal"), login = el.dataset.login;
    const body = { login, name: val(m, "name"), title: val(m, "title"), dept: val(m, "dept") };
    if (!m.querySelector('[name="role"]').disabled) body.role = val(m, "role");
    const act = m.querySelector('[name="active"]'); if (act) body.active = act.checked;
    await api("admin/update", { method: "POST", body });
    if (val(m, "pw")) await api("admin/reset", { method: "POST", body: { login, password: val(m, "pw") } });
    closeModal(); toast("Сохранено"); await reloadAdminUsers();
  }),
  delUser: go(async (el) => {
    if (!confirm("Удалить аккаунт навсегда? Его задачи останутся без ответственного. Если человек просто ушёл, лучше снять галочку «активен».")) return;
    await api("admin/delete", { method: "POST", body: { login: el.dataset.login } }); closeModal(); await reloadAdminUsers();
  }),
  saveSite: go(async () => {
    await api("admin/settings", { method: "PUT", body: { company: $("#sCompany").value, workStart: $("#sWs").value, workEnd: $("#sWe").value, digestTime: $("#sDigest").value, tz: $("#sTz").value, reportDay: +$("#sRepDay").value, reportTime: $("#sRepTime").value } });
    await sync(true); toast("Настройки сохранены");
  }),
  icsAdd: go(async (el) => {
    el.disabled = true;
    try {
      const d = await api("admin/ics", { method: "POST", body: { name: $("#icsName").value, url: $("#icsUrl").value } });
      toast(d.status?.ok ? `Подключено, событий: ${d.status.count}` : "Подключено, но календарь не загрузился: " + (d.status?.error || ""), !d.status?.ok);
      await sync(true);
    } finally { el.disabled = false; }
  }),
  icsDel: go(async (el) => { if (!confirm("Отключить календарь?")) return; await api("admin/ics/delete", { method: "POST", body: { id: el.dataset.id } }); await sync(true); }),
  icsRefresh: go(async () => { await api("admin/ics/refresh", { method: "POST" }); await sync(true); toast("Календари обновлены"); }),
  tgSetup: go(async () => { const d = await api("admin/tg/setup", { method: "POST" }); await sync(true); toast("Бот включён" + (d.bot ? ": @" + d.bot : "")); }),
};
function shiftCal(dir) {
  const a = S.calDate || today();
  if (S.ui.calView === "day") return addDays(a, dir);
  if (S.ui.calView === "week") return addDays(a, 7 * dir);
  const x = new Date(a.slice(0, 8) + "01T00:00:00Z"); x.setUTCMonth(x.getUTCMonth() + dir); return x.toISOString().slice(0, 10);
}

document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-act]");
  if (!el || el.disabled) return;
  const fn = ACT[el.dataset.act];
  if (!fn) return;
  if (el.tagName === "A" && el.dataset.act === "close") { closeModal(); return; }
  fn(el, e);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && $(".ov")) { closeModal(); return; }
  // Enter/пробел по строкам таблицы и дням месяца
  if ((e.key === "Enter" || e.key === " ") && e.target.matches?.("tr[data-act], .mday[data-act]")) { e.preventDefault(); e.target.click(); }
  // Ctrl/Cmd+S сохраняет протокол
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s" && route().page === "protocols" && route().id) { e.preventDefault(); ACT.protSave(); }
});
window.addEventListener("hashchange", () => {
  closeModal();
  const { page, id } = route();
  const stay = page === "protocols" && S.draft && (id === S.draft.id || (id === "new" && !S.draft.id));
  if (!stay) {
    if (S.draftDirty && !confirm("Протокол не сохранён. Уйти со страницы?")) { history.back(); return; }
    S.draft = null; S.draftDirty = false;
  }
  S.lastPage = null;
  render();
  window.scrollTo(0, 0);
});
window.addEventListener("beforeunload", (e) => { if (S.draftDirty) { e.preventDefault(); e.returnValue = ""; } });
document.addEventListener("visibilitychange", () => { if (!document.hidden) sync(); });
window.addEventListener("focusout", () => { setTimeout(() => { if (S.pending && !(document.activeElement && $("main")?.contains(document.activeElement) && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) && !S.draftDirty && !$(".ov")) render(); }, 200); });
setInterval(() => { if (!document.hidden) sync(); }, 30000);
// Перерисовка раз в минуту, чтобы «сейчас» и свободные окна были актуальны
setInterval(() => { if (!document.hidden && !$(".ov")) softRender(); }, 60000);

// ---------- Запуск ----------
(async function start() {
  if (S.token) {
    try {
      const c = JSON.parse(localStorage.getItem(LS.cache) || "null");
      if (c?.me) Object.assign(S, { revs: c.revs, cols: c.cols, users: c.users, me: c.me, settings: c.settings, external: c.external || [] });
    } catch {}
    if (S.me) render();
    await sync(true);
  }
  if (!location.hash) history.replaceState(null, "", "#/home");
  render();
})();
