import { describe, expect, it } from "vitest";
import { getState, type State } from "@/lib/budget";
import { isEmptyBudget, syncDecision } from "@/lib/device-sync";
const empty = (): State => ({ ...getState(), txs: [], balance: 0, cash: 0, cushion: 0, goals: [] });
const p = { localEmpty: false, remoteEmpty: false, remoteNewer: true, localChanged: false, same: false, remoteSameAsBase: false };
describe("safe sync decisions", () => {
  it("detects an empty budget", () => {
    expect(isEmptyBudget(empty())).toBe(true);
    expect(isEmptyBudget({ ...empty(), balance: 25000 })).toBe(false);
  });
  it("wiped device pulls even when forced to push", () => {
    expect(syncDecision({ ...p, localEmpty: true, force: "push" })).toBe("pull");
  });
  it("filled device ignores newer empty copy", () => {
    expect(syncDecision({ ...p, remoteEmpty: true })).toBe("push");
  });
  it("newer remote without local edits is pulled", () => {
    expect(syncDecision(p)).toBe("pull");
  });
  it("two changed budgets require a choice even if local clock is later", () => {
    expect(syncDecision({ ...p, localChanged: true })).toBe("conflict");
  });
  it("matching budgets never cause a redundant push", () => {
    expect(syncDecision({ ...p, same: true, localChanged: true })).toBe("idle");
  });
  it("technical remote timestamp does not defeat a real local edit", () => {
    expect(syncDecision({ ...p, localChanged: true, remoteSameAsBase: true })).toBe("push");
  });
  it("choice of source controls transfer", () => {
    expect(syncDecision({ ...p, localChanged: true, force: "push" })).toBe("push");
    expect(syncDecision({ ...p, localChanged: true, force: "pull" })).toBe("pull");
  });
});
