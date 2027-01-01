"use client";

import { CalendarClock, Check, LoaderCircle, RotateCcw, ShieldCheck, Sparkles, X } from "lucide-react";
import { useEffect, useId, useRef, type Ref } from "react";

import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { Badge } from "@/components/ui/badge";
import { Notice, type NoticeTone } from "@/components/ui/notice";
import type { Kumanda } from "@/lib/asistan-ses/is-oturumu";
import { kartMetin } from "@/lib/assistant/kart-metin";
import { moneyLines, signedPara, typedAmountMatches } from "@/lib/assistant/op-contract";
import {
  cardStanding,
  confirmAmountsOf,
  etkiAdi,
  isSettled,
  kartDili,
  planStepsOf,
  shownMessage,
  type OpCard,
  type OpCardState,
  type OpPlanStepCard,
  type OpStatus,
  type OpStepState,
} from "@/lib/assistant/ops";
import type { Dil } from "@/lib/dil";
import { photoUrl } from "@/lib/photo-rules";
import { cn } from "@/lib/utils";

import { kartIletisi, useKartOnay } from "./kart-onay";

/**
 * Panel asistanının onay kartı (docs/ASISTAN-ISLEMLER.md › Onay kartı). İçeriği sunucu yazar: ne yapılacak, eski → yeni,
 * şube, gün, kişi / ürün, dış etki rozetleri, geri alma yolu, son geçerlilik (10 dk). Onayın akışı kart-onay.ts'te (üç
 * sınıf: kendiliğinden uygulanan, bir kez sorulan, iki kez sorulan; § 1.3a), burada yalnız çizimi. Sonuçtan sonra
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

/** Kartın iki düğme biçimi: ana eylem ve yanındaki */
const DUGME = "inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-full px-3 text-[14px] pointer-coarse:min-h-12 focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none";
const ANA_DUGME = `${DUGME} bg-primary font-semibold text-on-primary hover:bg-primary/85 focus-visible:ring-offset-2 disabled:opacity-60`;
const IKINCIL_DUGME = `${DUGME} bg-panel font-medium text-ink ring-1 ring-line-strong hover:bg-panel-deep disabled:opacity-50`;

/** Sonucun uyarı tonu (Notice): yapıldı iyi, yapılamadı kötü, belirsiz dikkat, öteki durumlar bilgi */
const TONE: Partial<Record<OpStatus, NoticeTone>> = { done: "good", failed: "bad", unknown: "warn" };

interface OpCardProps {
  state: OpCardState;
  onChange: (next: OpCardState) => void;
  /** Sesli görüşmede: kartın düğmeleri sözle de basılabilsin diye her çizimden sonra güncel hâli; kart kalkınca null */
  kumanda?: (id: string, k: Kumanda | null) => void;
  /** Kart beklerken düğmelerin üstündeki cümle (sesle nasıl onaylanacağı) */
  ipucu?: (ikinci: boolean) => string;
  /** Panelin o anki şube görünümü (yalnız görünüm kartına) */
  sube?: string;
}

export function OpCardView({ state, onChange, kumanda, ipucu, sube }: OpCardProps) {
  const { card, status } = state;
  const dil = useDil();
  const m = useMetin(kartMetin);
  const cardDil = kartDili(card);
  const money = moneyLines(card.money);
  const steps = planStepsOf(card);
  const amounts = confirmAmountsOf(card);
  const k = useKartOnay(state, onChange, "ekran", sube);
  const { busy, ikinci, expired, canUndo } = k;
  const soruId = useId();
  const ileti = kartIletisi(state, sube, dil);

  useEffect(() => {
    kumanda?.(card.id, {
      state: expired ? { ...state, status: "expired" } : state,
      busy: busy !== null,
      ikinci: ikinci !== null,
      kesinHazir: k.kesinHazir,
      canUndo,
      onayla: () => k.onayla("ses"),
      kesinYap: () => k.kesinYap("ses"),
      geri: k.geri,
      vazgec: k.vazgec,
      geriAl: k.geriAl,
    });
  });
  useEffect(() => () => kumanda?.(card.id, null), [kumanda, card.id]);

  const pending = status === "pending" && !expired;
  const izin = cardStanding(card);
  const shownStatus = expired ? "expired" : status;
  // Yapıldı ama doğrulama tutmadı, okunamadı ya da sürüyor
  const doubt = status === "done" ? state.verify : undefined;
  // `hemen` kart uygulanırken düğmesi yoktur: onayı kişinin sözüdür
  const kendi = status === "running" && busy === null && card.sinif === "hemen";

  // Basılan düğme ekrandan kalkınca odak kaybolmasın: ikinci soruda soruya (tutar isteniyorsa ilk alana), ilk adıma dönünce
  // Onayla'ya, sonuçta sonuca gider; düğmeleriyle birlikte görünür (telefonda kart ekrandan uzundur). Yalnız kişi bu karta
  // dokunduysa; kendiliğinden uygulanan kart odağı almaz
  const soruRef = useRef<HTMLSpanElement>(null);
  const tutarRef = useRef<HTMLInputElement>(null);
  const onaylaRef = useRef<HTMLButtonElement>(null);
  const ikinciRef = useRef<HTMLDivElement>(null);
  const sonucRef = useRef<HTMLDivElement>(null);
  const dokunuldu = useRef(false);
  const asama = ikinci ? "ikinci" : pending ? "ilk" : expired || isSettled(status) ? "sonuc" : "suruyor";
  useEffect(() => {
    if (!dokunuldu.current) return;
    const gor = (odak: HTMLElement | null, kutu: HTMLElement | null) => {
      odak?.focus({ preventScroll: true });
      kutu?.scrollIntoView({ block: "nearest" });
    };
    if (asama === "ikinci") gor(tutarRef.current ?? soruRef.current, ikinciRef.current);
    else if (asama === "ilk") gor(onaylaRef.current, onaylaRef.current);
    else if (asama === "sonuc") gor(sonucRef.current, sonucRef.current);
  }, [asama]);
  const dokun = (is: () => unknown) => () => {
    dokunuldu.current = true;
    void is();
  };

  // Başlık işi gelecek zamanda söyler ("Hatırlatıcı eklenecek"): sonuçlanan kartta ekran okuyucu önce durumu okur
  const sonuc = pending || status === "running" ? null : doubt ? m.dogrulamaBasligi[doubt] : m.durumBasi[shownStatus];
  const ad = card.oneri === true ? m.kart.oneriAdi(card.title) : izin !== null ? m.kart.izinAdi(izin, card.title) : m.kart.ad(card.title);

  return (
    <section aria-label={sonuc ? `${sonuc}. ${ad}` : ad} className="rounded-card bg-surface p-3.5 text-[13.5px] leading-5 ring-1 ring-line-strong max-lg:ring-line max-sm:p-3.5 max-sm:text-[14px] data-[vurgu]:ring-2 data-[vurgu]:ring-brand-500" data-component="op-card" data-kart-id={card.id}>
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
          <h3 className="text-[14px] leading-5 font-semibold break-words text-ink max-sm:text-[15px] max-sm:leading-[22px]">
            {sonuc ? <span className="sr-only">{sonuc}. </span> : null}
            {card.title}
          </h3>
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
        <ul className="mt-3 space-y-1 text-[12.5px] leading-[18px] text-warn-ink max-sm:text-[13.5px] max-sm:leading-5">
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

      {kendi ? (
        <p className="mt-3 flex items-center gap-1.5 text-[13px] leading-5 text-ink-soft max-sm:text-[14px]" role="status">
          <LoaderCircle className="size-4 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden="true" /> {m.kart.yapiliyor}
        </p>
      ) : null}

      {pending && ipucu ? <p data-kart-onay className="mt-3 text-[13px] leading-5 font-medium text-pretty text-ink max-sm:text-[14px]">{ipucu(ikinci !== null)}</p> : null}

      {ikinci ? (
        // İkinci soru (docs/ASISTAN-ISLEMLER.md § 1.3a): Kesin yap, Onayla'nın yerinde değil soldadır; ilk 2 sn kapalıdır
        <div ref={ikinciRef} role="group" aria-labelledby={soruId} className="mt-3 scroll-mb-3" data-kart-asama="ikinci">
          <Notice
            size="sm"
            tone="warn"
            title={
              <span id={soruId} ref={soruRef} tabIndex={-1} className="break-words outline-none">
                {ikinci.soru}
              </span>
            }
            text={m.kart.kesinDegismedi}
          />
          {amounts.length ? <Retype amounts={amounts} cardDil={cardDil} values={k.typed} onChange={k.setTyped} onEnter={k.kesinHazir ? dokun(k.kesinYap) : undefined} disabled={busy !== null} ilkRef={tutarRef} soruId={soruId} /> : null}
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button type="button" onClick={dokun(k.kesinYap)} disabled={!k.kesinHazir} className={ANA_DUGME}>
              <Check className="size-4" aria-hidden="true" /> {m.kart.kesinYap}
            </button>
            <button type="button" onClick={dokun(k.geri)} disabled={busy !== null} className={IKINCIL_DUGME}>
              {m.kart.geri}
            </button>
          </div>
        </div>
      ) : pending || (status === "running" && !kendi) ? (
        <>
          <p className="mt-2 text-[12px] leading-4 text-ink-mute max-sm:text-[13px] max-sm:leading-[18px]">
            {card.sinif === "ikiKez" ? `${m.kart.ikiKezNot} ` : card.neden ? `${m.kart.neden[card.neden]} ` : ""}
            {(izin !== null ? m.kart.onaysizIzin : m.kart.onaysiz)(saat(card.expiresAt))}
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button type="button" onClick={dokun(k.vazgec)} disabled={busy !== null || status === "running"} className={IKINCIL_DUGME}>
              <X className="size-4" aria-hidden="true" /> {m.kart.vazgec}
            </button>
            <button type="button" ref={onaylaRef} onClick={dokun(k.onayla)} disabled={busy !== null || status === "running"} className={ANA_DUGME}>
              {status === "running" || busy === "confirm" ? <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Check className="size-4" aria-hidden="true" />}
              {status === "running" || busy === "confirm" ? m.kart.isleniyor : m.kart.onayla}
            </button>
          </div>
        </>
      ) : null}

      {!pending && status !== "running" ? (
        <div ref={sonucRef} tabIndex={-1} className="mt-3 scroll-mb-3 space-y-2 outline-none">
          <Notice
            size="sm"
            live="polite"
            tone={doubt === "checking" ? "neutral" : doubt ? "warn" : (TONE[shownStatus] ?? "neutral")}
            title={sonuc ?? m.durumBasi[shownStatus]}
            text={shownMessage({ ...state, message: ileti }, canUndo) ?? (expired ? m.kart.suresiDoldu : undefined)}
          />
          {canUndo || status === "undoing" ? (
            <button
              type="button"
              onClick={dokun(k.geriAl)}
              // Doğrulama sürerken kapalı: okunan değer karta gelmeden ezilmesin
              disabled={busy !== null || status === "undoing" || state.verify === "checking"}
              // Doğrulama tutmadıysa Geri al ana düğmedir (Onayla'nın biçimi)
              className={cn("w-full", state.verify === "mismatch" ? ANA_DUGME : IKINCIL_DUGME)}
            >
              {status === "undoing" ? <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <RotateCcw className="size-4" aria-hidden="true" />}
              {status === "undoing" ? m.kart.geriAliniyor : (izin !== null ? m.kart.geriAlIzin : m.kart.geriAl)(saat(state.undoUntil!))}
            </button>
          ) : null}
          {status === "unknown" && state.recheck ? (
            // Yazan çağrının yanıtı gelmedi: kart işi yinelemez, yalnız sonucunu okur
            <button type="button" onClick={dokun(k.denetle)} disabled={busy !== null} className={cn("w-full", ANA_DUGME)}>
              {busy === "check" ? <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <RotateCcw className="size-4" aria-hidden="true" />}
              {busy === "check" ? m.kart.denetleniyor : m.kart.denetle}
            </button>
          ) : null}
        </div>
      ) : null}

      {pending && ileti ? (
        <p className="mt-2 text-[12.5px] leading-[18px] text-warn-ink" role="status">
          {ileti}
        </p>
      ) : null}
    </section>
  );
}

/**
 * Yüksek riskli kartın tutar alanları (AS1-5; docs/planlar/asistan-2.md § 4.7): ikinci soruda her tutar yeniden yazılır
 * ("12.500", "12500" ya da "12.500,50"). Tutmayan alan kırmızı çizgiyle; Kesin yap hepsi tutunca açılır.
 * Sunucu da aynı işlevle ve kartın diliyle denetler (op-contract.ts › typedAmountMatches)
 */
function Retype({
  amounts,
  cardDil,
  values,
  onChange,
  onEnter,
  disabled,
  ilkRef,
  soruId,
}: {
  amounts: ReturnType<typeof confirmAmountsOf>;
  cardDil: Dil;
  values: string[];
  onChange: (next: string[]) => void;
  /** Enter, Kesin yap'a basmaktır; düğme daha hazır değilse hiçbir şey yapmaz */
  onEnter?: () => void;
  disabled: boolean;
  /** İkinci soru açılınca odağın gideceği ilk alan */
  ilkRef: Ref<HTMLInputElement>;
  soruId: string;
}) {
  const m = useMetin(kartMetin);
  return (
    <fieldset className="mt-3 space-y-2" disabled={disabled}>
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
              ref={i === 0 ? ilkRef : undefined}
              aria-describedby={i === 0 ? soruId : undefined}
              value={v}
              aria-invalid={wrong || undefined}
              onChange={(e) => onChange(values.map((x, j) => (j === i ? e.target.value : x)))}
              onKeyDown={(e) => {
                if (e.key !== "Enter" || e.repeat || e.nativeEvent.isComposing) return;
                e.preventDefault();
                onEnter?.();
              }}
              className="mt-1 block min-h-11 w-full rounded-lg bg-surface px-3 text-[15px] text-ink tabular-nums ring-1 ring-line-strong pointer-coarse:min-h-12 pointer-coarse:text-[16px] focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none aria-[invalid]:ring-bad"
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
  unknown: "text-warn-ink",
};
const stepLabel = (s: OpStepState, m: typeof kartMetin.tr) =>
  s.status === "done" && s.verify ? m.dogrulamaBasi[s.verify] : s.status === "cancelled" || s.status === "expired" ? m.adimYapilmadi : m.durumBasi[s.status];

/** Planın bir adımı: sırası, kendi kartının başlığı, satırları, para etkisi ve uyarıları; onaydan sonra durumu */
function PlanStep({ index, step, state, cardDil }: { index: number; step: OpPlanStepCard; state?: OpStepState; cardDil: Dil }) {
  const m = useMetin(kartMetin);
  const money = moneyLines(step.money);
  const doubt = state?.status === "done" && state.verify ? "text-warn-ink" : undefined;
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
        <ul className="mt-2 space-y-1 text-[12.5px] leading-[18px] text-warn-ink max-sm:text-[13.5px] max-sm:leading-5">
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
