import { describe, expect, it } from "vitest";
import { obligationDue, type Obligation, type State, type Tx } from "@/lib/budget";
import { paymentPlanSettled, schedulePaymentId } from "@/lib/loan-schedule";

const now = new Date(2026, 11, 29);
const payment: Obligation = { id: "o", name: "Покупка", amount: 1000, category: "home", day: 29, once: "2026-12-29" };
const expense = (p: Partial<Tx> = {}): Tx => ({ id: "t", kind: "expense", amount: 1000, category: "home", date: now.toISOString(), obligationId: "o", period: "2026-12", ...p });
const state = (txs: Tx[]): State => ({ version: 1, balance: 10000, cash: 0, cushion: 0, obligations: [payment], incomes: [], incomeAck: {}, txs, ai: { provider: "none", apiKey: "", model: "" }, createdAt: now.toISOString() });

describe("automatically collapsed paid obligations", () => {
  it("keeps partial payments active and hides a fully paid single payment without changing data", () => {
    expect(paymentPlanSettled(state([expense({ amount: 400 })]), payment, now)).toBe(false);
    const s = state([expense()]);
    const before = JSON.stringify(s);
    expect(paymentPlanSettled(s, payment, now)).toBe(true);
    expect(JSON.stringify(s)).toBe(before);
  });
  it("hides final settlement below the estimate and restores visibility when payment is undone", () => {
    expect(paymentPlanSettled(state([expense({ amount: 800, closesObligation: true })]), payment, now)).toBe(true);
    expect(paymentPlanSettled(state([]), payment, now)).toBe(false);
  });
  it("hides a fully repaid undated debt even when repayment was in a past month", () => {
    const debt: Obligation = { id: "o", name: "Долг", amount: 1000, category: "loan", day: 0, noDate: true };
    expect(paymentPlanSettled(state([expense({ period: "2026-11" })]), debt, now)).toBe(true);
  });
  it("returns a monthly payment at its next unpaid occurrence", () => {
    const monthly: Obligation = { id: "o", name: "Интернет", amount: 1000, category: "home", day: 29 };
    const s = state([expense()]);
    expect(paymentPlanSettled(s, monthly, now)).toBe(true);
    expect(paymentPlanSettled(s, monthly, new Date(2026, 11, 30))).toBe(false);
    expect(obligationDue(monthly, new Date(2026, 11, 30)).getMonth()).toBe(0);
  });
  it("keeps a credit active until all schedule rows are settled, and undo makes it active", () => {
    const credit: Obligation = { ...payment, schedule: [
      { id: "a", date: "2026-12-10", amount: 1000 },
      { id: "b", date: "2027-01-10", amount: 1000 },
    ] };
    const a = expense({ obligationId: schedulePaymentId("o", "a") });
    const b = expense({ id: "b", obligationId: schedulePaymentId("o", "b"), amount: 800, closesObligation: true });
    expect(paymentPlanSettled(state([a]), credit, now)).toBe(false);
    expect(paymentPlanSettled(state([a, b]), credit, now)).toBe(true);
    expect(paymentPlanSettled(state([a]), credit, now)).toBe(false);
    expect(paymentPlanSettled(state([]), { ...credit, schedule: [] }, now)).toBe(false);
  });
});