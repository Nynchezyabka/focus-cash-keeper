import { describe, expect, it } from "vitest";
import { calc, type State, type Tx } from "@/lib/budget";
import { freeUntilIncome, evaluatePurchase } from "@/lib/advisor-calc";
import { makeBalanceReport, reportText, spendingRate } from "@/lib/report";
import { reportRequest } from "@/lib/report-schema";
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
    expect(reportText(r)).toContain("Ближайший доход не задан");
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
  it("excessive arbitrary report fields are stripped and a Telegram start code fits the 64-character limit", () => {
    const r = makeBalanceReport(state(), now);
    const data = reportRequest.parse({
      action: "send",
      token: "a".repeat(64),
      daily: false,
      day: "2026-12-12",
      report: { ...r, ai: { apiKey: "private" }, chat: "private" },
      chat_id: "stranger",
    });
    expect(JSON.stringify(data)).not.toContain("private");
    expect(JSON.stringify(data)).not.toContain("stranger");
    expect(
      reportRequest.safeParse({ action: "pair", token: "a".repeat(64), pairToken: "b".repeat(48) })
        .success,
    ).toBe(true);
    expect(("r_" + "b".repeat(48)).length).toBeLessThanOrEqual(64);
  });
});
