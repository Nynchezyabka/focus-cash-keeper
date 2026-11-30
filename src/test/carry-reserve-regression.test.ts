import { describe, expect, it } from "vitest";
import { calc, type State } from "@/lib/budget";

const now = new Date(2026, 10, 29, 12);
const base = (over: Partial<State> = {}): State => ({
  version: 1, balance: 36305.71, cash: 2, cushion: 0,
  txs: [], incomeAck: {},
  incomes: [{ id: "salary", name: "Зарплата", amount: 50000, day: 11 }],
  obligations: [{ id: "debt", name: "Долг", amount: 25000, day: 27, once: "2026-12-27", category: "loan" }],
  ai: { provider: "none", apiKey: "", model: "" },
  createdAt: "2026-11-01T00:00:00.000Z",
  ...over,
});
const repayment: State["txs"] = [{ id: "part", kind: "expense", amount: 20000, category: "loan", obligationId: "debt", date: "2026-11-28T12:00:00.000Z" }];

describe("carry and future payment protection", () => {
  it("reserves exactly the unpaid 5000 after a 20000 repayment even with a later salary", () => {
    const c = calc(base({ txs: repayment }), now);
    expect(c.days).toBe(12);
    expect(c.saving.reduce((sum, x) => sum + x.part, 0)).toBe(5000);
    expect(c.setAside).toBeGreaterThanOrEqual(5000);
  });

  it("works without a comfortable norm and leaves every day's share funded", () => {
    const c = calc(base({ txs: repayment }), now);
    expect(c.dailyNorm).toBeLessThanOrEqual((36307.71 - 5000) / 12);
    expect(c.baseNorm * c.days + c.carry + c.setAside).toBeCloseTo(36307.71);
  });

  it("rebases the stale 19277.5 carry and caps it at two current norms", () => {
    const c = calc(base({ txs: repayment, dailyCarry: true, carryLog: { day: "2026-11-29", norm: 17280.21, carry: 19277.5 } }), now);
    const plain = calc(base({ txs: repayment }), now);
    expect(c.carry).toBeCloseTo(plain.dailyNorm * 2);
    expect(c.freeToday).toBeLessThan(10000);
    expect(c.baseNorm * c.days + c.carry + c.setAside).toBeCloseTo(36307.71);
  });

  it("clamps yesterday's inflated norm when the income date moves", () => {
    const c = calc(base({ txs: repayment, dailyCarry: true, comfortDaily: 1400, carryLog: { day: "2026-11-28", norm: 20000, carry: 0 } }), now);
    expect(c.carry).toBe(1400);
    expect(c.setAside).toBeGreaterThanOrEqual(5000);
  });

  it("leaves no carried money when only one day remains", () => {
    const c = calc(base({ incomes: [{ id: "i", name: "Доход", amount: 50000, day: 30 }], dailyCarry: true, carryLog: { day: "2026-11-29", norm: 20000, carry: 19277.5 } }), now);
    expect(c.carry).toBe(0);
  });

  it("excludes fully settled taxes and ignores partial repayment's planned amount", () => {
    const c = calc(base({
      txs: [...repayment, { id: "paid", kind: "expense", amount: 8541, category: "home", obligationId: "tax", closesObligation: true, date: "2026-11-28T12:00:00.000Z" }],
      obligations: [...base().obligations, { id: "tax", name: "Налоги", amount: 8541, day: 1, once: "2026-12-01", category: "home" }],
    }), now);
    expect(c.saving.map((x) => [x.o.id, x.part])).toEqual([["debt", 5000]]);
  });

  it("protects the minimum 500 per day when there is not enough for a future debt", () => {
    const c = calc(base({ balance: 2000, cash: 0, incomes: [{ id: "i", name: "Доход", amount: 50000, day: 3 }] }), now);
    expect(c.days).toBe(4);
    expect(c.setAside).toBe(0);
    expect(c.dailyNorm).toBe(500);
  });

  it("does not spend reserved money in the week or overspend redistribution", () => {
    const c = calc(base({ txs: [...repayment, { id: "today", kind: "expense", amount: 8000, category: "food", date: now.toISOString() }], balance: 28305.71 }), now);
    expect(c.week).toBeLessThanOrEqual(c.total - c.setAside);
    expect(c.afterSpread * (c.days - 1)).toBeCloseTo(c.total - c.setAside);
  });
});