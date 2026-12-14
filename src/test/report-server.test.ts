import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeBalanceReport } from "@/lib/report";
import type { State } from "@/lib/budget";
const mock = vi.hoisted(() => ({
  link: null as null | Record<string, unknown>,
  calls: [] as { kind: string; args: unknown[] }[],
  claim: null as string | null,
}));
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: () => {
      const q: Record<string, unknown> = {};
      for (const kind of ["select", "eq", "is", "gt", "lt", "update", "delete", "insert"])
        q[kind] = (...args: unknown[]) => {
          mock.calls.push({ kind, args });
          return q;
        };
      q["maybeSingle"] = async () => ({ data: mock.link, error: null });
      q["then"] = (resolve: (v: unknown) => unknown) =>
        Promise.resolve(resolve({ data: null, error: null }));
      return q;
    },
    rpc: async () => ({ data: mock.claim, error: null }),
  },
}));
import {
  handleReportUpdate,
  reportAction,
  validWebhookSecret,
  webhookSecret,
} from "@/lib/report.server";
const token = "a".repeat(64);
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
const fetchMock = vi.fn();
beforeEach(() => {
  mock.link = null;
  mock.calls = [];
  mock.claim = null;
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("TELEGRAM_API_KEY", "test-connector-not-real");
  vi.stubEnv("LOVABLE_API_KEY", "test-gateway-not-real");
});
describe("Telegram report authorization", () => {
  it("a token without a bound recipient cannot send a message", async () => {
    await expect(
      reportAction({
        action: "send",
        token,
        daily: false,
        day: "2026-12-12",
        report: makeBalanceReport(state),
      }),
    ).rejects.toThrow("report-not-linked");
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("a caller cannot override the bound recipient", async () => {
    mock.link = { chat_id: "12345" };
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ ok: true, result: { message_id: 1 } })),
    );
    await reportAction({
      action: "send",
      token,
      daily: false,
      day: "2026-12-12",
      chat_id: "stranger",
      report: makeBalanceReport(state),
    });
    const body = JSON.parse(fetchMock.mock.calls[0]?.[1]?.body ?? "{}");
    expect(body.chat_id).toBe("12345");
    expect(body.text).toContain("Сводка баланса");
    expect(body.parse_mode).toBeUndefined(); // Names are plain text, not injected HTML/Markdown.
  });
  it("an already claimed daily report is not sent a second time", async () => {
    mock.link = { chat_id: "12345" };
    const now = new Date();
    const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const result = await reportAction({
      action: "send",
      token,
      daily: true,
      day,
      report: makeBalanceReport(state, now),
    });
    expect(result).toMatchObject({ duplicate: true });
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("a forged webhook signature cannot be accepted", () => {
    expect(validWebhookSecret("forged")).toBe(false);
    expect(validWebhookSecret(webhookSecret())).toBe(true);
  });
  it("binding requires an unbound, unexpired private-chat challenge", async () => {
    await handleReportUpdate({
      update_id: 1,
      message: { text: "/start r_" + "b".repeat(48), chat: { id: 12345, type: "private" } },
    });
    expect(mock.calls).toContainEqual({ kind: "is", args: ["chat_id", null] });
    expect(mock.calls.some((c) => c.kind === "gt" && c.args[0] === "pair_expires")).toBe(true);
    expect(mock.calls.find((c) => c.kind === "update")?.args[0]).toEqual({
      chat_id: "12345",
      pair_hash: null,
      pair_expires: null,
    });
  });
  it("a group cannot become a report recipient and /stop revokes private-chat consent", async () => {
    await handleReportUpdate({
      update_id: 1,
      message: { text: "/start r_" + "b".repeat(48), chat: { id: 12345, type: "group" } },
    });
    expect(mock.calls).toHaveLength(0);
    await handleReportUpdate({
      update_id: 2,
      message: { text: "/stop", chat: { id: 12345, type: "private" } },
    });
    expect(mock.calls).toContainEqual({ kind: "delete", args: [] });
    expect(mock.calls).toContainEqual({ kind: "eq", args: ["chat_id", "12345"] });
  });
});
