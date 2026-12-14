import { dayKey, getState } from "@/lib/budget";
import { makeBalanceReport, type BalanceReport } from "@/lib/report";
import { ownServer } from "@/lib/server";
import { REPORT_SERVICE_ORIGIN } from "@/lib/report-config";

const KEY = "berezhny-reports-v1";
export interface ReportSettings {
  token?: string;
  url?: string;
  linked?: boolean;
  automatic?: boolean;
  savings?: boolean;
  lastSent?: string;
  lastDay?: string;
  attemptedDay?: string;
  error?: string;
}
let cached: ReportSettings | undefined;
const listeners = new Set<() => void>();
const EMPTY: ReportSettings = {};
export function reportSettings() {
  if (cached) return cached;
  try {
    cached = JSON.parse(localStorage.getItem(KEY) ?? "{}") as ReportSettings;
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
function randomToken(bytes: number) {
  return Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("");
}
export interface ReportResponse {
  ok: boolean;
  linked?: boolean;
  url?: string;
  duplicate?: boolean;
  lastSent?: string | null;
  error?: string;
}
function endpoint() {
  // Static hosting stays usable: only optional report delivery goes to the author's report service.
  // Never send a budget to that service after the person detached to their own database.
  if (ownServer()) throw new Error("report-own-server");
  const origin = import.meta.env.DEV ? location.origin : REPORT_SERVICE_ORIGIN;
  return origin + "/api/public/reports";
}
export async function reportCall(body: object): Promise<ReportResponse> {
  const response = await fetch(endpoint(), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(25000),
  });
  const data = (await response.json()) as ReportResponse;
  if (!response.ok || !data.ok) throw new Error(data.error ?? "report-failed");
  return data;
}
export function reportError(e: unknown) {
  const message = e instanceof Error ? e.message : String(e);
  const known: Record<string, string> = {
    "telegram-not-configured":
      "Бот ещё не подключён к этому приложению. Автору нужно завершить подключение Telegram и опубликовать обновление.",
    "telegram-busy": "Telegram просит подождать. Повторите отправку позже вручную.",
    "telegram-blocked":
      "Получатель заблокировал бота. Разблокируйте его в Telegram и попробуйте снова.",
    "telegram-rejected":
      "Telegram не принял сообщение. Проверьте подключение получателя и попробуйте позже.",
    "report-not-linked": "Получатель не подключён или отправил /stop. Подключите Telegram заново.",
    "report-own-server":
      "Отправка через авторский сервер отключена: вы выбрали собственное хранилище. Сводку можно скопировать.",
    "report-storage-full": "Сервис подключений заполнен. Сводку пока можно скопировать.",
    "report-storage-unavailable":
      "Сервис отправки недоступен. Сводку можно скопировать и отправить самостоятельно.",
  };
  return (
    known[message] ??
    "Не удалось подтвердить отправку. Проверьте Telegram перед повтором: сообщение могло уже прийти. Автоповтор остановлен."
  );
}
export async function pairReports() {
  const token = randomToken(32),
    pairToken = randomToken(24);
  const result = await reportCall({ action: "pair", token, pairToken });
  storeReportSettings({
    ...reportSettings(),
    token,
    url: result.url ?? "",
    linked: false,
    automatic: false,
    error: "",
  });
}
export async function checkReportLink() {
  const settings = reportSettings();
  if (!settings.token) return false;
  const result = await reportCall({ action: "status", token: settings.token });
  storeReportSettings({
    ...settings,
    linked: !!result.linked,
    ...(result.lastSent ? { lastSent: result.lastSent } : {}),
    error: "",
  });
  return !!result.linked;
}
export async function disconnectReports() {
  const settings = reportSettings();
  if (settings.token) await reportCall({ action: "disconnect", token: settings.token });
  storeReportSettings({ savings: !!settings.savings });
}
let sending = false;
/** Successful daily sends are claimed on the server as well as locally. No endless retries. */
export async function sendReport(daily = false, report?: BalanceReport) {
  if (sending) return false;
  const settings = reportSettings();
  const today = dayKey(new Date());
  if (!settings.token || !settings.linked) throw new Error("report-not-linked");
  if (
    daily &&
    (!settings.automatic || settings.lastDay === today || settings.attemptedDay === today)
  )
    return false;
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
  sending = true;
  try {
    // A manual timeout must not be followed by an automatic retry either.
    storeReportSettings({ ...settings, attemptedDay: today });
    const result = await reportCall({
      action: "send",
      token: settings.token,
      daily,
      day: today,
      report: report ?? makeBalanceReport(state, new Date(), !!settings.savings),
    });
    const current = reportSettings();
    if (current.token === settings.token)
      storeReportSettings({
        ...current,
        lastDay: today,
        ...(result.lastSent ? { lastSent: result.lastSent } : {}),
        error: "",
      });
    return !result.duplicate;
  } catch (e) {
    const current = reportSettings();
    if (current.token === settings.token)
      storeReportSettings({ ...current, error: reportError(e) });
    throw e;
  } finally {
    sending = false;
  }
}
let started = false;
export function startReports() {
  if (started) return;
  started = true;
  const run = () => {
    if (!document.hidden && navigator.onLine && reportSettings().automatic)
      void sendReport(true).catch(() => {});
  };
  window.addEventListener("focus", run);
  window.addEventListener("online", run);
  document.addEventListener("visibilitychange", run);
  setInterval(run, 60000);
  run();
}
