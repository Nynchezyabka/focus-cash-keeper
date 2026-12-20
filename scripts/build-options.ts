// Static documents contain no personal data; budget loading happens after hydration.
export const PUBLIC_PAGES = [
  "/",
  "/settings",
  "/advisor",
  "/analytics",
  "/calendar",
  "/categories",
  "/devices",
  "/family",
  "/feedback",
  "/help",
  "/incomes",
  "/payments",
  "/reports",
];

export function buildOptions(env: Record<string, string | undefined>) {
  const nodeServer = (env["NITRO_PRESET"] || env["SERVER_PRESET"]) === "node-server";
  return {
    pages: nodeServer ? [] : PUBLIC_PAGES.map((path) => ({ path })),
    prerender: {
      enabled: !nodeServer,
      autoStaticPathsDiscovery: false,
      failOnError: true,
      retryCount: 0,
      concurrency: 2,
    },
  };
}
