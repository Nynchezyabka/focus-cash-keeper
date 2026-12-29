import { clearDemo, startDemo } from "@/lib/demo";
import { SavingsDialog } from "@/components/Savings";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  ShoppingBag,
  PiggyBank,
  Plus,
  Minus,
  Wand2,
  Lock,
  Loader2,
  ImageUp,
  ListPlus,
  Check,
  CalendarDays,
  ChevronRight,
  CreditCard,
  Banknote,
  Info,
} from "lucide-react";
import { TransferButton } from "@/components/Transfer";
import { WeekSummary } from "@/components/WeekSummary";
import { toast } from "sonner";
import { Shell, CatIcon, meta } from "@/components/Shell";
import { TxList } from "@/components/TxList";
import { addedToast, undoable } from "@/components/Undo";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  addTx,
  borrow,
  calc,
  tomorrowPlan,
  cat,
  confirmIncome,
  coverFromCushion,
  dayKey,
  getState,
  learnKeys,
  moveIncome,
  pendingIncome,
  nextIncome,
  markIncomeArrived,
  periodOf,
  setIncomeSkipped,
  reconcile,
  remainingPayment,
  removeTx,
  rub,
  setState,
  type Method,
  type State,
} from "@/lib/budget";
import { aiName, applyFx, parseImage, parseSmart, type Parsed } from "@/lib/parse";
import { CURRENCIES, cachedRate, currency, loadRates, toRub } from "@/lib/fx";
import { activeGoals, receiveToSavings } from "@/lib/goals";
import { RateExclusion } from "@/components/RateExclusion";
import { CategoryChip, CategoryPicker, MethodToggle } from "@/components/Pickers";
import { MicButton } from "@/components/Mic";
import { CameraCapture, SmartCameraIcon } from "@/components/CameraCapture";
import { useFamily } from "@/lib/family";
import { Switch } from "@/components/ui/switch";

export const Route = createFileRoute("/")({
  head: () =>
    meta(
      "Бережный бюджет — сколько можно потратить сегодня",
      "Спокойный бюджет без таблиц и чувства вины: одна цифра на день, сверка баланса в один клик.",
    ),
  component: () => <Shell wide>{(s) => <Today s={s} />}</Shell>,
});

function Today({ s }: { s: State }) {
  const c = calc(s);
  const tomorrow = tomorrowPlan(s);
  const [dialog, setDialog] = useState<
    null | "expense" | "income" | "reconcile" | "pocket" | "reserve" | "savings" | "buy" | "rhythm"
  >(null);
  // home-screen shortcuts open straight into a window: /?add=expense | income | buy
  useEffect(() => {
    const p = new URLSearchParams(window.location.search).get("add");
    if (p === "expense" || p === "income" || p === "buy") {
      setDialog(p);
      window.history.replaceState(null, "", "/");
    }
  }, []);
  useEffect(() => {
    const open = () => setDialog("expense");
    if (sessionStorage.getItem("quick-expense")) {
      sessionStorage.removeItem("quick-expense");
      open();
    }
    window.addEventListener("quick-expense", open);
    return () => window.removeEventListener("quick-expense", open);
  }, []);
  const [recMethod, setRecMethod] = useState<Method>("card");
  const [photo, setPhoto] = useState<File | null>(null);
  const [cam, setCam] = useState(false);
  const [qrAmount, setQrAmount] = useState<string | null>(null);
  const pending = pendingIncome(s);
  useEffect(() => {
    if (!s.dailyCarry) return;
    const log = s.carryLog;
    if (
      log &&
      log.day === c.todayKey &&
      Math.abs(log.norm - c.baseNorm) < 1 &&
      Math.abs(log.carry - c.carry) < 1
    )
      return;
    setState((x) => ({ ...x, carryLog: { day: c.todayKey, norm: c.baseNorm, carry: c.carry } }));
  }, [s.dailyCarry, s.carryLog, c.todayKey, c.baseNorm, c.carry]);
  const showOver = c.hasIncomeDate && c.overspend > 0 && s.overspendHandled !== c.todayKey;
  const empty = s.txs.length === 0 && s.balance === 0;

  return (
    <div className="space-y-5 lg:grid lg:grid-cols-2 lg:items-start lg:gap-8 lg:space-y-0">
      <h1 className="sr-only">Бережный бюджет — сегодня свободно</h1>
      <div className="space-y-5">
        <section className="text-center">
          <p className="text-sm text-muted-foreground">Сегодня свободно</p>
          <p className="font-display text-[clamp(3.5rem,18vw,5.5rem)] leading-none tracking-tight text-foreground tabular-nums">
            {c.hasIncomeDate ? rub(Math.max(0, c.freeToday)) : "—"}
          </p>
          {c.spentToday > 0 && (
            <p className="mt-3 text-xs text-muted-foreground">
              Потрачено сегодня {rub(c.spentToday)}
            </p>
          )}
          <div className="mt-5 grid grid-cols-2 gap-3">
            <Button
              size="lg"
              className="h-14 rounded-2xl text-base"
              onClick={() => setDialog("expense")}
            >
              <Minus /> Трата
            </Button>
            <Button
              size="lg"
              variant="secondary"
              className="h-14 rounded-2xl text-base"
              onClick={() => setDialog("income")}
            >
              <Plus /> Доход
            </Button>
          </div>
          <div
            className="mt-4 overflow-hidden rounded-2xl border border-border bg-card text-left"
            aria-label="Ориентиры по текущему плану"
          >
            <div className="flex items-center justify-between pl-4 pr-2 pt-2">
              <p className="text-xs text-muted-foreground">По текущему плану</p>
              <Button
                variant="ghost"
                size="icon"
                className="h-9 w-9 rounded-full text-muted-foreground"
                aria-label="Как рассчитаны ориентиры"
                onClick={() => setDialog("rhythm")}
              >
                <Info className="h-4 w-4" />
              </Button>
            </div>
            {tomorrow.reason === "income" ? (
              <div className="px-4 pb-4 pt-2">
                <p className="text-sm">Завтра ожидается доход</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  На&nbsp;сегодня свободно{" "}
                  <span className="whitespace-nowrap font-medium text-foreground">
                    {rub(Math.max(0, c.freeToday))}
                  </span>
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 pb-4 pt-2">
                <div aria-label="Ориентир на завтра" className="min-w-0 px-4">
                  <p className="text-xs text-muted-foreground">Завтра</p>
                  <p className="mt-1 text-[clamp(1.125rem,5.2vw,1.5rem)] font-medium tracking-tight tabular-nums">
                    {tomorrow.amount !== null ? <>≈&nbsp;{rub(tomorrow.amount)}</> : "—"}
                  </p>
                  {tomorrow.amount === null && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      Нет даты дохода
                    </p>
                )}
              </div>
              <div aria-label="Ориентир на неделю" className="min-w-0 border-l border-border px-4">
                <p className="text-xs text-muted-foreground">
                  На&nbsp;{c.hasIncomeDate ? Math.min(7, c.days) : 7}&nbsp;
                  {plural(c.hasIncomeDate ? Math.min(7, c.days) : 7, "день", "дня", "дней")}
                </p>
                <p className="mt-1 text-[clamp(1.125rem,5.2vw,1.5rem)] font-medium tracking-tight tabular-nums">
                  {c.hasIncomeDate ? <>≈&nbsp;{rub(c.week)}</> : "—"}
                </p>
                {!c.hasIncomeDate && (
                  <p className="mt-1 text-xs text-muted-foreground">Нет даты дохода</p>
                )}
              </div>
            </div>
            )}
          </div>
          <Link
            to="/calendar"
            className="mt-4 flex items-center gap-3 rounded-2xl bg-card p-3 text-left shadow-soft active:scale-[0.99]"
          >
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-primary/15 text-primary">
              <CalendarDays className="h-5 w-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm text-foreground">
                {c.hasIncomeDate
                  ? `${c.days} ${plural(c.days, "день", "дня", "дней")} до ожидаемого дохода · ${c.next.date.toLocaleDateString("ru-RU", { day: "numeric", month: "long" })}`
                  : "Календарь доходов и платежей"}
              </span>
              <span className="block text-xs text-muted-foreground">
                {c.hasIncomeDate
                  ? "Известные даты поступлений и платежей"
                  : "Добавьте дату дохода, чтобы рассчитать дневной ориентир"}
              </span>
            </span>
            <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" />
          </Link>
        </section>
        {pending && <IncomeArrived p={pending} />}

        {s.demo && (
          <div className="flex items-center justify-between gap-3 rounded-2xl bg-secondary p-3 text-sm text-secondary-foreground">
            <span>Вы смотрите пример</span>
            <Button size="sm" variant="outline" onClick={clearDemo}>
              Стереть пример
            </Button>
          </div>
        )}

        {empty && (
          <div className="space-y-3 rounded-2xl bg-secondary p-4 text-sm text-secondary-foreground">
            <p className="font-medium">С чего начать</p>
            <ol className="list-decimal space-y-1 pl-5">
              <li>Нажмите на «Карта» ниже и впишите, сколько там сейчас.</li>
              <li>
                Добавьте доходы с датами в{" "}
                <Link to="/incomes" className="underline">
                  «План» → «Доходы»
                </Link>
                .
              </li>
              <li>Добавьте обязательные платежи: аренда, связь, кредиты.</li>
            </ol>
            <Button variant="outline" className="w-full" onClick={startDemo}>
              Посмотреть на примере
            </Button>
          </div>
        )}

        {showOver && (
          <div className="rounded-2xl bg-accent p-4 text-accent-foreground">
            <p className="text-sm">
              Сегодня вышло на {rub(c.overspend)} больше ориентира. Бывает. Как поступим?
            </p>
            <div className="mt-3 grid gap-2">
              <Button
                variant="secondary"
                className="h-auto whitespace-normal py-2"
                onClick={() => setState((x) => ({ ...x, overspendHandled: c.todayKey }))}
              >
                Распределить на оставшиеся дни {c.days > 1 && `(≈ ${rub(c.afterSpread)} в день)`}
              </Button>
              <Button
                variant="secondary"
                className="h-auto whitespace-normal py-2"
                disabled={s.cushion <= 0}
                onClick={() => {
                  const t = coverFromCushion(c.overspend);
                  setState((x) => ({ ...x, overspendHandled: c.todayKey }));
                  addedToast(t, "Взяли из накоплений");
                }}
              >
                Взять из накоплений {s.cushion > 0 ? `(есть ${rub(s.cushion)})` : "(пока пуста)"}
              </Button>
            </div>
          </div>
        )}

        <section className="rounded-2xl bg-card p-1 shadow-soft">
          <div className="grid grid-cols-2">
            <Stat
              label="Карта"
              Icon={CreditCard}
              value={rub(s.balance)}
              onClick={() => {
                setRecMethod("card");
                setDialog("reconcile");
              }}
            />
            <Stat
              label="Наличные"
              Icon={Banknote}
              value={rub(s.cash ?? 0)}
              onClick={() => {
                setRecMethod("cash");
                setDialog("reconcile");
              }}
            />
          </div>
          <TransferButton card={s.balance} cash={s.cash ?? 0} />
          <div className="mx-3 border-t border-border" />
          <div className="grid grid-cols-2">
            <Stat
              label="В резерве"
              Icon={Lock}
              value={
                c.setAsideShort > 0 ? `${rub(c.setAside)} из ${rub(c.reserve)}` : rub(c.setAside)
              }
              progress={c.setAsideShort > 0 && c.reserve > 0 ? c.setAside / c.reserve : undefined}
              onClick={() => setDialog("reserve")}
            />
            <Stat
              label="Накопления"
              Icon={PiggyBank}
              value={rub(s.cushion)}
              onClick={() => setDialog("savings")}
            />
          </div>
        </section>
        {c.total < 0 && <BorrowCard gap={-c.total} />}
        {c.total >= 0 && c.shortfall > 0 && (
          <ShortfallCard
            gap={c.shortfall}
            payGap={c.payGap}
            minDaily={c.minDaily}
            cushion={s.cushion}
          />
        )}
      </div>
      <div className="space-y-5">
        <WeekSummary s={s} />
        {s.txs.length > 0 && (
          <section>
            <div className="mb-2 flex items-baseline justify-between">
              <h2 className="text-sm text-muted-foreground">Только что записано</h2>
              <Link to="/analytics" className="text-sm text-muted-foreground">
                Все операции
              </Link>
            </div>
            <div className="lg:hidden">
              <TxList txs={s.txs.slice(0, 4)} />
            </div>
            <div className="hidden lg:block">
              <TxList txs={s.txs.slice(0, 10)} />
            </div>
          </section>
        )}
      </div>

      <Dialog open={dialog === "rhythm"} onOpenChange={(open) => !open && setDialog(null)}>
        <DialogContent data-update-safe="true" className="max-h-[85vh] max-w-sm overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Как рассчитаны ориентиры</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            {tomorrow.amount !== null ? (
              <p>
                Завтра ≈&nbsp;{rub(tomorrow.amount)}, если сегодня больше не&nbsp;тратить. Новые
                траты и&nbsp;изменения плана пересчитают сумму.
              </p>
            ) : (
              <p>
                {tomorrow.reason === "income"
                  ? "Завтра ожидается доход. Пока он не поступил, новые деньги не учитываются. Подтвердите поступление — появятся новые ориентиры."
                  : "Дата дохода не указана — дневного прогноза нет. Добавьте её в календарь."}
              </p>
            )}
            {c.hasIncomeDate && (
              <>
                {tomorrow.reason !== "income" && <p>
                  На&nbsp;{Math.min(7, c.days)}&nbsp;
                  {plural(Math.min(7, c.days), "день", "дня", "дней")} ≈&nbsp;{rub(c.week)}{" "}
                  — на&nbsp;сегодня и&nbsp;следующие дни, но&nbsp;не&nbsp;дальше ближайшего дохода.
                  Сумма учитывает резерв и&nbsp;перенос с&nbsp;прошлых дней.
                </p>}
                <p>
                  На&nbsp;сегодня: {rub(c.dailyNorm)}
                  {c.carry >= 1
                    ? ` (норма ${rub(c.baseNorm)} + ${rub(c.carry)} с прошлых дней)`
                    : ""}
                  . Уже потрачено {rub(c.spentToday)}. Осталось {rub(Math.max(0, c.freeToday))}.
                </p>
              </>
            )}
            <p>
              На&nbsp;карте и&nbsp;наличными {rub(c.total)}. В&nbsp;резерве {rub(c.setAside)};
              подробности — в&nbsp;плитке «В&nbsp;резерве».
            </p>
          </div>
          <Button variant="secondary" onClick={() => setDialog(null)}>
            Понятно
          </Button>
        </DialogContent>
      </Dialog>
      <BuyDialog open={dialog === "buy"} onClose={() => setDialog(null)} />
      <ExpenseDialog
        open={dialog === "expense"}
        onClose={() => setDialog(null)}
        onSmart={(f) => {
          setPhoto(f);
          setDialog("pocket");
        }}
        onCamera={() => {
          setDialog(null);
          setCam(true);
        }}
        prefill={qrAmount}
        onPrefilled={() => setQrAmount(null)}
      />
      <CameraCapture
        open={cam}
        onClose={() => {
          setCam(false);
          setDialog("expense");
        }}
        onPhoto={(f) => {
          setCam(false);
          setPhoto(f);
          setDialog("pocket");
        }}
        onQr={(q) => {
          setCam(false);
          setQrAmount(String(q.amount));
          setDialog("expense");
          const today = new Date().toISOString().slice(0, 10);
          toast(
            q.date && q.date !== today
              ? `Сумма с чека: ${q.amount} ₽. Чек от ${new Date(q.date + "T12:00").toLocaleDateString("ru-RU", { day: "numeric", month: "long" })}`
              : `Сумма с чека: ${q.amount} ₽`,
          );
        }}
      />
      <IncomeDialog open={dialog === "income"} onClose={() => setDialog(null)} s={s} />
      <SavingsDialog open={dialog === "savings"} onClose={() => setDialog(null)} s={s} />
      <ReconcileDialog
        key={recMethod}
        initialMethod={recMethod}
        open={dialog === "reconcile"}
        onClose={() => setDialog(null)}
        balance={s.balance}
      />
      <ReserveDialog
        open={dialog === "reserve"}
        onClose={() => setDialog(null)}
        c={c}
        cushion={s.cushion}
      />
      <PocketDialog
        open={dialog === "pocket"}
        onClose={() => {
          setDialog(null);
          setPhoto(null);
        }}
        s={s}
        photo={photo}
      />
    </div>
  );
}

const plural = (n: number, a: string, b: string, c: string) =>
  n % 10 === 1 && n % 100 !== 11
    ? a
    : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20)
      ? b
      : c;

function Stat({
  label,
  value,
  Icon,
  onClick,
  progress,
}: {
  label: string;
  value: string;
  progress?: number | undefined;
  Icon: typeof Lock;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="group rounded-xl p-3 text-left transition-colors hover:bg-secondary/70 active:scale-[0.98] active:bg-secondary"
    >
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Icon className="h-3.5 w-3.5" />
        {label}
        <ChevronRight
          aria-hidden
          className="ml-auto h-3.5 w-3.5 opacity-50 group-hover:opacity-100"
        />
      </p>
      <p className="mt-1 break-words text-base leading-snug text-foreground tabular-nums">
        {value}
      </p>
      {progress !== undefined && (
        <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-secondary">
          <span
            className="block h-full rounded-full bg-primary"
            style={{ width: `${Math.min(100, Math.round(progress * 100))}%` }}
          />
        </span>
      )}
    </button>
  );
}

const dm = (d: Date) =>
  Number.isNaN(+d) ? "без даты" : d.toLocaleDateString("ru-RU", { day: "numeric", month: "long" });
function ReserveDialog({
  open,
  onClose,
  c,
  cushion,
}: {
  open: boolean;
  onClose: () => void;
  c: ReturnType<typeof calc>;
  cushion: number;
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-sm grid-cols-[minmax(0,1fr)]">
        <DialogHeader>
          <DialogTitle>Что в резерве</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">
          Эти деньги остаются на карте или наличными, но не входят в «Сегодня свободно». Здесь
          неоплаченная часть платежей и покупок по плану ближайших 60 дней, возвраты долгов с датой
          и деньги на следующие недели. Для долга без срока резерв не рассчитывается. Ожидаемый
          доход не обнуляет резерв. При нехватке денег сначала сохраняется доступный минимум
          на жизнь.
        </p>
        {c.reserved.length + c.saving.length === 0 && c.aheadEven === 0 && (
          <p className="text-sm">
            Сейчас ничего не отложено: ближайшие платежи уже оплачены, их нет в плане или доступные
            деньги нужны на минимум для жизни.
          </p>
        )}
        {c.reserved.length > 0 && (
          <div>
            <p className="mb-1 text-xs text-muted-foreground">
              Платежи до {dm(c.next.date)} — осталось оплатить
            </p>
            <ul className="divide-y divide-border rounded-xl bg-secondary text-sm">
              {c.reserved.map(({ o, due }) => (
                <li key={o.id} className="flex justify-between gap-2 px-3 py-2">
                  <span className="min-w-0 flex-1 truncate">
                    {o.name} · {dm(due)}
                  </span>
                  <span className="shrink-0 tabular-nums">
                    {rub(remainingPayment(getState(), o, due))}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {c.saving.length > 0 && (
          <div>
            <p className="mb-1 text-xs text-muted-foreground">
              Отложено заранее на платежи после {dm(c.next.date)}, даже если до них ожидается доход
            </p>
            <ul className="divide-y divide-border rounded-xl bg-secondary text-sm">
              {c.saving.map(({ o, due, part }) => (
                <li key={`${o.id}:${dayKey(due)}`} className="flex justify-between gap-2 px-3 py-2">
                  <span className="min-w-0 flex-1 truncate">
                    {o.name} · {dm(due)}
                  </span>
                  <span className="shrink-0 tabular-nums">
                    {rub(part)} из {rub(remainingPayment(getState(), o, due))}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {c.aheadEven > 0 && (
          <div>
            <p className="mb-1 text-xs text-muted-foreground">
              Оставляю на дни после {dm(c.next.date)} — дальше доходы меньше, так ориентир на день
              остаётся ровным
            </p>
            <p className="flex justify-between gap-2 rounded-xl bg-secondary px-3 py-2 text-sm">
              <span>На следующие недели</span>
              <span className="tabular-nums">{rub(c.aheadEven)}</span>
            </p>
          </div>
        )}
        <p className="flex justify-between border-t border-border pt-2 text-sm">
          <span>Всего отложено</span>
          <span className="tabular-nums">
            {c.setAsideShort > 0 ? `${rub(c.setAside)} из ${rub(c.reserve)}` : rub(c.setAside)}
          </span>
        </p>
        <p className="text-xs text-muted-foreground">Накопления лежат отдельно: {rub(cushion)}</p>
        <Button asChild variant="secondary">
          <Link to="/payments">Открыть платежи</Link>
        </Button>
      </DialogContent>
    </Dialog>
  );
}

function IncomeArrived({ p }: { p: NonNullable<ReturnType<typeof pendingIncome>> }) {
  const [edit, setEdit] = useState(false);
  const [amount, setAmount] = useState(String(p.income.amount));
  const [method, setMethod] = useState<Method>(p.income.method ?? "card");
  const [date, setDate] = useState("");
  const shift = (key: string) => {
    moveIncome(p.income.id, key);
    toast(
      `Ждём доход до ${new Date(key + "T12:00").toLocaleDateString("ru-RU", { day: "numeric", month: "long" })}`,
    );
  };
  const plus = (days: number) => {
    const d = new Date();
    d.setDate(d.getDate() + days);
    shift(dayKey(d));
  };
  const sum = Math.round(Number(amount.replace(",", ".").replace(/\s/g, "")));
  return (
    <div className="rounded-2xl bg-secondary p-4 text-secondary-foreground">
      <p className="text-sm">
        «{p.income.name}» ({rub(p.income.amount)}) уже пришёл?
      </p>
      {edit ? (
        <div className="mt-3 space-y-2">
          <Input
            inputMode="decimal"
            aria-label="Сколько пришло"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            autoFocus
          />
          <MethodToggle value={method} onChange={setMethod} />
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              disabled={!(sum > 0)}
              onClick={() =>
                addedToast(confirmIncome(getState(), p.income, sum, method), "Доход учтён")
              }
            >
              Учесть {sum > 0 ? rub(sum) : ""}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEdit(false)}>
              Отмена
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            size="sm"
            onClick={() => addedToast(confirmIncome(getState(), p.income), "Доход учтён")}
          >
            Да, {rub(p.income.amount)}
          </Button>
          <Button size="sm" variant="outline" onClick={() => setEdit(true)}>
            Другая сумма
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              markIncomeArrived(getState(), p.income);
              toast("Хорошо, вопрос снят");
            }}
          >
            Уже внесено вручную
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setIncomeSkipped(p.income.id, periodOf(new Date(p.date + "T12:00")), true);
              toast("В этом месяце не ждём");
            }}
          >
            Не ждать в этом месяце
          </Button>
          <Button size="sm" variant="ghost" onClick={() => plus(2)}>
            +2 дня
          </Button>
          <Button size="sm" variant="ghost" onClick={() => plus(5)}>
            +5 дней
          </Button>
          <Input
            type="date"
            aria-label="Сдвинуть на дату"
            className="h-9 w-auto"
            value={date}
            min={dayKey(new Date())}
            onChange={(e) => {
              setDate(e.target.value);
              if (e.target.value) shift(e.target.value);
            }}
          />
        </div>
      )}
    </div>
  );
}

function ExpenseDialog({
  open,
  onClose,
  onSmart,
  onCamera,
  prefill,
  onPrefilled,
}: {
  open: boolean;
  onClose: () => void;
  onSmart: (photo: File | null) => void;
  onCamera: () => void;
  prefill: string | null;
  onPrefilled: () => void;
}) {
  const [amount, setAmount] = useState("");
  useEffect(() => {
    if (open && prefill) {
      setAmount(prefill);
      onPrefilled();
    }
  }, [open, prefill, onPrefilled]);
  const [method, setMethod] = useState<Method>("card");
  const [family, setFam] = useState(false);
  const [excludeFromRate, setExcludeFromRate] = useState(false);
  const fam = useFamily();
  const [cur, setCur] = useState("RUB");
  const [rate, setRate] = useState("");
  useEffect(() => {
    if (cur === "RUB") return;
    const c = cachedRate(cur);
    setRate(c ? String(Math.round(c * 10000) / 10000) : "");
    void loadRates().then((x) => {
      const r = x?.rates[cur];
      if (r) setRate(String(Math.round(r * 10000) / 10000));
    });
  }, [cur]);
  const [category, setCategory] = useState("");
  const [note, setNote] = useState("");
  const save = () => {
    if (!category) {
      toast("Выберите категорию");
      return;
    }
    const raw = Number(amount.replace(/\s/g, "").replace(",", "."));
    if (!raw) {
      toast("Сначала впишите сумму");
      return;
    }
    const r = cur === "RUB" ? 1 : Number(rate.replace(",", "."));
    if (!r) {
      toast("Впишите курс");
      return;
    }
    const a = Math.round(toRub(raw, r));
    const label = note.trim() || cat(category).name;
    const t = addTx({
      kind: "expense",
      amount: a,
      category,
      method,
      ...(note.trim() ? { note: note.trim() } : {}),
      ...(family ? { family: true } : {}),
      ...(!family && excludeFromRate ? { excludeFromRate: true } : {}),
      ...(cur !== "RUB"
        ? {
            orig: { amount: raw, currency: cur, rate: r },
            note: `${label} · ${raw} ${currency(cur).sign}`,
          }
        : {}),
    });
    setFam(false);
    setExcludeFromRate(false);
    addedToast(t, `${label}: ${rub(a)}`);
    setAmount("");
    setNote("");
    setCategory("");
    onClose();
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-sm overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Новая трата</DialogTitle>
        </DialogHeader>
        <div className="relative">
          <Input
            autoFocus
            inputMode="decimal"
            placeholder="Сумма"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="h-14 px-24 text-center text-2xl"
          />
          <div className="absolute inset-y-0 left-1 flex items-center">
            <div className="relative flex h-10 min-w-10 items-center justify-center rounded-lg px-2 text-lg text-muted-foreground">
              {currency(cur).sign}
              <select
                aria-label="Валюта"
                value={cur}
                onChange={(e) => setCur(e.target.value)}
                className="absolute inset-0 cursor-pointer opacity-0"
              >
                {CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.sign} {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="absolute inset-y-0 right-1 flex items-center gap-0.5">
            <button
              type="button"
              aria-label="Списком или голосом"
              title="Списком или голосом"
              onClick={() => onSmart(null)}
              className="flex h-10 w-10 items-center justify-center rounded-lg text-muted-foreground active:scale-95"
            >
              <ListPlus className="h-5 w-5" />
            </button>
            <button
              type="button"
              aria-label="Снять чек или выбрать фото"
              onClick={onCamera}
              className="flex h-10 w-10 items-center justify-center rounded-lg text-muted-foreground active:scale-95"
            >
              <SmartCameraIcon />
            </button>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          QR-код чека читается на телефоне. Фото без QR отправится в выбранный вами сервис ИИ.
        </p>
        {cur !== "RUB" && (
          <Input
            inputMode="decimal"
            aria-label="Курс"
            placeholder="Курс, ₽ за 1"
            value={rate}
            onChange={(e) => setRate(e.target.value)}
          />
        )}
        {cur !== "RUB" &&
          Number(rate.replace(",", ".")) > 0 &&
          Number(amount.replace(",", ".")) > 0 && (
            <p className="text-center text-xs text-muted-foreground">
              ≈ {rub(toRub(Number(amount.replace(",", ".")), Number(rate.replace(",", "."))))} по
              курсу ЦБ. Можно поправить на курс банка.
            </p>
          )}
        <MethodToggle value={method} onChange={setMethod} />
        {fam && <FamilyToggle value={family} onChange={setFam} />}
        <Input
          placeholder="Описание, если хочется (например, такси)"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
        <CategoryPicker value={category} onPick={setCategory} />
        {!family && (
          <details>
            <summary className="cursor-pointer text-sm text-muted-foreground">
              Закупки впрок и редкие траты
            </summary>
            <div className="pt-2">
              <RateExclusion value={excludeFromRate} onChange={setExcludeFromRate} />
            </div>
          </details>
        )}
        <Button className="h-12 rounded-2xl" disabled={!category || !amount.trim()} onClick={save}>
          Внести трату
        </Button>
      </DialogContent>
    </Dialog>
  );
}

function IncomeDialog({ open, onClose, s }: { open: boolean; onClose: () => void; s: State }) {
  const planned = (() => {
    const p = pendingIncome(s);
    if (p) return p.income;
    const n = nextIncome(s);
    return n.income && +n.date - Date.now() < 10 * 86400000 ? n.income : undefined;
  })();
  const [mark, setMark] = useState(false);
  const [family, setFam] = useState(false);
  const fam = useFamily();
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [method, setMethod] = useState<Method>("card");
  const [where, setWhere] = useState<Method | "savings">("card");
  const [pocket, setPocket] = useState("");
  const pockets = activeGoals(s);
  const toSavings = where === "savings";
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Пришли деньги</DialogTitle>
        </DialogHeader>
        <Input
          autoFocus
          inputMode="decimal"
          placeholder="Сумма, ₽"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          className="h-14 text-center text-2xl"
        />
        <fieldset className="space-y-2">
          <legend className="mb-1 text-xs text-muted-foreground">Куда зачислить</legend>
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-muted p-1 text-sm">
            {(["card", "cash", "savings"] as const).map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={where === k}
                onClick={() => {
                  setWhere(k);
                  if (k !== "savings") setMethod(k);
                }}
                className={`flex items-center justify-center gap-1.5 rounded-lg px-1 py-2 ${where === k ? "bg-card text-foreground shadow-soft" : "text-muted-foreground"}`}
              >
                {k === "card" ? (
                  <CreditCard className="h-4 w-4 shrink-0" />
                ) : k === "cash" ? (
                  <Banknote className="h-4 w-4 shrink-0" />
                ) : (
                  <PiggyBank className="h-4 w-4 shrink-0" />
                )}
                {k === "card" ? "Карта" : k === "cash" ? "Наличные" : "Копилка"}
              </button>
            ))}
          </div>
          {toSavings && (
            <>
              {pockets.length > 0 && (
                <select
                  aria-label="Копилка или цель"
                  value={pocket}
                  onChange={(e) => setPocket(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                >
                  <option value="">Накопления без цели</option>
                  {pockets.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              )}
              <p className="text-xs text-muted-foreground">
                Деньги попадут сразу в накопления: карта, наличные и «Сегодня свободно» не
                изменятся. Подходит для кэшбэка и процентов.
              </p>
            </>
          )}
        </fieldset>
        <Input
          placeholder={
            toSavings
              ? "Откуда (кэшбэк, проценты)"
              : "Откуда (аванс, наличные, подработка, подарок)"
          }
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
        {fam && !toSavings && <FamilyToggle value={family} onChange={setFam} />}
        {planned && !family && !toSavings && (
          <label className="flex items-start gap-2 rounded-xl bg-secondary p-3 text-sm text-secondary-foreground">
            <input
              type="checkbox"
              className="mt-1"
              checked={mark}
              onChange={(e) => setMark(e.target.checked)}
            />
            <span>
              Это «{planned.name}» из плана — отметить пришедшей, чтобы не считать её дважды
            </span>
          </label>
        )}
        <Button
          onClick={() => {
            const a = Number(amount.replace(",", "."));
            if (!(a > 0)) return;
            if (toSavings) {
              const g = pockets.find((x) => x.id === pocket);
              addedToast(
                receiveToSavings(a, note.trim() || "Пришло в накопления", g?.id),
                `+${rub(a)} — ${g ? `в «${g.name}»` : "в накопления"}`,
              );
              setAmount("");
              setNote("");
              onClose();
              return;
            }
            addedToast(
              addTx({
                kind: "income",
                amount: a,
                category: "income",
                note: note || (planned && mark && !family ? planned.name : "Разовый доход"),
                ...(planned && mark && !family ? { incomeId: planned.id } : {}),
                method,
                ...(family ? { family: true } : {}),
              }),
              `+${rub(a)} — дневная норма подросла`,
            );
            if (planned && mark && !family) markIncomeArrived(s, planned);
            setFam(false);
            setMark(false);
            setAmount("");
            setNote("");
            onClose();
          }}
        >
          Добавить
        </Button>
      </DialogContent>
    </Dialog>
  );
}

function ReconcileDialog({
  open,
  onClose,
  balance,
  initialMethod,
}: {
  open: boolean;
  onClose: () => void;
  balance: number;
  initialMethod: Method;
}) {
  const [v, setV] = useState("");
  const [method, setMethod] = useState<Method>(initialMethod);
  const was = method === "cash" ? (getState().cash ?? 0) : balance;
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>
            {method === "cash" ? "Сколько наличных сейчас?" : "Сколько на карте сейчас?"}
          </DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">
          Старые траты вспоминать не нужно. Впишите, сколько есть сейчас, — дальше посчитаю от этой
          суммы.
        </p>
        <MethodToggle value={method} onChange={setMethod} />
        <Input
          autoFocus
          inputMode="decimal"
          placeholder={`Сейчас, ₽ (было ${rub(was)})`}
          value={v}
          onChange={(e) => setV(e.target.value)}
          className="h-14 text-center text-xl"
        />
        <Button
          onClick={() => {
            const a = Number(v.replace(/\s/g, "").replace(",", "."));
            if (Number.isNaN(a) || v === "") return;
            const t = reconcile(a, method);
            if (t) undoable("Готово, расчёт обновлён", () => removeTx(t.id));
            else toast("Всё сходится");
            setV("");
            onClose();
          }}
        >
          Готово
        </Button>
      </DialogContent>
    </Dialog>
  );
}

function ShortfallCard({
  gap,
  payGap,
  minDaily,
  cushion,
}: {
  gap: number;
  payGap: number;
  minDaily: number;
  cushion: number;
}) {
  const [mode, setMode] = useState<null | "borrow">(null);
  const [more, setMore] = useState(false);
  if (mode === "borrow") return <BorrowCard gap={gap} />;
  const take = Math.min(gap, cushion);
  const btn = "h-auto whitespace-normal py-2";
  const move = (
    <Button asChild variant="secondary" className={btn}>
      <Link to="/payments">Перенести или оплатить частично</Link>
    </Button>
  );
  return (
    <div className="space-y-2 rounded-2xl bg-accent p-4 text-accent-foreground">
      <p className="text-sm">
        {payGap > 0 ? (
          <>
            До дохода на платежи не хватает {rub(payGap)}
            {gap > payGap && (
              <>
                {" "}
                (вместе с минимумом на жизнь {rub(minDaily)} в день — {rub(gap)})
              </>
            )}
            .
          </>
        ) : (
          <>
            На платежи денег хватает, но вместе с минимумом на жизнь {rub(minDaily)} в день не
            хватает {rub(gap)}.
          </>
        )}{" "}
        Можно спокойно выбрать, как быть.
      </p>
      <div className="grid gap-2">
        {cushion > 0 ? (
          <Button
            className={btn}
            onClick={() => addedToast(coverFromCushion(take), "Взяли из накоплений")}
          >
            Взять из накоплений ({rub(take)})
          </Button>
        ) : (
          move
        )}
        {!more ? (
          <Button variant="ghost" className={btn} onClick={() => setMore(true)}>
            Другие варианты
          </Button>
        ) : (
          <>
            {cushion > 0 && move}
            <Button variant="secondary" className={btn} onClick={() => setMode("borrow")}>
              Уже оплачено в долг — записать, когда вернуть
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

function BorrowCard({ gap }: { gap: number }) {
  const [from, setFrom] = useState("");
  const [date, setDate] = useState("");
  return (
    <div className="space-y-2 rounded-2xl bg-accent p-4 text-accent-foreground">
      <p className="text-sm">
        Потрачено на {rub(gap)} больше, чем было. Если это кредитка или заём — запишите долг.
        Дату возврата можно указать позже.
      </p>
      <Input
        placeholder="Откуда: кредитка, долг у близких"
        value={from}
        onChange={(e) => setFrom(e.target.value)}
        className="bg-card"
      />
      <label className="block text-xs" htmlFor="gap-return-date">Когда вернуть (необязательно)</label>
      <Input
        id="gap-return-date"
        type="date"
        value={date}
        onChange={(e) => setDate(e.target.value)}
        className="bg-card"
      />
      <Button
        className="w-full"
        disabled={!from.trim()}
        onClick={() => {
          const { t, ob } = borrow(gap, from.trim(), date);
          undoable("Возврат добавлен в план платежей", () => {
            removeTx(t.id);
            setState((x) => ({ ...x, obligations: x.obligations.filter((o) => o.id !== ob.id) }));
          });
        }}
      >
        Записать
      </Button>
      <p className="text-xs">
        Если просто ошиблись в сумме — нажмите на «Карта» и впишите, сколько есть.
      </p>
    </div>
  );
}

function PocketDialog({
  open,
  onClose,
  s,
  photo,
}: {
  open: boolean;
  onClose: () => void;
  s: State;
  photo: File | null;
}) {
  const [text, setText] = useState("");
  const [items, setItems] = useState<Parsed[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [via, setVia] = useState("");
  const [partial, setPartial] = useState(false);
  const [off, setOff] = useState<Set<number>>(new Set());
  const show = (list: Parsed[]) => {
    setPartial(false);
    setItems(list);
    setOff(new Set());
  };
  const close = () => {
    setText("");
    setItems(null);
    onClose();
  };
  const fromImage = async (f?: File) => {
    if (!f) return;
    setBusy(true);
    try {
      await loadRates();
      const read = await parseImage(f, getState().ai);
      show(applyFx(read.items));
      setPartial(read.partial);
      setVia(aiName(getState().ai));
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    if (open && photo) void fromImage(photo);
  }, [open, photo]);
  const chosen = (items ?? []).filter((it, i) => !off.has(i) && it.amount > 0);
  const toggle = (i: number) =>
    setOff((o) => {
      const n = new Set(o);
      if (n.has(i)) n.delete(i);
      else n.add(i);
      return n;
    });
  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{photo ? "Траты со скриншота" : "Записать несколько трат"}</DialogTitle>
        </DialogHeader>
        {!items && photo ? (
          <p className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
            {busy ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> Читаю скриншот… Переводы между своими
                счетами пропускаю.
              </>
            ) : (
              "Не получилось прочитать. Попробуйте другой скриншот."
            )}
          </p>
        ) : !items ? (
          <>
            <p className="text-sm text-muted-foreground">
              Вставьте скопированный текст, напишите или надиктуйте — приложение само разложит по
              категориям.
            </p>
            <div className="relative">
              <Textarea
                autoFocus
                rows={4}
                placeholder="Такси 450, кофе с круассаном 380, в аптеке 1200"
                value={text}
                onChange={(e) => setText(e.target.value)}
                className="pr-12"
              />
              <MicButton onText={(t) => setText((p) => (p ? p + ", " : "") + t)} />
            </div>
            <p className="text-xs text-muted-foreground">
              {aiName(s.ai)
                ? "Знакомые слова разберу сама, незнакомые — через ИИ."
                : "Разбор на телефоне, по суммам и словам. Ключ ИИ можно добавить в настройках."}
            </p>
            <div className="grid grid-cols-2 gap-2">
              <label
                className={`inline-flex h-9 cursor-pointer items-center justify-center gap-2 rounded-md border border-input text-sm ${busy ? "opacity-50" : ""}`}
              >
                <ImageUp className="h-4 w-4" /> Скриншот
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  disabled={busy}
                  onChange={(e) => {
                    void fromImage(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
              </label>
              <Button
                disabled={busy || !text.trim()}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await loadRates();
                    const r0 = await parseSmart(text, getState().ai);
                    const r = { ...r0, items: applyFx(r0.items) };
                    show(r.items);
                    setVia(r.via);
                  } catch (e) {
                    toast((e as Error).message);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {busy ? <Loader2 className="animate-spin" /> : <Wand2 />} Разобрать
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Изображение отправится в выбранный вами сервис ИИ.
            </p>
          </>
        ) : (
          <>
            {partial && (
              <p role="status" className="rounded-xl bg-secondary p-3 text-sm">
                Ответ ИИ пришёл с ошибкой или не целиком. Прочитанные траты сохранены в списке ниже.
                Сверьте их со скриншотом: недостающие можно записать отдельно.
              </p>
            )}
            {items.length > 0 && (
              <p className="text-xs text-muted-foreground">
                {via === "device" ? "Разобрано на телефоне, без ИИ." : `Разобрал ${via}.`} Нажмите
                на категорию, чтобы поменять.
              </p>
            )}
            {items.length === 0 && (
              <p className="text-sm text-muted-foreground">
                Не нашла сумм. Попробуйте «кофе 200, такси 450».
              </p>
            )}
            {items.length > 1 && (
              <p className="text-xs text-muted-foreground">
                Снимите галочку с лишних или старых трат.
              </p>
            )}
            <ul className="max-h-[50vh] space-y-2 overflow-y-auto">
              {items.map((it, i) => (
                <li
                  key={i}
                  className={`flex items-center gap-2 rounded-xl bg-secondary p-2 text-sm ${off.has(i) ? "opacity-40" : ""}`}
                >
                  <button
                    aria-label={off.has(i) ? "Включить" : "Не записывать"}
                    onClick={() => toggle(i)}
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border border-primary ${off.has(i) ? "" : "bg-primary text-primary-foreground"}`}
                  >
                    {!off.has(i) && <Check className="h-3.5 w-3.5" />}
                  </button>
                  <CategoryChip
                    value={it.category}
                    onChange={(id) =>
                      setItems(items.map((x, j) => (j === i ? { ...x, category: id } : x)))
                    }
                  />
                  <span className="flex-1 truncate">{it.note}</span>
                  <input
                    inputMode="decimal"
                    aria-label="Сумма"
                    value={it.amount}
                    onChange={(e) =>
                      setItems(
                        items.map((x, j) =>
                          j === i
                            ? { ...x, amount: Number(e.target.value.replace(/\D/g, "")) || 0 }
                            : x,
                        ),
                      )
                    }
                    className="w-20 rounded-md bg-card p-1 text-right text-sm tabular-nums"
                  />
                </li>
              ))}
            </ul>
            <div className="flex gap-2">
              <Button
                variant="outline"
                className="flex-1"
                onClick={() => (photo ? close() : setItems(null))}
              >
                Назад
              </Button>
              <Button
                className="flex-1"
                disabled={!chosen.length}
                onClick={() => {
                  const ok = chosen;
                  learnKeys(ok);
                  const ids = ok.map(
                    (it) =>
                      addTx({
                        kind: "expense",
                        amount: it.amount,
                        category: it.category,
                        note: it.note,
                        ...(it.orig ? { orig: it.orig } : {}),
                      }).id,
                  );
                  undoable(`Добавлено трат: ${ids.length}`, () => ids.forEach(removeTx));
                  close();
                }}
              >
                Сохранить {chosen.length} · {rub(chosen.reduce((a, x) => a + x.amount, 0))}
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function FamilyToggle({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center justify-between gap-2 rounded-xl bg-muted px-3 py-2 text-sm">
      <span>
        Перевод внутри семьи
        <span className="block text-xs text-muted-foreground">
          Остаток меняется, но в семейных итогах не считается
        </span>
      </span>
      <Switch checked={value} onCheckedChange={onChange} />
    </label>
  );
}

/** Quick purchase check: price (+ optional name/photo) → ready question for the Помощник. */
function BuyDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const nav = useNavigate();
  const [price, setPrice] = useState("");
  const [what, setWhat] = useState("");
  const [img, setImg] = useState<{ dataUrl: string; type: string; name: string } | null>(null);
  const ok = Number(price.replace(",", ".")) > 0 || !!img;
  function go() {
    const n = Number(price.replace(",", "."));
    const q = `Хочу купить${what.trim() ? ` ${what.trim()}` : ""}${n > 0 ? ` за ${rub(n)}` : " (цена на скриншоте)"}. Можно ли спокойно, и сколько останется в день до дохода?`;
    sessionStorage.setItem("berezhny-advisor-ask", JSON.stringify({ q, img }));
    setPrice("");
    setWhat("");
    setImg(null);
    onClose();
    void nav({ to: "/advisor" });
  }
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Оценить покупку</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">
          Помощник посчитает по вашим цифрам, впишется ли покупка и сколько останется в день.
        </p>
        <Input
          inputMode="decimal"
          autoFocus
          placeholder="Цена, ₽"
          value={price}
          onChange={(e) => setPrice(e.target.value)}
        />
        <Input
          placeholder="Что это (необязательно)"
          value={what}
          onChange={(e) => setWhat(e.target.value)}
        />
        <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-input p-2 text-sm text-muted-foreground">
          {img ? (
            <img src={img.dataUrl} alt="" className="h-10 w-10 rounded object-cover" />
          ) : (
            <ImageUp className="h-4 w-4" />
          )}
          <span className="flex-1 truncate">
            {img ? img.name : "Добавить фото или скриншот товара"}
          </span>
          <input
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              const r = new FileReader();
              r.onload = () => setImg({ dataUrl: String(r.result), type: f.type, name: f.name });
              r.readAsDataURL(f);
            }}
          />
        </label>
        <p className="text-xs text-muted-foreground">
          Изображение отправится в выбранный вами сервис ИИ.
        </p>
        {!aiName(getState().ai) && (
          <p className="text-xs text-muted-foreground">
            Для оценки нужен ключ ИИ — его можно добавить в Настройках.
          </p>
        )}
        <Button disabled={!ok} onClick={go}>
          Оценить
        </Button>
      </DialogContent>
    </Dialog>
  );
}
