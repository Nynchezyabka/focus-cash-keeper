import { describe, expect, it } from "vitest";
import { DEFAULT_CATEGORIES, GROUP_HINTS, GROUPS } from "@/lib/budget";

describe("стандартный набор по трём кучкам", () => {
  const group = (id: string) => DEFAULT_CATEGORIES.find((c) => c.id === id)?.group;

  it("лечение и дом относятся к «Безопасности»", () => {
    expect(group("health")).toBe("safe");
    expect(group("household")).toBe("safe");
  });

  it("счета с жёстким сроком остаются в «Обязательном»", () => {
    expect(group("home")).toBe("must");
    expect(group("loan")).toBe("must");
  });

  it("у каждой кучки есть подсказка", () => {
    expect(Object.keys(GROUP_HINTS).sort()).toEqual(Object.keys(GROUPS).sort());
  });
});
