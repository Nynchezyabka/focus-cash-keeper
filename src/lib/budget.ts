import { useSyncExternalStore } from "react";
import { customColor } from "./colors";
import type { DebtFee } from "./debt-fee";
import { shadowSave } from "@/lib/shadow-store";
import { paymentObligations, type ScheduleRow } from "./loan-schedule";

export type Group = "must" | "safe" | "life";
export type TxKind = "expense" | "income" | "adjust" | "cushion" | "savings" | "goal" | "transfer"; // transfer = card ↔ cash, total unchanged

export interface Tx {
  id: string;
  kind: TxKind;
  amount: number; // always positive; sign derived from kind (adjust may be +/-)
  category: string;
  note?: string;
  date: string; // ISO
  obligationId?: string;
  excludeFromRate?: boolean; // explicit one-off purchase: excluded only from usual spending rate
  closesObligation?: boolean; // final settlement of this occurrence, even below the estimate
  incomeId?: string; // planned receipt; absent means a one-off addition
  period?: string; // "YYYY-MM" for obligation payments
  method?: Method; // where the money moved; default card
  orig?: { amount: number; currency: string; rate: number }; // spent in another currency; amount is in rubles
  family?: boolean; // transfer inside the family: moves money, not counted in family totals
  goal?: string; // savings goal this money belongs to (kind "goal" = move inside savings, nothing else changes)
}
/** a savings goal is only a label on part of the savings: no separate account */
export interface Goal {
  id: string;
  name: string;
  target: number;
  icon?: string | undefined;
  color?: string | undefined;
  date?: string | undefined;
  done?: { at: string; price: number; by?: string } | undefined;
  family?: boolean;
  updatedAt?: string;
  deleted?: boolean | undefined;
  settled?: "spent" | "kept";
}
export type Method = "card" | "cash";
/** day = regular monthly date; once = one-off date (YYYY-MM-DD); nextOn = moved date of the nearest occurrence */
export interface Obligation {
  id: string;
  name: string;
  amount: number;
  day: number;
  category: string;
  debtFee?: DebtFee;
  schedule?: ScheduleRow[];
  once?: string;
  /** One-off debt without an agreed repayment date; never reserve or forecast it. */
  noDate?: boolean;
  nextOn?: string | undefined;
  method?: Method;
  from?: string;
  loanTx?: string;
  goal?: string | undefined;
}
export interface Income {
  id: string;
  name: string;
  amount: number;
  day: number;
  method?: Method;
  nextOn?: string | undefined;
  period?: "monthly" | "biweekly";
  once?: string | undefined /* YYYY-MM-DD: one-off income */;
  skip?: string | undefined /* "YYYY-MM": not counted this month */;
  start?: string | undefined /* YYYY-MM-DD: regular income begins */;
  end?: string | undefined; /* YYYY-MM-DD: last possible date */
}
/** A user-defined AI service: any Base URL speaking OpenAI-compatible or Anthropic Messages API. Key stays on this device. */
export interface AiConn {
  id: string;
  name: string;
  baseUrl: string;
  format: "openai" | "anthropic";
  apiKey: string;
  model: string;
}
export interface AiSettings {
  provider: "none" | "openai" | "openrouter" | "anthropic";
  apiKey: string;
  model: string;
  advisorModel?: string;
  advisorApiKey?: string;
  /** Optional own server address overriding the detected service. */
  baseUrl?: string;
  advisorBaseUrl?: string;
  /** Own Anthropic-format server accepts prompt cache marks. */
  cacheOk?: boolean;
  /** User chose a separate advisor key. */
  advisorSeparate?: boolean;
  mode?: "auto" | "always";
  connections?: AiConn[];
  connId?: string | undefined;
  advisorConnId?: string | undefined;
}

export interface State {
  version: 1;
  balance: number; // card
  cash?: number;
  cushion: number; // savings total
  cushionCash?: number; // part of savings kept in cash
  txs: Tx[];
  obligations: Obligation[];
  incomes: Income[];
  incomeAck: Record<string, string>; // incomeId -> last handled occurrence (YYYY-MM-DD)
  nextIncomeOverride?: string | undefined; // YYYY-MM-DD
  overspendHandled?: string; // date key
  minDaily?: number | undefined; // protected minimum for life per day
  comfortDaily?: number | undefined; // calm daily cap: money above it goes to «Отложено» instead of today
  dailyCarry?: boolean; // unspent daily money moves to the next day whole; overspend still spreads
  carryLog?: { day: string; norm: number; carry: number } | undefined; // today's base norm and carried money
  ai: AiSettings;
  categories?: Category[];
  groupAppearance?: Partial<Record<Group, { color?: string; shades: boolean }>>;
  advisorAbout?: string;
  goals?: Goal[];
  advisorNoFamily?: boolean; // do not send family numbers to the AI
  lastBackup?: string; // ISO of the last export
  advisorLoans?: string;
  advisorTone?: "calm" | "direct" | "shake";
  advisorName?: string;
  advisorChat?: { role: "user" | "assistant"; content: string; [k: string]: unknown }[]; // synced conversation
  advisorMemory?: string[]; // short stable preferences the person approved
  advisorInitiative?: boolean; // false = Помощник не пишет первым
  demo?: boolean | undefined; // example data from «Посмотреть на примере»
  createdAt: string;
}

export interface Category {
  id: string;
  name: string;
  group: Group;
  icon: string;
  keys: string[];
  color?: string | undefined;
}
export const COLORS = [
  "#7fb89a",
  "#e0a96d",
  "#6fa8dc",
  "#b49ad9",
  "#e48aa6",
  "#e07a5f",
  "#d4c46a",
  "#5fb7c4",
  "#8d8fd9",
  "#9cc56f",
  "#c79a7a",
  "#9aa5b1",
];
export const DEFAULT_CATEGORIES: Category[] = [
  {
    id: "food",
    name: "Еда",
    group: "life",
    icon: "ShoppingBasket",
    keys: [
      "продукт",
      "магазин",
      "еда",
      "пятёроч",
      "пятероч",
      "перекрест",
      "лента",
      "вкусвилл",
      "хлеб",
      "молоко",
    ],
  },
  {
    id: "cafe",
    name: "Кафе и кофе",
    group: "life",
    icon: "Coffee",
    keys: [
      "кофе",
      "кафе",
      "круассан",
      "обед",
      "ресторан",
      "бар",
      "пицц",
      "шаурм",
      "доставк",
      "бистро",
      "bistro",
      "фастфуд",
    ],
  },
  {
    id: "taxi",
    name: "Транспорт",
    group: "life",
    icon: "Car",
    keys: ["такси", "taxi", "метро", "автобус", "бензин", "проезд", "каршер"],
  },
  {
    id: "shop",
    name: "Покупки",
    group: "life",
    icon: "ShoppingBag",
    keys: ["одежд", "озон", "ozon", "wb", "вайлдб", "покуп", "обув"],
  },
  {
    id: "fun",
    name: "Хобби и радости",
    group: "life",
    icon: "Sparkles",
    keys: [
      "кино",
      "книг",
      "игр",
      "хобби",
      "подарок",
      "цвет",
      "концерт",
      "ферм",
      "зоопарк",
      "парк",
      "музей",
      "выставк",
    ],
  },
  {
    id: "home",
    name: "ЖКУ и аренда",
    group: "must",
    icon: "House",
    keys: ["жку", "аренд", "квартплат", "свет", "газ"],
  },
  {
    id: "phone",
    name: "Связь и подписки",
    group: "must",
    icon: "Smartphone",
    keys: ["связь", "телефон", "интернет", "подписк"],
  },
  {
    id: "loan",
    name: "Кредиты и рассрочки",
    group: "must",
    icon: "Landmark",
    keys: ["кредит", "рассроч", "долг", "долями", "сплит"],
  },
  {
    id: "kids",
    name: "Сад и школа",
    group: "must",
    icon: "School",
    keys: ["сад", "школ", "кружок", "госуслуг", "gosuslugi"],
  },
  {
    id: "savings",
    name: "Накопления",
    group: "safe",
    icon: "PiggyBank",
    keys: ["накоп", "копилк", "вклад"],
  },
  {
    id: "unexpected",
    name: "Непредвиденное",
    group: "safe",
    icon: "Umbrella",
    keys: ["штраф", "сломал", "срочн"],
  },
  // Ниже «Накоплений» и «Непредвиденного», чтобы их оттенки не сдвинулись.
  {
    id: "health",
    name: "Лекарства и лечение",
    group: "safe",
    icon: "Pill",
    keys: ["аптек", "лекарств", "врач", "анализ"],
  },
  {
    id: "household",
    name: "Дом и быт",
    group: "safe",
    icon: "Wrench",
    keys: ["ремонт", "хозтовар", "бытов", "стройматериал", "леруа", "мебель"],
  },
];
export const GROUPS: Record<Group, string> = {
  must: "Обязательное",
  safe: "Безопасность",
  life: "Жизнь и радости",
};
/** Смысл кучек: покупку относят по цели, а не по названию товара. */
export const GROUP_HINTS: Record<Group, string> = {
  must: "Счета и долги с жёстким сроком: жильё, связь, кредиты, налоги.",
  safe: "Тылы, ресурс и здоровье: лечение, ремонт, запасы впрок, непредвиденное.",
  life: "Силы и радость сегодня: еда, кафе, транспорт, дети, питомцы, хобби.",
};
export const cats = (s: State = getState()): Category[] => s.categories ?? DEFAULT_CATEGORIES;
const FALLBACK: Category = { id: "other", name: "Другое", group: "life", icon: "Circle", keys: [] };
export const cat = (id: string) => cats().find((c) => c.id === id) ?? FALLBACK;
/** Each group has its own family of shades; categories get a shade by their position inside the group. */
export const GROUP_SHADES: Record<Group, string[]> = {
  must: Array.from({ length: 6 }, (_, i) => `var(--group-must-${i})`),
  safe: Array.from({ length: 5 }, (_, i) => `var(--group-safe-${i})`),
  life: Array.from({ length: 6 }, (_, i) => `var(--group-life-${i})`),
};
export const groupColor = (g: Group, s: State = getState()) =>
  customColor(s.groupAppearance?.[g]?.color) ?? GROUP_SHADES[g][0] ?? "var(--primary)";
export const catColor = (c: Category, s: State = getState()) => {
  const appearance = s.groupAppearance?.[c.group];
  const chosen = customColor(c.color);
  if (chosen && !appearance?.shades) return chosen;
  const shades = GROUP_SHADES[c.group];
  const defaults = DEFAULT_CATEGORIES.filter((x) => x.group === c.group);
  const index = defaults.findIndex((x) => x.id === c.id);
  const hash = Array.from(c.id).reduce((a, ch) => a + ch.charCodeAt(0), 0);
  const base = customColor(appearance?.color);
  if (appearance?.shades && base)
    return `color-mix(in oklch, ${base} var(--category-shade-${(index >= 0 ? index : hash) % 6}), var(--category-shade-base))`;
  if (base) return base;
  return shades[(index >= 0 ? index : hash) % shades.length] ?? "var(--primary)";
};
export function saveCategories(list: Category[]) {
  setState((s) => ({ ...s, categories: list }));
}

const KEY = "berezhny-budget-v1";
const initial = (): State => ({
  version: 1,
  balance: 0,
  cushion: 0,
  txs: [],
  obligations: [],
  incomes: [],
  incomeAck: {},
  ai: { provider: "none", apiKey: "", model: "" },
  createdAt: new Date().toISOString(),
});

export const FUTURE_SCHEMA_ERROR = "future-schema";
/** Bring a stored/imported/synced budget to the schema this app understands. */
export function migrateState(data: unknown): State {
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("invalid-state");
  const source = data as Partial<State>;
  const version = source.version ?? 1;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1)
    throw new Error("invalid-state");
  if (version > 1) throw new Error(FUTURE_SCHEMA_ERROR);
  return { ...initial(), ...source, version: 1 };
}

let state: State | null = null;
let futureRaw: string | null = null;
const listeners = new Set<() => void>();
function load(): State {
  if (state) return state;
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {
    /* storage unavailable */
  }
  try {
    state = raw ? migrateState(JSON.parse(raw)) : initial();
  } catch (e) {
    if (e instanceof Error && e.message === FUTURE_SCHEMA_ERROR) {
      // A newer app may understand fields this version would destroy. Keep its data untouched.
      futureRaw = raw;
      saveBlocked = true;
    } else {
      // never silently overwrite unreadable data: keep the original text aside for recovery
      try {
        localStorage.setItem(
          `${CORRUPT_PREFIX}${new Date().toISOString().replace(/[:.]/g, "-")}`,
          raw ?? "",
        );
      } catch {
        saveBlocked = true;
      }
    }
    state = initial();
  }
  return state!;
}
const CORRUPT_PREFIX = "berezhny-budget-corrupt-";
const corruptKeys = () => {
  const out: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k?.startsWith(CORRUPT_PREFIX)) out.push(k);
  }
  return out.sort();
};
/** set when the damaged original could not be kept aside — then nothing overwrites it */
let saveBlocked = false;
/** text of the budget that could not be read at launch, or null */
export function unreadableBackup(): string | null {
  if (futureRaw !== null) return futureRaw;
  try {
    const k = corruptKeys().at(-1);
    return k ? localStorage.getItem(k) : null;
  } catch {
    return null;
  }
}
export const newerBackup = () => futureRaw !== null;
export function dismissUnreadableBackup() {
  try {
    corruptKeys().forEach((k) => localStorage.removeItem(k));
  } catch {
    /* ignore */
  }
}
export function getState() {
  return load();
}
/** test hook: forget the in-memory copy so the next read goes to storage */
export function resetLoadedState() {
  state = null;
  futureRaw = null;
  saveBlocked = false;
}
export function setState(fn: (s: State) => State) {
  state = fn(load());
  try {
    if (saveBlocked) throw new Error("blocked");
    const json = JSON.stringify(state);
    localStorage.setItem(KEY, json);
    shadowSave(json);
  } catch {
    if (typeof window !== "undefined") window.dispatchEvent(new Event("budget-save-failed"));
  }
  listeners.forEach((l) => l());
}
export function replaceState(s: State) {
  setState(() => migrateState(s));
}
export function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}
export function useBudget(): State | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => load(),
    () => null,
  );
}

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
export const rub = (n: number) => `${Math.round(n).toLocaleString("ru-RU")} ₽`;

// ---------- dates ----------
export const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const periodOf = (d: Date) => dayKey(d).slice(0, 7);
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const parseKey = (k: string) => {
  const [y = 2000, m = 1, d = 1] = k.split("-").map(Number);
  return new Date(y, m - 1, d);
};
/** a YYYY-MM-DD key or undefined — AI and screenshots may return «15 ноября» or empty dates */
export const safeKey = (k?: string) =>
  k && /^\d{4}-\d{2}-\d{2}$/.test(k.slice(0, 10)) && !Number.isNaN(+parseKey(k.slice(0, 10)))
    ? k.slice(0, 10)
    : undefined;
function onDay(y: number, m: number, day: number) {
  const last = new Date(y, m + 1, 0).getDate();
  return new Date(y, m, Math.min(day, last));
}
/** a regular income counts only inside its optional «с … по …» period */
export const incomeActive = (inc: Income, d: Date) => {
  const k = dayKey(d);
  return (
    (!inc.start || !safeKey(inc.start) || k >= inc.start) &&
    (!inc.end || !safeKey(inc.end) || k <= inc.end)
  );
};
/** occurrences of an income around today */
function incomeDates(inc: Income, from: Date, count = 4): Date[] {
  if (inc.once && safeKey(inc.once)) return [parseKey(inc.once)];
  const out: Date[] = [];
  // a later start: look from that month so the first payment is found even a year ahead
  const st = inc.start && safeKey(inc.start) ? parseKey(inc.start) : null;
  const ref = st && st > from ? st : from;
  for (let i = -2; i < count; i++) {
    const base = onDay(ref.getFullYear(), ref.getMonth() + i, inc.day);
    if (incomeActive(inc, base)) out.push(base);
  }
  return out.sort((a, b) => +a - +b);
}
/** nearest future date of one income, respecting a moved date and early confirmation */
export function incomeUpcoming(s: State, inc: Income, now = new Date()): Date | null {
  const today = startOfDay(now);
  if (inc.nextOn && safeKey(inc.nextOn)) {
    const d = parseKey(inc.nextOn);
    return d > today ? d : null;
  }
  const ack = s.incomeAck[inc.id];
  return (
    incomeDates(inc, today).find(
      (x) => x > today && (!ack || dayKey(x) > ack) && periodOf(x) !== inc.skip,
    ) ?? null
  );
}
export function nextIncome(s: State, now = new Date()): { date: Date; income?: Income } {
  const today = startOfDay(now);
  if (
    s.nextIncomeOverride &&
    safeKey(s.nextIncomeOverride) &&
    parseKey(s.nextIncomeOverride) > today
  )
    return { date: parseKey(s.nextIncomeOverride) };
  let best: { date: Date; income?: Income } | null = null;
  for (const inc of s.incomes) {
    if (inc.amount <= 0) continue;
    const d = incomeUpcoming(s, inc, now);
    if (d && (!best || d < best.date)) best = { date: d, income: inc };
  }
  return best ?? { date: onDay(today.getFullYear(), today.getMonth() + 1, today.getDate()) };
}
/** regular income whose date arrived (today or earlier) but not confirmed */
export function pendingIncome(s: State, now = new Date()): { income: Income; date: string } | null {
  const today = startOfDay(now);
  const created = startOfDay(new Date(s.createdAt));
  for (const inc of s.incomes) {
    if (inc.nextOn && safeKey(inc.nextOn)) {
      const moved = parseKey(inc.nextOn);
      const ackd = s.incomeAck[inc.id];
      if (moved <= today && periodOf(moved) !== inc.skip && !(ackd && ackd >= inc.nextOn))
        return { income: inc, date: inc.nextOn };
      continue;
    }
    const past = incomeDates(inc, today).filter(
      (d) => d <= today && d >= created,
    );
    const last = past[past.length - 1];
    // Choose the latest occurrence before applying skip: otherwise skipping November
    // resurrects an unconfirmed October occurrence of the same income.
    if (!last || periodOf(last) === inc.skip || inc.skip === periodOf(today)) continue;
    const k = dayKey(last);
    const ackd = s.incomeAck[inc.id];
    if (!ackd || ackd < k) return { income: inc, date: k };
  }
  return null;
}
export const isSinglePayment = (o: Obligation) => !!(o.once || o.noDate);

export function obligationDue(o: Obligation, now = new Date()) {
  const today = startOfDay(now);
  if (o.noDate) return today; // Only a bookkeeping date for recording an actual repayment.
  const ok = (d: Date) => !Number.isNaN(+d);
  if (o.once && ok(parseKey(o.once))) return parseKey(o.once);
  if (o.nextOn && ok(parseKey(o.nextOn))) return parseKey(o.nextOn);
  const day = Number.isFinite(o.day) && o.day > 0 ? o.day : today.getDate();
  const d = onDay(today.getFullYear(), today.getMonth(), day);
  return d >= today ? d : onDay(today.getFullYear(), today.getMonth() + 1, day);
}
export function paidAmount(s: State, o: Obligation, due: Date) {
  return s.txs
    .filter(
      (t) =>
        t.kind === "expense" &&
        t.obligationId === o.id &&
        (isSinglePayment(o) ? true : t.period === periodOf(due)),
    )
    .reduce((a, t) => a + t.amount, 0);
}
export function isPaid(s: State, o: Obligation, due: Date) {
  return (
    paidAmount(s, o, due) >= o.amount ||
    s.txs.some(
      (t) =>
        t.kind === "expense" &&
        t.obligationId === o.id &&
        t.closesObligation &&
        (isSinglePayment(o) || t.period === periodOf(due)),
    )
  );
}
export function remainingPayment(s: State, o: Obligation, due: Date) {
  return isPaid(s, o, due) ? 0 : Math.max(0, o.amount - paidAmount(s, o, due));
}
/** part of a payment or debt paid now; the rest stays reserved */
export function payPart(
  o: Obligation,
  amount: number,
  method: Method = o.method ?? "card",
  due = obligationDue(o),
) {
  return addTx({
    kind: "expense",
    amount,
    category: o.category,
    note: `${o.name} (часть)`,
    obligationId: o.id,
    period: periodOf(due),
    method,
    ...(o.goal && o.category === "savings" ? { goal: o.goal } : {}),
  });
}
/** planned income came early / was entered by hand: mark this month's occurrence handled */
export function markIncomeArrived(s: State, inc: Income) {
  const p = pendingIncome(s);
  const key =
    inc.nextOn ?? (p?.income.id === inc.id ? p.date : dayKey(incomeUpcoming(s, inc) ?? new Date()));
  setState((x) => ({
    ...x,
    incomeAck: { ...x.incomeAck, [inc.id]: key },
    incomes: x.incomes.map((y) => (y.id === inc.id ? { ...y, nextOn: undefined } : y)),
  }));
}
export function setIncomeSkipped(id: string, period: string, skipped: boolean) {
  setState((s) => ({
    ...s,
    incomes: s.incomes.map((y) =>
      y.id === id ? { ...y, skip: skipped ? period : undefined, nextOn: undefined } : y,
    ),
  }));
}
export function toggleIncomeSkip(id: string, period: string) {
  const inc = getState().incomes.find((y) => y.id === id);
  if (inc) setIncomeSkipped(id, period, inc.skip !== period);
}
export function payObligation(
  o: Obligation,
  method: Method = o.method ?? "card",
  amount = o.amount,
  due = obligationDue(o),
) {
  const t = addTx({
    kind: "expense",
    amount,
    closesObligation: true,
    category: o.category,
    note: o.name,
    obligationId: o.id,
    period: periodOf(due),
    method,
    ...(o.goal && o.category === "savings" ? { goal: o.goal } : {}),
  });
  if (o.nextOn === dayKey(due))
    setState((s) => ({
      ...s,
      obligations: s.obligations.map((x) => (x.id === o.id ? { ...x, nextOn: undefined } : x)),
    }));
  return t;
}
/** income really arrived: record money, mark this occurrence handled, drop any moved date */
export function confirmIncome(
  s: State,
  inc: Income,
  amount = inc.amount,
  method: Method = inc.method ?? "card",
) {
  const p = pendingIncome(s);
  const key =
    inc.nextOn ?? (p?.income.id === inc.id ? p.date : dayKey(incomeUpcoming(s, inc) ?? new Date()));
  const t = addTx({
    kind: "income",
    amount,
    category: "income",
    note: inc.name,
    incomeId: inc.id,
    method,
  });
  setState((x) => ({
    ...x,
    nextIncomeOverride: undefined,
    incomeAck: { ...x.incomeAck, [inc.id]: key },
    incomes: x.incomes.map((y) => (y.id === inc.id ? { ...y, nextOn: undefined } : y)),
  }));
  return t;
}
export function moveIncome(id: string, date: string) {
  setState((s) => ({
    ...s,
    incomes: s.incomes.map((y) => (y.id === id ? { ...y, nextOn: date } : y)),
  }));
}
export function moveObligation(id: string, date: string) {
  setState((s) => ({
    ...s,
    obligations: s.obligations.map((y) =>
      y.id === id ? (isSinglePayment(y) ? (() => {
        const { noDate, nextOn, ...rest } = y;
        return { ...rest, once: date, day: Number(date.slice(8, 10)) };
      })() : { ...y, nextOn: date }) : y,
    ),
  }));
}

// ---------- core calc ----------
export const MIN_DAILY = 500;
/** Unspent money carried into today: grows day by day until spent; an overspent day resets it to 0
 *  (the overspend then lowers the pool and spreads over all days). */
export function carriedIn(s: State, today: Date, normLimit = Infinity): number {
  const log = s.carryLog;
  if (!s.dailyCarry || !log || !safeKey(log.day)) return 0;
  const tk = dayKey(today);
  if (log.day === tk) return log.carry;
  let carry = log.carry;
  let d = parseKey(log.day);
  if (+d > +today) return 0;
  let guard = 0;
  while (dayKey(d) !== tk && guard++ < 400) {
    const k = dayKey(d);
    const spent = s.txs
      .filter(
        (t) => t.kind === "expense" && !t.goal && !t.obligationId && dayKey(new Date(t.date)) === k,
      )
      .reduce((a, t) => a + t.amount, 0);
    carry = Math.max(0, carry + Math.min(log.norm, normLimit) - spent);
    d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
  }
  return carry;
}
/** One-off receipts stay in the current income interval, outside long-range smoothing.
 * Legacy planned receipts are recognised by their exact source name, never by amount. */
export function intervalExtra(s: State, now = new Date()) {
  const today = startOfDay(now);
  const previous = s.incomes.flatMap((inc) =>
    incomeDates(inc, today).filter((d) => d <= today && periodOf(d) !== inc.skip),
  );
  const start = previous.reduce((a, d) => (d > a ? d : a), startOfDay(new Date(s.createdAt)));
  return s.txs
    .filter(
      (t) =>
        t.kind === "income" &&
        !t.incomeId &&
        !s.incomes.some((i) => i.name === t.note) &&
        new Date(t.date) >= start &&
        startOfDay(new Date(t.date)) <= today,
    )
    .reduce((sum, t) => sum + t.amount, 0);
}
export function calc(s: State, now = new Date()) {
  const today = startOfDay(now);
  const next = nextIncome(s, now);
  const days = Math.max(1, Math.round((+next.date - +today) / 86400000));
  const reserved = paymentObligations(s)
    .map((o) => ({ o, due: obligationDue(o, now) }))
    .filter(({ o, due }) => due < next.date && !isPaid(s, o, due));
  // Earlier payments have priority. Also protect unpaid occurrences in the next
  // 60 days from current money; expected income must not erase this reserve.
  const saving: { o: Obligation; due: Date; part: number }[] = [];
  const reserve = reserved.reduce((a, x) => a + remainingPayment(s, x.o, x.due), 0);
  const tk = dayKey(today);
  // every expense entered today counts (medicine too); only planned payments paid from the reserve do not
  const todayLife = s.txs.filter(
    (t) => t.kind === "expense" && !t.goal && !t.obligationId && dayKey(new Date(t.date)) === tk,
  );
  const spentToday = todayLife.reduce((a, t) => a + t.amount, 0);
  const total = s.balance + (s.cash ?? 0);
  // life minimum comes first; "set aside" never exceeds real money
  const minDaily = s.minDaily ?? MIN_DAILY;
  const pool = Math.max(0, total + spentToday);
  const floor = Math.min(pool, minDaily * days);
  const reserveRoom = Math.min(Math.max(0, pool - floor), Math.max(0, total - minDaily * Math.max(0, days - 1)));
  const held = Math.min(reserve, reserveRoom);
  const later = forecast(s, 60, now, pool)
    .flatMap((g) => g.events)
    .filter((e) => e.kind === "payment" && !e.paid && e.date >= next.date);
  let laterRoom = Math.max(0, reserveRoom - held);
  for (const e of later) {
    if (laterRoom <= 0) break;
    const o = paymentObligations(s).find((x) => x.id === e.refId);
    if (!o) continue;
    const part = Math.min(laterRoom, e.amount);
    saving.push({ o, due: e.date, part });
    laterRoom -= part;
  }
  const laterHeld = saving.reduce((a, x) => a + x.part, 0);
  const shortfall = Math.max(0, reserve - held); // payments before the next income not covered once the life minimum is kept
  const payGap = Math.max(0, reserve - pool); // payments not covered by money at all — the same number the Plan shows
  let dailyNorm = Math.max(0, (pool - held - laterHeld) / days);
  // if later payments need part of today's money (incomes ahead are too small), spend a bit less now
  if (!s.nextIncomeOverride && next.income) {
    const extra = Math.min(intervalExtra(s, now), Math.max(0, pool - held));
    const first = forecast(s, 60, now, pool - extra)[0];
    if (first && first.perDay + extra / days < dailyNorm)
      dailyNorm = Math.max(first.perDay + extra / days, Math.min(minDaily, pool / days));
  }
  // comfortable norm: more money than needed does not inflate the day, it stays set aside for later payments
  if (s.comfortDaily && s.comfortDaily > 0) dailyNorm = Math.min(dailyNorm, s.comfortDaily);
  // Additional smoothing/comfort money stays visible, separately from the
  // already funded later payments. Do not allocate the same payment twice.
  const aheadEven = Math.min(
    Math.max(0, total - held - laterHeld),
    Math.max(0, pool - held - laterHeld - dailyNorm * days),
  );
  const aheadHeld = laterHeld + aheadEven;
  // what is shown as «Отложено»: never more than the money actually on the card and in cash right now
  const setAside = Math.min(held + aheadHeld, Math.max(0, total));
  const setAsideShort = Math.max(0, reserve - setAside);
  // carry mode: yesterday's unspent money stays whole for today instead of being spread
  // Old short-interval norms are not savings. Rebase on today's safe norm and
  // keep at most two norms, leaving every later day's share and reserves intact.
  const carry = s.dailyCarry
    ? Math.min(carriedIn(s, today, dailyNorm), dailyNorm * 2, dailyNorm * Math.max(0, days - 1))
    : 0;
  const baseNorm = s.dailyCarry ? Math.max(0, dailyNorm - carry / days) : dailyNorm;
  dailyNorm = baseNorm + carry;
  const freeToday = dailyNorm - spentToday;
  // rough week ahead: today's free money plus base norms of the next days (never past the next income)
  const week = Math.min(Math.max(0, total - setAside), Math.max(0, freeToday) + baseNorm * Math.min(6, Math.max(0, days - 1)));
  const overspend = freeToday < 0 ? -freeToday : 0;
  const rest = Math.max(0, total);
  const afterSpread =
    days > 1 ? Math.max(0, (rest - setAside) / (days - 1)) : 0;
  return {
    next,
    hasIncomeDate: !!next.income || !!(s.nextIncomeOverride && safeKey(s.nextIncomeOverride) && parseKey(s.nextIncomeOverride) > today),
    days,
    reserve,
    held,
    reserved,
    saving,
    aheadHeld,
    aheadEven,
    spentToday,
    dailyNorm,
    baseNorm,
    carry,
    freeToday,
    week,
    overspend,
    afterSpread,
    total,
    shortfall,
    payGap,
    minDaily,
    setAside,
    setAsideShort,
    todayKey: tk,
  };
}

/** Tomorrow's current-budget estimate; never adds an expected income before confirmation. */
export function tomorrowPlan(s: State, now = new Date()) {
  const c = calc(s, now);
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  if (!c.hasIncomeDate) return { amount: null, reason: "unknown" as const };
  if (+startOfDay(c.next.date) === +tomorrow)
    return { amount: null, reason: "income" as const };
  return { amount: Math.max(0, calc(s, tomorrow).freeToday), reason: "estimate" as const };
}

// ---------- actions ----------
export function addTx(t: Omit<Tx, "id" | "date"> & { date?: string }) {
  const tx: Tx = { id: uid(), date: new Date().toISOString(), ...t };
  setState((s) => ({
    ...s,
    txs: [tx, ...s.txs],
    ...move(s, tx, 1),
    ...cushionMove(s, tx, 1),
  }));
  return tx;
}
function move(s: State, t: Tx, sign: 1 | -1): Partial<State> {
  if (t.kind === "savings" || t.kind === "goal") return {};
  if (t.kind === "transfer") {
    const d = t.amount * sign,
      fromCash = t.method === "cash";
    return { balance: s.balance + (fromCash ? d : -d), cash: (s.cash ?? 0) + (fromCash ? -d : d) };
  }
  const d = delta(t) * sign;
  return t.method === "cash" ? { cash: (s.cash ?? 0) + d } : { balance: s.balance + d };
}
/** cushion grows with «Накопления» expenses and shrinks when money is taken back from it */
function cushionMove(s: State, t: Tx, sign: 1 | -1): Partial<State> {
  const d = cushionDelta(t) * sign;
  if (!d) return {};
  const where = t.method;
  return {
    cushion: s.cushion + d,
    ...(where === "cash" ? { cushionCash: (s.cushionCash ?? 0) + d } : {}),
  };
}
function cushionDelta(t: Tx) {
  if (t.kind === "expense" && t.category === "savings") return t.amount;
  if (t.kind === "cushion") return -t.amount;
  if (t.kind === "savings") return t.amount; // signed correction, card untouched
  return 0;
}
function delta(t: Tx) {
  if (t.kind === "income") return t.amount;
  if (t.kind === "expense") return -t.amount;
  return t.amount; // adjust / cushion carry sign
}
export function removeTx(id: string) {
  const t = getState().txs.find((x) => x.id === id);
  if (!t) return;
  setState((s) => ({
    ...s,
    txs: s.txs.filter((x) => x.id !== id),
    ...move(s, t, -1),
    ...cushionMove(s, t, -1),
  }));
  return t;
}
export function restoreTx(t: Tx) {
  setState((s) => ({
    ...s,
    txs: [t, ...s.txs].sort((a, b) => b.date.localeCompare(a.date)),
    ...move(s, t, 1),
    ...cushionMove(s, t, 1),
  }));
}
/** Edit a recorded operation: undo its money effect, then apply the new version. */
export function updateTx(id: string, patch: Partial<Omit<Tx, "id">>) {
  const old = getState().txs.find((x) => x.id === id);
  if (!old) return;
  removeTx(id);
  restoreTx({ ...old, ...patch, id });
}
/** Move money between card and cash: total and «Сегодня свободно» stay the same. `from` = source wallet. */
export function transfer(amount: number, from: Method) {
  const st = getState();
  const have = from === "cash" ? (st.cash ?? 0) : st.balance;
  const a = Math.round(amount);
  if (!(a > 0) || a > have) return null;
  return addTx({
    kind: "transfer",
    amount: a,
    category: "adjust",
    note: from === "cash" ? "Наличные → на карту" : "Снятие наличных",
    method: from,
  });
}
export function reconcile(actual: number, method: Method = "card") {
  const st = getState();
  const diff = actual - (method === "cash" ? (st.cash ?? 0) : st.balance);
  if (diff === 0) return null;
  return addTx({
    kind: "adjust",
    amount: diff,
    category: "adjust",
    note: method === "cash" ? "Пересчёт наличных" : "Сверка баланса",
    method,
  });
}
/** money borrowed to cover a gap: adds it to the card and plans the return as a one-off payment */
export function borrow(
  amount: number,
  from: string,
  returnOn: string = "",
  method: Method = "card",
  monthly?: number,
) {
  if (monthly && !returnOn) throw new Error("Укажите дату первого платежа");
  const ob: Obligation = monthly
    ? {
        id: uid(),
        name: `Вернуть: ${from}`,
        amount: monthly,
        day: parseKey(returnOn).getDate(),
        category: "loan",
        method,
        from: dayKey(new Date()),
      }
    : {
        id: uid(),
        name: `Вернуть: ${from}`,
        amount,
        day: returnOn ? parseKey(returnOn).getDate() : 0,
        category: "loan",
        ...(returnOn ? { once: returnOn } : { noDate: true }),
        method,
        from: dayKey(new Date()),
      };
  const t = addTx({ kind: "adjust", amount, category: "adjust", note: `В долг: ${from}`, method });
  if (t) ob.loanTx = t.id;
  setState((s) => ({ ...s, obligations: [...s.obligations, ob] }));
  return { t, ob };
}
/** the money received for a debt (linked by id; older debts are found by their name) */
export function loanTxOf(o: Obligation, s: State = getState()) {
  if (o.category !== "loan") return undefined;
  if (o.loanTx) return s.txs.find((t) => t.id === o.loanTx);
  const who = o.name.replace(/^Вернуть:\s*/, "");
  return s.txs.find(
    (t) => t.kind === "adjust" && (t.note === `В долг: ${who}` || t.note === `Взяла: ${who}`),
  );
}
/** editing a debt keeps the wallets right: changed card/cash moves the money, a changed one-off sum fixes the difference */
export function syncLoanMoney(old: Obligation, next: Obligation) {
  const t = loanTxOf(old);
  if (!t) return null;
  const patch: Partial<Tx> = {};
  if ((next.method ?? "card") !== (t.method ?? "card")) patch.method = next.method ?? "card";
  if (isSinglePayment(next) && isSinglePayment(old) && next.amount !== old.amount)
    patch.amount = t.amount + (next.amount - old.amount);
  const who = next.name.replace(/^Вернуть:\s*/, "");
  if (next.name !== old.name && next.name.startsWith("Вернуть:")) patch.note = `В долг: ${who}`;
  if (!Object.keys(patch).length) return null;
  const before = { ...t };
  updateTx(t.id, patch);
  return before;
}
/** remember words of saved expenses so the next list is sorted on the device, without AI */
export function learnKeys(items: { note: string; category: string }[]) {
  const list = cats();
  let changed = false;
  const next = list.map((c) => ({ ...c, keys: [...c.keys] }));
  for (const it of items) {
    const words = it.note
      .toLowerCase()
      .replace(/[^a-zа-яё\s-]/gi, " ")
      .split(/\s+/)
      .filter((w) => w.length >= 3);
    // short names like «Городская ферма» are learned whole, so a generic first word doesn't steal other places
    const word = words.length >= 2 && words.length <= 3 ? words.join(" ") : words[0];
    if (!word) continue;
    const stem = word.includes(" ")
      ? word
      : word.length > 6
        ? word.slice(0, word.length - 2)
        : word;
    const owner = next.find((c) => c.keys.some((k) => word.includes(k)));
    if (owner?.id === it.category) continue;
    const target = next.find((c) => c.id === it.category);
    if (!target) continue;
    target.keys.push(stem);
    changed = true;
  }
  if (changed) saveCategories(next);
  return changed;
}
/** «сейчас накоплено N»: corrects the savings total without touching card or cash */
export function setCushion(card: number, cash?: number) {
  const st = getState();
  const curCash = st.cushionCash ?? 0,
    curCard = st.cushion - curCash;
  const out: Tx[] = [];
  if (card !== curCard)
    out.push(
      addTx({
        kind: "savings",
        amount: card - curCard,
        category: "savings",
        note: "Накопления: пересчёт",
        method: "card",
      }),
    );
  if (cash !== undefined && cash !== curCash)
    out.push(
      addTx({
        kind: "savings",
        amount: cash - curCash,
        category: "savings",
        note: "Накопления: пересчёт наличных",
        method: "cash",
      }),
    );
  return out;
}
/** take money out of savings at any time; optionally plan to put it back */
export function takeFromCushion(
  amount: number,
  to: Method = "card",
  returnOn?: string,
  goal?: string,
) {
  const t = addTx({
    kind: "cushion",
    amount,
    category: "cushion",
    note: "Из накоплений",
    method: to,
    ...(goal ? { goal } : {}),
  });
  let ob: Obligation | undefined;
  if (returnOn) {
    ob = {
      id: uid(),
      name: "Вернуть в накопления",
      amount,
      day: parseKey(returnOn).getDate(),
      category: "savings",
      once: returnOn,
      method: to,
      from: dayKey(new Date()),
    };
    setState((s) => ({ ...s, obligations: [...s.obligations, ob!] }));
  }
  return { t, ob };
}
/** a paid payment becomes active again */
export function unpay(o: Obligation, due = obligationDue(o)) {
  const list = getState().txs.filter(
    (t) => t.obligationId === o.id && (isSinglePayment(o) ? true : t.period === periodOf(due)),
  );
  list.forEach((t) => removeTx(t.id));
  return list;
}
export function coverFromCushion(amount: number) {
  const a = Math.min(amount, getState().cushion);
  if (a <= 0) return null;
  return addTx({ kind: "cushion", amount: a, category: "cushion", note: "Из накоплений" });
}

// ---------- calendar forecast ----------
export interface CalEvent {
  date: Date;
  kind: "income" | "payment";
  name: string;
  amount: number;
  paid?: boolean;
  method?: Method | undefined;
  refId: string;
}
export interface CalSegment {
  start: Date;
  end: Date;
  days: number;
  money: number;
  payments: number;
  perDay: number;
  gap: number;
  events: CalEvent[];
  incomes: CalEvent[];
  open: boolean;
}
/** Dated events only. The visible month never determines how money is divided. */
export function calendarEvents(s: State, limit: Date, now = new Date()): CalEvent[] {
  const today = startOfDay(now);
  const horizon = Math.max(1, Math.ceil((+limit - +today) / 86400000));
  const ev: CalEvent[] = [];
  for (const inc of s.incomes) {
    const ack = s.incomeAck[inc.id];
    const dates: Date[] = [];
    const months = Math.max(3, Math.ceil(horizon / 28) + 1);
    for (let i = 0; i < months; i++) {
      if (inc.once) {
        const d = safeKey(inc.once) ? parseKey(inc.once) : null;
        if (i === 0 && d && d > today && d <= limit && (!ack || dayKey(d) > ack)) dates.push(d);
        continue;
      }
      const d = onDay(today.getFullYear(), today.getMonth() + i, inc.day);
      if (
        d > today &&
        d <= limit &&
        (!ack || dayKey(d) > ack) &&
        periodOf(d) !== inc.skip &&
        incomeActive(inc, d)
      )
        dates.push(d);
    }
    if (inc.nextOn) {
      const m = parseKey(inc.nextOn);
      if (dates.length) dates[0] = m;
      else if (m > today) dates.push(m);
    }
    for (const d of dates)
      if (d > today && d <= limit && (!ack || dayKey(d) > ack) && periodOf(d) !== inc.skip)
        ev.push({
          date: d,
          kind: "income",
          name: inc.name,
          amount: inc.amount,
          method: inc.method,
          refId: inc.id,
        });
  }
  for (const o of paymentObligations(s)) {
    const first = obligationDue(o, now);
    const dates = o.once ? [first] : Array.from(
      { length: Math.max(1, Math.ceil((+limit - +first) / (28 * 86400000)) + 1) },
      (_, i) => i === 0 ? first : onDay(first.getFullYear(), first.getMonth() + i, o.day),
    );
    dates.forEach((d, i) => {
      if (d >= limit) return;
      const left = i === 0 ? remainingPayment(s, o, d) : o.amount;
      if (d < today && left <= 0) return;
      ev.push({
        date: d < today ? today : d,
        kind: "payment",
        name: o.name,
        amount: Math.max(0, left),
        paid: left <= 0,
        method: o.method,
        refId: o.id,
      });
    });
  }
  const seen = new Set<string>();
  return ev.filter((e) => {
    const key = e.kind + e.refId + dayKey(e.date);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).sort((a, b) => +a.date - +b.date || (a.kind === "income" ? -1 : 1));
}

/** chain «доход → платежи → доход» for the coming days with how much is free per day on each stretch */
export function forecast(
  s: State,
  horizon = 45,
  now = new Date(),
  startMoney?: number,
): CalSegment[] {
  const today = startOfDay(now);
  const limit = new Date(+today + horizon * 86400000);
  const ev = calendarEvents(s, limit, now);
  const incs = ev.filter((e) => e.kind === "income" && e.amount > 0);
  const ends = [...incs.map((e) => e.date), limit];
  // raw stretches between incomes
  const raw: {
    start: Date;
    end: Date;
    days: number;
    payments: number;
    events: CalEvent[];
    incomes: CalEvent[];
    inAtEnd: number;
    open: boolean;
  }[] = [];
  let start = today;
  for (const end of ends) {
    if (+end <= +start && raw.length) continue;
    const inSeg = ev.filter((e) => e.kind === "payment" && +e.date >= +start && +e.date < +end);
    raw.push({
      start,
      end,
      days: Math.max(1, Math.round((+end - +start) / 86400000)),
      payments: inSeg.filter((e) => !e.paid).reduce((a, e) => a + e.amount, 0),
      events: inSeg,
      incomes: incs.filter((e) => +e.date === +start),
      inAtEnd: incs.filter((e) => +e.date === +end).reduce((a, e) => a + e.amount, 0),
      open: end === limit && !incs.some((e) => +e.date === +end),
    });
    if (end === limit) break;
    start = end;
  }
  // smooth: money from a big income is not "eaten" in a 3-day stretch — the daily amount is the
  // lowest steady rate that keeps every following payment covered
  const segs: CalSegment[] = [];
  let money = startMoney ?? s.balance + (s.cash ?? 0);
  for (let i = 0; i < raw.length; i++) {
    const r = raw[i]!;
    let cum = money,
      days = 0,
      rate = Infinity;
    for (let k = i; k < raw.length; k++) {
      // An unknown tail is not a known period without income. Do not spread
      // money over arbitrary empty days or let them constrain closed intervals.
      if (!r.open && raw[k]!.open) {
        // Known payments still need money, but unknown empty days do not.
        cum -= raw[k]!.payments;
        if (days > 0) rate = Math.min(rate, cum / days);
        break;
      }
      cum -= raw[k]!.payments;
      days += raw[k]!.days;
      rate = Math.min(rate, cum / days);
      cum += raw[k]!.inAtEnd;
    }
    const left = money - r.payments;
    const perDay = r.open ? 0 : Math.max(0, Math.min(rate, left / r.days));
    segs.push({
      start: r.start,
      end: r.end,
      days: r.days,
      money,
      payments: r.payments,
      perDay,
      gap: Math.max(0, -left),
      events: r.events,
      incomes: r.incomes,
      open: r.open,
    });
    money = left - perDay * r.days + r.inAtEnd;
  }
  return segs;
}

/** Average everyday spending per day over the last 30 days (planned payments and goals excluded). */
export function avgLifeDaily(s: State, now = new Date()) {
  const from = +startOfDay(now) - 30 * 86400000;
  const sum = s.txs
    .filter((t) => t.kind === "expense" && !t.goal && !t.obligationId && +new Date(t.date) >= from && +new Date(t.date) < +startOfDay(now))
    .reduce((a, t) => a + t.amount, 0);
  return Math.round(sum / 30 / 50) * 50;
}
