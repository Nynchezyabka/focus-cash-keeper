// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildOptions, PUBLIC_PAGES } from "../../scripts/build-options";
import { runBuild } from "../../scripts/build-runner.mjs";

afterEach(() => vi.useRealTimers());

describe("hosting build modes", () => {
  it("does not prerender in node-server mode", () => {
    const options = buildOptions({ NITRO_PRESET: "node-server" });
    expect(options.prerender.enabled).toBe(false);
    expect(options.pages).toEqual([]);
  });
  it("honors the alternative server preset", () => {
    expect(buildOptions({ SERVER_PRESET: "node-server" }).prerender.enabled).toBe(false);
  });
  it.each([{}, { NITRO_PRESET: "cloudflare-module" }])(
    "renders all 13 static documents with %j",
    (env) => {
      const options = buildOptions(env);
      expect(options.prerender.enabled).toBe(true);
      expect(options.prerender.failOnError).toBe(true);
      expect(options.prerender.retryCount).toBe(0);
      expect(options.pages.map((page) => page.path)).toEqual(PUBLIC_PAGES);
      expect(options.pages).toHaveLength(13);
    },
  );
  it("finishes when the full build completes", async () => {
    await expect(runBuild(async () => undefined)).resolves.toBeUndefined();
  });
  it("propagates a build error immediately", async () => {
    const error = new Error("prerender failed");
    await expect(
      runBuild(async () => {
        throw error;
      }),
    ).rejects.toBe(error);
  });
  it("bounds a build that never completes", async () => {
    vi.useFakeTimers();
    const result = expect(runBuild(() => new Promise(() => {}), 100)).rejects.toThrow(
      "публикация остановлена",
    );
    await vi.advanceTimersByTimeAsync(100);
    await result;
    expect(vi.getTimerCount()).toBe(0);
  });
});
