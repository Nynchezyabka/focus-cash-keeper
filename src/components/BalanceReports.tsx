import { useState, useSyncExternalStore, type ReactNode } from "react";
import { Check, Copy, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { makeBalanceReport, reportText, resolveSections, SECTIONS, shareLink } from "@/lib/report";
import {
  addChat,
  chooseRecipient,
  checkRecipients,
  connectBot,
  disconnectBot,
  emptyReports,
  loadChats,
  reportError,
  reportSettings,
  saveRelayUrl,
  sendReport,
  sendTestMessage,
  storeReportSettings,
  watchReports,
} from "@/lib/report-delivery";
import { maskToken } from "@/lib/telegram";
import type { State } from "@/lib/budget";

/** A numbered setup step that shows at a glance whether it is already done. */
function Step({
  n,
  done,
  title,
  children,
}: {
  n: number;
  done: boolean;
  title: string;
  children: ReactNode;
}) {
  return (
    <li aria-label={`Шаг ${n}. ${title}${done ? " — готово" : ""}`} className="flex gap-3">
      <span
        aria-hidden
        className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs font-medium ${done ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}
      >
        {done ? <Check className="h-3.5 w-3.5" /> : n}
      </span>
      <div className="min-w-0 flex-1 space-y-2">
        <h3 className="text-sm font-medium">{title}</h3>
        {children}
      </div>
    </li>
  );
}

export function BalanceReports({ s }: { s: State }) {
  const settings = useSyncExternalStore(watchReports, reportSettings, emptyReports);
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState(false);
  const [token, setToken] = useState("");
  const [chatId, setChatId] = useState("");
  const [relayDraft, setRelayDraft] = useState<string | null>(null);
  const relayInput = relayDraft ?? (settings.relayUrl ?? "");
  const sections = resolveSections(settings.sections);
  const report = makeBalanceReport(s, new Date(), sections.savings);
  const text = reportText(report, sections);
  const chats = settings.chats ?? [];
  const chosen = chats.some((c) => c.on);
  const ready = !!settings.token && chosen;
  const botLink = settings.bot?.username ? `https://t.me/${settings.bot.username}` : "";
  const canSend =
    !s.demo && !!(s.balance || s.cash || s.txs.length || s.incomes.length || s.obligations.length);
  const run = async (action: () => Promise<unknown>, sending = false) => {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError(reportError(e, sending));
    } finally {
      setBusy(false);
    }
  };
  const tokenField = (
    <>
      <Input
        type="password"
        autoComplete="off"
        spellCheck={false}
        aria-label="Токен бота"
        value={token}
        onChange={(e) => setToken(e.target.value)}
        placeholder="Вставьте токен из @BotFather"
      />
      <Button
        variant="secondary"
        disabled={busy || !token.trim()}
        onClick={() =>
          void run(async () => {
            await connectBot(token);
            setToken("");
            toast("Бот подключён");
          })
        }
      >
        {settings.token ? "Заменить бота" : "Подключить бота"}
      </Button>
    </>
  );
  return (
    <div className="space-y-4">
      <section
        aria-label="Сводка баланса"
        className="space-y-3 rounded-2xl bg-card p-4 shadow-soft"
      >
        <h2 className="text-base font-medium">Разовая отправка</h2>
        <p className="text-sm text-muted-foreground">
          Настройка не&nbsp;нужна: нажмите кнопку, выберите чат в&nbsp;Telegram и&nbsp;подтвердите
          отправку.
        </p>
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
            Скопировать
          </Button>
        </div>
        {!canSend && (
          <p className="text-xs text-muted-foreground">
            Демо и&nbsp;пустой бюджет не&nbsp;отправляются.
          </p>
        )}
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
          <summary className="cursor-pointer text-sm">Разделы сводки</summary>
          <div className="grid grid-cols-1 gap-3 pt-3 sm:grid-cols-2">
            {SECTIONS.map(([key, label]) => (
              <label key={key} className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={sections[key]}
                  onCheckedChange={(v) =>
                    storeReportSettings({
                      ...settings,
                      sections: { ...sections, [key]: v === true },
                    })
                  }
                />
                {label}
              </label>
            ))}
          </div>
        </details>
        <p className="text-xs text-muted-foreground">
          По&nbsp;умолчанию — текущее состояние и&nbsp;известные события. Сценарий по&nbsp;прошлому
          темпу можно включить в&nbsp;разделах сводки; он&nbsp;не&nbsp;предсказывает повторение
          закупок.
        </p>
      </section>

      <section
        aria-label="Отправка через своего бота"
        className="space-y-4 rounded-2xl bg-card p-4 shadow-soft"
      >
        <div className="space-y-1">
          <h2 className="text-base font-medium">Отправлять автоматически — необязательно</h2>
          <p className="text-sm text-muted-foreground">
            Свой бот присылает сводку раз в&nbsp;день. Настраивает владелец бюджета; получателю
            достаточно один раз написать боту.
          </p>
        </div>
        <div role="status" className="space-y-1 rounded-xl border border-border p-3 text-sm">
          <p className="font-medium">
            {!settings.token
              ? "Бот не\u00A0подключён"
              : !chosen
                ? "Бот сохранён — отметьте получателей"
                : settings.testResult?.ok
                  ? "Тест отправлен — проверьте чат в\u00A0Telegram"
                  : "Настройка готова — проверьте отправку тестом"}
          </p>
          {ready && <p className="text-muted-foreground">Получатели: {chats.filter((c) => c.on).map((c) => c.name).join(", ")}</p>}
          {settings.testResult && <>
            <p>{settings.testResult.text}</p>
            <p className="text-xs text-muted-foreground">Проверка: {new Date(settings.testResult.at).toLocaleString("ru-RU")}. Это результат прошлой попытки, не постоянная проверка связи.</p>
          </>}
        </div>
        {settings.token && (
          <div className="space-y-1.5">
            <Button
              variant="secondary"
              disabled={busy || !chosen}
              onClick={() =>
                void run(async () => {
                  if (
                    settings.testResult?.uncertain &&
                    !confirm("Тест мог уже прийти. Проверьте Telegram. Отправить тест ещё раз?")
                  )
                    return;
                  setTesting(true);
                  try {
                    await sendTestMessage();
                  } finally {
                    setTesting(false);
                  }
                }, true)
              }
            >
              <Send />
              {testing ? "Отправляем тест…" : "Отправить тестовое сообщение"}
            </Button>
            <p className="text-xs text-muted-foreground">
              Тест отправляет только короткое сообщение отмеченным получателям, без&nbsp;сумм
              и&nbsp;данных бюджета.
            </p>
          </div>
        )}
        <ol className="space-y-5">
          <Step n={1} done={!!settings.token} title="Подключить бота">
            {settings.token ? (
              <>
                <p className="break-words text-sm">
                  {settings.bot?.name ?? "Бот"}
                  {settings.bot?.username ? ` · @${settings.bot.username}` : ""} ·{" "}
                  {maskToken(settings.token)}
                </p>
                <details>
                  <summary className="cursor-pointer text-sm text-muted-foreground">
                    Заменить или отключить
                  </summary>
                  <div className="space-y-2 pt-2">
                    {tokenField}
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
                      Отключить бота
                    </Button>
                  </div>
                </details>
              </>
            ) : (
              <>
                <p className="text-sm text-muted-foreground">
                  В&nbsp;Telegram откройте{" "}
                  <a
                    href="https://t.me/BotFather"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline"
                  >
                    @BotFather
                  </a>
                  , отправьте /newbot и&nbsp;придумайте боту имя. В&nbsp;ответ придёт длинный код —
                  токен. Вставьте его сюда; можно всё сообщение целиком.
                </p>
                <p className="text-sm text-muted-foreground">
                  Бот уже есть на&nbsp;другом устройстве? Новый не&nbsp;нужен: в&nbsp;@BotFather
                  отправьте /mybots, выберите бота и&nbsp;«API Token» — вставьте тот&nbsp;же токен.
                </p>
                {tokenField}
              </>
            )}
          </Step>
          {settings.token && (
            <Step n={2} done={chosen} title="Выбрать получателей">
              <p className="text-sm text-muted-foreground">
                Каждый получатель открывает бота и&nbsp;нажимает «Запустить» или отправляет /start.
                На /start этот бот не отвечает — это нормально: он только отправляет сообщения по запросу приложения. Бот не&nbsp;может написать первым. Затем нажмите «Найти чаты» и&nbsp;отметьте, кому
                слать.
              </p>
              {botLink && (
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" asChild>
                    <a href={botLink} target="_blank" rel="noopener noreferrer">
                      Открыть бота
                    </a>
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() =>
                      void navigator.clipboard
                        .writeText(botLink)
                        .then(() => toast("Ссылка скопирована — отправьте её получателю"))
                        .catch(() => setError(`Ссылка на бота: ${botLink}`))
                    }
                  >
                    <Copy />
                    Ссылка для получателя
                  </Button>
                </div>
              )}
              <Button
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const count = await loadChats();
                    if (!count)
                      setError(
                        "Telegram не показал новых сообщений боту. Получателю нужно написать боту ещё раз, затем снова нажмите «Найти чаты».",
                      );
                  })
                }
              >
                Найти чаты
              </Button>
              {chats.map((chat) => (
                <label key={chat.id} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={chat.on}
                    disabled={busy}
                    onCheckedChange={(on) => chooseRecipient(chat.id, on === true)}
                  />
                  <span className="min-w-0 break-words">
                    {chat.name} <span className="sr-only">ID чата {chat.id}</span>
                  </span>
                </label>
              ))}
              <p className="text-xs text-muted-foreground">
                Telegram хранит сообщения для бота не&nbsp;дольше суток. Если человека нет
                в&nbsp;списке — пусть напишет боту ещё раз.
              </p>
              <details>
                <summary className="cursor-pointer text-sm text-muted-foreground">
                  Не нашли нужный чат?
                </summary>
                <div className="space-y-2 pt-2">
                  <p className="text-xs text-muted-foreground">
                    Сначала попросите получателя отправить /start именно этому боту и&nbsp;нажмите
                    «Найти чаты». Если чат уже найден на&nbsp;другом устройстве, можно перенести его
                    ID вручную. ID — технический адрес получателя, а&nbsp;не&nbsp;номер телефона.
                    Для найденного чата вводить его повторно не&nbsp;нужно. Бот всё равно
                    не&nbsp;напишет человеку, который его не&nbsp;запустил.
                  </p>
                  {chats.length > 0 && (
                    <ul className="space-y-1 text-xs text-muted-foreground">
                      {chats.map((chat) => (
                        <li key={chat.id}>
                          {chat.name}: ID {chat.id}
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="flex gap-2">
                    <Input
                      inputMode="numeric"
                      aria-label="ID чата с другого устройства"
                      placeholder="ID чата"
                      value={chatId}
                      onChange={(e) => setChatId(e.target.value)}
                    />
                    <Button
                      variant="secondary"
                      disabled={busy || !chatId.trim()}
                      onClick={() =>
                        void run(async () => {
                          await addChat(chatId);
                          setChatId("");
                          toast("Получатель добавлен");
                        })
                      }
                    >
                      Добавить
                    </Button>
                  </div>
                </div>
              </details>
            </Step>
          )}
          {ready && (
            <Step n={3} done={!!settings.automatic} title="Включить отправку">
              <label className="flex items-center justify-between gap-3 text-sm">
                Отправлять раз в&nbsp;день
                <Switch
                  checked={!!settings.automatic}
                  disabled={busy}
                  onCheckedChange={(automatic) => storeReportSettings({ ...settings, automatic })}
                />
              </label>
              <p className="text-xs text-muted-foreground">
                Сводка уходит, когда вы первый раз за&nbsp;день открываете приложение
                с&nbsp;интернетом. Закрытое приложение ничего не&nbsp;отправляет.
              </p>
              <Button
                variant="secondary"
                disabled={busy || !canSend}
                onClick={() =>
                  void run(async () => {
                    if (
                      settings.uncertainDelivery &&
                      !confirm(
                        "Прошлая сводка могла уже прийти. Проверьте Telegram. Отправить ещё раз?",
                      )
                    )
                      return;
                    const sent = await sendReport();
                    toast(
                      sent
                        ? reportSettings().error
                          ? "Сводка отправлена не всем — проверьте сообщение ниже"
                          : "Сводка отправлена в Telegram"
                        : "Демо и пустой бюджет не отправляются",
                    );
                  }, true)
                }
              >
                <Send />
                {settings.uncertainDelivery ? "Отправить ещё раз" : "Отправить сейчас"}
              </Button>
              {settings.lastSent && (
                <p className="text-xs text-muted-foreground">
                  Последняя отправка: {new Date(settings.lastSent).toLocaleString("ru-RU")}
                </p>
              )}
            </Step>
          )}
        </ol>
        {settings.token && (
          <div className="space-y-2 border-t border-border pt-3">
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const result = await checkRecipients();
                  toast(
                    result.count
                      ? `Бот отвечает. Telegram нашёл выбранные чаты: ${result.count}. Сводка не отправлялась.`
                      : "Бот отвечает. Теперь выберите получателей. Сводка не отправлялась.",
                  );
                })
              }
            >
              Проверить бота и получателей
            </Button>
            <p className="text-xs text-muted-foreground">
              Проверяет ответ Telegram без отправки сводки. Это не&nbsp;подтверждение доставки
              прошлой попытки — её&nbsp;можно проверить только в&nbsp;чате.
            </p>
          </div>
        )}
        {(error || settings.error) && (
          <p role="alert" className="text-sm text-destructive">
            {error || settings.error}
          </p>
        )}
        <div className="space-y-1 border-t border-border pt-3 text-xs text-muted-foreground">
          <details className="pb-2">
            <summary className="cursor-pointer text-sm text-foreground">
              {settings.relayUrl
                ? "Связь без VPN (пересыльщик включён)"
                : "Связь без VPN (пересыльщик Яндекс Cloud)"}
            </summary>
            <div className="space-y-2 pt-2">
              <p className="text-xs text-muted-foreground">
                Если Telegram недоступен без&nbsp;VPN, вставьте ссылку на&nbsp;свою функцию
                в&nbsp;Яндекс Cloud — запросы бота пойдут через неё. Ссылка хранится только
                на&nbsp;этом устройстве.
              </p>
              <Input
                type="url"
                autoComplete="off"
                spellCheck={false}
                aria-label="Ссылка на пересыльщик Яндекс Cloud"
                placeholder="https://functions.yandexcloud.net/..."
                value={relayInput}
                onChange={(e) => setRelayDraft(e.target.value)}
              />
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  disabled={busy || relayInput.trim() === (settings.relayUrl ?? "")}
                  onClick={() => {
                    setError("");
                    try {
                      saveRelayUrl(relayInput);
                      const saved = reportSettings().relayUrl ?? "";
                      setRelayDraft(null);
                      toast(saved ? "Пересыльщик сохранён" : "Пересыльщик отключён");
                    } catch (e) {
                      setError(reportError(e, false));
                    }
                  }}
                >
                  Сохранить
                </Button>
                {settings.relayUrl && (
                  <Button
                    variant="ghost"
                    disabled={busy}
                    onClick={() => {
                      setError("");
                      saveRelayUrl("");
                      setRelayDraft(null);
                      toast("Пересыльщик отключён");
                    }}
                  >
                    Убрать
                  </Button>
                )}
              </div>
            </div>
          </details>
          <p>
            Телефон и&nbsp;компьютер настраиваются отдельно: токен и&nbsp;получатели хранятся только
            на&nbsp;том устройстве, где их&nbsp;ввели, и&nbsp;не&nbsp;попадают в&nbsp;копии
            и&nbsp;синхронизацию. Бот при этом один.
          </p>
          <p>
            Ежедневную отправку включайте на&nbsp;одном устройстве — иначе сводка придёт
            с&nbsp;каждого.
          </p>
          <p>
            Сводка приходит обычным сообщением Telegram — это не&nbsp;зашифрованная копия бюджета.
            Если устройство потеряно — замените токен в&nbsp;@BotFather командой /revoke.
          </p>
        </div>
      </section>
    </div>
  );
}
