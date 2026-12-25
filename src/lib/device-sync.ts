import { useSyncExternalStore } from "react";
import { getState, replaceState, subscribe, type State } from "@/lib/budget";
import { activeServer } from "@/lib/server";
import {
  importKey,
  newToken,
  newVaultKey,
  open,
  pairHash,
  pairKey,
  seal,
} from "@/lib/vault-crypto";

// Sync between one person's own devices. The budget is encrypted on the device; the database stores only the sealed blob.
export interface Link {
  id: string;
  token: string;
  key: string;
  rev: number;
  dirty: boolean;
  dirtyAt?: number;
  lastSync?: string;
  lastError?: string | undefined;
  lastErrorAt?: string | undefined;
  noAccess?: boolean;
  /** fingerprint of this device's budget at the last successful sync: tells real edits from a stale flag */
  base?: string;
  /** rev of the copy in the vault seen at the last sync; revs are millisecond timestamps */
  remoteAt?: number;
  /** rev of this device's own last push */
  pushedRev?: number;
  /** both sides changed: sync waits for the person to choose */
  conflict?: SyncConflict | undefined;
}
export interface BudgetSummary {
  txs: number;
  last?: string;
  money: number;
}
export interface SyncConflict {
  local: BudgetSummary;
  remote: BudgetSummary;
  remoteAt: number;
}
export const CONFLICT_TEXT = "Бюджеты на устройствах различаются — выберите, какой оставить";

/** Human-readable reason for a failed sync/pairing step. */
export function syncErrorText(e: unknown): string {
  const m = String(e instanceof Error ? e.message : e);
  if (m.includes("future-schema"))
    return "Эта копия сделана более новой версией приложения. Обновите приложение";
  if (m.includes("not-configured")) return "Сервер не подключён";
  if (m.includes("snapshot-failed")) return "Не удалось сохранить копию перед заменой. Освободите место на устройстве — бюджет не заменён";
  if (m.includes("vaults-full") || m.includes("pairings-full"))
    return "Сервер синхронизации переполнен — попробуйте позже или подключите свой сервер";
  if (m.includes("too-big"))
    return "Данных слишком много для синхронизации (больше 3 МБ) — сделайте экспорт в файл и перенесите его вручную";
  if (m.includes("no-access")) return "Нет доступа к хранилищу — подключите устройство заново";
  if (m.includes("vault-missing")) return "Бюджет с телефона ещё не пришёл";
  if (/PGRST202|42883|could not find the function|404/i.test(m))
    return "На сервере не настроена синхронизация (нужно выполнить device-sync.sql)";
  if (/rpc (401|403)/.test(m)) return "Сервер отказал в доступе";
  if (/rpc 5\d\d/.test(m)) return "Сервер временно недоступен";
  if (/failed to fetch|networkerror|load failed|offline/i.test(m))
    return "Нет связи с сервером синхронизации";
  return "Не удалось сверить: " + m.slice(0, 120);
}
const KEY = "berezhny-device-sync";
let cur: Link | null | undefined;
const ls = new Set<() => void>();
export function getLink(): Link | null {
  if (cur !== undefined) return cur;
  try {
    cur = JSON.parse(localStorage.getItem(KEY) ?? "null");
  } catch {
    cur = null;
  }
  return cur ?? null;
}
function setLink(l: Link | null) {
  cur = l;
  if (l) localStorage.setItem(KEY, JSON.stringify(l));
  else localStorage.removeItem(KEY);
  ls.forEach((f) => f());
}
const patch = (p: Partial<Link>) => {
  const l = getLink();
  if (l) setLink({ ...l, ...p });
};
export const useLink = () =>
  useSyncExternalStore(
    (f) => {
      ls.add(f);
      return () => ls.delete(f);
    },
    () => getLink(),
    () => null,
  );

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const sv = activeServer();
  if (!sv) throw new Error("not-configured");
  let r: Response, t: string;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 45000);
  try {
    r = await fetch(`${sv.url}/rest/v1/rpc/${fn}`, {
      method: "POST",
      headers: { apikey: sv.key, "Content-Type": "application/json" },
      body: JSON.stringify(args),
      signal: ctl.signal,
    });
    // a connection cut while the body arrives is the same "no connection" for the person
    t = await r.text();
  } catch {
    throw new Error("offline");
  } finally {
    clearTimeout(timer);
  }
  if (!r.ok) throw new Error(`rpc ${r.status}: ${t}`);
  return (t ? JSON.parse(t) : null) as T;
}

/** AI keys stay on each device, like in the backup file */
const outgoing = (s: State) => ({
  ...s,
  ai: {
    ...s.ai,
    apiKey: "",
    advisorApiKey: "",
    connections: s.ai.connections?.map((c) => ({ ...c, apiKey: "" })),
  },
});
/** a budget with no operations and no money — what a wiped browser starts with */
export function isEmptyBudget(s: Partial<State> | null | undefined): boolean {
  if (!s) return true;
  const n = (v: unknown) => (typeof v === "number" ? v : 0);
  return (
    (s.txs?.length ?? 0) === 0 &&
    n(s.balance) === 0 &&
    n(s.cash) === 0 &&
    n(s.cushion) === 0 &&
    (s.goals?.length ?? 0) === 0
  );
}
/** fields the app rewrites by itself or keeps per device: they never count as the person's edit */
const AUTO_FIELDS = ["carryLog", "lastBackup", "overspendHandled"];
const DEVICE_AI_FIELDS = ["apiKey", "advisorApiKey", "connections", "connId", "advisorConnId"];
function canon(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canon);
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>,
      r: Record<string, unknown> = {};
    for (const k of Object.keys(o).sort()) if (o[k] !== undefined) r[k] = canon(o[k]);
    return r;
  }
  return v;
}
/** the same budget gives the same fingerprint on every device, whatever the key order */
export async function budgetFingerprint(s: Partial<State>): Promise<string> {
  const o: Record<string, unknown> = { ...s };
  for (const k of AUTO_FIELDS) delete o[k];
  const ai: Record<string, unknown> = { ...(s.ai as Record<string, unknown> | undefined) };
  for (const k of DEVICE_AI_FIELDS) delete ai[k];
  o["ai"] = ai;
  const bytes = new TextEncoder().encode(JSON.stringify(canon(o)));
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}
export function budgetSummary(s: Partial<State>): BudgetSummary {
  const n = (v: unknown) => (typeof v === "number" ? v : 0);
  let last = "";
  for (const t of s.txs ?? []) if (typeof t.date === "string" && t.date > last) last = t.date;
  return { txs: s.txs?.length ?? 0, money: n(s.balance) + n(s.cash), ...(last ? { last } : {}) };
}
export type SyncAction = "pull" | "push" | "idle" | "conflict";
/**
 * What sync does with the copy in the vault. An empty budget never replaces a filled one,
 * and when both sides were edited nothing is replaced until the person chooses.
 */
export function syncDecision(p: {
  localEmpty: boolean;
  /** null: the vault holds nothing yet */
  remoteEmpty: boolean | null;
  remoteNewer: boolean;
  localChanged: boolean;
  /** both budgets are the same */
  same: boolean;
  /** the vault copy is newer but its budget is the one this device last synced */
  remoteSameAsBase: boolean;
  force?: "push" | "pull" | undefined;
}): SyncAction {
  if (p.remoteEmpty === null) return "push";
  if (p.localEmpty && !p.remoteEmpty) return "pull";
  if (!p.localEmpty && p.remoteEmpty) return "push";
  if (p.force) return p.force;
  if (p.same) return "idle";
  if (!p.remoteNewer) return p.localChanged ? "push" : "idle";
  if (!p.localChanged) return "pull";
  return p.remoteSameAsBase ? "push" : "conflict";
}
export const SNAPSHOT_KEY = "berezhny-budget-before-sync";
let applying = false;
function applyRemote(remote: State) {
  const s = getState();
  if (!isEmptyBudget(s)) {
    try {
      localStorage.setItem(
        SNAPSHOT_KEY,
        JSON.stringify({ at: new Date().toISOString(), state: s }),
      );
    } catch {
      throw new Error("snapshot-failed");
    }
  }
  applying = true;
  try {
    replaceState({
      ...remote,
      ai: {
        ...remote.ai,
        apiKey: s.ai.apiKey,
        advisorApiKey: (s.ai as { advisorApiKey?: string }).advisorApiKey ?? "",
        connections: s.ai.connections,
        connId: s.ai.connId,
        advisorConnId: s.ai.advisorConnId,
      } as State["ai"],
    });
  } finally {
    applying = false;
  }
}

// ---------- pairing ----------
/** phone: answers the code shown on the other device and starts syncing */
export async function answerPairing(code: string) {
  // Pairing gets its own vault: never overwrite the old shared copy before the receiver chooses.
  const link: Link = {
    id: crypto.randomUUID(),
    token: newToken(),
    key: newVaultKey(),
    rev: 0,
    dirty: true,
  };
  const blob = await seal(await pairKey(code), { id: link.id, token: link.token, key: link.key });
  setLink({ ...link, dirty: true, dirtyAt: Date.now() });
  // the budget must be in the vault before the computer learns the credentials
  await waitIdle();
  const r = await syncDevices(true);
  if (!r.ok) throw new Error(r.error);
  await rpc("device_pair_answer", { p_hash: await pairHash(code), p_blob: blob });
}
export type PairStage = "waiting" | "receiving" | "done";
/** computer: waits for the phone, then downloads its budget. Never pushes its own data while pairing. */
export async function pollPairing(
  code: string,
  onStage?: (s: PairStage) => void,
  tries = 10,
  delay = 1500,
): Promise<boolean> {
  const blob = await rpc<string | null>("device_pair_poll", { p_hash: await pairHash(code) });
  if (!blob) return false;
  onStage?.("receiving");
  const creds = await open<{ id: string; token: string; key: string }>(await pairKey(code), blob);
  const key = await importKey(creds.key);
  for (let i = 0; i < tries; i++) {
    const remote = await rpc<{ blob: string; rev: number } | null>("device_vault_pull", {
      p_id: creds.id,
      p_token: creds.token,
    });
    if (remote) {
      const incoming = await open<State>(key, remote.blob);
      const mine = getState();
      if (isEmptyBudget(incoming) && !isEmptyBudget(mine)) {
        // the other device is empty: keep this budget and send it there instead
        setLink({ ...creds, rev: remote.rev, dirty: true, dirtyAt: Date.now() });
        await syncDevices(true);
        onStage?.("done");
        return true;
      }
      const same = (await budgetFingerprint(mine)) === (await budgetFingerprint(incoming));
      if (!isEmptyBudget(mine) && !same) {
        // two different filled budgets: link the devices, replace nothing, let the person choose
        setLink({ ...creds, rev: 0, dirty: true, dirtyAt: Date.now() });
        await syncDevices();
        onStage?.("done");
        return true;
      }
      if (!same) applyRemote(incoming);
      setLink({
        ...creds,
        rev: remote.rev,
        remoteAt: remote.rev,
        dirty: false,
        base: await budgetFingerprint(getState()),
        lastSync: new Date().toISOString(),
      });
      onStage?.("done");
      return true;
    }
    await new Promise((r) => setTimeout(r, delay));
  }
  throw new Error("vault-missing");
}
export async function unlink(wipeCloud: boolean) {
  const l = getLink();
  if (!l) return;
  if (wipeCloud) await rpc("device_vault_delete", { p_id: l.id, p_token: l.token });
  setLink(null);
}

// ---------- sync ----------
let busy = false;
async function waitIdle() {
  for (let i = 0; i < 50 && busy; i++) await new Promise((r) => setTimeout(r, 200));
}
export type SyncResult = { ok: true } | { ok: false; error: string; conflict?: true };
/** force: true or "push" keeps this device's budget, "pull" takes the copy from the vault */
export async function syncDevices(force: boolean | "push" | "pull" = false): Promise<SyncResult> {
  let l = getLink();
  if (!l) return { ok: false, error: "Устройство не подключено" };
  // navigator.onLine is not trusted: it sticks to "offline" in installed apps, so always try
  if (busy) {
    await waitIdle();
    if (busy) return { ok: false, error: "Сверка уже идёт" };
  }
  l = getLink();
  if (!l) return { ok: false, error: "Устройство не подключено" };
  busy = true;
  try {
    const key = await importKey(l.key);
    const remote = await rpc<{ blob: string; rev: number } | null>("device_vault_pull", {
      p_id: l.id,
      p_token: l.token,
    });
    const remoteState = remote ? await open<State>(key, remote.blob) : null;
    const local = getState();
    const lf = await budgetFingerprint(local);
    const rf = remoteState ? await budgetFingerprint(remoteState) : null;
    const remoteNewer = !!remote && remote.rev > l.rev;
    const action = syncDecision({
      localEmpty: isEmptyBudget(local),
      remoteEmpty: remoteState ? isEmptyBudget(remoteState) : null,
      remoteNewer,
      // links made before fingerprints existed fall back to the edit flag
      localChanged: l.base ? lf !== l.base : l.dirty,
      same: rf === lf,
      remoteSameAsBase: !!l.base && rf === l.base,
      force: force === true ? "push" : force || undefined,
    });
    const done = { lastSync: new Date().toISOString(), lastError: undefined, noAccess: false };
    if (action === "conflict") {
      patch({
        lastError: undefined,
        noAccess: false,
        remoteAt: remote!.rev,
        conflict: {
          local: budgetSummary(local),
          remote: budgetSummary(remoteState!),
          remoteAt: remote!.rev,
        },
      });
      return { ok: false, error: CONFLICT_TEXT, conflict: true };
    }
    if (action === "pull") {
      if (getState() !== local) return { ok: false, error: "Бюджет изменился во время сверки — нажмите ещё раз" };
      applyRemote(remoteState!);
      patch({
        ...done,
        rev: remote!.rev,
        remoteAt: remote!.rev,
        dirty: false,
        base: await budgetFingerprint(getState()),
        conflict: undefined,
      });
      return { ok: true };
    }
    if (action === "push") {
      const rev = Math.max(Date.now(), (remote?.rev ?? 0) + 1);
      await rpc("device_vault_push", {
        p_id: l.id,
        p_token: l.token,
        p_blob: await seal(key, outgoing(local)),
        p_rev: rev,
      });
      // an edit made while the copy was on its way stays marked and goes with the next sync
      patch({
        ...done,
        rev,
        remoteAt: rev,
        pushedRev: rev,
        dirty: getState() !== local,
        base: lf,
        conflict: undefined,
      });
      return { ok: true };
    }
    patch({
      ...done,
      rev: remoteNewer ? remote!.rev : l.rev,
      ...(remote ? { remoteAt: remote.rev } : {}),
      dirty: getState() !== local,
      base: lf,
      conflict: undefined,
    });
    return { ok: true };
  } catch (e) {
    const error = syncErrorText(e);
    // never unlink silently: keep the link and show the reason
    patch({
      lastError: error,
      lastErrorAt: new Date().toISOString(),
      noAccess: String(e).includes("no-access"),
    });
    return { ok: false, error };
  } finally {
    busy = false;
  }
}
/** the person's answer when both devices hold different budgets */
export const resolveConflict = (keep: "local" | "remote") =>
  syncDevices(keep === "local" ? "push" : "pull");

let started = false;
let pairing = false;
export const setPairing = (v: boolean) => {
  pairing = v;
};
export function startDeviceSync() {
  if (started || typeof window === "undefined") return;
  started = true;
  let t: ReturnType<typeof setTimeout> | undefined;
  subscribe(() => {
    if (applying || !getLink() || pairing) return;
    patch({ dirty: true, dirtyAt: Date.now() });
    clearTimeout(t);
    t = setTimeout(() => void syncDevices(), 1500);
  });
  window.addEventListener("online", () => void syncDevices());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void syncDevices();
  });
  setInterval(() => {
    if (document.visibilityState === "visible") void syncDevices();
  }, 30000);
  void syncDevices();
}

/** the copy saved before the last update from another device, if any */
export function beforeSyncSnapshot(): { at: string; state: State } | null {
  try {
    const v = JSON.parse(localStorage.getItem(SNAPSHOT_KEY) ?? "null");
    return v && v.at && v.state ? v : null;
  } catch {
    return null;
  }
}
/** put the pre-sync copy back; keeps this device's AI keys */
export function restoreBeforeSync(): boolean {
  const snap = beforeSyncSnapshot();
  if (!snap) return false;
  const cur = getState();
  replaceState({ ...snap.state, ai: { ...snap.state.ai, apiKey: cur.ai.apiKey, advisorApiKey: (cur.ai as { advisorApiKey?: string }).advisorApiKey ?? "" } as State["ai"] });
  return true;
}
