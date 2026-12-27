import { Switch } from "@/components/ui/switch";

export function RateExclusion({
  value,
  onChange,
}: {
  value: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <div className="space-y-1 rounded-xl bg-secondary p-3">
      <label className="flex items-center justify-between gap-3 text-sm">
        Не учитывать в обычном темпе
        <Switch checked={value} onCheckedChange={onChange} />
      </label>
      <p className="text-xs text-muted-foreground">
        Для закупок впрок и редких трат. Сумма остаётся в&nbsp;расходах и&nbsp;вычитается
        из&nbsp;кошелька, но&nbsp;не&nbsp;повторяется в&nbsp;сценарии будущих трат.
      </p>
    </div>
  );
}
