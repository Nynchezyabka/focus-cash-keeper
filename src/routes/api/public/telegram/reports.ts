import { createFileRoute } from "@tanstack/react-router";
import { handleReportUpdate, validWebhookSecret } from "@/lib/report.server";
export const Route = createFileRoute("/api/public/telegram/reports")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          if (!validWebhookSecret(request.headers.get("X-Telegram-Bot-Api-Secret-Token") ?? ""))
            return new Response("Unauthorized", { status: 401 });
          const body = await request.text();
          if (body.length > 20000) return new Response("Too large", { status: 413 });
          await handleReportUpdate(JSON.parse(body));
          return Response.json({ ok: true });
        } catch {
          return Response.json({ ok: false }, { status: 500 });
        }
      },
    },
  },
});
