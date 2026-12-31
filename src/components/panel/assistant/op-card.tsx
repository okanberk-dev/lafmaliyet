"use client";

import { CalendarClock, Check, LoaderCircle, RotateCcw, ShieldCheck, Sparkles, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { Badge } from "@/components/ui/badge";
import { Notice, type NoticeTone } from "@/components/ui/notice";
import { kartMetin } from "@/lib/assistant/kart-metin";
import { moneyLines, signedPara, typedAmountMatches } from "@/lib/assistant/op-contract";
import {
  afterReread,
  awaitsResult,
  cardExpired,
  cardStanding,
  confirmAmountsOf,
  etkiAdi,
  isSettled,
  kartDili,
  planStepsOf,
  serverCard,
  shownMessage,
  type OpCard,
  type OpCardState,
  type OpOutcome,
  type OpPlanStepCard,
  type OpStatus,
  type OpStepState,
} from "@/lib/assistant/ops";
import type { Dil } from "@/lib/dil";
import { photoUrl } from "@/lib/photo-rules";
import { tasiniyorKoduMu, tasiniyorMetin } from "@/lib/tasiniyor-metin";
import { cn } from "@/lib/utils";
import { cancelAssistantOp, confirmAssistantOp, readAssistantOp, undoAssistantOp } from "@/server/actions/assistant-ops";

/**
 * Panel asistanının onay kartı (docs/ASISTAN-ISLEMLER.md › Onay kartı). İçeriği sunucu yazar: ne yapılacak, eski → yeni,
 * şube, gün, kişi / ürün, dış etki rozetleri, geri alma yolu, son geçerlilik (10 dk). Kullanıcı Onayla'ya basmadan
 * hiçbir şey değişmez; Onayla ve Vazgeç sunucu eylemleridir (src/server/actions/assistant-ops.ts). Sonuçtan sonra
 * yalnız katalogda geri alması tanımlı işlemde "Geri al" (1 saat; kalıcı iznin kartında 24 saat). Tek sütun; düğmeler en az 44 px (dokunmatikte 48),
 * yerleri sabit. Telefonda (sm altı) yazılar bir boy büyük, satırların etiketi üstte değeri altta: 360 px'te de okunur.
 * Doğrulama (AS1-3): yazılan kodla yeniden okununca tutmadıysa ya da okunamadıysa sonuç uyarı tonunda; tutmadıysa Geri al
 * ana düğme olur. Tuttuğunda kart değişmez. Doğrulama ya da geri alma sürerken okunan kart bunu söyler ve sonucu kendisi okur.
 * Sakin: telefonda kenar çizgisi bir ton açık, dış etki rozetleri renksiz (gri); renk yalnız uyarıda ve sonuçta.
 * Çok adımlı plan (AS1-4, docs/ASISTAN-ISLEMLER.md § 1.17): üstte planın özeti, altında adımlar sırayla (her birinin eski →
 * yeni satırları, para etkisi ve uyarıları); onaydan sonra her adımın yanında durumu (yapıldı, yapılamadı, geri alındı,
 * sırası gelmedi, sonucu belirsiz) ve iletisi. Onayla, Vazgeç ve Geri al planın tekidir.
 * Dil: düğmeler, durumlar ve başlıklar okuyanın panel dilinde; kartın içeriği ve sayıları hazırlandığı dilde kalır
 * (`card.dil`), tutar alanları da o dilde okunur. İkisi ayrıysa kart bunu söyler (docs/DIL.md › Onay kartları)
 */

/** 24 saatlik "14:05": iki dilde aynı */
const saat = (iso: string) => new Date(iso).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" });

/** Doğrulaması ya da geri alması süren kart bu kadar sonra yeniden okunur (doğrulamada sunucu en geç 12 sn'de "doğrulanamadı" der) */
const CHECK_AGAIN_MS = 3000;

/** Sonucun uyarı tonu (Notice): yapıldı iyi, yapılamadı kötü, belirsiz dikkat, öteki durumlar bilgi */
const TONE: Partial<Record<OpStatus, NoticeTone>> = { done: "good", failed: "bad", unknown: "warn" };

export function OpCardView({ state, onChange }: { state: OpCardState; onChange: (next: OpCardState) => void }) {
  const { card, status } = state;
  const dil = useDil();
  const m = useMetin(kartMetin);
  const cardDil = kartDili(card);
  const money = moneyLines(card.money);
  const steps = planStepsOf(card);
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState<"confirm" | "cancel" | "undo" | null>(null);
  // Çift onay (yüksek risk, AS1-5): ilk Onayla tutar alanlarını açar; ikincisi yazılanlarla gider. null: alanlar kapalı
  const amounts = confirmAmountsOf(card);
  const [retype, setRetype] = useState<string[] | null>(null);
  const retyped = retype !== null && amounts.every((a, i) => typedAmountMatches(retype[i] ?? "", a.amount, cardDil));

  // Süre ve geri al penceresi: kart açıkken dakikada birkaç kez bakılır (düğmeler zamanında kapansın)
  useEffect(() => {
    if (isSettled(status) && !(status === "done" && state.undoUntil)) return;
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, [status, state.undoUntil]);

  // Sekmeden geri yüklenen, işlem sürerken kalmış kart: planın gerçek durumu bir kez sunucudan okunur
  useEffect(() => {
    if (!state.recheck) return;
    let live = true;
    readAssistantOp(card.id)
      .then((out) => {
        if (live) onChange(out.current ? serverCard(state, out.current, out.message, out.steps) : { ...state, recheck: undefined, message: out.message });
      })
      .catch(() => {
        // Okunamadı: kart "sonucu belirsiz" iletisiyle kalır (ekranda denetlenir)
        if (live) onChange({ ...state, recheck: undefined });
      });
    return () => {
      live = false;
    };
    // Yalnız ilk çizimde (kartın kimliği değişmez)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [card.id]);

  // Doğrulama ya da geri alma sürerken okunan kart (yanıtı gelmeyen dokunuş, başka sekme): sonucu çıkınca gösterir
  const rereads = useRef(0);
  useEffect(() => {
    if (busy || !awaitsResult(state)) {
      rereads.current = 0;
      return;
    }
    let live = true;
    const t = setTimeout(() => {
      rereads.current++;
      // Düşen okuma kartı bitirmez (telefonda bağlantı bir an kesilir): sayaç dolana dek yeniden denenir
      readAssistantOp(card.id)
        .catch(() => null)
        .then((out) => {
          if (live) onChange(afterReread(state, rereads.current, out, dil));
        });
    }, CHECK_AGAIN_MS);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [busy, card.id, state, onChange, dil]);

  const expired = status === "pending" && cardExpired(card, now);
  const canUndo = status === "done" && card.undoable && !!state.undoUntil && Date.parse(state.undoUntil) > now;

  const run = async (kind: "confirm" | "cancel" | "undo") => {
    if (busy) return;
    setBusy(kind);
    if (kind === "confirm") onChange({ ...state, status: "running", message: undefined });
    if (kind === "undo") onChange({ ...state, status: "undoing" });
    let out: OpOutcome;
    try {
      out = await (kind === "confirm" ? confirmAssistantOp(card.id, retype ?? []) : kind === "cancel" ? cancelAssistantOp(card.id) : undoAssistantOp(card.id, state.verify === "mismatch"));
    } catch (e) {
      // Yanıt gelmedi: plan tek kullanımlık olduğu için yeniden denemek güvenli (yapıldıysa sunucu "zaten" der). Panel
      // taşınırken plan tüketilemeden düşer, hiçbir şey yapılmamıştır
      onChange({ ...state, status: kind === "undo" ? "done" : "pending", message: tasiniyorKoduMu(e) ? tasiniyorMetin(dil).ileti : m.kart.yanitYok });
      setBusy(null);
      return;
    }
    setBusy(null);
    if (out.status === "refused") {
      // Hiçbir şey yapılmadı. Plan zaten işlenmişse (ağ hatasından sonra yeniden deneme, başka sekme) sunucu gerçek
      // durumunu verir: kart onu gösterir (yapıldıysa Geri al da gelir); yoksa önceki durumunda kalır, ileti görünür
      if (out.current) onChange(serverCard(state, out.current, out.message, out.steps));
      else onChange({ ...state, status: kind === "undo" ? "done" : state.status === "running" ? "pending" : state.status, message: out.message });
      return;
    }
    onChange({
      ...state,
      status: out.status,
      message: out.message,
      undoUntil: out.undoUntil ?? (out.status === "done" ? state.undoUntil : null),
      // Geri alma düşerse kart yapılmış kalır: önceki doğrulama uyarısı da
      verify: out.status === "done" ? (out.verify ?? state.verify) : undefined,
      // Çok adımlı planda adımların durumu (yanıtta yoksa öncekiler)
      ...(out.steps ? { steps: out.steps } : {}),
    });
  };

  const pending = status === "pending" && !expired;
  const izin = cardStanding(card);
  const shownStatus = expired ? "expired" : status;
  // Yapıldı ama doğrulama tutmadı, okunamadı ya da sürüyor
  const doubt = status === "done" ? state.verify : undefined;

  return (
    <section aria-label={card.oneri === true ? m.kart.oneriAdi(card.title) : izin !== null ? m.kart.izinAdi(izin, card.title) : m.kart.ad(card.title)} className="rounded-card bg-surface p-3.5 text-[13.5px] leading-5 ring-1 ring-line-strong max-lg:ring-line max-sm:p-3.5 max-sm:text-[14px] data-[vurgu]:ring-2 data-[vurgu]:ring-brand-500" data-component="op-card" data-kart-id={card.id}>
      <div className="flex items-start gap-2">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          {card.oneri === true ? (
            // Kartı asistanın önerisi açtı (AS1-7): içeriği ve onayı her kartınki gibi
            <p className="mb-0.5 flex items-center gap-1 text-[12px] leading-4 font-medium text-accent-ink max-sm:text-[13px] max-sm:leading-[18px]">
              <Sparkles className="size-3.5 shrink-0" aria-hidden="true" />
              {m.oneri}
            </p>
          ) : izin !== null ? (
            // Kartı kalıcı izin açtı: sabah işi; sınır içindeyse uygulandı, aştıysa onay bekliyor
            <p className="mb-0.5 flex items-center gap-1 text-[12px] leading-4 font-medium text-accent-ink max-sm:text-[13px] max-sm:leading-[18px]">
              <CalendarClock className="size-3.5 shrink-0" aria-hidden="true" />
              {m.izin(izin)}
            </p>
          ) : null}
          <h3 className="text-[14px] leading-5 font-semibold break-words text-ink max-sm:text-[15px] max-sm:leading-[22px]">{card.title}</h3>
          <p className="mt-0.5 text-[12px] leading-4 break-words text-ink-mute max-sm:text-[13px] max-sm:leading-[18px]">
            {[card.subject, card.branch, card.day].filter(Boolean).join(" · ")}
          </p>
        </div>
        {card.photoId ? (
          // Sohbete eklenen fiş: onaylanınca kayda bağlanır (panelin yetkili yolundan; süresi dolmuşsa gizlenir)
          <a href={photoUrl(card.photoId)} target="_blank" rel="noopener" aria-label={m.kart.fisiAc} className="shrink-0">
            {/* eslint-disable-next-line @next/next/no-img-element -- yetkili yol; görsel iyileştirici giriş çerezini taşımaz */}
            <img
              src={photoUrl(card.photoId)}
              alt=""
              loading="lazy"
              decoding="async"
              onError={(e) => {
                e.currentTarget.hidden = true;
              }}
              className="size-12 rounded-lg object-cover ring-1 ring-line"
            />
          </a>
        ) : null}
      </div>

      {steps.length ? (
        <ol className="mt-3 space-y-2" aria-label={m.kart.adimlar}>
          {steps.map((st, i) => (
            <PlanStep key={i} index={i} step={st} state={state.steps?.[i]} cardDil={cardDil} />
          ))}
        </ol>
      ) : (
        <>
          <AllLines lines={card.lines} />
          <MoneyBox money={money} cardDil={cardDil} />
        </>
      )}

      {card.effects.length ? (
        <ul className="mt-3 flex flex-wrap gap-1.5" aria-label={m.kart.etkiler}>
          {card.effects.map((e) => (
            <li key={e}>
              <Badge tone="gray">{etkiAdi(e, dil)}</Badge>
            </li>
          ))}
        </ul>
      ) : null}

      {card.warnings.length ? (
        <ul className="mt-3 space-y-1 text-[12.5px] leading-[18px] text-warn-ink max-sm:text-[13.5px] max-sm:leading-5 dark:text-brass-300">
          {card.warnings.map((w, i) => (
            <li key={i}>{w}</li>
          ))}
        </ul>
      ) : null}

      {card.note ? (
        <p className="mt-3 rounded-lg bg-panel px-2.5 py-1.5 text-[12.5px] leading-[18px] text-ink-soft max-sm:text-[13.5px] max-sm:leading-5">
          <span className="font-medium">{m.kart.not}</span> {card.note}
        </p>
      ) : null}

      <p className="mt-3 text-[12px] leading-4 text-ink-mute max-sm:text-[13px] max-sm:leading-[18px]">
        <span className="font-medium text-ink-soft">{m.kart.geriAlma}</span> {card.undo}
      </p>

      {cardDil !== dil ? <p className="mt-2 text-[12px] leading-4 text-ink-mute max-sm:text-[13px] max-sm:leading-[18px]">{m.baskaDil(cardDil)}</p> : null}

      {pending || status === "running" ? (
        <>
          <p className="mt-2 text-[12px] leading-4 text-ink-mute max-sm:text-[13px] max-sm:leading-[18px]">{(izin !== null ? m.kart.onaysizIzin : m.kart.onaysiz)(saat(card.expiresAt))}</p>
          {retype !== null ? <Retype amounts={amounts} cardDil={cardDil} values={retype} onChange={setRetype} disabled={busy !== null || status === "running"} /> : null}
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button
              type="button"
              // Tutar alanları açıkken sol düğme geri döner (Vazgeç ilk adımda)
              onClick={() => (retype !== null ? setRetype(null) : void run("cancel"))}
              disabled={busy !== null || status === "running"}
              className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-full bg-panel px-3 text-[14px] font-medium text-ink pointer-coarse:min-h-12 ring-1 ring-line-strong hover:bg-panel-deep focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none disabled:opacity-50"
            >
              {retype !== null ? (
                m.kart.geri
              ) : (
                <>
                  <X className="size-4" aria-hidden="true" /> {m.kart.vazgec}
                </>
              )}
            </button>
            <button
              type="button"
              // Yüksek riskli kartta ilk dokunuş tutar alanlarını açar; Onayla yazılan tutarlar kartınkiyle aynıyken gider
              onClick={() => (amounts.length && retype === null ? setRetype(amounts.map(() => "")) : void run("confirm"))}
              disabled={busy !== null || status === "running" || (retype !== null && !retyped)}
              className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-full bg-primary px-3 pointer-coarse:min-h-12 text-[14px] font-semibold text-on-primary hover:bg-primary/85 focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:ring-offset-2 focus-visible:outline-none disabled:opacity-60"
            >
              {status === "running" ? <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Check className="size-4" aria-hidden="true" />}
              {status === "running" ? m.kart.isleniyor : m.kart.onayla}
            </button>
          </div>
        </>
      ) : null}

      {!pending && status !== "running" ? (
        <div className="mt-3 space-y-2">
          <Notice
            size="sm"
            live="polite"
            tone={doubt === "checking" ? "neutral" : doubt ? "warn" : (TONE[shownStatus] ?? "neutral")}
            title={doubt ? m.dogrulamaBasligi[doubt] : m.durumBasi[shownStatus]}
            text={shownMessage(state, canUndo) ?? (expired ? m.kart.suresiDoldu : undefined)}
          />
          {canUndo || status === "undoing" ? (
            <button
              type="button"
              onClick={() => void run("undo")}
              // Doğrulama sürerken kapalı: okunan değer karta gelmeden ezilmesin
              disabled={busy !== null || status === "undoing" || state.verify === "checking"}
              // Doğrulama tutmadıysa Geri al ana düğmedir (Onayla'nın biçimi)
              className={`inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-1.5 rounded-full ${
                state.verify === "mismatch"
                  ? "bg-primary px-3 text-[14px] font-semibold text-on-primary hover:bg-primary/85 focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:ring-offset-2 focus-visible:outline-none disabled:opacity-60"
                  : "bg-panel px-3 text-[14px] font-medium text-ink ring-1 ring-line-strong hover:bg-panel-deep focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none disabled:opacity-50"
              }`}
            >
              {status === "undoing" ? <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <RotateCcw className="size-4" aria-hidden="true" />}
              {status === "undoing" ? m.kart.geriAliniyor : m.kart.geriAl(saat(state.undoUntil!))}
            </button>
          ) : null}
        </div>
      ) : null}

      {pending && state.message ? (
        <p className="mt-2 text-[12.5px] leading-[18px] text-warn-ink dark:text-brass-300" role="status">
          {state.message}
        </p>
      ) : null}
    </section>
  );
}

/**
 * Çift onayın tutar alanları (AS1-5; docs/planlar/asistan-2.md § 4.7): para ya da ücret yazan kartta Onayla'dan sonra
 * her tutar yeniden yazılır ("12.500", "12500" ya da "12.500,50"). Tutmayan alan kırmızı çizgiyle; Onayla hepsi tutunca açılır.
 * Sunucu da aynı işlevle ve kartın diliyle denetler (op-contract.ts › typedAmountMatches)
 */
function Retype({ amounts, cardDil, values, onChange, disabled }: { amounts: ReturnType<typeof confirmAmountsOf>; cardDil: Dil; values: string[]; onChange: (next: string[]) => void; disabled: boolean }) {
  const m = useMetin(kartMetin);
  return (
    <fieldset className="mt-3 space-y-2 rounded-lg bg-panel p-2.5" disabled={disabled}>
      <legend className="sr-only">{m.kart.tutariYaz}</legend>
      <p className="text-[12.5px] leading-[18px] text-ink-soft max-sm:text-[13.5px] max-sm:leading-5">{m.kart.tutariYazNot}</p>
      {amounts.map((a, i) => {
        const v = values[i] ?? "";
        const wrong = v.trim() !== "" && !typedAmountMatches(v, a.amount, cardDil);
        return (
          <label key={i} className="block">
            <span className="block text-[12px] leading-4 font-medium text-ink-soft max-sm:text-[13px] max-sm:leading-[18px]">{a.label}</span>
            <input
              type="text"
              inputMode="decimal"
              autoComplete="off"
              autoFocus={i === 0}
              value={v}
              aria-invalid={wrong || undefined}
              onChange={(e) => onChange(values.map((x, j) => (j === i ? e.target.value : x)))}
              className="mt-1 block min-h-11 w-full rounded-lg bg-surface px-3 text-[15px] text-ink tabular-nums ring-1 ring-line-strong pointer-coarse:min-h-12 focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none aria-[invalid]:ring-bad"
            />
            {wrong ? <span className="mt-1 block text-[12px] leading-4 text-bad-ink max-sm:text-[13px]">{m.kart.tutarFarkli}</span> : null}
          </label>
        );
      })}
    </fieldset>
  );
}

/** Kartta açık duran satır sayısı; fazlası "N değişiklik daha" altında (toplu vardiya kartı en çok 50 hücre) */
const CARD_LINES_SHOWN = 20;

/** Satırların hepsi: ilk CARD_LINES_SHOWN açık, kalanı tek dokunuşla (toplu kart, AS1-2; onaydan önce hepsi okunabilir) */
function AllLines({ lines }: { lines: OpCard["lines"] }) {
  const m = useMetin(kartMetin);
  return (
    <>
      <CardLines lines={lines.slice(0, CARD_LINES_SHOWN)} />
      {lines.length > CARD_LINES_SHOWN ? (
        <details className="mt-1.5">
          <summary className="cursor-pointer text-[12.5px] text-ink-soft underline decoration-current/40 underline-offset-2 outline-none select-none focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-accent/50 max-sm:text-[13.5px]">
            {m.kart.dahaFazla(lines.length - CARD_LINES_SHOWN)}
          </summary>
          <CardLines lines={lines.slice(CARD_LINES_SHOWN)} />
        </details>
      ) : null}
    </>
  );
}

/** Para etkisi bölümü (sunucunun motorla hesapladığı; tek kartta ve planın her adımında) */
function MoneyBox({ money, cardDil }: { money: ReturnType<typeof moneyLines>; cardDil: Dil }) {
  const m = useMetin(kartMetin);
  if (!money.length) return null;
  return (
    <div className="mt-3 rounded-lg bg-panel px-2.5 py-1.5">
      <p className="text-[12.5px] font-medium leading-[18px] text-ink-soft max-sm:text-[13.5px] max-sm:leading-5">{m.kart.para}</p>
      <dl className="mt-1 space-y-1">
        {money.map((x, i) => (
          <div key={i} className="flex items-baseline justify-between gap-3">
            <dt className="min-w-0 break-words text-ink-mute">{x.label}</dt>
            {/* Renk yok: eksi her zaman kötü değil (borç azalır), artı her zaman iyi değil (gider artar) */}
            <dd className="shrink-0 font-medium text-ink tabular-nums">{signedPara(x.delta, x.birim, cardDil)}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** Adımın durum yazısı: sırası gelmeyen "Yapılmadı"; doğrulaması tutmayan ya da okunamayan yapılmış adımda o */
const STEP_TONE: Partial<Record<OpStatus, string>> = {
  done: "text-good-ink",
  failed: "text-bad-ink",
  unknown: "text-warn-ink dark:text-brass-300",
};
const stepLabel = (s: OpStepState, m: typeof kartMetin.tr) =>
  s.status === "done" && s.verify ? m.dogrulamaBasi[s.verify] : s.status === "cancelled" || s.status === "expired" ? m.adimYapilmadi : m.durumBasi[s.status];

/** Planın bir adımı: sırası, kendi kartının başlığı, satırları, para etkisi ve uyarıları; onaydan sonra durumu */
function PlanStep({ index, step, state, cardDil }: { index: number; step: OpPlanStepCard; state?: OpStepState; cardDil: Dil }) {
  const m = useMetin(kartMetin);
  const money = moneyLines(step.money);
  const doubt = state?.status === "done" && state.verify ? "text-warn-ink dark:text-brass-300" : undefined;
  return (
    <li className="rounded-lg px-2.5 py-2 ring-1 ring-line" data-plan-adim={index + 1}>
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 text-[13px] leading-[18px] font-medium break-words text-ink max-sm:text-[14px] max-sm:leading-5">
          <span className="text-ink-mute tabular-nums">{index + 1}. </span>
          {step.title}
        </p>
        {state && state.status !== "pending" ? (
          <span className={cn("shrink-0 text-[12px] leading-[18px] font-medium max-sm:text-[13px]", doubt ?? STEP_TONE[state.status] ?? "text-ink-mute")}>{stepLabel(state, m)}</span>
        ) : null}
      </div>
      <p className="mt-0.5 text-[12px] leading-4 break-words text-ink-mute max-sm:text-[13px] max-sm:leading-[18px]">{[step.subject, step.branch, step.day].filter(Boolean).join(" · ")}</p>
      <AllLines lines={step.lines} />
      <MoneyBox money={money} cardDil={cardDil} />
      {step.warnings.length ? (
        <ul className="mt-2 space-y-1 text-[12.5px] leading-[18px] text-warn-ink max-sm:text-[13.5px] max-sm:leading-5 dark:text-brass-300">
          {step.warnings.map((w, i) => (
            <li key={i}>{w}</li>
          ))}
        </ul>
      ) : null}
      {/* Yapılan adımın da iletisi: tek kartın sonucundaki bilgi (hesaptaki ödemeyle kapandı, ödeme günü) planda kaybolmaz */}
      {state?.message ? <p className="mt-2 text-[12.5px] leading-[18px] break-words text-ink-soft max-sm:text-[13.5px] max-sm:leading-5">{state.message}</p> : null}
    </li>
  );
}

function CardLines({ lines }: { lines: OpCard["lines"] }) {
  const m = useMetin(kartMetin);
  return (
    <dl className="mt-3 space-y-1.5">
      {lines.map((l, i) => (
        // Dar telefonda (360–390 px) etiket üstte, değer altta: "eski → yeni" sıkışmasın
        <div key={i} className="grid grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)] gap-2 max-sm:grid-cols-1 max-sm:gap-0 max-sm:border-b max-sm:border-line max-sm:pb-1.5 max-sm:last:border-b-0 max-sm:last:pb-0">
          <dt className="text-ink-mute max-sm:text-[12.5px] max-sm:leading-[18px]">{l.label}</dt>
          <dd className={cn("break-words", l.danger ? "font-medium text-bad-ink" : "text-ink")}>
            {l.from === undefined || l.from === null ? (
              l.to
            ) : (
              <>
                <span className="text-ink-mute line-through decoration-ink-quiet">{l.from}</span>
                <span aria-hidden="true"> → </span>
                <span className="sr-only">{m.kart.yerine}</span>
                <span className="font-medium">{l.to}</span>
              </>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}
