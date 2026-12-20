import { Link, createFileRoute } from "@tanstack/react-router";
import { aiName, detectService } from "@/lib/parse";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { APP_VERSION, checkForUpdates, hardReload, updatesSupported } from "@/lib/pwa";
import { Download, Upload, ShieldCheck, ChevronRight, RefreshCw, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { getTheme, setTheme, type Theme } from "@/lib/theme";
import { WhatsNew } from "@/components/WhatsNew";
import { Shell, meta } from "@/components/Shell";
import { undoable } from "@/components/Undo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  FUTURE_SCHEMA_ERROR,
  MIN_DAILY,
  avgLifeDaily,
  dayKey,
  getState,
  migrateState,
  replaceState,
  setState,
  type AiSettings,
  type State,
} from "@/lib/budget";
import { Switch } from "@/components/ui/switch";
import { getFamily } from "@/lib/family";
import { AiModels } from "@/components/AiModels";
import { validSchedule } from "@/lib/loan-schedule";
import { validDebtFee } from "@/lib/debt-fee";
import { BackupVault } from "@/components/BackupVault";
import { exportBackup } from "@/lib/backup";

export const Route = createFileRoute("/settings")({
  head: () =>
    meta(
      "Настройки — Бережный бюджет",
      "Зашифрованные автокопии, восстановление по коду и резервный файл. Настройки личного бюджета.",
    ),
  component: () => <Shell title="Настройки">{(s) => <Settings s={s} />}</Shell>,
});

function Settings({ s }: { s: State }) {
  const file = useRef<HTMLInputElement>(null);
  const [aiOpen, setAiOpen] = useState(false);
  const setAi = (p: Partial<AiSettings>) => setState((x) => ({ ...x, ai: { ...x.ai, ...p } }));
  return (
    <div className="space-y-4">
      <p className="px-1 text-sm text-muted-foreground">Что хотите настроить?</p>
      <SettingsGroup
        id="data"
        title="Сохранность данных"
        subtitle="Копия на случай потери и один бюджет на разных устройствах"
      >
        <div className="rounded-2xl bg-secondary p-4 text-sm text-secondary-foreground">
          <p className="font-medium">Что выбрать?</p>
          <ul className="mt-2 space-y-2">
            <li>
              <b>Сохранить бюджет на всякий случай</b> — скачайте файл. Интернет не&nbsp;нужен.
            </li>
            <li>
              <b>Копия без ручного скачивания</b> — подключите облачную копию и&nbsp;сохраните код
              восстановления отдельно.
            </li>
            <li>
              <b>Пользоваться одним бюджетом на&nbsp;телефоне и&nbsp;компьютере</b> — «Мои
              устройства». Это синхронизация, не&nbsp;замена копии.
            </li>
          </ul>
        </div>
        <section className="space-y-2 rounded-2xl bg-card p-4 shadow-soft">
          <h2 className="text-base font-medium">Файл копии</h2>
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <ShieldCheck className="h-4 w-4" /> Бюджет хранится на устройстве. Очистка данных Chrome
            удаляет локальные копии. Ключ ИИ в файл не попадает.
          </p>
          <p className="text-xs text-muted-foreground">
            {s.lastBackup
              ? `Последняя копия: ${new Date(s.lastBackup).toLocaleDateString("ru-RU", { day: "numeric", month: "long" })}.`
              : "Копию ещё не делали."}{" "}
            Раз в неделю приложение напомнит сохранить файл.
          </p>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="secondary" onClick={exportBackup}>
              <Upload /> Сохранить файл
            </Button>
            <Button variant="secondary" onClick={() => file.current?.click()}>
              <Download /> Загрузить файл
            </Button>
          </div>
          <input
            ref={file}
            type="file"
            accept="application/json"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              try {
                const data = migrateState(JSON.parse(await f.text()));
                const arr = (v: unknown) => v === undefined || Array.isArray(v);
                const num = (v: unknown) =>
                  v === undefined || (typeof v === "number" && Number.isFinite(v));
                if (!data || typeof data !== "object" || !Array.isArray(data.txs))
                  throw new Error();
                if (
                  !data.txs.every(
                    (t) =>
                      t &&
                      typeof t === "object" &&
                      typeof t.amount === "number" &&
                      Number.isFinite(t.amount),
                  )
                )
                  throw new Error();
                const d = data as unknown as Record<string, unknown>;
                if (
                  !num(d["balance"]) ||
                  !num(d["cash"]) ||
                  !arr(d["incomes"]) ||
                  !arr(d["obligations"]) ||
                  !arr(d["categories"])
                )
                  throw new Error();
                if (
                  data.obligations?.some(
                    (o) =>
                      o.schedule !== undefined &&
                      (!Array.isArray(o.schedule) || !validSchedule(o.schedule)),
                  )
                )
                  throw new Error();
                if (
                  data.obligations?.some((o) => o.debtFee !== undefined && !validDebtFee(o.debtFee))
                )
                  throw new Error();
                const prev = getState();
                try {
                  localStorage.setItem("budget-backup-before-import", JSON.stringify(prev));
                } catch {
                  /* нет места — отмена всё равно есть */
                }
                replaceState({ ...data, ai: prev.ai });
                undoable("Данные загружены", () => replaceState(prev));
              } catch (error) {
                toast(
                  error instanceof Error && error.message === FUTURE_SCHEMA_ERROR
                    ? "Эта копия сделана более новой версией приложения. Обновите приложение"
                    : "Не получилось прочитать файл",
                );
              }
              e.target.value = "";
            }}
          />
        </section>
        <details id="vault" className="rounded-2xl bg-card p-4 shadow-soft">
          <summary className="cursor-pointer text-base font-medium">Облачная копия</summary>
          <BackupVault />
        </details>
        <Link
          to="/devices"
          className="flex items-center justify-between gap-2 rounded-2xl bg-card p-4 shadow-soft"
        >
          <span>
            <span className="block text-base font-medium">Мои устройства</span>
            <span className="text-xs text-muted-foreground">
              Один бюджет на телефоне и компьютере, зашифрованно
            </span>
          </span>
          <ChevronRight className="h-5 w-5 text-muted-foreground" aria-hidden />
        </Link>
      </SettingsGroup>
      <SettingsGroup title="Обмен и Telegram" subtitle="Сводка, получатели и семейная картина">
        <Link
          to="/reports"
          className="flex items-center justify-between gap-2 rounded-2xl bg-card p-4 shadow-soft"
        >
          <span>
            <span className="block text-base font-medium">Сводка в Telegram</span>
            <span className="text-xs text-muted-foreground">
              Отправить самой или подключить своего бота
            </span>
          </span>
          <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
        </Link>
        <Link
          to="/family"
          search={{ join: undefined }}
          className="flex items-center justify-between rounded-2xl bg-card p-4 shadow-soft"
        >
          <span>
            <span className="block text-base font-medium">Семейный доступ</span>
            <span className="text-xs text-muted-foreground">Общая картина бюджетов по коду</span>
          </span>
          <ChevronRight className="h-5 w-5 text-muted-foreground" />
        </Link>
      </SettingsGroup>
      <SettingsGroup
        id="ai"
        title="Помощник и распознавание"
        subtitle="Свой ИИ, имя и поведение Помощника"
      >
        <section className="space-y-3 rounded-2xl bg-card p-4 shadow-soft">
          <h2 className="text-base font-medium">Распознавание трат и Помощник</h2>
          <div className="rounded-xl bg-secondary p-3 text-sm text-secondary-foreground">
            <p className="font-medium">
              {s.ai.apiKey.trim()
                ? `Свой ключ: ${detectService(s.ai.apiKey)?.name ?? "сервис не определён"}`
                : "Сейчас без ИИ"}
            </p>
            <p className="mt-1 text-xs">
              {s.ai.apiKey.trim()
                ? "Ключ указан. Проверить соединение можно в дополнительных настройках ниже."
                : "Простые траты вроде «такси 450» распознаются без интернета. Для диалога с Помощником и разбора изображений нужен свой ключ ИИ."}
            </p>
          </div>
          <details open={aiOpen} onToggle={(e) => setAiOpen(e.currentTarget.open)}>
            <summary className="cursor-pointer text-sm font-medium">
              {s.ai.apiKey.trim() ? "Изменить ключ ИИ" : "Подключить свой ИИ — необязательно"}
            </summary>
            <div className="space-y-3 pt-3">
              <p className="text-sm text-muted-foreground">
                Когда вы пишете «такси 450, кофе 380», приложение раскладывает это на отдельные
                траты.
              </p>
              <Input
                type="password"
                autoComplete="off"
                aria-label="Ключ ИИ"
                placeholder="Вставьте ваш API-ключ (необязательно)"
                value={s.ai.apiKey}
                onChange={(e) => {
                  const apiKey = e.target.value;
                  const changed = detectService(apiKey)?.name !== detectService(s.ai.apiKey)?.name;
                  setAi({ apiKey, ...(changed ? { model: "", advisorModel: "" } : {}) });
                }}
              />
              {(() => {
                const svc = detectService(s.ai.apiKey);
                if (svc)
                  return (
                    <p className="text-sm text-primary">
                      Ключ похож на ключ {svc.name}. Это ещё не проверка связи.
                    </p>
                  );
                if (s.ai.apiKey.trim())
                  return (
                    <p className="text-sm text-muted-foreground">
                      Не узнаю этот ключ. Подходят ключи OpenAI, OpenRouter, Google Gemini, Groq,
                      Anthropic, DeepSeek, xAI. Также Claude n Codex.
                    </p>
                  );
                return null;
              })()}
              <p className="text-xs text-muted-foreground">
                Ключ сохраняется в этом браузере, не попадает в копии бюджета и синхронизацию.
                Запросы идут в выбранный вами сервис. Расходы зависят от его тарифа; лимит задаётся
                в кабинете сервиса.
              </p>
            </div>
          </details>
          <label className="block space-y-1 text-sm">
            <span>Имя Помощника</span>
            <Input
              maxLength={30}
              placeholder="Помощник"
              value={s.advisorName ?? ""}
              onChange={(e) => setState((x) => ({ ...x, advisorName: e.target.value }))}
            />
          </label>
          <label className="flex items-center justify-between gap-2 text-sm">
            <span>
              Помощник пишет первым
              <span className="block text-xs text-muted-foreground">
                Раз в день, если есть повод. Без уведомлений.
              </span>
            </span>
            <Switch
              checked={s.advisorInitiative !== false}
              onCheckedChange={(v) => setState((x) => ({ ...x, advisorInitiative: v }))}
            />
          </label>
          {getFamily() && (
            <label className="flex items-center justify-between gap-2 text-sm">
              <span>Не показывать Помощнику цифры семьи</span>
              <Switch
                checked={!!s.advisorNoFamily}
                onCheckedChange={(v) => setState((x) => ({ ...x, advisorNoFamily: v }))}
              />
            </label>
          )}
          {aiName(s.ai) && (
            <div className="space-y-2">
              <p className="text-sm">Когда звать ИИ</p>
              <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1 text-xs">
                {(
                  [
                    ["auto", "Экономно"],
                    ["always", "Всегда"],
                  ] as const
                ).map(([m, l]) => (
                  <button
                    key={m}
                    onClick={() => setAi({ mode: m })}
                    className={`rounded-lg py-2 ${(s.ai.mode ?? "auto") === m ? "bg-card text-foreground shadow-soft" : "text-muted-foreground"}`}
                  >
                    {l}
                  </button>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                {(s.ai.mode ?? "auto") === "auto"
                  ? "Знакомые слова приложение разбирает само. ИИ зовётся, только если встретилось новое слово. Сохранённые траты запоминаются — в следующий раз ИИ не нужен."
                  : "Каждый список отправляется в ИИ. Точнее для сложных фраз, но тратит больше запросов."}
              </p>
            </div>
          )}
          <details>
            <summary className="cursor-pointer text-sm text-muted-foreground">
              Модели, отдельный ключ и проверка связи
            </summary>
            <AiModels ai={s.ai} onChange={setAi} />
          </details>
          {s.ai.apiKey && (
            <Button variant="ghost" size="sm" onClick={() => setAi({ apiKey: "" })}>
              Убрать ключ
            </Button>
          )}
        </section>
      </SettingsGroup>
      <SettingsGroup title="Бюджет и оформление" subtitle="Дневной ориентир, категории и тема">
        <section className="space-y-2 rounded-2xl bg-card p-4 shadow-soft">
          <h2 className="text-base font-medium">Минимум на жизнь</h2>
          <p className="text-sm text-muted-foreground">
            Сколько рублей в день оставлять на еду и базовые нужды, даже если на ближайшие платежи
            не хватает. По умолчанию {MIN_DAILY} ₽.
          </p>
          <Input
            type="number"
            inputMode="numeric"
            min={0}
            placeholder={String(MIN_DAILY)}
            value={s.minDaily ?? ""}
            onChange={(e) => {
              const v = e.target.value;
              setState((x) => ({ ...x, minDaily: v === "" ? undefined : Math.max(0, Number(v)) }));
            }}
          />
        </section>
        <section className="space-y-2 rounded-2xl bg-card p-4 shadow-soft">
          <h2 className="text-base font-medium">Комфортная норма дня</h2>
          <p className="text-sm text-muted-foreground">
            Больше этой суммы в&nbsp;день не&nbsp;показывается: лишние деньги до&nbsp;дохода
            спокойно остаются в&nbsp;«Отложено на&nbsp;платежи». Пусто&nbsp;— без ограничения.
          </p>
          <Input
            type="number"
            inputMode="numeric"
            min={0}
            placeholder="Без ограничения"
            value={s.comfortDaily ?? ""}
            onChange={(e) => {
              const v = e.target.value;
              setState((x) => ({
                ...x,
                comfortDaily: v === "" ? undefined : Math.max(0, Number(v)),
              }));
            }}
          />
          {avgLifeDaily(s) > 0 && (
            <button
              type="button"
              className="text-sm text-primary underline-offset-2 hover:underline"
              onClick={() => setState((x) => ({ ...x, comfortDaily: avgLifeDaily(x) }))}
            >
              Подставить по&nbsp;тратам за&nbsp;30&nbsp;дней:{" "}
              {avgLifeDaily(s).toLocaleString("ru-RU")}&nbsp;₽
            </button>
          )}
        </section>
        <section className="rounded-2xl bg-card p-4 shadow-soft">
          <label className="flex items-center justify-between gap-3">
            <span>
              <span className="block text-base font-medium">Переносить остаток дня</span>
              <span className="block text-sm text-muted-foreground">
                Не потраченное добавляется к&nbsp;следующему дню, но не&nbsp;выше двух дневных норм.
                Перерасход распределяется на&nbsp;дни до&nbsp;дохода.
              </span>
            </span>
            <Switch
              checked={!!s.dailyCarry}
              onCheckedChange={(v) =>
                setState((x) => ({ ...x, dailyCarry: v, carryLog: undefined }))
              }
            />
          </label>
        </section>
        <Appearance />
        <Link
          to="/categories"
          className="flex items-center justify-between rounded-2xl bg-card p-4 shadow-soft"
        >
          <span>
            <span className="block text-base font-medium">Категории</span>
            <span className="text-xs text-muted-foreground">Свои названия, иконки и цвета</span>
          </span>
          <ChevronRight className="h-5 w-5 text-muted-foreground" />
        </Link>
      </SettingsGroup>
      <SettingsGroup title="О приложении" subtitle="Обновления и обратная связь">
        <Updates />

        <Link
          to="/feedback"
          className="flex items-center justify-between rounded-2xl bg-card p-4 shadow-soft"
        >
          <span>
            <span className="text-base font-medium">Предложить идею</span>
            <br />
            <span className="text-sm text-muted-foreground">
              Идея, неудобство или вопрос — автору
            </span>
          </span>
          <ChevronRight className="h-5 w-5 text-muted-foreground" />
        </Link>
      </SettingsGroup>
    </div>
  );
}

function SettingsGroup({
  id,
  title,
  subtitle,
  children,
}: {
  id?: string;
  title: string;
  subtitle: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const reveal = () => {
      const hash = window.location.hash.slice(1);
      if (!id || (hash !== id && !(id === "data" && hash === "vault"))) return;
      const section = ref.current;
      if (!section) return;
      section.open = true;
      const vault = hash === "vault" ? section.querySelector<HTMLDetailsElement>("#vault") : null;
      if (vault) vault.open = true;
      (vault ?? section).scrollIntoView({ block: "start" });
    };
    reveal();
    window.addEventListener("hashchange", reveal);
    return () => window.removeEventListener("hashchange", reveal);
  }, [id]);
  return (
    <details
      ref={ref}
      id={id}
      aria-label={title}
      className="group rounded-2xl border border-border bg-card shadow-soft"
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-4 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">
          <span className="block text-base font-medium">{title}</span>
          <span className="mt-1 block text-xs text-muted-foreground">{subtitle}</span>
        </span>
        <ChevronRight
          className="h-5 w-5 shrink-0 text-muted-foreground transition-transform group-open:rotate-90"
          aria-hidden
        />
      </summary>
      <div className="space-y-3 border-t border-border p-3">{children}</div>
    </details>
  );
}

function Appearance() {
  const [t, setT] = useState<Theme>("system");
  useEffect(() => setT(getTheme()), []);
  return (
    <section className="space-y-2 rounded-2xl bg-card p-4 shadow-soft">
      <h2 className="text-base font-medium">Оформление</h2>
      <div className="grid grid-cols-3 gap-1 rounded-xl bg-muted p-1 text-xs">
        {(
          [
            ["light", "Дневная"],
            ["dark", "Ночная"],
            ["system", "Как в телефоне"],
          ] as const
        ).map(([m, l]) => (
          <button
            key={m}
            onClick={() => {
              setTheme(m);
              setT(m);
            }}
            className={`rounded-lg py-2 ${t === m ? "bg-card text-foreground shadow-soft" : "text-muted-foreground"}`}
          >
            {l}
          </button>
        ))}
      </div>
    </section>
  );
}

function Updates() {
  const [checking, setChecking] = useState(false);
  const [news, setNews] = useState(false);
  return (
    <section className="space-y-2 rounded-2xl bg-card p-4 shadow-soft">
      <h2 className="text-base font-medium">Обновления</h2>
      <p className="text-xs text-muted-foreground">
        Приложение обновляется само, когда есть интернет. Если что-то выглядит по-старому — нажмите
        кнопку.
      </p>
      <div className="grid grid-cols-2 gap-2">
        <Button
          variant="secondary"
          disabled={checking}
          onClick={async () => {
            if (!updatesSupported()) {
              toast("Проверка работает в установленном приложении, а не в окне редактора");
              return;
            }
            setChecking(true);
            const r = await checkForUpdates();
            setChecking(false);
            toast(
              r === "updating"
                ? "Есть новая версия — перезапускаю"
                : r === "current"
                  ? "У вас последняя версия"
                  : "Нет интернета, попробуйте позже",
            );
          }}
        >
          <RefreshCw className={checking ? "animate-spin" : ""} />{" "}
          {checking ? "Проверяю…" : "Проверить"}
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            if (confirm("Перезагрузить начисто? Деньги, планы и категории сохранятся."))
              void hardReload();
          }}
        >
          <RotateCcw /> Начисто
        </Button>
      </div>
      <button className="text-xs text-muted-foreground underline" onClick={() => setNews(true)}>
        Версия {APP_VERSION} · что нового
      </button>
      <WhatsNew open={news} onClose={() => setNews(false)} />
    </section>
  );
}
