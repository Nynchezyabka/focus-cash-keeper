import { useState } from "react";
import { ArrowLeft, ArrowDownLeft, ChevronDown, Pencil } from "lucide-react";
import { GoalsSection } from "@/components/Goals";
import { activeGoals, cutGoals, goalSaved, overGoals, unassigned } from "@/lib/goals";
import {
  rub,
  removeTx,
  setCushion,
  takeFromCushion,
  setState,
  type Method,
  type State,
} from "@/lib/budget";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { MethodToggle } from "@/components/Pickers";
import { undoable } from "@/components/Undo";

export function SavingsDialog({
  open,
  onClose,
  s,
}: {
  open: boolean;
  onClose: () => void;
  s: State;
}) {
  const cashNow = Math.max(0, s.cushionCash ?? 0),
    cardNow = s.cushion - cashNow;
  const [view, setView] = useState<"overview" | "reconcile" | "take">("overview");
  const [chooseSource, setChooseSource] = useState(false);
  const [card, setCard] = useState("");
  const [cash, setCash] = useState("");
  const [take, setTake] = useState("");
  const [to, setTo] = useState<Method>("card");
  const [back, setBack] = useState(false);
  const [date, setDate] = useState("");
  const [takeGoal, setTakeGoal] = useState("");
  const [cut, setCut] = useState<Record<string, string> | null>(null);
  const num = (v: string) => Number(v.replace(/\s/g, "").replace(",", "."));
  const close = () => {
    setView("overview");
    setChooseSource(false);
    setTakeGoal("");
    setTo("card");
    setCard("");
    setCash("");
    setTake("");
    setBack(false);
    setDate("");
    setCut(null);
    onClose();
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent
        className="max-w-sm overflow-x-hidden p-4 sm:p-6"
        aria-describedby="savings-description"
      >
        <DialogHeader>
          <DialogTitle>
            {view === "reconcile"
              ? "Сверить накопления"
              : view === "take"
                ? "Взять из накоплений"
                : "Накопления"}
          </DialogTitle>
        </DialogHeader>
        {view !== "overview" && (
          <Button variant="ghost" size="sm" className="w-fit" onClick={() => setView("overview")}>
            <ArrowLeft /> К накоплениям
          </Button>
        )}
        <p id="savings-description" className="text-xs text-muted-foreground">
          {view === "reconcile"
            ? "Укажите фактические накопления. Деньги на карте и наличные для текущих трат не изменятся."
            : view === "take"
              ? "Деньги перейдут в текущий остаток на карте или наличными. Сегодня свободно пересчитается."
              : "Не входят в «Сегодня свободно»."}
        </p>
        {view === "overview" && (
          <>
            <div className="space-y-3">
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                <p className="min-w-0 break-words text-3xl font-semibold tabular-nums">
                  {rub(s.cushion)}
                </p>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Сверить остаток"
                  title="Сверить остаток"
                  onClick={() => {
                    setCard(String(cardNow));
                    setCash(String(cashNow));
                    setView("reconcile");
                  }}
                >
                  <Pencil />
                </Button>
              </div>
              <dl className="space-y-2 text-sm">
                {[
                  ["На карте", cardNow],
                  ["Наличными", cashNow],
                  ["В целях и копилках", s.cushion - unassigned(s)],
                  ["Без цели", unassigned(s)],
                ].map(([label, amount]) => (
                  <div key={label} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3">
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd className="tabular-nums">{rub(Number(amount))}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <Button
              variant="secondary"
              className="w-full"
              onClick={() => {
                setTakeGoal("");
                setChooseSource(false);
                setView("take");
              }}
            >
              <ArrowDownLeft /> Взять деньги
            </Button>
            <div className="border-t border-border pt-4">
              <GoalsSection
                s={s}
                onTake={(id) => {
                  setTakeGoal(id);
                  setChooseSource(false);
                  setView("take");
                }}
              />
            </div>
          </>
        )}
        {view === "reconcile" && (
          <div className="space-y-4 text-sm">
            <div className="grid gap-3">
              <label className="grid gap-1.5">
                <span>На карте, ₽</span>
                <Input
                  inputMode="decimal"
                  value={card}
                  onChange={(e) => {
                    setCard(e.target.value);
                    setCut(null);
                  }}
                />
              </label>
              <label className="grid gap-1.5">
                <span>Наличными, ₽</span>
                <Input
                  inputMode="decimal"
                  value={cash}
                  onChange={(e) => {
                    setCash(e.target.value);
                    setCut(null);
                  }}
                />
              </label>
            </div>
            <Button
              className="w-full"
              disabled={!card.trim() && !cash.trim()}
              onClick={() => {
                const nc = card.trim() ? num(card) : cardNow,
                  nh = cash.trim() ? num(cash) : cashNow;
                const over = overGoals(s, nc + nh);
                if (over > 0 && !cut) {
                  const gs = activeGoals(s).filter((g) => goalSaved(s, g.id) > 0);
                  const held = gs.reduce((a, g) => a + goalSaved(s, g.id), 0);
                  setCut(
                    Object.fromEntries(
                      gs.map((g) => [g.id, String(Math.round((goalSaved(s, g.id) / held) * over))]),
                    ),
                  );
                  return;
                }
                const cuts = cut
                  ? Object.fromEntries(Object.entries(cut).map(([k, v]) => [k, num(v) || 0]))
                  : {};
                const gt = cutGoals(cuts);
                const list = [...gt, ...setCushion(nc, nh)];
                if (list.length)
                  undoable("Накопления обновлены", () => list.forEach((t) => removeTx(t.id)));
                close();
              }}
            >
              {cut ? "Убрать и сохранить" : "Сохранить"}
            </Button>
            {cut &&
              (() => {
                const over = overGoals(
                  s,
                  (card.trim() ? num(card) : cardNow) + (cash.trim() ? num(cash) : cashNow),
                );
                const sum = Object.values(cut).reduce((a, v) => a + (num(v) || 0), 0);
                return (
                  <div className="space-y-2 rounded-lg bg-background p-2">
                    <p className="text-xs">
                      На целях лежит больше, чем накоплено. Из каких целей убрать {rub(over)}?
                    </p>
                    {Object.keys(cut).map((id) => {
                      const g = s.goals?.find((x) => x.id === id);
                      return (
                        <label key={id} className="flex items-center gap-2 text-xs">
                          <span className="flex-1 truncate">
                            {g?.name} ({rub(goalSaved(s, id))})
                          </span>
                          <Input
                            className="h-8 w-24"
                            inputMode="decimal"
                            value={cut[id]}
                            onChange={(e) => setCut({ ...cut, [id]: e.target.value })}
                          />
                        </label>
                      );
                    })}
                    {sum < over && (
                      <p className="text-xs text-muted-foreground">
                        Осталось распределить {rub(over - sum)}.
                      </p>
                    )}
                  </div>
                );
              })()}
          </div>
        )}
        {view === "take" && (
          <div className="space-y-4 text-sm">
            <div className="space-y-2">
              <p className="text-xs text-muted-foreground">Откуда взять</p>
              <Button
                variant="outline"
                className="h-auto w-full justify-between gap-2 py-3 text-left whitespace-normal"
                onClick={() => setChooseSource(!chooseSource)}
                aria-expanded={chooseSource}
              >
                <span className="min-w-0 break-words">
                  {takeGoal ? s.goals?.find((g) => g.id === takeGoal)?.name : "Без цели"}
                </span>
                <ChevronDown className="shrink-0" />
              </Button>
              {chooseSource && (
                <div className="space-y-1" role="group" aria-label="Источник накоплений">
                  {[
                    { id: "", name: "Без цели", amount: unassigned(s) },
                    ...activeGoals(s).map((g) => ({
                      id: g.id,
                      name: g.name,
                      amount: goalSaved(s, g.id),
                    })),
                  ].map((source) => (
                    <Button
                      key={source.id}
                      variant={takeGoal === source.id ? "secondary" : "ghost"}
                      aria-pressed={takeGoal === source.id}
                      className="grid h-auto w-full grid-cols-[minmax(0,1fr)_auto] gap-2 py-2 text-left whitespace-normal"
                      onClick={() => {
                        setTakeGoal(source.id);
                        setChooseSource(false);
                      }}
                    >
                      <span className="min-w-0 break-words">{source.name}</span>
                      <span className="tabular-nums">{rub(source.amount)}</span>
                    </Button>
                  ))}
                </div>
              )}
              <p className="text-xs text-muted-foreground">
                {takeGoal ? "В этой цели" : "Без цели"}:{" "}
                {rub(takeGoal ? goalSaved(s, takeGoal) : unassigned(s))}
              </p>
            </div>
            <label className="grid gap-1.5">
              <span>Сколько взять, ₽</span>
              <Input inputMode="decimal" value={take} onChange={(e) => setTake(e.target.value)} />
            </label>
            <div className="space-y-2">
              <p>Куда зачислить</p>
              <MethodToggle value={to} onChange={setTo} />
            </div>
            <div className="space-y-2 border-t border-border pt-3">
              <label className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 text-sm">
                <span>Запланировать возврат</span>
                <Switch checked={back} onCheckedChange={setBack} />
              </label>
              {back && (
                <label className="grid gap-1.5 text-xs">
                  <span>Вернуть к дате — появится в Плане платежей</span>
                  <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
                </label>
              )}
            </div>
            <Button
              variant="secondary"
              className="w-full"
              disabled={
                !(num(take) > 0) ||
                (back && !date) ||
                (!!takeGoal && num(take) > goalSaved(s, takeGoal))
              }
              onClick={() => {
                const a = Math.min(
                  num(take),
                  s.cushion > 0 ? s.cushion : num(take),
                  takeGoal ? goalSaved(s, takeGoal) : Infinity,
                );
                const { t, ob } = takeFromCushion(
                  a,
                  to,
                  back ? date : undefined,
                  takeGoal || undefined,
                );
                undoable(`Из накоплений: ${rub(a)}`, () => {
                  removeTx(t.id);
                  if (ob)
                    setState((x) => ({
                      ...x,
                      obligations: x.obligations.filter((o) => o.id !== ob.id),
                    }));
                });
                close();
              }}
            >
              Взять
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
