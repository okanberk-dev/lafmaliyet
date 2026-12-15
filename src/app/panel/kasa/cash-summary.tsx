"use client";

import { Camera, Eraser } from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { useActionTransition } from "@/components/ui/action-error";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Notice } from "@/components/ui/notice";
import { Terim } from "@/components/ui/terim";
import { cashOutLabel, type CashOutLine } from "@/lib/cash-outs";
import {
  CARD_EXTRA_LABEL,
  CASH_TOLERANCE,
  carryDiffText,
  computeCash,
  diffKind,
  diffText,
  OFF_DEVICE_CARD_LABEL,
  paymentLines,
  withCardExtra,
  zSectionTitle,
  type CarryCheck,
  type CashOffDevice,
  type CashReportFields,
  revenueWord,
} from "@/lib/cash-report";
import type { ParaBicimi } from "@/lib/format";
import { asilposDiffText, type AsilposDiff } from "@/lib/asilpos/diffs";
import { BLIND_TEXT } from "@/lib/asilpos/kor-kasa";
import { okcHasFigures, okcReconcile } from "@/lib/okc-z";
import { dayMonthTR } from "@/lib/reminders";
import { handedOverLine } from "@/lib/teslim";
import { cn } from "@/lib/utils";
import { clearOkcCumulative } from "@/server/actions/cash-report";

import { useKasaParasi } from "./kasa-parasi";

/**
 * Kayıtlı raporun AsilPOS'un gün sonundan farklı yazılan alanları (denetim E-09; yalnız AsilPOS günlerinde): kayıtlı
 * görünüm, günden güne ayrıntısı ve geç rapor kartı aynı kutuyu gösterir
 */
export function AsilposDiffList({ diffs, birim }: { diffs: readonly AsilposDiff[] | null | undefined; birim?: string | null }) {
  const para = useKasaParasi(birim);
  if (!diffs?.length) return null;
  return (
    <Notice
      tone="warn"
      size="sm"
      title={`AsilPOS'tan farklı yazılan ${diffs.length} alan`}
      text={
        <ul className="list-disc pl-4">
          {diffs.map((d) => (
            <li key={d.field} className="break-words">
              {asilposDiffText(d, para)}
            </li>
          ))}
        </ul>
      }
    />
  );
}

/**
 * Yöneticinin kayıtlı rapordaki yazarkasa satırları (sunucu sütunları, docs/planlar/okc-z.md §3.7, §6.1, D17): cihazın
 * kümülatif sayacı ve yazarkasa dışı tahsilat. Personelin sayfasına hiç gitmez (tests/personel-sizinti-kasa.test.ts)
 */
export interface OkcAdminView {
  reportId: number;
  cumTotal: number | null;
  cumVat: number | null;
  outside: number | null;
  /** Kümülatif okundu ama saklanmadı ya da temizlendi (metin) */
  note: string | null;
  /**
   * "Kümülatifi temizle" düğmesi: yalnız yönetici (sunucu eylemi `requireAdmin`; sayfa `isAdmin` ile verir). Müdür
   * kümülatifi okur (kasa.rakam), temizleyemez
   */
  canClear: boolean;
}

/** Kasa farkının rengi: eksik kırmızı, fazla turuncu, tutuyor yeşil */
export const DIFF_TONE = { short: "red", over: "amber", even: "green" } as const;

/** Kasa farkının büyük satırı; `live`: yazarken değişen (formun Sonuç'u) ekran okuyucuya kibarca okunur */
export function DiffHeadline({ diff, className, live, birim }: { diff: number; className?: string; live?: boolean; birim?: string | null }) {
  const para = useKasaParasi(birim);
  const kind = diffKind(diff);
  return (
    <p aria-live={live ? "polite" : undefined} className={cn("text-3xl font-semibold tracking-tight tabular", kind === "short" ? "text-bad" : kind === "over" ? "text-warn" : "text-good", className)}>{diffText(diff, para)}</p>
  );
}

function Line({
  label,
  value,
  strong,
  tone,
  sub,
  subWarn,
}: {
  label: ReactNode;
  value: string;
  strong?: boolean;
  tone?: "bad" | "warn" | "good";
  sub?: string | null;
  /** Alt satır uyarıdır (turuncu) */
  subWarn?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5 text-sm">
      <span className={cn(strong ? "font-medium text-ink" : "text-ink-mute")}>
        {label}
        {sub ? <span className={cn("block text-xs", subWarn ? "text-warn" : "text-ink-mute")}>{sub}</span> : null}
      </span>
      <span className={cn("text-right tabular", strong ? "font-semibold" : "text-ink", tone === "bad" ? "text-bad" : tone === "warn" ? "text-warn" : tone === "good" ? "text-good" : "text-ink")}>{value}</span>
    </div>
  );
}

/**
 * Raporun dökümü: Z raporu, kasa, kart, not (personelin sonucu ve yöneticinin gün ayrıntısı aynı görünür). Günün
 * kasadan çıkan satırları "Gün içinde çıkan"ın altında (fişli olanlar kamera işaretiyle). Açılış önceki raporun
 * devriyle (`carry`), ertesi güne devir sonraki raporun açılışıyla (`next`) tutmuyorsa satırın altında turuncu.
 */
export function CashBreakdown({
  report,
  cashOuts = [],
  carry = null,
  next = null,
  audience = "staff",
  okcAdmin = null,
  kasa = "Eski kasa",
  cardExtra = null,
  offDevice = null,
  blind = false,
  birim,
}: {
  /** Rapor; kayıtlıysa teslimin "Kime"siyle (Teslim defteri) */
  report: CashReportFields & { handedToName?: string | null };
  cashOuts?: (CashOutLine & { id: number; photoId: number | null })[];
  carry?: CarryCheck | null;
  next?: CarryCheck | null;
  /** Personel yazarkasa karşılaştırmalarından yalnız kart ve kendi içinde satırlarını görür (İlke 8, §8) */
  audience?: "staff" | "admin";
  /** Yalnız yönetici: kümülatif ve "Kümülatifi temizle" */
  okcAdmin?: OkcAdminView | null;
  /** Günün kasası: AsilPOS gününde Z bölümü "AsilPOS gün sonu (Z)" */
  kasa?: "Eski kasa" | "AsilPOS";
  /** AsilPOS gününde kartla bahşiş + cari tahsilatı (G11): kart karşılaştırması düşer */
  cardExtra?: number | null;
  /** AsilPOS gününde yazarkasadan geçmeyen satış ödemeleri (Faz 2): kart karşılaştırması düşer */
  offDevice?: CashOffDevice | null;
  /**
   * Kör kasa (bulgu 0; personelin AsilPOS günü, blindReport): kasa bölümünde yalnız nakit satış, giren ve çıkan; açılış,
   * olması gereken, sayılan, fark, teslim ve devir yok (raporda sıfırlanmış gelirler)
   */
  blind?: boolean;
  /** Onaylar kartı: isteğin şubesinin para birimi (yoksa sayfanınki) */
  birim?: string | null;
}) {
  const para = useKasaParasi(birim);
  const { money } = para;
  // Kart karşılaştırması AsilPOS'un kartla bahşiş ve cari tahsilatını (G11) ve yazarkasadan geçmeyen ödemeyi (Faz 2)
  // düşer (kaydedilmez)
  report = withCardExtra(report, cardExtra, offDevice, kasa);
  const c = computeCash(report);
  const paymentsOff = Math.abs(c.paymentsDiff) >= CASH_TOLERANCE;
  const okc = okcHasFigures(report);
  return (
    <div className="grid gap-5 sm:grid-cols-2">
      <section aria-label={zSectionTitle(kasa)}>
        <h3 className="border-b border-line pb-1 text-[13px] font-semibold text-ink-soft">
          {zSectionTitle(kasa)}
          {report.zNo ? ` · Z no ${report.zNo}` : ""}
          {report.receipts ? ` · ${report.receipts} fiş` : ""}
        </h3>
        <Line label="Toplam satış" value={money(report.zTotal)} strong />
        {paymentLines(report).map((p) => (
          <Line key={p.label} label={p.label} value={money(p.amount)} />
        ))}
        {report.discounts ? <Line label="İndirim" value={money(report.discounts)} /> : null}
        {paymentsOff ? (
          <Notice
            tone="warn"
            size="sm"
            risk="para"
            className="mt-1"
            title={`Ödeme türleri toplamı (${money(c.paymentsTotal)}) ${revenueWord(c)} ${money(Math.abs(c.paymentsDiff))} ${c.paymentsDiff > 0 ? "fazla" : "az"}.`}
          />
        ) : null}
      </section>
      <section aria-label="Kasa">
        <h3 className="border-b border-line pb-1 text-[13px] font-semibold text-ink-soft">Kasa (nakit)</h3>
        {blind ? null : (
          <Line
            label={<>Açılış (<Terim ad="devir">devir</Terim>)</>}
            value={money(report.openingCash)}
            tone={carry ? "warn" : undefined}
            sub={carry ? `Önceki rapor (${dayMonthTR(carry.prevDate)}) devri ${money(carry.carry)} · ${carryDiffText(carry, para)}` : null}
            subWarn
          />
        )}
        <Line label={blind ? "Nakit satış" : "+ Nakit satış"} value={money(report.cash)} />
        {report.cashIn ? <Line label="+ Gün içinde giren" value={money(report.cashIn)} /> : null}
        {report.cashOut || cashOuts.length ? <Line label="− Gün içinde çıkan" value={money(report.cashOut)} sub={report.cashOutNote} /> : null}
        {cashOuts.length ? (
          <ul className="mb-1 space-y-0.5 border-l-2 border-line pl-2.5 text-xs text-ink-mute">
            {cashOuts.map((o) => (
              <li key={o.id} className="flex items-baseline justify-between gap-3">
                <span className="flex min-w-0 items-center gap-1">
                  <span className="truncate">{cashOutLabel(o)}</span>
                  {o.photoId ? <Camera size={12} className="shrink-0" aria-label="Fişli" /> : null}
                </span>
                <span className="shrink-0 tabular">{money(o.amount)}</span>
              </li>
            ))}
          </ul>
        ) : null}
        {blind ? (
          <p className="pt-1.5 text-[13px] leading-5 text-ink-mute">{BLIND_TEXT.breakdown}</p>
        ) : (
          <>
            <Line label="= Olması gereken" value={money(c.expectedCash)} strong />
            <Line label="Sayılan" value={money(report.countedCash)} strong />
            <Line label="Fark" value={diffText(c.cashDiff, para)} strong tone={c.kind === "short" ? "bad" : c.kind === "over" ? "warn" : "good"} />
            {report.handedOver ? <Line label="Teslim edilen" value={handedOverLine(report.handedOver, report.handedToName ?? null, para)} /> : null}
            <Line
              label="Ertesi güne devir"
              value={money(c.carryOver)}
              tone={next ? "warn" : undefined}
              sub={next ? `${dayMonthTR(next.date)} açılışı ${money(next.opening)} · ${money(Math.abs(next.diff))} farklı` : null}
              subWarn
            />
          </>
        )}
      </section>
      <CardDetail report={report} audience={audience} okcAdmin={okcAdmin} kasa={kasa} cardExtra={cardExtra} offDevice={offDevice} para={para} />
      {report.note ? (
        <section aria-label="Not" className={c.cardDiff === null && !okc ? "sm:col-span-2" : undefined}>
          <h3 className="border-b border-line pb-1 text-[13px] font-semibold text-ink-soft">Not</h3>
          <p className="pt-1.5 text-sm break-words whitespace-pre-line text-ink">{report.note}</p>
        </section>
      ) : null}
    </div>
  );
}

/**
 * Raporun kart bölümü: yazarkasa Z'si girildiyse "Banka POS Z (yazarkasa)" (KDV dökümü, karşılaştırmalar, yöneticiye
 * kümülatif), yoksa bugünkü "Kart" (ModPOS kartı ↔ banka POS). Döküm (CashBreakdown) ve yöneticinin sade rapor
 * penceresinin "Ayrıntılar"ı (report-sheet.tsx) aynı bölümü gösterir. `report` kart ekiyle (withCardExtra) verilir
 */
export function CardDetail({
  report,
  audience,
  okcAdmin,
  kasa,
  cardExtra,
  offDevice = null,
  para,
}: {
  report: CashReportFields;
  audience: "staff" | "admin";
  okcAdmin: OkcAdminView | null;
  kasa: "Eski kasa" | "AsilPOS";
  cardExtra: number | null;
  offDevice?: CashOffDevice | null;
  /** Raporun şubesinin para biçimi */
  para: ParaBicimi;
}) {
  const { money } = para;
  if (okcHasFigures(report)) return <OkcBreakdown report={report} audience={audience} okcAdmin={okcAdmin} kasa={kasa} para={para} />;
  const c = computeCash(report);
  // Yazarkasa bölümünden önceki rapor: bugünkü "Kart" bölümü; o günlerde alan banka gün sonunu da yazarkasa Z'sinin kart
  // satırını da tutabilir, anlam iddia edilmez (§3.7)
  if (c.cardDiff === null) return null;
  return (
    <section aria-label="Kart">
      <h3 className="border-b border-line pb-1 text-[13px] font-semibold text-ink-soft">Kart</h3>
      <Line label={`${kasa} kart`} value={money(report.card)} />
      {/* Faz 2: yazarkasadan geçmeyen kart banka gün sonunda yok, AsilPOS kartından düşülür; yöneticiye tutarıyla */}
      {offDevice && offDevice.card > 0 ? <Line label={OFF_DEVICE_CARD_LABEL} value={audience === "admin" ? money(offDevice.card) : "düşüldü"} /> : null}
      <Line label="Banka POS" value={money(report.bankPos)} />
      {/* Fark bunu düşerek (G11): yöneticiye tutarıyla, personele "düşüldü" */}
      {cardExtra && cardExtra > 0 ? <Line label={CARD_EXTRA_LABEL} value={audience === "admin" ? money(cardExtra) : "düşüldü"} /> : null}
      <Line
        label="Fark"
        value={Math.abs(c.cardDiff) < CASH_TOLERANCE ? "Yok" : `${money(Math.abs(c.cardDiff))} ${c.cardDiff > 0 ? "fazla" : "az"}`}
        strong
        tone={Math.abs(c.cardDiff) < CASH_TOLERANCE ? "good" : "warn"}
      />
    </section>
  );
}

/**
 * Kayıtlı raporun "Banka POS Z (yazarkasa)" bölümü (docs/planlar/okc-z.md §3.7): Z no ve fiş sayısı, günlük toplam,
 * KDV ve oran oran döküm, ödemeler, banka gün sonu (varsa); altında karşılaştırma satırları (personele yalnız kart ve
 * kendi içinde). Yöneticiye kümülatif ve "Kümülatifi temizle".
 */
function OkcBreakdown({
  report: f,
  audience,
  okcAdmin,
  kasa,
  para,
}: {
  report: CashReportFields;
  audience: "staff" | "admin";
  okcAdmin: OkcAdminView | null;
  /** Günün kasası (karşılaştırma satırları onun adıyla; denetim E-39) */
  kasa: "Eski kasa" | "AsilPOS";
  para: ParaBicimi;
}) {
  const { money } = para;
  const lines = okcReconcile({ ...f, bankPos: f.bankPos ?? null }, audience, para, kasa);
  const head = [f.okcZNo ? `Z no ${f.okcZNo}` : null, f.okcReceipts ? `${f.okcReceipts} fiş` : null].filter(Boolean).join(" · ");
  return (
    <section aria-label="Yazarkasa Z raporu">
      <h3 className="border-b border-line pb-1 text-[13px] font-semibold text-ink-soft">
        Yazarkasa Z raporu{head ? ` · ${head}` : ""}
      </h3>
      {f.okcTotal != null ? <Line label="Günlük toplam" value={money(f.okcTotal)} strong /> : null}
      {f.okcVatTotal != null ? <Line label="Toplam KDV" value={money(f.okcVatTotal)} /> : null}
      {(f.okcVat ?? []).map((l) => (
        <Line key={l.rate} label={`%${l.rate}`} sub={`KDV ${money(l.vat)}`} value={money(l.total)} />
      ))}
      {f.okcCash != null ? <Line label="Nakit" value={money(f.okcCash)} /> : null}
      {f.okcCard != null ? <Line label="Kredi kartı" value={money(f.okcCard)} /> : null}
      {f.okcMealCard ? <Line label="Yemek kartı" value={money(f.okcMealCard)} /> : null}
      {f.okcOther ? <Line label="Diğer" value={money(f.okcOther)} /> : null}
      {f.bankPos !== null ? <Line label="Banka gün sonu" value={money(f.bankPos)} /> : null}
      {lines.length ? (
        <ul className="mt-1.5 space-y-1.5">
          {lines.map((l) => (
            <li key={l.key}>
              <Notice tone={l.tone === "warn" ? "warn" : l.tone === "good" ? "good" : "neutral"} size="sm" title={l.text} />
            </li>
          ))}
        </ul>
      ) : null}
      {audience === "admin" && okcAdmin ? <OkcCumulative view={okcAdmin} para={para} /> : null}
    </section>
  );
}

/** Rakam gören rol: cihazın kümülatif sayacı (yalnız inandırıcıysa saklıdır, §6.1) ve yazarkasa dışı tahsilat; temizleme yalnız yöneticide */
function OkcCumulative({ view, para: { money } }: { view: OkcAdminView; para: ParaBicimi }) {
  const [confirm, setConfirm] = useState(false);
  const [pending, start] = useActionTransition();
  function clear() {
    start(async () => {
      const res = await clearOkcCumulative(view.reportId);
      if (!res.ok) return void toast.error(res.error);
      toast.success("Kümülatif temizlendi", { description: "Yeni bir yazarkasa Z fotoğrafı okununca yeniden yazılır." });
      setConfirm(false);
    });
  }
  if (view.cumTotal === null && view.outside === null && !view.note) return null;
  return (
    <div className="mt-2 space-y-1.5 border-t border-line pt-2 text-[13px] leading-5">
      {view.cumTotal !== null ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <span className="min-w-0 flex-1 basis-48 text-ink-soft">
            Kümülatif (cihaz açılışından beri): <span className="text-ink tabular">{money(view.cumTotal)}</span>
            {view.cumVat !== null ? (
              <>
                {" "}
                · KDV <span className="tabular">{money(view.cumVat)}</span>
              </>
            ) : null}
          </span>
          {view.canClear ? (
            <Button size="xs" variant="ghost" onClick={() => setConfirm(true)} disabled={pending}>
              <Eraser size={13} aria-hidden="true" /> Kümülatifi temizle
            </Button>
          ) : null}
        </div>
      ) : null}
      {view.note ? <p className="text-ink-mute">{view.note}</p> : null}
      {view.outside !== null ? <p className="text-ink-soft">Z&apos;de toplam dışında {money(view.outside)} tahsilat var (faturalı satış, bilgi fişi…); toplama eklenmedi.</p> : null}
      <ConfirmDialog
        open={confirm && view.canClear}
        onClose={() => setConfirm(false)}
        onConfirm={clear}
        pending={pending}
        title="Kümülatif temizlensin mi?"
        description="Yanlış okunmuş kümülatif sonraki günlerin denetimini bozar. Temizlenince ertesi günler önceki saklanan kümülatife bağlanır; rapor değişmez, olay kaydına düşer."
        confirmLabel="Temizle"
      />
    </div>
  );
}
