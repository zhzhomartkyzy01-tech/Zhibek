// Быстрая запись одной строкой. Используется и на сайте, и в Telegram-боте.
//   «завтра 15:00 встреча с банком»            → встреча
//   «пт 10:00-11:30 звонок инвестору @daniyar» → встреча с участником
//   «подготовить отчёт до пятницы @madina !»   → задача Мадине, срочно
//   «задача: позвонить юристу 15.12 #договор»  → задача с тегом
// Понимает русский и немного казахского. Ничего не отправляет наружу.

const pad = (n) => String(n).padStart(2, "0");
const addDays = (date, n) => {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const dowOf = (date) => {
  const w = new Date(date + "T00:00:00Z").getUTCDay();
  return w === 0 ? 7 : w;
};
const toMin = (t) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
const fromMin = (n) => { n = Math.max(0, Math.min(1439, n)); return pad(Math.floor(n / 60)) + ":" + pad(n % 60); };

const L = "[a-zа-яёәғқңөұүһі0-9_]"; // «буква» для границ слова
const B = `(?<!${L})`, E = `(?!${L})`;
const rx = (s, f = "i") => new RegExp(s, f + "u");

const WEEKDAYS = [
  [1, "понедельник[а-я]*|пн|пон|дүйсенбі"],
  [2, "вторник[а-я]*|вт|сейсенбі"],
  [3, "сред[а-я]*|ср|сәрсенбі"],
  [4, "четверг[а-я]*|чт|бейсенбі"],
  [5, "пятниц[а-я]*|пт|жұма"],
  [6, "суббот[а-я]*|сб|сенбі"],
  [7, "воскресень[а-я]*|вс|жексенбі"],
];
const MONTHS = [
  "янв[а-я]*|қаңтар", "фев[а-я]*|ақпан", "мар[а-я]*|наурыз", "апр[а-я]*|сәуір", "ма[яй]|мамыр", "июн[а-я]*|маусым",
  "июл[а-я]*|шілде", "авг[а-я]*|тамыз", "сен[а-я]*|қыркүйек", "окт[а-я]*|қазан", "ноя[а-я]*|қараша", "дек[а-я]*|желтоқсан",
];
const EVENT_WORDS = rx(`${B}(встреч[а-я]*|звон[а-я]*|созвон[а-я]*|совещани[а-я]*|планёрк[а-я]*|планерк[а-я]*|собрани[а-я]*|обед|ужин|завтрак|перел[её]т|рейс|мероприяти[а-я]*|интервью|собеседовани[а-я]*|переговор[а-я]*|кездесу|zoom|зум)${E}`);

const PREP = "(?:(?:в|во|до|к|ко|на|по|с|со|дейін|ге|не\\s+позже)\\s+)?";

export function parseQuick(input, { today, users = [], me = "" } = {}) {
  let s = " " + String(input || "").replace(/\s+/g, " ").trim() + " ";
  const res = { type: null, title: "", date: null, start: null, end: null, duration: null, prio: null, mentions: [], unknown: [], tags: [], forced: false };
  const cut = (m) => { s = s.slice(0, m.index) + " " + s.slice(m.index + m[0].length); };

  // Тип задаётся явно в начале строки
  let m = s.match(rx(`^\\s*(задача|задачу|тапсырма|todo|сделать)\\s*[:\\-—]?\\s`));
  if (m) { res.type = "task"; res.forced = true; cut(m); }
  else if ((m = s.match(rx(`^\\s*(событие|встреча|в календарь)\\s*:\\s`)))) { res.type = "event"; res.forced = true; cut(m); }

  // @упоминания
  const uList = users.map((u) => ({ login: u.login, names: [u.login, ...(String(u.name || "").toLowerCase().split(/\s+/))].filter(Boolean) }));
  s = s.replace(rx(`(^|\\s)@([a-zа-яёәғқңөұүһі0-9._-]+)`, "gi"), (all, sp, name) => {
    const n = name.toLowerCase().replace(/[.,]$/, "");
    const hit = uList.find((u) => u.login === n) || uList.find((u) => u.names.some((x) => x === n)) ||
      uList.find((u) => u.names.some((x) => n.length >= 3 && x.startsWith(n.slice(0, Math.max(3, n.length - 2)))));
    if (hit) { if (!res.mentions.includes(hit.login)) res.mentions.push(hit.login); }
    else res.unknown.push(name);
    return " ";
  });

  // #теги
  s = s.replace(rx(`(^|\\s)#([a-zа-яёәғқңөұүһі0-9_-]+)`, "gi"), (all, sp, t) => { res.tags.push(t.toLowerCase()); return " "; });

  // Приоритет
  s = s.replace(rx(`(^|\\s)(!{1,3}|!?срочно|!?шұғыл|!?важно|!?маңызды)(?=\\s|$)`, "gi"), (all, sp, p) => {
    const v = p.replace("!", "").toLowerCase();
    if (v === "важно" || v === "маңызды") { if (res.prio !== "high") res.prio = "mid"; }
    else res.prio = "high";
    return " ";
  });

  // ---------- Даты ----------
  const setDate = (d) => { if (!res.date) res.date = d; };
  const t = today;

  if ((m = s.match(rx(`${B}через\\s+(\\d+|один|одну|два|две|три|пару)?\\s*(дн[а-я]*|день|недел[а-я]*|месяц[а-я]*)${E}`)))) {
    const words = { один: 1, одну: 1, два: 2, две: 2, три: 3, пару: 2 };
    const n = m[1] ? (words[m[1].toLowerCase()] || +m[1]) : 1;
    const unit = m[2].toLowerCase();
    if (unit.startsWith("недел")) setDate(addDays(t, 7 * n));
    else if (unit.startsWith("месяц")) {
      const d = new Date(t + "T00:00:00Z"); d.setUTCMonth(d.getUTCMonth() + n); setDate(d.toISOString().slice(0, 10));
    } else setDate(addDays(t, n));
    cut(m);
  }
  if ((m = s.match(rx(`${B}${PREP}(послезавтра|бүрсігүні)${E}`)))) { setDate(addDays(t, 2)); cut(m); }
  if ((m = s.match(rx(`${B}${PREP}(сегодня|бүгін)${E}`)))) { setDate(t); cut(m); }
  if ((m = s.match(rx(`${B}${PREP}(завтра|ертең)${E}`)))) { setDate(addDays(t, 1)); cut(m); }
  if ((m = s.match(rx(`${B}${PREP}(конц[а-я]*|конец)\\s+(недел[а-я]*|месяц[а-я]*)${E}`)))) {
    if (m[2].toLowerCase().startsWith("недел")) setDate(addDays(t, 5 - dowOf(t) >= 0 ? 5 - dowOf(t) : 0));
    else { const d = new Date(t + "T00:00:00Z"); d.setUTCMonth(d.getUTCMonth() + 1, 0); setDate(d.toISOString().slice(0, 10)); }
    cut(m);
  }
  // «в следующий вторник», «во вторник», «до пятницы»
  for (const [n, re] of WEEKDAYS) {
    m = s.match(rx(`${B}${PREP}(следующ[а-я]*\\s+)?(${re})${E}`));
    if (!m) continue;
    let diff = (n - dowOf(t) + 7) % 7;
    if (m[1]) diff = 8 - dowOf(t) + (n - 1); // «следующий …» — день следующей недели
    setDate(addDays(t, diff));
    cut(m);
    break;
  }
  if ((m = s.match(rx(`${B}${PREP}(следующ[а-я]*)\\s+(недел[а-я]*)${E}`)))) { setDate(addDays(t, 8 - dowOf(t))); cut(m); }
  // 15.12 / 15.12.2026 / 15/12
  if ((m = s.match(rx(`${B}${PREP}(\\d{1,2})[./](\\d{1,2})(?:[./](\\d{2,4}))?${E}`)))) {
    const d = +m[1], mo = +m[2];
    if (d >= 1 && d <= 31 && mo >= 1 && mo <= 12) {
      let y = m[3] ? +m[3] : +t.slice(0, 4);
      if (y < 100) y += 2000;
      let date = `${y}-${pad(mo)}-${pad(d)}`;
      if (!m[3] && date < t) date = `${y + 1}-${pad(mo)}-${pad(d)}`;
      setDate(date);
      cut(m);
    }
  }
  // 15 декабря
  for (let i = 0; i < 12 && !res.date; i++) {
    m = s.match(rx(`${B}${PREP}(\\d{1,2})\\s+(${MONTHS[i]})${E}`));
    if (!m) continue;
    const y = +t.slice(0, 4);
    let date = `${y}-${pad(i + 1)}-${pad(+m[1])}`;
    if (date < t) date = `${y + 1}-${pad(i + 1)}-${pad(+m[1])}`;
    setDate(date);
    cut(m);
  }

  // ---------- Время ----------
  const hm = (h, mi, part, bare) => {
    h = +h; mi = +(mi || 0);
    if (part && /дня|вечера|кеш/i.test(part) && h < 12) h += 12;
    if (bare && !part && h >= 1 && h <= 7) h += 12; // «в 3» — это 15:00
    if (h > 23 || mi > 59) return null;
    return pad(h) + ":" + pad(mi);
  };
  const PART = "(?:\\s*(утра|дня|вечера|таңертең|кешке))?";
  // 10:00-11:30, с 10 до 12, 10-12:30
  if ((m = s.match(rx(`${B}(?:с|со|сағат)?\\s*(\\d{1,2})(?::(\\d{2}))?\\s*(?:-|–|—|до)\\s*(\\d{1,2})(?::(\\d{2}))?${PART}${E}`))) && (m[2] || m[4] || /^\s*(с|со)\s/i.test(m[0]) || /до/.test(m[0]))) {
    const a = hm(m[1], m[2], m[5], !m[2]), b = hm(m[3], m[4], m[5], !m[4]);
    if (a && b && toMin(b) > toMin(a)) { res.start = a; res.end = b; cut(m); }
  }
  if (!res.start && (m = s.match(rx(`${B}(?:в|во|к|на|сағат)?\\s*(\\d{1,2}):(\\d{2})${PART}${E}`)))) {
    const a = hm(m[1], m[2], m[3]); if (a) { res.start = a; cut(m); }
  }
  if (!res.start && (m = s.match(rx(`${B}(?:в|во|к|сағат)\\s+(\\d{1,2})(?:\\s*(?:ч|час[а-я]*))?${PART}${E}`)))) {
    const a = hm(m[1], 0, m[2], true); if (a) { res.start = a; cut(m); }
  }
  // Длительность: «на 30 минут», «на полчаса», «на 1,5 часа»
  if ((m = s.match(rx(`${B}на\\s+(полчаса|час|(\\d+(?:[.,]\\d+)?)\\s*(мин[а-я]*|м|ч|час[а-я]*))${E}`)))) {
    let mins;
    if (m[1].toLowerCase() === "полчаса") mins = 30;
    else if (m[1].toLowerCase() === "час") mins = 60;
    else mins = Math.round(parseFloat(m[2].replace(",", ".")) * (/^м/i.test(m[3]) ? 1 : 60));
    if (mins > 0 && mins <= 720) { res.duration = mins; cut(m); }
  }

  // ---------- Тип и название ----------
  if (!res.type) res.type = res.start ? "event" : (EVENT_WORDS.test(s) && res.date ? "event" : "task");
  if (res.type === "event") {
    if (!res.date) res.date = today;
    if (res.start && !res.end) res.end = fromMin(toMin(res.start) + (res.duration || 60));
  }
  let title = s.replace(/\s+/g, " ").trim()
    .replace(rx(`^(?:до|к|на|в|по|с)\\s+`), "")
    .replace(rx(`\\s+(?:до|к|на|в|по|с|и)$`), "")
    .replace(/^[\s,.:;—–-]+|[\s,.:;—–-]+$/g, "");
  res.title = title ? title[0].toUpperCase() + title.slice(1) : "";
  if (!res.prio) res.prio = "low";
  if (res.type === "task") {
    res.assignee = res.mentions[0] || me;
    res.due = res.date || null;
    res.dueTime = res.start || null;
  } else {
    res.participants = res.mentions.slice();
  }
  return res;
}
