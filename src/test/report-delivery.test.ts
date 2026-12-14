import { beforeEach, describe, expect, it, vi } from "vitest";
import { reportSettings, storeReportSettings, sendReport } from "@/lib/report-delivery";
import { makeBalanceReport } from "@/lib/report";
import type { State } from "@/lib/budget";
const state: State = {
  version: 1,
  balance: 1000,
  cash: 0,
  cushion: 0,
  txs: [],
  incomes: [],
  obligations: [],
  incomeAck: {},
  ai: { provider: "none", apiKey: "", model: "" },
  createdAt: "2026-01-01T00:00:00Z",
};
vi.mock("@/lib/budget", async (orig) => ({ ...(await orig<object>()), getState: () => state }));
const mockFetch = vi.fn();
beforeEach(() => {
  localStorage.clear();
  storeReportSettings({ token: "a".repeat(64), linked: true, automatic: true });
  vi.stubGlobal("fetch", mockFetch);
  mockFetch.mockReset();
});
describe("daily report delivery", () => {
  it("sends a report only, not a budget or bot token, once per day", async () => {
    mockFetch.mockResolvedValue(
      new Response(JSON.stringify({ ok: true, linked: true, lastSent: new Date().toISOString() })),
    );
    expect(await sendReport(true, makeBalanceReport(state))).toBe(true);
    expect(await sendReport(true)).toBe(false);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const body = JSON.parse(mockFetch.mock.calls[0]?.[1]?.body ?? "{}");
    expect(body.report.balance).toBe(1000);
    expect(body.report.ai).toBeUndefined();
    expect(body.report.txs).toBeUndefined();
    expect(body.chat_id).toBeUndefined();
    expect(body.botToken).toBeUndefined();
  });
  it("does not retry an ambiguous failure automatically", async () => {
    mockFetch.mockRejectedValue(new Error("timeout"));
    await expect(sendReport(true)).rejects.toThrow("timeout");
    expect(await sendReport(true)).toBe(false);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(reportSettings().error).toContain("могло уже прийти");
  });
  it("a manual timeout is not followed by a silent automatic resend", async () => {
    mockFetch.mockRejectedValue(new Error("timeout"));
    await expect(sendReport(false)).rejects.toThrow("timeout");
    expect(await sendReport(true)).toBe(false);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });
  it("keeps disabled automation off", async () => {
    storeReportSettings({ ...reportSettings(), automatic: false });
    expect(await sendReport(true)).toBe(false);
    expect(mockFetch).not.toHaveBeenCalled();
  });
  it("does not send a demo budget", async () => {
    state.demo = true;
    expect(await sendReport(false)).toBe(false);
    expect(mockFetch).not.toHaveBeenCalled();
    delete state.demo;
  });
});
