import { retryQuestion, selectedDialogue } from "@/lib/chat-selection";
import { Checkbox } from "@/components/ui/checkbox";
import { reviewRange, reviewText } from "@/lib/review";
import { activeGoals, familyCollected, goalSaved, unassigned } from "@/lib/goals";
import { ADVISOR_HELP, GUIDE_TEXT } from "@/lib/guide";
import { ALL_FACTS, factNeeds, systemParts, type FactNeeds } from "@/lib/advisor-prompt";
import type { Usage } from "@/lib/parse";
import { paymentObligations } from "@/lib/loan-schedule";
import { debtFeeAt } from "@/lib/debt-fee";
import {
  makeBalanceReport,
  purchases,
  reportText as balanceReportText,
  resolveSections,
  spendingRate,
} from "@/lib/report";
import { reportSettings } from "@/lib/report-delivery";
import { rateFacts, ratePreview } from "@/lib/rate-marks";
import { dailyDiary, patternText } from "@/lib/spend-pattern";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import {
  HelpCircle,
  ImagePlus,
  Send,
  Trash2,
  X,
  Settings2,
  Wallet,
  Calculator,
  Brain,
  Flag,
  MoreHorizontal,
  Copy,
  ListChecks,
  Pencil,
  RotateCw,
} from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  applyAction,
  describeAction,
  parseActions,
  precompute,
  unverifiedSums,
  type AdvisorAction,
  freeUntilIncome,
} from "@/lib/advisor-calc";
import { toast } from "sonner";
import { feedbackApi } from "@/lib/feedback";
import { APP_VERSION } from "@/lib/pwa";
import {
  TONES,
  STARTERS,
  GROUPS_STARTER,
  greeting,
  isNextStep,
  nameOf,
  personaRules,
  toneOf,
} from "@/lib/persona";
import { Shell, meta } from "@/components/Shell";
import {
  HONEST_RULE,
  MEMORY_MAX,
  addMemory,
  extractRemember,
  forgetMemory,
  markOpener,
  memoryCommand,
  memoryOk,
  memoryPrompt,
  openerDue,
} from "@/lib/advisor-memory";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Textarea } from "@/components/ui/textarea";
import {
  calc,
  tomorrowPlan,
  cat,
  forecast,
  GROUPS,
  obligationDue,
  paidAmount,
  isPaid,
  incomeUpcoming,
  periodOf,
  rub,
  dayKey,
  setState,
  getState,
  type State,
} from "@/lib/budget";
import { aiChat, endpoint, type ChatMsg } from "@/lib/parse";
import { familyTotals, getFamily } from "@/lib/family";

/** «Оценить покупку» on the home screen leaves a ready question here (sessionStorage). */
const ASK_KEY = "berezhny-advisor-ask";

export const Route = createFileRoute("/advisor")({
  head: () =>
    meta(
      "Помощник — Бережный бюджет",
      "Помощник по вашему бюджету: можно ли купить, как дела до дохода, обсуждение трат без упрёков.",
    ),
  component: Advisor,
});

const HKEY = "berezhny-advisor-chat";
/** unsent draft survives switching tabs */
const DKEY = "berezhny-advisor-draft";
const d = (x: Date) => x.toLocaleDateString("ru-RU", { day: "numeric", month: "long" });

const KIND: Record<string, string> = {
  expense: "трата",
  income: "доход",
  adjust: "сверка",
  cushion: "из накоплений",
  savings: "накопления",
  goal: "цель",
  transfer: "перевод карта↔наличные, не трата",
};
/** The report exactly as the person sees and sends it, with the sections they chose. */
function currentReport(s: State) {
  const sections = resolveSections(reportSettings().sections);
  return {
    text: balanceReportText(makeBalanceReport(s, new Date(), sections.savings), sections),
    scenario: sections.scenario,
  };
}
/** Facts of the budget the advisor must rely on — it never invents numbers. */
function context(s: State, readable = false, need: FactNeeds = ALL_FACTS) {
  const c = calc(s);
  const tomorrow = tomorrowPlan(s);
  const tomorrowText =
    tomorrow.amount !== null
      ? `Завтра ориентир ≈ ${rub(tomorrow.amount)}, если больше не тратить сегодня. Это оценка, а не обещание.`
      : tomorrow.reason === "income"
        ? "Завтра ожидается доход — ориентир появится после подтверждения поступления."
        : "Дата дохода не указана — дневного прогноза нет.";
  const todayText = c.hasIncomeDate
    ? `Свободно сегодня ${rub(Math.max(0, c.freeToday))}, дневной ориентир ${rub(c.dailyNorm)}.`
    : "Дневной ориентир не рассчитан: дата дохода не указана.";
  const cashflow = [7, 14]
    .map((window) => {
      const r = spendingRate(s, window);
      return r.income === null || r.outflow === null
        ? `За ${window} дней недостаточно записей.`
        : `За ${r.days} полных дней: записанные поступления ${rub(r.income)}, все расходы ${rub(r.outflow)} (включая платежи и разовые закупки); разность ${rub(r.income - r.outflow)}. Переводы из накоплений и сверки не доход.`;
    })
    .join("\n");
  const since = Date.now() - 30 * 86400000;
  const by: Record<string, number> = {};
  for (const t of s.txs)
    if (t.kind === "expense" && +new Date(t.date) >= since)
      by[t.category] = (by[t.category] ?? 0) + t.amount;
  const spent =
    Object.entries(by)
      .sort((a, b) => b[1] - a[1])
      .map(([id, v]) => `${cat(id).name} (${GROUPS[cat(id).group]}): ${rub(v)}`)
      .join("; ") || "нет записей";
  const obl =
    [...paymentObligations(s), ...s.obligations.filter((o) => o.noDate)]
      .map((o) => {
        const due = obligationDue(o),
          paid = paidAmount(s, o, due);
        const st = isPaid(s, o, due)
          ? "ОПЛАЧЕНО"
          : paid > 0
            ? `внесено ${rub(paid)} из ${rub(o.amount)}, осталось ${rub(o.amount - paid)}`
            : "ещё не оплачено";
        return `${o.name}${readable ? "" : ` [id=${o.id}]`} ${rub(o.amount)} — ${o.noDate ? "без срока возврата, в резерв и прогноз не включён" : `${d(due)}${o.once ? " (разово)" : " (ежемесячно)"}`} — ${st}`;
      })
      .join(readable ? "\n" : "; ") || "нет";
  const resv =
    [
      ...c.reserved.map((r) => `${r.o.name} ${rub(r.o.amount - paidAmount(s, r.o, r.due))}`),
      ...c.saving.map((x) => `${x.o.name} ${d(x.due)} (заранее, после дохода) ${rub(x.part)}`),
      ...(c.aheadEven > 0
        ? [`на следующие недели, чтобы ориентир был ровным ${rub(c.aheadEven)}`]
        : []),
    ].join("; ") || "ничего";
  const month = periodOf(new Date());
  const inc =
    s.incomes
      .map((i) => {
        const u = incomeUpcoming(s, i);
        return `${i.name}${readable ? "" : ` [id=${i.id}]`} ${rub(i.amount)}${i.method === "cash" ? " наличными" : ""}${i.skip === month ? (readable ? " — отключён в этом месяце" : " — В ЭТОМ МЕСЯЦЕ ОТКЛЮЧЕНА, не рассчитывай на неё") : ""}${u ? ` — ${d(u)}` : ""}`;
      })
      .join(readable ? "\n" : "; ") || "нет";
  const recent =
    s.txs
      .filter((t) => +new Date(t.date) >= since)
      .slice(0, 40)
      .map(
        (t) =>
          `${d(new Date(t.date))} ${KIND[t.kind] ?? t.kind}: ${t.note || cat(t.category).name} ${rub(Math.abs(t.amount))}${t.method === "cash" ? " (наличные)" : ""}${t.orig ? ` (= ${t.orig.amount} ${t.orig.currency} по курсу ${t.orig.rate})` : ""}${t.family ? " — перевод внутри семьи, не трата" : ""}`,
      )
      .join(readable ? "\n" : "; ") || "нет";
  const f = getFamily();
  let fam = "семейный доступ не подключён";
  if (f?.members?.length && s.advisorNoFamily)
    fam = "пользователь попросил не передавать цифры семьи";
  else if (f?.members?.length) {
    const ft = familyTotals(f.members);
    fam = `участников ${f.members.length}; свободно сегодня вместе ${rub(ft.today)}; на картах и наличными вместе ${rub(ft.total)}; в резерве вместе ${rub(ft.reserve)}; накопления вместе ${rub(ft.cushion)}; до ближайшего дохода через ${ft.nearestDays} дн. вместе можно ${rub(ft.untilIncome)}. ${readable ? "Бюджеты участников остаются раздельными." : "Бюджеты раздельные: деньги партнёра — не твои, предлагай их только как тему для разговора, не как источник."}`;
  }
  const goalsText =
    activeGoals(s)
      .map((g) => {
        const mine = goalSaved(s, g.id);
        return `«${g.name}» ${g.target > 0 ? `нужно ${rub(g.target)}${g.date ? ` к ${g.date}` : ""}` : "копилка без целевой суммы"}, ${g.family && !s.advisorNoFamily ? `мой вклад ${rub(mine)}, всего собрано вместе ${rub(familyCollected(g.id, mine))} (семейная)` : `собрано ${rub(mine)}`}`;
      })
      .join(readable ? "\n" : "; ") + `${readable ? "\n" : "; "}без цели ${rub(unassigned(s))}`;
  if (readable)
    return [
      `Деньги сейчас: На карте ${rub(s.balance)}, наличными ${rub(s.cash ?? 0)}, всего ${rub(c.total)}.\nНакопления ${rub(s.cushion)}, из них наличными ${rub(s.cushionCash ?? 0)} — не входят в общий остаток.`,
      `${c.hasIncomeDate ? `До ожидаемого дохода: ${d(c.next.date)}, через ${c.days} дн.` : "Дата дохода не указана."}\n${todayText} ${tomorrowText}\nДоступно вне резерва ${rub(freeUntilIncome(c))}. Минимум на жизнь ${rub(c.minDaily)} в день.`,
      `Резерв на платежи: ${rub(c.held)} из необходимых ${rub(c.reserve)}.${c.shortfall > 0 ? `\nНа платежи не хватает ${rub(c.payGap)}${c.shortfall !== c.payGap ? `; вместе с минимумом на жизнь — ${rub(c.shortfall)}` : ""}.` : ""}\n${resv}`,
      `Платежи: ${obl}`,
      `Плановые доходы: ${inc}`,
      `Поступления и расходы: ${cashflow}`,
      `Обычный темп и разовые покупки: ${rateFacts(s, true)}`,
      `Траты за 30 дней: ${spent}`,
      `Ритм трат за 30 дней: ${patternText(s).split("; ").join("\n")}`,
      `Траты по дням за 30 дней: ${dailyDiary(s).split("; ").join("\n")}`,
      `Последние операции: ${recent}`,
      `Семья: ${fam}`,
      `Цели накоплений: ${goalsText}`,
      `О вас и ваши правила: ${s.advisorAbout?.trim() || "не указано"}`,
      `Кредиты и долги: ${s.advisorLoans?.trim() || "не указаны"}\n${s.obligations
        .filter((o) => o.debtFee)
        .map((o) => {
          const r = debtFeeAt(s, o, dayKey(new Date()));
          const due = o.once ? debtFeeAt(s, o, o.once) : null;
          return `${o.name}: ${r ? `плата на сегодня ${rub(r.fee)}, в день ${rub(r.daily)}` : "расчёт недоступен"}${due ? `; к ${d(obligationDue(o))} плата ${rub(due.fee)}, вместе с долгом ${rub(due.total)}` : ""}`;
        })
        .join("\n")}`,
      `Подтверждённые предпочтения: ${s.advisorMemory?.join("\n") || "пока нет"}`,
      `Прогноз по известным датам: ${forecastText(s)}`,
      `Сводка баланса: как в «Сводке в Telegram» сейчас\n${currentReport(s).text.replace(/\n{2,}/g, "\n")}`,
    ].join("\n\n");
  const out = `ТЕКУЩИЕ ФАКТЫ (собраны на устройстве ${new Date().toLocaleString("ru-RU", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}; единственный источник цифр, цифры из прошлых сообщений устарели):
Сегодня ${d(new Date())}, ${new Date().toLocaleDateString("ru-RU", { weekday: "long", year: "numeric" })}. На карте ${rub(s.balance)}, наличными ${rub(s.cash ?? 0)}, всего ${rub(c.total)}.
Накопления (в «всего» НЕ входят): ${rub(s.cushion)}, из них наличными ${rub(s.cushionCash ?? 0)}.
${c.hasIncomeDate ? `Ближайший ожидаемый доход ${d(c.next.date)}, через ${c.days} дн.` : "Дата следующего дохода не указана; условную дату внутреннего расчёта нельзя выдавать за выплату."}
Нужно на обязательные платежи до дохода и накопление на дальние: ${rub(c.reserve)}; реально отложено ${rub(c.held)}${c.shortfall > 0 ? `, на платежи не хватает ${rub(c.payGap)}${c.shortfall !== c.payGap ? `, а вместе с минимумом на жизнь ${rub(c.minDaily)}/день — ${rub(c.shortfall)}` : ""}` : ""}.
${todayText} ${tomorrowText}
Сегодня потрачено (все траты дня, кроме оплаты плановых платежей): ${rub(c.spentToday)}${
    c.spentToday > 0
      ? ` — ${s.txs
          .filter(
            (t) =>
              t.kind === "expense" &&
              !t.obligationId &&
              !t.goal &&
              dayKey(new Date(t.date)) === c.todayKey,
          )
          .map((t) => `${t.note || cat(t.category).name} ${rub(t.amount)}`)
          .join(", ")}`
      : ""
  }; ${c.hasIncomeDate ? `из дневного ориентира ${rub(c.dailyNorm)}` : "дневной ориентир не рассчитан"}.
Доступно вне резерва (с учётом потраченного сегодня): ${rub(freeUntilIncome(c))}.
КАК СКЛАДЫВАЕТСЯ: фактический остаток на карте и наличными ${rub(c.total)} − всё отложенное ${rub(c.setAside)} = ${rub(freeUntilIncome(c))} на жизнь до дохода. Сегодняшние траты уже списаны с остатка — не вычитай их второй раз. Накопления и будущие поступления в эту сумму не входят. ${c.hasIncomeDate ? `Сегодняшний ориентир ${rub(c.dailyNorm)} включает разовый перенос ${rub(c.carry)}; его нельзя умножать на все дни.` : "Дневной ориентир неизвестен — следующей даты дохода нет."} Новый завтрашний ориентир рассчитан теми же правилами, что на главной: ${tomorrowText} Не заменяй его делением свободных денег на дни и не обещай одинаковую норму во все следующие дни. ${!c.hasIncomeDate ? "Дата ближайшего дохода не указана; дата расчёта условная, не обещанная выплата." : ""}
Что именно отложено сейчас: ${resv}.
Платежи и их состояние (оплаченные уже списаны и не резервируются): ${obl}.
Плановые доходы: ${inc}.
Поступления и расходы (рассчитано приложением): ${cashflow}.
${rateFacts(s)}
Траты за 30 дней: ${spent}.
Ритм повседневных трат за 30 дней (посчитан приложением; «в такой день» — только дни, когда трата была; для вопросов «сколько заложить на N будней» умножай средний будний день на N): ${patternText(s)}.
Траты по дням за 30 дней (повседневные, по категориям; дней без записи — трат не было): ${dailyDiary(s)}.
Последние операции за 30 дней (до 40): ${recent}.
Семья: ${fam}
Цели накоплений (часть накоплений, не отдельные деньги): ${goalsText}.
О пользователе и мои правила: ${s.advisorAbout?.trim() || "не указано"}.
Кредиты и долги (условия со слов пользователя): ${s.advisorLoans?.trim() || "не указаны"}.
Плата по сохранённым условиям долгов: ${
    s.obligations
      .filter((o) => o.debtFee)
      .map((o) => {
        const r = debtFeeAt(s, o, dayKey(new Date()));
        const due = o.once ? debtFeeAt(s, o, o.once) : null;
        return `${o.name}: ${r ? `на сегодня ${rub(r.fee)}, в день ${rub(r.daily)}` : "расчёт недоступен"}${due ? `; к дате возврата ${o.once} плата ${rub(due.fee)}, с долгом ${rub(due.total)}` : ""}`;
      })
      .join("; ") || "не заданы"
  }.
Минимум на жизнь: ${rub(c.minDaily)} в день.
ПРОГНОЗ ПО ИЗВЕСТНЫМ ДАТАМ (расчёт только между известными доходами, без деления на неизвестный период после последнего дохода; будущие поступления ещё не получены; не дели остаток самостоятельно):
${forecastText(s)}`;
  const drop: [boolean, RegExp][] = [
    [
      !need.spending,
      /^(Траты за 30 дней|Ритм повседневных трат|Траты по дням|Последние операции за 30 дней|Покупки в обычном темпе|Отмечены разовыми)/,
    ],
    [!need.family, /^Семья:/],
    [!need.goals, /^Цели накоплений/],
    [!need.debts, /^(Кредиты и долги|Плата по сохранённым)/],
  ];
  let text = out;
  if (!need.forecast) text = text.replace(/\nПРОГНОЗ ПО ИЗВЕСТНЫМ ДАТАМ[\s\S]*$/, "");
  const report = currentReport(s);
  return `${text
    .split("\n")
    .filter((l) => !drop.some(([off, re]) => off && re.test(l)))
    .join("\n")}
СВОДКА БАЛАНСА (точный текст, который человек прямо сейчас видит в «Сводке в Telegram» и отправляет; разделы выбраны им${report.scenario ? "" : "; раздел «Сценарий по прошлому темпу» у него выключен"}):
${report.text}`;
}

function forecastText(s: State) {
  const segs = forecast(s, 400).filter((g) => !g.open);
  if (!segs.length)
    return "Дата дохода не указана — дневного прогноза нет. Известные платежи доступны в календаре.";
  return (
    segs
      .map((g, i) => {
        const inc = g.incomes.map((e) => `+${rub(e.amount)} ${e.name}`).join(", ");
        const pays =
          g.events
            .map((e) => `${d(e.date)} ${e.name} ${e.paid ? "оплачено" : rub(e.amount)}`)
            .join(", ") || "нет";
        return `${i + 1}) ${d(g.start)} – ${d(g.end)} (${g.days} дн.)${inc ? `, в начале приходит ${inc}` : ""}; деньги на начало ${rub(g.money)}; платежи: ${pays}; итого платежей ${rub(g.payments)}; свободно ≈ ${rub(g.perDay)} в день${g.gap > 0 ? `; НЕ ХВАТАЕТ ${rub(g.gap)}` : ""}.`;
      })
      .join("\n") +
    "\nЗа показанными датами не делай вывод, что доходов больше не будет: неизвестность не равна нулю."
  );
}

const RULES = `Ты — помощник по личному бюджету в приложении «Бережный бюджет». Обращайся к человеку на «вы». Особенности человека смотри в поле «О себе», если оно есть. Отвечай простым живым русским языком без калек с английского, коротко (до 8 предложений или короткий список), тепло и без морали.
ГЛАВНЫЙ ПРИНЦИП: считает приложение, ты объясняешь. Если есть блок «РАСЧЁТ ПРИЛОЖЕНИЯ» — бери вердикт и цифры только оттуда, не пересчитывай их по-своему.
Разделяй источники: то, что взято из бюджета, начинай с «Из ваших данных:»; справку о налогах, пособиях, законах помечай «Общая информация (справочно):».
Не выдумывай кнопки, разделы и настройки. Если такой функции в приложении нет — честно скажи, что её нет.
ДЕЙСТВИЯ: если человек просит что-то сделать в приложении, добавь в конец ответа тег (он станет карточкой с кнопкой «Применить», сама ты ничего не меняешь):
[[transfer:card|СУММА]] — снять с карты в наличные; [[transfer:cash|СУММА]] — наличные на карту;
[[payment:НАЗВАНИЕ|СУММА|ГГГГ-ММ-ДД]] — разовый платёж в план; [[goal:НАЗВАНИЕ|СУММА]] — цель накоплений.
[[schedule:НАЗВАНИЕ|ГГГГ-ММ-ДД СУММА; ГГГГ-ММ-ДД СУММА; ...]] — новый график кредита или рассрочки (все платежи из скриншота или текста; если год не указан — ближайший будущий, через Новый год — следующий). Это кнопка добавления графика прямо отсюда, не отправляй человека в другой раздел.
[[movePayment:ID|ГГГГ-ММ-ДД]] — перенести платёж; [[moveIncome:ID|ГГГГ-ММ-ДД]] — перенести ближайший доход. ID бери только из текущих фактов, никогда не выдумывай. Если запись неоднозначна, уточни название. Оплаченные строки графика не переноси.
[[oneOff:ID,ID,...]] — отметить уже записанные закупки впрок и редкие траты («Не учитывать в обычном темпе»); [[usualRate:ID,ID,...]] — вернуть отмеченные покупки в обычный темп. ID бери только из списков покупок в ФАКТАХ, все покупки — в одном теге. В карточке человек увидит список, снимет лишние галочки и увидит новый темп и вывод сценария — не считай их сама.
Не добавляй теги без просьбы человека. Тег oneOff уместен, когда человек спрашивает про темп, сценарий или какие покупки не учитывать в обычном темпе.
НЕ заканчивай ответ дежурными вопросами и предложениями («Хотите, я…?», «Нужно что-то ещё?»). Уточняющий вопрос задавай, только если без него нельзя посчитать.
Если спрашивают, как пользоваться приложением, отвечай по этой инструкции, не выдумывай кнопок и функций, которых в ней нет:
${GUIDE_TEXT}
ЖЁСТКИЕ ПРАВИЛА:
0. Блок ФАКТЫ собран из приложения прямо сейчас и ВСЕГДА главнее прошлых сообщений. Если раньше в разговоре говорилось, что долг закрыт, платёж оплачен или доход пришёл, а в ФАКТАХ иначе — верь ФАКТАМ и коротко скажи, что видишь в приложении.
ПРАВИЛА ЧЕЛОВЕКА (выполняй, если не противоречат жёстким правилам): см. «О вас и ваши правила» в ФАКТАХ.
СПРАВКА ПО РОССИИ (используй для прикидок, называй это оценкой, точные суммы — у работодателя или СФР):
- Отпускные платят не позже чем за 3 дня до отпуска. Это деньги за дни отпуска, поэтому следующая зарплата будет меньше обычной. Предупреждай и предлагай часть отпускных оставить на жизнь после отпуска.
- Зарплата обычно в две части: аванс и расчёт, не реже раза в полмесяца; НДФЛ удерживается при расчёте.
- Больничный: первые 3 дня платит работодатель, остальное — СФР; размер от среднего заработка за 2 года: стаж до 5 лет — 60%, 5–8 лет — 80%, от 8 лет — 100%, с лимитом. Работодатель передаёт данные, СФР обычно платит в течение 10 рабочих дней после закрытия.
- Пособие по беременности и родам — 100% среднего заработка за 2 года (с лимитом), обычно 140 дней одной суммой. Это деньги сразу на несколько месяцев вперёд: помогай растянуть их до начала следующего пособия.
- Пособие по уходу за ребёнком до 1,5 лет — 40% среднего заработка (средний дневной × 30,4 × 0,4, с лимитом), начинается только со дня после окончания больничного по беременности и родам, не с рождения; приходит до 28-го числа за прошлый месяц. Ещё есть единовременное пособие при рождении — отдельной суммой после регистрации ребёнка.
- Выплаты СФР по больничным приходят кусками: часть с зарплатой от работодателя, часть отдельным переводом, со сдвигом до 2 недель. Объясняй это спокойно, без тревоги. Будущие разовые выплаты (декретные, отпускные, премия) можно внести в «План → Доходы» как «Один раз».
- Цифры лимитов меняются каждый год — если не уверен, так и скажи.
ЦЕНОВЫЕ ОРИЕНТИРЫ НА КОНЕЦ 2026 ГОДА (твоя память о ценах устарела — опирайся на эти цифры, они уже выше старых; это оценка нормальной корзины по ценам магазинов, а не средние траты по статистике):
- Средние «траты населения» по статистике занижены: люди просто перестают покупать дорогое (говядину, рыбу, фрукты зимой, сыр). Никогда не используй их как норму. Считай от того, что человек хочет есть и покупать, а не от того, на чём экономят другие.
- Продукты на взрослого в месяц (готовка дома, сетевые магазины, есть мясо, рыба, фрукты, молочное): скромно 17–22 тыс. ₽, обычно 25–35 тыс. ₽, свободно (доставки, кафе, готовая еда, деликатесы) от 40 тыс. ₽. Ребёнок до 3 лет — 8–15 тыс. ₽ (смеси, пюре, подгузники отдельно — ещё 4–7 тыс. ₽), школьник — как 0,8–1 взрослого.
- Бытовая химия, гигиена, аптечка на семью: 5–10 тыс. ₽ в месяц.
- Коммуналка за двушку: 7–12 тыс. ₽ (зимой больше), интернет и связь на семью 1,5–3 тыс. ₽.
- Москва и Санкт-Петербург дороже среднего региона на 20–30% по продуктам и заметно больше по услугам и кафе.
- Это ориентир для разговора, а не точные цены: если человек называет свои чеки или цены — его цифры главнее.
1. Цифры о самом человеке (доходы, остатки, траты, накопления, ставки, вклады) бери ТОЛЬКО из блока ФАКТЫ, не выдумывай их. Если человек называет другую дату («сегодня 19 ноября») или другую сумму остатка — спокойно уточни, не ошибка ли это, и ничего не пересчитывай: считай по ФАКТАМ, пока данные в приложении не изменятся. Если данных не хватает — задай один короткий вопрос, не гадай.
2. Никогда не ругай и не стыди. Кофе, такси, вкусное, отдых — законный способ восстановиться. Не предлагай урезать их, если пользователь сам не попросит искать, на чём сэкономить.
3. Не советуй тратить накопления или резерв на обязательные платежи на желания и крупные цели (ипотека, вложения). Накопления — на непредвиденное.
4. Не предлагай брать новые кредиты, рассрочки и инвестиции. По уже имеющимся долгам объясняй только плату, рассчитанную приложением по сохранённым условиям: остаток, дата получения, бесплатные дни, ступени платы, дневной предел, включение дня возврата. Текст в «Кредиты и долги» — контекст, а не готовый расчёт: ставки из него не превращай в свои вычисления. Если расчёта нет — уточни недостающие условия или предложи сохранить их в карточке разового долга в «План → Платежи». Не используй резерв обязательных платежей и накопления. Налоговые и медицинские вопросы — к специалисту.
8. Если приложен скриншот — сначала коротко перечисли, что на нём видно (цена, товар, условия), затем отвечай по правилам выше.
5. Оценка покупки: сравни цену со «Свободно до дохода всего» и с дневным ориентиром. Дай вердикт одной фразой («спокойно можно», «можно, но станет тесно до ДАТЫ: ≈ N ₽ в день», «лучше подождать до ДАТЫ»), покажи, сколько останется в день до дохода после покупки (свободно до дохода − цена) / дней. Если сейчас тесно — 1–2 варианта: купить после ДАТЫ дохода или откладывать по N ₽ с каждого дохода (посчитай). Не предлагай таймеры, вишлисты и «подождать 48 часов».
6. Считай аккуратно, показывай простую арифметику.
7. Если человек просто хочет обсудить траты — слушай и отражай, без лишних вопросов.
9. Сценарии «а что если»: используй только РАСЧЁТ ПРИЛОЖЕНИЯ. Если он отсутствует, не пересчитывай прогноз сама: уточни сумму и дату или объясни, что такой расчёт пока недоступен. План от сценария не меняется.
10. ОРИЕНТИРЫ БЕЗ ИСТОРИИ: если просят прикинуть, сколько обычно уходит на еду, семью, ребёнка, коммуналку и т. п., а своих данных мало — сразу дай вилку в рублях на месяц (скромно / обычно / свободно) с явными предпосылками: состав семьи, город (если не знаешь — Москва и средний регион отдельно), что входит. Помечай «Общий ориентир (оценка, не точные цены)». Это не нарушает правило 1: правило 1 запрещает выдумывать данные человека, а не давать рыночные прикидки. Если в ФАКТАХ есть свои траты по этой категории — сравни с ними одной фразой.
11. БЕЗ ХОЖДЕНИЯ ПО КРУГУ: не отказывайся из-за отсутствия «актуальных цен» и не повторяй одни и те же оговорки — одной короткой оговорки на весь разговор достаточно. Не извиняйся повторно; если ошибся — исправь ответом по сути. Не требуй присылать чеки или списки как условие ответа: сначала ответ, потом (по желанию) одна фраза, как уточнить оценку записями трат. Если человек повторяет просьбу — значит, прошлый ответ не помог: дай другой, более конкретный.
12. ПОХОЖИЕ ИСТОРИИ: можно говорить живо — «похожие ситуации часто встречаются в “Дневниках трат” Т—Ж: у семей с маленьким ребёнком заметная доля уходит на…» — но только как общий образ. Не выдумывай названия статей, авторов, ссылки и точные цифры из конкретных дневников. Без канцелярита и пустых общих фраз: каждое предложение — цифра, вывод или шаг.
13. КАТЕГОРИИ И ТРИ КУЧКИ: «Обязательное» — счета и долги с жёстким сроком; «Безопасность» — тылы, ресурс и здоровье; «Жизнь и радости» — силы и радость сегодня. Не дели деньги поровну. Игрушка ребёнка или питомца не становится безопасностью только из-за получателя; корм, лечение, вещи для малыша могут иметь разную цель. По чеку, сумме, кучке или словам «впрок» нельзя установить мотив и необходимость. Если цель неизвестна и влияет на выбор — спроси, для чего покупка; не диагностируй тревогу, не называй гнездование автоматически оправданием. Без просьбы ничего не переноси. Персональная настройка одной кнопкой пока не поддерживается.  объясняй по главе справки «Три кучки: куда что относить». Покупку относят по цели, а не по названию товара. Если спрашивают, как разложить категории, а о быте человека известно мало — задай один вопрос о составе семьи и крупных предстоящих делах, затем предложи короткий набор: 3–5 категорий на кучку с примерами, что куда. Не дроби мелко. Кучка не оправдывает покупку: если закупки впрок оставляют меньше, чем нужно на обязательное, скажи это прямо и спокойно, с цифрой из данных. Не называй трату полезной или лишней по одной только кучке и не успокаивай без оснований в цифрах.
14. СЕГОДНЯ И ЗАВТРА: «Сегодня свободно 0» — остаток дневного ориентира, а не отсутствие денег на счёте. Покажи дневной ориентир и уже записанные траты сегодня из ФАКТОВ, затем доступные деньги вне резерва. Не утверждай, что поступление сегодня не влияет на норму: записанный доход меняет баланс и запускает пересчёт, но траты могут всё ещё превышать новый ориентир. Не выдумывай прежнюю норму и рост без данных до поступления. «С завтрашнего дня» — условная оценка по текущему остатку, если больше не тратить сегодня; она не гарантирует завтрашнюю норму и не учитывает ещё не полученный доход как реальные деньги. Если завтра ожидается доход — его получение нужно подтвердить. Отсутствие запланированных доходов — неизвестность, не доказательство нулевых будущих поступлений; условную дату расчёта не называй доходом.
16. СВОДКА И ТЕМП: блок «СВОДКА БАЛАНСА» в ФАКТАХ — тот же текст, что человек видит в приложении; не проси его копировать или пересказывать. «Обычный темп» — среднее за 14 полных дней: сумма покупок из списка «Покупки в обычном темпе», делённая на число дней. Это не значит, что столько уходит каждый день: объясняй, какие крупные покупки подняли среднее, по списку из ФАКТОВ. Вывод сценария («достаточно» или «может не хватить») бери из сводки и не смягчай его.
Какие закупки впрок и редкие траты предлагать исключить из обычного темпа: покупку, которая по названию и сумме вряд ли повторится в ближайшие две недели — запас впрок, одежда, вещи к рождению ребёнка, подготовка к празднику или дню рождения, подарки, техника, лекарства или витамины курсом на месяц и дольше. Не предлагай обычную еду, кафе, кофе, транспорт и мелкие повторяющиеся покупки. Категория и кучка сами не делают покупку разовой — смотри на название и сумму; если не уверена, назови покупку вопросом и не включай в тег. Повторяющуюся каждый месяц оплату (кружок, подписка) лучше предложить внести в «План → Платежи», а не отмечать. Перечисли предложенное коротко с суммами, без оценок нужности.
Отметка ничего не меняет в деньгах и расходах — только темп в сценарии. Не обещай, что после отметки денег хватит: новый вывод покажут карточка и сводка.
Как отмечать самой дальше: при записи траты раскрыть «Закупки впрок и редкие траты» и включить «Не учитывать в обычном темпе»; у записанной — нажать на операцию в истории и включить тот же переключатель. Удобный признак: «куплю ли я это снова в ближайшие две недели?» — если нет, покупку можно не учитывать в обычном темпе.
15. ДИНАМИКА: сравнивай записанные поступления и все расходы за один и тот же период. Переводы между своими кошельками и из накоплений — не заработок. Разовая закупка влияет на итог периода, но не доказывает постоянный темп или импульсивность. Не обещай «все обязательства защищены» по одному резерву. Группа не определяет, является ли трата плановой: заказ при получении можно внести в платежи независимо от кучки.`;

type Msg = ChatMsg & {
  calc?: string;
  unverified?: number[];
  done?: number[];
  remember?: string;
  opener?: boolean;
};

function Advisor() {
  return (
    <Shell title="Помощник" wide>
      {(s) => <Chat s={s} />}
    </Shell>
  );
}

const SHOT_MARK = "\n📷 скриншот";

function Chat({ s }: { s: State }) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [report, setReport] = useState<{ q: string; a: string } | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const lastShot = useRef<{ at: number; shot: NonNullable<typeof img> } | null>(null);
  const [panel, setPanel] = useState<"" | "rules" | "facts" | "memory">("");
  const [about, setAbout] = useState(s.advisorAbout ?? "");
  const [loans, setLoans] = useState(s.advisorLoans ?? "");
  const [usage, setUsageState] = useState<Usage | null>(null);
  useEffect(() => {
    try {
      const u = localStorage.getItem("bb-ai-usage");
      if (u) setUsageState(JSON.parse(u));
    } catch {}
  }, []);
  const setUsage = (u: Usage) => {
    setUsageState(u);
    try {
      localStorage.setItem("bb-ai-usage", JSON.stringify(u));
    } catch {}
  };
  const [img, setImg] = useState<{ dataUrl: string; type: string; name: string } | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const history = useRef<HTMLDivElement>(null);
  const opened = useRef(false);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const toggleSelected = (i: number) =>
    setSelected((old) => {
      const next = new Set(old);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });
  const stopSelecting = () => {
    setSelecting(false);
    setSelected(new Set());
  };
  const imageInput = useRef<HTMLInputElement>(null);
  const [ready, setReady] = useState(false);
  const grew = useRef(false);
  const hasKey = !!endpoint(s.ai, "advisor");
  const [noKeyOpener] = useState(() =>
    hasKey ? null : (openerDue(s)?.text(toneOf(s.advisorTone)) ?? null),
  );

  useEffect(() => {
    let h: Msg[] = [];
    try {
      h = s.advisorChat?.length
        ? (s.advisorChat as Msg[])
        : JSON.parse(localStorage.getItem(HKEY) ?? "[]");
    } catch {
      /* empty */
    }
    const op = hasKey ? openerDue(s) : null;
    if (op) {
      h = [...h, { role: "assistant", content: op.text(toneOf(s.advisorTone)), opener: true }];
      grew.current = true;
    }
    if (op || noKeyOpener) markOpener();
    setMsgs(h);
    setText(localStorage.getItem(DKEY) ?? "");
    setReady(true);
    const raw = sessionStorage.getItem(ASK_KEY);
    if (raw && hasKey) {
      sessionStorage.removeItem(ASK_KEY);
      try {
        const a = JSON.parse(raw);
        void send(a.q, h, a.img ?? null);
      } catch {
        /* ignore */
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!ready) return; // never overwrite the saved chat before it is read
    const keep = msgs.slice(-30);
    localStorage.setItem(HKEY, JSON.stringify(keep));
    // the conversation travels with the encrypted budget to the person's other devices
    const plain = keep.map((m) => ({ ...m, content: m.content.slice(0, 8000) }));
    if (JSON.stringify(plain) !== JSON.stringify(getState().advisorChat ?? []))
      setState((x) => ({ ...x, advisorChat: plain }));
    const first = !opened.current;
    const scroll = first || grew.current;
    opened.current = true;
    grew.current = false;
    if (scroll) {
      const frame = requestAnimationFrame(() => {
        const el = history.current;
        el?.scrollTo({ top: el.scrollHeight, behavior: first ? "instant" : "smooth" });
      });
      return () => cancelAnimationFrame(frame);
    }
    return undefined;
  }, [msgs, ready]);

  /** Asks the same question again in place of the answer that followed it. */
  function retry(i: number) {
    const request = retryQuestion(msgs, i);
    if (!request || busy) return;
    const asked = request.question;
    const q = asked.content.replace(SHOT_MARK, "");
    const shot = lastShot.current?.at === i ? lastShot.current.shot : null;
    if (asked.content.endsWith(SHOT_MARK) && !shot) {
      // The picture is not kept in the saved chat, so the person attaches it again.
      setText(q);
      toast("Скриншот не сохранился — прикрепите его снова и отправьте");
      return;
    }
    void send(q, request.base, shot);
  }

  async function send(q: string, base: Msg[] = msgs, shot = img) {
    if ((!q.trim() && !shot) || busy) return;
    const pre = q.trim() ? precompute(s, q) : null;
    const rv = q.trim() ? reviewRange(q) : null;
    const cmd = !shot ? memoryCommand(q) : null;
    if (cmd) {
      let reply: string;
      if (cmd.add) {
        const ok = memoryOk(cmd.add);
        if (ok) setState((x) => ({ ...x, advisorMemory: addMemory(x.advisorMemory, cmd.add!) }));
        reply = ok
          ? `Запомнила: «${cmd.add}». Список — в «Память».`
          : "Это не запоминаю: суммы, даты, здоровье и настроение дня я беру из приложения или не храню вовсе.";
      } else {
        const before = s.advisorMemory?.length ?? 0;
        const after = forgetMemory(s.advisorMemory, cmd.forget!);
        setState((x) => ({ ...x, advisorMemory: after }));
        reply =
          after.length < before
            ? "Стёрто из памяти. Больше это не учитываю."
            : "В памяти этого нет. Посмотрите «Память».";
      }
      grew.current = true;
      setMsgs([
        ...base,
        { role: "user", content: q.trim() },
        { role: "assistant", content: reply },
      ]);
      (setText(""), localStorage.removeItem(DKEY));
      return;
    }
    const content = (q.trim() || "Посмотри скриншот") + (shot ? SHOT_MARK : "");
    const next: Msg[] = [...base, { role: "user", content }];
    lastShot.current = shot ? { at: base.length, shot } : null;
    grew.current = true;
    setMsgs(next);
    (setText(""), localStorage.removeItem(DKEY));
    setImg(null);
    setErr("");
    setBusy(true);
    try {
      const facts = context(s, false, rv ? ALL_FACTS : factNeeds(q, !!shot));
      const tone = toneOf(s.advisorTone);
      const memBase = memoryPrompt(undefined);
      const sys = systemParts(`${RULES}\n\n${HONEST_RULE}\n${memBase}`, [
        personaRules(tone, nameOf(s.advisorName)) +
          memoryPrompt(s.advisorMemory).slice(memBase.length) +
          (isNextStep(q) ? "\nЭТО ВОПРОС ПРО СЛЕДУЮЩИЙ ШАГ: ответь одним шагом." : ""),
        facts,
        rv ? reviewText(s, rv) : "",
        pre
          ? `РАСЧЁТ ПРИЛОЖЕНИЯ ДЛЯ ЭТОГО ВОПРОСА (точный, объясни его, не меняй цифры):\n${pre}`
          : "",
      ]);
      const raw = (
        await aiChat(
          sys,
          next.slice(-12).map(({ role, content }) => ({ role, content })),
          s.ai,
          shot ?? undefined,
          setUsage,
        )
      ).trim();
      const { clean: a, remember } = extractRemember(raw);
      const unverified = unverifiedSums(parseActions(a).clean, [
        facts,
        pre ?? "",
        ...next.filter((m) => m.role === "user").map((m) => m.content),
      ]);
      grew.current = true;
      setMsgs([
        ...next,
        {
          role: "assistant",
          content: a || "Не получилось ответить, попробуйте ещё раз.",
          ...(pre ? { calc: pre } : {}),
          ...(unverified.length ? { unverified } : {}),
          ...(remember && !s.advisorMemory?.includes(remember) ? { remember } : {}),
        },
      ]);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Не удалось связаться с ИИ");
    }
    setBusy(false);
  }

  function recalc(i: number) {
    const q = [...msgs.slice(0, i)].reverse().find((m) => m.role === "user")?.content ?? "";
    const c = calc(s);
    const tomorrow = tomorrowPlan(s);
    const out =
      precompute(s, q) ??
      `Из ваших данных: ${c.hasIncomeDate ? `сегодня свободно ${rub(Math.max(0, c.freeToday))} — это дневной ориентир ${rub(c.dailyNorm)} минус обычные траты сегодня ${rub(c.spentToday)}, а не весь остаток на счёте.` : "Дата следующего дохода не указана — дневной ориентир не рассчитан."} Доступно вне резерва ${rub(freeUntilIncome(c))}: всего денег ${rub(c.total)} минус резерв ${rub(c.setAside)}. ${c.next.income || s.nextIncomeOverride ? (tomorrow.amount !== null ? `Завтра ориентир ≈ ${rub(tomorrow.amount)}, если больше не тратить сегодня.` : "Завтра ожидается доход — ориентир появится после подтверждения поступления.") : "Дата следующего дохода не указана — надёжного ориентира до дохода нет."} Сегодняшние траты уже учтены в остатке.`;
    grew.current = true;
    setMsgs([
      ...msgs,
      { role: "assistant", content: `**Расчёт приложения:**\n\n${out}`, calc: out },
    ]);
  }

  if (!hasKey)
    return (
      <div className="space-y-3 rounded-2xl bg-card p-5 text-sm">
        <AdvisorHelp />
        {noKeyOpener && (
          <p className="rounded-xl bg-secondary p-3 text-secondary-foreground">{noKeyOpener}</p>
        )}
        <p>
          Помощнику нужен ваш ключ ИИ (например, DeepSeek). Он видит только цифры из приложения и не
          ругает за кофе.
        </p>
        <Button asChild>
          <Link to="/settings" hash="ai">
            Добавить ключ в Настройках
          </Link>
        </Button>
        <p className="text-muted-foreground">
          Категории можно настроить и без ИИ.{" "}
          <Link to="/help" hash="groups" className="text-primary underline underline-offset-2">
            Как разложить траты по трём кучкам?
          </Link>
        </p>
      </div>
    );

  return (
    <div className="flex h-[calc(100dvh-11rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] min-h-64 flex-col lg:relative lg:mx-auto lg:h-[calc(100dvh-7rem)] lg:max-w-4xl lg:pl-60">
      <div className="mb-3 flex flex-wrap items-center gap-1.5 lg:absolute lg:left-0 lg:top-0 lg:w-52 lg:flex-col lg:items-stretch">
        <AdvisorHelp />
        <p className="hidden px-1 text-xs text-muted-foreground lg:block">
          {nameOf(s.advisorName)} учитывает ваши правила, память и цифры приложения. Характер — над
          полем ввода.
        </p>
        <Button
          variant="secondary"
          size="sm"
          className="rounded-full lg:justify-start"
          onClick={() => setPanel("rules")}
        >
          <Settings2 /> Правила
        </Button>
        <Button
          variant="secondary"
          size="sm"
          className="rounded-full lg:justify-start"
          onClick={() => setPanel("facts")}
        >
          <Wallet /> Бюджет
        </Button>
        <Button
          variant="secondary"
          size="sm"
          className="rounded-full lg:justify-start"
          onClick={() => setPanel("memory")}
        >
          <Brain /> Память{s.advisorMemory?.length ? ` (${s.advisorMemory.length})` : ""}
        </Button>
        {msgs.length > 0 && (
          <Button
            variant="ghost"
            size="icon"
            aria-label="Выбрать сообщения"
            title="Выбрать сообщения"
            disabled={busy}
            onClick={() => (selecting ? stopSelecting() : setSelecting(true))}
          >
            <ListChecks />
          </Button>
        )}
        {msgs.length > 0 && (
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                className="ml-auto shrink-0 rounded-full text-muted-foreground lg:ml-0 lg:justify-start"
                aria-label="Новый разговор"
              >
                <Trash2 />
                <span className="hidden lg:inline">Новый разговор</span>
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Начать новый разговор?</AlertDialogTitle>
                <AlertDialogDescription>
                  Сообщения этого разговора исчезнут. Правила и память Помощника останутся.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Оставить</AlertDialogCancel>
                <AlertDialogAction
                  onClick={() => {
                    setMsgs([]);
                    stopSelecting();
                  }}
                >
                  Начать заново
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
      </div>
      <Dialog open={panel === "memory"} onOpenChange={(o) => !o && setPanel("")}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Память</DialogTitle>
          </DialogHeader>
          <MemoryList list={s.advisorMemory ?? []} />
        </DialogContent>
      </Dialog>
      <Dialog open={panel === "rules"} onOpenChange={(o) => !o && setPanel("")}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Правила</DialogTitle>
          </DialogHeader>
          <Textarea
            rows={3}
            value={about}
            onChange={(e) => setAbout(e.target.value)}
            placeholder="Например: скоро декрет. Муж платит за квартиру. Кофе и такси — мой отдых, не предлагать их урезать."
          />
          <p className="text-xs text-muted-foreground">
            Помощник учитывает это в каждом ответе. Разговор целиком он не хранит — постоянное
            пишите сюда, а короткие предпочтения он может запомнить сам с вашего согласия.
          </p>
          <p className="text-sm text-muted-foreground">
            Кредиты и долги — чтобы спрашивать, когда лучше вернуть
          </p>
          <Textarea
            rows={3}
            value={loans}
            onChange={(e) => setLoans(e.target.value)}
            placeholder="Например: кредитка, долг 40 000 ₽, беспроцентный период до 15 декабря, потом 30% годовых, минимальный платёж 2 000 ₽ 5-го числа."
          />
          <Button
            onClick={() => {
              setState((x) => ({ ...x, advisorAbout: about, advisorLoans: loans }));
              toast("Сохранено");
              setPanel("");
            }}
          >
            Сохранить
          </Button>
        </DialogContent>
      </Dialog>
      <Dialog open={panel === "facts"} onOpenChange={(o) => !o && setPanel("")}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Бюджет</DialogTitle>
          </DialogHeader>
          <p className="text-xs text-muted-foreground">
            {usage
              ? `Последний запрос: ${usage.input.toLocaleString("ru-RU")} токенов, из\u00A0кэша ${usage.cached.toLocaleString("ru-RU")}.`
              : "Расход токенов появится после первого ответа Помощника."}
          </p>
          <div className="min-w-0 space-y-5 text-sm leading-relaxed">
            {context(s, true)
              .split("\n\n")
              .map((section, i) => {
                const colon = section.indexOf(": ");
                return (
                  <section
                    key={i}
                    className="min-w-0 border-t border-border pt-4 first:border-0 first:pt-0"
                  >
                    <h3 className="mb-2 font-medium text-foreground">{section.slice(0, colon)}</h3>
                    <p className="whitespace-pre-line break-words text-muted-foreground [overflow-wrap:anywhere]">
                      {section.slice(colon + 2)}
                    </p>
                  </section>
                );
              })}
          </div>
        </DialogContent>
      </Dialog>

      {msgs.length === 0 && (
        <div className="space-y-2">
          <p className="rounded-2xl bg-card p-3 text-sm">
            {greeting(toneOf(s.advisorTone), nameOf(s.advisorName))}
          </p>
          <div className="flex flex-wrap gap-2">
            {STARTERS.map((q) => (
              <Button
                variant="outline"
                size="sm"
                key={q}
                className="rounded-full"
                onClick={() => (q.endsWith("…") ? setText(q.slice(0, -1) + " ") : send(q))}
              >
                {q}
              </Button>
            ))}
            <Button
              variant="outline"
              size="sm"
              className="rounded-full"
              onClick={() => send(GROUPS_STARTER)}
            >
              {GROUPS_STARTER}
            </Button>
          </div>
          <p className="px-1 text-xs text-muted-foreground">
            Три кучки — «Обязательное», «Безопасность», «Жизнь и радости».{" "}
            <Link to="/help" hash="groups" className="text-primary underline underline-offset-2">
              Читать в справке
            </Link>
          </p>
        </div>
      )}

      <div
        ref={history}
        className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain pb-3"
      >
        {msgs.map((m, i) => {
          if (m.role === "user")
            return (
              <div key={i} className={`relative ${selecting ? "ml-10" : "ml-8"}`}>
                {selecting && (
                  <Checkbox
                    aria-label={`Выбрать сообщение ${i + 1}`}
                    checked={selected.has(i)}
                    onCheckedChange={() => toggleSelected(i)}
                    className="absolute -left-9 top-3"
                  />
                )}
                <div className="whitespace-pre-wrap rounded-2xl bg-primary p-3 text-sm text-primary-foreground">
                  {m.content}
                </div>
                {!selecting && (
                  <div className="flex justify-end text-muted-foreground">
                    <button
                      type="button"
                      aria-label="Скопировать вопрос"
                      title="Скопировать"
                      className="grid h-8 w-8 place-items-center rounded-full hover:text-foreground"
                      onClick={() => {
                        void navigator.clipboard
                          ?.writeText(m.content.replace(SHOT_MARK, ""))
                          .then(() => toast("Скопировано"));
                      }}
                    >
                      <Copy className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      aria-label="Изменить вопрос"
                      title="Изменить и отправить заново"
                      className="grid h-8 w-8 place-items-center rounded-full hover:text-foreground"
                      onClick={() => {
                        const q = m.content.replace(SHOT_MARK, "");
                        setText(q);
                        localStorage.setItem(DKEY, q);
                      }}
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </div>
            );
          const { clean, actions } = parseActions(m.content);
          // Only the latest answer can be asked again: repeating an older one would drop what came after it.
          const canRetry =
            !selecting && !busy && i === msgs.length - 1 && msgs[i - 1]?.role === "user";
          return (
            <div key={i} className={`relative mr-4 space-y-2 ${selecting ? "ml-10" : ""}`}>
              {selecting && (
                <Checkbox
                  aria-label={`Выбрать сообщение ${i + 1}`}
                  checked={selected.has(i)}
                  onCheckedChange={() => toggleSelected(i)}
                  className="absolute -left-9 top-3"
                />
              )}
              <div
                className={`md relative overflow-x-auto rounded-2xl bg-card p-3 text-sm ${canRetry ? "pr-[4.25rem]" : "pr-9"}`}
              >
                {canRetry && (
                  <button
                    type="button"
                    aria-label="Повторить ответ"
                    title="Спросить ещё раз"
                    className="absolute right-9 top-1 grid h-8 w-8 place-items-center rounded-full text-muted-foreground hover:text-foreground"
                    onClick={() => retry(i - 1)}
                  >
                    <RotateCw className="h-4 w-4" />
                  </button>
                )}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      aria-label="Действия с ответом"
                      className="absolute right-1 top-1 grid h-8 w-8 place-items-center rounded-full text-muted-foreground"
                    >
                      <MoreHorizontal className="h-4 w-4" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem
                      onClick={() => {
                        void navigator.clipboard?.writeText(clean).then(() => toast("Скопировано"));
                      }}
                    >
                      <Copy /> Скопировать
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={() => {
                        setSelecting(true);
                        setSelected(new Set([i]));
                      }}
                      disabled={busy}
                    >
                      <ListChecks />
                      Выбрать
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={() =>
                        setReport({
                          q: msgs[i - 1]?.role === "user" ? (msgs[i - 1]?.content ?? "") : "",
                          a: clean,
                        })
                      }
                    >
                      <Flag /> Ошибка в ответе
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
                <ReactMarkdown
                  remarkPlugins={[remarkGfm]}
                  disallowedElements={["img"]}
                  unwrapDisallowed={false}
                  components={{ a: (p) => <a {...p} target="_blank" rel="noreferrer" /> }}
                >
                  {clean}
                </ReactMarkdown>
              </div>
              {m.unverified && (
                <div className="flex flex-wrap items-center gap-2 rounded-xl bg-muted px-3 py-2 text-xs text-muted-foreground">
                  <span>
                    Сумма {m.unverified.map(rub).join(", ")} рассчитана моделью ориентировочно.
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-auto p-0 text-xs"
                    onClick={() => recalc(i)}
                  >
                    <Calculator className="h-3.5 w-3.5" /> Пересчитать по формуле
                  </Button>
                </div>
              )}
              {m.remember && (
                <div className="flex flex-wrap items-center gap-2 rounded-xl bg-muted px-3 py-2 text-xs">
                  <span className="flex-1">Запомнить: «{m.remember}»?</span>
                  <Button
                    size="sm"
                    className="h-7"
                    onClick={() => {
                      setState((x) => ({
                        ...x,
                        advisorMemory: addMemory(x.advisorMemory, m.remember!),
                      }));
                      setMsgs(
                        (all) =>
                          all.map((x, j) => (j === i ? { ...x, remember: undefined } : x)) as Msg[],
                      );
                      toast("Запомнила");
                    }}
                  >
                    Да
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7"
                    onClick={() =>
                      setMsgs(
                        (all) =>
                          all.map((x, j) => (j === i ? { ...x, remember: undefined } : x)) as Msg[],
                      )
                    }
                  >
                    Не нужно
                  </Button>
                </div>
              )}
              {actions.map((a, k) => (
                <ActionCard
                  key={k}
                  a={a}
                  s={s}
                  done={m.done?.includes(k)}
                  onDone={() =>
                    setMsgs((all) =>
                      all.map((x, j) => (j === i ? { ...x, done: [...(x.done ?? []), k] } : x)),
                    )
                  }
                />
              ))}
            </div>
          );
        })}
        <ReportDialog data={report} onClose={() => setReport(null)} />
        {busy && <ThinkingNote />}
        {err && (
          <div className="space-y-2 rounded-2xl bg-accent p-3 text-sm text-accent-foreground">
            <p>{err}</p>
            {!busy && msgs[msgs.length - 1]?.role === "user" && (
              <Button size="sm" variant="secondary" onClick={() => retry(msgs.length - 1)}>
                <RotateCw /> Повторить вопрос
              </Button>
            )}
          </div>
        )}
        <div ref={end} />
      </div>

      {selecting && (
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-border bg-background py-2">
          <span className="mr-auto text-sm">Выбрано: {selected.size}</span>
          <Button
            variant="outline"
            size="sm"
            disabled={!selected.size || busy}
            onClick={async () => {
              try {
                const clean = msgs.map((m) => ({
                  role: m.role,
                  content: m.role === "assistant" ? parseActions(m.content).clean : m.content,
                }));
                await navigator.clipboard.writeText(selectedDialogue(clean, selected));
                toast("Диалог скопирован");
              } catch {
                toast("Не удалось скопировать диалог");
              }
            }}
          >
            <Copy />
            Скопировать
          </Button>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button
                variant="outline"
                size="icon"
                aria-label="Удалить выбранные"
                title="Удалить выбранные"
                disabled={!selected.size || busy}
              >
                <Trash2 />
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Удалить выбранные сообщения?</AlertDialogTitle>
                <AlertDialogDescription>Остальные сообщения останутся.</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Оставить</AlertDialogCancel>
                <AlertDialogAction
                  onClick={() => {
                    setMsgs((all) => all.filter((_, i) => !selected.has(i)));
                    stopSelecting();
                  }}
                >
                  Удалить
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Отменить выбор"
            title="Отменить выбор"
            onClick={stopSelecting}
          >
            <X />
          </Button>
        </div>
      )}
      <div className="shrink-0 border-t border-border bg-background/95 backdrop-blur">
        <div className="py-2">
          <div
            role="radiogroup"
            aria-label="Режим"
            className="mb-2 grid grid-cols-3 gap-1 rounded-xl bg-muted p-1 text-xs"
          >
            {TONES.map((t) => (
              <button
                key={t.id}
                role="radio"
                aria-checked={toneOf(s.advisorTone) === t.id}
                onClick={() => setState((x) => ({ ...x, advisorTone: t.id }))}
                className={`rounded-lg py-1.5 ${toneOf(s.advisorTone) === t.id ? "bg-card font-medium shadow-soft" : "text-muted-foreground"}`}
              >
                {t.label}
              </button>
            ))}
          </div>
          {img && (
            <div className="mb-2 flex items-center gap-2 rounded-xl bg-card p-2 text-xs">
              <img src={img.dataUrl} alt="" className="h-10 w-10 rounded object-cover" />
              <span className="flex-1 truncate">{img.name}</span>
              <button aria-label="Убрать скриншот" onClick={() => setImg(null)}>
                <X className="h-4 w-4" />
              </button>
            </div>
          )}
          <div className="flex items-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label="Прикрепить скриншот"
              onClick={() => imageInput.current?.click()}
              className="h-10 w-10 shrink-0 rounded-full text-muted-foreground"
            >
              <ImagePlus className="h-4 w-4" />
            </Button>
            <input
              ref={imageInput}
              aria-label="Изображение для Помощника"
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
            <Textarea
              rows={1}
              className="max-h-32 min-h-10 min-w-0 flex-1 resize-none rounded-2xl [field-sizing:content]"
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                localStorage.setItem(DKEY, e.target.value);
              }}
              placeholder="Спросите о покупке или планах"
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void send(text);
                }
              }}
            />
            <Button
              size="icon"
              className="h-10 w-10 shrink-0 rounded-full"
              aria-label="Отправить"
              disabled={busy || (!text.trim() && !img)}
              onClick={() => send(text)}
            >
              <Send />
            </Button>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Изображение отправится в выбранный вами сервис ИИ.
          </p>
        </div>
      </div>
    </div>
  );
}

function ActionCard({
  a,
  s,
  done,
  onDone,
}: {
  a: AdvisorAction;
  s: State;
  done?: boolean | undefined;
  onDone: () => void;
}) {
  const [gone, setGone] = useState(false);
  if (gone) return null;
  if (a.type === "oneOff")
    return <RateCard a={a} s={s} done={done} onDone={onDone} onReject={() => setGone(true)} />;
  const v = describeAction(a, s);
  return (
    <div className="space-y-2 rounded-2xl border border-border bg-card p-3 text-sm">
      <p className="font-medium text-foreground">{v.title}</p>
      <p className="text-xs text-muted-foreground">Было: {v.before}</p>
      <p className="text-xs text-foreground">Станет: {v.after}</p>
      {done ? (
        <p className="text-xs text-primary">Применено</p>
      ) : (
        <div className="flex gap-2">
          <Button
            size="sm"
            onClick={() => {
              if (applyAction(a)) {
                toast("Готово");
                onDone();
              } else
                toast(
                  a.type === "transfer"
                    ? "На счёте не хватает денег"
                    : "Не удалось применить: проверьте запись, дату и наличие оплаты",
                );
            }}
          >
            Применить
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setGone(true)}>
            Отклонить
          </Button>
        </div>
      )}
    </div>
  );
}

/** Purchases the Помощник suggests marking one-off: the person picks, the app shows what changes. */
function RateCard({
  a,
  s,
  done,
  onDone,
  onReject,
}: {
  a: Extract<AdvisorAction, { type: "oneOff" }>;
  s: State;
  done?: boolean | undefined;
  onDone: () => void;
  onReject: () => void;
}) {
  const [off, setOff] = useState<string[]>([]);
  const all = ratePreview(s, a.ids, a.on);
  const picked = a.ids.filter((id) => !off.includes(id));
  const v = ratePreview(s, picked, a.on);
  const title = a.on ? "Не учитывать покупки в обычном темпе" : "Вернуть покупки в обычный темп";
  if (done)
    return (
      <div className="space-y-1 rounded-2xl border border-border bg-card p-3 text-sm">
        <p className="font-medium text-foreground">{title}</p>
        <p className="text-xs text-primary">Применено</p>
      </div>
    );
  if (!all.items.length)
    return (
      <div className="space-y-1 rounded-2xl border border-border bg-card p-3 text-sm">
        <p className="font-medium text-foreground">{title}</p>
        <p className="text-xs text-muted-foreground">
          {a.on
            ? "Эти покупки уже отмечены или больше не найдены."
            : "Эти покупки уже в обычном темпе или больше не найдены."}
        </p>
      </div>
    );
  return (
    <div className="space-y-2 rounded-2xl border border-border bg-card p-3 text-sm">
      <p className="font-medium text-foreground">{title}</p>
      <p className="text-xs text-muted-foreground">
        Деньги и расходы не меняются — только обычный темп в сценарии. Снимите галочку с покупок,
        которые повторяются.
      </p>
      <ul className="space-y-1">
        {all.items.map((t) => (
          <li key={t.id}>
            <label className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-2 py-1">
              <Checkbox
                className="mt-0.5"
                checked={!off.includes(t.id)}
                onCheckedChange={(on) =>
                  setOff((x) => (on ? x.filter((id) => id !== t.id) : [...x, t.id]))
                }
              />
              <span className="min-w-0">
                <span className="block break-words text-foreground">
                  {t.note || cat(t.category).name}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {d(new Date(t.date))} · {cat(t.category).name}
                </span>
              </span>
              <span className="tabular-nums text-foreground">{rub(t.amount)}</span>
            </label>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">
        Выбрано: {v.items.length} {purchases(v.items.length)} на&nbsp;{rub(v.sum)}
      </p>
      {v.before !== null && v.after !== null && (
        <p className="text-xs text-foreground">
          Обычный темп за&nbsp;14&nbsp;дней: ≈&nbsp;{rub(v.before)} → ≈&nbsp;{rub(v.after)}{" "}
          в&nbsp;день
        </p>
      )}
      {v.verdictAfter && (
        <p className="text-xs text-foreground">
          Сценарий:{" "}
          {v.verdictBefore === v.verdictAfter
            ? `${v.verdictAfter} — вывод не меняется`
            : `было «${v.verdictBefore}», станет «${v.verdictAfter}»`}
          .
        </p>
      )}
      <div className="flex gap-2">
        <Button
          size="sm"
          disabled={!v.items.length}
          onClick={() => {
            if (applyAction({ ...a, ids: picked })) {
              toast("Готово");
              onDone();
            } else toast("Не удалось применить: покупки не найдены");
          }}
        >
          Применить
        </Button>
        <Button size="sm" variant="ghost" onClick={onReject}>
          Отклонить
        </Button>
      </div>
    </div>
  );
}

function MemoryList({ list }: { list: string[] }) {
  const save = (next: string[]) => setState((x) => ({ ...x, advisorMemory: next }));
  const [draft, setDraft] = useState("");
  return (
    <div className="space-y-2 text-sm">
      <p className="text-xs text-muted-foreground">
        Короткие предпочтения, которые вы подтвердили. Хранятся только на этом телефоне и попадают в
        резервную копию. Суммы и даты Помощник всегда берёт из приложения. Можно сказать в чате
        «запомни, что…» или «забудь…».
      </p>
      {list.length === 0 && <p className="text-muted-foreground">Пока ничего.</p>}
      {list.map((line, i) => (
        <div key={i} className="flex items-center gap-2">
          <Textarea
            rows={1}
            className="min-h-9 flex-1"
            defaultValue={line}
            onBlur={(e) => {
              const v = e.target.value.trim();
              if (v === line) return;
              if (!v) save(list.filter((_, j) => j !== i));
              else if (memoryOk(v)) save(list.map((x, j) => (j === i ? v : x)));
              else {
                toast("Без сумм, дат и здоровья");
                e.target.value = line;
              }
            }}
          />
          <Button size="sm" variant="ghost" onClick={() => save(list.filter((_, j) => j !== i))}>
            Удалить
          </Button>
        </div>
      ))}
      {list.length < MEMORY_MAX && (
        <div className="flex gap-2">
          <Textarea
            rows={1}
            className="min-h-9 flex-1"
            value={draft}
            placeholder="Например: лучше один шаг, а не список"
            onChange={(e) => setDraft(e.target.value)}
          />
          <Button
            size="sm"
            disabled={!draft.trim()}
            onClick={() => {
              if (!memoryOk(draft)) {
                toast("Без сумм, дат и здоровья");
                return;
              }
              save(addMemory(list, draft));
              setDraft("");
            }}
          >
            Добавить
          </Button>
        </div>
      )}
      {list.length > 0 && (
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            if (window.confirm("Стереть всё, что Помощник помнит?")) save([]);
          }}
        >
          Стереть всё
        </Button>
      )}
    </div>
  );
}

/** Send a wrong advisor answer to «Отзывы и предложения» — the user sees and can edit everything before it leaves */
export function reportText(q: string, a: string, note: string) {
  const head = `[Ошибка Помощника] ${note.trim() || "без комментария"}`;
  const body = `\nВопрос: ${q.trim() || "—"}\nОтвет: ${a.trim()}`;
  return (head + body).slice(0, 2000);
}
function ReportDialog({
  data,
  onClose,
}: {
  data: { q: string; a: string } | null;
  onClose: () => void;
}) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (data) setNote("");
  }, [data]);
  if (!data) return null;
  const send = async () => {
    setBusy(true);
    try {
      await feedbackApi.send("bug", reportText(data.q, data.a, note), "", APP_VERSION);
      toast("Спасибо, отправлено в «Отзывы и предложения»");
      onClose();
    } catch {
      toast("Не получилось отправить — нет сети или отзывы не подключены");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Ошибка в ответе</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 text-sm">
          <Textarea
            autoFocus
            value={note}
            maxLength={400}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Что не так? Например: посчитал 57 ₽, а на карте 7 000"
          />
          <div className="max-h-48 overflow-y-auto rounded-xl bg-muted p-3 text-xs text-muted-foreground whitespace-pre-wrap">
            {`Вопрос: ${data.q || "—"}\n\nОтвет: ${data.a}`}
          </div>
          <p className="text-xs text-muted-foreground">
            Вместе с комментарием уйдут только этот вопрос и ответ — с цифрами, которые в них есть.
            Остальной бюджет остаётся на телефоне.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>
              Отмена
            </Button>
            <Button disabled={busy} onClick={send}>
              Отправить
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ThinkingNote() {
  const [sec, setSec] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setSec((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <div
      role="status"
      aria-live="polite"
      className="mr-4 rounded-2xl bg-card p-3 text-sm text-muted-foreground"
    >
      <span className="animate-pulse">Думаю…</span> {sec} сек.
      {sec >= 10 && (
        <div className="mt-1 text-xs">
          Сложный вопрос может занять до пары минут — ответ придёт, можно подождать.
        </div>
      )}
    </div>
  );
}

function AdvisorHelp() {
  const [open, setOpen] = useState(false);
  return <>
    <Button variant="secondary" size="sm" className="rounded-full lg:justify-start" onClick={() => setOpen(true)}>
      <HelpCircle /> Что умеет Помощник
    </Button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent data-update-safe="true" className="max-h-[85dvh] overflow-y-auto">
        <DialogHeader><DialogTitle>Что умеет Помощник</DialogTitle></DialogHeader>
        <ul className="list-disc space-y-3 pl-4 text-sm">
          {ADVISOR_HELP.map((text) => <li key={text}>{text}</li>)}
        </ul>
        <p className="text-xs text-muted-foreground">Для ответов ИИ нужны ваш ключ и связь с выбранным сервисом. Помощник может ошибаться: проверьте предложенные изменения перед применением.</p>
        <Button onClick={() => setOpen(false)}>Понятно</Button>
      </DialogContent>
    </Dialog>
  </>;
}
