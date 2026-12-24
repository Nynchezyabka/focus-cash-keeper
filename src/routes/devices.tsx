import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Camera, Download, Lock, RefreshCw, Unlink, Upload } from "lucide-react";
import { toast } from "sonner";
import { Shell, meta } from "@/components/Shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getState, rub } from "@/lib/budget";
import { familyConfigured } from "@/lib/family-api";
import {
  beforeSyncSnapshot,
  restoreBeforeSync,
  answerPairing,
  getLink,
  pollPairing,
  resolveConflict,
  setPairing,
  syncDevices,
  syncErrorText,
  unlink,
  useLink,
  type BudgetSummary,
  type PairStage,
} from "@/lib/device-sync";
import { newPairCode, normCode, showCode } from "@/lib/vault-crypto";

export const Route = createFileRoute("/devices")({
  head: () =>
    meta(
      "Мои устройства — Бережный бюджет",
      "Один бюджет на телефоне и компьютере: подключение по QR-коду, данные зашифрованы на устройстве.",
    ),
  component: () => <Shell title="Мои устройства">{() => <Devices />}</Shell>,
});

const PREFIX = "BEREZHNY-SYNC:";

const when = (d: string | number) =>
  new Date(d).toLocaleString("ru-RU", {
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
  });

function Devices() {
  const link = useLink();
  const [mode, setMode] = useState<"give" | "take" | null>(null);
  if (!familyConfigured())
    return (
      <p className="rounded-2xl bg-secondary p-4 text-sm text-secondary-foreground">
        Сервер не подключён, поэтому связать устройства пока нельзя. Бюджет работает полностью на
        этом устройстве.
      </p>
    );
  return (
    <div className="mx-auto max-w-xl space-y-5">
      <p className="flex gap-2 text-sm text-muted-foreground">
        <Lock className="mt-0.5 h-4 w-4 shrink-0" /> Бюджет шифруется прямо на устройстве. В сети
        лежит только зашифрованная копия — без ключа с ваших устройств её никто не прочитает. Ключ
        ИИ не передаётся.
      </p>
      {link && <Linked />}
      <section className="space-y-3">
        <div>
          <h2 className="text-base font-medium">
            {link ? "Подключить ещё одно устройство" : "Связать два устройства"}
          </h2>
          <p className="text-sm text-muted-foreground">Выберите, где сейчас лежит нужный бюджет.</p>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <Button
            variant={mode === "give" ? "default" : "secondary"}
            className="h-auto flex-col items-start gap-1 whitespace-normal py-3 text-left"
            aria-pressed={mode === "give"}
            onClick={() => setMode("give")}
          >
            <span className="flex items-center gap-2 font-medium">
              <Upload /> Отдать бюджет отсюда
            </span>
            <span className="text-xs font-normal opacity-80">Нужный бюджет на этом устройстве</span>
          </Button>
          <Button
            variant={mode === "take" ? "default" : "secondary"}
            className="h-auto flex-col items-start gap-1 whitespace-normal py-3 text-left"
            aria-pressed={mode === "take"}
            onClick={() => setMode("take")}
          >
            <span className="flex items-center gap-2 font-medium">
              <Download /> Получить бюджет сюда
            </span>
            <span className="text-xs font-normal opacity-80">Нужный бюджет на другом устройстве</span>
          </Button>
        </div>
      </section>
      {mode === "take" && <ShowCode />}
      {mode === "give" && <Scan />}
    </div>
  );
}

function Summary({ title, v, note }: { title: string; v: BudgetSummary; note?: string }) {
  return (
    <div className="rounded-xl bg-background p-3 text-sm">
      <p className="font-medium">{title}</p>
      <p>Операций: {v.txs}</p>
      <p>Последняя: {v.last ? when(v.last) : "нет"}</p>
      <p>Карта и наличные: {rub(v.money)}</p>
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
    </div>
  );
}

function Conflict() {
  const c = useLink()?.conflict;
  const [busy, setBusy] = useState(false);
  if (!c) return null;
  const choose = (keep: "local" | "remote") => {
    setBusy(true);
    void resolveConflict(keep)
      .then((r) =>
        toast(
          r.ok
            ? keep === "local"
              ? "Оставлен бюджет с этого устройства"
              : "Бюджет взят из сети"
            : r.error,
        ),
      )
      .finally(() => setBusy(false));
  };
  return (
    <div role="alert" className="space-y-3 rounded-xl bg-secondary p-3">
      <div className="space-y-1">
        <p className="font-medium">Бюджеты на устройствах различаются</p>
        <p className="text-sm text-muted-foreground">
          Изменения есть и здесь, и в копии с другого устройства. Ничего не заменено — выберите,
          какой бюджет оставить.
        </p>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <Summary title="На этом устройстве" v={c.local} />
        <Summary title="В копии из сети" v={c.remote} note={`Отправлена ${when(c.remoteAt)}`} />
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <Button disabled={busy} onClick={() => choose("local")}>
          Оставить этот
        </Button>
        <Button variant="outline" disabled={busy} onClick={() => choose("remote")}>
          Взять из сети
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        Заменённый бюджет не пропадёт: он сохранится на своём устройстве как «Копия до последней
        сверки», и его можно вернуть.
      </p>
    </div>
  );
}

function Linked() {
  const l = useLink()!;
  const [busy, setBusy] = useState(false);
  return (
    <section className="space-y-2 rounded-2xl bg-card p-4 shadow-soft">
      <h2 className="text-base font-medium">Синхронизация включена</h2>
      <p className="text-xs text-muted-foreground">
        {l.conflict
          ? "Сверка остановлена, пока вы не выберете бюджет."
          : l.dirty
            ? "Есть изменения, отправятся при связи."
            : l.lastSync
              ? `Сверено с копией в сети: ${when(l.lastSync)}`
              : "Ещё не сверялось."}
      </p>
      {!!l.remoteAt && l.remoteAt > 1e12 && (
        <p className="text-xs text-muted-foreground">
          Копия в сети отправлена {when(l.remoteAt)}{" "}
          {l.pushedRev === l.remoteAt ? "с этого устройства" : "с другого устройства"}.
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        Номер связки: <span className="font-mono">{l.id.slice(0, 4).toUpperCase()}</span>. На всех
        ваших устройствах он одинаковый. Если отличается, устройства связаны не друг с другом —
        подключите заново.
      </p>
      <Conflict />
      {l.lastError && (
        <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-foreground">
          Последняя ошибка{l.lastErrorAt ? ` (${when(l.lastErrorAt)})` : ""}: {l.lastError}
          {l.lastError.includes("Нет связи") && (
            <span className="mt-1 block text-xs text-muted-foreground">
              Если остальной интернет работает, запрос к серверу синхронизации обычно не пропускает
              VPN или блокировщик. Выключите или перезапустите его и нажмите «Сверить сейчас».
            </span>
          )}
        </p>
      )}
      {l.noAccess && (
        <p className="text-sm text-foreground">
          Связь с другим устройством потеряна. Отключите это устройство и подключите заново по
          QR-коду.
        </p>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void syncDevices()
              .then((r) => toast(r.ok ? "Сверено" : r.error))
              .finally(() => setBusy(false));
          }}
        >
          <RefreshCw className={busy ? "animate-spin" : ""} /> {busy ? "Сверяю…" : "Сверить сейчас"}
        </Button>
        <Button
          variant="outline"
          onClick={() => {
            if (
              confirm(
                "Отключить это устройство? Бюджет на нём останется, но перестанет обновляться. Копия в сети удалится, остальные устройства тоже отключатся.",
              )
            )
              void unlink(true)
                .then(() => toast("Устройство отключено"))
                .catch(() => toast("Нет связи. Попробуйте позже"));
          }}
        >
          <Unlink /> Отключить
        </Button>
      </div>
      <SnapshotRestore key={l.lastSync ?? ""} />
    </section>
  );
}

function ShowCode() {
  const [code, setCode] = useState<string | null>(null);
  const [left, setLeft] = useState(600);
  const [stage, setStage] = useState<PairStage>("waiting");
  const [err, setErr] = useState<string | null>(null);
  const hasData = getState().txs.length > 0;
  useEffect(() => {
    if (!code) return;
    let stop = false;
    const t0 = Date.now();
    setStage("waiting");
    setErr(null);
    setPairing(true);
    const tick = async () => {
      if (stop) return;
      const s = Math.max(0, 600 - Math.round((Date.now() - t0) / 1000));
      setLeft(s);
      if (s === 0) {
        setCode(null);
        return;
      }
      try {
        if (await pollPairing(code, setStage)) {
          toast(
            getLink()?.conflict
              ? "Устройства связаны. Бюджеты различаются — выберите, какой оставить"
              : "Готово! Устройства связаны — бюджет здесь",
          );
          setPairing(false);
          setCode(null);
          return;
        }
        setErr(null);
      } catch (e) {
        const m = syncErrorText(e);
        setErr(m);
        if (String(e).includes("vault-missing")) {
          setStage("waiting");
        }
      }
      setTimeout(() => void tick(), 2000);
    };
    void tick();
    return () => {
      stop = true;
      setPairing(false);
    };
  }, [code]);
  if (!code)
    return (
      <section className="space-y-3 rounded-2xl bg-card p-4 shadow-soft">
        <h2 className="font-display text-lg">Получить бюджет сюда</h2>
        <p className="text-sm text-muted-foreground">
          Покажем код. На устройстве с нужным бюджетом откройте Настройки → «Мои устройства» →
          «Отдать бюджет отсюда» и отсканируйте код или введите его.
        </p>
        {hasData && (
          <p className="rounded-xl bg-secondary p-3 text-xs text-secondary-foreground">
            На этом устройстве уже есть записи. Если бюджеты различаются, приложение покажет оба и
            спросит, какой оставить.
          </p>
        )}
        <Button className="w-full" onClick={() => setCode(newPairCode())}>
          Показать QR-код
        </Button>
      </section>
    );
  return (
    <section className="space-y-3 rounded-2xl bg-card p-4 text-center shadow-soft">
      {/* the white margin is part of the code: without it scanners cannot find it on a dark screen */}
      <div className="mx-auto w-fit overflow-hidden rounded-2xl">
        <QRCodeSVG value={PREFIX + code} size={264} marginSize={4} level="M" />
      </div>
      <p className="text-sm text-muted-foreground">Или введите на другом устройстве код:</p>
      <p className="font-mono text-xl tracking-wider tabular-nums">{showCode(code)}</p>
      <p className="text-sm text-foreground" aria-live="polite">
        {stage === "receiving"
          ? "Другое устройство ответило, получаем бюджет…"
          : stage === "done"
            ? "Готово"
            : "Ждём другое устройство…"}
      </p>
      <p className="text-xs text-muted-foreground">Код действует ещё {Math.ceil(left / 60)} мин.</p>
      {err && (
        <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-foreground">
          {err}. Пробуем ещё раз…
        </p>
      )}
      <Button variant="ghost" size="sm" onClick={() => setCode(null)}>
        Отменить
      </Button>
    </section>
  );
}

function Scan() {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [cam, setCam] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const send = async (raw: string) => {
    const c = normCode(raw.replace(PREFIX, ""));
    if (c.length !== 16) {
      toast("Код из 16 знаков — проверьте его");
      return;
    }
    setBusy(true);
    try {
      await answerPairing(c);
      toast("Готово: другое устройство получает бюджет");
      setCode("");
    } catch (e) {
      toast(`Не получилось: ${syncErrorText(e)}. Другому устройству ничего не отправлено`);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    if (!cam) return;
    let stream: MediaStream | null = null,
      stop = false,
      timer: ReturnType<typeof setTimeout> | undefined;
    (async () => {
      try {
        const jsQR = (await import("jsqr")).default;
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 720 } },
        });
        const v = video.current!;
        v.srcObject = stream;
        await v.play();
        const cv = document.createElement("canvas"),
          ctx = cv.getContext("2d", { willReadFrequently: true })!;
        // the built-in reader copes better with a code shown on a screen; not every browser has it
        type Detector = { detect(src: HTMLVideoElement): Promise<{ rawValue: string }[]> };
        const Native = (
          window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => Detector }
        ).BarcodeDetector;
        let native: Detector | null = null;
        try {
          native = Native ? new Native({ formats: ["qr_code"] }) : null;
        } catch {
          native = null;
        }
        const scan = async () => {
          if (stop) return;
          if (v.videoWidth) {
            let text: string | undefined;
            if (native) {
              try {
                text = (await native.detect(v))[0]?.rawValue;
              } catch {
                native = null;
              }
            }
            if (!text) {
              // a full camera frame is slow to read and blocks the screen: shrink it first
              const k = Math.min(1, 960 / Math.max(v.videoWidth, v.videoHeight));
              cv.width = Math.round(v.videoWidth * k);
              cv.height = Math.round(v.videoHeight * k);
              ctx.drawImage(v, 0, 0, cv.width, cv.height);
              text = jsQR(ctx.getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height)
                ?.data;
            }
            if (stop) return;
            if (text?.startsWith(PREFIX)) {
              navigator.vibrate?.(40);
              setCam(false);
              void send(text);
              return;
            }
          }
          timer = setTimeout(() => void scan(), 120);
        };
        void scan();
      } catch {
        toast("Камера недоступна. Введите код с экрана другого устройства");
        setCam(false);
      }
    })();
    return () => {
      stop = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [cam]);
  return (
    <section className="space-y-3 rounded-2xl bg-card p-4 shadow-soft">
      <h2 className="font-display text-lg">Отдать бюджет отсюда</h2>
      <p className="text-sm text-muted-foreground">
        На другом устройстве откройте «Мои устройства» → «Получить бюджет сюда» → «Показать
        QR-код». Отсканируйте код кнопкой ниже или введите его. Бюджет с этого устройства появится
        там и дальше будет обновляться сам.
      </p>
      {cam ? (
        <div className="space-y-2">
          <video ref={video} playsInline muted className="w-full rounded-2xl bg-muted" />
          <p className="text-xs text-muted-foreground">
            Держите код целиком в кадре, в 20–30 см от экрана. Обычная камера телефона этот код не
            откроет — он читается только здесь.
          </p>
          <Button variant="ghost" className="w-full" onClick={() => setCam(false)}>
            Закрыть камеру
          </Button>
        </div>
      ) : (
        <Button className="w-full" disabled={busy} onClick={() => setCam(true)}>
          <Camera /> Сканировать QR-код
        </Button>
      )}
      <div className="flex gap-2">
        <Input
          placeholder="XXXX-XXXX-XXXX-XXXX"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          autoCapitalize="characters"
        />
        <Button
          variant="secondary"
          disabled={busy || normCode(code).length !== 16}
          onClick={() => void send(code)}
        >
          Ввести
        </Button>
      </div>
    </section>
  );
}

function SnapshotRestore() {
  const [snap, setSnap] = useState<ReturnType<typeof beforeSyncSnapshot>>(null);
  useEffect(() => setSnap(beforeSyncSnapshot()), []);
  if (!snap) return null;
  const n = snap.state.txs?.length ?? 0;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted p-3 text-sm">
      <span>
        Копия до последней сверки: {new Date(snap.at).toLocaleString("ru-RU", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}, операций: {n}
      </span>
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          if (!confirm("Вернуть бюджет к этой копии? Текущие данные на этом устройстве заменятся.")) return;
          if (restoreBeforeSync()) toast("Бюджет возвращён к копии");
        }}
      >
        Вернуть
      </Button>
    </div>
  );
}
