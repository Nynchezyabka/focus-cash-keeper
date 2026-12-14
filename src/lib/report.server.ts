import { createHash, timingSafeEqual } from "node:crypto";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { reportHash, reportRequest } from "@/lib/report-schema";
import { reportText } from "@/lib/report";
import { z } from "zod";
import { REPORT_SERVICE_ORIGIN } from "@/lib/report-config";

// Generated types do not yet know this app-owned table; keep the untyped query at this server boundary.
const db = () => supabaseAdmin as unknown as import("@supabase/supabase-js").SupabaseClient;

export function webhookSecret() {
  const key = process.env["TELEGRAM_API_KEY"];
  if (!key) throw new Error("telegram-not-configured");
  return createHash("sha256")
    .update("telegram-webhook:" + key)
    .digest("base64url");
}
export function validWebhookSecret(actual: string) {
  const expected = Buffer.from(webhookSecret());
  const given = Buffer.from(actual);
  return expected.length === given.length && timingSafeEqual(expected, given);
}
export async function telegram(method: string, body: object = {}) {
  const key = process.env["TELEGRAM_API_KEY"],
    gatewayKey = process.env["LOVABLE_API_KEY"];
  if (!key || !gatewayKey) throw new Error("telegram-not-configured");
  const response = await fetch(`https://connector-gateway.lovable.dev/telegram/${method}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${gatewayKey}`,
      "X-Connection-Api-Key": key,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  const text = await response.text();
  const parsed = JSON.parse(text) as {
    ok?: boolean;
    result?: unknown;
    description?: string;
    error_code?: number;
    parameters?: { retry_after?: number };
  };
  if (!response.ok || !parsed.ok) {
    // Log only the provider's status and description, not request bodies or credentials.
    console.error(
      "Telegram report failed",
      response.status,
      parsed.description ?? "Provider rejected request",
    );
    const code = parsed.error_code ?? response.status;
    throw new Error(
      code === 429 ? "telegram-busy" : code === 403 ? "telegram-blocked" : "telegram-rejected",
    );
  }
  return parsed.result;
}
export async function reportAction(raw: unknown) {
  const data = reportRequest.parse(raw);
  const hash = await reportHash(data.token);
  const client = db();
  if (data.action === "pair") {
    const bot = (await telegram("getMe")) as { username?: string };
    if (!bot.username) throw new Error("telegram-not-configured");
    // One bot has one webhook. Preview must never replace the published recipient endpoint.
    const origin = REPORT_SERVICE_ORIGIN;
    await telegram("setWebhook", {
      url: origin + "/api/public/telegram/reports",
      secret_token: webhookSecret(),
      allowed_updates: ["message"],
      drop_pending_updates: false,
    });
    await client
      .from("report_links")
      .delete()
      .is("chat_id", null)
      .lt("pair_expires", new Date().toISOString());
    const { count, error: countError } = await client
      .from("report_links")
      .select("token_hash", { count: "exact", head: true });
    if (countError) throw new Error("report-storage-unavailable");
    if ((count ?? 0) >= 2000) throw new Error("report-storage-full");
    const { error } = await client
      .from("report_links")
      .insert({
        token_hash: hash,
        pair_hash: await reportHash(data.pairToken),
        pair_expires: new Date(Date.now() + 15 * 60000).toISOString(),
      });
    if (error) throw new Error("report-pair-failed");
    return {
      ok: true,
      linked: false,
      url: `https://t.me/${bot.username}?start=r_${data.pairToken}`,
    };
  }
  const { data: link, error } = await client
    .from("report_links")
    .select("chat_id,last_daily_day,last_sent_at")
    .eq("token_hash", hash)
    .maybeSingle();
  if (error) throw new Error("report-storage-unavailable");
  if (data.action === "status")
    return {
      ok: true,
      linked: !!link?.["chat_id"],
      lastSent: (link?.["last_sent_at"] as string | null) ?? null,
    };
  if (data.action === "disconnect") {
    const { error: removeError } = await client
      .from("report_links")
      .delete()
      .eq("token_hash", hash);
    if (removeError) throw new Error("report-storage-unavailable");
    return { ok: true, linked: false };
  }
  if (!link?.["chat_id"]) throw new Error("report-not-linked");
  let chatId = String(link["chat_id"]);
  if (data.daily) {
    // Validate the calendar day against the report timestamp: browser timezone can differ from server UTC.
    if (
      Math.abs(Date.now() - +new Date(data.report.at)) > 10 * 60000 ||
      Math.abs(+new Date(data.day) - +new Date(data.report.at)) > 2 * 86400000
    )
      throw new Error("report-stale");
    const { data: claim, error: claimError } = await client.rpc("report_claim_daily", {
      p_hash: hash,
      p_day: data.day,
    });
    if (claimError) throw new Error("report-storage-unavailable");
    if (!claim) return { ok: true, linked: true, duplicate: true };
    chatId = String(claim);
  }
  try {
    await telegram("sendMessage", {
      chat_id: chatId,
      text: reportText(data.report).slice(0, 4000),
      link_preview_options: { is_disabled: true },
    });
  } catch (e) {
    // An explicit provider refusal means nothing was delivered. A timeout has unknown outcome:
    // keep the daily claim, never silently resend a potentially delivered message.
    if (data.daily && e instanceof Error && /^telegram-(busy|blocked|rejected)$/.test(e.message))
      await client
        .from("report_links")
        .update({ last_daily_day: null })
        .eq("token_hash", hash)
        .eq("last_daily_day", data.day);
    throw e;
  }
  const sent = new Date().toISOString();
  await client.from("report_links").update({ last_sent_at: sent }).eq("token_hash", hash);
  return { ok: true, linked: true, lastSent: sent };
}
const updateSchema = z.object({
  update_id: z.number().int(),
  message: z
    .object({
      text: z.string().max(1000).optional(),
      chat: z.object({ id: z.number().int(), type: z.string() }),
    })
    .optional(),
});
export async function handleReportUpdate(raw: unknown) {
  const update = updateSchema.parse(raw);
  const message = update.message;
  if (!message || message.chat.type !== "private") return;
  const client = db();
  if (/^\/stop(?:@\w+)?\s*$/.test(message.text ?? "")) {
    const { error } = await client
      .from("report_links")
      .delete()
      .eq("chat_id", String(message.chat.id));
    if (error) throw new Error("report-storage-unavailable");
    return;
  }
  const match = message.text?.match(/^\/start(?:@\w+)? r_([a-f0-9]{48})$/);
  if (!match?.[1]) return;
  const { error } = await client
    .from("report_links")
    .update({ chat_id: String(message.chat.id), pair_hash: null, pair_expires: null })
    .eq("pair_hash", await reportHash(match[1]))
    .is("chat_id", null)
    .gt("pair_expires", new Date().toISOString());
  if (error) throw new Error("report-storage-unavailable");
}
export function reportFailure(e: unknown) {
  if (e instanceof z.ZodError) return { status: 400, error: "report-invalid" };
  const message = e instanceof Error ? e.message : "report-failed";
  return {
    status: message === "report-not-linked" ? 403 : 503,
    error: /^(report-|telegram-)[a-z-]+$/.test(message) ? message : "report-unknown-delivery",
  };
}
