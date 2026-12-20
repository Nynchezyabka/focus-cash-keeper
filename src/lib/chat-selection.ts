export function selectedDialogue(
  messages: { role: "user" | "assistant"; content: string }[],
  selected: ReadonlySet<number>,
) {
  return messages
    .filter((_, i) => selected.has(i))
    .map((m) => `${m.role === "user" ? "Вы" : "Помощник"}: ${m.content}`)
    .join("\n\n");
}

/** Retry only the latest question/answer pair, never drop any later conversation. */
export function retryQuestion<T extends { role: "user" | "assistant"; content: string }>(
  messages: T[],
  index: number,
) {
  const question = messages[index];
  if (!question || question.role !== "user") return null;
  if (
    index !== messages.length - 1 &&
    !(index === messages.length - 2 && messages[index + 1]?.role === "assistant")
  )
    return null;
  return { question, base: messages.slice(0, index) };
}
