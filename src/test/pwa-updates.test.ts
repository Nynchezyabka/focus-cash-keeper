import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  document.body.innerHTML = "";
  sessionStorage.clear();
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

async function updateClient() {
  const reload = vi.fn();
  vi.stubGlobal("window", { location: { reload } });
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
    ok: true,
    text: async () => '<meta name="app-version" content="next-version">',
  }));
  return { reload, ...(await import("@/lib/pwa")) };
}

describe("quiet automatic updates", () => {
  it("reloads once with the read-only What's New window open", async () => {
    const { reload, checkForUpdates } = await updateClient();
    document.body.innerHTML = '<div role="dialog" data-update-safe="true">Что нового</div>';
    expect(await checkForUpdates()).toBe("updating");
    await checkForUpdates();
    await vi.advanceTimersByTimeAsync(800);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("silently waits for an open form to close, then reloads", async () => {
    const { reload, checkForUpdates } = await updateClient();
    document.body.innerHTML = '<div role="dialog"><input value="350"></div>';
    await checkForUpdates();
    await vi.advanceTimersByTimeAsync(2800);
    expect(reload).not.toHaveBeenCalled();
    expect(document.querySelector("input")?.value).toBe("350");
    document.body.innerHTML = "";
    await vi.advanceTimersByTimeAsync(1000);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("does not interrupt a form opened after the update check", async () => {
    const { reload, checkForUpdates } = await updateClient();
    await checkForUpdates();
    document.body.innerHTML = '<div role="dialog"><textarea>кофе 350</textarea></div>';
    await vi.advanceTimersByTimeAsync(800);
    expect(reload).not.toHaveBeenCalled();
    document.body.innerHTML = "";
    await vi.advanceTimersByTimeAsync(1000);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("protects a form even alongside the read-only update window", async () => {
    const { hasPendingInput } = await import("@/lib/pwa");
    document.body.innerHTML = '<div role="dialog" data-update-safe="true">Что нового</div><div role="dialog"><input></div>';
    expect(hasPendingInput()).toBe(true);
    document.body.innerHTML = '<div role="dialog" data-update-safe="true">Что нового</div>';
    expect(hasPendingInput()).toBe(false);
    document.body.innerHTML = '<div data-unsaved="true"></div>';
    expect(hasPendingInput()).toBe(true);
  });
});