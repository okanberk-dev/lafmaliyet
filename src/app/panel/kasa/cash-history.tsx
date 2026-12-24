"use client";

import { Camera, CalendarDays, ChevronLeft, ChevronRight, MessageCircle, Pencil, RotateCw, Trash2 } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { MonthPicker } from "@/components/panel/month-picker";
import { tryAction, useActionTransition } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink, buttonClass } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog } from "@/components/ui/dialog";
import { Stat } from "@/components/ui/misc";
import {
  CASH_TOLERANCE,
  diffKind,
  diffText,
  gosterilenMobil,
  historyOf,
  nextCheckOf,
  reportNo,
  unreceiptedLabel,
  type CarryCheck,
  type CashReportExtras,
  type CashRevisionRow,
} from "@/lib/cash-report";
import type { ModposDayView } from "@/lib/cash-modpos";
import { otomatikNotDilinde, yazarDilinde } from "@/lib/asilpos/otomatik-not";
import { cardDiffLabel, reportFlags } from "@/lib/cash-attention";
import { clip } from "@/lib/cash-requests";
import type { SheetCashOutRow } from "@/lib/cash-outs";
import { okcHasFigures } from "@/lib/okc-z";
import { type CashMonthTotals, type ImportedDayView, importedLabel } from "@/lib/kasa-gunden-gune";
import { longDateTR } from "@/lib/reminders";
import { cn } from "@/lib/utils";
import { cashReportWhatsapp, deleteCashReport, resendCashReportEmail } from "@/server/actions/cash-report";
import type { PhotoDiff } from "@/lib/photo-read/kasa";
import type { CashPhotoDTO } from "@/server/data/cash-photos";
import type { CashReportDTO } from "@/server/data/cash-reports";

import { DIFF_TONE, type OkcAdminView } from "./cash-summary";
import { useKasaParasi } from "./kasa-parasi";
import { ReportSheet } from "./report-sheet";
import { kurus } from "@/lib/money";
import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import type { Dil } from "@/lib/dil";
import { kasaGunMetin } from "./gun-metin";

/** Raporların fotoğrafları (rapor kimliğine göre): fotoğraftan farklı yazılanlar, alarm sayılanlar, WhatsApp ekleri */
export type CashHistoryPhotos = Record<
  number,
  {
    photos: CashPhotoDTO[];
    diffs: PhotoDiff[];
    suspicious: PhotoDiff[];
    extras: CashReportExtras;
    /**
     * AsilPOS gününün otomatik raporunda gün sonu fotoğrafı (gün sonu tam): AsilPOS'tan farklı, bekleniyor, okunamadı ya da
     * kodla okunup güvenle seçilmedi (yönetici baksın)
     */
    asilposPhoto?: "fark" | "bekliyor" | "okunamadi" | "bakin" | null;
  }
>;

/** Ay özetinin rakamları: hesap src/lib/kasa-gunden-gune.ts monthTotals (yalnız kasa raporları) */
export type { CashMonthTotals };

const shortDay = (date: string, dil: Dil) => longDateTR(date, dil).replace(/ (\S+) (\S+)$/, (_, m: string, d: string) => ` ${m.slice(0, 3)} ${d}`);

/** "Sayan Ayşe · gönderen Mehmet"; aynı kişiyse ya da eski raporsa yalnız gönderen */
const whoOf = (r: CashReportDTO, dil: Dil) => {
  const soz = kasaGunMetin(dil);
  return (r.countedByName && r.countedByName !== r.submittedByName ? soz.cashHistory.sayanGonderen(yazarDilinde(r.countedByName, dil), yazarDilinde(r.submittedByName, dil)) : yazarDilinde(r.submittedByName, dil));
};

/**
 * Yöneticinin günden güne kasa görünümü: ayın her günü bir satır (rapor girilmeyen gün de görünür), kasa farkı renkli
 * rozet, kart farkı ve e-posta durumu küçük işaret. Satıra dokununca günün ayrıntısı: döküm, WhatsApp, düzenle, sil.
 */
export function CashHistory({
  monthLabel,
  prevHref,
  nextHref,
  days,
  totals,
  photos = {},
  cashOuts = {},
  carry = {},
  revisions = {},
  proposedBy = {},
  lateApproved = {},
  latePending = {},
  monthLine = null,
  okcAdmin = {},
  canDeletePhoto = false,
  modposDays = {},
  okcFirst = null,
  okcLine = null,
  branch = null,
  whatsappHere = true,
  month = null,
  months = [],
  imported = {},
  importedLine = null,
}: {
  /**
   * Açık ay (YYYY-MM) ve ay seçicinin ayları (en yeni önce; şubenin en eski verisinden bu aya): seçici `?ay=` ile gider.
   * Birden azsa (ya da şubenin en eski günü okunamadıysa boş) seçici yok, önceki / sonraki ay okları prevHref / nextHref
   */
  month?: string | null;
  months?: readonly string[];
  /**
   * ModPOS'tan içe aktarılan günler (tarihe göre; raporu ve kapanmış föyü olmayan gün): salt okunur satır, düzenleme ve
   * "Gir" yok. Ay özetine girmez (totals yalnız raporlardan)
   */
  imported?: Record<string, ImportedDayView>;
  /** Ay başlığının ayrı satırı: "ModPOS'tan içe aktarılan: N gün, X ₺ (ay rakamına ayrıca girmez; …)" */
  importedLine?: string | null;
  monthLabel: string;
  prevHref: string | null;
  nextHref: string | null;
  days: { date: string; report: CashReportDTO | null }[];
  totals: CashMonthTotals;
  photos?: CashHistoryPhotos;
  /** Günlerin kasadan çıkanları (tarihe göre): yalnız adı, tutarı ve fişi (sheetCashOutsByDate; kategori adı gelmez) */
  cashOuts?: Record<string, SheetCashOutRow[]>;
  /** Açılışı önceki devirle tutmayan raporlar (denetlenen raporun gününe göre; sonraki ayın ilk raporu dahil) */
  carry?: Record<string, CarryCheck>;
  /** Raporların önceki sürümleri (rapor kimliğine göre) */
  revisions?: Record<number, CashRevisionRow[]>;
  /** Onaylanan düzeltme önerilerinin önerenleri (rapor ve sürüm kimliğine göre) */
  proposedBy?: Record<number, Record<number, string>>;
  /** Onaylanan geç raporlar (rapor kimliğine göre): "Ayşe 21 Ekim'de girdi · Mehmet 22 Ekim'de onayladı" */
  lateApproved?: Record<number, string>;
  /** Onay bekleyen geç raporlar (güne göre) */
  latePending?: Record<string, { id: number; requestedByName: string }[]>;
  /** Ayın açık gün ve cirosunun nereden geldiği (Satışlar'a bağlantı) */
  monthLine?: ReactNode;
  /** Raporların yazarkasa kümülatifi ve "Kümülatifi temizle" (rapor kimliğine göre; docs/planlar/okc-z.md §3.7) */
  okcAdmin?: Record<number, OkcAdminView>;
  /** Penceredeki "Fotoğrafı sil": yalnız yönetici (sayfa `isAdmin` ile verir; sunucu eylemi `requireAdmin`) */
  canDeletePhoto?: boolean;
  /**
   * ModPOS kasa föyü olan günler (tarihe göre; docs/arsiv/MODPOS-API.md › Nerede görünür): "ModPOS'tan farklı" rozeti,
   * raporu girilmemiş günün föy cirosu ve gün ayrıntısındaki farklı yazılanlar. Yalnız yöneticinin sayfası verir
   */
  modposDays?: Record<string, ModposDayView>;
  /** İlk yazarkasa Z'li rapor: "Yazarkasa Z yok" rozeti bu günden sonra (D15) */
  okcFirst?: string | null;
  /** Ayın yazarkasa (mali) toplamı ve KDV dökümü (yalnız bilgi, §8) */
  okcLine?: string[] | null;
  /**
   * Birden çok şube açıkken kasanın şubesi (docs/SUBE.md › Kasa raporu): başlıkta adı, "Gir" ve "Düzenle" bağlantıları
   * `?sube=` taşır ki form o şubenin kasasında açılsın ("Tümü"de her şube kendi bölümünde)
   */
  branch?: { id: string; name: string } | null;
  /** Ülkesi TR olmayan şubede (KP-10) kasa raporunun WhatsApp metni yok: düğme çizilmez, metin istenmez */
  whatsappHere?: boolean;
}) {
  const dil = useDil();
  const soz = useMetin(kasaGunMetin);
  const para = useKasaParasi();
  const { money } = para;
  const [open, setOpen] = useState<CashReportDTO | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pending, start] = useActionTransition();
  const net = kurus(totals.over - totals.short);
  const checks = Object.values(carry);
  /** İş günü kapandıktan sonra kasa alanı değiştirilerek düzeltilen rapor */
  const lateEdited = (r: CashReportDTO) => r.revision > 1 && historyOf(r, revisions[r.id] ?? [], para, undefined, dil).entries.some((e) => e.late);
  const reported = days.flatMap((d) => (d.report ? [d.report] : []));
  const flags = { carry: reported.filter((r) => carry[r.date]).length, late: reported.filter(lateEdited).length };
  const flagText = [flags.carry ? soz.cashHistory.gunAcilisDevirdenFarkli(flags.carry) : null, flags.late ? soz.cashHistory.sonradanDuzeltme(flags.late) : null].filter(Boolean).join(" · ");

  function remove() {
    if (!open) return;
    start(async () => {
      const res = await deleteCashReport(open.id);
      if (!res.ok) return void toast.error(res.error);
      toast.success(soz.cashHistory.raporuSilindi(longDateTR(open.date, dil)));
      setConfirmDelete(false);
      setOpen(null);
    });
  }

  function resend() {
    if (!open) return;
    start(async () => {
      const res = await resendCashReportEmail(open.id);
      if (!res.ok) return void toast.error(res.error);
      if (res.data.status === "sent") toast.success(soz.cashHistory.ePostaAdreseGitti(res.data.to));
      else toast.error(res.data.error ?? soz.cashHistory.ePostaGitmedi);
    });
  }

  const openCarry = open ? (carry[open.date] ?? null) : null;
  const openNext = open ? nextCheckOf(checks, open.date) : null;
  // WhatsApp metni sunucuda, Kasa sayfasının "WhatsApp ile gönder"iyle aynı işlevden (TUT-1; src/server/cash/whatsapp.ts):
  // zayi ve ikram, fotoğraflar, açılış ↔ devir, kör kasa kuralı aynı. Gün açılınca hazırlanır; bağlantı tıklamadan önce
  // hazır olsun (telefonda beklemeden sonra açılan pencereyi tarayıcı engeller)
  const [wa, setWa] = useState<{ key: string; link: string } | null>(null);
  const waKey = open ? `${open.id}:${open.revision}` : null;
  useEffect(() => {
    if (!open || !waKey || !whatsappHere) return;
    let live = true;
    // Reddi yakalanır (E-51): bağlantı yoksa düğme kapalı kalır
    void tryAction(() => cashReportWhatsapp(open.date, open.branchId)).then((res) => {
      if (live && res?.ok) setWa({ key: waKey, link: res.data.link });
    });
    return () => {
      live = false;
    };
    // Rapor (kimliği ve sürümü) değişince yeniden
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waKey]);
  const waLink = wa && wa.key === waKey ? wa.link : null;
  const openPhotos = open ? photos[open.id] : undefined;
  // Diğer'in içindeki mobil para (Kenya); yoksa satır bugünkü gibi
  const mPesa = (v: number | null | undefined) => (v ? soz.cashHistory.mPesaEki(money(v)) : "");
  const dayHref = (date: string) => `/panel/kasa?gun=${date}${branch ? `&sube=${encodeURIComponent(branch.id)}` : ""}`;

  return (
    <Card>
      <CardHeader
        icon={<CalendarDays />}
        title={branch ? soz.cashHistory.gundenGune(branch.name) : soz.cashHistory.gundenGune2}
        description={soz.cashHistory.herAksamPersonelinGirdigi}
        actions={
          month && months.length > 1 ? (
            // Panelin ortak ay seçicisi (docs/TASARIM.md: telefonda 16px yazı, dokunmatikte 44px; öbür parametreler
            // korunur). Liste eskiden yeniye; oklar listenin başında ve sonunda durur
            <MonthPicker months={[...months].reverse()} value={month} />
          ) : (
          <div className="flex items-center gap-1">
            {prevHref ? (
              <ButtonLink href={prevHref} variant="ghost" size="icon-sm" aria-label={soz.cashHistory.oncekiAy} scroll={false}>
                <ChevronLeft size={16} />
              </ButtonLink>
            ) : null}
            <span className={cn("text-sm font-medium text-ink", (prevHref || nextHref) && "min-w-[7.5rem] text-center")}>{monthLabel}</span>
            {nextHref ? (
              <ButtonLink href={nextHref} variant="ghost" size="icon-sm" aria-label={soz.cashHistory.sonrakiAy} scroll={false}>
                <ChevronRight size={16} />
              </ButtonLink>
            ) : null}
          </div>
          )
        }
      />
      {/* Kart geniş ekranda sayfanın üçte ikisi: dört kutu orada sığmaz, rakamlar satır kırar (2xl'de dört sütun) */}
      <div className="grid grid-cols-2 gap-3 px-5 pb-4 sm:grid-cols-4 lg:grid-cols-2 2xl:grid-cols-4">
        <Stat label={soz.cashHistory.zToplami} value={money(totals.zTotal)} sub={`${soz.cashHistory.nakitKart(money(totals.cash), money(totals.card))}${mPesa(totals.mobileMoney)}`} compact />
        {/* Rapor girilmeyen ayda yeşil "Tutuyor" yanlış güven verir */}
        <Stat
          label={soz.cashHistory.kasaFarkiNet}
          value={!totals.reported ? soz.cashHistory.raporYok : Math.abs(net) < CASH_TOLERANCE ? soz.cashHistory.tutuyor : money(Math.abs(net))}
          sub={totals.reported && Math.abs(net) >= CASH_TOLERANCE ? (net < 0 ? soz.cashHistory.eksik : soz.cashHistory.fazla) : undefined}
          tone={!totals.reported ? "default" : net <= -CASH_TOLERANCE ? "bad" : net >= CASH_TOLERANCE ? "warn" : "good"}
          compact
        />
        <Stat label={soz.cashHistory.eksikFazla} value={`${money(totals.short)} / ${money(totals.over)}`} sub={soz.cashHistory.gunlerinToplami} compact />
        <Stat
          label={soz.cashHistory.raporGirilenGun}
          value={`${totals.reported} / ${totals.days}`}
          tone={totals.reported < totals.days ? "warn" : "default"}
          sub={flagText ? <span className="text-warn">{flagText}</span> : null}
          compact
        />
      </div>
      {monthLine ? <p className="-mt-1 px-5 pb-4 text-[13px] leading-5 text-ink-mute">{monthLine}</p> : null}
      {importedLine ? <p className="-mt-2 px-5 pb-4 text-[13px] leading-5 text-ink-mute">{importedLine}</p> : null}
      {okcLine?.length ? (
        <div className="-mt-2 px-5 pb-4 text-[13px] leading-5 text-ink-mute">
          {okcLine.map((t) => (
            <p key={t}>{t}</p>
          ))}
        </div>
      ) : null}
      {days.length ? (
        <ul className="divide-y divide-line border-t border-line">
          {days.map(({ date, report }) => {
            if (!report && !latePending[date]?.[0] && imported[date]) {
              // ModPOS'tan içe aktarılan gün: salt okunur bilgi (düğme yok; ay özetine girmez)
              const d = imported[date];
              return (
                <li key={date} className="flex flex-wrap items-start gap-x-3 gap-y-1 px-5 py-3 text-sm">
                  <span className="w-[7.5rem] shrink-0 font-semibold text-ink tabular">{shortDay(date, dil)}</span>
                  <span className="min-w-[10rem] flex-1">
                    <span className="font-medium text-ink tabular">{d.ciro}</span>
                    <span className="text-ink-mute"> · {d.payments}</span>
                    <span className="block text-xs text-ink-mute tabular">{d.others}</span>
                    <span className="block text-xs text-ink-mute tabular">{d.figures}</span>
                    {d.kdv ? <span className="block text-xs text-ink-mute tabular">{d.kdv}</span> : null}
                  </span>
                  <Badge tone="gray" className="shrink-0">
                    {importedLabel(dil)}
                  </Badge>
                </li>
              );
            }
            if (!report) {
              const waiting = latePending[date]?.[0];
              const sheet = modposDays[date];
              const sheetLine = sheet ? (
                <span className="block text-xs text-ink-mute tabular">
                  {soz.cashHistory.eskiKasaKaydiCiro(money(sheet.zTotal), sheet.open ? soz.cashHistory.gunAcikkenAlindi : "")}
                </span>
              ) : null;
              return (
                <li key={date} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-2.5 text-sm">
                  <span className="w-[7.5rem] shrink-0 font-medium text-ink-mute tabular">{shortDay(date, dil)}</span>
                  {waiting ? (
                    <>
                      <span className="min-w-0 flex-1 text-warn">
                        {soz.cashHistory.onayBekliyorGirdi(waiting.requestedByName)}
                        {sheetLine}
                      </span>
                      <ButtonLink href={`/panel/onaylar#istek-${waiting.id}`} variant="ghost" size="xs">
                        {soz.cashHistory.incele}
                      </ButtonLink>
                    </>
                  ) : (
                    <>
                      <span className="min-w-0 flex-1 text-ink-mute">
                        {soz.cashHistory.raporGirilmedi}
                        {sheetLine}
                      </span>
                      <ButtonLink href={dayHref(date)} variant="ghost" size="xs">
                        <Pencil size={13} />{" "}{soz.cashHistory.gir}
                      </ButtonLink>
                    </>
                  )}
                </li>
              );
            }
            // Z tutmuyor, kart farkı, yazarkasa tutmuyor: tek gün görünümünün döküm özetiyle aynı kural (cash-attention.ts)
            const { paymentsOff, cardDiff, okcOff } = reportFlags(report, para, photos[report.id]?.extras ?? {}, dil);
            // Yazarkasa Z'si (ilk girildiği günden sonra) hiç girilmemiş
            const okcMissing = !okcHasFigures(report) && report.zTotal > 0 && okcFirst !== null && date > okcFirst;
            return (
              <li key={date}>
                <button type="button" onClick={() => setOpen(report)} className="flex w-full cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3 text-left hover:bg-panel/60">
                  <span className="w-[7.5rem] shrink-0 text-sm font-semibold text-ink tabular">{shortDay(date, dil)}</span>
                  {/* En az 10rem: telefonda rozetler çoğalınca (açılış, düzeltme, fotoğraf) metin ezilmez, rozetler alt satıra iner */}
                  <span className="min-w-[10rem] flex-1 text-sm">
                    <span className="font-medium text-ink tabular">{money(report.zTotal)}</span>
                    <span className="text-ink-mute">
                      {" "}{soz.cashHistory.nakitKart2(money(report.cash), money(report.card))}
                      {mPesa(gosterilenMobil(report))}
                    </span>
                    <span className="block text-xs text-ink-mute">
                      <span className="tabular">{reportNo(report.date)}</span> · {whoOf(report, dil)}
                      {report.revision > 1 ? soz.cashHistory.kezDuzeltildi(report.revision - 1) : ""}
                      {lateApproved[report.id] ? ` · ${lateApproved[report.id]}` : ""}
                      {report.emailStatus === "failed" ? soz.cashHistory.ePostaGitmedi2 : ""}
                      {report.note ? ` · ${clip(otomatikNotDilinde(report.note, dil), 60)}` : ""}
                    </span>
                  </span>
                  <span className="flex max-w-full shrink-0 flex-wrap items-center justify-end gap-1.5">
                    {photos[report.id]?.photos.length ? <Camera size={14} className="text-ink-mute" aria-label={soz.cashHistory.fotografli} role="img" /> : null}
                    {lateApproved[report.id] ? <Badge tone="gray">{soz.cashHistory.gecGirildi}</Badge> : null}
                    {photos[report.id]?.suspicious.length ? <Badge tone="amber">{soz.cashHistory.fotograftanFarkli}</Badge> : null}
                    {photos[report.id]?.extras.asilposDiffs?.length ? <Badge tone="amber">{soz.cashHistory.asilposFarkli}</Badge> : null}
                    {photos[report.id]?.asilposPhoto === "fark" ? <Badge tone="amber">{soz.cashHistory.fisAsilposFarkli}</Badge> : null}
                    {photos[report.id]?.asilposPhoto === "okunamadi" ? <Badge tone="amber">{soz.cashHistory.gunSonuFotografiOkunamadi}</Badge> : null}
                    {photos[report.id]?.asilposPhoto === "bakin" ? <Badge tone="amber">{soz.cashHistory.gunSonuFotografinaBakin}</Badge> : null}
                    {photos[report.id]?.asilposPhoto === "bekliyor" ? <Badge tone="gray">{soz.cashHistory.gunSonuFotografiYok}</Badge> : null}
                    {carry[report.date] ? <Badge tone="amber">{soz.cashHistory.acilisDevirdenFarkli}</Badge> : null}
                    {lateEdited(report) ? <Badge tone="amber">{soz.cashHistory.ertesiGunDuzeltildi}</Badge> : null}
                    {/* Fişsiz çıkış: "Gün içinde çıkan" kasadan çıkan satırlarından fazla (bulgu 2; onay kartıyla aynı hesap) */}
                    {photos[report.id]?.extras.unreceipted ? <Badge tone="amber">{unreceiptedLabel(photos[report.id]?.extras.unreceipted ?? 0, para, dil)}</Badge> : null}
                    {paymentsOff ? <Badge tone="amber">{soz.cashHistory.zTutmuyor}</Badge> : null}
                    {cardDiff !== null ? <Badge tone="amber">{cardDiffLabel(cardDiff, para, dil)}</Badge> : null}
                    {okcOff ? <Badge tone="amber">{soz.cashHistory.yazarkasaTutmuyor}</Badge> : null}
                    {okcMissing ? <Badge tone="gray">{soz.cashHistory.yazarkasaZYok}</Badge> : null}
                    <Badge tone={DIFF_TONE[diffKind(report.cashDiff)]} dot>
                      {diffText(report.cashDiff, para, dil)}
                    </Badge>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="border-t border-line px-5 py-6 text-sm text-ink-mute">{soz.cashHistory.buAydaGunYok}</p>
      )}

      <Dialog
        open={open !== null}
        onClose={() => setOpen(null)}
        title={open ? soz.cashHistory.kasaRaporu(reportNo(open.date)) : ""}
        description={open ? `${longDateTR(open.date, dil)} · ${whoOf(open, dil)}${open.revision > 1 ? soz.cashHistory.kezDuzeltildi(open.revision - 1) : ""}` : undefined}
        size="lg"
        footerStart={
          <Button variant="ghost" onClick={() => setConfirmDelete(true)} disabled={pending} className="text-bad">
            <Trash2 size={15} />{" "}{soz.cashHistory.sil}
          </Button>
        }
        footer={
          <>
            {open?.emailStatus === "failed" ? (
              <Button variant="secondary" onClick={resend} disabled={pending}>
                <RotateCw size={15} />{" "}{soz.cashHistory.ePostayiYenidenGonder}
              </Button>
            ) : null}
            {open ? (
              <ButtonLink href={dayHref(open.date)} variant="secondary">
                <Pencil size={15} />{" "}{soz.cashHistory.duzenle}
              </ButtonLink>
            ) : null}
            {open && whatsappHere ? (
              waLink ? (
                <a href={waLink} target="_blank" rel="noopener noreferrer" className={buttonClass("accent")}>
                  <MessageCircle size={16} /> WhatsApp
                </a>
              ) : (
                <Button variant="accent" disabled>
                  <MessageCircle size={16} /> WhatsApp
                </Button>
              )
            ) : null}
          </>
        }
      >
        {open ? (
          // Sade rapor (sahibin kararı, 4 Kasım 2026): üç rakam, tek kontrol listesi, döküm, kapalı ayrıntılar
          <ReportSheet
            report={open}
            kasa={openPhotos?.extras.kasa}
            cardExtra={openPhotos?.extras.cardExtra}
            offDevice={openPhotos?.extras.offDevice}
            cashOuts={cashOuts[open.date] ?? []}
            carry={openCarry}
            next={openNext}
            asilposDiffs={openPhotos?.extras.asilposDiffs}
            unreceipted={openPhotos?.extras.unreceipted ?? null}
            photos={openPhotos?.photos ?? []}
            photoDiffs={openPhotos?.diffs ?? []}
            emailError={open.emailStatus === "failed" ? (open.emailError ?? soz.cashHistory.bilinmeyenHata) : null}
            okcAdmin={okcAdmin[open.id] ?? null}
            canDeletePhoto={canDeletePhoto}
            revisions={revisions[open.id] ?? []}
            proposedBy={proposedBy[open.id]}
          />
        ) : null}
      </Dialog>
      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={remove}
        pending={pending}
        title={open ? soz.cashHistory.raporuSilinsinMi(longDateTR(open.date, dil)) : soz.cashHistory.raporSilinsinMi}
        description={soz.cashHistory.raporVeGununKasa}
        confirmLabel={soz.cashHistory.sil}
      />
    </Card>
  );
}
