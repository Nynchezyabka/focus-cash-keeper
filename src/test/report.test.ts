import { describe, expect, it } from "vitest";
import { calc, migrateState, type State, type Tx } from "@/lib/budget";
import { freeUntilIncome, evaluatePurchase } from "@/lib/advisor-calc";
import { cleanBackup } from "@/lib/backup";
import { makeBalanceReport, reportText, spendingRate } from "@/lib/report";

const now = new Date(2026, 11, 12);
const state = (p: Partial<State> = {}): State => ({
  version: 1,
  balance: 42745,
  cash: 0,
  cushion: 95000,
  txs: [],
  obligations: [],
  incomes: [],
  incomeAck: {},
  ai: { provider: "none", apiKey: "", model: "" },
  createdAt: new Date(2026, 9, 1).toISOString(),
  ...p,
});
const tx = (p: Partial<Tx> = {}): Tx => ({
  id: "tx",
  date: new Date(2026, 11, 10, 12).toISOString(),
  amount: 1400,
  kind: "expense",
  category: "food",
  ...p,
});
describe("free money is physical money, not a carried daily norm multiplied", () => {
  it("42745 minus 450 is 42295 even with carry and 4003 already spent today", () => {
    const s = state({
      incomes: [{ id: "i", name: "Выплата", amount: 280000, day: 28, once: "2027-01-28" }],
      obligations: [
        { id: "o", name: "Интернет", amount: 450, category: "food", day: 13, once: "2026-12-13" },
      ],
      dailyCarry: true,
      carryLog: { day: "2026-12-12", norm: 919, carry: 1000 },
      txs: [tx({ date: new Date(2026, 11, 12, 12).toISOString(), amount: 4003 })],
    });
    const c = calc(s, now);
    expect(c.days).toBe(47);
    expect(c.setAside).toBe(450);
    expect(c.dailyNorm).toBeGreaterThan(c.baseNorm);
    expect(freeUntilIncome(c)).toBe(42295);
    expect(evaluatePurchase(s, 43000, now).verdict).toBe("wait");
  });
  it("comfortable norm reserves are also excluded and zero balance cannot create available money", () => {
    const c = calc(
      state({ balance: 10000, comfortDaily: 100, nextIncomeOverride: "2026-12-22" }),
      now,
    );
    expect(freeUntilIncome(c)).toBe(1000);
    expect(freeUntilIncome({ total: -100, setAside: 0 })).toBe(0);
  });
});
describe("recorded rates and conservative forecast", () => {
  it("counts all 14 days, not only the shopping day, and excludes planned payments", () => {
    const s = state({
      txs: [
        tx(),
        tx({ id: "p", amount: 5000, obligationId: "p" }),
        tx({ id: "f", amount: 9000, family: true }),
        tx({ id: "today", amount: 99999, date: now.toISOString() }),
      ],
    });
    expect(spendingRate(s, 14, now).expense).toBe(100);
    expect(spendingRate(s, 14, now).net).toBe(-15400 / 14);
  });
  it("income affects net change, not ordinary expense rate; own-wallet transfers and goals do not change the total", () => {
    const s = state({
      txs: [
        tx(),
        tx({ id: "i", kind: "income", amount: 2800 }),
        tx({ id: "t", kind: "transfer", amount: 5000 }),
        tx({ id: "g", kind: "goal", amount: 10000 }),
      ],
    });
    const rate = spendingRate(s, 14, now);
    expect(rate.expense).toBe(100);
    expect(rate.net).toBe(100);
  });
  it("no history means no fabricated depletion date and no fabricated next income", () => {
    const r = makeBalanceReport(state(), now);
    expect(r.nextDate).toBeNull();
    expect(r.zeroDate).toBeNull();
    expect(r.enough).toBeNull();
    expect(reportText(r)).toContain("недостаточно записей");
    expect(reportText(r).replace(/\u00a0/g, " ")).toContain("Ближайший доход не задан");
  });
  it("planned payment is deducted once, savings and the future 280000 do not rescue a no-income scenario", () => {
    const s = state({
      balance: 1000,
      txs: [tx()],
      incomes: [{ id: "i", name: "Выплата", amount: 280000, day: 28, once: "2027-01-28" }],
      obligations: [
        { id: "p", name: "Интернет", amount: 400, category: "food", day: 13, once: "2026-12-13" },
      ],
    });
    const r = makeBalanceReport(s, now);
    expect(r.zeroDate).toBe("2026-12-17");
    expect(r.enough).toBe(false);
    expect(r.savings).toBeNull();
    expect(makeBalanceReport(s, now, true).savings).toBe(95000);
    expect(r.payments).toHaveLength(1);
  });
  it("short history uses only existing full calendar days", () => {
    expect(
      spendingRate(state({ createdAt: "2026-12-10T10:00:00", txs: [tx()] }), 14, now).expense,
    ).toBe(700);
  });
});

describe("report section choices and formatting", () => {
  it("keeps today's daily amount distinct from the entire free balance and defaults savings off", async () => {
    const { reportHtml } = await import("@/lib/report");
    const s = state({ nextIncomeOverride: "2026-12-22" });
    const r = makeBalanceReport(s, now);
    expect(r.today).toBe(calc(s, now).freeToday);
    expect(r.free).toBe(freeUntilIncome(calc(s, now)));
    expect(reportHtml(r)).toContain("<b>Свободно сегодня:");
    expect(reportText(r)).not.toContain("Накопления отдельно");
  });
  it("names the reserve once when all of it is for planned payments, and breaks it down only when mixed", async () => {
    const base = makeBalanceReport(state(), now, false);
    const one = reportText({ ...base, setAside: 4107, paymentReserve: 4107, laterReserve: 0 });
    expect(one.match(/4[\s\u00a0]107/g)).toHaveLength(1);
    expect(one).toMatch(
      /В резерве на[\s\u00a0]платежи и[\s\u00a0]покупки по[\s\u00a0]плану: 4[\s\u00a0]107/,
    );
    const mixed = reportText({
      ...base,
      setAside: 10000,
      paymentReserve: 4107,
      laterReserve: 5893,
    });
    expect(mixed).toMatch(/В резерве: 10[\s\u00a0]000/);
    expect(mixed).toMatch(
      /• на[\s\u00a0]платежи и[\s\u00a0]покупки по[\s\u00a0]плану: 4[\s\u00a0]107/,
    );
    expect(mixed).toMatch(/• на[\s\u00a0]следующие дни сверх дневного ориентира: 5[\s\u00a0]893/);
  });
  it("each disabled section is absent from plain text and formatting, while other sections stay", async () => {
    const { reportHtml, SECTIONS } = await import("@/lib/report");
    const r = makeBalanceReport(
      state({
        obligations: [
          { id: "p", name: "Интернет", amount: 400, category: "food", day: 13, once: "2026-12-13" },
        ],
      }),
      now,
      true,
    );
    const labels = {
      balance: "Всего на карте",
      setAside: "В резерве",
      free: "Свободно сегодня",
      rate: "Поступления и расходы",
      scenario: "Сценарий по прошлому темпу",
      payments: "Ближайшие платежи",
      savings: "Накопления отдельно",
    };
    for (const [key] of SECTIONS) {
      const options = { savings: true, [key]: false };
      expect(reportHtml(r, options)).not.toContain(labels[key]);
      expect(reportText(r, options)).not.toContain(labels[key]);
    }
  });
  it("escapes custom payment names and fits one message even with long names", async () => {
    const { reportHtml, shareLink } = await import("@/lib/report");
    const r = makeBalanceReport(state(), now, true);
    r.payments = Array.from({ length: 3 }, () => ({
      date: "2026-12-13",
      name: "<b>" + "А".repeat(500),
      amount: 9999999999,
    }));
    const html = reportHtml(r, { savings: true });
    expect(html).toContain("&lt;b&gt;");
    expect(html.length).toBeLessThan(4096);
    expect(reportText(r, { savings: true }).length).toBeLessThan(4096);
    const link = new URL(shareLink(reportText(r), "https://example.org"));
    expect(link.searchParams.get("text")).toBe(reportText(r));
    expect(link.searchParams.get("url")).toBe("https://example.org");
  });
});

describe("clear report numbers", () => {
  it("compares recorded income with all expenses including planned purchases, not wallet adjustments", () => {
    const r = spendingRate(
      state({
        txs: [
          tx({ kind: "income", amount: 9000 }),
          tx({ amount: 1000 }),
          tx({ id: "p", amount: 2000, obligationId: "order" }),
          tx({ id: "t", kind: "transfer", amount: 8000 }),
          tx({ id: "a", kind: "adjust", amount: 10000 }),
          tx({ id: "c", kind: "cushion", amount: 5000 }),
        ],
      }),
      7,
      now,
    );
    expect(r.income).toBe(9000);
    expect(r.outflow).toBe(3000);
    expect(r.expense).toBe(1000 / 7);
  });
  it("does not call comfortable-norm reserves payment funding", () => {
    const r = makeBalanceReport(
      state({ balance: 10000, comfortDaily: 100, nextIncomeOverride: "2026-12-22" }),
      now,
    );
    expect(r.paymentReserve).toBe(0);
    expect(r.laterReserve).toBe(9000);
    expect(r.paymentReserve + r.laterReserve + r.free).toBe(r.balance);
  });
  it("uses linked payments and settlement markers for credit rows and undo", () => {
    const s = state({
      obligations: [
        {
          id: "loan",
          name: "Рассрочка",
          category: "loan",
          day: 13,
          amount: 3000,
          schedule: [
            { id: "a", date: "2026-12-13", amount: 1000 },
            { id: "b", date: "2027-01-13", amount: 2000 },
          ],
        },
      ],
      txs: [
        tx({ obligationId: "loan::a", amount: 800, closesObligation: true }),
        tx({ id: "b", obligationId: "loan::b", amount: 500 }),
      ],
    });
    const r = makeBalanceReport(s, now);
    expect(r.credits[0]?.left).toBe(1500);
    expect(r.credits[0]?.remaining).toBe(1);
    expect(r.credits[0]?.rows).toEqual([{ date: "2027-01-13", amount: 1500, number: 2, total: 2 }]);
    expect(makeBalanceReport({ ...s, txs: [] }, now).credits[0]?.left).toBe(3000);
  });
});

describe("one-off purchases and optional scenarios", () => {
  it("keeps a stock-up in actual expenses and money but excludes it from usual rate only when explicitly marked", () => {
    const s = state({
      txs: [
        tx({ amount: 1400 }),
        tx({ id: "stock", amount: 14000, category: "safe", excludeFromRate: true }),
      ],
    });
    expect(spendingRate(s, 14, now).expense).toBe(100);
    expect(spendingRate(s, 14, now).outflow).toBe(15400);
    const restored = migrateState(JSON.parse(JSON.stringify(cleanBackup(s))));
    expect(restored.txs[1]?.excludeFromRate).toBe(true);
    expect(spendingRate(restored, 14, now).expense).toBe(100);
    expect(spendingRate(s, 14, now).net).toBe(-15400 / 14);
    const unmarked = { ...s, txs: s.txs.map((t) => ({ ...t, excludeFromRate: false })) };
    expect(spendingRate(unmarked, 14, now).expense).toBe(1100);
    expect(calc(s, now).total).toBe(calc(unmarked, now).total);
    expect(makeBalanceReport(s, now).free).toBe(makeBalanceReport(unmarked, now).free);
  });
  it("never infers stock-ups from a category, and disabling the flag restores the rate", () => {
    const original = tx({ category: "Впрок и гнездование", amount: 14000 });
    expect(spendingRate(state({ txs: [original] }), 14, now).expense).toBe(1000);
    expect(
      spendingRate(state({ txs: [{ ...original, excludeFromRate: true }] }), 14, now).expense,
    ).toBe(0);
  });
  it("defaults scenarios off, including legacy forecast selections, while keeping known events before historical facts", () => {
    const r = makeBalanceReport(
      state({
        txs: [tx()],
        nextIncomeOverride: "2026-12-22",
        obligations: [
          { id: "p", name: "Интернет", amount: 400, category: "food", day: 13, once: "2026-12-13" },
        ],
      }),
      now,
    );
    const text = reportText(r).replace(/\u00a0/g, " ");
    expect(text).not.toContain("деньги закончатся");
    expect(text).not.toContain("Сценарий по прошлому темпу");
    expect(reportText(r, { ...JSON.parse('{"forecast":true}') })).not.toContain(
      "Сценарий по прошлому темпу",
    );
    expect(text.indexOf("Доход в плане")).toBeLessThan(text.indexOf("Ближайшие платежи"));
    expect(text.indexOf("Ближайшие платежи")).toBeLessThan(text.indexOf("Поступления и расходы"));
    expect(reportText(r, { scenario: true }).replace(/\u00a0/g, " ")).toContain(
      "Сценарий по темпу за 14 дней",
    );
  });
  it("does not invent a comparison horizon when expected income has no date", () => {
    const r = makeBalanceReport(state({ txs: [tx()] }), now);
    const text = reportText(r, { scenario: true }).replace(/\u00a0/g, " ");
    expect(text).toContain("Нет даты дохода");
    expect(text).not.toContain("деньги закончатся");
  });
});
