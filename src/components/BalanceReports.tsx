import { useState, useSyncExternalStore } from "react";
import { Copy, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { makeBalanceReport, reportText, resolveSections, SECTIONS, shareLink } from "@/lib/report";
import {
  chooseRecipient,
  connectBot,
  disconnectBot,
  emptyReports,
  loadChats,
  reportError,
  reportSettings,
  sendReport,
  storeReportSettings,
  watchReports,
} from "@/lib/report-delivery";
import { maskToken } from "@/lib/telegram";
import type { State } from "@/lib/budget";

export function BalanceReports({ s }: { s: State }) {
  const settings = useSyncExternalStore(watchReports, reportSettings, emptyReports);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState(false);
  const [setup, setSetup] = useState(false);
  const [token, setToken] = useState("");
  const sections = resolveSections(settings.sections);
  const report = makeBalanceReport(s, new Date(), sections.savings);
  const text = reportText(report, sections);
  const ready = !!settings.token && !!settings.chats?.some((c) => c.on);
  const canSend =
    !s.demo && !!(s.balance || s.cash || s.txs.length || s.incomes.length || s.obligations.length);
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError(reportError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section aria-label="Сводка баланса" className="space-y-3 rounded-2xl bg-card p-4 shadow-soft">
      <h2 className="text-base font-medium">Сводка баланса</h2>
      <p className="text-sm text-muted-foreground">
        Деньги, резерв, поступления и&nbsp;расходы, прогноз. Выберите чат в&nbsp;Telegram и&nbsp;отправьте сводку —
        без подключения бота.
      </p>
      <Button variant="secondary" onClick={() => setPreview(!preview)}>
        {preview ? "Скрыть сводку" : "Посмотреть сводку"}
      </Button>
      {preview && (
        <div
          aria-label="Текст сводки"
          className="max-h-96 overflow-y-auto whitespace-pre-wrap break-words rounded-xl border border-border p-3 text-sm"
        >
          {text}
        </div>
      )}
      <details>
        <summary className="cursor-pointer text-sm">Что показывать в&nbsp;сводке</summary>
        <div className="grid grid-cols-1 gap-3 pt-3 sm:grid-cols-2">
          {SECTIONS.map(([key, label]) => (
            <label key={key} className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={sections[key]}
                onCheckedChange={(v) =>
                  storeReportSettings({ ...settings, sections: { ...sections, [key]: v === true } })
                }
              />
              {label}
            </label>
          ))}
        </div>
      </details>
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={!canSend}
          onClick={() =>
            window.open(shareLink(text, location.origin), "_blank", "noopener,noreferrer")
          }
        >
          <Send />
          Отправить в Telegram
        </Button>
        <Button
          variant="ghost"
          onClick={() =>
            void navigator.clipboard
              .writeText(text)
              .then(() => toast("Сводка скопирована"))
              .catch(() => {
                setPreview(true);
                setError("Выделите и скопируйте текст сводки вручную.");
              })
          }
        >
          <Copy />
          Скопировать сводку
        </Button>
      </div>
      {!canSend && (
        <p className="text-xs text-muted-foreground">
          Демо и&nbsp;пустой бюджет не&nbsp;отправляются.
        </p>
      )}
      <details
        open={setup}
        onToggle={(e) => setSetup(e.currentTarget.open)}
        className="rounded-xl border border-border p-3"
      >
        <summary className="cursor-pointer text-sm font-medium">
          {ready ? "Свой бот подключён — настройки" : "Свой бот — необязательно"}
        </summary>
        <div className="space-y-3 pt-3">
          <p className="text-sm text-muted-foreground">
            Для автоматической отправки при открытии приложения. Всё подключается только
            на&nbsp;этом устройстве.
          </p>
          <ol className="space-y-2 text-sm">
            <li>
              1. Создайте бота в&nbsp;
              <a
                href="https://t.me/BotFather"
                target="_blank"
                rel="noopener noreferrer"
                className="underline"
              >
                @BotFather
              </a>{" "}
              командой /newbot и&nbsp;вставьте токен.
            </li>
            <li>2. Каждый получатель открывает вашего бота и&nbsp;пишет /start.</li>
            <li>3. Нажмите «Найти чат».</li>
            <li>4. Отметьте получателей.</li>
          </ol>
          {settings.token && (
            <p className="text-sm break-words">
              {settings.bot?.name ?? "Бот"} · {maskToken(settings.token)}
            </p>
          )}
          <label className="block space-y-1 text-sm">
            <span>{settings.token ? "Заменить токен бота" : "Токен бота"}</span>
            <Input
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="Вставьте токен из @BotFather"
            />
          </label>
          <p className="text-xs text-muted-foreground">
            Токен хранится только на&nbsp;этом телефоне или компьютере; при потере устройства
            замените его в&nbsp;@BotFather командой /revoke.
          </p>
          <p className="text-xs text-muted-foreground">
            Сводка приходит в&nbsp;Telegram обычным текстом — это не&nbsp;зашифрованный сейф.
          </p>
          <Button
            variant="secondary"
            disabled={busy || !token.trim()}
            onClick={() =>
              void run(async () => {
                await connectBot(token);
                setToken("");
                toast("Бот подключён. Теперь напишите ему /start.");
              })
            }
          >
            {settings.token ? "Заменить бота" : "Подключить бота"}
          </Button>
          {settings.token && (
            <>
              {settings.bot?.username && (
                <Button variant="ghost" asChild>
                  <a
                    href={`https://t.me/${settings.bot.username}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Открыть бота
                  </a>
                </Button>
              )}
              <Button
                disabled={busy}
                variant="secondary"
                onClick={() =>
                  void run(async () => {
                    const count = await loadChats();
                    if (!count)
                      setError(
                        "Новых чатов нет. Получателю нужно ещё раз написать боту /start, затем нажмите «Найти чат».",
                      );
                  })
                }
              >
                Найти чат
              </Button>
              {(settings.chats ?? []).map((chat) => (
                <label key={chat.id} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={chat.on}
                    disabled={busy}
                    onCheckedChange={(on) => {
                      chooseRecipient(chat.id, on === true);
                      if (on === true) setSetup(false);
                    }}
                  />
                  {chat.name}
                </label>
              ))}
              <p className="text-xs text-muted-foreground">
                Если старое подключение бота мешает поиску, приложение отключит его. Уже найденные
                получатели сохраняются.
              </p>
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  if (confirm("Удалить токен и получателей с этого устройства?")) {
                    disconnectBot();
                    setToken("");
                    setError("");
                  }
                }}
              >
                Отключить
              </Button>
            </>
          )}
        </div>
      </details>
      {ready && (
        <>
          <label className="flex items-center justify-between gap-3 text-sm">
            Отправлять раз в&nbsp;день при открытии
            <Switch
              checked={!!settings.automatic}
              disabled={busy}
              onCheckedChange={(automatic) => storeReportSettings({ ...settings, automatic })}
            />
          </label>
          <p className="text-xs text-muted-foreground">
            При первом открытии за&nbsp;день с&nbsp;интернетом. Закрытое приложение
            не&nbsp;отправляет сообщения. После неясной ошибки проверьте чат и&nbsp;повторите
            вручную.
          </p>
          <Button
            disabled={busy || !canSend}
            onClick={() =>
              void run(async () => {
                const sent = await sendReport();
                toast(
                  sent
                    ? reportSettings().error
                      ? "Сводка отправлена не всем — проверьте сообщение ниже"
                      : "Сводка отправлена в Telegram"
                    : "Демо и пустой бюджет не отправляются",
                );
              })
            }
          >
            <Send />
            Отправить через бота
          </Button>
          {settings.lastSent && (
            <p className="text-xs text-muted-foreground">
              Последняя отправка: {new Date(settings.lastSent).toLocaleString("ru-RU")}
            </p>
          )}
        </>
      )}
      {(error || settings.error) && (
        <p role="alert" className="text-sm text-destructive">
          {error || settings.error}
        </p>
      )}
    </section>
  );
}
