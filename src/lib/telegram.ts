// Direct calls from this device to Telegram with the person's own bot. No app server in between.
import { validRelayUrl } from "@/lib/allowed-hosts";

export type TgCode =
  | "tg-token"
  | "tg-blocked"
  | "tg-no-start"
  | "tg-offline"
  | "tg-network"
  | "tg-busy"
  | "tg-conflict"
  | "tg-unavailable"
  | "tg-markup"
  | "tg-rejected";
/** Carries a code only: the request address holds the token, so no raw error text leaves this file. */
export class TgError extends Error {
  constructor(public code: TgCode) {
    super(code);
  }
}
export const validToken = (token: string) => /^\d{5,15}:[A-Za-z0-9_-]{30,60}$/.test(token);
export const maskToken = (token: string) => "••••••••" + token.slice(-4);
const isCode = (e: unknown, code: TgCode) => e instanceof TgError && e.code === code;

async function call<T>(
  token: string,
  method: string,
  params: Record<string, string> = {},
  relayUrl?: string,
) {
  if (!validToken(token)) throw new TgError("tg-token");
  if (typeof navigator !== "undefined" && navigator.onLine === false)
    throw new TgError("tg-offline");
  const relay = relayUrl?.trim();
  if (relay && !validRelayUrl(relay)) throw new TgError("tg-network");
  let response: Response;
  try {
    if (relay) {
      response = await fetch(relay, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, method, params }),
        signal: AbortSignal.timeout(15000),
      });
    } else {
      // Form encoding keeps this a simple request: Telegram does not answer CORS preflights.
      response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
        method: "POST",
        body: new URLSearchParams(params),
        signal: AbortSignal.timeout(15000),
      });
    }
  } catch {
    throw new TgError("tg-network");
  }
  let data: { ok?: boolean; result?: unknown; description?: string; error_code?: number } | null =
    null;
  try {
    data = (await response.json()) as {
      ok?: boolean;
      result?: unknown;
      description?: string;
      error_code?: number;
    };
  } catch {
    data = null;
  }
  if (response.ok && data?.ok) return data.result as T;
  // An unreadable success answer may still mean the message was delivered.
  if (response.ok && !data?.error_code) throw new TgError("tg-network");
  const status = data?.error_code ?? response.status;
  const why = (data?.description ?? "").toLowerCase();
  if (status === 401 || status === 404) throw new TgError("tg-token");
  if (status === 429) throw new TgError("tg-busy");
  if (status === 409) throw new TgError("tg-conflict");
  if (status >= 500) throw new TgError("tg-unavailable");
  if (status === 403)
    throw new TgError(/initiate|not a member|kicked/.test(why) ? "tg-no-start" : "tg-blocked");
  if (/chat not found|peer_id_invalid|user not found/.test(why)) throw new TgError("tg-no-start");
  if (/parse entities|button|url|markup/.test(why)) throw new TgError("tg-markup");
  throw new TgError("tg-rejected");
}

export interface Bot {
  name: string;
  username: string;
}
export async function botInfo(token: string, relayUrl?: string): Promise<Bot> {
  const me = await call<{ first_name?: string; username?: string }>(token, "getMe", {}, relayUrl);
  return { name: me.first_name ?? "Бот", username: me.username ?? "" };
}
export interface Chat {
  id: number;
  name: string;
}
interface Update {
  message?: {
    chat?: {
      id?: number;
      type?: string;
      title?: string;
      first_name?: string;
      last_name?: string;
      username?: string;
    };
  };
}
type ChatFields = NonNullable<NonNullable<Update["message"]>["chat"]>;
const chatName = (chat: ChatFields) =>
  (
    chat.title ??
    ([chat.first_name, chat.last_name].filter(Boolean).join(" ") ||
      (chat.username ? "@" + chat.username : "Без имени"))
  ).slice(0, 60);
/** The token inside whatever was pasted: BotFather's whole message is a common paste on a phone. */
export const tokenIn = (pasted: string) =>
  pasted.match(/\d{5,15}:[A-Za-z0-9_-]{30,60}/)?.[0] ?? pasted.trim();
/** One chat by its number: lets a second device reuse a recipient without waiting for a new message. */
export async function chatInfo(token: string, id: number, relayUrl?: string): Promise<Chat> {
  const chat = await call<ChatFields>(token, "getChat", { chat_id: String(id) }, relayUrl);
  return { id, name: chatName(chat) };
}
/** People and groups that wrote to the bot recently. One request on a button press, never in the background. */
export async function findChats(token: string, relayUrl?: string): Promise<Chat[]> {
  const read = () =>
    call<Update[]>(
      token,
      "getUpdates",
      {
        timeout: "0",
        limit: "100",
        allowed_updates: '["message"]',
      },
      relayUrl,
    );
  let updates: Update[];
  try {
    updates = await read();
  } catch (e) {
    if (!isCode(e, "tg-conflict")) throw e;
    // An old webhook blocks this list. Removing it keeps the messages people already sent.
    await call(token, "deleteWebhook", {}, relayUrl);
    try {
      updates = await read();
    } catch (again) {
      throw isCode(again, "tg-conflict") ? new TgError("tg-busy") : again;
    }
  }
  const chats = new Map<number, Chat>();
  for (const update of updates) {
    const chat = update.message?.chat;
    if (typeof chat?.id !== "number") continue;
    chats.set(chat.id, { id: chat.id, name: chatName(chat) });
  }
  return [...chats.values()];
}
/** Formatted message with a button; plain text only after Telegram itself refused the formatting. */
export async function sendMessage(
  token: string,
  chatId: number,
  html: string,
  plain: string,
  appUrl: string,
  relayUrl?: string,
) {
  const base = { chat_id: String(chatId), link_preview_options: '{"is_disabled":true}' };
  const button = /^https:\/\/(?!localhost|127\.)/.test(appUrl)
    ? {
        reply_markup: JSON.stringify({
          inline_keyboard: [[{ text: "Открыть Бережный бюджет", url: appUrl }]],
        }),
      }
    : {};
  try {
    await call(
      token,
      "sendMessage",
      { ...base, text: html, parse_mode: "HTML", ...button },
      relayUrl,
    );
  } catch (e) {
    if (!isCode(e, "tg-markup") && !isCode(e, "tg-rejected")) throw e;
    // Telegram answered with a refusal, so nothing was delivered and a second try cannot duplicate.
    try {
      await call(token, "sendMessage", { ...base, text: plain }, relayUrl);
    } catch (again) {
      throw isCode(again, "tg-markup") ? new TgError("tg-rejected") : again;
    }
  }
}
