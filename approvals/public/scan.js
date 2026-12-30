// Чтение счёта прямо в браузере: текст из PDF, а для сканов и фото — распознавание (Tesseract).
// Файл никуда не отправляется. Результат — подсказка: менеджер проверяет поля.
let tessWorker = null, pdfjs = null;

async function loadPdf() {
  if (!pdfjs) {
    pdfjs = await import("/vendor/pdfjs/pdf.min.mjs");
    pdfjs.GlobalWorkerOptions.workerSrc = "/vendor/pdfjs/pdf.worker.min.mjs";
  }
  return pdfjs;
}
function loadScript(src) {
  return new Promise((ok, fail) => {
    if (window.Tesseract) return ok();
    const s = document.createElement("script");
    s.src = src; s.onload = ok; s.onerror = () => fail(new Error("Не удалось загрузить распознавание"));
    document.head.appendChild(s);
  });
}
async function ocrWorker() {
  if (tessWorker) return tessWorker;
  await loadScript("/vendor/tesseract/tesseract.min.js");
  tessWorker = await window.Tesseract.createWorker(["rus", "eng"], 1, {
    workerPath: "/vendor/tesseract/worker.min.js",
    corePath: "/vendor/tesseract/core",
    langPath: "/vendor/tesseract/lang",
    gzip: true,
  });
  return tessWorker;
}
function rotate(canvas, deg) {
  const c = document.createElement("canvas");
  const swap = deg % 180 !== 0;
  c.width = swap ? canvas.height : canvas.width; c.height = swap ? canvas.width : canvas.height;
  const g = c.getContext("2d");
  g.translate(c.width / 2, c.height / 2); g.rotate((deg * Math.PI) / 180);
  g.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
  return c;
}
async function ocr(canvas, onStep) {
  const w = await ocrWorker();
  onStep?.("Распознаём текст…");
  let best = await w.recognize(canvas);
  // повёрнутый скан: пробуем 90° и 270°, берём самый уверенный
  if (best.data.confidence < 55) {
    for (const deg of [90, 270]) {
      onStep?.("Скан повёрнут? Пробуем повернуть…");
      const r = await w.recognize(rotate(canvas, deg));
      if (r.data.confidence > best.data.confidence + 5) best = r;
    }
  }
  return { text: best.data.text, conf: best.data.confidence };
}
async function fileToCanvas(file) {
  const img = await createImageBitmap(file);
  const k = Math.min(1, 2400 / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  return c;
}

// ---------- разбор текста ----------
const CUR_RE = [["USD", /\bUSD\b|\$|долл/i], ["EUR", /\bEUR\b|€|евро/i], ["CNY", /\bCNY\b|\bRMB\b|юан/i], ["RUB", /\bRUB\b|(?<![А-Яа-я])руб/i], ["KZT", /\bKZT\b|тенге|₸|(?<![А-Яа-я])тг(?![А-Яа-я])/i]];
function num(s) {
  let t = String(s).replace(/[\s\u00a0]/g, "").replace(/[^\d.,]/g, "");
  if (!t) return NaN;
  const lc = t.lastIndexOf(","), ld = t.lastIndexOf(".");
  const dec = Math.max(lc, ld);
  if (dec > -1 && t.length - dec - 1 <= 2) t = t.slice(0, dec).replace(/[.,]/g, "") + "." + t.slice(dec + 1);
  else t = t.replace(/[.,]/g, "");
  return Number(t);
}
const cleanName = (s) => String(s || "").replace(/^[\s:;|,.\-—]+|[\s;|,.\-—]+$/g, "").replace(/\s{2,}/g, " ").slice(0, 120);
const MONTHS = { январ: 1, феврал: 2, март: 3, апрел: 4, ма: 5, июн: 6, июл: 7, август: 8, сентябр: 9, октябр: 10, ноябр: 11, декабр: 12 };

export function parseInvoice(text, companies = []) {
  const T = String(text || "").replace(/\r/g, "");
  const lines = T.split("\n").map((l) => l.trim()).filter(Boolean);
  const out = {};
  const after = (re) => {
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(re);
      if (!m) continue;
      let v = lines[i].slice(m.index + m[0].length);
      if (cleanName(v).length < 3 && lines[i + 1]) v = lines[i + 1];
      v = cleanName(v.split(/,?\s*(?:БИН|ИИН|BIN|ИНН|VAT|Legal|адрес|Address|р\/с|ИИК)(?![A-Za-zА-Яа-я])/i)[0]);
      if (v.length >= 3) return v;
    }
    return "";
  };
  // кому платим
  out.agent = after(/(?<![A-Za-zА-Яа-я])(?:Beneficiary(?!'s| ?bank| ?account)|Бенефициар(?! банк)|Поставщик|Получатель(?! платежа)|Исполнитель|Продавец|Seller|Supplier)(?![A-Za-zА-Яа-я])\s*:?/i);
  // кто платит — подскажем компанию
  const payer = after(/(?<![A-Za-zА-Яа-я])(?:PAYER|Плательщик|Покупатель|Заказчик|Buyer|Bill to)(?![A-Za-zА-Яа-я])\s*:?/i);
  out.payer = payer;
  if (payer && companies.length) {
    const n = (s) => s.toLowerCase().replace(/тоо|too|ип|ао|llp|[«»"'()\s.,]/g, "");
    const p = n(payer);
    const hit = companies.find((c) => { const k = n(c.name); return k && (p.includes(k) || k.includes(p) || (k.length > 6 && p.includes(k.slice(0, 8)))); });
    if (hit) out.company = hit.id;
  }
  // номер и дата
  const no = T.match(/(?:Invoice\s*(?:NO|No|№|#)\.?|Сч[её]т(?:\s+на\s+оплату)?\s*№|Инвойс\s*№|№\s*сч[её]та)\s*:?\s*([A-ZА-Я0-9][A-ZА-Яa-zа-я0-9\-\/_.]{1,40})/i);
  if (no) { out.invNo = no[1].replace(/[.]$/, ""); out.noLabel = /invoice|инвойс/i.test(no[0]) ? "Инвойс" : "Счёт"; }
  let d = T.match(/(?:Date|Дата|от)\s*:?\s*(\d{4})[.\-\/](\d{1,2})[.\-\/](\d{1,2})/i) || T.match(/(\d{4})[.\-\/](\d{2})[.\-\/](\d{2})/);
  if (d) out.invDate = `${d[1]}-${d[2].padStart(2, "0")}-${d[3].padStart(2, "0")}`;
  else if ((d = T.match(/(?:Date|Дата|от)\s*:?\s*(\d{1,2})[.\-\/](\d{1,2})[.\-\/](\d{4})/i))) out.invDate = `${d[3]}-${d[2].padStart(2, "0")}-${d[1].padStart(2, "0")}`;
  else if ((d = T.match(/от\s+(\d{1,2})\s+([а-я]+)\s+(\d{4})/i))) {
    const k = Object.keys(MONTHS).find((x) => d[2].toLowerCase().startsWith(x));
    if (k) out.invDate = `${d[3]}-${String(MONTHS[k]).padStart(2, "0")}-${d[1].padStart(2, "0")}`;
  }
  // сумма: сначала «к оплате», потом «итого / total»; с валютой рядом надёжнее
  const AMT = "(\\d[\\d\\s\\u00a0.,]{0,18}\\d)";
  const pats = [
    new RegExp("(?:Всего|Итого)\\s+к\\s+оплате[^\\d\\n]{0,40}" + AMT + "\\s*([A-Za-zА-Яа-я$€₸.]{0,6})", "i"),
    new RegExp("Сумма\\s+к\\s+оплате[^\\d\\n]{0,40}" + AMT + "\\s*([A-Za-zА-Яа-я$€₸.]{0,6})", "i"),
    new RegExp("total[^\\d\\n]{0,30}" + AMT + "\\s*(USD|EUR|CNY|RMB|KZT|RUB)", "i"),
    new RegExp("(?:Итого|Всего|Total)[^\\d\\n]{0,30}" + AMT + "\\s*([A-Za-zА-Яа-я$€₸.]{0,6})", "i"),
  ];
  for (const re of pats) {
    const all = [...T.matchAll(new RegExp(re.source, "gi"))];
    const m = all[all.length - 1];
    if (!m) continue;
    const v = num(m[1]);
    if (v > 0 && v < 1e12) {
      out.amount = Math.round(v * 100) / 100;
      const near = (m[2] || "") + " " + T.slice(Math.max(0, m.index - 30), m.index + m[0].length + 10);
      const cur = CUR_RE.find(([, r]) => r.test(m[2] || "")) || CUR_RE.find(([, r]) => r.test(near));
      if (cur) out.currency = cur[0];
      break;
    }
  }
  if (!out.currency) { const c = CUR_RE.find(([, r]) => r.test(T)); if (c) out.currency = c[0]; }
  // маршрут — в назначение
  const route = T.match(/\b([A-Z][a-z]{3,}|[А-Я][а-я]{3,})\s*[-–—]\s*([A-Z][a-z]{3,}|[А-Я][а-я]{3,})\b/);
  const bits = [];
  if (out.invNo) bits.push(out.noLabel + " № " + out.invNo + (out.invDate ? " от " + out.invDate.split("-").reverse().join(".") : ""));
  if (route) bits.push("маршрут " + route[1] + " — " + route[2]);
  if (bits.length) out.purpose = bits.join(", ");
  return out;
}

export async function readInvoice(file, { companies = [], onStep } = {}) {
  const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
  let text = "", source = "text", conf = 100;
  if (isPdf) {
    onStep?.("Читаем PDF…");
    const lib = await loadPdf();
    const doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), standardFontDataUrl: "/vendor/pdfjs/standard_fonts/" }).promise;
    for (let i = 1; i <= Math.min(2, doc.numPages); i++) {
      const tc = await (await doc.getPage(i)).getTextContent();
      let line = "", lastY = null;
      for (const it of tc.items) {
        const y = Math.round(it.transform[5]);
        if (lastY !== null && Math.abs(y - lastY) > 3) { text += line + "\n"; line = ""; }
        line += (line && !line.endsWith(" ") ? " " : "") + it.str; lastY = y;
      }
      text += line + "\n";
    }
    if (text.replace(/\s/g, "").length < 80) {
      source = "ocr";
      const page = await doc.getPage(1);
      const vp = page.getViewport({ scale: 2.2 });
      const c = document.createElement("canvas"); c.width = vp.width; c.height = vp.height;
      await page.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
      ({ text, conf } = await ocr(c, onStep));
    }
  } else {
    source = "ocr";
    ({ text, conf } = await ocr(await fileToCanvas(file), onStep));
  }
  const res = parseInvoice(text, companies);
  // по скану сумме доверяем меньше
  return { ...res, source, conf, text };
}
