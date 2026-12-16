// Resolve only after all Vite buildApp hooks (including prerender) have completed.
export async function runBuild(build, timeoutMs = 180_000) {
  let timer;
  try {
    await Promise.race([
      Promise.resolve().then(build),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(
          "Сборка не завершилась за 3 минуты. Проверьте последние ошибки и выбранный NITRO_PRESET; публикация остановлена.",
        )), timeoutMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}