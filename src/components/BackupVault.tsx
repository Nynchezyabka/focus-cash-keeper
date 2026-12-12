import { useState, useSyncExternalStore } from "react";
import { Cloud, Copy, Download, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  backupError,
  backupLink,
  disconnectBackup,
  enableBackup,
  exportBackup,
  formatBackupCode,
  loadBackups,
  newBackupCode,
  restoreBackup,
  saveBackup,
  watchBackup,
  type BackupCopy,
} from "@/lib/backup";

export function BackupVault() {
  const link = useSyncExternalStore(watchBackup, backupLink, () => null);
  const [code, setCode] = useState("");
  const [draft, setDraft] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<{ rev: number; copies: BackupCopy[] } | null>(null);
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError(backupError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="space-y-3 border-y border-border py-4">
      <h2 className="flex items-center gap-2 text-base font-medium">
        <Cloud className="h-5 w-5" />
        Облачный сейф
      </h2>
      <p className="text-sm text-muted-foreground">
        Копии зашифрованы на&nbsp;устройстве. Код храните отдельно: без него восстановить бюджет
        нельзя. Ключи ИИ в&nbsp;копии не&nbsp;попадают.
      </p>
      {link ? (
        <>
          <p className="text-sm">
            {link.lastSaved
              ? `Сохранено: ${new Date(link.lastSaved).toLocaleString("ru-RU")}`
              : "Первая копия ещё не сохранена"}
          </p>
          <p className="text-xs text-muted-foreground">
            Сохранение после изменений и&nbsp;каждый день, пока приложение открыто и&nbsp;есть сеть.
            Ежедневные копии — за&nbsp;30 дней. При закрытом приложении сохранение продолжится при
            следующем запуске.
          </p>
          {link.error && (
            <p role="alert" className="text-sm text-destructive">
              {link.error}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              disabled={busy || link.paused}
              onClick={() => void run(saveBackup)}
            >
              <RefreshCw />
              Сохранить сейчас
            </Button>
            <Button
              variant="secondary"
              onClick={() =>
                void navigator.clipboard
                  .writeText(formatBackupCode(link.code))
                  .then(() => toast("Код скопирован"))
                  .catch(() => {
                    setDraft(link.code);
                  })
              }
            >
              <Copy />
              Код
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                if (
                  confirm(
                    "Отключить автокопии на этом устройстве? Копии в сейфе останутся, код понадобится для восстановления.",
                  )
                )
                  disconnectBackup();
              }}
            >
              Отключить
            </Button>
          </div>
        </>
      ) : (
        <Button
          disabled={busy}
          onClick={() => {
            setDraft(newBackupCode());
            setConfirmed(false);
          }}
        >
          Создать сейф
        </Button>
      )}
      {draft && (
        <div className="space-y-3">
          <p className="break-all font-mono text-sm select-all">{formatBackupCode(draft)}</p>
          <Button
            variant="secondary"
            onClick={() =>
              void navigator.clipboard
                .writeText(formatBackupCode(draft))
                .then(() => toast("Код скопирован"))
                .catch(() => toast("Выделите и скопируйте код вручную"))
            }
          >
            <Copy />
            Скопировать код
          </Button>
          {!link && (
            <>
              <label className="flex items-center justify-between gap-3 text-sm">
                Я сохранила код вне приложения
                <Switch checked={confirmed} onCheckedChange={setConfirmed} />
              </label>
              <Button
                disabled={!confirmed || busy}
                onClick={() =>
                  void run(async () => {
                    await enableBackup(draft);
                    setDraft("");
                  })
                }
              >
                Включить автокопии
              </Button>
            </>
          )}
        </div>
      )}
      <h3 className="pt-2 text-sm font-medium">Восстановить по&nbsp;коду</h3>
      <Input
        aria-label="Код восстановления"
        placeholder="Код восстановления"
        value={code}
        autoComplete="off"
        onChange={(e) => {
          setCode(e.target.value);
          setResult(null);
        }}
      />
      <Button
        variant="secondary"
        disabled={busy || !code.trim()}
        onClick={() =>
          void run(async () => {
            setResult(await loadBackups(code));
          })
        }
      >
        Найти копии
      </Button>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {result && (
        <div className="max-h-72 space-y-2 overflow-y-auto">
          {result.copies.map((copy, i) => (
            <div
              key={i}
              className="flex items-center justify-between gap-2 border-b border-border py-2"
            >
              <div className="min-w-0 text-sm">
                <p>
                  {i === 0 ? "Последняя · " : ""}
                  {new Date(copy.savedAt).toLocaleString("ru-RU")}
                </p>
                <p className="text-xs text-muted-foreground">
                  {copy.state.txs.length} операций · {copy.state.incomes.length} доходов ·{" "}
                  {copy.state.obligations.length} платежей
                </p>
              </div>
              <Button
                size="sm"
                disabled={busy}
                onClick={() => {
                  if (
                    confirm(
                      "Заменить текущий бюджет этой копией? Перед заменой текущие данные сохранятся на этом устройстве.",
                    )
                  ) {
                    try {
                      restoreBackup(code, result.rev, copy);
                      setResult(null);
                      setCode("");
                      toast("Бюджет восстановлен");
                    } catch {
                      setError(
                        "Не удалось сохранить текущий бюджет перед заменой. Скачайте файл и повторите.",
                      );
                    }
                  }
                }}
              >
                Восстановить
              </Button>
            </div>
          ))}
        </div>
      )}
      <Button variant="ghost" onClick={exportBackup}>
        <Download />
        Сохранить файл
      </Button>
    </section>
  );
}
