// Обновление подключённых внешних календарей (Google, Outlook, iCloud по ссылке .ics).
import { parseIcs } from "./ics.mjs";
import { partsAt, addDays } from "./time.mjs";

const STALE_MS = 15 * 60 * 1000;

export async function refreshIcs(st, settings, force = false) {
  const status = {};
  const today = partsAt(settings.tz).date;
  await Promise.all(settings.icsImports.map(async (imp) => {
    const cur = await st.get("ics/" + imp.id, { type: "json" });
    if (!force && cur?.fetched && Date.now() - cur.fetched < STALE_MS) { status[imp.id] = { ok: !cur.error, count: cur.events?.length || 0 }; return; }
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 10000);
      const r = await fetch(imp.url, { signal: ctrl.signal, redirect: "follow", headers: { accept: "text/calendar, */*" } });
      clearTimeout(timer);
      if (!r.ok) throw new Error("Календарь ответил кодом " + r.status);
      const text = await r.text();
      if (text.length > 8_000_000) throw new Error("Календарь слишком большой");
      if (!text.includes("BEGIN:VCALENDAR")) throw new Error("По ссылке не календарь .ics");
      const events = parseIcs(text, { siteTz: settings.tz, fromDate: addDays(today, -31), toDate: addDays(today, 120), source: imp.id }).slice(0, 3000);
      await st.setJSON("ics/" + imp.id, { fetched: Date.now(), events, error: "" });
      status[imp.id] = { ok: true, count: events.length };
    } catch (e) {
      const msg = e.name === "AbortError" ? "Календарь не ответил за 10 секунд" : String(e.message || e).slice(0, 200);
      await st.setJSON("ics/" + imp.id, { fetched: Date.now(), events: cur?.events || [], error: msg });
      status[imp.id] = { ok: false, error: msg };
    }
  }));
  return status;
}
