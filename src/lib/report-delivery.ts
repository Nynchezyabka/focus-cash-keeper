import { validRelayUrl } from "@/lib/allowed-hosts";
import { dayKey, getState } from "@/lib/budget";
import {
  makeBalanceReport,
  reportHtml,
  reportText,
  resolveSections,
  type Sections,
} from "@/lib/report";
import {
  TgError,
  botInfo,
  chatInfo,
  findChats,
  sendMessage,
  tokenIn,
  type Bot,
  type Chat,
} from "@/lib/telegram";

// Its own key, outside the budget: the bot token never reaches export, device sync, the vault or family data.
const KEY = "berezhny-reports-v2";
const LEGACY = "berezhny-reports-v1";
export interface Recipient extends Chat {
  on: boolean;
}
export interface ReportSettings {
  token?: string;
  bot?: Bot;
  chats?: Recipient[];
  automatic?: boolean;
  sections?: Partial<Sections>;
  relayUrl?: string;
  lastSent?: string;
  lastDay?: string;
  attemptedDay?: string;
  error?: string;
  uncertainDelivery?: boolean;
  testResult?: { at: string; text: string; ok: boolean; uncertain: boolean };
}
let cached: ReportSettings | undefined;
const listeners = new Set<() => void>();
const EMPTY: ReportSettings = {};
export function reportSettings() {
  if (cached) return cached;
  try {
    const saved = localStorage.getItem(KEY);
    if (saved) cached = JSON.parse(saved) as ReportSettings;
    else {
      // The earlier version kept only one choice worth carrying over: whether savings are shown.
      const old = JSON.parse(localStorage.getItem(LEGACY) ?? "{}") as { savings?: boolean };
      cached = old.savings ? { sections: { savings: true } } : {};
    }
  } catch {
    cached = {};
  }
  return cached;
}
export function watchReports(f: () => void) {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
}
export const emptyReports = () => EMPTY;
export function storeReportSettings(value: ReportSettings) {
  localStorage.setItem(KEY, JSON.stringify(value));
  cached = value;
  listeners.forEach((f) => f());
}
const TEXTS: Record<string, string> = {
  "tg-token":
    "Telegram не узнал токен. Скопируйте его в @BotFather заново и вставьте целиком, без пробелов.",
  "tg-blocked":
    "Получатель остановил или заблокировал бота. Ему нужно открыть бота в Telegram и нажать «Запустить».",
  "tg-no-start":
    "Получатель ещё не написал боту. Ему нужно открыть бота и отправить /start, после этого повторите.",
  "tg-offline": "Нет интернета, сводка не отправлена. Повторите, когда связь появится.",
  "tg-busy": "Telegram просит подождать. Повторите через минуту.",
  "tg-unavailable": "Telegram сейчас не отвечает. Повторите позже или скопируйте сводку.",
  "tg-rejected": "Telegram не принял сообщение. Повторите позже или скопируйте сводку.",
  "report-sending": "Уже идёт отправка. Дождитесь её завершения.",
  "report-no-bot": "Бот не подключён. Вставьте токен из @BotFather.",
  "report-no-recipients": "Отметьте хотя бы одного получателя.",
  "report-chat-id": "ID чата — только цифры; у групп перед ними стоит минус.",
  "report-relay-url":
    "Укажите полную ссылку на функцию Яндекс Cloud вида https://functions.yandexcloud.net/...",
};
export function reportError(e: unknown, sending = true) {
  const code = e instanceof Error ? e.message : "";
  if (code === "tg-offline" && !sending)
    return "Нет интернета. Подключитесь к сети и повторите проверку бота.";
  if (code === "tg-network" && !sending)
    return "Не удалось получить ответ Telegram. Проверьте доступ к Telegram на этом устройстве и повторите проверку. Эта проверка не отправляет сводку.";
  if (code === "tg-conflict")
    return "Telegram не дал список чатов: бот используется другим подключением. Закройте поиск на другом устройстве и повторите.";
  return (
    TEXTS[code] ??
    "Не удалось подтвердить отправку. Проверьте Telegram перед повтором: сообщение могло уже прийти. Автоповтор остановлен."
  );
}
/** Save or clear the optional HTTPS relay URL used to reach Telegram without VPN. */
export function saveRelayUrl(input: string) {
  const current = reportSettings();
  const url = input.trim().replace(/\/+$/, "");
  if (!url) {
    const { relayUrl: _removed, ...rest } = current;
    storeReportSettings({ ...rest, error: "" });
    return;
  }
  if (!validRelayUrl(url)) throw new Error("report-relay-url");
  storeReportSettings({ ...current, relayUrl: url, error: "" });
}
/** Check identity and selected chats, never send money data or a test message. */
export async function checkRecipients() {
  const settings = reportSettings();
  if (!settings.token) throw new Error("report-no-bot");
  const bot = await botInfo(settings.token, settings.relayUrl);
  const targets = (settings.chats ?? []).filter((c) => c.on);
  for (const chat of targets) await chatInfo(settings.token, chat.id, settings.relayUrl);
  return { bot, count: targets.length };
}
export async function connectBot(input: string) {
  const token = tokenIn(input);
  const { sections, relayUrl } = reportSettings();
  const bot = await botInfo(token, relayUrl);
  storeReportSettings({
    ...(sections ? { sections } : {}),
    ...(relayUrl ? { relayUrl } : {}),
    token,
    bot,
    chats: [],
  });
}
/** Adds people who wrote to the bot; choices already made stay. Returns how many chats Telegram showed. */
export async function loadChats() {
  const settings = reportSettings();
  if (!settings.token) throw new Error("report-no-bot");
  const found = await findChats(settings.token, settings.relayUrl);
  const current = reportSettings();
  if (current.token !== settings.token) return 0;
  const known = current.chats ?? [];
  storeReportSettings({
    ...current,
    chats: [
      ...known.map((c) => ({ ...c, name: found.find((f) => f.id === c.id)?.name ?? c.name })),
      ...found.filter((f) => !known.some((c) => c.id === f.id)).map((f) => ({ ...f, on: false })),
    ],
    error: "",
  });
  return found.length;
}
/** Adds a recipient by chat number and turns it on; Telegram confirms the bot can write there. */
export async function addChat(input: string) {
  const settings = reportSettings();
  if (!settings.token) throw new Error("report-no-bot");
  const text = input.trim();
  const id = Number(text);
  if (!/^-?\d{1,16}$/.test(text) || !Number.isSafeInteger(id)) throw new Error("report-chat-id");
  const chat = await chatInfo(settings.token, id, settings.relayUrl);
  const current = reportSettings();
  if (current.token !== settings.token) return;
  storeReportSettings({
    ...current,
    chats: [...(current.chats ?? []).filter((c) => c.id !== id), { ...chat, on: true }],
    error: "",
  });
}
export function chooseRecipient(id: number, on: boolean) {
  const settings = reportSettings();
  const { testResult: _cleared, ...rest } = settings;
  storeReportSettings({
    ...rest,
    chats: (settings.chats ?? []).map((c) => (c.id === id ? { ...c, on } : c)),
  });
}
/** Local only: the token and recipients leave this device's storage; the display choices stay. */
export function disconnectBot() {
  const { sections, relayUrl } = reportSettings();
  storeReportSettings({
    ...(sections ? { sections } : {}),
    ...(relayUrl ? { relayUrl } : {}),
  });
}
let sending = false;
const TEST_TEXT = "Бережный бюджет: тестовое сообщение. Связь с этим чатом работает. Это не сводка; данные бюджета не отправлялись.";
/** Explicit test only; never reads the budget or changes daily delivery markers. */
export async function sendTestMessage() {
  const run = async () => {
    if (sending) throw new Error("report-sending");
    const settings = reportSettings();
    if (!settings.token) throw new Error("report-no-bot");
    const targets = (settings.chats ?? []).filter((c) => c.on);
    if (!targets.length) throw new Error("report-no-recipients");
    sending = true;
    try {
      const results: string[] = [];
      let success = 0;
      let uncertain = false;
      for (const chat of targets) {
        try {
          await sendMessage(
            settings.token,
            chat.id,
            TEST_TEXT,
            TEST_TEXT,
            location.origin,
            settings.relayUrl,
          );
          success++;
          results.push(`${chat.name}: Telegram подтвердил отправку теста.`);
        } catch (e) {
          uncertain ||= e instanceof TgError && e.code === "tg-network";
          results.push(`${chat.name}: ${reportError(e, true)}`);
        }
      }
      const result = {
        at: new Date().toISOString(), text: results.join(" "),
        ok: success === targets.length, uncertain,
      };
      if (reportSettings().token === settings.token)
        storeReportSettings({ ...reportSettings(), testResult: result });
      return result;
    } finally { sending = false; }
  };
  if (typeof navigator !== "undefined" && navigator.locks)
    return navigator.locks.request(KEY + "-send", { ifAvailable: true }, (lock) => {
      if (!lock) throw new Error("report-sending");
      return run();
    });
  return run();
}
/** Daily sends happen once: a day is marked before sending, so an unclear failure is never retried silently. */
export async function sendReport(daily = false) {
  if (typeof navigator !== "undefined" && navigator.locks) {
    return navigator.locks.request(KEY + "-send", { ifAvailable: true }, (lock) =>
      lock ? sendOnDevice(daily) : Promise.resolve(false),
    );
  }
  return sendOnDevice(daily);
}
async function sendOnDevice(daily: boolean) {
  if (sending) return false;
  // Another tab may have marked today already. Read inside the device lock before deciding.
  try {
    const stored = localStorage.getItem(KEY);
    if (stored) cached = JSON.parse(stored) as ReportSettings;
  } catch {
    return false;
  }
  const settings = reportSettings();
  const today = dayKey(new Date());
  const targets = (settings.chats ?? []).filter((c) => c.on);
  if (daily) {
    if (!settings.automatic || !settings.token || !targets.length) return false;
    if (settings.lastDay === today || settings.attemptedDay === today) return false;
  }
  const state = getState();
  if (
    state.demo ||
    (!state.balance &&
      !state.cash &&
      !state.txs.length &&
      !state.incomes.length &&
      !state.obligations.length)
  )
    return false;
  if (!settings.token) throw new Error("report-no-bot");
  if (!targets.length) throw new Error("report-no-recipients");
  if (typeof navigator !== "undefined" && navigator.onLine === false)
    throw new TgError("tg-offline");
  const { token } = settings;
  const sections = resolveSections(settings.sections);
  const report = makeBalanceReport(state, new Date(), sections.savings);
  const html = reportHtml(report, sections),
    plain = reportText(report, sections);
  sending = true;
  try {
    storeReportSettings({ ...settings, attemptedDay: today });
    const failed: { name: string; error: unknown }[] = [];
    for (const chat of targets) {
      try {
        await sendMessage(token, chat.id, html, plain, location.origin, settings.relayUrl);
      } catch (error) {
        failed.push({ name: chat.name, error });
      }
    }
    const current = reportSettings();
    if (current.token !== token) return false;
    const first = failed[0];
    const uncertainDelivery = failed.some(
      (f) => f.error instanceof TgError && f.error.code === "tg-network",
    );
    if (first && failed.length === targets.length) {
      storeReportSettings({ ...current, error: reportError(first.error), uncertainDelivery });
      throw first.error;
    }
    storeReportSettings({
      ...current,
      uncertainDelivery,
      lastDay: today,
      lastSent: new Date().toISOString(),
      error: failed.map((f) => `${f.name}: ${reportError(f.error)}`).join(" "),
    });
    return true;
  } finally {
    sending = false;
  }
}
let started = false;
export function startReports() {
  if (started) return;
  started = true;
  try {
    const current = reportSettings();
    storeReportSettings(current);
    localStorage.removeItem(LEGACY);
  } catch {
    // Storage may be unavailable; reports then simply stay off.
  }
  const run = () => {
    if (!document.hidden && navigator.onLine && reportSettings().automatic)
      void sendReport(true).catch(() => {});
  };
  window.addEventListener("focus", run);
  window.addEventListener("online", run);
  document.addEventListener("visibilitychange", run);
  // Catches midnight in an app left open; it never contacts Telegram unless a daily report is due.
  setInterval(run, 60000);
  run();
}
