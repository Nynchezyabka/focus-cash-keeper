import { expect, it } from "vitest";
import { retryQuestion, selectedDialogue } from "@/lib/chat-selection";
it("copies selected user and assistant messages in dialogue order, excluding unselected replies", () => {
  expect(
    selectedDialogue(
      [
        { role: "user", content: "Сколько осталось?" },
        { role: "assistant", content: "3500 ₽" },
        { role: "user", content: "Не выбрано" },
      ],
      new Set([1, 0]),
    ),
  ).toBe("Вы: Сколько осталось?\n\nПомощник: 3500 ₽");
});

it("retries a failed question without duplicating it or including the old answer", () => {
  const earlier = [
    { role: "user" as const, content: "Первый вопрос" },
    { role: "assistant" as const, content: "Первый ответ" },
  ];
  const question = { role: "user" as const, content: "Что завтра?" };
  expect(retryQuestion([...earlier, question], 2)).toEqual({ question, base: earlier });
  expect(
    retryQuestion([...earlier, question, { role: "assistant", content: "Старый ответ" }], 2),
  ).toEqual({ question, base: earlier });
  expect(retryQuestion([...earlier, question], 0)).toBeNull();
  expect(retryQuestion([...earlier, question], 1)).toBeNull();
});
