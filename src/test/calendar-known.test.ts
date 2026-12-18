import { describe, expect, it } from "vitest";
import { calendarEvents, calc, dayKey, forecast, tomorrowPlan, type State } from "@/lib/budget";
import { makeBalanceReport } from "@/lib/report";
const now = new Date(2026, 11, 17, 12);
const state = (p: Partial<State> = {}): State => ({
  version: 1, balance: 1000, cash: 0, cushion: 0, txs: [], obligations: [],
  incomes: [{ id: "i", name: "Доход", amount: 5000, day: 27, once: "2026-12-27" }],
  incomeAck: {}, ai: { provider: "none", apiKey: "", model: "" }, createdAt: "2026-12-01T00:00:00.000Z", ...p,
});
describe("calendar follows known events", () => {
  it("120 and 180 displayed days do not divide the 1000 rubles beyond the income on day 10", () => {
    const s = state();
    for (const days of [10, 120, 180]) {
      const first = forecast(s, days, now)[0];
      expect(first?.perDay).toBe(100);
      expect(first?.days).toBe(10);
      expect(first?.open).toBe(false);
    }
  });
  it("the last unknown interval carries no daily forecast", () => {
    const segs = forecast(state(), 180, now);
    const tail = segs.find((g) => g.open);
    expect(tail?.perDay).toBe(0);
    expect(tail?.money).toBe(5000);
  });
  it("no income date means unknown daily forecast, not zero future income", () => {
    const s = state({ incomes: [] });
    expect(calc(s, now).hasIncomeDate).toBe(false);
    expect(tomorrowPlan(s, now)).toEqual({ amount: null, reason: "unknown" });
    expect(makeBalanceReport(s, now).today).toBeNull();
    expect(forecast(s, 180, now).every((g) => g.open)).toBe(true);
  });
  it("expands recurring payments into months 4 through 6 without changing earlier events", () => {
    const s = state({ obligations: [{ id: "rent", name: "Аренда", category: "home", amount: 500, day: 20 }] });
    const short = calendarEvents(s, new Date(2027, 0, 1), now);
    const longer = calendarEvents(s, new Date(2027, 6, 1), now);
    expect(longer.filter((e) => e.kind === "payment").map((e) => dayKey(e.date))).toEqual([
      "2026-12-20", "2027-01-20", "2027-02-20", "2027-03-20", "2027-04-20", "2027-05-20", "2027-06-20",
    ]);
    expect(longer.filter((e) => e.date < new Date(2027, 0, 1))).toEqual(short);
  });
});
describe("tomorrow uses the same budget rules", () => {
  it("today can be zero while tomorrow has a positive estimate without new income", () => {
    const s = state({ txs: [{ id: "e", date: now.toISOString(), amount: 2000, kind: "expense", category: "food" }] });
    expect(Math.max(0, calc(s, now).freeToday)).toBe(0);
    expect(tomorrowPlan(s, now).amount).toBeCloseTo(1000 / 9);
    expect(tomorrowPlan(s, now).amount).toBe(calc(s, new Date(2026, 11, 18)).freeToday);
  });
  it("tomorrow's expected income is not counted as already received", () => {
    const s = state({ incomes: [{ id: "i", name: "Доход", amount: 5000, day: 18, once: "2026-12-18" }] });
    expect(tomorrowPlan(s, now)).toEqual({ amount: null, reason: "income" });
    expect(s.balance).toBe(1000);
  });
  it("retains the comfortable daily cap instead of merely dividing free money by remaining days", () => {
    const s = state({ comfortDaily: 100 });
    expect(tomorrowPlan(s, now).amount).toBe(100);
  });
  it("still protects unpaid planned payments", () => {
    const s = state({ balance: 10000, obligations: [{ id: "p", name: "Заказ", amount: 1000, category: "food", day: 20, once: "2026-12-20" }] });
    expect(tomorrowPlan(s, now).amount).toBe(1000);
    expect(calc(s, new Date(2026, 11, 18)).held).toBe(1000);
  });
});


describe("unknown dates stay unknown in other calculations", () => {
  it("expired manual date does not make a fallback date a real income", () => {
    expect(calc(state({ incomes: [], nextIncomeOverride: "2026-12-16" }), now).hasIncomeDate).toBe(false);
  });
  it("skipped incomes remain skipped in calendar expansion", () => {
    const events = calendarEvents(state({ incomes: [{ id: "i", name: "Доход", amount: 5000, day: 27, once: "2026-12-27", skip: "2026-12" }] }), new Date(2027, 1, 1), now);
    expect(events).toHaveLength(0);
  });
  it("purchase without an income date cannot receive a calm affordability verdict", async () => {
    const { evaluatePurchase, whatIf } = await import("@/lib/advisor-calc");
    expect(evaluatePurchase(state({ incomes: [] }), 100, now).verdict).toBe("unknown");
    expect(whatIf(state({ incomes: [] }), { kind: "payment", amount: 100, date: "2026-12-20" }, now)).toHaveLength(0);
  });
});
