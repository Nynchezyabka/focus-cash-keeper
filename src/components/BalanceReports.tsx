import { useState, useSyncExternalStore } from "react";
import { Copy, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { makeBalanceReport, reportText } from "@/lib/report";
import {
  checkReportLink,
  disconnectReports,
  emptyReports,
  pairReports,
  reportError,
  reportSettings,
  sendReport,
  storeReportSettings,
  watchReports,
} from "@/lib/report-delivery";
import type { State } from "@/lib/budget";

export function BalanceReports({ s }: { s: State }) {
  const settings = useSyncExternalStore(watchReports, reportSettings, emptyReports);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState(false);
  const report = makeBalanceReport(s, new Date(), !!settings.savings);
  const text = reportText(report);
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
        Остаток, темп изменения и&nbsp;прогноз — без установки приложения у&nbsp;получателя.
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
      <label className="flex items-center justify-between gap-3 text-sm">
        Показывать накопления в&nbsp;сводке
        <Switch
          checked={!!settings.savings}
          onCheckedChange={(savings) => storeReportSettings({ ...settings, savings })}
        />
      </label>
      {!settings.linked ? (
        <>
          <p className="text-sm text-muted-foreground">
            Создайте ссылку и&nbsp;передайте только нужному получателю. Он открывает её
            в&nbsp;Telegram и&nbsp;нажимает «Запустить». Ссылка действует 15 минут. Затем вернитесь
            и&nbsp;проверьте подключение.
          </p>
          <Button disabled={busy} onClick={() => void run(pairReports)}>
            {settings.token ? "Новая ссылка подключения" : "Подключить Telegram"}
          </Button>
          {settings.url && (
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" asChild>
                <a href={settings.url} target="_blank" rel="noopener noreferrer">
                  Открыть бота
                </a>
              </Button>
              <Button
                variant="secondary"
                onClick={() =>
                  void navigator.clipboard
                    .writeText(settings.url ?? "")
                    .then(() => toast("Ссылка скопирована"))
                    .catch(() =>
                      setError("Откройте бота и передайте ссылку получателю через Telegram."),
                    )
                }
              >
                Скопировать ссылку
              </Button>
              <Button
                disabled={busy}
                variant="secondary"
                onClick={() =>
                  void run(async () => {
                    const linked = await checkReportLink();
                    toast(
                      linked
                        ? "Telegram подключён"
                        : "Пока не подключён. Получателю нужно нажать «Запустить» в боте.",
                    );
                  })
                }
              >
                Проверить подключение
              </Button>
            </div>
          )}
        </>
      ) : (
        <>
          <p className="text-sm">Telegram подключён</p>
          <p className="text-xs text-muted-foreground">
            В&nbsp;Telegram и&nbsp;сервис отправки уходит только показанная сводка, не&nbsp;весь
            бюджет и&nbsp;не&nbsp;переписка. В&nbsp;сервисе текст не&nbsp;хранится. Получатель может
            остановить сообщения командой /stop.
          </p>
          <label className="flex items-center justify-between gap-3 text-sm">
            Отправлять раз в&nbsp;день при открытии
            <Switch
              checked={!!settings.automatic}
              onCheckedChange={(automatic) => storeReportSettings({ ...settings, automatic })}
            />
          </label>
          <p className="text-xs text-muted-foreground">
            При первом открытии за&nbsp;день с&nbsp;интернетом. При закрытом приложении сообщения
            не&nbsp;отправляются. После ошибки проверьте Telegram и&nbsp;повторите вручную.
          </p>
          {settings.lastSent && (
            <p className="text-xs text-muted-foreground">
              Последняя отправка: {new Date(settings.lastSent).toLocaleString("ru-RU")}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={busy || !!s.demo}
              onClick={() =>
                void run(async () => {
                  const sent = await sendReport(false, report);
                  toast(sent ? "Сводка отправлена в Telegram" : "Пустой бюджет не отправляется");
                })
              }
            >
              <Send />
              Отправить сводку
            </Button>
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => {
                if (confirm("Отключить отправку сводок этому получателю?"))
                  void run(disconnectReports);
              }}
            >
              Отключить Telegram
            </Button>
          </div>
        </>
      )}
      {(error || settings.error) && (
        <p role="alert" className="text-sm text-destructive">
          {error || settings.error}
        </p>
      )}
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
    </section>
  );
}
