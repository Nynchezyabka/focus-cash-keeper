// Обновления приложения: автоматическая проверка при запуске, ручная проверка и перезагрузка начисто.
export const APP_VERSION = "1.81.2";

function refused(): boolean {
  if (!import.meta.env.PROD) return true;
  try {
    if (window.self !== window.top) return true;
  } catch {
    return true;
  }
  const h = window.location.hostname;
  return (
    h.startsWith("id-preview--") ||
    h.startsWith("preview--") ||
    h.endsWith("lovableproject.com") ||
    h.endsWith("lovableproject-dev.com")
  );
}

async function unregister() {
  if (!("serviceWorker" in navigator)) return;
  const regs = await navigator.serviceWorker.getRegistrations();
  await Promise.allSettled(regs.map((r) => r.unregister()));
}

function hasText(el: Element): boolean {
  if (el instanceof HTMLTextAreaElement) return !!el.value.trim() && !el.disabled && !el.readOnly;
  if (el instanceof HTMLInputElement) {
    const textual = ![
      "button",
      "checkbox",
      "color",
      "file",
      "hidden",
      "image",
      "radio",
      "range",
      "reset",
      "submit",
    ].includes(el.type);
    return textual && !!el.value.trim() && !el.disabled && !el.readOnly;
  }
  return el instanceof HTMLElement && el.isContentEditable && !!el.textContent?.trim();
}

/** True while a person is writing, or an open form already contains text. */
export function hasPendingInput(): boolean {
  if (typeof document === "undefined") return false;
  if (document.querySelector('[data-unsaved="true"]')) return true;
  const active = document.activeElement;
  if (active && hasText(active)) return true;
  // Open forms stay protected; the read-only update history is safe to reload.
  return !!document.querySelector(
    '[role="dialog"]:not([data-update-safe="true"]), [role="alertdialog"]:not([data-update-safe="true"]), dialog[open]:not([data-update-safe="true"])',
  );
}

let reloadScheduled = false;

function reloadForUpdate() {
  if (reloadScheduled) return;
  reloadScheduled = true;
  const attempt = () => {
    if (hasPendingInput()) {
      setTimeout(attempt, 1000);
      return;
    }
    window.location.reload();
  };
  // Check again just before reloading: a person can open a form during this delay.
  setTimeout(attempt, 800);
}

export function initPwa() {
  if (typeof window === "undefined") return;
  // Просим браузер не стирать данные сам (Safari чистит неустановленные сайты)
  navigator.storage?.persist?.().catch(() => {});
  window.addEventListener("budget-save-failed", () => {
    import("sonner").then(({ toast }) =>
      toast(
        "Не удалось сохранить: на устройстве мало места. Сделайте резервную копию в Настройках.",
      ),
    );
  });
  if (!("serviceWorker" in navigator)) return;
  if (refused()) {
    unregister().catch(() => {});
    return;
  }
  // Новый воркер взял управление — один раз перезагружаемся на свежую версию
  const hadController = !!navigator.serviceWorker.controller;
  let reloaded = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadController || reloaded) return;
    reloaded = true;
    reloadForUpdate();
  });
  navigator.serviceWorker
    .register("/sw.js?v=" + APP_VERSION, { updateViaCache: "none" })
    .then((reg) => {
      const check = () => {
        reg.update().catch(() => {});
        void checkForUpdates();
      };
      check();
      setInterval(check, 30 * 60 * 1000);
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") check();
      });
    })
    .catch(() => {});
}

export const updatesSupported = () =>
  typeof window !== "undefined" && "serviceWorker" in navigator && !refused();

/** Тянем свежую страницу из сети; если версия другая — перезагружаемся. */
export async function checkForUpdates(): Promise<"current" | "updating" | "offline"> {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    await reg?.update();
    const res = await fetch("/?_v=" + Date.now(), { cache: "no-store" });
    if (!res.ok) return "offline";
    const html = await res.text();
    // сравниваем номер версии из свежей страницы с версией, которая сейчас работает
    const fresh =
      html.match(/<meta[^>]+name=["']app-version["'][^>]+content=["']([^"']+)/)?.[1] ?? "";
    const now = APP_VERSION;
    if (fresh && now && fresh !== now) {
      // свежая страница в кэш, чтобы перезагрузка не достала старую
      if ("caches" in window) {
        const n = await caches.keys();
        await Promise.allSettled(
          n.filter((k) => k.startsWith("bb-runtime-")).map((k) => caches.delete(k)),
        );
      }
      if (sessionStorage.getItem("bb-upd") === fresh) return "current"; // защита от петли
      sessionStorage.setItem("bb-upd", fresh);
      reloadForUpdate();
      return "updating";
    }
    return "current";
  } catch {
    return "offline";
  }
}

/** Удаляет кэш файлов приложения. Деньги, планы и категории остаются. */
export async function hardReload() {
  try {
    await unregister();
    if ("caches" in window) {
      const n = await caches.keys();
      await Promise.allSettled(n.map((k) => caches.delete(k)));
    }
  } finally {
    const u = new URL(window.location.href);
    u.searchParams.set("v", String(Date.now()));
    window.location.replace(u.toString());
  }
}
