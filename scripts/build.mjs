import { createBuilder, createLogger } from "vite";
import { parseArgs } from "node:util";
import { runBuild } from "./build-runner.mjs";

const { values } = parseArgs({ options: { mode: { type: "string", default: "production" } } });
const logger = createLogger();
const logError = logger.error.bind(logger);
logger.error = (message, options) => {
  logError(message, options);
  console.error("Сборка остановлена из-за ошибки. Исправьте указанную выше причину и повторите публикацию.");
  // A prerender failure must not wait for preview servers or SSR timers to close.
  process.exit(1);
};

try {
  await runBuild(async () => {
    const builder = await createBuilder({ mode: values.mode, customLogger: logger });
    await builder.buildApp();
  });
  console.log("Сборка завершена успешно.");
  // All output hooks finished; leftover SSR cache timers are not build work.
  process.exit(0);
} catch (error) {
  console.error("Сборка остановлена:", error);
  process.exit(1);
}