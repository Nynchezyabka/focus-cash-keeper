// What the usual spending rate is made of, and what marking purchases as one-off would change.
import { cat, GROUPS, rub, type State, type Tx } from "@/lib/budget";
import { rateTargets } from "@/lib/advisor-calc";
import { isRatePurchase, makeBalanceReport, purchases, rateWindow, spendingRate } from "@/lib/report";

const WINDOW = 14;
const day = (t: Tx) =>
  new Date(t.date).toLocaleDateString("ru-RU", { day: "numeric", month: "long" });
const label = (t: Tx) => t.note || cat(t.category).name;

/** Scenario verdict for one state, in the words of the report. */
function verdict(s: State, now: Date) {
  const r = makeBalanceReport(s, now);
  return r.nextDate === null || r.enough === null
    ? null
    : r.enough
      ? "остатка достаточно до ожидаемого дохода"
      : "остатка может не хватить до ожидаемого дохода";
}

/** Rate and scenario verdict before and after changing the mark of the chosen purchases. */
export function ratePreview(s: State, ids: string[], on: boolean, now = new Date()) {
  const items = rateTargets(s, ids, on);
  const chosen = new Set(items.map((t) => t.id));
  const next: State = {
    ...s,
    txs: s.txs.map((t) => {
      if (!chosen.has(t.id)) return t;
      const { excludeFromRate: _old, ...rest } = t;
      return on ? { ...rest, excludeFromRate: true } : rest;
    }),
  };
  return {
    items,
    sum: items.reduce((a, t) => a + t.amount, 0),
    before: spendingRate(s, WINDOW, now).expense,
    after: spendingRate(next, WINDOW, now).expense,
    verdictBefore: verdict(s, now),
    verdictAfter: verdict(next, now),
  };
}

/** Facts for the Помощник: the purchases behind the usual rate, with IDs unless shown to a person. */
export function rateFacts(s: State, readable = false, now = new Date()) {
  const { days, txs } = rateWindow(s, WINDOW, now);
  const rate = spendingRate(s, WINDOW, now);
  if (rate.expense === null) return "Обычный темп: недостаточно записей за полные дни.";
  const list = txs.filter(isRatePurchase).sort((a, b) => b.amount - a.amount);
  const counted = list.filter((t) => !t.excludeFromRate);
  const marked = list.filter((t) => t.excludeFromRate);
  const line = (t: Tx) =>
    `${readable ? "" : `[id=${t.id}] `}${day(t)} ${label(t)} (${cat(t.category).name}, ${GROUPS[cat(t.category).group]}) ${rub(t.amount)}`;
  const sep = readable ? "\n" : "; ";
  const total = counted.reduce((a, t) => a + t.amount, 0);
  const shown = counted.slice(0, 60);
  return [
    `Обычный темп за ${days} полных дн.: ≈ ${rub(rate.expense)} в день — это ${rub(total)} по ${counted.length} ${purchases(counted.length)}, делённые на ${days} дн.; среднее за период, а не сумма каждого дня. Платежи из плана, копилки и переводы внутри семьи в темп не входят.`,
    `Покупки в обычном темпе, от крупных к мелким${counted.length > shown.length ? ` (первые ${shown.length} из ${counted.length})` : ""}: ${shown.map(line).join(sep) || "нет"}`,
    `Закупки впрок и редкие траты, не входящие в обычный темп: ${marked.length ? `${marked.length} на ${rub(rate.oneOff.sum)}${readable ? "\n" : " — "}${marked.map(line).join(sep)}` : "пока ничего"}`,
  ].join("\n");
}
