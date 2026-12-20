import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { exportBackup, fileBackupDue } from "@/lib/backup";
import type { State } from "@/lib/budget";
export function BackupReminder({ s }: { s: State }) {
  const [hidden, setHidden] = useState(false);
  if (hidden || !fileBackupDue(s)) return null;
  return (
    <div className="mb-3 space-y-2 border-b border-border pb-3 text-sm">
      <p>
        Пора обновить резервный файл. Очистка данных Chrome удаляет обе копии на&nbsp;устройстве.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="secondary" onClick={exportBackup}>
          <Download />
          Сохранить файл
        </Button>
        <Link to="/settings" hash="vault" className="text-primary underline">
          Облачная копия
        </Link>
        <Button size="sm" variant="ghost" onClick={() => setHidden(true)}>
          Позже
        </Button>
      </div>
    </div>
  );
}
