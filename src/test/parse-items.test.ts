import { describe, expect, it } from "vitest";
import { readItems } from "@/lib/parse";

const row = (note: string, amount: number) =>
  `{"note":"${note}","amount":${amount},"category":"shop","currency":"RUB"}`;

describe("reading a long list from a screenshot", () => {
  it("reads a correct answer completely", () => {
    const r = readItems(`{"items":[${row("Пятёрочка", 540)},${row("Аптека", 1200)}]}`);
    expect(r.partial).toBe(false);
    expect(r.items.map((i) => i.amount)).toEqual([540, 1200]);
  });

  it("keeps every finished row when the answer is cut off", () => {
    const rows = Array.from({ length: 31 }, (_, i) => row(`Магазин ${i + 1}`, 100 + i));
    const r = readItems(`{"items":[${rows.join(",")},{"note":"Обрыв","amo`);
    expect(r.partial).toBe(true);
    expect(r.items).toHaveLength(31);
    expect(r.items[30]?.amount).toBe(130);
  });

  it("keeps the rest when one row has a stray quote or a semicolon", () => {
    const bad = `{"note":"ООО "Ромашка"","amount":750,"category":"shop","currency":"RUB"}`;
    const r = readItems(`\`\`\`json\n{"items":[${row("Кофе", 380)};${bad},${row("Такси", 450)}]}\n\`\`\``);
    expect(r.partial).toBe(true);
    expect(r.items.map((i) => i.amount)).toEqual([380, 750, 450]);
    expect(r.items[1]?.note).toBe('ООО "Ромашка"');
  });

  it("says so when nothing can be read", () => {
    expect(() => readItems("Не вижу трат на картинке")).toThrow("ИИ не вернул список трат");
  });

  it("never saves a damaged amount as a shorter number", () => {
    const r = readItems(`{"items":[${row("Кофе", 380)},{"note":"Сломано","amount":125oops}]}`);
    expect(r.partial).toBe(true);
    expect(r.items.map((i) => i.amount)).toEqual([380]);
  });

  it("rejects non-finite numbers", () => {
    const r = readItems('{"items":[{"note":"Сломано","amount":1e999}]}');
    expect(r.items).toEqual([]);
  });
});
