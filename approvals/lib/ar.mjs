// Дебиторка: счета, выставленные клиентам, график оплат по условиям договора и поступления.
// Расчёт общий для сервера и сайта (копия — в public/index.html, функция arCalc).

export const TERMS = { prepay: "Предоплата 100%", split: "Частичная предоплата", post: "Постоплата" };

const addDaysIso = (iso, n) => {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const daysBetween = (a, b) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 864e5);

// График: из каких частей состоит оплата и когда каждая должна прийти.
// due = null, если срок считается от АВР, а дата АВР ещё не указана.
export function arCalc(r, today) {
  const amt = r.amount;
  const base = r.postFrom === "invoice" ? r.invDate : r.avrDate || null;
  const fromTxt = r.postFrom === "invoice" ? "от даты счёта" : "после АВР";
  let parts;
  if (r.terms === "prepay") parts = [{ label: "Предоплата 100%", amount: amt, due: addDaysIso(r.invDate, r.prepayDays) }];
  else if (r.terms === "split") {
    const a1 = Math.round(amt * r.prepayPct) / 100;
    parts = [
      { label: "Предоплата " + r.prepayPct + "%", amount: a1, due: addDaysIso(r.invDate, r.prepayDays) },
      { label: "Остаток " + (100 - r.prepayPct) + "% — " + r.postDays + " дн. " + fromTxt, amount: Math.round((amt - a1) * 100) / 100, due: base ? addDaysIso(base, r.postDays) : null },
    ];
  } else parts = [{ label: "Постоплата — " + r.postDays + " дн. " + fromTxt, amount: amt, due: base ? addDaysIso(base, r.postDays) : null }];

  const paid = Math.round((r.payments || []).reduce((s, p) => s + p.amount, 0) * 100) / 100;
  let rest = paid;
  for (const p of parts) {
    p.paid = Math.min(p.amount, Math.max(0, rest));
    rest = Math.round((rest - p.paid) * 100) / 100;
    p.left = Math.round((p.amount - p.paid) * 100) / 100;
    p.overdue = p.left > 0.004 && p.due && p.due < today ? daysBetween(p.due, today) : 0;
  }
  const left = Math.max(0, Math.round((amt - paid) * 100) / 100);
  const open = parts.filter((p) => p.left > 0.004);
  const overdueDays = Math.max(0, ...open.map((p) => p.overdue));
  const overdueSum = Math.round(open.filter((p) => p.overdue).reduce((s, p) => s + p.left, 0) * 100) / 100;
  const nextDue = open.map((p) => p.due).filter(Boolean).sort()[0] || null;
  let state;
  if (r.cancelled) state = "cancelled";
  else if (left <= 0.004) state = "paid";
  else if (overdueDays) state = "overdue";
  else if (open.length && open.every((p) => !p.due)) state = "avr";
  else if (paid > 0) state = "partial";
  else state = "waiting";
  return { parts, paid, left, overdueDays, overdueSum, nextDue, state, waitAvr: open.some((p) => !p.due) };
}
