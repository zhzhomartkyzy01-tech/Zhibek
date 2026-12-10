// Запускается Netlify каждые 5 минут:
//  - напоминания о встречах (за N минут до начала);
//  - утренняя сводка каждому сотруднику;
//  - отчёт за неделю директору;
//  - обновление внешних календарей.
import { store, readAll, allUsers, getSettings, isManager, viewFor, externalEvents, dayDigest, weekReport } from "../lib/core.mjs";
import { partsAt, wallToUtc, addDays, dow, weekStart, toMin } from "../lib/time.mjs";
import { refreshIcs } from "../lib/sync-ics.mjs";
import { esc, notifyUser, hasTelegram, hasEmail } from "../lib/notify.mjs";

// Отметка «уже отправлено» — атомарно, чтобы не слать дважды
async function once(st, key) {
  const w = await st.set("sent/" + key, String(Date.now()), { onlyIfNew: true });
  return w?.modified !== false;
}

export default async () => {
  const st = store();
  const settings = await getSettings(st);
  const tz = settings.tz;
  const now = Date.now();
  const p = partsAt(tz, now);
  const today = p.date;

  try { await refreshIcs(st, settings); } catch (e) { console.error("ics", e); }
  if (!hasTelegram() && !hasEmail()) return new Response("no channels");

  const [cols, users] = await Promise.all([readAll(st), allUsers(st)]);
  const active = users.filter((u) => u.active !== false);
  const byLogin = Object.fromEntries(active.map((u) => [u.login, u]));
  const managers = active.filter(isManager);

  // 1. Напоминания о встречах
  for (const e of Object.values(cols.events.items)) {
    if (e.allDay || !e.remind || (e.date !== today && e.date !== addDays(today, 1))) continue;
    const startMs = wallToUtc(e.date, e.start, tz);
    if (now < startMs - e.remind * 60000 || now >= startMs) continue;
    if (!(await once(st, `ev/${e.date}/${e.id}/${e.start}`))) continue;
    const mins = Math.max(1, Math.round((startMs - now) / 60000));
    const targets = new Set([...(e.participants || []), ...managers.map((u) => u.login)]);
    for (const l of targets) {
      const u = byLogin[l];
      if (!u) continue;
      const v = viewFor("events", e, u);
      if (v.busy) continue;
      await notifyUser(u, `⏰ Через ${mins} мин: <b>${esc(v.title)}</b>\n${v.start}–${v.end}${v.place ? " · " + esc(v.place) : ""}`, "Скоро встреча: " + v.title);
    }
  }

  // 2. Утренняя сводка (окно 30 минут после назначенного времени)
  const dMin = toMin(settings.digestTime);
  if (p.min >= dMin && p.min < dMin + 30 && dow(today) <= 6) {
    const ext = await externalEvents(st, settings);
    for (const u of active) {
      const d = dayDigest(u, cols, users, settings, today, ext);
      if (d.empty && !isManager(u)) continue;
      if (!(await once(st, `digest/${today}/${u.login}`))) continue;
      await notifyUser(u, "☀️ Доброе утро! " + d.html, "План на сегодня");
    }
  }

  // 3. Отчёт за неделю директору
  const rMin = toMin(settings.reportTime);
  if (settings.reportDay && dow(today) === settings.reportDay && p.min >= rMin && p.min < rMin + 30) {
    if (await once(st, `week/${weekStart(today)}`)) {
      const rep = weekReport(cols, users, settings, today);
      for (const u of active.filter((x) => x.role === "ceo" || x.role === "admin")) await notifyUser(u, rep.html, "Отчёт за неделю");
    }
  }

  // 4. Уборка старых отметок
  if (p.min < 10) {
    const { blobs } = await st.list({ prefix: "sent/" });
    const old = addDays(today, -3);
    for (const b of blobs) {
      const m = b.key.match(/(\d{4}-\d{2}-\d{2})/);
      if (m && m[1] < old) await st.delete(b.key);
    }
    const codes = await st.list({ prefix: "tgcode/" });
    for (const b of codes.blobs) {
      const c = await st.get(b.key, { type: "json" });
      if (!c || c.exp < now) await st.delete(b.key);
    }
  }
  return new Response("ok");
};

export const config = { schedule: "*/5 * * * *" };
