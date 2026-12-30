import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  addChat,
  chooseRecipient,
  checkRecipients,
  connectBot,
  disconnectBot,
  loadChats,
  reportSettings,
  storeReportSettings,
  saveRelayUrl,
  sendReport,
  sendTestMessage,
  reportError,
} from "@/lib/report-delivery";
import { cleanBackup } from "@/lib/backup";
import { snapshotOf } from "@/lib/family";
import { report as supportReport } from "@/lib/feedback";
import { maskToken, botInfo, sendMessage } from "@/lib/telegram";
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
const token = "123456789:" + "X".repeat(35); // A synthetic token: these tests never contact Telegram.
const mockFetch = vi.fn();
const ok = (result: unknown = {}) => new Response(JSON.stringify({ ok: true, result }));
const fail = (status: number, description: string) =>
  new Response(JSON.stringify({ ok: false, error_code: status, description }), { status });
beforeEach(() => {
  localStorage.clear();
  state.balance = 1000;
  delete state.demo;
  storeReportSettings({
    token,
    bot: { name: "Test", username: "test" },
    chats: [{ id: 123, name: "Я", on: true }],
    automatic: true,
  });
  vi.stubGlobal("fetch", mockFetch);
  mockFetch.mockReset();
});
describe("daily report delivery", () => {
  it("sends only the selected report to Telegram directly, once per day", async () => {
    mockFetch.mockResolvedValue(ok());
    expect(await sendReport(true)).toBe(true);
    expect(await sendReport(true)).toBe(false);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockFetch.mock.calls[0]?.[0]).toBe(`https://api.telegram.org/bot${token}/sendMessage`);
    const body = mockFetch.mock.calls[0]?.[1]?.body as URLSearchParams;
    expect(body.get("chat_id")).toBe("123");
    expect(body.get("text")).toContain("Сводка баланса");
    expect(body.toString()).not.toContain(token);
    expect(body.get("report")).toBeNull();
    expect(body.get("ai")).toBeNull();
    expect(body.get("txs")).toBeNull();
  });
  it("does not retry ambiguous daily or manual failures automatically, but manual send remains available", async () => {
    mockFetch.mockRejectedValue(new Error(`timeout https://api.telegram.org/bot${token}`));
    await expect(sendReport(false)).rejects.toThrow("tg-network");
    expect(await sendReport(true)).toBe(false);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(reportSettings().error).toContain("могло уже прийти");
    expect(reportSettings().error).not.toContain(token);
    expect(reportSettings().uncertainDelivery).toBe(true);
    mockFetch.mockResolvedValue(ok());
    expect(await sendReport(false)).toBe(true);
    expect(reportSettings().uncertainDelivery).toBe(false);
  });
  it("reads another tab's daily marker instead of sending from stale cached settings", async () => {
    const settings = reportSettings();
    const now = new Date();
    const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    localStorage.setItem("berezhny-reports-v2", JSON.stringify({ ...settings, attemptedDay: day }));
    expect(await sendReport(true)).toBe(false);
    expect(mockFetch).not.toHaveBeenCalled();
  });
  it("allows automatic sending on the next local day", async () => {
    storeReportSettings({ ...reportSettings(), lastDay: "2000-01-01", attemptedDay: "2000-01-01" });
    mockFetch.mockResolvedValue(ok());
    expect(await sendReport(true)).toBe(true);
    expect(await sendReport(true)).toBe(false);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });
  it("leaves automation off when disabled, and ignores demo and empty budgets", async () => {
    storeReportSettings({ ...reportSettings(), automatic: false });
    expect(await sendReport(true)).toBe(false);
    state.demo = true;
    expect(await sendReport()).toBe(false);
    delete state.demo;
    state.balance = 0;
    expect(await sendReport()).toBe(false);
    expect(mockFetch).not.toHaveBeenCalled();
  });
  it("sends to each selected recipient only and never silently retries a partially successful delivery", async () => {
    storeReportSettings({
      ...reportSettings(),
      chats: [
        { id: 1, name: "Я", on: true },
        { id: 2, name: "Партнёр", on: true },
        { id: 3, name: "Друг", on: false },
      ],
    });
    mockFetch.mockResolvedValueOnce(ok()).mockRejectedValueOnce(new Error("timeout"));
    expect(await sendReport(true)).toBe(true);
    expect(await sendReport(true)).toBe(false);
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(reportSettings().error).toContain("Партнёр");
    expect(reportSettings().lastSent).toBeTruthy();
  });
  it("uses the same section choices when sending", async () => {
    storeReportSettings({ ...reportSettings(), sections: { balance: false, scenario: false } });
    mockFetch.mockResolvedValue(ok());
    await sendReport();
    const body = mockFetch.mock.calls[0]?.[1]?.body as URLSearchParams;
    expect(body.get("text")).not.toContain("На карте");
    expect(body.get("text")).not.toContain("Прогноз");
    expect(body.get("text")).toContain("Свободно вне резерва");
  });
});
describe("own bot setup and isolation", () => {
  it("masks the token and excludes it from exported budget, vault snapshot, family snapshot and support report", () => {
    expect(maskToken(token)).not.toContain(token);
    expect(maskToken(token)).toBe("••••••••XXXX");
    expect(JSON.stringify(state)).not.toContain(token);
    expect(JSON.stringify(cleanBackup(state))).not.toContain(token);
    expect(JSON.stringify(snapshotOf(state))).not.toContain(token);
    expect(supportReport([])).not.toContain(token);
    expect(JSON.parse(localStorage.getItem("berezhny-reports-v2") ?? "{}").token).toBe(token);
  });
  it("disconnect removes the token, recipients and daily sending; keeps display choices", () => {
    storeReportSettings({ ...reportSettings(), sections: { savings: true } });
    disconnectBot();
    expect(reportSettings()).toEqual({ sections: { savings: true } });
    expect(localStorage.getItem("berezhny-reports-v2")).not.toContain(token);
  });
  it("validates a new bot and clears all input errors without preserving recipients from another bot", async () => {
    mockFetch.mockResolvedValue(ok({ first_name: "Мой бот", username: "budget_bot" }));
    await connectBot(token);
    expect(reportSettings().bot?.username).toBe("budget_bot");
    expect(reportSettings().chats).toEqual([]);
    expect(reportSettings().automatic).not.toBe(true);
  });
  it("removes an old webhook without dropping pending updates, then keeps chat names and prior choices", async () => {
    mockFetch
      .mockResolvedValueOnce(fail(409, "Conflict: webhook is active"))
      .mockResolvedValueOnce(ok(true))
      .mockResolvedValueOnce(
        ok([
          { message: { chat: { id: 123, first_name: "Я" } } },
          { message: { chat: { id: 456, first_name: "Наталия" } } },
        ]),
      );
    expect(await loadChats()).toBe(2);
    expect(mockFetch.mock.calls[1]?.[0]).toContain("/deleteWebhook");
    expect(
      (mockFetch.mock.calls[1]?.[1]?.body as URLSearchParams).get("drop_pending_updates"),
    ).toBeNull();
    expect(reportSettings().chats).toEqual([
      { id: 123, name: "Я", on: true },
      { id: 456, name: "Наталия", on: false },
    ]);
    chooseRecipient(456, true);
    expect(reportSettings().chats?.find((c) => c.id === 456)?.on).toBe(true);
  });
  it("finds the token inside a whole pasted BotFather message", async () => {
    mockFetch.mockResolvedValue(ok({ first_name: "Мой бот", username: "budget_bot" }));
    await connectBot(`Use this token to access the HTTP API:\n${token}\nKeep your token secure`);
    expect(reportSettings().token).toBe(token);
    expect(mockFetch.mock.calls.at(-1)?.[0]).toBe(`https://api.telegram.org/bot${token}/getMe`);
  });
  it("adds a recipient by chat number only after Telegram confirms the chat", async () => {
    await expect(addChat("муж")).rejects.toThrow("report-chat-id");
    mockFetch.mockResolvedValueOnce(fail(400, "Bad Request: chat not found"));
    await expect(addChat("777")).rejects.toThrow("tg-no-start");
    expect(reportSettings().chats?.some((c) => c.id === 777)).not.toBe(true);
    mockFetch.mockResolvedValueOnce(ok({ id: 777, first_name: "Андрей" }));
    await addChat(" 777 ");
    expect(reportSettings().chats?.find((c) => c.id === 777)).toEqual({
      id: 777,
      name: "Андрей",
      on: true,
    });
  });
  it("returns safe, actionable errors, never raw tokens or network messages", async () => {
    mockFetch.mockResolvedValue(fail(401, `Unauthorized ${token}`));
    await expect(botInfo(token)).rejects.toThrow("tg-token");
    expect(reportError(new Error("tg-token"))).toContain("@BotFather");
    expect(reportError(new Error("tg-no-start"))).toContain("/start");
    expect(reportError(new Error("tg-blocked"))).toContain("Запустить");
    expect(reportError(new Error("tg-busy"))).toContain("минуту");
  });
  it("falls back to plain text after a definite formatting refusal, never after a timeout", async () => {
    mockFetch.mockResolvedValueOnce(fail(400, "can't parse entities")).mockResolvedValueOnce(ok());
    await sendMessage(token, 123, "<b>Сводка</b>", "Сводка", "https://example.org");
    expect((mockFetch.mock.calls[0]?.[1]?.body as URLSearchParams).get("reply_markup")).toContain(
      "Открыть Бережный бюджет",
    );
    expect((mockFetch.mock.calls[1]?.[1]?.body as URLSearchParams).get("text")).toBe("Сводка");
    mockFetch.mockReset().mockRejectedValue(new Error("timeout"));
    await expect(
      sendMessage(token, 123, "<b>Сводка</b>", "Сводка", "https://example.org"),
    ).rejects.toThrow("tg-network");
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });
  it("understands Telegram errors inside a successful HTTP answer", async () => {
    mockFetch.mockResolvedValue(
      new Response(
        JSON.stringify({ ok: false, error_code: 429, description: "Too Many Requests" }),
      ),
    );
    await expect(botInfo(token)).rejects.toThrow("tg-busy");
  });
});

describe("Telegram diagnostics without delivery", () => {
  it("only checks bot and selected chats, never sends a report or changes delivery markers", async () => {
    storeReportSettings({
      ...reportSettings(),
      uncertainDelivery: true,
      chats: [
        { id: 123, name: "Я", on: true },
        { id: 456, name: "Друг", on: false },
      ],
    });
    mockFetch
      .mockResolvedValueOnce(ok({ first_name: "Бот", username: "budget_bot" }))
      .mockResolvedValueOnce(ok({ id: 123, first_name: "Я" }));
    expect((await checkRecipients()).count).toBe(1);
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(mockFetch.mock.calls.map((c) => String(c[0]).split("/").pop())).toEqual([
      "getMe",
      "getChat",
    ]);
    expect(reportSettings().lastSent).toBeUndefined();
    expect(reportSettings().uncertainDelivery).toBe(true);
  });
  it("distinguishes connection failures from ambiguous message delivery", async () => {
    mockFetch.mockRejectedValue(new Error("timeout"));
    await expect(checkRecipients()).rejects.toThrow("tg-network");
    expect(reportError(new Error("tg-network"), false)).toContain("не отправляет сводку");
    expect(reportError(new Error("tg-network"), true)).toContain("могло уже прийти");
  });
});

describe("explicit Telegram test message", () => {
  it("sends only a neutral test to selected chats without consuming the daily report", async () => {
    storeReportSettings({ ...reportSettings(), chats: [
      { id: 123, name: "Я", on: true }, { id: 456, name: "Друг", on: false },
    ] });
    mockFetch.mockImplementation(async () => ok());
    const result = await sendTestMessage();
    expect(result.ok).toBe(true);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const body = mockFetch.mock.calls[0]?.[1]?.body as URLSearchParams;
    expect(body.get("chat_id")).toBe("123");
    expect(body.get("text")).toContain("тестовое сообщение");
    expect(body.get("text")).not.toContain("1000");
    expect(reportSettings().lastSent).toBeUndefined();
    expect(reportSettings().attemptedDay).toBeUndefined();
    expect(await sendReport(true)).toBe(true);
  });
  it("keeps per-recipient failure and uncertainty visible without automatic retry", async () => {
    storeReportSettings({ ...reportSettings(), chats: [
      { id: 123, name: "Я", on: true }, { id: 456, name: "Друг", on: true },
    ] });
    mockFetch.mockResolvedValueOnce(ok()).mockRejectedValueOnce(new Error("timeout"));
    const result = await sendTestMessage();
    expect(result.ok).toBe(false);
    expect(result.uncertain).toBe(true);
    expect(result.text).toContain("Я: Telegram подтвердил");
    expect(result.text).toContain("Друг:");
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(reportSettings().testResult).toEqual(result);
    expect(reportSettings().error).toBeUndefined();
    chooseRecipient(456, false);
    expect(reportSettings().testResult).toBeUndefined();
  });
  it("requires selected recipients, including for an empty budget", async () => {
    state.balance = 0;
    storeReportSettings({ ...reportSettings(), chats: [] });
    await expect(sendTestMessage()).rejects.toThrow("report-no-recipients");
    expect(mockFetch).not.toHaveBeenCalled();
    chooseRecipient(123, true);
    storeReportSettings({ ...reportSettings(), chats: [{ id: 123, name: "Я", on: true }] });
    mockFetch.mockResolvedValue(ok());
    expect((await sendTestMessage()).ok).toBe(true);
  });
});
describe("Telegram Yandex Cloud relay", () => {
  it("validates and routes bot calls through the saved relay URL", async () => {
    expect(() => saveRelayUrl("https://example.com/fn")).toThrow("report-relay-url");
    const relay = "https://functions.yandexcloud.net/d4ec4vs6b8507j4r75gc";
    saveRelayUrl(relay + "/");
    expect(reportSettings().relayUrl).toBe(relay);
    mockFetch.mockResolvedValue(ok({ first_name: "Бот", username: "demo" }));
    await connectBot(token);
    expect(reportSettings().relayUrl).toBe(relay);
    expect(mockFetch).toHaveBeenCalledWith(
      relay,
      expect.objectContaining({
        method: "POST",
        headers: { "Content-Type": "application/json" },
      }),
    );
    const payload = JSON.parse(String(mockFetch.mock.calls[0]?.[1]?.body)) as {
      token: string;
      method: string;
      params: Record<string, string>;
    };
    expect(payload).toEqual({ token, method: "getMe", params: {} });
    storeReportSettings({
      ...reportSettings(),
      chats: [{ id: 123, name: "Я", on: true }],
    });
    mockFetch.mockClear();
    mockFetch.mockResolvedValue(ok());
    expect((await sendTestMessage()).ok).toBe(true);
    expect(mockFetch.mock.calls[0]?.[0]).toBe(relay);
    saveRelayUrl("");
    expect(reportSettings().relayUrl).toBeUndefined();
  });
});
