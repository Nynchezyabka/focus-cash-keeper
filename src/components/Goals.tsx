import { useState, type CSSProperties } from "react";
import { ColorPicker } from "./ColorPicker";
import { goalColor } from "@/lib/colors";
import { ArrowDownLeft, Check, Pencil, Plus, Trash2 } from "lucide-react";
import { rub, type Goal, type Method, type State } from "@/lib/budget";
import {
  activeGoals,
  archivedGoals,
  buyGoal,
  contributions,
  deleteGoal,
  familyCollected,
  goalSaved,
  isPocket,
  perMonth,
  putToGoal,
  saveGoal,
  settleGoal,
  unassigned,
} from "@/lib/goals";
import { getFamily } from "@/lib/family";
import { removeTx } from "@/lib/budget";
import { undoable } from "./Undo";
import { MethodToggle } from "./Pickers";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Switch } from "@/components/ui/switch";
import { CatIcon } from "@/components/Shell";

const GOAL_ICONS = [
  { id: "Sparkles", label: "Мечта" },
  { id: "Plane", label: "Путешествие" },
  { id: "Palmtree", label: "Отпуск" },
  { id: "House", label: "Дом" },
  { id: "Baby", label: "Малыш" },
  { id: "Heart", label: "Забота" },
  { id: "Gift", label: "Подарок" },
  { id: "Car", label: "Машина" },
  { id: "Laptop", label: "Техника" },
  { id: "GraduationCap", label: "Учёба" },
  { id: "PawPrint", label: "Питомец" },
  { id: "PiggyBank", label: "Запас" },
] as const;

const num = (v: string) => Number(v.replace(/\s/g, "").replace(",", "."));
const monthName = (d: string) =>
  new Date(d.slice(0, 7) + "-01").toLocaleDateString("ru-RU", { month: "long", year: "numeric" });

export function GoalsSection({ s, onTake }: { s: State; onTake?: (id: string) => void }) {
  const [edit, setEdit] = useState<Partial<Goal> | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const goals = activeGoals(s);
  const waiting = archivedGoals(s).filter((g) => g.family && !g.settled && goalSaved(s, g.id) > 0);
  const archive = archivedGoals(s);
  const fam = getFamily();
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-2">
        <p className="font-medium">Цели и копилки</p>
        <span className="text-xs text-muted-foreground">Без цели: {rub(unassigned(s))}</span>
      </div>
      {waiting.map((g) => (
        <div
          key={g.id}
          className="space-y-2 rounded-xl bg-secondary p-3 text-sm text-secondary-foreground"
        >
          <p>
            «{g.name}» купили{g.done?.by ? ` (${g.done.by})` : ""}. Ваша часть —{" "}
            {rub(goalSaved(s, g.id))}.
          </p>
          <div className="grid grid-cols-2 gap-2">
            <Button
              size="sm"
              onClick={() => undoable("Ваша часть списана", settleGoal(g.id, true))}
            >
              Списать
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => undoable("Оставлено в накоплениях", settleGoal(g.id, false))}
            >
              Оставить
            </Button>
          </div>
        </div>
      ))}
      {goals.map((g) => {
        const mine = goalSaved(s, g.id);
        const got = g.family ? familyCollected(g.id, mine) : mine;
        const pm = perMonth(s, g);
        const pocket = isPocket(g);
        return (
          <div
            key={g.id}
            className="goal-card rounded-xl p-3 text-sm"
            style={{ "--goal-color": goalColor(g) } as CSSProperties}
          >
            <Button
              variant="ghost"
              className="h-auto w-full min-w-0 items-start justify-start whitespace-normal p-0 text-left font-normal hover:bg-transparent"
              onClick={() => setOpen(open === g.id ? null : g.id)}
              aria-expanded={open === g.id}
            >
              <span
                className="goal-icon grid h-11 w-11 shrink-0 place-items-center rounded-xl"
                aria-hidden="true"
              >
                <CatIcon name={g.icon ?? "Sparkles"} className="size-6" />
              </span>
              <span className="block min-w-0 flex-1">
                <span className="block break-words font-medium">
                  {g.name}
                  {g.family ? " ·\u00a0семейная" : ""}
                </span>
                <span className="mt-1 block tabular-nums">
                  {pocket ? rub(got) : `${rub(got)} из ${rub(g.target)}`}
                </span>
                {!pocket && (
                  <Progress
                    value={Math.min(100, (got / Math.max(1, g.target)) * 100)}
                    className="goal-progress mt-2 h-1.5"
                  />
                )}
                {g.date && !pocket && (
                  <span className="mt-1 block text-xs text-muted-foreground">
                    К {monthName(g.date)}
                    {pm ? ` — по ${rub(pm)} в месяц` : " — успеваете"}
                  </span>
                )}
                {g.family && (
                  <span className="mt-1 block text-xs text-muted-foreground">
                    {contributions(g.id, mine, fam?.name ?? "")
                      .map((p) => `${p.me ? "вы" : p.name}: ${rub(p.saved)}`)
                      .join(" · ")}
                  </span>
                )}
              </span>
            </Button>
            {open === g.id && (
              <GoalActions
                s={s}
                g={g}
                {...(onTake ? { onTake: () => onTake(g.id) } : {})}
                onEdit={() => setEdit(g)}
                onDone={() => setOpen(null)}
              />
            )}
          </div>
        );
      })}
      {edit ? (
        <GoalEditor g={edit} onClose={() => setEdit(null)} />
      ) : (
        <Button variant="outline" size="sm" className="w-full" onClick={() => setEdit({})}>
          <Plus /> Новая цель или копилка
        </Button>
      )}
      {archive.length > 0 && (
        <details className="text-xs text-muted-foreground">
          <summary>Куплено ({archive.length})</summary>
          <ul className="mt-1 space-y-1">
            {archive.map((g) => (
              <li key={g.id}>
                {g.name} — {rub(g.done?.price ?? 0)}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function GoalActions({
  s,
  g,
  onEdit,
  onDone,
  onTake,
}: {
  s: State;
  g: Goal;
  onEdit: () => void;
  onDone: () => void;
  onTake?: () => void;
}) {
  const [mode, setMode] = useState<"put" | "buy" | null>(null);
  const [sum, setSum] = useState("");
  const [from, setFrom] = useState<Method | "free">("card");
  const [spendOwn, setSpendOwn] = useState(true);
  const free = unassigned(s);
  const a = num(sum);
  return (
    <div className="mt-3 space-y-2 border-t border-border pt-3">
      {!mode && (
        <div className="grid grid-cols-2 gap-2">
          <Button size="sm" className="flex-1" onClick={() => setMode("put")}>
            Отложить
          </Button>
          {!isPocket(g) && (
            <Button size="sm" variant="secondary" className="flex-1" onClick={() => setMode("buy")}>
              <Check /> Куплена
            </Button>
          )}
          {onTake && (
            <Button size="sm" variant="outline" onClick={onTake}>
              <ArrowDownLeft /> Взять
            </Button>
          )}
          <div className={`flex justify-end gap-1 ${isPocket(g) && onTake ? "col-span-2" : ""}`}>
            <Button size="icon" variant="ghost" aria-label="Изменить" onClick={onEdit}>
              <Pencil />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              aria-label="Удалить"
              onClick={() => {
                undoable("Удалено, деньги остались в накоплениях", deleteGoal(g.id));
                onDone();
              }}
            >
              <Trash2 />
            </Button>
          </div>
        </div>
      )}
      {mode === "put" && (
        <>
          <Input
            autoFocus
            inputMode="decimal"
            placeholder="Сколько, ₽"
            value={sum}
            onChange={(e) => setSum(e.target.value)}
          />
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-background p-1 text-xs">
            {(["card", "cash", "free"] as const).map((k) => (
              <button
                key={k}
                onClick={() => setFrom(k)}
                className={`rounded-lg py-1.5 ${from === k ? "bg-card shadow-soft" : "text-muted-foreground"}`}
              >
                {k === "card" ? "С карты" : k === "cash" ? "Наличные" : "Без цели"}
              </button>
            ))}
          </div>
          {from === "free" && (
            <p className="text-xs text-muted-foreground">
              Из накоплений без цели можно взять до {rub(free)}.
            </p>
          )}
          <Button
            size="sm"
            className="w-full"
            disabled={!(a > 0) || (from === "free" && a > free)}
            onClick={() => {
              const t = putToGoal(g.id, a, from);
              undoable(`«${g.name}»: +${rub(a)}`, () => removeTx(t.id));
              onDone();
            }}
          >
            Отложить
          </Button>
        </>
      )}
      {mode === "buy" && (
        <>
          <Input
            autoFocus
            inputMode="decimal"
            placeholder="Сколько стоила, ₽"
            value={sum}
            onChange={(e) => setSum(e.target.value)}
          />
          {g.family && (
            <label className="flex items-center gap-3 text-xs">
              <Switch
                checked={spendOwn}
                onCheckedChange={setSpendOwn}
              />
              <span className="min-w-0">Списать мою часть ({rub(goalSaved(s, g.id))})</span>
            </label>
          )}
          {(() => {
            const got = g.family ? familyCollected(g.id, goalSaved(s, g.id)) : goalSaved(s, g.id);
            const extra = Math.max(0, a - got);
            return (
              a > 0 && (
                <p className="text-xs text-muted-foreground">
                  {extra > 0
                    ? `Не хватает ${rub(extra)} — где взять:`
                    : a < got
                      ? `Останется ${rub(got - a)} — они будут в накоплениях без цели.`
                      : "Собрано ровно столько."}
                </p>
              )
            );
          })()}
          <MethodToggle value={from === "free" ? "card" : from} onChange={setFrom} />
          <Button
            size="sm"
            className="w-full"
            disabled={!(a > 0)}
            onClick={() => {
              undoable(
                `«${g.name}» куплена`,
                buyGoal(
                  g.id,
                  a,
                  from === "free" ? "card" : from,
                  g.family ? spendOwn : true,
                  getFamily()?.name,
                ),
              );
              onDone();
            }}
          >
            Готово
          </Button>
        </>
      )}
    </div>
  );
}

function GoalEditor({ g, onClose }: { g: Partial<Goal>; onClose: () => void }) {
  const [name, setName] = useState(g.name ?? "");
  const [target, setTarget] = useState(g.target ? String(g.target) : "");
  const [date, setDate] = useState(g.date ?? "");
  const [family, setFam] = useState(!!g.family);
  const [color, setColor] = useState(g.color);
  const [icon, setIcon] = useState(g.icon ?? "Sparkles");
  const canFamily = !!getFamily() && !g.id;
  return (
    <div className="space-y-2 rounded-xl bg-muted p-3 text-sm">
      <Input
        autoFocus
        placeholder="Название: отпуск, инвесткопилка, кэшбэк"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <Input
        inputMode="decimal"
        placeholder="Нужная сумма, ₽ (необязательно)"
        value={target}
        onChange={(e) => setTarget(e.target.value)}
        aria-describedby="goal-target-hint"
      />
      <p id="goal-target-hint" className="text-xs text-muted-foreground">
        Оставьте пустым для копилки, накопительного счёта или кэшбэка — будет видна только сумма.
      </p>
      <ColorPicker value={color} onChange={setColor} automatic="По умолчанию" />
      <fieldset>
        <legend className="mb-2 text-xs text-muted-foreground">Значок</legend>
        <div className="grid grid-cols-6 gap-1.5">
          {GOAL_ICONS.map((item) => (
            <Button
              key={item.id}
              size="icon"
              variant={icon === item.id ? "secondary" : "outline"}
              className="w-full"
              aria-label={item.label}
              title={item.label}
              aria-pressed={icon === item.id}
              onClick={() => setIcon(item.id)}
            >
              <CatIcon name={item.id} className="size-5" />
            </Button>
          ))}
        </div>
      </fieldset>
      <label className="block text-xs text-muted-foreground">
        К какому месяцу (необязательно)
        <Input
          type="month"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className="mt-1"
        />
      </label>
      {canFamily && (
        <label className="flex items-center gap-3 text-xs">
          <Switch checked={family} onCheckedChange={setFam} />
          <span className="min-w-0">Семейная&nbsp;— увидит и&nbsp;сможет пополнять партнёр</span>
        </label>
      )}
      <div className="flex gap-2">
        <Button size="sm" variant="ghost" onClick={onClose}>
          Отмена
        </Button>
        <Button
          size="sm"
          className="flex-1"
          disabled={!name.trim() || (target.trim() !== "" && !(num(target) >= 0))}
          onClick={() => {
            saveGoal({
              ...g,
              name: name.trim(),
              target: target.trim() ? num(target) : 0,
              color,
              icon,
              date: date || undefined,
              family: g.id ? g.family : family,
            } as Goal);
            onClose();
          }}
        >
          Сохранить
        </Button>
      </div>
    </div>
  );
}
