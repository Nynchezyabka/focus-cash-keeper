import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Copy, UserMinus, LogOut, RefreshCw, Trash2, Users, Wifi } from "lucide-react";
import { toast } from "sonner";
import { Shell, meta } from "@/components/Shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getState, rub, useBudget } from "@/lib/budget";
import { goalColor, sharedColor } from "@/lib/colors";
import { contributions, dropFamilyGoals, goalSaved } from "@/lib/goals";
import { familyConfigured } from "@/lib/family-api";
import { ownServer, setOwnServer, validServerUrl } from "@/lib/server";
import {
  familyAvailableToday,
  familyTotals,
  patchFamily,
  setFamily,
  snapshotOf,
  syncFamily,
  useFamily,
  getFamily,
  REMOVED,
  type FamilyLocal,
} from "@/lib/family";

export const Route = createFileRoute("/family")({
  validateSearch: (s: Record<string, unknown>) => ({
    join: typeof s["join"] === "string" ? (s["join"] as string) : undefined,
  }),
  head: () =>
    meta(
      "Семья — Бережный бюджет",
      "Общая картина двух личных бюджетов: сколько свободно сегодня и до ближайшего дохода.",
    ),
  component: () => <Shell title="Семья">{() => <Family />}</Shell>,
});

const ago = (iso?: string) => {
  if (!iso) return "ещё не обновлялось";
  const m = Math.round((Date.now() - +new Date(iso)) / 60000);
  return m < 2
    ? "только что"
    : m < 60
      ? `${m} мин назад`
      : m < 1440
        ? `${Math.round(m / 60)} ч назад`
        : new Date(iso).toLocaleDateString("ru-RU", { day: "numeric", month: "long" });
};

function Family() {
  const f = useFamily();
  const { join } = Route.useSearch();
  const [hashCode, setHashCode] = useState<string | null>(null);
  useEffect(() => {
    void syncFamily();
    const m = window.location.hash.match(/join=([^&]+)/);
    setHashCode(m ? decodeURIComponent(m[1] ?? "") : (join ?? ""));
    // Убираем код из адресной строки и истории
    if (m || join) window.history.replaceState(null, "", "/family");
  }, []);
  const [removed, setRemoved] = useState(false);
  useEffect(() => {
    setRemoved(!f && localStorage.getItem(REMOVED) === "1");
    if (f) localStorage.removeItem(REMOVED);
  }, [f]);
  if (f) return <Joined f={f} />;
  if (hashCode === null) return null;
  return (
    <>
      {removed && (
        <div className="mb-4 flex items-start justify-between gap-2 rounded-2xl bg-secondary p-4 text-sm text-secondary-foreground">
          <span>
            Вас убрали из семьи. Ваш бюджет остался на телефоне, вклады в семейные цели вернулись в
            накопления «Без цели».
          </span>
          <button
            className="text-xs underline"
            onClick={() => {
              localStorage.removeItem(REMOVED);
              setRemoved(false);
            }}
          >
            Понятно
          </button>
        </div>
      )}
      <Setup initialCode={hashCode} />
    </>
  );
}

function Setup({ initialCode }: { initialCode: string }) {
  const [name, setName] = useState("");
  const [code, setCode] = useState(initialCode);
  const [busy, setBusy] = useState(false);
  const run = async (kind: "create" | "join") => {
    if (!name.trim()) {
      toast("Напишите, как вас назвать");
      return;
    }
    setBusy(true);
    try {
      const { api } = await import("@/lib/family-api");
      const snapshot = snapshotOf(getState());
      if (kind === "create") {
        const r = await api.create(name, snapshot);
        setFamily({
          ...r,
          name,
          shareTxs: false,
          dirty: false,
          lastPush: new Date().toISOString(),
        });
      } else {
        const r = await api.join(code, name, snapshot);
        if ("error" in r) {
          toast(
            r.error === "full"
              ? "В этой семье уже много участников"
              : "Код не подошёл. Проверьте его или попросите новый",
          );
          return;
        }
        setFamily({
          ...r,
          name,
          shareTxs: false,
          dirty: false,
          lastPush: new Date().toISOString(),
        });
      }
      void syncFamily();
    } catch {
      const { checkCloud } = await import("@/lib/family-api");
      toast((await checkCloud()).text);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-5">
      {!familyConfigured() && (
        <p className="rounded-2xl bg-secondary p-4 text-sm text-secondary-foreground">
          На этом сайте семейный доступ ещё не настроен. Личный бюджет работает полностью. Чтобы
          включить семью, подключите свой сервер внизу страницы — шаги в README.
        </p>
      )}
      <p className="text-sm text-muted-foreground">
        Каждый ведёт свой бюджет на своём телефоне. Здесь будет общая картина двух бюджетов. Ничего
        не объединяется и не заменяется.
      </p>
      <Input
        placeholder="Как вас назвать?"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <section className="space-y-2 rounded-2xl bg-card p-4 shadow-soft">
        <h2 className="font-display text-lg">Создать семью</h2>
        <p className="text-xs text-muted-foreground">
          Получите код и QR — покажите их второму человеку.
        </p>
        <Button className="w-full" disabled={busy} onClick={() => run("create")}>
          <Users /> Создать семью
        </Button>
      </section>
      <section className="space-y-2 rounded-2xl bg-card p-4 shadow-soft">
        <h2 className="font-display text-lg">Присоединиться</h2>
        <p className="text-xs text-muted-foreground">
          Введите код или наведите камеру телефона на QR — он откроет эту страницу с кодом.
        </p>
        <Input
          placeholder="XXXX-XXXX-XXXX-XXXX"
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
        <Button
          variant="secondary"
          className="w-full"
          disabled={busy || code.replace(/[^a-z0-9]/gi, "").length < 16}
          onClick={() => run("join")}
        >
          Присоединиться
        </Button>
      </section>
      <CloudCheck />
    </div>
  );
}

function Joined({ f }: { f: FamilyLocal }) {
  const members = f.members ?? [];
  const t = familyTotals(members);
  const offline = typeof navigator !== "undefined" && !navigator.onLine;
  const link =
    typeof window !== "undefined"
      ? `${window.location.origin}/family#join=${encodeURIComponent(f.code)}`
      : "";
  const [showCode, setShowCode] = useState(members.length < 2);
  const act = async (k: "leave" | "rotate" | "delete") => {
    const { api } = await import("@/lib/family-api");
    try {
      if (k === "rotate") {
        const code = await api.rotate(f.memberId, f.token);
        patchFamily({ code });
        toast("Новый код готов, старый больше не работает");
        return;
      }
      if (k === "leave") await api.leave(f.memberId, f.token);
      else await api.remove(f.memberId, f.token);
      setFamily(null);
      dropFamilyGoals();
      toast(
        k === "leave"
          ? "Вы вышли из семьи. Ваш бюджет остался на телефоне"
          : "Семья и облачные данные удалены",
      );
    } catch {
      toast("Нет связи. Попробуйте, когда появится интернет");
    }
  };
  const Row = ({ label, value, hint }: { label: string; value: number; hint?: string }) => (
    <div className="flex items-baseline justify-between gap-2 py-2">
      <span className="text-sm">
        {label}
        {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
      </span>
      <span className="tabular-nums">{rub(value)}</span>
    </div>
  );
  return (
    <div className="space-y-5">
      <p className="text-xs text-muted-foreground">
        {offline
          ? "Нет связи, показаны последние данные"
          : f.dirty
            ? "Ждёт связи"
            : `Обновлено ${ago(f.lastPull)}`}
      </p>
      <div className="rounded-3xl bg-card p-6 text-center shadow-soft">
        <p className="text-sm text-muted-foreground">Сегодня свободно вместе</p>
        <p className="mt-1 font-display text-4xl tabular-nums">{rub(t.today)}</p>
        {t.nearestDays > 0 && (
          <p className="mt-2 text-sm text-muted-foreground">
            До ближайшего дохода ({t.nearestDays} дн.): {rub(t.untilIncome)}
          </p>
        )}
      </div>
      <section className="divide-y divide-border rounded-2xl bg-card px-4 shadow-soft">
        <Row label="На картах и в наличных" value={t.total} />
        <Row label="Обязательные платежи впереди" value={t.reserve} />
        <Row label="Отложено на чёрный день" value={t.cushion} />
        <Row label="Траты за месяц" value={t.monthSpent} hint="без переводов внутри семьи" />
        <Row label="Доходы за месяц" value={t.monthIncome} />
      </section>
      <SharedGoals myName={f.name} />
      <section className="space-y-2">
        {members.map((m) => (
          <div key={m.id} className="rounded-2xl bg-card p-4 shadow-soft">
            <p className="flex justify-between text-sm">
              <span>
                {m.name || "Без имени"}
                {m.me ? " (вы)" : ""}
              </span>
              <span className="flex items-center gap-2 text-xs text-muted-foreground">
                {ago(m.updatedAt)}
                {!m.me && (
                  <button
                    aria-label="Убрать из семьи"
                    className="p-1 hover:text-foreground"
                    onClick={async () => {
                      if (
                        !confirm(
                          `Убрать ${m.name || "участника"} из семьи? Его бюджет останется у него на телефоне.`,
                        )
                      )
                        return;
                      try {
                        const { api } = await import("@/lib/family-api");
                        await api.kick(f.memberId, f.token, m.id);
                        toast("Участник убран из семьи");
                        void syncFamily();
                      } catch {
                        toast("Не получилось. Проверьте интернет");
                      }
                    }}
                  >
                    <UserMinus className="h-3.5 w-3.5" />
                  </button>
                )}
              </span>
            </p>
            {m.snapshot ? (
              <p className="mt-1 text-xs text-muted-foreground">
                Сегодня {rub(familyAvailableToday(m.snapshot))} · на счетах {rub(m.snapshot.total)} · платежи{" "}
                {rub(m.snapshot.reserve)} · накопления {rub(m.snapshot.cushion)}
              </p>
            ) : (
              <p className="mt-1 text-xs text-muted-foreground">Данных пока нет</p>
            )}
            {!m.me && m.txs && m.txs.length > 0 && (
              <ul className="mt-2 space-y-1 border-t border-border pt-2 text-xs">
                {m.txs.slice(0, 15).map((x, i) => (
                  <li key={i} className="flex justify-between gap-2">
                    <span className="min-w-0 truncate">
                      <span
                        className="mr-1 inline-block h-2 w-2 rounded-full"
                        style={{ background: sharedColor(x.color) }}
                      />
                      {x.note || x.category}{" "}
                      <span className="text-muted-foreground">
                        ·{" "}
                        {new Date(x.date).toLocaleDateString("ru-RU", {
                          day: "numeric",
                          month: "short",
                        })}
                      </span>
                    </span>
                    <span className="shrink-0 tabular-nums">
                      {x.kind === "income" ? "+" : "−"}
                      {rub(x.amount)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
        {members.length < 2 && (
          <p className="rounded-2xl bg-secondary p-4 text-sm text-secondary-foreground">
            Пока здесь только вы. Покажите код второму человеку.
          </p>
        )}
      </section>

      <section className="space-y-3 rounded-2xl bg-card p-4 shadow-soft">
        <h2 className="font-display text-lg">Что видит партнёр</h2>
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1 text-xs">
          {(
            [
              [false, "Только итоги"],
              [true, "Итоги и траты"],
            ] as const
          ).map(([v, l]) => (
            <button
              key={l}
              onClick={() => {
                patchFamily({ shareTxs: v, dirty: true });
                void syncFamily();
              }}
              className={`rounded-lg py-2 ${f.shareTxs === v ? "bg-card text-foreground shadow-soft" : "text-muted-foreground"}`}
            >
              {l}
            </button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          Траты партнёр только смотрит. Ключ ИИ, чат Помощника и «О себе» никогда не передаются.
        </p>
        <Input
          placeholder="Как вас назвать"
          value={f.name}
          onChange={(e) => patchFamily({ name: e.target.value, dirty: true })}
          onBlur={() => void syncFamily()}
        />
      </section>

      <section className="space-y-3 rounded-2xl bg-card p-4 shadow-soft">
        <button className="font-display text-lg" onClick={() => setShowCode(!showCode)}>
          Код семьи {showCode ? "▴" : "▾"}
        </button>
        {showCode && (
          <>
            <div className="mx-auto w-fit rounded-xl bg-background p-3">
              <QRCodeSVG value={link} size={160} />
            </div>
            <p className="text-center font-mono text-lg tracking-wider">{f.code}</p>
            <div className="grid grid-cols-2 gap-2">
              <Button
                variant="secondary"
                onClick={() => {
                  void navigator.clipboard.writeText(f.code);
                  toast("Код скопирован");
                }}
              >
                <Copy /> Копировать
              </Button>
              <Button variant="secondary" onClick={() => act("rotate")}>
                <RefreshCw /> Новый код
              </Button>
            </div>
          </>
        )}
        <div className="grid grid-cols-2 gap-2">
          <Button
            variant="outline"
            onClick={() => {
              if (confirm("Выйти из семьи? Ваш бюджет останется на телефоне.")) void act("leave");
            }}
          >
            <LogOut /> Выйти
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              if (confirm("Удалить семью и все облачные данные для всех участников?"))
                void act("delete");
            }}
          >
            <Trash2 /> Удалить
          </Button>
        </div>
      </section>
      <CloudCheck />
    </div>
  );
}

function CloudCheck() {
  const [r, setR] = useState<string | null>(null);
  return (
    <div className="space-y-1 text-center">
      <Button
        variant="ghost"
        size="sm"
        onClick={async () => {
          setR("Проверяю…");
          const { checkCloud } = await import("@/lib/family-api");
          setR((await checkCloud()).text);
        }}
      >
        <Wifi /> Проверить связь с облаком
      </Button>
      {r && <p className="text-xs text-muted-foreground">{r}</p>}
      <ServerChoice />
    </div>
  );
}

function ServerChoice() {
  const [cur] = useState(() => ownServer());
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState(cur?.url ?? "");
  const [key, setKey] = useState(cur?.key ?? "");
  const inFamily = !!getFamily();
  const save = () => {
    if (!validServerUrl(url)) {
      toast("Адрес должен выглядеть так: https://xxxx.supabase.co");
      return;
    }
    if (key.trim().length < 20) {
      toast("Вставьте публичный ключ (anon / publishable)");
      return;
    }
    setOwnServer({ url, key });
  };
  return (
    <section className="mt-3 space-y-2 rounded-2xl bg-card p-4 text-left shadow-soft">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-display text-lg">Где хранится семья</h2>
        {!open && (
          <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
            Изменить
          </Button>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        {cur
          ? `Ваш сервер: ${cur.url.replace("https://", "")}. Сайт приложения к нему отношения не имеет.`
          : "Сервер приложения. Можно подключить свой — тогда семья и отзывы идут только через него."}{" "}
        Личный бюджет всегда хранится только на этом устройстве.
      </p>
      {open &&
        (inFamily ? (
          <p className="text-xs text-muted-foreground">
            Сначала выйдите из семьи — на новом сервере её нужно создать заново.
          </p>
        ) : (
          <>
            <Input
              placeholder="Адрес: https://xxxx.supabase.co"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
            <Input
              placeholder="Публичный ключ (anon / publishable)"
              value={key}
              onChange={(e) => setKey(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              Бесплатный проект на supabase.com, затем выполнить файлы из папки supabase в
              репозитории — пошагово в README, раздел «Свой сервер». Секретный ключ сюда не
              вставляйте.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={save}>
                Подключить
              </Button>
              {cur && (
                <Button size="sm" variant="outline" onClick={() => setOwnServer(null)}>
                  Вернуть сервер приложения
                </Button>
              )}
              <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
                Отмена
              </Button>
            </div>
          </>
        ))}
    </section>
  );
}

function SharedGoals({ myName }: { myName: string }) {
  const s = useBudget();
  const list = (s?.goals ?? []).filter((g) => g.family && !g.deleted);
  if (!s || !list.length) return null;
  return (
    <section className="space-y-2 rounded-2xl bg-card p-4 shadow-soft">
      <h2 className="font-display text-lg">Общие цели</h2>
      {list.map((g) => {
        const parts = contributions(g.id, goalSaved(s, g.id), myName);
        const total = parts.reduce((a, p) => a + p.saved, 0);
        return (
          <div key={g.id} className="border-t border-border pt-2 first:border-0 first:pt-0">
            <p className="flex justify-between gap-2 text-sm">
              <span className="min-w-0 break-words">
                <span
                  className="mr-1 inline-block h-2 w-2 rounded-full"
                  style={{ background: goalColor(g) }}
                />
                {g.name}
                {g.done ? " · куплено" : ""}
              </span>
              <span className="shrink-0 tabular-nums">
                {g.target > 0 ? `${rub(total)} из ${rub(g.target)}` : rub(total)}
              </span>
            </p>
            <p className="text-xs text-muted-foreground">
              {parts.map((p) => `${p.name}${p.me ? " (вы)" : ""}: ${rub(p.saved)}`).join(" · ")}
              {g.date
                ? ` · к ${new Date(g.date).toLocaleDateString("ru-RU", { month: "long", year: "numeric" })}`
                : ""}
            </p>
          </div>
        );
      })}
      <p className="text-xs text-muted-foreground">
        Цели и вклад каждого. Остальные накопления друг друга не видны.
      </p>
    </section>
  );
}
