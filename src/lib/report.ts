import { calc, dayKey, forecast, rub, type State, type Tx } from "@/lib/budget";
import { freeUntilIncome } from "@/lib/advisor-calc";

const DAY = 86400000;
const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const dateText = (key: string) =>
  new Date(key + "T12:00:00").toLocaleDateString("ru-RU", { day: "numeric", month: "long" });
export interface BalanceReport {
  at: string;
  balance: number;
  setAside: number;
  free: number;
  savings: number | null;
  rates: { window: number; days: number; expense: number | null; net: number | null }[];
  nextDate: string | null;
  nextAmount: number | null;
  daysToIncome: number | null;
  zeroDate: string | null;
  enough: boolean | null;
  payments: { date: string; name: string; amount: number }[];
}
function walletDelta(t: Tx) {
  if (["transfer", "goal", "savings"].includes(t.kind)) return 0;
  return t.kind === "expense" ? -t.amount : t.amount;
}
/** Full calendar days only; zero-spending days count. Partial today never inflates the rate. */
export function spendingRate(s: State, window: number, now = new Date()) {
  const end = midnight(now);
  const created = midnight(new Date(s.createdAt));
  const start = new Date(
    Math.max(+end - window * DAY, Number.isFinite(+created) ? +created : +end),
  );
  const days = Math.max(0, Math.round((+end - +start) / DAY));
  const txs = s.txs.filter((t) => +new Date(t.date) >= +start && +new Date(t.date) < +end);
  if (!days || !txs.length) return { window, days, expense: null, net: null };
  const life = txs.filter((t) => t.kind === "expense" && !t.obligationId && !t.goal && !t.family);
  return {
    window,
    days,
    expense: life.reduce((a, t) => a + t.amount, 0) / days,
    net: txs.reduce((a, t) => a + walletDelta(t), 0) / days,
  };
}
/** No new income scenario: life spending + unpaid planned payments, never a second reserve subtraction. */
export function makeBalanceReport(
  s: State,
  now = new Date(),
  includeSavings = false,
): BalanceReport {
  const c = calc(s, now);
  const rates = [spendingRate(s, 7, now), spendingRate(s, 14, now)];
  const rate = rates[1]?.expense;
  const events = forecast(s, 61, now)
    .flatMap((seg) => seg.events)
    .filter((e) => !e.paid);
  const seen = new Set<string>();
  const payments = events
    .filter((e) => {
      const key = e.refId + dayKey(e.date);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => +a.date - +b.date)
    .map((e) => ({ date: dayKey(e.date), name: e.name, amount: e.amount }));
  const next = c.next.income;
  const nextDate = next ? dayKey(c.next.date) : null;
  let zeroDate: string | null = c.total <= 0 ? dayKey(now) : null;
  let enough: boolean | null = null;
  if (rate != null) {
    let money = c.total;
    const today = midnight(now);
    // Use 60 days for a bounded scenario; never promise "never runs out".
    for (let i = 0; i < 60; i++) {
      const day = dayKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() + i));
      if (nextDate === day) enough = money >= 0 && zeroDate === null;
      const remainingDay =
        i === 0 ? Math.max(0, 1 - (now.getHours() * 60 + now.getMinutes()) / 1440) : 1;
      money -=
        payments.filter((p) => p.date === day).reduce((a, p) => a + p.amount, 0) +
        rate * remainingDay;
      if (money <= 0 && zeroDate === null) zeroDate = day;
    }
  }
  return {
    at: now.toISOString(),
    balance: c.total,
    setAside: c.setAside,
    free: freeUntilIncome(c),
    savings: includeSavings ? s.cushion : null,
    rates,
    nextDate,
    nextAmount: next?.amount ?? null,
    daysToIncome: next ? c.days : null,
    zeroDate,
    enough,
    payments: payments
      .filter((p) => p.date <= dayKey(new Date(+midnight(now) + 60 * DAY)))
      .slice(0, 3),
  };
}
export function reportText(r: BalanceReport) {
  const lines = [
    "Сводка баланса",
    new Date(r.at).toLocaleString("ru-RU", {
      day: "numeric",
      month: "long",
      hour: "2-digit",
      minute: "2-digit",
    }),
    `На карте и наличными: ${rub(r.balance)}`,
    `Всё отложенное: ${rub(r.setAside)}`,
    `На жизнь до дохода: ${rub(r.free)}`,
  ];
  if (r.savings !== null) lines.push(`Накопления отдельно: ${rub(r.savings)}`);
  for (const rate of r.rates) {
    lines.push(
      rate.expense === null
        ? `Темп за ${rate.window} дней: недостаточно записей`
        : `Повседневные траты за ${rate.days} дн.: ${rub(rate.expense)}/день`,
    );
    if (rate.net !== null)
      lines.push(
        `Изменение баланса за ${rate.days} дн.: ${rate.net >= 0 ? "+" : "−"}${rub(Math.abs(rate.net))}/день (с поступлениями и всеми движениями)`,
      );
  }
  lines.push(
    r.nextDate
      ? `В плане доход ${dateText(r.nextDate)}: ${rub(r.nextAmount ?? 0)} (ожидаемый, ещё не получен)`
      : "Ближайший доход не задан — условный срок приложения не является выплатой.",
  );
  lines.push(
    r.zeroDate
      ? `Без новых поступлений и при темпе за 14 дней деньги закончатся примерно ${dateText(r.zeroDate)}.`
      : r.rates[1]?.expense == null
        ? "Прогноз окончания денег пока недоступен."
        : "В сценарии без поступлений за ближайшие 60 дней остаток не исчерпан.",
  );
  if (r.enough !== null)
    lines.push(
      r.enough
        ? "При этом темпе остатка достаточно до планового дохода."
        : "При этом темпе остаток исчерпается до планового дохода.",
    );
  if (r.payments.length)
    lines.push(
      "Ближайшие неоплаченные платежи:",
      ...r.payments.map((p) => `${dateText(p.date)} · ${p.name} · ${rub(p.amount)}`),
    );
  lines.push(
    "Оценка по записанным операциям, а не данным банка. Дни без записей считаются без трат; пропуски и новые покупки меняют прогноз. Накопления не расходуются в сценарии. Плановые платежи учтены отдельно от повседневного темпа.",
  );
  return lines
    .join("\n")
    .replace(/(^|[ \n])((?:в|на|с|к|из|по|о|у|не|но|а|и|же|ли)) /g, "$1$2\u00a0")
    .replace(/₽\/день/g, "₽\u00a0/день");
}
