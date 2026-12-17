import { describe, expect, it } from "vitest";
import { DEFAULT_CATEGORIES, cats, getState } from "@/lib/budget";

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

  it("не меняет пользовательские категории", () => {
    const categories = [{ id: "health", name: "Аптека", group: "life" as const, icon: "Pill", keys: [] }];
    expect(cats({ ...getState(), categories })).toEqual(categories);
  });
});
