// Сервер «Согласование счетов на оплату». Хранилище: Netlify Blobs, store "approvals".
//
// Записи:  users/<login>   — сотрудник: ФИО, должность, хеш пароля, роли
//          req/<id>        — заявка (счёт): поля, файлы, согласующие, история, оплата
//          files/<id>      — файл (скан счёта или платёжка), метаданные: имя, тип, владелец
//          meta/counter    — сквозной номер заявок
//          task/<id>       — задача финотдела: что сделать, исполнитель, срок, повтор, статус
//          ar/<id>         — дебиторка: счёт, выставленный клиенту, условия оплаты, АВР, поступления
//          meta/rates/<день> — курсы НБ РК на день (для пересчёта в тенге)
//          meta/arcounter  — номер счетов клиентам;  meta/cash — остаток денег на счетах (для прогноза)
//
// Роли: admin (раздаёт логины и пароли), approver (можно выбрать согласующим),
//       accountant (бухгалтерия: видит все заявки и отмечает оплату). Создавать заявки может каждый.
import { getStore } from "@netlify/blobs";
import crypto from "node:crypto";
import { buildStamped, checkPdf, EXP_TYPES, EXP_CATS } from "../../lib/pdf.mjs";
import { arCalc, TERMS } from "../../lib/ar.mjs";

const LOGIN_RE = /^[a-z0-9._-]{3,32}$/;
const ID_RE = /^[a-z0-9]{10,40}$/;
const TOKEN_DAYS = 30;
const MAX_FAILS = 10, LOCK_MS = 15 * 60 * 1000;
const MAX_FILE = 4 * 1024 * 1024;      // лимит Netlify Functions ~6 МБ на запрос и ответ
const MAX_TOTAL = 4 * 1024 * 1024;
const MAX_FILES = 10;
const CURRENCIES = ["KZT", "USD", "EUR", "RUB", "CNY"];
const URGENCIES = ["normal", "urgent", "asap"];

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
const fail = (status, error, message) => json({ error, message }, status);
const norm = (l) => String(l ?? "").trim().toLowerCase();
const clean = (s, max) => String(s ?? "").replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, "").trim().slice(0, max);
const newId = () => Date.now().toString(36) + crypto.randomBytes(6).toString("hex");

const hashPw = (pw, salt = crypto.randomBytes(16).toString("hex")) => ({
  salt,
  hash: crypto.scryptSync(String(pw), salt, 64).toString("hex"),
});
const checkPw = (pw, u) => {
  const h = crypto.scryptSync(String(pw ?? ""), u.salt, 64);
  return crypto.timingSafeEqual(h, Buffer.from(u.hash, "hex"));
};
const DUMMY = hashPw("dummy-password");

class HttpError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}
const bad = (msg) => { throw new HttpError(400, "invalid", msg); };

async function secretOf(st) {
  if (process.env.AUTH_SECRET) return process.env.AUTH_SECRET;
  let s = await st.get("meta/secret");
  if (!s) {
    s = crypto.randomBytes(32).toString("hex");
    await st.set("meta/secret", s, { onlyIfNew: true });
    s = await st.get("meta/secret");
  }
  return s;
}
async function sign(st, u) {
  const p = Buffer.from(JSON.stringify({ l: u.login, v: u.v || 0, e: Date.now() + TOKEN_DAYS * 864e5 })).toString("base64url");
  const sig = crypto.createHmac("sha256", await secretOf(st)).update(p).digest("base64url");
  return p + "." + sig;
}
async function verify(st, req) {
  const t = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const [p, sig] = t.split(".");
  if (!p || !sig) return null;
  const good = crypto.createHmac("sha256", await secretOf(st)).update(p).digest("base64url");
  if (sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null;
  let d;
  try { d = JSON.parse(Buffer.from(p, "base64url").toString()); } catch { return null; }
  if (!d || d.e < Date.now()) return null;
  const u = await st.get("users/" + d.l, { type: "json" });
  if (!u || u.blocked || (u.v || 0) !== d.v) return null;
  return u;
}

// Безопасное изменение записи: если двое нажали одновременно, второй перечитает и применит заново.
async function mutate(st, key, fn) {
  for (let i = 0; i < 8; i++) {
    const cur = await st.getWithMetadata(key, { type: "json" });
    if (!cur) throw new HttpError(404, "not_found", "Заявка не найдена.");
    const data = cur.data;
    const res = await fn(data);
    if (res === false) return data;
    const w = await st.setJSON(key, data, { onlyIfMatch: cur.etag });
    if (w?.modified !== false) return data;
    await new Promise((r) => setTimeout(r, 40 + Math.random() * 120));
  }
  throw new HttpError(409, "busy", "Заявку одновременно меняют другие. Попробуйте ещё раз.");
}
async function nextNo(st, key = "meta/counter") {
  for (let i = 0; i < 20; i++) {
    const cur = await st.getWithMetadata(key, { type: "json" });
    const n = (cur?.data?.n || 0) + 1;
    const w = cur
      ? await st.setJSON(key, { n }, { onlyIfMatch: cur.etag })
      : await st.setJSON(key, { n }, { onlyIfNew: true });
    if (w?.modified !== false) return n;
    await new Promise((r) => setTimeout(r, 30 + Math.random() * 100));
  }
  throw new HttpError(409, "busy", "Попробуйте ещё раз.");
}

async function allUsers(st) {
  const { blobs } = await st.list({ prefix: "users/" });
  const out = await Promise.all(blobs.map((b) => st.get(b.key, { type: "json" })));
  return out.filter(Boolean);
}
const publicUser = (u) => ({
  login: u.login, name: u.name, position: u.position || "",
  admin: !!u.admin, approver: !!u.approver, accountant: !!u.accountant, director: !!u.director, blocked: !!u.blocked, created: u.created,
  companies: Array.isArray(u.companies) ? u.companies : [],
  tg: !!u.tg,
});
function validLogin(login) { if (!LOGIN_RE.test(login)) bad("Логин: 3–32 латинские буквы, цифры, точка, дефис или подчёркивание."); }
function validPw(pw) {
  if (String(pw ?? "").length < 6) bad("Пароль должен быть не короче 6 символов.");
  if (String(pw).length > 200) bad("Слишком длинный пароль.");
}

async function readAllReqs(st, prefix = "req/") {
  const { blobs } = await st.list({ prefix });
  const out = [];
  for (let i = 0; i < blobs.length; i += 150) {
    const part = await Promise.all(blobs.slice(i, i + 150).map((b) => st.get(b.key, { type: "json" })));
    out.push(...part.filter(Boolean));
  }
  return out;
}

// ---- задачи финотдела ----
const TASK_ST = { new: "Новая", work: "В работе", check: "На проверке", done: "Готово" };
const REPEATS = { none: "Без повтора", monthly: "Каждый месяц", quarterly: "Каждый квартал", yearly: "Каждый год" };
const isChief = (u) => !!(u.admin || (u.accountant && u.approver));
const seesTasks = (u) => !!(u.admin || u.accountant);
const canSeeTask = (u, t) => isChief(u) || t.assignee === u.login || t.author === u.login;
function readTask(b) {
  const title = clean(b.title, 200);
  if (!title) bad("Напишите, что нужно сделать.");
  if (!DATE_RE.test(String(b.due || ""))) bad("Укажите срок.");
  return {
    title, descr: clean(b.descr, 3000), due: b.due, cat: clean(b.cat, 60),
    prio: b.prio === "high" ? "high" : "normal",
    repeat: REPEATS[b.repeat] ? b.repeat : "none",
  };
}
function nextDue(due, repeat) {
  const [y, m, d] = due.split("-").map(Number);
  const add = repeat === "monthly" ? 1 : repeat === "quarterly" ? 3 : 12;
  const t = new Date(Date.UTC(y, m - 1 + add, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(d, last));
  return t.toISOString().slice(0, 10);
}
const DL_TO = ["Налоговая", "Банк", "Статистика", "Учредители", "Другое"];
const DL_FREQ = ["monthly", "quarterly", "yearly", "once"];
function readDeadline(d) {
  const name = clean(d.name, 200);
  if (!name) bad("Укажите название отчёта.");
  const freq = DL_FREQ.includes(d.freq) ? d.freq : "monthly";
  const out = {
    id: ID_RE.test(String(d.id || "")) ? d.id : newId(), name, to: DL_TO.includes(d.to) ? d.to : "Другое",
    freq, day: intIn(d.day, 1, 31, 15), after: intIn(d.after, 0, 3, 1), month: intIn(d.month, 1, 12, 3),
    date: DATE_RE.test(String(d.date || "")) ? d.date : "", shift: d.shift !== false,
    owner: LOGIN_RE.test(String(d.owner || "")) ? d.owner : "", note: clean(d.note, 500), lead: intIn(d.lead, 0, 60, 5),
  };
  if (freq === "once" && !out.date) bad("Укажите дату для разового срока.");
  return out;
}
const taskSum = (t) => ({
  id: t.id, no: t.no, title: t.title, due: t.due, cat: t.cat, prio: t.prio, repeat: t.repeat, status: t.status,
  assignee: t.assignee, assigneeName: t.assigneeName, author: t.author, authorName: t.authorName,
  created: t.created, updated: t.updated, doneAt: t.doneAt || 0, doneLate: !!t.doneLate, files: (t.files || []).length,
  comments: (t.history || []).filter((h) => h.action === "comment").length, dlKey: t.dlKey || "",
});
// ---- дебиторка ----
const TZ = process.env.TIME_ZONE || "Asia/Almaty";
const todayIso = () => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

// Официальные курсы Национального банка РК на дату (RSS nationalbank.kz). Храним по дням:
// meta/rates/<YYYY-MM-DD>; если сайт НБ недоступен — отдаём последний сохранённый курс.
const RATE_CURS = ["USD", "EUR", "RUB", "CNY"];
function parseNbRates(xml) {
  const rates = {};
  for (const it of String(xml).split(/<item>/i).slice(1)) {
    const code = (it.match(/<title>\s*([A-Z]{3})\s*<\/title>/i) || [])[1];
    const val = Number(((it.match(/<description>\s*([\d.,]+)\s*<\/description>/i) || [])[1] || "").replace(",", "."));
    const q = Number((it.match(/<quant>\s*(\d+)\s*<\/quant>/i) || [])[1] || 1) || 1;
    if (code && RATE_CURS.includes(code.toUpperCase()) && val > 0) rates[code.toUpperCase()] = Math.round((val / q) * 10000) / 10000;
  }
  return rates;
}
async function getRates(st) {
  const day = todayIso();
  const cached = await st.get("meta/rates/" + day, { type: "json" });
  if (cached) return cached;
  // Не стучимся к НБ чаще раза в 30 минут, если прошлая попытка не удалась
  const fail = await st.get("meta/rates/fail", { type: "json" });
  if (!(fail && fail.day === day && Date.now() - fail.at < 30 * 60 * 1000)) try {
    const [y, mo, d] = day.split("-");
    const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 3000);
    const res = await fetch("https://nationalbank.kz/rss/get_rates.cfm?fdate=" + d + "." + mo + "." + y, { signal: ctl.signal });
    clearTimeout(tm);
    const rates = parseNbRates(await res.text());
    if (rates.USD) {
      const out = { date: day, rates, at: Date.now() };
      await st.setJSON("meta/rates/" + day, out);
      await st.setJSON("meta/rates/last", out);
      return out;
    }
    await st.setJSON("meta/rates/fail", { day, at: Date.now() });
  } catch { await st.setJSON("meta/rates/fail", { day, at: Date.now() }).catch(() => {}); }
  const last = await st.get("meta/rates/last", { type: "json" });
  return last ? { ...last, stale: true } : { date: day, rates: {}, stale: true };
}
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
// Руководители (согласующие), бухгалтерия и администратор видят всех клиентов; ответственный — только своих.
const seesAllAR = (u) => u.admin || u.accountant || u.director;
const canSeeAR = (u, r) => coOk(u, r.company) && (seesAllAR(u) || r.owner === u.login);
// Один документ — одна запись: № счёта 1С (в пределах года) и № АВР не повторяются в компании.
async function findArDup(st, company, { invNo, invDate, avrNo }, exceptId) {
  const all = (await readAllReqs(st, "ar/")).filter((x) => !x.cancelled && x.id !== exceptId && (x.company || DEFAULT_CO.id) === company);
  const n = (v) => String(v || "").trim().toLowerCase();
  return all.find((x) => (invNo && n(x.invNo) === n(invNo) && String(x.invDate).slice(0, 4) === String(invDate).slice(0, 4)) || (avrNo && n(x.avrNo) === n(avrNo))) || null;
}
const dupFail = (d, what) => json({ error: "duplicate", dup: { id: d.id, no: d.no }, message: what + " уже есть в дебиторке: Д-" + String(d.no).padStart(4, "0") + " · " + d.client + ". Откройте её, чтобы не было дубля." }, 409);
const intIn = (v, lo, hi, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
function readAR(b) {
  const client = clean(b.client, 200), invNo = clean(b.invNo, 60), service = clean(b.service, 500), note = clean(b.note, 1000);
  const avrNo = clean(b.avrNo, 60);
  if (!client) bad("Укажите клиента.");
  if (!invNo && !avrNo) bad("Укажите номер счёта из 1С.");
  // реализация без счёта: дата документа = дата АВР
  const invDate = DATE_RE.test(String(b.invDate || "")) ? b.invDate : !invNo && DATE_RE.test(String(b.avrDate || "")) ? b.avrDate : "";
  if (!invDate) bad(invNo ? "Укажите дату счёта." : "Укажите дату АВР.");
  const amount = Math.round(Number(String(b.amount ?? "").replace(/\s/g, "").replace(",", ".")) * 100) / 100;
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1e13) bad("Укажите сумму больше нуля.");
  const terms = TERMS[b.terms] ? b.terms : "post";
  const docs = {};
  if (b.avrNo !== undefined) docs.avrNo = avrNo;
  if (b.esfNo !== undefined) docs.esfNo = clean(b.esfNo, 60);
  if (b.esfDate !== undefined) docs.esfDate = DATE_RE.test(String(b.esfDate || "")) ? b.esfDate : "";
  return {
    ...docs,
    client, invNo, invDate, amount, service, note,
    currency: CURRENCIES.includes(b.currency) ? b.currency : "KZT",
    terms,
    prepayPct: terms === "prepay" ? 100 : terms === "split" ? intIn(b.prepayPct, 5, 95, 50) : 0,
    prepayDays: intIn(b.prepayDays, 0, 90, 3),
    postDays: intIn(b.postDays, 0, 365, 30),
    postFrom: b.postFrom === "invoice" ? "invoice" : "avr",
    avrDate: DATE_RE.test(String(b.avrDate || "")) ? b.avrDate : "",
  };
}
const arSummary = (r, today) => {
  const c = arCalc(r, today);
  return {
    id: r.id, no: r.no, client: r.client, invNo: r.invNo, invDate: r.invDate, amount: r.amount, currency: r.currency,
    service: r.service, terms: r.terms, prepayPct: r.prepayPct, prepayDays: r.prepayDays, postDays: r.postDays, postFrom: r.postFrom,
    avrDate: r.avrDate, avrNo: r.avrNo || "", esfNo: r.esfNo || "", esfDate: r.esfDate || "", company: r.company || DEFAULT_CO.id, owner: r.owner, ownerName: r.ownerName, created: r.created, updated: r.updated, cancelled: !!r.cancelled,
    lastPay: (r.payments || []).reduce((m, p) => (p.date > m ? p.date : m), ""),
    payments: (r.payments || []).map((p) => ({ date: p.date, amount: p.amount })),
    ...c,
  };
};

// Доступ к компаниям: пустой список — все компании; администратор видит всё.
const coAccess = (u) => (u.admin || !Array.isArray(u.companies) || !u.companies.length ? null : u.companies);
const coOk = (u, id) => { const a = coAccess(u); return !a || a.includes(id || DEFAULT_CO.id); };
const coShare = (a, b) => { const x = coAccess(a), y = coAccess(b); return !x || !y || x.some((c) => y.includes(c)); };
const canSee = (u, r) => coOk(u, r.company) && (u.admin || u.accountant || u.director || r.author === u.login || (r.approvers || []).some((a) => a.login === u.login));
const summary = (r) => ({
  id: r.id, no: r.no, client: r.client, agent: r.agent, amount: r.amount, currency: r.currency,
  urgency: r.urgency, dueDate: r.dueDate, status: r.status, author: r.author, authorName: r.authorName,
  kind: r.kind || "invoice", expType: r.expType || "", category: r.category || "", cost: r.cost || deriveCost(r), company: r.company || DEFAULT_CO.id,
  created: r.created, updated: r.updated,
  approvers: r.approvers.map((a) => ({ login: a.login, name: a.name, status: a.status })),
  paidAt: r.payment?.at || null,
  archived: r.archived || null,
});

function sniff(buf) {
  if (buf.length > 4 && buf.subarray(0, 4).toString("latin1") === "%PDF") return "application/pdf";
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  return null;
}
async function takeFiles(st, me, ids) {
  if (!Array.isArray(ids) || !ids.length) bad("Прикрепите скан или фото счёта.");
  if (ids.length > MAX_FILES) bad("Не больше " + MAX_FILES + " файлов.");
  const out = [];
  let total = 0;
  for (const id of ids) {
    if (!ID_RE.test(String(id))) bad("Неверный файл.");
    const m = await st.getMetadata("files/" + id);
    if (!m || m.metadata.owner !== me.login) bad("Файл не найден. Прикрепите его ещё раз.");
    total += m.metadata.size || 0;
    out.push({ id, name: m.metadata.name, type: m.metadata.type, size: m.metadata.size });
  }
  if (total > MAX_TOTAL) bad("Все файлы вместе должны быть не больше 4 МБ.");
  return out;
}
async function loadFiles(st, list) {
  const out = [];
  for (const f of list) {
    const b = await st.get("files/" + f.id, { type: "arrayBuffer" });
    if (b) out.push({ ...f, bytes: new Uint8Array(b) });
  }
  return out;
}
// Служебная записка: client = тема (за что платим), agent = получатель, purpose = обоснование.
// Компании группы. Список хранится в meta/companies; у старых записей компании нет — это первая (основная).
const DEFAULT_CO = { id: "zhebe", name: "ТОО «Zhebe Logistics»" };
async function getCompanies(st) {
  const l = await st.get("meta/companies", { type: "json" });
  return Array.isArray(l) && l.length ? l : [DEFAULT_CO];
}
async function readCompany(st, b, cur, me) {
  const cos = (await getCompanies(st)).filter((c) => !me || coOk(me, c.id));
  if (!cos.length) bad("У вас нет доступа ни к одной компании. Обратитесь к администратору.");
  if (cos.some((c) => c.id === b.company)) return b.company;
  return cur || cos[0].id;
}
// список компаний, доступных сотруднику (для админки — проверка присланных id)
async function readAccess(st, list) {
  if (!Array.isArray(list)) return undefined;
  const ids = new Set((await getCompanies(st)).map((c) => c.id));
  return [...new Set(list.map(String))].filter((id) => ids.has(id));
}
const cashKey = (id) => (id === DEFAULT_CO.id ? "meta/cash" : "meta/cash/" + id);
// Статья расходов (управленческий учёт): поставщики, ФОТ, налоги, маркетинг, прочие адм. расходы
const COSTS = ["sup", "fot", "tax", "mkt", "adm"];
// Статья для заявок, где её не выбрали: по тексту «клиент / за что», статьи СЗ и назначения
const RE_FOT = /аванс.{0,25}(зп|з\/п|заработн|зарплат)|(^|[^а-яё])(зп|з\/п|фот)([^а-яё]|$)|зарплат|заработн|отпускн|преми[яию]|больничн|увольнен|ведомост/;
const RE_TAX = /налог|(^|[^а-яё])(ипн|кпн|ндс|опв|осмс|оосмс|со|угд|сн)([^а-яё]|$)|соц\.? ?отчисл|пенсионн.{0,10}взнос/;
function deriveCost(r) {
  const t = [r.client, r.category, r.purpose].join(" ").toLowerCase();
  if (RE_FOT.test(t)) return "fot";
  if (RE_TAX.test(t)) return "tax";
  if (/маркет|коммерч|реклам/.test(String(r.client || "").toLowerCase())) return "mkt";
  if (/адм/.test(String(r.client || "").toLowerCase()) || (r.kind === "memo" && r.expType === "admin")) return "adm";
  return "sup";
}
function readCost(b, memo, expType) {
  // не выбрана — пусто: сайт определит статью по полю «Клиент» (адм., маркетинг, ФОТ, налоги), иначе «Поставщики»
  return COSTS.includes(b.cost) ? b.cost : memo && expType === "admin" ? "adm" : "";
}
function readFields(b, kind) {
  const memo = kind === "memo";
  const client = clean(b.client, 200), agent = clean(b.agent, 200), purpose = clean(b.purpose, memo ? 4000 : 2000);
  if (!client) bad(memo ? "Укажите, за что платим." : "Укажите клиента.");
  if (!agent) bad(memo ? "Укажите получателя." : "Укажите агента.");
  let extra = {};
  if (memo) {
    const expType = EXP_TYPES[b.expType] ? b.expType : "";
    if (!expType) bad("Выберите вид расхода.");
    const category = EXP_CATS[expType].includes(b.category) ? b.category : "";
    if (!category) bad("Выберите статью расхода.");
    const ref = expType === "transport" ? clean(b.ref, 300) : "";
    if (expType === "transport" && !ref) bad("Укажите перевозку: клиент, рейс, контейнер или вагон.");
    if (!purpose) bad("Напишите обоснование: почему возник расход.");
    extra = { expType, category, ref, rebill: expType === "transport" && !!b.rebill && b.rebill !== "0" };
  }
  const amount = Math.round(Number(String(b.amount ?? "").replace(/\s/g, "").replace(",", ".")) * 100) / 100;
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1e13) bad("Укажите сумму больше нуля.");
  const currency = CURRENCIES.includes(b.currency) ? b.currency : "KZT";
  const urgency = URGENCIES.includes(b.urgency) ? b.urgency : "normal";
  const dueDate = /^\d{4}-\d{2}-\d{2}$/.test(String(b.dueDate || "")) ? b.dueDate : "";
  return { client, agent, amount, currency, urgency, dueDate, purpose, cost: readCost(b, memo, extra.expType), ...extra };
}
async function readApprovers(st, me, logins, allowSelf = false, company) {
  if (!Array.isArray(logins) || !logins.length) bad("Выберите, кто согласует.");
  const uniq = [...new Set(logins.map(norm))].slice(0, 20);
  const out = [];
  for (const l of uniq) {
    if (l === me.login && !allowSelf) bad("Себя согласующим выбрать нельзя.");
    const u = LOGIN_RE.test(l) ? await st.get("users/" + l, { type: "json" }) : null;
    if (!u || u.blocked || !u.approver) bad("Сотрудник «" + l + "» не может согласовывать.");
    if (company && !coOk(u, company)) bad("У «" + u.name + "» нет доступа к этой компании — выберите другого согласующего.");
    out.push({ login: u.login, name: u.name, position: u.position || "", status: "pending", at: null, comment: "" });
  }
  return out;
}
const log = (r, me, action, text = "") => {
  r.history = r.history || [];
  r.history.push({ at: Date.now(), by: me.login, name: me.name, action, text });
  r.updated = Date.now();
};
function recompute(r) {
  if (r.status !== "pending") return;
  if (r.approvers.some((a) => a.status === "rejected")) r.status = "rejected";
  else if (r.approvers.every((a) => a.status === "approved")) r.status = "approved";
}

async function sendFile(st, f, inline) {
  const b = await st.get("files/" + f.id, { type: "arrayBuffer" });
  if (!b) throw new HttpError(404, "not_found", "Файл не найден.");
  return new Response(b, {
    headers: {
      "content-type": f.type,
      "content-disposition": (inline ? "inline" : "attachment") + "; filename*=UTF-8''" + encodeURIComponent(f.name),
      "cache-control": "private, no-store",
    },
  });
}

// ---------- Telegram-уведомления ----------
// Ключ бота: переменная TELEGRAM_BOT_TOKEN в настройках Netlify. Без неё уведомлений нет, сайт работает как раньше.
// лишние пробелы, кавычки и приставку «bot» при вставке убираем
const tgToken = () => String(process.env.TELEGRAM_BOT_TOKEN || "").trim().replace(/^["']|["']$/g, "").replace(/^bot(?=\d)/i, "").trim();
const TG_API = () => process.env.TG_API || "https://api.telegram.org";
const tgSecret = () => crypto.createHash("sha256").update("tg-hook:" + tgToken()).digest("hex").slice(0, 40);
async function tgCall(method, payload, ms = 4000) {
  if (!tgToken()) return null;
  try {
    const r = await fetch(`${TG_API()}/bot${tgToken()}/${method}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload), signal: AbortSignal.timeout(ms) });
    return await r.json();
  } catch (e) { console.error("telegram", method, e.message); return { ok: false, timeout: true, description: e.message }; }
}
const escH = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const tgMoney = (a, c) => Number(a || 0).toLocaleString("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " " + (c === "KZT" ? "₸" : c);
const reqNoTxt = (r) => "№ " + String(r.no || 0).padStart(4, "0");
const URG_TXT = { urgent: "⚡ Срочно", asap: "🔥 Очень срочно" };
// Строка о заявке. В коротком режиме — без клиента и суммы (данные не уходят в Telegram).
const reqLine = (r, brief) => brief ? `<b>${reqNoTxt(r)}</b>` : `<b>${reqNoTxt(r)}</b> · ${escH(r.client)} → ${escH(r.agent)}\n${tgMoney(r.amount, r.currency)}${URG_TXT[r.urgency] ? " · " + URG_TXT[r.urgency] : ""}`;
async function tgMeta(st) { return (await st.get("meta/tg", { type: "json" })) || {}; }
// Отправить уведомление: только тем, кто подключил Telegram и вправе видеть запись.
async function notify(st, logins, text, link, { except, can } = {}) {
  if (!tgToken()) return;
  const uniq = [...new Set(logins.filter(Boolean))].filter((l) => l !== except);
  if (!uniq.length) return;
  const users = (await Promise.all(uniq.map((l) => st.get("users/" + l, { type: "json" })))).filter((u) => u && u.tg && !u.blocked && (!can || can(u)));
  await Promise.allSettled(users.map((u) => tgCall("sendMessage", {
    chat_id: u.tg, text, parse_mode: "HTML", disable_web_page_preview: true,
    reply_markup: link ? { inline_keyboard: [[{ text: "Открыть на сайте", url: link }]] } : undefined,
  })));
}
const accountantsOf = async (st) => (await allUsers(st)).filter((u) => u.accountant && !u.blocked).map((u) => u.login);

export default async (req) => {
  const st = getStore({ name: "approvals", consistency: "strong" });
  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/api\/?/, "").replace(/\/$/, "");
  const parts = path.split("/");
  const m = req.method;
  const isUpload = path === "files" && m === "POST";
  let body = {};
  if (m !== "GET" && !isUpload) {
    try { body = await req.json(); } catch { body = {}; }
  }
  try {
    if (path === "status" && m === "GET") {
      const { blobs } = await st.list({ prefix: "users/" });
      return json({ hasUsers: blobs.length > 0 });
    }

    // Первый вход: создаётся администратор. Дальше логины выдаёт только он.
    if (path === "setup" && m === "POST") {
      const { blobs } = await st.list({ prefix: "users/" });
      if (blobs.length) return fail(403, "closed", "Администратор уже создан. Войдите со своим логином.");
      const login = norm(body.login);
      validLogin(login); validPw(body.password);
      const name = clean(body.name, 120);
      if (!name) bad("Напишите ФИО.");
      const u = { login, name, position: clean(body.position, 120), ...hashPw(body.password), admin: true, approver: true, accountant: false, v: 0, created: Date.now() };
      const w = await st.setJSON("users/" + login, u, { onlyIfNew: true });
      if (w?.modified === false) return fail(409, "taken", "Такой логин уже занят.");
      return json({ token: await sign(st, u), user: publicUser(u) });
    }

    // Сообщения боту: /start <код> привязывает Telegram к сотруднику
    if (path === "tg/hook" && m === "POST") {
      if (!tgToken() || req.headers.get("x-telegram-bot-api-secret-token") !== tgSecret()) return fail(403, "forbidden", "Нет доступа.");
      const msg = body.message, chat = msg?.chat?.id, text = String(msg?.text || "").trim();
      if (!chat || msg.chat.type !== "private") return json({ ok: true });
      const reply = (t) => tgCall("sendMessage", { chat_id: chat, text: t, parse_mode: "HTML" });
      const code = (text.match(/^\/start\s+([a-z0-9]{8,40})$/i) || [])[1];
      if (code) {
        const l = await st.get("tglink/" + code, { type: "json" });
        await st.delete("tglink/" + code);
        if (!l || l.exp < Date.now()) { await reply("Ссылка устарела. На сайте нажмите «🔔 Telegram» → «Подключить» ещё раз."); return json({ ok: true }); }
        const u = await st.get("users/" + l.login, { type: "json" });
        if (!u || u.blocked) return json({ ok: true });
        for (const o of await allUsers(st)) if (o.tg === chat && o.login !== u.login) { delete o.tg; await st.setJSON("users/" + o.login, o); }
        u.tg = chat; await st.setJSON("users/" + u.login, u);
        await reply(`✅ Готово, <b>${escH(u.name)}</b>! Telegram подключён.\n\nСюда будут приходить: заявки на согласование, решения по вашим заявкам, комментарии и оплаты.\n\nОтключить: /stop`);
        return json({ ok: true });
      }
      if (/^\/stop/i.test(text)) {
        for (const o of await allUsers(st)) if (o.tg === chat) { delete o.tg; await st.setJSON("users/" + o.login, o); }
        await reply("Уведомления отключены. Подключить снова можно на сайте: «🔔 Telegram».");
        return json({ ok: true });
      }
      await reply("Я присылаю уведомления с сайта согласования счетов. Отвечать здесь не нужно — откройте заявку по кнопке под сообщением.");
      return json({ ok: true });
    }

    if (path === "login" && m === "POST") {
      const login = norm(body.login);
      const u = LOGIN_RE.test(login) ? await st.get("users/" + login, { type: "json" }) : null;
      if (!u) { checkPw(body.password, DUMMY); return fail(401, "bad_credentials", "Неверный логин или пароль."); }
      if (u.lockUntil && u.lockUntil > Date.now()) return fail(429, "locked", "Слишком много неудачных попыток. Попробуйте через 15 минут.");
      if (!checkPw(body.password, u)) {
        u.fails = (u.fails || 0) + 1;
        if (u.fails >= MAX_FAILS) { u.lockUntil = Date.now() + LOCK_MS; u.fails = 0; }
        await st.setJSON("users/" + login, u);
        return fail(401, "bad_credentials", "Неверный логин или пароль.");
      }
      if (u.blocked) return fail(403, "blocked", "Доступ закрыт. Обратитесь к администратору.");
      if (u.fails || u.lockUntil) { u.fails = 0; u.lockUntil = 0; await st.setJSON("users/" + login, u); }
      return json({ token: await sign(st, u), user: publicUser(u) });
    }

    const me = await verify(st, req);
    if (!me) return fail(401, "unauthorized", "Сеанс истёк. Войдите снова.");

    if (path === "me" && m === "GET") return json({ user: { ...publicUser(me), tg: !!me.tg }, tgBot: !!tgToken() && !!(await tgMeta(st)).username });
    if (path === "tg/link" && m === "POST") {
      const meta = await tgMeta(st);
      if (!tgToken() || !meta.username) bad("Администратор ещё не подключил Telegram-бота.");
      const code = crypto.randomBytes(12).toString("hex");
      await st.setJSON("tglink/" + code, { login: me.login, exp: Date.now() + 15 * 60 * 1000 });
      return json({ url: `https://t.me/${meta.username}?start=${code}` });
    }
    if (path === "tg/unlink" && m === "POST") {
      const u = await st.get("users/" + me.login, { type: "json" });
      if (u?.tg) { await tgCall("sendMessage", { chat_id: u.tg, text: "Уведомления отключены на сайте." }); delete u.tg; await st.setJSON("users/" + u.login, u); }
      return json({ ok: true });
    }
    if (path === "tg/test" && m === "POST") {
      if (!me.tg) bad("Сначала подключите Telegram.");
      const r = await tgCall("sendMessage", { chat_id: me.tg, text: "🔔 Проверка: уведомления работают." });
      if (!r?.ok) bad("Telegram не принял сообщение. Откройте бота и нажмите «Запустить» (Start).");
      return json({ ok: true });
    }
    if (path === "admin/tg" && (m === "GET" || m === "POST")) {
      if (!me.admin) return fail(403, "forbidden", "Только администратор.");
      const meta = await tgMeta(st);
      if (m === "POST") {
        if (body.brief !== undefined) meta.brief = !!body.brief;
        if (body.connect) {
          if (!tgToken()) bad("Ключ бота не найден. Добавьте переменную TELEGRAM_BOT_TOKEN в настройках Netlify и сделайте новую выкладку.");
          const who = await tgCall("getMe", {}, 5500);
          if (who?.timeout) bad("Telegram не ответил вовремя. Нажмите «Подключить бота» ещё раз через минуту.");
          if (!who?.ok) bad(who?.error_code === 401 || who?.error_code === 404 ? "Telegram не принял ключ бота: ключ неверный. Скопируйте его заново у @BotFather (команда /token) и замените TELEGRAM_BOT_TOKEN в Netlify, затем нужна выкладка." : "Telegram ответил ошибкой: " + (who?.description || "неизвестно"));
          const hook = await tgCall("setWebhook", { url: url.origin + "/api/tg/hook", secret_token: tgSecret(), allowed_updates: ["message"] }, 3500);
          if (!hook?.ok) bad("Не удалось подключить бота: " + (hook?.description || "нет ответа"));
          meta.username = who.result.username; meta.at = Date.now();
        }
        await st.setJSON("meta/tg", meta);
      }
      const linked = (await allUsers(st)).filter((u) => u.tg).length;
      return json({ token: !!tgToken(), username: meta.username || "", brief: !!meta.brief, linked });
    }
    if (path === "rates" && m === "GET") return json(await getRates(st));
    if (path === "companies" && m === "GET") return json({ companies: (await getCompanies(st)).filter((c) => coOk(me, c.id)) });
    if (path === "admin/companies" && m === "POST") {
      if (!me.admin) return fail(403, "forbidden", "Только администратор.");
      const old = await getCompanies(st), out = [];
      for (const c of Array.isArray(body.companies) ? body.companies.slice(0, 20) : []) {
        const name = clean(c?.name, 120);
        if (!name) continue;
        const id = old.some((o) => o.id === c.id) ? c.id : "co" + newId().slice(-8);
        out.push({ id, name });
      }
      if (!out.length) bad("Укажите хотя бы одну компанию.");
      // удалить можно только компанию без заявок и счетов дебиторки
      const gone = old.filter((o) => !out.some((c) => c.id === o.id));
      if (gone.length) {
        const coOf = (x) => x.company || DEFAULT_CO.id;
        const reqs = await readAllReqs(st), ars = (await readAllReqs(st, "ar/")).filter((x) => !x.cancelled);
        for (const o of gone) {
          const nr = reqs.filter((x) => coOf(x) === o.id).length, na = ars.filter((x) => coOf(x) === o.id).length;
          if (nr || na) bad(`Компанию «${o.name}» удалить нельзя: к ней привязаны ${[nr && "заявки (" + nr + ")", na && "счета в дебиторке (" + na + ")"].filter(Boolean).join(" и ")}. Сначала перенесите их в другую компанию: в карточке — строка «Компания», выберите другую. Или переименуйте компанию.`);
        }
        // доступ сотрудников не трогаем: у кого была только эта компания, тот не увидит ничего (пустой список значил бы «все компании»)
        for (const o of gone) if (o.id !== DEFAULT_CO.id) await st.delete(cashKey(o.id));
      }
      await st.setJSON("meta/companies", out);
      return json({ companies: out });
    }

    if (path === "password" && m === "POST") {
      if (!checkPw(body.old, me)) return fail(403, "wrong_password", "Текущий пароль неверный.");
      validPw(body.password);
      Object.assign(me, hashPw(body.password));
      me.v = (me.v || 0) + 1;
      await st.setJSON("users/" + me.login, me);
      return json({ token: await sign(st, me) });
    }

    // Список тех, кого можно поставить на согласование
    if (path === "approvers" && m === "GET") {
      const list = (await allUsers(st)).filter((u) => u.approver && !u.blocked && u.login !== me.login && coShare(me, u))
        .map((u) => ({ login: u.login, name: u.name, position: u.position || "", companies: coAccess(u) || [] }))
        .sort((a, b) => a.name.localeCompare(b.name, "ru"));
      return json({ approvers: list });
    }

    // Загрузка файла: тело запроса — сами байты, имя в ?name=
    if (isUpload) {
      const buf = Buffer.from(await req.arrayBuffer());
      if (!buf.length) bad("Пустой файл.");
      if (buf.length > MAX_FILE) bad("Файл больше 4 МБ. Сожмите PDF или сфотографируйте заново.");
      const type = sniff(buf);
      if (!type) bad("Подходят только PDF, JPG и PNG.");
      if (type === "application/pdf") {
        try { await checkPdf(buf); } catch { bad("PDF не открывается (повреждён или защищён паролем). Сохраните его заново или прикрепите фото."); }
      }
      let name = clean(url.searchParams.get("name"), 120).replace(/[\\/:*?"<>|]+/g, "_") || "file";
      const id = newId();
      await st.set("files/" + id, buf, { metadata: { name, type, size: buf.length, owner: me.login, created: Date.now() } });
      return json({ id, name, type, size: buf.length });
    }

    if (path === "req" && m === "GET") {
      const list = (await readAllReqs(st)).filter((r) => canSee(me, r)).map(summary);
      list.sort((a, b) => b.created - a.created);
      return json({ requests: list });
    }

    if (path === "req" && m === "POST") {
      const kind = body.kind === "memo" ? "memo" : "invoice";
      const f = readFields(body, kind);
      f.company = await readCompany(st, body, undefined, me);
      // paper: счёт уже согласован на бумаге (визы на скане) — вносит бухгалтерия или администратор,
      // согласующие сразу отмечаются «согласовано», заявка уходит в оплату.
      const paper = body.paper === true;
      if (paper && !me.accountant && !me.admin) return fail(403, "forbidden", "Бумажное согласование вносит бухгалтерия или администратор.");
      const approvers = await readApprovers(st, me, body.approvers, paper, f.company);
      const files = kind === "memo" && !(Array.isArray(body.files) && body.files.length) ? [] : await takeFiles(st, me, body.files);
      if (paper && !files.length) bad("Прикрепите скан с визами.");
      const now = Date.now();
      if (paper) for (const a of approvers) Object.assign(a, { status: "approved", at: now, comment: "Согласовано на бумаге (виза на скане)", paper: true });
      const r = {
        id: newId(), no: await nextNo(st), kind, ...f, files, approvers,
        author: me.login, authorName: me.name, authorPosition: me.position || "",
        status: paper ? "approved" : "pending", round: 1, payment: null, history: [], created: now,
      };
      log(r, me, "created", (paper ? "Внесено по бумажному согласованию: " : "Отправлено на согласование: ") + approvers.map((a) => a.name).join(", "));
      if (paper) log(r, { login: "system", name: "Система" }, "all_approved", "Согласовано на бумаге. Передано в бухгалтерию.");
      await st.setJSON("req/" + r.id, r, { onlyIfNew: true });
      if (!paper) {
        const brief = (await tgMeta(st)).brief;
        await notify(st, approvers.map((a) => a.login), `📥 <b>Вам на согласование</b>\n${reqLine(r, brief)}\nот ${escH(me.name)}`, url.origin + "/#/req/" + r.id, { except: me.login, can: (u) => canSee(u, r) });
      }
      return json({ request: r });
    }

    if (parts[0] === "req" && parts[1]) {
      const id = parts[1];
      if (!ID_RE.test(id)) return fail(404, "not_found", "Заявка не найдена.");
      const key = "req/" + id;
      const action = parts[2] || "";

      if (m === "GET") {
        const r = await st.get(key, { type: "json" });
        if (!r || !canSee(me, r)) return fail(404, "not_found", "Заявка не найдена.");
        if (!action) return json({ request: r });
        if ((action === "doc" || action === "file") && r.archived) {
          return fail(410, "archived", "Сканы этой заявки выгружены в архив и удалены с сайта " + new Date(r.archived.at).toLocaleDateString("ru-RU", { timeZone: process.env.TIME_ZONE || "Asia/Almaty" }) + ".");
        }
        if (action === "doc") {
          const pdf = await buildStamped(r, await loadFiles(st, r.files));
          const fname = (r.kind === "memo" ? "Служебная_записка_" : "Счёт_") + String(r.no).padStart(4, "0") + ".pdf";
          return new Response(pdf, {
            headers: {
              "content-type": "application/pdf",
              "content-disposition": (url.searchParams.get("dl") ? "attachment" : "inline") + "; filename*=UTF-8''" + encodeURIComponent(fname),
              "cache-control": "private, no-store",
            },
          });
        }
        if (action === "file") {
          const fid = parts[3];
          const f = [...(r.files || []), ...(r.payment?.files || [])].find((x) => x.id === fid);
          if (!f) return fail(404, "not_found", "Файл не найден.");
          return sendFile(st, f, !url.searchParams.get("dl"));
        }
        return fail(404, "not_found", "Нет такого адреса.");
      }

      if (m === "POST" && action === "decide") {
        const decision = body.decision;
        if (decision !== "approve" && decision !== "reject") bad("Неверное решение.");
        const comment = clean(body.comment, 1000);
        if (decision === "reject" && !comment) bad("Напишите причину отклонения.");
        const r = await mutate(st, key, (r) => {
          if (!canSee(me, r)) throw new HttpError(404, "not_found", "Заявка не найдена.");
          if (r.status !== "pending") throw new HttpError(409, "closed", "Согласование по этой заявке уже закрыто.");
          const a = r.approvers.find((x) => x.login === me.login);
          if (!a) throw new HttpError(403, "forbidden", "Вы не в списке согласующих.");
          if (a.status !== "pending") throw new HttpError(409, "done", "Вы уже приняли решение.");
          a.status = decision === "approve" ? "approved" : "rejected";
          a.at = Date.now();
          a.comment = comment;
          a.name = me.name; a.position = me.position || "";
          log(r, me, a.status, comment);
          const was = r.status;
          recompute(r);
          if (was !== r.status && r.status === "approved") log(r, { login: "system", name: "Система" }, "all_approved", "Все согласовали. Передано в бухгалтерию.");
        });
        {
          const brief = (await tgMeta(st)).brief, link = url.origin + "/#/req/" + r.id, can = (u) => canSee(u, r);
          if (decision === "reject") await notify(st, [r.author], `⛔ <b>${escH(me.name)} отклонил(а)</b>\n${reqLine(r, brief)}\nПричина: ${escH(comment)}`, link, { except: me.login, can });
          else if (r.status === "approved") {
            await notify(st, [r.author], `🎉 <b>Все согласовали</b> — заявка передана в бухгалтерию\n${reqLine(r, brief)}`, link, { except: me.login, can });
            await notify(st, await accountantsOf(st), `💳 <b>К оплате</b>: все согласовали\n${reqLine(r, brief)}`, link, { except: me.login, can });
          } else await notify(st, [r.author], `✅ <b>${escH(me.name)} согласовал(а)</b>${comment ? ": " + escH(comment) : ""}\n${reqLine(r, brief)}\nЖдём остальных: ${r.approvers.filter((a) => a.status === "pending").map((a) => escH(a.name)).join(", ")}`, link, { except: me.login, can });
        }
        return json({ request: r });
      }

      // Срочность меняет бухгалтерия без повторного согласования
      if (m === "POST" && action === "urgency") {
        if (!me.accountant && !me.admin) return fail(403, "forbidden", "Срочность меняет бухгалтерия.");
        if (!URGENCIES.includes(body.urgency)) bad("Выберите срочность.");
        const r = await mutate(st, key, (r) => {
          if (r.status === "paid" || r.status === "cancelled") throw new HttpError(409, "closed", "Заявка уже закрыта.");
          if (r.urgency === body.urgency) return false;
          r.urgency = body.urgency;
          log(r, me, "urgency", "Срочность: " + ({ normal: "Обычная", urgent: "Срочно", asap: "Очень срочно" })[body.urgency]);
        });
        return json({ request: r });
      }

      // Перенести заявку в другую компанию — бухгалтерия, без повторного согласования
      if (m === "POST" && action === "company") {
        if (!me.accountant && !me.admin) return fail(403, "forbidden", "Компанию меняет бухгалтерия.");
        const cos = await getCompanies(st), co = cos.find((c) => c.id === body.company && coOk(me, c.id));
        if (!co) bad("Выберите компанию.");
        const r = await mutate(st, key, (r) => {
          if ((r.company || cos[0].id) === co.id) return false;
          r.company = co.id;
          log(r, me, "company", "Компания: " + co.name);
        });
        return json({ request: r });
      }

      if (m === "POST" && action === "cost") {
        if (!me.accountant && !me.admin) return fail(403, "forbidden", "Статью расходов меняет бухгалтерия.");
        if (!COSTS.includes(body.cost)) bad("Выберите статью расходов.");
        const r = await mutate(st, key, (r) => {
          if (r.cost === body.cost) return false;
          r.cost = body.cost;
          log(r, me, "cost", "Статья расходов: " + ({ sup: "Поставщики", fot: "ФОТ", tax: "Налоги", mkt: "Маркетинг", adm: "Прочие адм. расходы" })[body.cost]);
        });
        return json({ request: r });
      }

      if (m === "POST" && action === "pay") {
        if (!me.accountant && !me.admin) return fail(403, "forbidden", "Отметить оплату может только бухгалтерия.");
        const files = await takeFiles(st, me, body.files).catch((e) => {
          if (e instanceof HttpError && e.message === "Прикрепите скан или фото счёта.") bad("Прикрепите платёжное поручение.");
          throw e;
        });
        const comment = clean(body.comment, 1000);
        const r = await mutate(st, key, (r) => {
          if (r.status !== "approved") throw new HttpError(409, "not_ready", r.status === "paid" ? "Заявка уже оплачена." : "Заявка ещё не согласована всеми.");
          r.status = "paid";
          r.payment = { by: me.login, name: me.name, at: Date.now(), comment, files };
          log(r, me, "paid", comment);
        });
        await notify(st, [r.author], `💳 <b>Оплачено</b>${comment ? ": " + escH(comment) : ""}\n${reqLine(r, (await tgMeta(st)).brief)}`, url.origin + "/#/req/" + r.id, { except: me.login, can: (u) => canSee(u, r) });
        return json({ request: r });
      }

      if (m === "POST" && action === "comment") {
        const text = clean(body.text, 1000);
        if (!text) bad("Пустой комментарий.");
        const r = await mutate(st, key, (r) => {
          if (!canSee(me, r)) throw new HttpError(404, "not_found", "Заявка не найдена.");
          log(r, me, "comment", text);
        });
        {
          // автору, согласующим, тем, кто уже писал, и бухгалтерии, если заявка у неё
          const to = [r.author, ...r.approvers.map((a) => a.login), ...(r.history || []).filter((h) => h.action === "comment").map((h) => h.login), r.payment?.by];
          if (r.status === "approved") to.push(...(await accountantsOf(st)));
          await notify(st, to, `💬 <b>${escH(me.name)}</b> — комментарий\n${reqLine(r, (await tgMeta(st)).brief)}\n«${escH(text)}»`, url.origin + "/#/req/" + r.id, { except: me.login, can: (u) => canSee(u, r) });
        }
        return json({ request: r });
      }

      // Исправить и отправить заново: решения сбрасываются, согласование начинается сначала.
      if (m === "POST" && action === "resubmit") {
        const cur = await st.get(key, { type: "json" });
        if (!cur) return fail(404, "not_found", "Заявка не найдена.");
        const f = readFields(body, cur.kind);
        f.company = await readCompany(st, body, cur.company, me);
        const approvers = await readApprovers(st, me, body.approvers, false, f.company);
        const keep = Array.isArray(body.keepFiles) ? body.keepFiles : [];
        const add = Array.isArray(body.files) ? body.files : [];
        const fresh = add.length ? await takeFiles(st, me, add) : [];
        const r = await mutate(st, key, (r) => {
          if (r.author !== me.login && !me.admin) throw new HttpError(403, "forbidden", "Исправить может только автор заявки.");
          if (!["pending", "rejected", "cancelled"].includes(r.status)) throw new HttpError(409, "closed", "Согласованную или оплаченную заявку менять нельзя.");
          const files = [...r.files.filter((x) => keep.includes(x.id)), ...fresh];
          if (!files.length && r.kind !== "memo") bad("Прикрепите скан или фото счёта.");
          if (files.length > MAX_FILES) bad("Не больше " + MAX_FILES + " файлов.");
          if (files.reduce((s, x) => s + (x.size || 0), 0) > MAX_TOTAL) bad("Все файлы вместе должны быть не больше 4 МБ.");
          r.prevRounds = r.prevRounds || [];
          r.prevRounds.push({ round: r.round || 1, approvers: r.approvers });
          Object.assign(r, f, { files, approvers, status: "pending", round: (r.round || 1) + 1 });
          log(r, me, "resubmitted", clean(body.note, 500) || "Исправлено и отправлено заново: " + approvers.map((a) => a.name).join(", "));
        });
        await notify(st, approvers.map((a) => a.login), `🔁 <b>Исправлено и снова на согласовании</b>\n${reqLine(r, (await tgMeta(st)).brief)}${body.note ? "\nЧто исправили: " + escH(clean(body.note, 500)) : ""}`, url.origin + "/#/req/" + r.id, { except: me.login, can: (u) => canSee(u, r) });
        return json({ request: r });
      }

      if (m === "POST" && action === "cancel") {
        const r = await mutate(st, key, (r) => {
          if (r.author !== me.login && !me.admin) throw new HttpError(403, "forbidden", "Отозвать может только автор заявки.");
          if (r.status === "paid") throw new HttpError(409, "closed", "Оплаченную заявку отозвать нельзя.");
          if (r.status === "cancelled") return false;
          r.status = "cancelled";
          log(r, me, "cancelled", clean(body.comment, 500));
        });
        return json({ request: r });
      }

      // Удалить с сайта сканы и платёжки (после выгрузки в архив). Сама запись остаётся для истории и поиска.
      if (m === "POST" && action === "archive") {
        if (!me.admin) return fail(403, "forbidden", "Удалять сканы с сайта может только администратор.");
        let toDelete = [];
        const r = await mutate(st, key, (r) => {
          if (r.archived) return false;
          if (!["paid", "cancelled"].includes(r.status)) throw new HttpError(409, "not_closed", "Удалить сканы можно только у оплаченных или отозванных заявок.");
          toDelete = [...(r.files || []), ...(r.payment?.files || [])];
          r.archived = { at: Date.now(), by: me.login, name: me.name };
          log(r, me, "archived", "Сканы выгружены в архив и удалены с сайта");
        });
        for (const f of toDelete) await st.delete("files/" + f.id);
        return json({ request: r });
      }

      if (m === "POST" && action === "delete") {
        if (!me.admin) return fail(403, "forbidden", "Удалить может только администратор.");
        const r = await st.get(key, { type: "json" });
        if (!r) return json({ ok: true });
        for (const f of [...(r.files || []), ...(r.payment?.files || [])]) await st.delete("files/" + f.id);
        await st.delete(key);
        return json({ ok: true });
      }
      return fail(404, "not_found", "Нет такого адреса.");
    }

    // ---------- дебиторка ----------
    if (path === "people" && m === "GET") {
      if (!seesAllAR(me)) return fail(403, "forbidden", "Нет доступа.");
      const list = (await allUsers(st)).filter((u) => !u.blocked && coShare(me, u)).map((u) => ({ login: u.login, name: u.name, position: u.position || "" }))
        .sort((a, b) => a.name.localeCompare(b.name, "ru"));
      return json({ people: list });
    }
    if (path === "cash" && m === "GET") {
      if (!seesAllAR(me)) return fail(403, "forbidden", "Нет доступа.");
      const cos = (await getCompanies(st)).filter((c) => coOk(me, c.id)), byCo = {};
      for (const c of cos) byCo[c.id] = (await st.get(cashKey(c.id), { type: "json" })) || null;
      return json({ cash: cos.length ? byCo[cos[0].id] : null, byCo });
    }
    if (path === "cash" && m === "POST") {
      if (!me.accountant && !me.admin) return fail(403, "forbidden", "Остаток указывает бухгалтерия.");
      const bal = {};
      for (const c of CURRENCIES) {
        const v = String(body[c] ?? "").replace(/\s/g, "").replace(",", ".");
        if (v !== "") { const n = Math.round(Number(v) * 100) / 100; if (!Number.isFinite(n)) bad("Неверная сумма."); bal[c] = n; }
      }
      const cash = { bal, at: Date.now(), by: me.login, name: me.name };
      const co = await readCompany(st, body, undefined, me);
      await st.setJSON(cashKey(co), cash);
      return json({ cash });
    }
    if (path === "ar" && m === "GET") {
      const today = todayIso();
      const list = (await readAllReqs(st, "ar/")).filter((r) => canSeeAR(me, r)).map((r) => arSummary(r, today));
      list.sort((a, b) => b.created - a.created);
      return json({ items: list, today, all: seesAllAR(me) });
    }
    if (path === "ar" && m === "POST") {
      const f = readAR(body);
      f.company = await readCompany(st, body, undefined, me);
      let owner = me;
      if (body.owner && norm(body.owner) !== me.login) {
        if (!me.admin && !me.accountant) bad("Ответственного может выбрать только бухгалтерия или администратор.");
        const l = norm(body.owner);
        owner = LOGIN_RE.test(l) ? await st.get("users/" + l, { type: "json" }) : null;
        if (!owner) bad("Нет такого сотрудника.");
      }
      const dup = await findArDup(st, f.company, f);
      if (dup) return dupFail(dup, f.invNo && dup.invNo === f.invNo ? "Счёт № " + f.invNo : "АВР № " + f.avrNo);
      const files = Array.isArray(body.files) && body.files.length ? await takeFiles(st, me, body.files) : [];
      const avrFiles = Array.isArray(body.avrFiles) && body.avrFiles.length ? await takeFiles(st, me, body.avrFiles) : [];
      const r = {
        id: newId(), no: await nextNo(st, "meta/arcounter"), ...f, files, avrFiles, payments: [],
        owner: owner.login, ownerName: owner.name, author: me.login, history: [], created: Date.now(),
      };
      log(r, me, "ar_created", (f.invNo ? "Счёт клиенту № " + f.invNo : "Реализация без счёта: АВР № " + f.avrNo) + (owner.login !== me.login ? ", ответственный: " + owner.name : ""));
      await st.setJSON("ar/" + r.id, r, { onlyIfNew: true });
      return json({ item: r });
    }
    if (parts[0] === "ar" && parts[1]) {
      const id = parts[1];
      if (!ID_RE.test(id)) return fail(404, "not_found", "Счёт не найден.");
      const key = "ar/" + id, action = parts[2] || "";
      const load = async () => {
        const r = await st.get(key, { type: "json" });
        if (!r || !canSeeAR(me, r)) throw new HttpError(404, "not_found", "Счёт не найден.");
        return r;
      };
      const isOwner = (r) => r.owner === me.login || me.admin;
      const isBuh = me.accountant || me.admin;
      if (m === "GET" && !action) {
        const r = await load();
        return json({ item: { ...r, calc: arCalc(r, todayIso()) } });
      }
      if (m === "GET" && action === "file" && parts[3]) {
        const r = await load();
        const f = [...(r.files || []), ...(r.avrFiles || []), ...(r.payments || []).flatMap((p) => p.files || [])].find((x) => x.id === parts[3]);
        if (!f) return fail(404, "not_found", "Файл не найден.");
        return sendFile(st, f, !url.searchParams.has("dl"));
      }
      if (m !== "POST") return fail(404, "not_found", "Нет такого адреса.");
      await load();
      if (action === "company") {
        if (!me.accountant && !me.admin) return fail(403, "forbidden", "Компанию меняет бухгалтерия.");
        const cos = await getCompanies(st), co = cos.find((c) => c.id === body.company && coOk(me, c.id));
        if (!co) bad("Выберите компанию.");
        const r = await mutate(st, key, (r) => {
          if ((r.company || cos[0].id) === co.id) return false;
          r.company = co.id;
          log(r, me, "company", "Компания: " + co.name);
        });
        return json({ item: r });
      }
      const add = Array.isArray(body.files) && body.files.length ? await takeFiles(st, me, body.files) : [];
      let r;
      if (action === "update") {
        const f = readAR(body);
        f.company = await readCompany(st, body, (await st.get(key, { type: "json" }))?.company, me);
        const dup = await findArDup(st, f.company, f, id);
        if (dup) return dupFail(dup, f.invNo && dup.invNo === f.invNo ? "Счёт № " + f.invNo : "АВР № " + f.avrNo);
        r = await mutate(st, key, (r) => {
          if (!isOwner(r) && !isBuh) throw new HttpError(403, "forbidden", "Изменить может ответственный или бухгалтерия.");
          Object.assign(r, f);
          if (add.length) r.files = [...(r.files || []), ...add];
          log(r, me, "ar_edited", clean(body.why, 300));
        });
      } else if (action === "avr") {
        const d = String(body.avrDate || "");
        if (!DATE_RE.test(d)) bad("Укажите дату АВР.");
        const avrNo = clean(body.avrNo, 60), esfNo = clean(body.esfNo, 60);
        const esfDate = DATE_RE.test(String(body.esfDate || "")) ? body.esfDate : "";
        const cur0 = await st.get(key, { type: "json" });
        if (avrNo && cur0) { const dup = await findArDup(st, cur0.company || DEFAULT_CO.id, { avrNo }, id); if (dup) return dupFail(dup, "АВР № " + avrNo); }
        const dd = (x) => x.split("-").reverse().join(".");
        r = await mutate(st, key, (r) => {
          if (!isOwner(r) && !isBuh) throw new HttpError(403, "forbidden", "Дату АВР указывает ответственный или бухгалтерия.");
          r.avrDate = d;
          if (body.avrNo !== undefined) r.avrNo = avrNo;
          if (body.esfNo !== undefined) { r.esfNo = esfNo; r.esfDate = esfNo ? esfDate || d : ""; }
          if (add.length) r.avrFiles = [...(r.avrFiles || []), ...add];
          log(r, me, "ar_avr", "АВР" + (r.avrNo ? " № " + r.avrNo : "") + " от " + dd(d) + (r.esfNo ? " · ЭСФ № " + r.esfNo + " от " + dd(r.esfDate) : ""));
        });
      } else if (action === "pay") {
        if (!isBuh) return fail(403, "forbidden", "Поступления отмечает бухгалтерия.");
        const d = String(body.date || "");
        if (!DATE_RE.test(d)) bad("Укажите дату поступления.");
        const amount = Math.round(Number(String(body.amount ?? "").replace(/\s/g, "").replace(",", ".")) * 100) / 100;
        if (!Number.isFinite(amount) || amount <= 0) bad("Укажите сумму поступления.");
        r = await mutate(st, key, (r) => {
          if (r.cancelled) bad("Счёт отменён.");
          r.payments = r.payments || [];
          r.payments.push({ id: newId(), date: d, amount, comment: clean(body.comment, 500), files: add, by: me.login, name: me.name, at: Date.now() });
          log(r, me, "ar_paid", amount.toLocaleString("ru-RU") + " " + r.currency + " от " + d.split("-").reverse().join(".") + (body.comment ? ". " + clean(body.comment, 500) : ""));
        });
        await notify(st, [r.owner], `💰 <b>Клиент оплатил</b>: ${tgMoney(amount, r.currency)}\n<b>Д-${String(r.no).padStart(4, "0")}</b>${(await tgMeta(st)).brief ? "" : " · " + escH(r.client)}`, url.origin + "/#/ard/" + r.id, { except: me.login, can: (u) => canSeeAR(u, r) });
      } else if (action === "unpay") {
        if (!isBuh) return fail(403, "forbidden", "Поступления отмечает бухгалтерия.");
        r = await mutate(st, key, (r) => {
          const p = (r.payments || []).find((x) => x.id === body.pid);
          if (!p) bad("Поступление не найдено.");
          r.payments = r.payments.filter((x) => x !== p);
          log(r, me, "ar_unpaid", "Удалено поступление " + p.amount.toLocaleString("ru-RU") + " " + r.currency + " от " + p.date.split("-").reverse().join("."));
        });
      } else if (action === "comment") {
        const text = clean(body.text, 2000);
        if (!text) bad("Пустой комментарий.");
        r = await mutate(st, key, (r) => { log(r, me, "comment", text); });
        await notify(st, [r.owner, ...(r.history || []).filter((h) => h.action === "comment").map((h) => h.login)], `💬 <b>${escH(me.name)}</b> — комментарий к счёту клиенту\n<b>Д-${String(r.no).padStart(4, "0")}</b>${(await tgMeta(st)).brief ? "" : " · " + escH(r.client)}\n«${escH(text)}»`, url.origin + "/#/ard/" + r.id, { except: me.login, can: (u) => canSeeAR(u, r) });
      } else if (action === "cancel") {
        r = await mutate(st, key, (r) => {
          if (!isOwner(r) && !isBuh) throw new HttpError(403, "forbidden", "Отменить может ответственный или бухгалтерия.");
          r.cancelled = !r.cancelled;
          log(r, me, r.cancelled ? "ar_cancelled" : "ar_restored", clean(body.comment, 500));
        });
      } else if (action === "delete") {
        if (!me.admin) return fail(403, "forbidden", "Удалить может только администратор.");
        const cur = await st.get(key, { type: "json" });
        for (const f of [...(cur.files || []), ...(cur.avrFiles || []), ...(cur.payments || []).flatMap((p) => p.files || [])]) await st.delete("files/" + f.id);
        await st.delete(key);
        return json({ ok: true });
      } else return fail(404, "not_found", "Нет такого адреса.");
      return json({ item: { ...r, calc: arCalc(r, todayIso()) } });
    }

    if (path === "tasks" && m === "GET") {
      if (!seesTasks(me)) return fail(403, "forbidden", "Задачи доступны финотделу.");
      const list = (await readAllReqs(st, "task/")).filter((t) => canSeeTask(me, t)).map(taskSum);
      const staff = (await allUsers(st)).filter((u) => !u.blocked && (u.accountant || u.admin)).map((u) => ({ login: u.login, name: u.name, position: u.position || "" })).sort((a, b) => a.name.localeCompare(b.name, "ru"));
      const dl = (await st.get("meta/deadlines", { type: "json" })) || { items: [] };
      return json({ items: list, today: todayIso(), chief: isChief(me), staff, deadlines: dl.items });
    }
    if (path === "tasks" && m === "POST") {
      if (!seesTasks(me)) return fail(403, "forbidden", "Задачи доступны финотделу.");
      const f = readTask(body);
      let who = me;
      if (body.assignee && norm(body.assignee) !== me.login) {
        if (!isChief(me)) bad("Поручать задачи другим может главный бухгалтер.");
        const l = norm(body.assignee);
        who = LOGIN_RE.test(l) ? await st.get("users/" + l, { type: "json" }) : null;
        if (!who || who.blocked) bad("Нет такого сотрудника.");
      }
      const files = Array.isArray(body.files) && body.files.length ? await takeFiles(st, me, body.files) : [];
      const dlKey = /^[a-z0-9]{10,40}:\d{4}-\d{2}-\d{2}$/.test(String(body.dlKey || "")) ? body.dlKey : "";
      const t = { id: newId(), no: await nextNo(st, "meta/taskcounter"), ...f, files, status: "new", dlKey,
        assignee: who.login, assigneeName: who.name, author: me.login, authorName: me.name, history: [], created: Date.now() };
      log(t, me, "t_created", who.login !== me.login ? "Исполнитель: " + who.name : "");
      await st.setJSON("task/" + t.id, t, { onlyIfNew: true });
      if (who.login !== me.login) await notify(st, [who.login], `📋 <b>Новая задача</b> от ${escH(me.name)}\n${escH(t.title || "")}${t.due ? "\nСрок: " + t.due.split("-").reverse().join(".") : ""}`, url.origin + "/#/task/" + t.id);
      return json({ item: t });
    }
    if (path === "deadlines" && m === "POST") {
      if (!isChief(me)) return fail(403, "forbidden", "Сроки отчётов ведёт главный бухгалтер.");
      if (!Array.isArray(body.items) || body.items.length > 200) bad("Неверный список.");
      const items = body.items.map(readDeadline);
      await st.setJSON("meta/deadlines", { items, at: Date.now(), by: me.login });
      return json({ items });
    }
    if (parts[0] === "tasks" && parts[1]) {
      if (!seesTasks(me)) return fail(403, "forbidden", "Задачи доступны финотделу.");
      const id = parts[1], action = parts[2] || "", key = "task/" + id;
      if (!ID_RE.test(id)) return fail(404, "not_found", "Задача не найдена.");
      const load = async () => {
        const t = await st.get(key, { type: "json" });
        if (!t || !canSeeTask(me, t)) throw new HttpError(404, "not_found", "Задача не найдена.");
        return t;
      };
      const boss = (t) => isChief(me) || t.author === me.login;
      if (m === "GET" && !action) return json({ item: await load() });
      if (m === "GET" && action === "file" && parts[3]) {
        const t = await load();
        const f = (t.files || []).find((x) => x.id === parts[3]);
        if (!f) return fail(404, "not_found", "Файл не найден.");
        return sendFile(st, f, !url.searchParams.has("dl"));
      }
      if (m !== "POST") return fail(404, "not_found", "Нет такого адреса.");
      await load();
      const add = Array.isArray(body.files) && body.files.length ? await takeFiles(st, me, body.files) : [];
      let t, spawned = null;
      if (action === "status") {
        const to = String(body.status || "");
        if (!TASK_ST[to]) bad("Неверный статус.");
        const text = clean(body.comment, 2000);
        t = await mutate(st, key, (t) => {
          const mine = t.assignee === me.login;
          if (!mine && !boss(t)) throw new HttpError(403, "forbidden", "Статус меняет исполнитель или главный бухгалтер.");
          if (to === "done" && !boss(t) && t.author !== t.assignee) throw new HttpError(403, "forbidden", "Отправьте задачу на проверку — закрывает главный бухгалтер.");
          if (to === t.status) return;
          const back = t.status === "check" && to === "work";
          if (back && !text) bad("Напишите, что исправить.");
          const was = t.status;
          t.status = to;
          if (to === "done") { t.doneAt = Date.now(); t.doneLate = todayIso() > t.due; } else t.doneAt = 0;
          if (add.length) t.files = [...(t.files || []), ...add];
          log(t, me, back ? "t_returned" : "t_" + to, text);
          if (to === "done" && was !== "done" && t.repeat !== "none" && !t.nextId) t.nextId = newId();
        });
        if (t.status === "done" && t.repeat !== "none" && t.nextId && !(await st.get("task/" + t.nextId, { type: "json" }))) {
          spawned = { id: t.nextId, no: await nextNo(st, "meta/taskcounter"), title: t.title, descr: t.descr, due: nextDue(t.due, t.repeat), cat: t.cat, prio: t.prio, repeat: t.repeat,
            files: [], status: "new", assignee: t.assignee, assigneeName: t.assigneeName, author: t.author, authorName: t.authorName, prevId: t.id, history: [], created: Date.now() };
          log(spawned, me, "t_repeat", "Повтор задачи № " + t.no);
          await st.setJSON("task/" + spawned.id, spawned, { onlyIfNew: true });
        }
      } else if (action === "update") {
        const f = readTask(body);
        let who = null;
        if (body.assignee) {
          const l = norm(body.assignee);
          who = LOGIN_RE.test(l) ? await st.get("users/" + l, { type: "json" }) : null;
          if (!who) bad("Нет такого сотрудника.");
        }
        t = await mutate(st, key, (t) => {
          if (!boss(t)) throw new HttpError(403, "forbidden", "Изменить может главный бухгалтер или автор задачи.");
          if (who && who.login !== t.assignee) {
            if (!isChief(me) && who.login !== me.login) bad("Поручать задачи другим может главный бухгалтер.");
            t.assignee = who.login; t.assigneeName = who.name;
          }
          const moved = f.due !== t.due ? "Срок: " + t.due.split("-").reverse().join(".") + " → " + f.due.split("-").reverse().join(".") : "";
          Object.assign(t, f);
          if (add.length) t.files = [...(t.files || []), ...add];
          log(t, me, "t_edited", [moved, clean(body.why, 300)].filter(Boolean).join(". "));
        });
      } else if (action === "comment") {
        const text = clean(body.text, 2000);
        if (!text && !add.length) bad("Пустой комментарий.");
        t = await mutate(st, key, (t) => {
          if (add.length) t.files = [...(t.files || []), ...add];
          log(t, me, "comment", text + (add.length ? (text ? " " : "") + "📎 " + add.map((f) => f.name).join(", ") : ""));
        });
      } else if (action === "delete") {
        const cur = await load();
        if (!isChief(me) && cur.author !== me.login) return fail(403, "forbidden", "Удалить может главный бухгалтер.");
        for (const f of cur.files || []) await st.delete("files/" + f.id);
        await st.delete(key);
        return json({ ok: true });
      } else return fail(404, "not_found", "Нет такого адреса.");
      return json({ item: t, spawned });
    }

    if (path.startsWith("admin/")) {
      if (!me.admin) return fail(403, "forbidden", "Это может только администратор.");
      if (path === "admin/users" && m === "GET") {
        const users = (await allUsers(st)).map(publicUser).sort((a, b) => (b.admin - a.admin) || a.name.localeCompare(b.name, "ru"));
        return json({ users });
      }
      if (path === "admin/users" && m === "POST") {
        const login = norm(body.login);
        validLogin(login); validPw(body.password);
        const name = clean(body.name, 120);
        if (!name) bad("Напишите ФИО.");
        const u = {
          login, name, position: clean(body.position, 120), ...hashPw(body.password),
          admin: !!body.admin, approver: !!body.approver, accountant: !!body.accountant, director: !!body.director, v: 0, created: Date.now(),
          companies: (await readAccess(st, body.companies)) || [],
        };
        const w = await st.setJSON("users/" + login, u, { onlyIfNew: true });
        if (w?.modified === false) return fail(409, "taken", "Такой логин уже занят.");
        return json({ user: publicUser(u) });
      }
      // Удалить сотрудника. Его заявки и отметки остаются (ФИО в них сохранено).
      if (path === "admin/delete" && m === "POST") {
        const login = norm(body.login);
        if (login === me.login) bad("Свой аккаунт удалить нельзя.");
        const u = LOGIN_RE.test(login) ? await st.get("users/" + login, { type: "json" }) : null;
        if (!u) return json({ ok: true });
        const waiting = (await readAllReqs(st)).filter((r) => r.status === "pending" && r.approvers.some((a) => a.login === login && a.status === "pending"));
        if (waiting.length) bad("Сотрудник ещё не принял решение по заявкам " + waiting.map((r) => "№ " + String(r.no).padStart(4, "0")).join(", ") + ". Пусть сначала решит, или автор исправит заявку и выберет другого согласующего. Пока можно закрыть ему доступ.");
        await st.delete("users/" + login);
        return json({ ok: true });
      }
      if (path === "admin/update" && m === "POST") {
        const login = norm(body.login);
        const u = LOGIN_RE.test(login) ? await st.get("users/" + login, { type: "json" }) : null;
        if (!u) return fail(404, "not_found", "Нет такого сотрудника.");
        if (body.name !== undefined) { const n = clean(body.name, 120); if (!n) bad("Напишите ФИО."); u.name = n; }
        if (body.position !== undefined) u.position = clean(body.position, 120);
        for (const k of ["approver", "accountant", "director", "admin", "blocked"]) if (body[k] !== undefined) u[k] = !!body[k];
        const acc = await readAccess(st, body.companies);
        if (acc) { u.companies = acc; }
        if (login === me.login && (!u.admin || u.blocked)) bad("Нельзя снять права администратора или закрыть доступ самому себе.");
        if (body.password) { validPw(body.password); Object.assign(u, hashPw(body.password)); u.fails = 0; u.lockUntil = 0; }
        if (body.password || u.blocked) u.v = (u.v || 0) + 1;
        await st.setJSON("users/" + login, u);
        return json({ user: publicUser(u) });
      }
    }
    return fail(404, "not_found", "Нет такого адреса.");
  } catch (e) {
    if (e instanceof HttpError) return fail(e.status, e.code, e.message);
    console.error(e);
    return fail(500, "server", "Ошибка сервера. Попробуйте ещё раз.");
  }
};

export const config = { path: "/api/*" };
