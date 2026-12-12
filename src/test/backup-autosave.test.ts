import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { webcrypto } from "node:crypto";
import { getState, replaceState, type State } from "@/lib/budget";
import {
  backupLink,
  disconnectBackup,
  enableBackup,
  newBackupCode,
  saveBackup,
} from "@/lib/backup";
vi.mock("@/lib/server", () => ({
  activeServer: () => ({ url: "https://example.org", key: "public-test-key" }),
}));
const fetchMock = vi.fn<typeof fetch>();
let state: State;
beforeEach(() => {
  Object.defineProperty(globalThis, "crypto", { value: webcrypto, configurable: true });
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
  disconnectBackup();
  state = {
    ...getState(),
    balance: 12345,
    cash: 250,
    txs: [],
    incomes: [],
    obligations: [],
    demo: false,
  };
  replaceState(state);
});
afterEach(() => {
  disconnectBackup();
  vi.unstubAllGlobals();
});
describe("automatic recovery copies", () => {
  it("saves changes with an increasing expected revision and skips duplicate same-day writes", async () => {
    fetchMock.mockResolvedValueOnce(new Response("1")).mockResolvedValueOnce(new Response("2"));
    await enableBackup(newBackupCode());
    expect(backupLink()?.rev).toBe(1);
    await saveBackup();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    replaceState({ ...state, balance: 12000 });
    await saveBackup();
    const call = fetchMock.mock.calls[1];
    const args = JSON.parse(String(call?.[1]?.body)) as { p_rev: number; p_blob: string };
    expect(args.p_rev).toBe(1);
    expect(args.p_blob).not.toContain("12000");
    expect(backupLink()?.rev).toBe(2);
  });
  it("retries after a network failure without claiming a successful copy", async () => {
    fetchMock.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(new Response("1"));
    await enableBackup(newBackupCode());
    expect(backupLink()?.lastSaved).toBeUndefined();
    expect(backupLink()?.error).toBeTruthy();
    await saveBackup();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(backupLink()?.rev).toBe(1);
    expect(backupLink()?.error).toBe("");
  });
  it("pauses on a revision conflict instead of overwriting newer data", async () => {
    fetchMock
      .mockResolvedValueOnce(new Response("1"))
      .mockResolvedValueOnce(new Response("backup-conflict", { status: 409 }));
    await enableBackup(newBackupCode());
    replaceState({ ...state, balance: 12000 });
    await saveBackup();
    expect(backupLink()?.paused).toBe(true);
    expect(backupLink()?.rev).toBe(1);
    await saveBackup();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it("does not upload a wiped budget over an existing saved copy", async () => {
    fetchMock.mockResolvedValueOnce(new Response("1"));
    await enableBackup(newBackupCode());
    replaceState({
      ...state,
      balance: 0,
      cash: 0,
      cushion: 0,
      goals: [],
      categories: [],
      advisorChat: [],
      advisorAbout: "",
    });
    await saveBackup();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(backupLink()?.rev).toBe(1);
  });
});
