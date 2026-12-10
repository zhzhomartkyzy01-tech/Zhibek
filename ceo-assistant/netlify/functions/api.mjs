// Сервер «Ассистента CEO»: вход, аккаунты, общие задачи, расписание, запросы на встречи,
// протоколы, Telegram-бот и календарь для подписки. Хранилище: Netlify Blobs.
import crypto from "node:crypto";
import {
  KINDS, ROLES, store, newId, readCol, readAll, mutateCol, HttpError, allUsers, isManager, publicUser,
  getSettings, saveSettings, cleanFields, validateItem, canSee, viewFor, editableFields, canCreate, canDelete,
  externalEvents, dayDigest, weekReport,
} from "../lib/core.mjs";
import { partsAt, addDays, humanDate, validTz, TIME_RE, DATE_RE, toMin, fromMin } from "../lib/time.mjs";
import { buildIcs } from "../lib/ics.mjs";
import { refreshIcs } from "../lib/sync-ics.mjs";
import { esc, notifyUser, notifyMany, hasTelegram, hasEmail, tgCall, sendTelegram } from "../lib/notify.mjs";
import { parseQuick } from "../../public/quick.js";

const LOGIN_RE = /^[a-z0-9._-]{3,32}$/;
const TOKEN_DAYS = 120;
const MAX_FAILS = 10, LOCK_MS = 15 * 60 * 1000;

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
});
const fail = (status, error, message, extra) => json({ error, message, ...extra }, status);
const norm = (l) => String(l ?? "").trim().toLowerCase();

// ---------- Пароли и вход ----------
const hashPw = (pw, salt = crypto.randomBytes(16).toString("hex")) => ({ salt, hash: crypto.scryptSync(String(pw), salt, 64).toString("hex") });
const checkPw = (pw, u) => crypto.timingSafeEqual(crypto.scryptSync(String(pw ?? ""), u.salt, 64), Buffer.from(u.hash, "hex"));
const DUMMY = hashPw("dummy-password");

async function secretOf(st) {
  if (process.env.AUTH_SECRET) return process.env.AUTH_SECRET;
  let s = await st.get("meta/secret");
  if (!s) {
    s = crypto.randomBytes(32).toString("hex");
    const w = await st.set("meta/secret", s, { onlyIfNew: true });
    if (w?.modified === false) s = await st.get("meta/secret");
  }
  return s;
}
const hmac = async (st, data) => crypto.createHmac("sha256", await secretOf(st)).update(data).digest("base64url");
async function sign(st, u) {
  const p = Buffer.from(JSON.stringify({ l: u.login, v: u.v || 0, e: Date.now() + TOKEN_DAYS * 864e5 })).toString("base64url");
  return p + "." + (await hmac(st, p));
}
async function verify(st, req) {
  const t = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const [p, sig] = t.split(".");
  if (!p || !sig) return null;
  const good = await hmac(st, p);
  if (sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null;
  let d;
  try { d = JSON.parse(Buffer.from(p, "base64url").toString()); } catch { return null; }
  if (!d || d.e < Date.now()) return null;
  const u = await st.get("users/" + d.l, { type: "json" });
  if (!u || (u.v || 0) !== d.v || u.active === false) return null;
  return u;
}
function validNew(login, password) {
  if (!LOGIN_RE.test(login)) return "Логин: 3–32 латинские буквы, цифры, точка, дефис или подчёркивание.";
  if (String(password ?? "").length < 6) return "Пароль должен быть не короче 6 символов.";
  if (String(password).length > 200) return "Слишком длинный пароль.";
  return null;
}
const cleanProfile = (b) => ({
  name: String(b.name ?? "").trim().slice(0, 80),
  title: String(b.title ?? "").trim().slice(0, 80),
  dept: String(b.dept ?? "").trim().slice(0, 80),
});
async function createUser(st, login, password, role, profile = {}) {
  const u = {
    login, ...hashPw(password), role, v: 0, created: Date.now(), ...cleanProfile(profile),
    feed: crypto.randomBytes(18).toString("base64url"), notify: { tg: true, email: false },
  };
  if (!u.name) u.name = login;
  const w = await st.setJSON("users/" + login, u, { onlyIfNew: true });
  if (w?.modified === false) throw new HttpError(409, "taken", "Такой логин уже занят.");
  return u;
}
const meView = (u) => ({
  ...publicUser(u), email: u.email || "", notify: u.notify || { tg: true, email: false },
  feed: u.feed || "",
});

// ---------- Уведомления о событиях ----------
const fmtDate = (d) => (d ? humanDate(d) : "");
const who = (users, l) => esc(users.find((u) => u.login === l)?.name || l || "");
async function afterChange(kind, before, after, actor, users) {
  const get = (l) => users.find((u) => u.login === l);
  const managers = users.filter((u) => isManager(u) && u.active !== false);
  const jobs = [];
  if (kind === "tasks" && after) {
    if (after.assignee && after.assignee !== actor.login && after.assignee !== before?.assignee) {
      jobs.push(notifyUser(get(after.assignee), `📌 <b>Новая задача</b> от ${who(users, actor.login)}:\n${esc(after.title)}${after.due ? "\nСрок: " + esc(fmtDate(after.due)) + (after.dueTime ? " " + after.dueTime : "") : ""}`, "Новая задача: " + after.title));
    }
    if (after.status === "ceo" && before?.status !== "ceo") {
      jobs.push(notifyMany(users.filter((u) => u.role === "ceo" && u.login !== actor.login), `⏳ <b>Ждёт вашего решения:</b>\n${esc(after.title)}\nОт: ${who(users, actor.login)}`, "Ждёт решения: " + after.title));
    }
    if (before && after.status !== before.status && after.creator && after.creator !== actor.login && ["done", "ceo"].includes(after.status)) {
      const word = after.status === "done" ? "✅ Выполнена задача" : "⏳ Передана на решение CEO";
      jobs.push(notifyUser(get(after.creator), `${word}:\n${esc(after.title)}\n(${who(users, actor.login)})`, word + ": " + after.title));
    }
  }
  if (kind === "events" && after) {
    const added = (after.participants || []).filter((l) => l !== actor.login && !(before?.participants || []).includes(l));
    const moved = before && (before.date !== after.date || before.start !== after.start);
    const text = `${esc(after.title)}\n${esc(fmtDate(after.date))}${after.allDay ? ", весь день" : ", " + after.start + "–" + after.end}${after.place ? "\n" + esc(after.place) : ""}`;
    jobs.push(notifyMany(added.map(get), "📅 <b>Вас пригласили на встречу:</b>\n" + text, "Встреча: " + after.title));
    if (moved) jobs.push(notifyMany((after.participants || []).filter((l) => l !== actor.login && !added.includes(l)).map(get), "🔁 <b>Встреча перенесена:</b>\n" + text, "Перенос: " + after.title));
  }
  if (kind === "requests" && after && !before) {
    jobs.push(notifyMany(managers.filter((u) => u.login !== actor.login), `🙋 <b>Запрос на встречу</b> от ${who(users, actor.login)}:\n${esc(after.title)} (${after.duration} мин)${after.options?.length ? "\nВарианты: " + after.options.map((o) => esc(fmtDate(o.date)) + (o.start ? " " + o.start : "")).join("; ") : ""}`, "Запрос на встречу"));
  }
  await Promise.allSettled(jobs);
}

// ---------- Ответ бота в Telegram ----------
async function tgWebhook(st, req, settings) {
  const secret = req.headers.get("x-telegram-bot-api-secret-token") || "";
  if (!settings.tgSecret || secret !== settings.tgSecret) return new Response("forbidden", { status: 403 });
  let upd;
  try { upd = await req.json(); } catch { return new Response("ok"); }
  const msg = upd.message;
  const chatId = msg?.chat?.id;
  const text = String(msg?.text || "").trim();
  if (!chatId || !text || msg.chat.type !== "private") return new Response("ok");
  const users = await allUsers(st);
  let u = users.find((x) => String(x.tg) === String(chatId) && x.active !== false);

  const start = text.match(/^\/start(?:\s+(\S+))?/);
  if (start) {
    const code = start[1];
    const rec = code && /^[A-Za-z0-9_-]{6,40}$/.test(code) ? await st.get("tgcode/" + code, { type: "json" }) : null;
    if (rec && rec.exp > Date.now()) {
      const target = await st.get("users/" + rec.login, { type: "json" });
      if (target) {
        // Один чат — один аккаунт
        for (const other of users.filter((x) => String(x.tg) === String(chatId) && x.login !== target.login)) {
          other.tg = null; await st.setJSON("users/" + other.login, other);
        }
        target.tg = chatId;
        await st.setJSON("users/" + target.login, target);
        await st.delete("tgcode/" + code);
        await sendTelegram(chatId, `Готово, ${esc(target.name || target.login)}! Теперь сюда будут приходить напоминания о встречах, новые задачи и утренняя сводка.\n\n${HELP}`);
        return new Response("ok");
      }
    }
    await sendTelegram(chatId, u ? `Вы уже подключены как ${esc(u.name)}.\n\n${HELP}` : "Чтобы подключить бота, откройте сайт → <b>Настройки → Telegram</b> и нажмите «Подключить».");
    return new Response("ok");
  }
  if (!u) {
    await sendTelegram(chatId, "Этот чат не привязан к аккаунту. Откройте сайт → <b>Настройки → Telegram</b> и нажмите «Подключить».");
    return new Response("ok");
  }
  const tz = settings.tz;
  const today = partsAt(tz).date;
  const cols = await readAll(st);
  if (/^\/(today|сегодня)/i.test(text) || /^\/(tomorrow|завтра)/i.test(text)) {
    const d = /^\/(today|сегодня)/i.test(text) ? today : addDays(today, 1);
    const ext = isManager(u) ? await externalEvents(st, settings) : [];
    await sendTelegram(chatId, dayDigest(u, cols, users, settings, d, ext).html);
    return new Response("ok");
  }
  if (/^\/(tasks|задачи)/i.test(text)) {
    const mine = Object.values(cols.tasks.items).filter((t) => t.assignee === u.login && t.status !== "done")
      .sort((a, b) => (a.due || "9").localeCompare(b.due || "9"));
    await sendTelegram(chatId, mine.length ? "<b>Ваши открытые задачи:</b>\n" + mine.slice(0, 30).map((t) => `• ${esc(t.title)}${t.due ? " — до " + t.due.slice(8, 10) + "." + t.due.slice(5, 7) : ""}`).join("\n") : "Открытых задач нет 🎉");
    return new Response("ok");
  }
  if (/^\/(week|report|отчет|отчёт)/i.test(text) && isManager(u)) {
    await sendTelegram(chatId, weekReport(cols, users, settings, today).html);
    return new Response("ok");
  }
  if (text.startsWith("/")) { await sendTelegram(chatId, HELP); return new Response("ok"); }

  // Обычный текст → задача или встреча
  const q = parseQuick(text, { today, users: users.map(publicUser), me: u.login });
  if (!q.title) { await sendTelegram(chatId, "Не понял, что записать. " + HELP); return new Response("ok"); }
  const now = Date.now();
  if (q.type === "event" && isManager(u) && q.start) {
    const ev = { id: newId(), title: q.title, date: q.date, start: q.start, end: q.end, allDay: false, kind: "in", place: "", participants: q.participants || [], notes: "", private: false, remind: 15, creator: u.login, created: now, updated: now, updatedBy: u.login };
    await mutateCol(st, "events", (d) => { d.items[ev.id] = ev; });
    await afterChange("events", null, ev, u, users);
    await sendTelegram(chatId, `📅 Встреча добавлена:\n<b>${esc(ev.title)}</b>\n${esc(humanDate(ev.date))}, ${ev.start}–${ev.end}`);
  } else if (q.type === "event" && !isManager(u)) {
    const r = { id: newId(), title: q.title, duration: q.start && q.end ? toMin(q.end) - toMin(q.start) : 30, options: [{ date: q.date, start: q.start || "" }], note: "Из Telegram", participants: [], from: u.login, status: "new", created: now, updated: now };
    await mutateCol(st, "requests", (d) => { d.items[r.id] = r; });
    await afterChange("requests", null, r, u, users);
    await sendTelegram(chatId, `🙋 Запрос на встречу с директором отправлен: <b>${esc(r.title)}</b>. Ответ придёт сюда.`);
  } else {
    const t = { id: newId(), title: q.title, desc: "", assignee: q.assignee || u.login, due: q.due || "", dueTime: q.dueTime || "", prio: q.prio, status: "todo", tags: q.tags, watchers: [], comments: [], creator: u.login, created: now, updated: now, updatedBy: u.login };
    await mutateCol(st, "tasks", (d) => { d.items[t.id] = t; });
    await afterChange("tasks", null, t, u, users);
    await sendTelegram(chatId, `📌 Задача записана:\n<b>${esc(t.title)}</b>${t.assignee !== u.login ? "\nКому: " + who(users, t.assignee) : ""}${t.due ? "\nСрок: " + esc(humanDate(t.due)) : ""}`);
  }
  return new Response("ok");
}
const HELP = "Пишите задачи и встречи обычным текстом, например:\n• <i>подготовить отчёт до пятницы</i>\n• <i>завтра 15:00 встреча с банком</i>\n\nКоманды: /today — план на сегодня, /tomorrow — на завтра, /tasks — мои задачи, /week — отчёт за неделю.";

// ---------- Основной обработчик ----------
export default async (req) => {
  const st = store();
  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/api\/?/, "").replace(/\/$/, "");
  const m = req.method;
  try {
    const settings = await getSettings(st);

    // Публичные адреса: календарь для подписки и вебхук бота
    const feed = path.match(/^feed\/([a-z0-9._-]+)\/([A-Za-z0-9_-]+)\.ics$/);
    if (feed && m === "GET") {
      const u = await st.get("users/" + feed[1], { type: "json" });
      if (!u || !u.feed || u.active === false || u.feed.length !== feed[2].length || !crypto.timingSafeEqual(Buffer.from(u.feed), Buffer.from(feed[2]))) return new Response("not found", { status: 404 });
      const { data } = await readCol(st, "events");
      const from = addDays(partsAt(settings.tz).date, -60);
      const evs = Object.values(data.items).filter((e) => e.date >= from)
        .filter((e) => isManager(u) || (!e.private && ((e.participants || []).includes(u.login) || e.creator === u.login)));
      return new Response(buildIcs(evs, { tz: settings.tz, name: (settings.company ? settings.company + " · " : "") + "Расписание" }), {
        headers: { "content-type": "text/calendar; charset=utf-8", "cache-control": "no-store" },
      });
    }
    if (path === "tg/webhook" && m === "POST") return await tgWebhook(st, req, settings);

    let body = {};
    if (m !== "GET" && m !== "DELETE") {
      const raw = await req.text();
      if (raw.length > 400_000) return fail(413, "too_big", "Слишком много данных.");
      try { body = raw ? JSON.parse(raw) : {}; } catch { body = {}; }
      if (!body || typeof body !== "object") body = {};
    }

    if (path === "status" && m === "GET") {
      const { blobs } = await st.list({ prefix: "users/" });
      return json({ hasUsers: blobs.length > 0, company: settings.company });
    }
    if (path === "setup" && m === "POST") {
      const { blobs } = await st.list({ prefix: "users/" });
      if (blobs.length) return fail(403, "exists", "Владелец уже создан. Войдите по логину и паролю.");
      const login = norm(body.login);
      const bad = validNew(login, body.password);
      if (bad) return fail(400, "invalid", bad);
      const u = await createUser(st, login, body.password, "admin", body);
      if (body.company) await saveSettings(st, { company: String(body.company).trim().slice(0, 80) });
      return json({ token: await sign(st, u), me: meView(u) });
    }
    if (path === "login" && m === "POST") {
      const login = norm(body.login);
      const u = LOGIN_RE.test(login) ? await st.get("users/" + login, { type: "json" }) : null;
      if (!u || u.active === false) { checkPw(body.password, DUMMY); return fail(401, "bad_credentials", "Неверный логин или пароль."); }
      if (u.lockUntil && u.lockUntil > Date.now()) return fail(429, "locked", "Слишком много неудачных попыток. Попробуйте через 15 минут.");
      if (!checkPw(body.password, u)) {
        u.fails = (u.fails || 0) + 1;
        if (u.fails >= MAX_FAILS) { u.lockUntil = Date.now() + LOCK_MS; u.fails = 0; }
        await st.setJSON("users/" + login, u);
        return fail(401, "bad_credentials", "Неверный логин или пароль.");
      }
      if (u.fails || u.lockUntil) { u.fails = 0; u.lockUntil = 0; await st.setJSON("users/" + login, u); }
      return json({ token: await sign(st, u), me: meView(u) });
    }

    const me = await verify(st, req);
    if (!me) return fail(401, "unauthorized", "Сеанс истёк. Войдите снова.");

    // ----- Синхронизация: всё, что видит пользователь -----
    if (path === "sync" && m === "GET") {
      let known = {};
      try { known = JSON.parse(url.searchParams.get("revs") || "{}"); } catch { known = {}; }
      const cols = await readAll(st);
      const users = await allUsers(st);
      const out = { revs: {}, cols: {}, now: Date.now(), today: partsAt(settings.tz).date, time: partsAt(settings.tz).time };
      for (const k of KINDS) {
        out.revs[k] = cols[k].rev || 0;
        if (known[k] === out.revs[k]) continue;
        out.cols[k] = Object.values(cols[k].items).filter((it) => canSee(k, it, me)).map((it) => viewFor(k, it, me));
      }
      out.users = users.map(publicUser);
      out.me = meView(me);
      out.settings = {
        tz: settings.tz, company: settings.company, workStart: settings.workStart, workEnd: settings.workEnd,
        digestTime: settings.digestTime, reportDay: settings.reportDay, reportTime: settings.reportTime,
        hasTelegram: hasTelegram(), hasEmail: hasEmail(), tgReady: !!settings.tgSecret,
        icsImports: settings.icsImports.map((i) => ({ id: i.id, name: i.name, ...(me.role === "admin" ? { url: i.url } : {}) })),
      };
      const ext = await externalEvents(st, settings);
      out.external = isManager(me) ? ext : ext.map((e) => ({ id: e.id, date: e.date, start: e.start, end: e.end, allDay: e.allDay, title: "Занято", busy: true, external: e.external }));
      if (me.role === "admin") {
        out.icsStatus = {};
        await Promise.all(settings.icsImports.map(async (i) => {
          const c = await st.get("ics/" + i.id, { type: "json" });
          out.icsStatus[i.id] = c ? { fetched: c.fetched, error: c.error || "", count: c.events?.length || 0 } : null;
        }));
      }
      return json(out);
    }

    // ----- Свои данные -----
    if (path === "me" && m === "GET") return json({ me: meView(me) });
    if (path === "me" && m === "PUT") {
      Object.assign(me, cleanProfile({ ...me, ...body }));
      if (!me.name) me.name = me.login;
      if ("email" in body) {
        const e = String(body.email || "").trim().slice(0, 120);
        if (e && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return fail(400, "invalid", "Похоже, почта написана с ошибкой.");
        me.email = e;
      }
      if (body.notify && typeof body.notify === "object") me.notify = { tg: body.notify.tg !== false, email: body.notify.email === true };
      await st.setJSON("users/" + me.login, me);
      return json({ me: meView(me) });
    }
    if (path === "password" && m === "POST") {
      if (!checkPw(body.old, me)) return fail(403, "wrong_password", "Текущий пароль неверный.");
      const bad = validNew(me.login, body.password);
      if (bad) return fail(400, "invalid", bad);
      Object.assign(me, hashPw(body.password));
      me.v = (me.v || 0) + 1;
      await st.setJSON("users/" + me.login, me);
      return json({ token: await sign(st, me) });
    }
    if (path === "feed/regenerate" && m === "POST") {
      me.feed = crypto.randomBytes(18).toString("base64url");
      await st.setJSON("users/" + me.login, me);
      return json({ me: meView(me) });
    }
    if (path === "tg/link" && m === "POST") {
      if (!hasTelegram()) return fail(400, "no_bot", "Бот ещё не настроен. Попросите администратора добавить TELEGRAM_BOT_TOKEN.");
      const code = crypto.randomBytes(12).toString("base64url");
      await st.setJSON("tgcode/" + code, { login: me.login, exp: Date.now() + 30 * 60000 });
      const info = await tgCall("getMe", {});
      const bot = info?.result?.username || process.env.TELEGRAM_BOT_USERNAME || "";
      return json({ code, bot, link: bot ? `https://t.me/${bot}?start=${code}` : "" });
    }
    if (path === "tg/unlink" && m === "POST") {
      me.tg = null;
      await st.setJSON("users/" + me.login, me);
      return json({ me: meView(me) });
    }
    if (path === "notify/test" && m === "POST") {
      const ok = await notifyUser(me, "🔔 Проверка: уведомления работают.", "Проверка уведомлений");
      return ok ? json({ ok }) : fail(400, "not_sent", "Не удалось отправить. Подключите Telegram или почту в настройках.");
    }

    // ----- Задачи, встречи, запросы, протоколы -----
    const im = path.match(/^items\/(tasks|events|requests|protocols)(?:\/([A-Za-z0-9_-]{1,40}))?(?:\/(comment|accept|decline|make-tasks))?$/);
    if (im) {
      const [, kind, id, action] = im;
      const users = await allUsers(st);
      const known = new Set(users.map((u) => u.login));
      const now = Date.now();

      if (!id && m === "POST") {
        if (!canCreate(kind, me)) return fail(403, "forbidden", "Встречи добавляет ассистент или директор. Отправьте запрос на встречу.");
        const fields = cleanFields(kind, body.item || {}, known);
        const it = { ...defaults(kind, me), ...fields, id: newId(), creator: me.login, created: now, updated: now, updatedBy: me.login };
        if (kind === "requests") Object.assign(it, { from: me.login, status: "new" });
        if (kind === "tasks" && it.status === "done") it.doneAt = now;
        const bad = validateItem(kind, it);
        if (bad) return fail(400, "invalid", bad);
        await mutateCol(st, kind, (d) => {
          if (Object.keys(d.items).length >= 5000) throw new HttpError(413, "too_many", "Слишком много записей. Удалите старые.");
          d.items[it.id] = it;
        });
        await afterChange(kind, null, it, me, users);
        return json({ item: viewFor(kind, it, me) });
      }
      if (!id) return fail(404, "not_found", "Нет такого адреса.");

      if (!action && m === "PATCH") {
        let before, after;
        await mutateCol(st, kind, (d) => {
          const cur = d.items[id];
          if (!cur || !canSee(kind, cur, me)) throw new HttpError(404, "not_found", "Запись удалена или недоступна.");
          const allowed = editableFields(kind, cur, me);
          const fields = cleanFields(kind, body.patch || {}, known);
          if (allowed) for (const k of Object.keys(fields)) if (!allowed.includes(k)) delete fields[k];
          if (!Object.keys(fields).length && allowed && !allowed.length) throw new HttpError(403, "forbidden", "Это может изменить только автор или руководитель.");
          before = cur;
          after = { ...cur, ...fields, updated: now, updatedBy: me.login };
          if (kind === "tasks" && fields.status) {
            if (fields.status === "done" && cur.status !== "done") after.doneAt = now;
            if (fields.status !== "done") delete after.doneAt;
          }
          if (kind === "requests" && body.patch?.status === "cancelled" && cur.from === me.login) after.status = "cancelled";
          const bad = validateItem(kind, after);
          if (bad) throw new HttpError(400, "invalid", bad);
          d.items[id] = after;
        });
        await afterChange(kind, before, after, me, users);
        return json({ item: viewFor(kind, after, me) });
      }
      if (!action && m === "DELETE") {
        await mutateCol(st, kind, (d) => {
          const cur = d.items[id];
          if (!cur) return;
          if (!canDelete(kind, cur, me)) throw new HttpError(403, "forbidden", "Удалить может только автор или руководитель.");
          delete d.items[id];
        });
        return json({ ok: true });
      }
      if (kind === "tasks" && action === "comment" && m === "POST") {
        const text = String(body.text || "").trim().slice(0, 2000);
        if (!text) return fail(400, "invalid", "Пустой комментарий.");
        let task;
        await mutateCol(st, "tasks", (d) => {
          const cur = d.items[id];
          if (!cur || !canSee("tasks", cur, me)) throw new HttpError(404, "not_found", "Задача удалена или недоступна.");
          cur.comments = [...(cur.comments || []), { id: newId(), by: me.login, at: now, text }].slice(-100);
          cur.updated = now; cur.updatedBy = me.login;
          task = cur;
        });
        const targets = [task.assignee, task.creator, ...(task.watchers || [])].filter((l) => l && l !== me.login);
        await notifyMany(targets.map((l) => users.find((u) => u.login === l)), `💬 ${who(users, me.login)} к задаче «${esc(task.title)}»:\n${esc(text)}`, "Комментарий: " + task.title);
        return json({ item: task });
      }
      if (kind === "requests" && (action === "accept" || action === "decline") && m === "POST") {
        if (!isManager(me)) return fail(403, "forbidden", "Отвечать на запросы может ассистент или директор.");
        const reply = String(body.reply || "").trim().slice(0, 1000);
        let reqItem, ev = null;
        if (action === "accept") {
          const date = DATE_RE.test(body.date || "") ? body.date : "";
          const start = TIME_RE.test(body.start || "") ? body.start : "";
          if (!date || !start) return fail(400, "invalid", "Выберите дату и время.");
          const { data } = await readCol(st, "requests");
          const cur = data.items[id];
          if (!cur) return fail(404, "not_found", "Запрос удалён.");
          const end = TIME_RE.test(body.end || "") ? body.end : fromMin(toMin(start) + (cur.duration || 30));
          if (toMin(end) <= toMin(start)) return fail(400, "invalid", "Конец встречи должен быть позже начала.");
          ev = { ...defaults("events", me), id: newId(), title: cur.title, date, start, end, kind: "in", participants: [...new Set([cur.from, ...(cur.participants || [])])].filter((l) => known.has(l)), notes: cur.note || "", creator: me.login, created: now, updated: now, updatedBy: me.login, requestId: id };
          await mutateCol(st, "events", (d) => { d.items[ev.id] = ev; });
        }
        await mutateCol(st, "requests", (d) => {
          const cur = d.items[id];
          if (!cur) throw new HttpError(404, "not_found", "Запрос удалён.");
          Object.assign(cur, { status: action === "accept" ? "accepted" : "declined", reply, eventId: ev?.id || "", decidedBy: me.login, updated: now });
          reqItem = cur;
        });
        const from = users.find((u) => u.login === reqItem.from);
        await notifyUser(from, action === "accept"
          ? `✅ <b>Встреча назначена:</b> ${esc(reqItem.title)}\n${esc(humanDate(ev.date))}, ${ev.start}–${ev.end}${reply ? "\n" + esc(reply) : ""}`
          : `❌ <b>Запрос на встречу отклонён:</b> ${esc(reqItem.title)}${reply ? "\n" + esc(reply) : ""}`, "Ответ на запрос встречи");
        if (ev) await afterChange("events", null, { ...ev, participants: ev.participants.filter((l) => l !== reqItem.from) }, me, users);
        return json({ item: reqItem, event: ev });
      }
      if (kind === "protocols" && action === "make-tasks" && m === "POST") {
        const { data } = await readCol(st, "protocols");
        const p = data.items[id];
        if (!p || !canSee("protocols", p, me)) return fail(404, "not_found", "Протокол не найден.");
        if (editableFields("protocols", p, me)?.length === 0) return fail(403, "forbidden", "Создавать задачи может автор протокола или руководитель.");
        const todo = (p.decisions || []).filter((d) => !d.taskId);
        if (!todo.length) return json({ item: p, created: 0 });
        const made = todo.map((dcs) => ({
          ...defaults("tasks", me), id: newId(), title: dcs.text, assignee: dcs.assignee || me.login, due: dcs.due || "", prio: "mid",
          desc: `Решение встречи «${p.title}» (${p.date ? p.date.split("-").reverse().join(".") : ""})`, protocolId: p.id, decisionId: dcs.id,
          creator: me.login, created: now, updated: now, updatedBy: me.login,
        }));
        await mutateCol(st, "tasks", (d) => { for (const t of made) d.items[t.id] = t; });
        let saved;
        await mutateCol(st, "protocols", (d) => {
          const cur = d.items[id];
          if (!cur) throw new HttpError(404, "not_found", "Протокол удалён.");
          for (const t of made) { const dc = (cur.decisions || []).find((x) => x.id === t.decisionId); if (dc && !dc.taskId) dc.taskId = t.id; }
          cur.updated = now; saved = cur;
        });
        for (const t of made) await afterChange("tasks", null, t, me, users);
        return json({ item: saved, created: made.length, tasks: made });
      }
      return fail(404, "not_found", "Нет такого адреса.");
    }

    // ----- Администратор -----
    if (path.startsWith("admin/")) {
      if (me.role !== "admin") return fail(403, "forbidden", "Это может только администратор (ассистент).");
      if (path === "admin/users" && m === "GET") {
        const users = await allUsers(st);
        return json({ users: users.map((u) => ({ ...publicUser(u), email: u.email || "", created: u.created })).sort((a, b) => ROLES.indexOf(a.role) - ROLES.indexOf(b.role) || a.name.localeCompare(b.name)) });
      }
      if (path === "admin/users" && m === "POST") {
        const login = norm(body.login);
        const bad = validNew(login, body.password);
        if (bad) return fail(400, "invalid", bad);
        await createUser(st, login, body.password, ROLES.includes(body.role) ? body.role : "member", body);
        return json({ ok: true });
      }
      const target = body.login ? await st.get("users/" + norm(body.login), { type: "json" }) : null;
      if (path === "admin/update" && m === "POST") {
        if (!target) return fail(404, "not_found", "Нет такого аккаунта.");
        if (target.login === me.login && body.role && body.role !== "admin") return fail(400, "self", "Нельзя снять права администратора с себя.");
        Object.assign(target, cleanProfile({ ...target, ...body }));
        if (ROLES.includes(body.role)) target.role = body.role;
        if (typeof body.active === "boolean" && target.login !== me.login) { target.active = body.active; target.v = (target.v || 0) + 1; }
        await st.setJSON("users/" + target.login, target);
        return json({ ok: true });
      }
      if (path === "admin/reset" && m === "POST") {
        if (!target) return fail(404, "not_found", "Нет такого аккаунта.");
        const bad = validNew(target.login, body.password);
        if (bad) return fail(400, "invalid", bad);
        Object.assign(target, hashPw(body.password), { v: (target.v || 0) + 1, fails: 0, lockUntil: 0 });
        await st.setJSON("users/" + target.login, target);
        return json({ ok: true });
      }
      if (path === "admin/delete" && m === "POST") {
        if (!target) return fail(404, "not_found", "Нет такого аккаунта.");
        if (target.login === me.login) return fail(400, "self", "Свой аккаунт удалить нельзя.");
        await st.delete("users/" + target.login);
        return json({ ok: true });
      }
      if (path === "admin/settings" && m === "PUT") {
        const patch = {};
        if ("company" in body) patch.company = String(body.company || "").trim().slice(0, 80);
        if ("tz" in body) { if (!validTz(body.tz)) return fail(400, "invalid", "Неизвестный часовой пояс."); patch.tz = body.tz; }
        for (const k of ["workStart", "workEnd", "digestTime", "reportTime"]) if (k in body) {
          if (!TIME_RE.test(body[k] || "")) return fail(400, "invalid", "Время пишется так: 09:00.");
          patch[k] = body[k];
        }
        if ("reportDay" in body) patch.reportDay = Math.max(0, Math.min(7, parseInt(body.reportDay, 10) || 0));
        await saveSettings(st, patch);
        return json({ ok: true });
      }
      if (path === "admin/ics" && m === "POST") {
        const u = String(body.url || "").trim().replace(/^webcal:\/\//i, "https://");
        if (!/^https:\/\/[^\s]+$/i.test(u) || u.length > 1000) return fail(400, "invalid", "Нужна ссылка вида https://… на календарь в формате iCal (.ics).");
        const name = String(body.name || "").trim().slice(0, 60) || "Внешний календарь";
        if (settings.icsImports.length >= 5) return fail(400, "too_many", "Можно подключить не больше 5 календарей.");
        const imp = { id: newId(), name, url: u };
        await saveSettings(st, { icsImports: [...settings.icsImports, imp] });
        const s2 = await getSettings(st);
        const r = await refreshIcs(st, s2, true);
        return json({ ok: true, status: r[imp.id] });
      }
      if (path === "admin/ics/delete" && m === "POST") {
        await saveSettings(st, { icsImports: settings.icsImports.filter((i) => i.id !== body.id) });
        await st.delete("ics/" + String(body.id || "x"));
        return json({ ok: true });
      }
      if (path === "admin/ics/refresh" && m === "POST") return json({ status: await refreshIcs(st, settings, true) });
      if (path === "admin/tg/setup" && m === "POST") {
        if (!hasTelegram()) return fail(400, "no_bot", "Добавьте переменную TELEGRAM_BOT_TOKEN в настройках Netlify и выложите сайт заново.");
        const secret = settings.tgSecret || crypto.randomBytes(24).toString("base64url");
        const hook = `${url.origin}/api/tg/webhook`;
        const r = await tgCall("setWebhook", { url: hook, secret_token: secret, allowed_updates: ["message"], drop_pending_updates: true });
        if (!r?.ok) return fail(400, "tg_error", "Telegram ответил ошибкой: " + (r?.description || "нет ответа") + ". Проверьте токен бота.");
        await saveSettings(st, { tgSecret: secret });
        await tgCall("setMyCommands", { commands: [
          { command: "today", description: "План на сегодня" }, { command: "tomorrow", description: "План на завтра" },
          { command: "tasks", description: "Мои задачи" }, { command: "week", description: "Отчёт за неделю" },
        ] });
        const info = await tgCall("getMe", {});
        return json({ ok: true, bot: info?.result?.username || "" });
      }
      if (path === "admin/report/send" && m === "POST") {
        const cols = await readAll(st);
        const users = await allUsers(st);
        const day = DATE_RE.test(body.date || "") ? body.date : partsAt(settings.tz).date;
        const rep = weekReport(cols, users, settings, day);
        const targets = users.filter((u) => u.role === "ceo" && u.active !== false);
        if (!targets.length) return fail(400, "no_ceo", "Нет аккаунта с ролью «Генеральный директор».");
        const ok = await Promise.all(targets.map((u) => notifyUser(u, rep.html, "Отчёт за неделю")));
        return ok.some(Boolean) ? json({ ok: true }) : fail(400, "not_sent", "Не удалось отправить: у директора не подключены Telegram или почта.");
      }
    }
    return fail(404, "not_found", "Нет такого адреса.");
  } catch (e) {
    if (e instanceof HttpError) return fail(e.status, e.code, e.message, e.extra);
    console.error(e);
    return fail(500, "server", "Ошибка сервера. Попробуйте ещё раз.");
  }
};

function defaults(kind, me) {
  if (kind === "tasks") return { title: "", desc: "", assignee: me.login, due: "", dueTime: "", prio: "low", status: "todo", tags: [], watchers: [], comments: [] };
  if (kind === "events") return { title: "", date: "", start: "", end: "", allDay: false, kind: "in", place: "", participants: [], notes: "", private: false, remind: 15 };
  if (kind === "requests") return { title: "", duration: 30, options: [], note: "", participants: [] };
  if (kind === "protocols") return { title: "", date: "", eventId: "", participants: [me.login], notes: "", decisions: [] };
  return {};
}

export const config = { path: "/api/*" };
