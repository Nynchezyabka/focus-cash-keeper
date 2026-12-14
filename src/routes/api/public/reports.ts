import { createFileRoute } from "@tanstack/react-router";
import { reportAction, reportFailure } from "@/lib/report.server";
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Cache-Control": "no-store",
};
export const Route = createFileRoute("/api/public/reports")({
  server: {
    handlers: {
      OPTIONS: () => new Response(null, { status: 204, headers }),
      POST: async ({ request }) => {
        // Capability authentication is in reportAction. No cookies, no user sessions, no budget reads.
        const body = await request.text();
        if (body.length > 20000)
          return Response.json({ error: "report-invalid" }, { status: 400, headers });
        try {
          return Response.json(await reportAction(JSON.parse(body)), { headers });
        } catch (e) {
          const result = reportFailure(e);
          return Response.json({ error: result.error }, { status: result.status, headers });
        }
      },
    },
  },
});
