// Штампы на документе: собирает все приложенные файлы (PDF и фото) в один PDF,
// ставит на первую страницу штампы «СОГЛАСОВАНО / ОТКЛОНЕНО / ОПЛАЧЕНО» с ФИО, датой и временем,
// и добавляет в конец «Лист согласования» с полными комментариями.
import { PDFDocument, rgb, degrees } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { REGULAR, BOLD } from "./fonts.mjs";

const TZ = process.env.TIME_ZONE || "Asia/Almaty";
const A4 = [595.28, 841.89];

const INK = {
  approved: rgb(0.09, 0.27, 0.68),
  rejected: rgb(0.78, 0.12, 0.12),
  paid: rgb(0.05, 0.5, 0.25),
};
const GRAY = rgb(0.35, 0.38, 0.42);
const DARK = rgb(0.1, 0.12, 0.14);
const LINE = rgb(0.82, 0.84, 0.87);

export const URGENCY = { normal: "Обычная", urgent: "Срочно", asap: "Очень срочно" };
export const STATUS = {
  pending: "На согласовании",
  rejected: "Отклонён",
  approved: "Согласован, ожидает оплаты",
  paid: "Оплачен",
  cancelled: "Отозван",
};

export function fmtDate(ts, withTime = true) {
  if (!ts) return "";
  const o = { timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric" };
  if (withTime) Object.assign(o, { hour: "2-digit", minute: "2-digit", hour12: false });
  return new Intl.DateTimeFormat("ru-RU", o).format(new Date(ts)).replace(",", "");
}
export function fmtMoney(n, cur) {
  const s = Number(n || 0).toLocaleString("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/ | /g, " ");
  return s + " " + (cur || "");
}
// Служебные записки на оплату: вид расхода и статьи
export const EXP_TYPES = { transport: "Доп. расходы по перевозке", admin: "Административные расходы" };
export const EXP_CATS = {
  transport: ["Простой / сверхнормативное хранение", "Погрузка, разгрузка, перегруз", "Доп. услуги агента / экспедитора", "Таможенные и портовые сборы", "Штрафы и неустойки", "Охрана, сопровождение, страхование", "Прочее по перевозке"],
  admin: ["Аренда и коммунальные услуги", "Связь и интернет", "Канцтовары и хозтовары", "Командировка", "Ремонт и обслуживание", "Обучение", "Представительские расходы", "Прочие административные"],
};
const reqNo = (r) => "№ " + String(r.no || 0).padStart(4, "0");

// Рисование в «видимых» координатах страницы, с учётом поворота (/Rotate) и смещения CropBox.
function viewOf(page) {
  const box = page.getCropBox ? page.getCropBox() : page.getMediaBox();
  const rot = ((page.getRotation().angle % 360) + 360) % 360;
  const W = box.width, H = box.height;
  const vw = rot === 90 || rot === 270 ? H : W;
  const vh = rot === 90 || rot === 270 ? W : H;
  const map = (vx, vy) => {
    let x, y;
    if (rot === 90) { x = W - vy; y = vx; }
    else if (rot === 180) { x = W - vx; y = H - vy; }
    else if (rot === 270) { x = vy; y = H - vx; }
    else { x = vx; y = vy; }
    return { x: x + box.x, y: y + box.y };
  };
  const angle = degrees(rot);
  return {
    vw, vh,
    rect(vx, vy, w, h, o) { page.drawRectangle({ ...map(vx, vy), width: w, height: h, rotate: angle, ...o }); },
    text(s, vx, vy, o) { if (s) page.drawText(s, { ...map(vx, vy), rotate: angle, ...o }); },
  };
}

function cleaner(font) {
  const ok = new Set(font.getCharacterSet());
  return (s) => Array.from(String(s ?? "").replace(/[\r\t]+/g, " ")).map((ch) => (ch === "\n" || ok.has(ch.codePointAt(0)) ? ch : "")).join("");
}
function fit(font, size, s, maxW) {
  if (font.widthOfTextAtSize(s, size) <= maxW) return s;
  let t = s;
  while (t.length > 1 && font.widthOfTextAtSize(t + "…", size) > maxW) t = t.slice(0, -1);
  return t + "…";
}
function wrap(font, size, s, maxW) {
  const out = [];
  for (const para of String(s).split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const test = line ? line + " " + word : word;
      if (font.widthOfTextAtSize(test, size) <= maxW) { line = test; continue; }
      if (line) out.push(line);
      line = word;
      while (font.widthOfTextAtSize(line, size) > maxW && line.length > 1) {
        let cut = line.length - 1;
        while (cut > 1 && font.widthOfTextAtSize(line.slice(0, cut), size) > maxW) cut--;
        out.push(line.slice(0, cut));
        line = line.slice(cut);
      }
    }
    out.push(line);
  }
  return out;
}

async function appendFile(doc, f) {
  const bytes = f.bytes;
  if (f.type === "application/pdf") {
    const src = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
    const pages = await doc.copyPages(src, src.getPageIndices());
    pages.forEach((p) => doc.addPage(p));
    return;
  }
  const img = f.type === "image/png" ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
  // Страница по размеру фото, вписанная в ширину A4 (у сканов так удобнее читать и печатать).
  const landscape = img.width > img.height;
  const [pw, ph] = landscape ? [A4[1], A4[0]] : A4;
  const k = Math.min(pw / img.width, ph / img.height);
  const w = img.width * k, h = img.height * k;
  const page = doc.addPage([pw, ph]);
  page.drawImage(img, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
}

// files: [{ type, bytes, name }]
export async function checkPdf(bytes) {
  const d = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  return d.getPageCount();
}

export async function buildStamped(r, files) {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const reg = await doc.embedFont(Buffer.from(REGULAR, "base64"), { subset: true });
  const bold = await doc.embedFont(Buffer.from(BOLD, "base64"), { subset: true });
  const c = cleaner(reg);
  const memo = r.kind === "memo";
  doc.setTitle((memo ? "Служебная записка " : "Счёт ") + reqNo(r) + " — " + c(r.client));
  doc.setCreator("Согласование счетов");

  if (memo) drawMemo(doc, r, reg, bold, c);

  const broken = [];
  for (const f of files) {
    try { await appendFile(doc, f); } catch (e) { broken.push(f.name); }
  }

  // ---- штампы на первой странице ----
  const stamps = [];
  for (const a of r.approvers || []) {
    if (a.status === "approved" || a.status === "rejected") stamps.push({ kind: a.status, name: a.name, pos: a.position, at: a.at, comment: a.comment });
  }
  stamps.sort((a, b) => a.at - b.at);
  if (r.status === "paid" && r.payment) stamps.push({ kind: "paid", name: r.payment.name, pos: "Бухгалтерия", at: r.payment.at, comment: r.payment.comment });

  if (doc.getPageCount() > 0 && stamps.length) {
    const v = viewOf(doc.getPage(0));
    const SW = Math.min(158, (v.vw - 24) / 2), SH = 58, GAP = 6, M = 12;
    let col = 0, row = 0;
    const perRow = Math.max(1, Math.floor((v.vw - 2 * M + GAP) / (SW + GAP)));
    for (const s of stamps) {
      const x = v.vw - M - SW - col * (SW + GAP);
      const y = M + row * (SH + GAP);
      const ink = INK[s.kind];
      v.rect(x, y, SW, SH, { color: rgb(1, 1, 1), opacity: 0.72, borderColor: ink, borderWidth: 1.4, borderOpacity: 0.95 });
      v.rect(x + 2.5, y + 2.5, SW - 5, SH - 5, { borderColor: ink, borderWidth: 0.5, borderOpacity: 0.8 });
      const title = s.kind === "approved" ? "СОГЛАСОВАНО" : s.kind === "rejected" ? "ОТКЛОНЕНО" : "ОПЛАЧЕНО";
      const tx = x + 7, tw = SW - 14;
      v.text(title, tx, y + SH - 14, { font: bold, size: 8.5, color: ink });
      const when = fmtDate(s.at);
      v.text(when, x + SW - 7 - reg.widthOfTextAtSize(when, 6.8), y + SH - 14, { font: reg, size: 6.8, color: ink });
      v.text(fit(bold, 7.4, c(s.name), tw), tx, y + SH - 25, { font: bold, size: 7.4, color: ink });
      if (s.pos) v.text(fit(reg, 6.3, c(s.pos), tw), tx, y + SH - 34, { font: reg, size: 6.3, color: ink });
      if (s.comment) {
        const lines = wrap(reg, 6, c(s.comment).replace(/\n/g, " "), tw);
        const show = lines.slice(0, 2);
        if (lines.length > 2) show[1] = fit(reg, 6, show[1] + " …", tw);
        show.forEach((ln, i) => v.text((i === 0 ? "«" : "") + ln + (i === show.length - 1 ? "»" : ""), tx, y + 16 - i * 7.5, { font: reg, size: 6, color: ink }));
      }
      col++;
      if (col >= perRow) { col = 0; row++; }
    }
  }

  // ---- лист согласования ----
  let page, y;
  const PW = A4[0], PH = A4[1], L = 48, R = PW - 48, TW = R - L;
  const newPage = () => { page = doc.addPage(A4); y = PH - 56; };
  const need = (h) => { if (y - h < 50) newPage(); };
  const text = (s, x, size, o = {}) => page.drawText(c(s), { x, y, size, font: o.bold ? bold : reg, color: o.color || DARK });
  newPage();

  text(memo ? "ЛИСТ СОГЛАСОВАНИЯ СЛУЖЕБНОЙ ЗАПИСКИ" : "ЛИСТ СОГЛАСОВАНИЯ СЧЁТА НА ОПЛАТУ", L, 15, { bold: true });
  y -= 20;
  text(reqNo(r) + "  ·  создан " + fmtDate(r.created), L, 10, { color: GRAY });
  y -= 26;

  const rows = memo ? [
    ["Вид расхода", EXP_TYPES[r.expType] || "—"],
    ["Статья", r.category],
    ...(r.expType === "transport" ? [["Перевозка", r.ref], ["Перевыставить клиенту", r.rebill ? "Да" : "Нет"]] : []),
    ["За что платим", r.client],
    ["Получатель", r.agent],
  ] : [
    ["Клиент", r.client],
    ["Агент", r.agent],
    ["Сумма", fmtMoney(r.amount, r.currency)],
    ["Срочность", (URGENCY[r.urgency] || r.urgency) + (r.dueDate ? ", оплатить до " + r.dueDate.split("-").reverse().join(".") : "")],
    [memo ? "Обоснование" : "Назначение / комментарий", r.purpose || "—"],
    ["Инициатор", r.authorName + (r.authorPosition ? ", " + r.authorPosition : "")],
    ["Статус", STATUS[r.status] || r.status],
  ];
  for (const [k, val] of rows) {
    const lines = wrap(reg, 10, c(val || "—"), TW - 150);
    need(lines.length * 13 + 6);
    text(k, L, 9.5, { color: GRAY });
    lines.forEach((ln, i) => { page.drawText(ln, { x: L + 150, y: y - i * 13, size: 10, font: i === 0 && k === "Сумма" ? bold : reg, color: DARK }); });
    y -= lines.length * 13 + 6;
  }

  y -= 10;
  need(40);
  text("Согласующие", L, 12, { bold: true });
  y -= 8;
  page.drawLine({ start: { x: L, y }, end: { x: R, y }, thickness: 0.8, color: LINE });
  y -= 16;
  const ST = { pending: ["Ожидает", GRAY], approved: ["Согласовано", INK.approved], rejected: ["Отклонено", INK.rejected] };
  (r.approvers || []).forEach((a, i) => {
    const com = a.comment ? wrap(reg, 9, "Комментарий: " + c(a.comment), TW - 20) : [];
    need(30 + com.length * 12);
    const [lbl, col] = ST[a.status] || ST.pending;
    text(i + 1 + ". " + a.name, L, 10.5, { bold: true });
    const right = lbl + (a.at ? "  " + fmtDate(a.at) : "");
    page.drawText(c(right), { x: R - bold.widthOfTextAtSize(c(right), 9.5), y, size: 9.5, font: bold, color: col });
    y -= 13;
    if (a.position) { text(a.position, L + 14, 9, { color: GRAY }); y -= 12; }
    com.forEach((ln) => { page.drawText(ln, { x: L + 14, y, size: 9, font: reg, color: DARK }); y -= 12; });
    y -= 4;
    page.drawLine({ start: { x: L, y: y + 2 }, end: { x: R, y: y + 2 }, thickness: 0.4, color: LINE });
    y -= 12;
  });

  if (r.payment) {
    y -= 6;
    need(70);
    text("Оплата", L, 12, { bold: true });
    y -= 18;
    text("Оплатил(а): " + r.payment.name + "  ·  " + fmtDate(r.payment.at), L, 10, { color: INK.paid, bold: true });
    y -= 14;
    if (r.payment.comment) for (const ln of wrap(reg, 9.5, "Комментарий: " + c(r.payment.comment), TW)) { need(14); page.drawText(ln, { x: L, y, size: 9.5, font: reg, color: DARK }); y -= 13; }
    if (r.payment.files?.length) { need(14); text("Платёжное поручение приложено в системе: " + r.payment.files.map((f) => f.name).join(", "), L, 9, { color: GRAY }); y -= 13; }
  }
  if (broken.length) {
    y -= 8; need(14);
    text("Не удалось встроить файлы (откройте их отдельно в системе): " + broken.join(", "), L, 9, { color: INK.rejected });
    y -= 13;
  }
  y -= 10; need(14);
  text("Сформировано " + fmtDate(Date.now()) + ". Отметки поставлены автоматически системой согласования.", L, 8, { color: GRAY });

  return await doc.save();
}

// Первая страница служебной записки: сайт составляет её сам из полей формы.
// Внизу оставлено место под штампы согласования.
function drawMemo(doc, r, reg, bold, c) {
  const PW = A4[0], PH = A4[1], L = 60, R = PW - 56, TW = R - L;
  let page = doc.addPage(A4), y = PH - 64, first = true;
  const floor = () => (first ? 170 : 56);
  const need = (h) => { if (y - h < floor()) { page = doc.addPage(A4); y = PH - 64; first = false; } };
  const put = (s, x, size, o = {}) => page.drawText(c(s), { x, y, size, font: o.bold ? bold : reg, color: o.color || DARK });
  const para = (s, x, size, w, o = {}) => { for (const ln of wrap(o.bold ? bold : reg, size, c(s), w)) { need(size + 4); page.drawText(ln, { x, y, size, font: o.bold ? bold : reg, color: o.color || DARK }); y -= size + 4; } };

  // кому / от кого — справа
  const RX = PW / 2 + 10, RW = R - RX;
  put("Кому:", RX, 9.5, { color: GRAY }); y -= 14;
  for (const a of r.approvers || []) para(a.name + (a.position ? ", " + a.position : ""), RX, 10, RW);
  y -= 6;
  put("От:", RX, 9.5, { color: GRAY }); y -= 14;
  para(r.authorName + (r.authorPosition ? ", " + r.authorPosition : ""), RX, 10, RW);

  y -= 26;
  const title = "СЛУЖЕБНАЯ ЗАПИСКА";
  page.drawText(title, { x: (PW - bold.widthOfTextAtSize(title, 16)) / 2, y, size: 16, font: bold, color: DARK });
  y -= 18;
  const sub = reqNo(r) + " от " + fmtDate(r.created, false);
  page.drawText(c(sub), { x: (PW - reg.widthOfTextAtSize(c(sub), 10)) / 2, y, size: 10, font: reg, color: GRAY });
  y -= 30;
  para("О выплате: " + r.client, L, 11.5, TW, { bold: true });
  y -= 8;
  para("Прошу согласовать и оплатить расход:", L, 10.5, TW);
  y -= 6;

  const rows = [
    ["Вид расхода", EXP_TYPES[r.expType] || "—"],
    ["Статья расхода", r.category],
    ...(r.expType === "transport" ? [["Перевозка", r.ref]] : []),
    ["Получатель", r.agent],
    ["Сумма", fmtMoney(r.amount, r.currency)],
    ["Срочность", (URGENCY[r.urgency] || r.urgency) + (r.dueDate ? ", оплатить до " + r.dueDate.split("-").reverse().join(".") : "")],
    ...(r.expType === "transport" ? [["Перевыставить клиенту", r.rebill ? "Да" : "Нет"]] : []),
  ];
  const KW = 140;
  for (const [k, v] of rows) {
    const lines = wrap(k === "Сумма" ? bold : reg, 10.5, c(v || "—"), TW - KW - 12);
    need(lines.length * 14 + 8);
    page.drawLine({ start: { x: L, y: y + 12 }, end: { x: R, y: y + 12 }, thickness: 0.4, color: LINE });
    put(k, L + 6, 9.5, { color: GRAY });
    lines.forEach((ln, i) => page.drawText(ln, { x: L + KW, y: y - i * 14, size: 10.5, font: k === "Сумма" ? bold : reg, color: DARK }));
    y -= lines.length * 14 + 6;
  }
  page.drawLine({ start: { x: L, y: y + 12 }, end: { x: R, y: y + 12 }, thickness: 0.4, color: LINE });
  y -= 14;
  need(30);
  put("Обоснование", L, 11, { bold: true }); y -= 16;
  para(r.purpose || "—", L, 10.5, TW);
  y -= 10;
  need(30);
  put("Приложения", L, 11, { bold: true }); y -= 16;
  if (r.files?.length) r.files.forEach((f, i) => para(i + 1 + ". " + f.name, L, 10, TW));
  else para("нет", L, 10, TW, { color: GRAY });
  y -= 18;
  need(30);
  para("Инициатор: " + r.authorName + (r.authorPosition ? ", " + r.authorPosition : "") + ". Подано в системе согласования " + fmtDate(r.created) + ".", L, 9.5, TW, { color: GRAY });
}
