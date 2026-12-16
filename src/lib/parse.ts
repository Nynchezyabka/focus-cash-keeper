import { cachedRate, currency, detectCurrency, stripCurrency, toRub } from "@/lib/fx";
import { cats, type AiSettings } from "./budget";

export interface Parsed {
  note: string;
  amount: number;
  category: string;
  known?: boolean;
  currency?: string;
  orig?: { amount: number; currency: string; rate: number };
}
/** converts items in other currencies to rubles with the cached Bank of Russia rate */
export function applyFx(items: Parsed[]): Parsed[] {
  return items.map((i) => {
    const code = (i.currency ?? "RUB").toUpperCase();
    if (code === "RUB") return i;
    const rate = cachedRate(code);
    if (!rate)
      return { ...i, note: `${i.note} (${i.amount} ${currency(code).sign}, курс неизвестен)` };
    return {
      ...i,
      amount: Math.round(toRub(i.amount, rate)),
      orig: { amount: i.amount, currency: code, rate },
    };
  });
}

/** best match = longest key found in the text (learned keys are more specific) */
export function matchCategory(text: string): string | null {
  const t = text.toLowerCase();
  let best: { id: string; len: number } | null = null;
  for (const c of cats())
    for (const k of c.keys)
      if (k && t.includes(k) && (!best || k.length > best.len)) best = { id: c.id, len: k.length };
  return best?.id ?? null;
}
export function guessCategory(text: string) {
  return matchCategory(text) ?? "shop";
}

export function parseLocal(input: string): Parsed[] {
  return input
    .split(/[,;\n]+|\s+и\s+/)
    .map((p) => p.trim())
    .filter(Boolean)
    .flatMap((p) => {
      const m = p.match(/(\d[\d\s]*(?:[.,]\d+)?)\s*(к|тыс)?/i);
      if (!m) return [];
      let amount = parseFloat((m[1] ?? "0").replace(/\s/g, "").replace(",", "."));
      if (m[2]) amount *= 1000;
      const cur = detectCurrency(p);
      const note = stripCurrency(p.replace(m[0], "")).trim() || "Трата";
      const m2 = matchCategory(note);
      return [{ note, amount, category: m2 ?? "shop", known: !!m2, currency: cur }];
    });
}

const PROMPT = () =>
  `Разбери текст пользователя на отдельные траты. Категории (id): ${cats()
    .map((c) => `${c.id}=${c.name}`)
    .join(
      ", ",
    )}. Ответь ТОЛЬКО JSON вида {"items":[{"note":"кофе с круассаном","amount":380,"category":"cafe","currency":"RUB"}]}. currency — код ISO (RUB, USD, EUR, KZT, TRY, CNY, AMD, GEL…), amount — в этой валюте.`;

type Svc = { name: string; url: string; model: string; kind: "openai" | "anthropic" | "google" };
export const MODEL_OPTIONS: Record<string, { models: string[]; keysUrl: string }> = {
  OpenAI: {
    models: ["gpt-4o-mini", "gpt-4.1-mini", "gpt-4.1"],
    keysUrl: "https://platform.openai.com/api-keys",
  },
  Anthropic: {
    models: ["claude-haiku-4-5", "claude-sonnet-4-5"],
    keysUrl: "https://console.anthropic.com/settings/keys",
  },
  OpenRouter: {
    models: ["openai/gpt-4o-mini", "google/gemini-2.5-flash", "anthropic/claude-sonnet-4.5"],
    keysUrl: "https://openrouter.ai/settings/keys",
  },
  DeepSeek: {
    models: ["deepseek-chat", "deepseek-reasoner"],
    keysUrl: "https://platform.deepseek.com/api_keys",
  },
  Groq: {
    models: ["llama-3.3-70b-versatile", "llama-3.1-8b-instant"],
    keysUrl: "https://console.groq.com/keys",
  },
  "Google Gemini": {
    models: ["gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-2.5-pro"],
    keysUrl: "https://aistudio.google.com/apikey",
  },
  "Claude n Codex": {
    models: ["claude-sonnet-5", "claude-sonnet-4-6", "claude-opus-5.5"],
    keysUrl: "https://claude-n-codex.com/",
  },
  "xAI Grok": { models: ["grok-3-mini", "grok-3", "grok-4"], keysUrl: "https://console.x.ai" },
};
/** Settings for advisor calls: a separate advisor key (if set) replaces the main one. */
export function advisorAi(ai: AiSettings): AiSettings {
  const k = ai.advisorApiKey?.trim();
  return k
    ? {
        ...ai,
        apiKey: k,
        model: ai.advisorModel ?? "",
        baseUrl: ai.advisorBaseUrl ?? "",
        advisorApiKey: "",
      }
    : ai;
}
export function selectedModel(ai: AiSettings, purpose: "parse" | "advisor" = "parse") {
  return endpoint(ai, purpose)?.model ?? "";
}
/** Normalises any pasted address (host, …/v1, full endpoint) to the request URL of the chosen format. */
export function apiUrl(base: string, format: "openai" | "anthropic") {
  let u = base
    .trim()
    .replace(/\/+$/, "")
    .replace(/\/(chat\/completions|messages)$/, "")
    .replace(/\/+$/, "");
  if (!/\/v\d+[a-z]*$/i.test(u)) u += "/v1";
  return u + (format === "anthropic" ? "/messages" : "/chat/completions");
}
export type Endpoint = Svc & { key: string };
/** One place decides which service, key and model answer for parsing or for the advisor. */
export function endpoint(ai: AiSettings, purpose: "parse" | "advisor" = "parse"): Endpoint | null {
  const advKey = ai.advisorApiKey?.trim();
  const own = purpose === "advisor" && !!advKey;
  const key = own ? advKey! : ai.apiKey.trim();
  const svc = detectService(key);
  if (!svc) return null;
  const base = (own ? ai.advisorBaseUrl : ai.baseUrl)?.trim();
  const url = base && svc.kind !== "google" ? apiUrl(base, svc.kind) : svc.url;
  const model = own
    ? ai.advisorModel?.trim() || svc.model
    : (purpose === "advisor" ? ai.advisorModel?.trim() || ai.model.trim() : ai.model.trim()) ||
      svc.model;
  return { ...svc, url, key, model };
}
/** Name of the AI that parses spending, or "" when only the built-in parser works. */
export const aiName = (ai: AiSettings) => endpoint(ai, "parse")?.name ?? "";

export type Usage = { input: number; cached: number };
export type SystemParts = { stable: string; dynamic: string };
const NO_CACHE_KEY = "bb-ai-nocache";
/** Switching the cache on again forgets an earlier refusal. */
export function forgetNoCache() {
  try {
    localStorage.removeItem(NO_CACHE_KEY);
  } catch {
    /* storage unavailable */
  }
}
const noCacheList = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(NO_CACHE_KEY) || "[]");
  } catch {
    return [];
  }
};
/** cache_control goes only to api.anthropic.com, or to an own Anthropic server the user marked as supporting it. */
export function wantsCache(ep: Endpoint, ai: Pick<AiSettings, "cacheOk">, blocked: string[] = []) {
  if (ep.kind !== "anthropic" || blocked.includes(ep.url)) return false;
  let host = "";
  try {
    host = new URL(ep.url).hostname;
  } catch {
    return false;
  }
  return host === "api.anthropic.com" || !!ai.cacheOk;
}
/** Builds the request body: stable part first so provider prefix caches can hit. */
export function chatBody(
  ep: Endpoint,
  system: string | SystemParts,
  messages: { role: string; content: unknown }[],
  extra: Record<string, unknown> = {},
  cache = false,
): Record<string, unknown> {
  const flat =
    typeof system === "string"
      ? system
      : [system.stable, system.dynamic].filter(Boolean).join("\n\n");
  if (ep.kind === "anthropic") {
    const sys =
      cache && typeof system !== "string"
        ? [
            { type: "text", text: system.stable, cache_control: { type: "ephemeral" } },
            ...(system.dynamic ? [{ type: "text", text: system.dynamic }] : []),
          ]
        : flat;
    return { max_tokens: 1500, system: sys, messages, ...extra };
  }
  return { messages: [{ role: "system", content: flat }, ...messages], ...extra };
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function readUsage(ep: Endpoint, j: Record<string, any>): Usage | undefined {
  const u = j?.["usage"];
  if (!u) return undefined;
  if (ep.kind === "anthropic") {
    const cached = +(u.cache_read_input_tokens ?? 0);
    return {
      input: +(u.input_tokens ?? 0) + cached + +(u.cache_creation_input_tokens ?? 0),
      cached,
    };
  }
  return {
    input: +(u.prompt_tokens ?? u.input_tokens ?? 0),
    cached: +(u.prompt_tokens_details?.cached_tokens ?? u.prompt_cache_hit_tokens ?? 0),
  };
}

async function post(ep: Endpoint, body: Record<string, unknown>): Promise<string> {
  return (await postFull(ep, body)).text;
}
async function postFull(
  ep: Endpoint,
  body: Record<string, unknown>,
): Promise<{ text: string; usage?: Usage | undefined }> {
  let r: Response;
  try {
    r = await fetch(ep.url, {
      method: "POST",
      signal: AbortSignal.timeout(120000),
      headers:
        ep.kind === "anthropic"
          ? {
              "content-type": "application/json",
              "x-api-key": ep.key,
              "anthropic-version": "2023-06-01",
              "anthropic-dangerous-direct-browser-access": "true",
              ...(JSON.stringify(body).includes("cache_control")
                ? { "anthropic-beta": "prompt-caching-2024-07-31" }
                : {}),
            }
          : { "content-type": "application/json", authorization: `Bearer ${ep.key}` },
      body: JSON.stringify({ model: ep.model, ...body }),
    });
  } catch (e) {
    if (e instanceof Error && /timeout|abort/i.test(e.name + e.message))
      throw new Error(`${ep.name} не ответил за 2 минуты (timeout).`);
    throw new Error(
      `Нет связи с ${ep.name} (fetch): сервер недоступен или не разрешает запросы из браузера (CORS). Проверьте адрес и интернет.`,
    );
  }
  if (!r.ok) {
    if (r.status === 400 && JSON.stringify(body).includes("cache_control")) {
      const t = await r.text().catch(() => "");
      if (/cache_control|unknown|unrecogni[sz]ed|extra|not permitted|invalid/i.test(t)) {
        try {
          localStorage.setItem(NO_CACHE_KEY, JSON.stringify([...noCacheList(), ep.url]));
        } catch {
          /* storage unavailable */
        }
        const flat = (body["system"] as { text: string }[]).map((b) => b.text).join("\n\n");
        return postFull(ep, { ...body, system: flat });
      }
      throw new Error(`${ep.name} ответил ошибкой 400${t ? `: ${t.slice(0, 200)}` : ""}`);
    }
    const detail = await Promise.resolve()
      .then(() => r.json())
      .then((j) => String(j?.error?.message ?? j?.message ?? "").slice(0, 200))
      .catch(() => "");
    throw new Error(
      `${ep.name} ответил ошибкой ${r.status}${detail ? `: ${detail}` : ". Проверьте ключ."}`,
    );
  }
  const j = await r.json().catch(() => {
    throw new Error(`${ep.name} прислал ответ не в том формате. Проверьте формат API.`);
  });
  const text =
    ep.kind === "anthropic"
      ? (j.content?.find?.((p: { type?: string }) => p.type === "text")?.text ??
        j.content?.[0]?.text)
      : j.choices?.[0]?.message?.content;
  if (typeof text !== "string")
    throw new Error(`${ep.name} прислал ответ не в том формате. Проверьте формат API.`);
  return { text, usage: readUsage(ep, j) };
}
async function chatCall(
  ep: Endpoint,
  system: string,
  messages: { role: string; content: unknown }[],
  extra: Record<string, unknown> = {},
) {
  return ep.kind === "anthropic"
    ? post(ep, { max_tokens: 1500, system, messages, ...extra })
    : post(ep, { messages: [{ role: "system", content: system }, ...messages], ...extra });
}

export async function checkAiModel(ai: AiSettings, purpose: "parse" | "advisor") {
  const ep = endpoint(ai, purpose);
  if (!ep) throw new Error("Подключение не настроено: нужны адрес, ключ и модель.");
  if (!ep.model) throw new Error("Укажите название модели.");
  const reply = await chatCall(
    ep,
    "Ответь одним словом: OK.",
    [{ role: "user", content: "Проверка подключения" }],
    { max_tokens: 20 },
  );
  if (!reply.trim()) throw new Error("Модель ответила без текста. Попробуйте другую модель.");
}
export function detectService(key: string): Svc | null {
  const k = key.trim();
  if (!k) return null;
  if (k.startsWith("sk-myapi_"))
    return {
      name: "Claude n Codex",
      url: "https://claude-n-codex.com:8443/v1/messages",
      model: "claude-sonnet-5",
      kind: "anthropic",
    };
  if (k.startsWith("sk-or-"))
    return {
      name: "OpenRouter",
      url: "https://openrouter.ai/api/v1/chat/completions",
      model: "openai/gpt-4o-mini",
      kind: "openai",
    };
  if (k.startsWith("sk-ant-"))
    return {
      name: "Anthropic",
      url: "https://api.anthropic.com/v1/messages",
      model: "claude-haiku-4-5",
      kind: "anthropic",
    };
  if (k.startsWith("AIza"))
    return {
      name: "Google Gemini",
      url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
      model: "gemini-2.5-flash",
      kind: "google",
    };
  if (k.startsWith("gsk_"))
    return {
      name: "Groq",
      url: "https://api.groq.com/openai/v1/chat/completions",
      model: "llama-3.3-70b-versatile",
      kind: "openai",
    };
  if (k.startsWith("xai-"))
    return {
      name: "xAI Grok",
      url: "https://api.x.ai/v1/chat/completions",
      model: "grok-3-mini",
      kind: "openai",
    };
  if (/^sk-[a-f0-9]{32}$/.test(k))
    return {
      name: "DeepSeek",
      url: "https://api.deepseek.com/chat/completions",
      model: "deepseek-chat",
      kind: "openai",
    };
  if (k.startsWith("sk-"))
    return {
      name: "OpenAI",
      url: "https://api.openai.com/v1/chat/completions",
      model: "gpt-4o-mini",
      kind: "openai",
    };
  return null;
}

/** Economy mode: if every item was recognised on the device, AI is not called at all. */
export async function parseSmart(
  input: string,
  ai: AiSettings,
): Promise<{ items: Parsed[]; via: "device" | string }> {
  const local = parseLocal(input);
  const svc = endpoint(ai, "parse");
  if (!svc) return { items: local, via: "device" };
  if ((ai.mode ?? "auto") === "auto" && local.length > 0 && local.every((i) => i.known))
    return { items: local, via: "device" };
  return { items: await parseAi(input, ai), via: svc.name };
}

const IMG_PROMPT =
  () => `На картинке скриншот чека, заказа из магазина или списка операций банка. Выпиши ТОЛЬКО реальные траты (списания со знаком «−» или купленные товары): короткое название места/товара и сумму в рублях (число без знака).
НЕ включай:
- поступления со знаком «+», кэшбэк, бонусы, зачисления, возвраты;
- переводы между своими счетами: «Между своими счетами», «Себе в другой банк», «Пополнение/Перевод средств из Кубышки», «Копилка», «Инвесткопилка», «Внесение наличных», «Снятие наличных», «Перевод себе», СБП на свой счёт, накопительный счёт, вклад, пополнение вкладов и кредиток;
- даты, время, заголовки дней, итоги за день, «Итого», адреса, номера заказов, тип карты.
Категорию выбирай по смыслу места, а НЕ по подписи банка (банк часто ошибается): «Городская ферма», парки, зоопарки, выставки, кино — развлечения; «Госуслуги»/«Gosuslugi» — сад, школа, кружки; Яндекс Такси, каршеринг — транспорт; кафе, фастфуд, бистро, пиццерии — кафе; Пятёрочка, ВкусВилл, супермаркеты — продукты; «Долями», «Сплит», рассрочки — кредиты.
Категории (id): ${cats()
    .map((c) => `${c.id}=${c.name}`)
    .join(
      ", ",
    )}. Ответь ТОЛЬКО JSON {"items":[{"note":"Городская ферма","amount":2300,"category":"fun","currency":"RUB"}]}. currency — код ISO валюты списания, amount — в этой валюте.`;

export async function parseImage(
  file: File,
  main: AiSettings,
): Promise<{ items: Parsed[]; partial: boolean }> {
  const blind = (n?: string) => n === "Groq" || n === "DeepSeek";
  let ep = endpoint(main, "parse");
  // a text-only main model: read the photo with the advisor connection, if it can see
  const adv = endpoint(main, "advisor");
  if (
    (!ep || blind(ep.name)) &&
    adv &&
    !blind(adv.name) &&
    (main.advisorApiKey?.trim() || main.advisorConnId)
  )
    ep = adv;
  if (!ep) throw new Error("Для скриншотов нужен ключ ИИ — добавьте его в Настройках.");
  if (blind(ep.name))
    throw new Error(
      "Эта модель не читает картинки. Выберите модель с поддержкой изображений в Настройках.",
    );
  const dataUrl = await imageData(file);
  const b64 = dataUrl.split(",")[1] ?? "";
  const content =
    ep.kind === "anthropic"
      ? [
          {
            type: "image",
            source: {
              type: "base64",
              media_type: dataUrl.match(/^data:([^;,]+)/)?.[1] || "image/png",
              data: b64,
            },
          },
          { type: "text", text: IMG_PROMPT() },
        ]
      : [
          { type: "text", text: IMG_PROMPT() },
          { type: "image_url", image_url: { url: dataUrl } },
        ];
  const text = await post(ep, { max_tokens: 4000, messages: [{ role: "user", content }] });
  const read = readItems(text);
  return { items: read.items.filter((i) => !isOwnTransfer(i.note)), partial: read.partial };
}

/** Heavy or unsupported pictures are re-encoded on the device; long screenshots keep their width
 *  as far as provider limits allow, so small print stays readable. Any failure sends the original. */
async function imageData(file: File): Promise<string> {
  const plain = () =>
    new Promise<string>((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(String(r.result));
      r.onerror = rej;
      r.readAsDataURL(file);
    });
  if (typeof createImageBitmap !== "function" || typeof document === "undefined") return plain();
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 1600 / bmp.width, 7600 / bmp.height);
    const known = /^image\/(jpeg|png|webp)$/.test(file.type);
    if (known && k === 1 && file.size < 3_500_000) {
      bmp.close();
      return plain();
    }
    const cv = document.createElement("canvas");
    cv.width = Math.max(1, Math.round(bmp.width * k));
    cv.height = Math.max(1, Math.round(bmp.height * k));
    const ctx = cv.getContext("2d");
    if (!ctx) {
      bmp.close();
      return plain();
    }
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.drawImage(bmp, 0, 0, cv.width, cv.height);
    bmp.close();
    const out = cv.toDataURL("image/jpeg", 0.85);
    return out.startsWith("data:image/jpeg") ? out : plain();
  } catch {
    return plain();
  }
}

/** Moves between one's own accounts are not spending — dropped even if the model returned them. */
export function isOwnTransfer(note: string) {
  return /(между своими|себе в друг|перевод себе|на свой сч[её]т|кубышк|копилк|накопительн|вклад|снятие наличн|внесение наличн|пополнение (сч[её]та|карты|кредитк))/i.test(
    note,
  );
}

function clean(raw: unknown[]): Parsed[] {
  return (raw as Partial<Parsed>[])
    .filter((i) => i && typeof i === "object" && Number.isFinite(Number(i.amount)) && Number(i.amount) > 0)
    .map((i) => ({
      note: String(i.note || "Трата"),
      amount: Number(i.amount),
      currency: typeof i.currency === "string" ? i.currency : "RUB",
      category: cats().some((c) => c.id === i.category)
        ? String(i.category)
        : guessCategory(String(i.note ?? "")),
    }));
}

/** Reads the model's list. A long answer may be cut off or contain one broken row (a stray quote in
 *  a shop name): every readable row is kept and `partial` reports that something was skipped. */
export function readItems(text: string): { items: Parsed[]; partial: boolean } {
  const json = text.match(/\{[\s\S]*\}/)?.[0];
  if (json) {
    try {
      const all = JSON.parse(json).items;
      if (Array.isArray(all)) return { items: clean(all), partial: false };
    } catch {
      /* fall through to row-by-row reading */
    }
  }
  const rows = text.match(/\{[^{}]*\}/g) ?? [];
  const field = (row: string, name: string) =>
    row.match(new RegExp(`"${name}"\\s*:\\s*"([^"]*)"`))?.[1];
  const raw = rows.flatMap((row): unknown[] => {
    try {
      return [JSON.parse(row)];
    } catch {
      // Only a complete numeric field is recoverable; never turn a broken amount into a prefix.
      const amount = row.match(/"amount"\s*:\s*(\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)\s*(?=[,;}])/)?.[1];
      if (!amount) return [];
      const note = row.match(
        /"note"\s*:\s*"([\s\S]*?)"\s*(?:,\s*"(?:amount|category|currency)"|\}$)/,
      )?.[1];
      if (!note) return [];
      return [
        {
          note,
          amount: Number(amount),
          category: field(row, "category"),
          currency: field(row, "currency"),
        },
      ];
    }
  });
  const items = clean(raw);
  if (!items.length) throw new Error("ИИ не вернул список трат. Попробуйте ещё раз.");
  return { items, partial: true };
}
function toItems(text: string): Parsed[] {
  return readItems(text).items;
}

export async function parseAi(input: string, ai: AiSettings): Promise<Parsed[]> {
  const ep = endpoint(ai, "parse");
  if (!ep) return parseLocal(input);
  return toItems(
    await chatCall(ep, PROMPT(), [{ role: "user", content: input }], { max_tokens: 800 }),
  );
}

export type ChatMsg = { role: "user" | "assistant"; content: string };
/** free conversation with the user's own AI key */
export async function aiChat(
  system: string | SystemParts,
  messages: ChatMsg[],
  settings: AiSettings,
  image?: { dataUrl: string; type: string },
  onUsage?: (u: Usage) => void,
): Promise<string> {
  const ep = endpoint(settings, "advisor");
  if (!ep) throw new Error("Для помощника нужен ключ ИИ — добавьте его в Настройках.");
  if (image && (ep.name === "Groq" || ep.name === "DeepSeek"))
    throw new Error(
      "Эта модель не читает картинки. Выберите модель с поддержкой изображений в Настройках.",
    );
  // the screenshot is attached only to the latest user message
  const last = messages.length - 1;
  const b64 = image?.dataUrl.split(",")[1] ?? "";
  const msgs = messages.map((m, i) =>
    image && i === last
      ? {
          role: m.role,
          content:
            ep.kind === "anthropic"
              ? [
                  {
                    type: "image",
                    source: { type: "base64", media_type: image.type || "image/png", data: b64 },
                  },
                  { type: "text", text: m.content },
                ]
              : [
                  { type: "text", text: m.content },
                  { type: "image_url", image_url: { url: image.dataUrl } },
                ],
        }
      : m,
  );
  const r = await postFull(
    ep,
    chatBody(ep, system, msgs, { temperature: 0.3 }, wantsCache(ep, settings, noCacheList())),
  );
  if (r.usage && onUsage) onUsage(r.usage);
  return r.text;
}
