import { beforeEach, describe, expect, it } from "vitest";
import {
  getState, nextIncome, pendingIncome, replaceState, setIncomeSkipped,
  toggleIncomeSkip, type State,
} from "@/lib/budget";

const now = new Date(2026, 10, 29, 12);
const base = (): State => ({
  version: 1, balance: 36305.71, cash: 2, cushion: 0, txs: [], obligations: [],
  ai: { provider: "none", apiKey: "", model: "" },
  createdAt: new Date(2026, 9, 1).toISOString(),
  incomeAck: { cash: "2026-10-14", salary: "2026-11-28" },
  incomes: [
    { id: "cash", name: "Зарплата наличными", amount: 25000, day: 30, end: "2026-11-30", nextOn: "2026-11-30" },
    { id: "salary", name: "Зарплата на карту", amount: 50000, day: 11, end: "2026-12-12" },
  ],
});

describe("skipped income stays skipped across screens", () => {
  beforeEach(() => replaceState(base()));

  it("does not resurrect October after skipping November's cash salary", () => {
    toggleIncomeSkip("cash", "2026-11");
    expect(pendingIncome(getState(), now)).toBeNull();
    expect(nextIncome(getState(), now).date).toEqual(new Date(2026, 11, 11));
    expect(nextIncome(getState(), now).income?.id).toBe("salary");
  });

  it("repeated do-not-wait commands never re-enable the income", () => {
    setIncomeSkipped("cash", "2026-11", true);
    setIncomeSkipped("cash", "2026-11", true);
    expect(getState().incomes.find((i) => i.id === "cash")?.skip).toBe("2026-11");
    expect(pendingIncome(getState(), now)).toBeNull();
  });

  it("can explicitly resume waiting without adding money", () => {
    setIncomeSkipped("cash", "2026-11", true);
    setIncomeSkipped("cash", "2026-11", false);
    expect(nextIncome(getState(), now).date).toEqual(new Date(2026, 10, 30));
    expect(getState().balance).toBe(36305.71);
    expect(getState().txs).toHaveLength(0);
  });

  it("still asks about a genuine unconfirmed November payout", () => {
    replaceState({ ...base(), incomes: [{ id: "cash", name: "Зарплата наличными", amount: 25000, day: 27 }] });
    expect(pendingIncome(getState(), now)?.date).toBe("2026-11-27");
  });
});