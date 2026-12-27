import { beforeEach, describe, expect, it } from "vitest";
import {
  applyAction,
  evaluatePurchase,
  parseActions,
  precompute,
  unverifiedSums,
  whatIf,
} from "@/lib/advisor-calc";
import { replaceState, getState, type State } from "@/lib/budget";

const NOW = new Date(2026, 9, 16);
const base = (): State => ({
  version: 1,
  balance: 20000,
  cash: 0,
  cushion: 0,
  txs: [],
  obligations: [],
  incomes: [{ id: "z", name: "Зарплата", amount: 40000, day: 26 }],
  incomeAck: {},
  ai: { provider: "none", apiKey: "", model: "" },
  createdAt: new Date(2026, 9, 1).toISOString(),
});

describe("advisor math", () => {
  beforeEach(() => replaceState(base()));
  it("purchase within free money is calm, above it — wait", () => {
    expect(evaluatePurchase(getState(), 5000, NOW).verdict).toBe("calm"); // ≈960/day left
    expect(evaluatePurchase(getState(), 12000, NOW).verdict).toBe("tight"); // ≈14 600 free until income (smoothed), 260/day left < 500
    expect(evaluatePurchase(getState(), 25000, NOW).verdict).toBe("wait");
  });
  it("smaller salary lowers the daily amount in the following stretch", () => {
    const rows = whatIf(getState(), { kind: "income", delta: -10000 }, NOW);
    expect(rows.some((r) => r.after < r.before)).toBe(true);
    expect(rows.every((r) => r.after <= r.before)).toBe(true);
  });
  it("recognises a purchase question", () => {
    expect(precompute(getState(), "Можно ли купить пылесос за 35 000 ₽?", NOW)).toContain(
      "лучше подождать",
    );
  });
  it("flags ruble sums the app never showed", () => {
    expect(unverifiedSums("Останется 1 500 ₽, а потом 7 777 ₽", ["в день 1500"])).toEqual([7777]);
  });
  it("reads action tags and strips them from text", () => {
    const r = parseActions("Можно так. [[transfer:card|3000]]");
    expect(r.clean).toBe("Можно так.");
    expect(r.actions).toEqual([{ type: "transfer", from: "card", amount: 3000 }]);
  });
  it("calculates a new payment without mistaking the date for the amount or changing the plan", () => {
    const out = precompute(getState(), "Что если новый платёж 2026-10-20 на 5 000 ₽?", NOW);
    expect(out).toContain("новый платёж 5 000 ₽ 2026-10-20");
    expect(getState().obligations).toEqual([]);
    expect(
      whatIf(getState(), { kind: "payment", amount: 5000, date: "2026-10-20" }, NOW)[0]?.after,
    ).toBeLessThan(
      whatIf(getState(), { kind: "payment", amount: 0, date: "2026-10-20" }, NOW)[0]?.after ?? 0,
    );
  });
  it("date cards do not change anything until applied", () => {
    const r = parseActions("[[moveIncome:z|2999-12-01]]");
    expect(getState().incomes[0]?.nextOn).toBeUndefined();
    const action = r.actions[0];
    if (!action) throw new Error("Missing action");
    expect(applyAction(action)).toBe(true);
    expect(getState().incomes[0]?.nextOn).toBe("2999-12-01");
    expect(getState().balance).toBe(20000);
  });
  it("rejects missing IDs and impossible dates", () => {
    expect(parseActions("[[movePayment:z|2026-02-31]]").actions).toEqual([]);
    expect(applyAction({ type: "movePayment", id: "missing", date: "2999-12-01" })).toBe(false);
  });
  it("cannot move an already paid credit schedule row", () => {
    replaceState({
      ...base(),
      obligations: [
        {
          id: "loan",
          name: "Кредит",
          amount: 1000,
          day: 0,
          category: "loan",
          schedule: [{ id: "row", date: "2999-01-01", amount: 1000 }],
        },
      ],
      txs: [
        {
          id: "tx",
          kind: "expense",
          amount: 1000,
          category: "loan",
          date: "2026-10-16",
          obligationId: "loan::row",
        },
      ],
    });
    expect(applyAction({ type: "movePayment", id: "loan::row", date: "2999-12-01" })).toBe(false);
    expect(getState().obligations[0]?.schedule?.[0]?.date).toBe("2999-01-01");
  });
});

import { spendDay as _sd } from "@/lib/advisor-calc";
describe("spendDay", () => {
  it("finds next Saturday from Friday 13 Nov 2026", () => {
    expect(_sd("потрачу 3000 в субботу", new Date(2026, 10, 13))?.getDate()).toBe(14);
  });
  it("tomorrow is +1 day", () => {
    expect(_sd("завтра", new Date(2026, 10, 13))?.getDate()).toBe(14);
  });
});

describe("advisor schedule action", () => {
  it("parses a schedule tag into dated rows", async () => {
    const { parseActions } = await import("@/lib/advisor-calc");
    const { actions } = parseActions("[[schedule:Рассрочка|2026-11-22 314; 2026-12-27 319]]");
    expect(actions).toHaveLength(1);
    const a = actions[0];
    expect(a?.type).toBe("schedule");
    if (a?.type === "schedule") expect(a.rows.map((r) => [r.date, r.amount])).toEqual([["2026-11-22", 314], ["2026-12-27", 319]]);
  });
});

describe("one-off marks from the advisor", () => {
  const now = new Date(2026, 11, 25, 12);
  const buy = (id: string, amount: number, extra = {}) => ({
    id,
    kind: "expense" as const,
    amount,
    category: "food",
    date: new Date(2026, 11, 20, 12).toISOString(),
    ...extra,
  });
  beforeEach(() =>
    replaceState({
      ...base(),
      balance: 5000,
      createdAt: new Date(2026, 10, 1).toISOString(),
      txs: [
        buy("coat", 12600),
        buy("milk", 1400),
        buy("rent", 7000, { obligationId: "r" }),
        buy("old", 2800, { excludeFromRate: true }),
      ],
    }),
  );
  it("reads both tags with IDs copied from the facts", () => {
    expect(parseActions("Вот. [[oneOff:id=coat, milk]] [[usualRate:old]]").actions).toEqual([
      { type: "oneOff", ids: ["coat", "milk"], on: true },
      { type: "oneOff", ids: ["old"], on: false },
    ]);
    expect(parseActions("[[oneOff: ]]").actions).toEqual([]);
  });
  it("marks only ordinary purchases and leaves money and expenses unchanged", async () => {
    const { spendingRate } = await import("@/lib/report");
    const before = getState();
    expect(spendingRate(before, 14, now).expense).toBe(1000);
    expect(applyAction({ type: "oneOff", ids: ["coat", "rent", "missing"], on: true })).toBe(true);
    const after = getState();
    expect(after.txs.find((t) => t.id === "coat")?.excludeFromRate).toBe(true);
    expect(after.txs.find((t) => t.id === "rent")?.excludeFromRate).toBeUndefined();
    expect(spendingRate(after, 14, now).expense).toBe(100);
    expect(spendingRate(after, 14, now).oneOff).toEqual({ count: 2, sum: 15400 });
    expect(spendingRate(after, 14, now).outflow).toBe(spendingRate(before, 14, now).outflow);
    expect(after.balance).toBe(before.balance);
    expect(applyAction({ type: "oneOff", ids: ["coat"], on: true })).toBe(false);
  });
  it("returns a purchase to the usual rate", async () => {
    const { spendingRate } = await import("@/lib/report");
    expect(applyAction({ type: "oneOff", ids: ["old"], on: false })).toBe(true);
    expect("excludeFromRate" in (getState().txs.find((t) => t.id === "old") ?? {})).toBe(false);
    expect(spendingRate(getState(), 14, now).expense).toBe(1200);
  });
  it("previews the rate before anything is applied and lists the purchases behind it", async () => {
    const { ratePreview, rateFacts } = await import("@/lib/rate-marks");
    const v = ratePreview(getState(), ["coat"], true, now);
    expect([v.before, v.after, v.sum]).toEqual([1000, 100, 12600]);
    expect(getState().txs.find((t) => t.id === "coat")?.excludeFromRate).toBeUndefined();
    const facts = rateFacts(getState(), false, now);
    expect(facts).toContain("[id=coat]");
    expect(facts).not.toContain("[id=rent]");
    expect(facts).toMatch(/Закупки впрок и редкие траты, не входящие в обычный темп: 1 на 2\s800\s₽/);
    expect(rateFacts(getState(), true, now)).not.toContain("id=");
  });
});
