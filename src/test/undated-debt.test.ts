import { beforeEach, expect, it } from "vitest";
import {
  borrow, calc, calendarEvents, getState, migrateState, moveObligation,
  obligationDue, payPart, payObligation, remainingPayment, replaceState,
  restoreTx, syncLoanMoney, unpay,
} from "@/lib/budget";
import { cleanBackup } from "@/lib/backup";
import { makeBalanceReport, reportText } from "@/lib/report";

const now = new Date(2026, 11, 25);
beforeEach(() => replaceState({
  ...getState(), balance: 1000, cash: 0, cushion: 0, txs: [], obligations: [],
  incomes: [{ id: "i", name: "Доход", amount: 10000, day: 28, once: "2026-12-28" }],
  incomeAck: {}, carryLog: { day: "2026-12-24", norm: 0, carry: 0 }, createdAt: "2026-12-01T00:00:00Z",
}));

it("an undated debt credits the selected wallet without inventing a date or reserve", () => {
  const { ob } = borrow(5000, "мама", "", "cash");
  expect(ob.noDate).toBe(true);
  expect(ob.once).toBeUndefined();
  expect(getState().cash).toBe(5000);
  expect(getState().balance).toBe(1000);
  const c = calc(getState(), now);
  const withoutDebt = calc({ ...getState(), obligations: [] }, now);
  expect(c.reserve).toBe(0);
  expect(c.setAside).toBe(withoutDebt.setAside);
  expect(c.freeToday).toBe(withoutDebt.freeToday);
  expect(calendarEvents(getState(), new Date(2027, 11, 25), now).filter(e => e.kind === "payment")).toEqual([]);
});

it("partial repayments count across calendar months", () => {
  const { ob } = borrow(5000, "мама");
  payPart(ob, 1000, "card", new Date(2026, 11, 25));
  payPart(ob, 1500, "card", new Date(2027, 0, 5));
  expect(remainingPayment(getState(), ob, new Date(2027, 1, 1))).toBe(2500);
  expect(getState().balance).toBe(3500);
});

it("a final repayment below the estimate closes an undated debt and undo restores it", () => {
  const { ob } = borrow(5000, "мама");
  payObligation(ob, "card", 4000, new Date(2026, 11, 25));
  expect(remainingPayment(getState(), ob, new Date(2027, 0, 5))).toBe(0);
  const removed = unpay(ob, new Date(2027, 0, 5));
  expect(removed).toHaveLength(1);
  expect(remainingPayment(getState(), ob, now)).toBe(5000);
  expect(getState().balance).toBe(6000);
  removed.forEach(restoreTx);
  expect(remainingPayment(getState(), ob, now)).toBe(0);
});

it("assigning a date preserves earlier repayments and reserves only the outstanding amount", () => {
  const { ob } = borrow(5000, "мама");
  payPart(ob, 1000, "card", new Date(2026, 10, 25));
  moveObligation(ob.id, "2026-12-26");
  const changed = getState().obligations[0]!;
  expect(changed.noDate).toBeUndefined();
  expect(changed.once).toBe("2026-12-26");
  expect(remainingPayment(getState(), changed, obligationDue(changed, now))).toBe(4000);
  expect(calc(getState(), now).reserve).toBe(4000);
  expect(calendarEvents(getState(), new Date(2027, 0, 1), now).find(e => e.refId === ob.id)?.amount).toBe(4000);
});

it("removing a date and changing a debt sum keeps repayment history and adjusts the wallet", () => {
  const { ob } = borrow(5000, "мама", "2026-12-26");
  payPart(ob, 1000);
  const { once, ...rest } = ob;
  const undated = { ...rest, noDate: true, day: 0, amount: 7000 };
  syncLoanMoney(ob, undated);
  expect(getState().balance).toBe(7000);
  expect(remainingPayment(getState(), undated, now)).toBe(6000);
});

it("the report lists outstanding undated debts separately and respects the payments section", () => {
  const { ob } = borrow(5000, "мама");
  payPart(ob, 1000);
  const report = makeBalanceReport(getState(), now);
  expect(report.undatedDebts).toEqual([{ name: "Вернуть: мама", left: 4000 }]);
  expect(report.payments).toEqual([]);
  const text = reportText(report).replace(/\u00a0/g, " ");
  expect(text).toContain("Долги без срока");
  expect(text).toContain("осталось 4 000 ₽");
  expect(reportText(report, { payments: false })).not.toContain("Вернуть: мама");
  payObligation(ob, "card", 4000);
  expect(makeBalanceReport(getState(), now).undatedDebts).toEqual([]);
});

it("the undated marker survives file and recovery copy serialization", () => {
  const { ob } = borrow(5000, "мама");
  const file = migrateState(JSON.parse(JSON.stringify(getState())));
  const recovery = migrateState(JSON.parse(JSON.stringify(cleanBackup(getState()))));
  for (const copy of [file, recovery]) {
    expect(copy.obligations.find(o => o.id === ob.id)?.noDate).toBe(true);
    expect(calc(copy, now).reserve).toBe(0);
  }
});

it("a monthly credit still requires its first payment date and does not credit money on failure", () => {
  expect(() => borrow(5000, "банк", "", "card", 1000)).toThrow("Укажите дату первого платежа");
  expect(getState().balance).toBe(1000);
  expect(getState().obligations).toEqual([]);
});
