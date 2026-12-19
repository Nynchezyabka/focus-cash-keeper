import { createFileRoute } from "@tanstack/react-router";
import { Shell, meta } from "@/components/Shell";
import { BalanceReports } from "@/components/BalanceReports";

export const Route = createFileRoute("/reports")({
  head: () =>
    meta(
      "Сводка в Telegram — Бережный бюджет",
      "Сводка баланса в Telegram: отправка в выбранный чат без настройки или раз в день через своего бота.",
    ),
  component: () => <Shell title="Сводка в Telegram">{(s) => <BalanceReports s={s} />}</Shell>,
});
