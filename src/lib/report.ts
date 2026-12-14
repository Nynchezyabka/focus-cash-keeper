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
  /** «Сегодня свободно» from the main screen; negative when today went over the daily amount. */
  today: number;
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
    today: c.freeToday,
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
export const SECTIONS = [
  ["balance", "Остаток"],
  ["setAside", "Отложенное"],
  ["free", "Свободно"],
  ["rate", "Темп трат"],
  ["forecast", "Прогноз"],
  ["payments", "Ближайшие платежи"],
  ["savings", "Накопления"],
] as const;
export type Section = (typeof SECTIONS)[number][0];
export type Sections = Record<Section, boolean>;
export const DEFAULT_SECTIONS: Sections = {
  balance: true,
  setAside: true,
  free: true,
  rate: true,
  forecast: true,
  payments: true,
  savings: false,
};
export const resolveSections = (chosen?: Partial<Sections>): Sections => ({
  ...DEFAULT_SECTIONS,
  ...chosen,
});
const esc = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const signed = (n: number) => `${n >= 0 ? "+" : "−"}${rub(Math.abs(n))}`;
function bar(part: number, whole: number) {
  const filled = whole > 0 ? Math.max(0, Math.min(10, Math.round((part / whole) * 10))) : 0;
  return "▰".repeat(filled) + "▱".repeat(10 - filled);
}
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
      r.today >= 0
        ? `💚 <b>Свободно сегодня: ${rub(r.today)}</b>`
        : `💚 <b>Свободно сегодня: 0 ₽</b> (сверх дневной суммы ${rub(-r.today)})`,
      `На жизнь до дохода: ${rub(r.free)}`,
    ];
    if (r.balance > 0)
      lines.push(
        `${bar(r.free, r.balance)} ${Math.round((Math.min(r.free, r.balance) / r.balance) * 100)}% остатка свободно`,
      );
    blocks.push(lines);
  }
  const money: string[] = [];
  if (on.balance) money.push(`💳 На карте и наличными: ${rub(r.balance)}`);
  if (on.setAside) money.push(`🔒 Всё отложенное: ${rub(r.setAside)}`);
  if (on.savings && r.savings !== null) money.push(`🏦 Накопления отдельно: ${rub(r.savings)}`);
  if (money.length) blocks.push(money);
  if (on.rate)
    blocks.push([
      "📉 <b>Темп трат</b>",
      ...r.rates.map((rate) =>
        rate.expense === null
          ? `за ${rate.window} дней: недостаточно записей`
          : `за ${rate.days} дн.: ${rub(rate.expense)}/день` +
            (rate.net === null ? "" : `, баланс ${signed(rate.net)}/день`),
      ),
    ]);
  if (on.forecast) {
    const lines = [
      "🔮 <b>Прогноз</b>",
      r.nextDate
        ? `Доход в плане ${dateText(r.nextDate)}: ${rub(r.nextAmount ?? 0)} (ожидаемый, ещё не получен)`
        : "Ближайший доход не задан.",
      r.zeroDate
        ? `Без новых поступлений при темпе за 14 дней деньги закончатся примерно ${dateText(r.zeroDate)}.`
        : r.rates[1]?.expense == null
          ? "Прогноз окончания денег пока недоступен."
          : "Без поступлений за ближайшие 60 дней остаток не исчерпан.",
    ];
    if (r.enough !== null)
      lines.push(
        r.enough
          ? "При этом темпе остатка достаточно до планового дохода."
          : "При этом темпе остаток исчерпается до планового дохода.",
      );
    blocks.push(lines);
  }
  if (on.payments && r.payments.length)
    blocks.push([
      "🗓 <b>Ближайшие платежи</b>",
      ...r.payments.map(
        (p) => `• ${dateText(p.date)} · ${esc(p.name.slice(0, 60))} · ${rub(p.amount)}`,
      ),
    ]);
  if (on.rate || on.forecast)
    blocks.push([
      "<i>Оценка по записям в приложении, а не по данным банка. Дни без записей считаются днями без трат; накопления в прогнозе не расходуются.</i>",
    ]);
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
