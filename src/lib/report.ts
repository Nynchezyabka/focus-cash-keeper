import { calc, dayKey, forecast, obligationDue, remainingPayment, rub, type State, type Tx } from "@/lib/budget";
import { scheduleTotals } from "@/lib/loan-schedule";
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
  paymentReserve: number;
  laterReserve: number;
  paymentShortfall: number;
  undatedDebts: { name: string; left: number }[];
  credits: {
    name: string;
    left: number;
    remaining: number;
    rows: { date: string; amount: number; number: number; total: number }[];
  }[];
  /** «Сегодня свободно» from the main screen; negative when today went over the daily amount. */
  today: number | null;
  savings: number | null;
  rates: {
    window: number;
    days: number;
    expense: number | null;
    net: number | null;
    income: number | null;
    outflow: number | null;
    /** purchases the person marked as one-off: real expenses, left out of the usual rate */
    oneOff: { count: number; sum: number };
  }[];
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
/** An ordinary purchase: the only kind that can count in the usual rate or be marked one-off. */
export const isRatePurchase = (t: Tx) =>
  t.kind === "expense" && !t.obligationId && !t.goal && !t.family;
/** Operations of the last `window` full calendar days — the same period the usual rate uses. */
export function rateWindow(s: State, window: number, now = new Date()) {
  const end = midnight(now);
  const created = midnight(new Date(s.createdAt));
  const start = new Date(
    Math.max(+end - window * DAY, Number.isFinite(+created) ? +created : +end),
  );
  const days = Math.max(0, Math.round((+end - +start) / DAY));
  const txs = s.txs.filter((t) => +new Date(t.date) >= +start && +new Date(t.date) < +end);
  return { days, txs };
}
/** Full calendar days only; zero-spending days count. Partial today never inflates the rate. */
export function spendingRate(s: State, window: number, now = new Date()) {
  const { days, txs } = rateWindow(s, window, now);
  const marked = txs.filter((t) => isRatePurchase(t) && t.excludeFromRate);
  const oneOff = { count: marked.length, sum: marked.reduce((a, t) => a + t.amount, 0) };
  if (!days || !txs.length)
    return { window, days, expense: null, net: null, income: null, outflow: null, oneOff };
  const life = txs.filter((t) => isRatePurchase(t) && !t.excludeFromRate);
  return {
    oneOff,
    window,
    days,
    expense: life.reduce((a, t) => a + t.amount, 0) / days,
    income: txs.filter((t) => t.kind === "income").reduce((a, t) => a + t.amount, 0),
    outflow: txs.filter((t) => t.kind === "expense").reduce((a, t) => a + t.amount, 0),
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
  const nextDate = c.hasIncomeDate ? dayKey(c.next.date) : null;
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
    paymentReserve: Math.min(c.setAside, c.held + c.saving.reduce((sum, x) => sum + x.part, 0)),
    laterReserve: c.aheadEven,
    paymentShortfall: c.shortfall,
    undatedDebts: s.obligations.filter((o) => o.noDate).map((o) => ({
      name: o.name, left: remainingPayment(s, o, obligationDue(o, now)),
    })).filter((o) => o.left > 0),
    credits: s.obligations
      .filter((o) => o.schedule?.length)
      .map((o) => {
        const totals = scheduleTotals(s, o);
        return {
          name: o.name,
          left: totals.left,
          remaining: totals.remaining,
          rows: totals.rows
            .map((r, i) => ({
              date: r.payment.once!,
              amount: r.left,
              number: i + 1,
              total: totals.rows.length,
            }))
            .filter((r) => r.amount > 0)
            .slice(0, 3),
        };
      })
      .filter((o) => o.left > 0)
      .slice(0, 3),
    today: c.hasIncomeDate ? c.freeToday : null,
    savings: includeSavings ? s.cushion : null,
    rates,
    nextDate,
    nextAmount: next?.amount ?? null,
    daysToIncome: c.hasIncomeDate ? c.days : null,
    zeroDate,
    enough,
    payments: payments
      .filter((p) => p.date <= dayKey(new Date(+midnight(now) + 60 * DAY)))
      .slice(0, 3),
  };
}
export const SECTIONS = [
  ["balance", "Всего денег"],
  ["setAside", "Резерв"],
  ["free", "Доступно на жизнь"],
  ["rate", "Поступления и расходы"],
  ["scenario", "Сценарий по прошлому темпу"],
  ["payments", "Платежи и кредиты"],
  ["savings", "Накопления"],
] as const;
export type Section = (typeof SECTIONS)[number][0];
export type Sections = Record<Section, boolean>;
export const DEFAULT_SECTIONS: Sections = {
  balance: true,
  setAside: true,
  free: true,
  rate: true,
  scenario: false,
  payments: true,
  savings: false,
};
export const resolveSections = (chosen?: Partial<Sections>): Sections => ({
  ...DEFAULT_SECTIONS,
  ...chosen,
});
/** «1 покупка, 2 покупки, 5 покупок» */
export const purchases = (n: number) =>
  n % 10 === 1 && n % 100 !== 11
    ? "покупка"
    : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14)
      ? "покупки"
      : "покупок";
const esc = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** One Telegram message: only <b>/<i> tags, so the same text stays readable with the tags removed. */
export function reportHtml(r: BalanceReport, chosen?: Partial<Sections>) {
  const on = resolveSections(chosen);
  const blocks: string[][] = [
    [
      "🌿 <b>Сводка баланса</b>",
      new Date(r.at).toLocaleString("ru-RU", {
        day: "numeric",
        month: "long",
        hour: "2-digit",
        minute: "2-digit",
      }),
    ],
  ];
  if (on.free) {
    const lines = [
      r.today === null
        ? "Дневной ориентир не рассчитан: дата дохода не указана."
        : r.today >= 0
          ? `💚 <b>Свободно сегодня: ${rub(r.today)}</b>`
          : `💚 <b>Свободно сегодня: 0 ₽</b> (сверх дневной суммы ${rub(-r.today)})`,
      `Доступно на жизнь${r.nextDate ? " до " + dateText(r.nextDate) : " вне резерва"}: ${rub(r.free)}`,
    ];
    blocks.push(lines);
  }
  const money: string[] = [];
  if (on.balance) money.push(`💳 Всего на карте и наличными: ${rub(r.balance)}`);
  if (on.setAside) {
    // One line when the whole reserve is for planned payments; a breakdown only when there is something to break down.
    if (r.laterReserve > 0 && r.paymentReserve > 0) {
      money.push(`🔒 В резерве: ${rub(r.setAside)}`);
      money.push(`• на платежи и покупки по плану: ${rub(r.paymentReserve)}`);
      money.push(`• на следующие дни сверх дневного ориентира: ${rub(r.laterReserve)}`);
    } else if (r.laterReserve > 0)
      money.push(`🔒 В резерве на следующие дни сверх дневного ориентира: ${rub(r.setAside)}`);
    else money.push(`🔒 В резерве на платежи и покупки по плану: ${rub(r.setAside)}`);
    if (r.paymentShortfall > 0)
      money.push(
        `До ближайшего дохода не зарезервировано на платежи: ${rub(r.paymentShortfall)} (с учётом минимума на жизнь).`,
      );
  }
  if (on.savings && r.savings !== null) money.push(`🏦 Накопления отдельно: ${rub(r.savings)}`);
  if (money.length) blocks.push(money);
  if (r.nextDate)
    blocks.push([
      `🗓 Доход в плане ${dateText(r.nextDate)}: ${r.nextAmount === null ? "сумма не указана" : rub(r.nextAmount)} (ожидаемый, ещё не получен)`,
    ]);
  else blocks.push(["Ближайший доход не задан."]);
  if (on.payments && r.payments.length)
    blocks.push([
      "🗓 <b>Ближайшие платежи</b>",
      ...r.payments.map(
        (p) => `• ${dateText(p.date)} · ${esc(p.name.slice(0, 60))} · ${rub(p.amount)}`,
      ),
    ]);
  if (on.payments && r.credits.length)
    blocks.push([
      "🧾 <b>Кредиты и рассрочки</b>",
      ...r.credits.flatMap((credit) => [
        `${esc(credit.name.slice(0, 60))}: осталось по графику ${rub(credit.left)}, платежей ${credit.remaining}`,
        ...credit.rows.map(
          (row) => `• ${dateText(row.date)} · ${row.number}/${row.total} · ${rub(row.amount)}`,
        ),
      ]),
      "Остаток по сохранённому графику, не справка банка; показаны ближайшие неоплаченные строки.",
    ]);
  if (on.payments && r.undatedDebts.length)
    blocks.push([
      "🧾 <b>Долги без срока</b>",
      ...r.undatedDebts.map((o) => `• ${esc(o.name)} · осталось ${rub(o.left)}`),
      "Дата возврата не задана; в резерв и прогноз не включены.",
    ]);
  if (on.rate) {
    const lines = ["📊 <b>Поступления и расходы</b>"];
    for (const rate of r.rates.filter((x) => x.window === 14)) {
      if (rate.income === null || rate.outflow === null) {
        lines.push(`За ${rate.window} дней: недостаточно записей`);
        continue;
      }
      const delta = rate.income - rate.outflow;
      lines.push(
        `За ${rate.days} дн.: +${rub(rate.income)} / −${rub(rate.outflow)} · разница ${delta > 0 ? "+" : delta < 0 ? "−" : ""}${rub(Math.abs(delta))}`,
      );
    }
    blocks.push(lines);
  }
  if (on.scenario) {
    const lines = ["🔎 <b>Сценарий по прошлому темпу</b>"];
    if (!r.nextDate) lines.push("Нет даты дохода — срок для сравнения не задан.");
    else if (r.rates[1]?.expense == null) lines.push("Недостаточно записей для сценария.");
    else {
      lines.push(
        `Если следующие дни будут похожи на последние 14: ≈ ${rub(r.rates[1].expense)} обычных трат в день, плюс платежи по плану.`,
      );
      lines.push(
        r.enough === null
          ? "Дата дохода за пределами расчёта — сравнение пока недоступно."
          : r.enough
            ? "В этом сценарии текущего остатка достаточно до ожидаемого дохода."
            : "В этом сценарии текущего остатка может не хватить до ожидаемого дохода.",
      );
      const marked = r.rates[1].oneOff;
      lines.push(
        marked.count
          ? `Отмечено разовыми и в темп не входит: ${marked.count} ${purchases(marked.count)} на ${rub(marked.sum)}. Остальные покупки учитываются. Запасы дома сценарий не оценивает.`
          : "Разовые покупки учитываются в темпе, если вы не пометили их отдельно. Запасы дома сценарий не оценивает.",
      );
    }
    lines.push("Это условный сценарий, не прогноз повторения покупок; накопления не используются.");
    blocks.push(lines);
  }
  if (on.rate) blocks.push(["<i>По записям в приложении.</i>"]);
  return blocks
    .map((lines) => lines.join("\n"))
    .join("\n\n")
    .replace(/(^|[ \n])((?:в|на|с|к|из|по|о|у|не|но|а|и|же|ли|за|до)) /g, "$1$2\u00a0")
    .replace(/₽\/день/g, "₽\u00a0/день");
}
/** The same report without formatting: preview, copying, sharing and the fallback for Telegram. */
export function reportText(r: BalanceReport, chosen?: Partial<Sections>) {
  return reportHtml(r, chosen)
    .replace(/<\/?[bi]>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}
/** Opens Telegram with the text ready; the person picks the chat. No bot, token or server. */
export const shareLink = (text: string, appUrl: string) =>
  `https://t.me/share/url?url=${encodeURIComponent(appUrl)}&text=${encodeURIComponent(text)}`;
