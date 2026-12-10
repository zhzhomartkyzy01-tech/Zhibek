// Уведомления: Telegram-бот и почта (через Resend). Оба канала необязательные:
// если переменные окружения не заданы, уведомления просто не отправляются.

export const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export const hasTelegram = () => !!process.env.TELEGRAM_BOT_TOKEN;
export const hasEmail = () => !!(process.env.RESEND_API_KEY && process.env.MAIL_FROM);

async function withTimeout(p, ms = 6000) {
  let t;
  try {
    return await Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => rej(new Error("timeout")), ms); })]);
  } finally { clearTimeout(t); }
}

export async function tgCall(method, payload) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return null;
  try {
    const r = await withTimeout(fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    }));
    return await r.json().catch(() => null);
  } catch (e) {
    console.error("telegram", method, e.message);
    return null;
  }
}

export async function sendTelegram(chatId, html) {
  if (!chatId) return false;
  const r = await tgCall("sendMessage", { chat_id: chatId, text: html.slice(0, 4000), parse_mode: "HTML", disable_web_page_preview: true });
  return !!r?.ok;
}

export async function sendEmail(to, subject, html) {
  if (!hasEmail() || !to) return false;
  let r;
  try {
    r = await withTimeout(fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer " + process.env.RESEND_API_KEY },
    body: JSON.stringify({
      from: process.env.MAIL_FROM, to: [to], subject,
      html: `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.5;color:#1B1F27">${html.replace(/\n/g, "<br>")}</div>`,
    }),
    }));
  } catch (e) { console.error("email", e.message); return false; }
  return r.ok;
}

// Отправить пользователю по каналам, которые он выбрал в настройках.
export async function notifyUser(u, html, subject = "Ассистент CEO") {
  if (!u) return false;
  const n = u.notify || {};
  const jobs = [];
  if (u.tg && n.tg !== false) jobs.push(sendTelegram(u.tg, html));
  if (u.email && n.email === true) jobs.push(sendEmail(u.email, subject, html));
  const res = await Promise.allSettled(jobs);
  return res.some((r) => r.status === "fulfilled" && r.value);
}

export async function notifyMany(users, html, subject) {
  const seen = new Set();
  const list = users.filter((u) => u && !seen.has(u.login) && seen.add(u.login));
  await Promise.allSettled(list.map((u) => notifyUser(u, html, subject)));
}
