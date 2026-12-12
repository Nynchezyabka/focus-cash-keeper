import {
  dayKey,
  getState,
  migrateState,
  replaceState,
  setState,
  subscribe,
  type State,
} from "@/lib/budget";
import { activeServer } from "@/lib/server";
import { open, pairKey, seal } from "@/lib/vault-crypto";

const STORAGE = "berezhny-backup-v1";
export interface BackupLink {
  code: string;
  rev: number;
  lastSaved?: string;
  lastDay?: string;
  fingerprint?: string;
  error?: string;
  paused?: boolean;
}
const listeners = new Set<() => void>();
let cached: BackupLink | null | undefined;
export function backupLink(): BackupLink | null {
  if (cached !== undefined) return cached;
  try {
    cached = JSON.parse(localStorage.getItem(STORAGE) ?? "null") as BackupLink | null;
  } catch {
    cached = null;
  }
  return cached ?? null;
}
function write(link: BackupLink | null) {
  if (link) localStorage.setItem(STORAGE, JSON.stringify(link));
  else localStorage.removeItem(STORAGE);
  cached = link;
  listeners.forEach((f) => f());
}
export function watchBackup(f: () => void) {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
}
export const normalizeBackupCode = (code: string) => code.toUpperCase().replace(/[\s-]/g, "");
export const formatBackupCode = (code: string) => code.match(/.{1,4}/g)?.join("-") ?? code;
export function newBackupCode() {
  const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (x) => alphabet[x % 32]).join("");
}
async function hash(s: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(bytes), (x) => x.toString(16).padStart(2, "0")).join("");
}
export async function backupCredentials(input: string) {
  const code = normalizeBackupCode(input);
  if (!/^[2-9A-HJ-NP-Z]{32}$/.test(code)) throw new Error("invalid-code");
  return {
    id: await hash("backup-id-v1:" + code),
    token: await hash("backup-token-v1:" + code),
    key: await pairKey("backup-encryption-v1:" + code),
  };
}
export function cleanBackup(s: State): State {
  return {
    ...s,
    ai: {
      ...s.ai,
      apiKey: "",
      advisorApiKey: "",
      ...(s.ai.connections
        ? { connections: s.ai.connections.map((c) => ({ ...c, apiKey: "" })) }
        : {}),
    },
  };
}
export function hasBackupData(s: State) {
  return (
    !s.demo &&
    (!!s.balance ||
      !!s.cash ||
      !!s.cushion ||
      !!s.txs.length ||
      !!s.incomes.length ||
      !!s.obligations.length ||
      !!s.goals?.length ||
      !!s.advisorAbout ||
      !!s.advisorChat?.length ||
      !!s.categories?.length)
  );
}
export function fileBackupDue(s: State, now = new Date()) {
  const previous = new Date(s.lastBackup ?? s.createdAt).getTime();
  return (
    hasBackupData(s) && (!Number.isFinite(previous) || now.getTime() - previous >= 7 * 86400000)
  );
}
export function exportBackup() {
  const s = cleanBackup(getState());
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(s, null, 2)], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = `berezhny-budget-${dayKey(new Date())}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  setState((x) => ({ ...x, lastBackup: new Date().toISOString() }));
}
async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const server = activeServer();
  if (!server) throw new Error("not-configured");
  const response = await fetch(`${server.url}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { apikey: server.key, "Content-Type": "application/json" },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error(await response.text());
  return (await response.json()) as T;
}
export function backupError(e: unknown) {
  const text = e instanceof Error ? e.message : String(e);
  if (text.includes("invalid-code")) return "Проверьте код: нужны все 32 символа.";
  if (text.includes("backup-conflict"))
    return "В сейфе есть более новая копия. Откройте восстановление и выберите её, либо создайте отдельный сейф.";
  if (text.includes("no-access")) return "Код не подошёл к этому сейфу.";
  if (text.includes("not-configured")) return "Хранилище не подключено.";
  if (text.includes("backup-full")) return "Хранилище заполнено. Сохраните файл.";
  if (/PGRST202|42883/.test(text))
    return "На выбранном хранилище не настроен сейф. Нужен backup-vault.sql.";
  if (text.includes("backup-missing"))
    return "Сейф не найден. Сохраните файл и создайте новый сейф.";
  return "Копия не сохранена. Проверьте сеть и повторите; бюджет остался на устройстве.";
}
let busy: Promise<void> | null = null;
export function saveBackup(): Promise<void> {
  if (busy) return busy;
  busy = save().finally(() => {
    busy = null;
  });
  return busy;
}
async function save() {
  const link = backupLink();
  const state = getState();
  if (!link || link.paused || !hasBackupData(state)) return;
  try {
    const snapshot = cleanBackup(state);
    const fingerprint = await hash(JSON.stringify(snapshot));
    const today = new Date().toISOString().slice(0, 10);
    if (fingerprint === link.fingerprint && today === link.lastDay) return;
    const { id, token, key } = await backupCredentials(link.code);
    const rev = await rpc<number>("backup_push", {
      p_id: id,
      p_token: token,
      p_blob: await seal(key, snapshot),
      p_rev: link.rev,
    });
    if (backupLink()?.code !== link.code) return;
    write({
      ...link,
      rev,
      lastSaved: new Date().toISOString(),
      lastDay: today,
      fingerprint,
      error: "",
      paused: false,
    });
  } catch (e) {
    if (backupLink()?.code !== link.code) return;
    const conflict = String(e).includes("backup-conflict");
    write({ ...link, error: backupError(e), paused: conflict });
  }
}
export async function enableBackup(code: string) {
  if (busy) await busy;
  await backupCredentials(code);
  write({ code: normalizeBackupCode(code), rev: 0 });
  await saveBackup();
}
export function disconnectBackup() {
  write(null);
}
export interface BackupCopy {
  savedAt: string;
  state: State;
}
export async function loadBackups(code: string): Promise<{ rev: number; copies: BackupCopy[] }> {
  const { id, token, key } = await backupCredentials(code);
  const result = await rpc<{ rev: number; copies: { blob: string; savedAt: string }[] } | null>(
    "backup_pull",
    { p_id: id, p_token: token },
  );
  if (!result) throw new Error("no-access");
  const copies: BackupCopy[] = [];
  for (const copy of result.copies) {
    const state = migrateState(await open<unknown>(key, copy.blob));
    if (
      !Array.isArray(state.txs) ||
      !Array.isArray(state.incomes) ||
      !Array.isArray(state.obligations) ||
      !Number.isFinite(state.balance) ||
      !Number.isFinite(state.cushion)
    )
      throw new Error("invalid-backup");
    copies.push({ savedAt: copy.savedAt, state });
  }
  return { rev: result.rev, copies };
}
export function restoreBackup(code: string, rev: number, copy: BackupCopy) {
  if (busy) throw new Error("backup-busy");
  const previous = getState();
  // Refuse replacement if we cannot retain the pre-restore state.
  localStorage.setItem("budget-backup-before-import", JSON.stringify(previous));
  replaceState({ ...copy.state, ai: previous.ai });
  write({ code: normalizeBackupCode(code), rev, lastSaved: copy.savedAt });
  void saveBackup();
}
let started = false;
export function startBackup() {
  if (started) return;
  started = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(() => void saveBackup(), 1500);
  };
  subscribe(schedule);
  window.addEventListener("online", schedule);
  window.addEventListener("focus", schedule);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) schedule();
  });
  setInterval(schedule, 60000);
  schedule();
}
