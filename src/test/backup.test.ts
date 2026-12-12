import { beforeEach, describe, expect, it } from "vitest";
import { webcrypto } from "node:crypto";
import { getState } from "@/lib/budget";
import {
  backupCredentials,
  cleanBackup,
  fileBackupDue,
  hasBackupData,
  newBackupCode,
} from "@/lib/backup";
import { open, seal } from "@/lib/vault-crypto";

beforeEach(() => {
  Object.defineProperty(globalThis, "crypto", { value: webcrypto, configurable: true });
});
const sample = () => ({
  ...getState(),
  balance: 5000,
  txs: [],
  incomes: [],
  obligations: [],
  createdAt: "2026-12-01T00:00:00Z",
});
describe("recovery backups", () => {
  it("never includes either AI key or legacy connection keys", () => {
    const s = sample();
    s.ai = {
      ...s.ai,
      apiKey: "private-main",
      advisorApiKey: "private-advisor",
      connections: [
        {
          id: "a",
          name: "a",
          format: "openai",
          baseUrl: "https://example.org",
          model: "x",
          apiKey: "private-legacy",
        },
      ],
    };
    const copy = cleanBackup(s);
    expect(copy.ai.apiKey).toBe("");
    expect(copy.ai.advisorApiKey).toBe("");
    expect(copy.ai.connections?.[0]?.apiKey).toBe("");
    expect(s.ai.apiKey).toBe("private-main");
  });
  it("reminds after exactly seven days, not six", () => {
    expect(
      fileBackupDue(
        { ...sample(), lastBackup: "2026-12-01T00:00:00Z" },
        new Date("2026-12-07T00:00:00Z"),
      ),
    ).toBe(false);
    expect(
      fileBackupDue(
        { ...sample(), lastBackup: "2026-12-01T00:00:00Z" },
        new Date("2026-12-08T00:00:00Z"),
      ),
    ).toBe(true);
  });
  it("never backs up demo or an empty budget but preserves plans without money", () => {
    const empty = {
      ...sample(),
      balance: 0,
      cash: 0,
      cushion: 0,
      goals: [],
      categories: [],
      advisorAbout: "",
      advisorChat: [],
    };
    expect(hasBackupData(empty)).toBe(false);
    expect(hasBackupData({ ...sample(), demo: true })).toBe(false);
    expect(
      hasBackupData({
        ...empty,
        incomes: [{ id: "m", name: "Декретные", amount: 280000, day: 28 }],
      }),
    ).toBe(true);
  });
  it("recovers encrypted data with the same saved code and rejects another code", async () => {
    const code = newBackupCode();
    expect(code).toHaveLength(32);
    const a = await backupCredentials(code);
    const b = await backupCredentials(code.match(/.{4}/g)?.join("-") ?? code);
    expect(a.id).toBe(b.id);
    expect(a.token).not.toBe(a.id);
    const ciphertext = await seal(a.key, cleanBackup(sample()));
    expect(ciphertext).not.toContain("balance");
    expect((await open<{ balance: number }>(b.key, ciphertext)).balance).toBe(5000);
    const wrong = await backupCredentials(newBackupCode());
    await expect(open(wrong.key, ciphertext)).rejects.toThrow();
  });
});
