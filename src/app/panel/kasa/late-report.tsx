"use client";

import { CalendarClock, Pencil, ReceiptText, Undo2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { useActionTransition } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { diffKind, diffText, stampTR, mobileMoneyLabel } from "@/lib/cash-report";
import type { AsilposDay } from "@/lib/asilpos/prefill";
import type { ReadingState } from "@/lib/photo-rules";
import { shortDayTR } from "@/lib/cash-requests";
import type { OdemeAlanlari } from "@/lib/kasa-alanlari";
import { isYeriMetni } from "@/lib/sube-tipi";
import { dayLocativeTR, longDateTR, todayTR } from "@/lib/reminders";
import { withdrawStaffRequest } from "@/server/actions/staff-requests";
import type { OwnLate } from "@/server/data/cash-late";

import { CashForm, type LateFormState } from "./cash-form";
import type { FormPhoto } from "./cash-photos";
import { DIFF_TONE } from "./cash-summary";
import { useKasaParasi } from "./kasa-parasi";
import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { kasaGunIsleriMetin } from "./kapali-metin";

/*
 * Personelin geç kasa raporu (docs/KASA-RAPORU.md › Geç rapor): `/panel/kasa?gun=D` dünden eski, raporu girilmemiş bir
 * günse açılır. Gönderilmiş istek kart olarak (Düzenle, Geri çek), yoksa form geç rapor kipinde. Yalnız kişinin kendi
 * yazdığı sayılar gelir; başkasının isteğinden yalnız adı ve anı.
 */

/** Kişinin önceki isteğinin fotoğrafları formda (kendi küçük resimleri; çıkarılabilir) */
const keptPhotos = (own: OwnLate | null, me: string): FormPhoto[] =>
  (own?.photos ?? []).map((p) => ({ id: p.id, kind: p.kind, createdAt: p.createdAt, byName: p.byName ?? me, reading: null, error: null, switchTo: null, canRetry: false, summary: null }));

export function LateReport({
  date,
  own,
  closedCount,
  others,
  carry,
  counters,
  photoUi,
  odemeler,
  prevOkcZ = null,
  asilpos = null,
  asilposMode = false,
  branchId = null,
  elleTeslim = false,
  mobilPara = false,
  turkiyeCihazi = true,
}: {
  date: string;
  /** Formun kasası: geç rapor bu şubenin gününe gider, gönderim anındaki seçime değil (docs/SUBE.md) */
  branchId?: string | null;
  own: OwnLate | null;
  closedCount: number;
  others: { requestedByName: string; createdAt: string }[];
  /** Zincirin önceki halkasının devri (açılış önerisi) */
  carry: { date: string; amount: number } | null;
  counters: { id: number; name: string }[];
  /** "Teslim alan"da "Başka biri" var mı (mağazanın ve yurt dışı şubesinin kasası; CashForm) */
  elleTeslim?: boolean;
  /** Şubede mobil para (M-Pesa) açık: formda alanı var (CashForm) */
  mobilPara?: boolean;
  /** Şubede Türkiye'nin cihazları beklenir mi (CashForm): beklenmiyorsa geç rapor fotoğrafsız gider */
  turkiyeCihazi?: boolean;
  photoUi: { storage: boolean; reading: ReadingState; admin: boolean; me: string };
  /** Şubenin ülkesine bağlı ödeme alanları (src/lib/kasa-alanlari.ts); verilmezse Türkiye'ninki */
  odemeler?: OdemeAlanlari;
  /** Önceki yazarkasa Z'si (yalnız gün ve numara; formun Z no denetimi) */
  prevOkcZ?: { date: string; zNo: string } | null;
  /** AsilPOS'un bu günün sonu (yalnız geçiş gününden sonra): form ondan dolar, fotoğraf gerekmez */
  asilpos?: AsilposDay | null;
  /** Günün kasası AsilPOS (gün sonu gelmediyse yazarkasa Z fotoğrafı istenir) */
  asilposMode?: boolean;
}) {
  const dil = useDil();
  const m = useMetin(kasaGunIsleriMetin);
  const para = useKasaParasi();
  const { money } = para;
  const pendingOwn = own?.status === "pending" ? own : null;
  const [editing, setEditing] = useState(!pendingOwn);
  const [busy, start] = useActionTransition();
  const day = longDateTR(date, dil);

  function withdraw() {
    if (!pendingOwn) return;
    start(async () => {
      const res = await withdrawStaffRequest(pendingOwn.id);
      if (!res.ok) return void toast.error(res.error);
      toast.success(m.lateReport.gecRaporGeriCekildi);
      setEditing(true);
    });
  }

  const othersNote = others.length ? (
    <Notice
      tone="neutral"
      size="sm"
      title={m.lateReport.yoneticininOnayiniBekliyor(others.map((o) => m.lateReport.buGunuGonderdi(o.requestedByName, dayLocativeTR(todayTR(new Date(o.createdAt)), dil))).join("; "))}
    />
  ) : null;

  // Fotoğraf deposu yoksa geç rapor kanıtsız kalır; AsilPOS'un gün sonu geldiyse kanıt odur (G8)
  if (turkiyeCihazi && !photoUi.storage && !asilpos) {
    return (
      <Card>
        <CardHeader icon={<CalendarClock />} title={m.lateReport.kasaRaporu(day)} description={m.lateReport.gecRapor} />
        <p className="px-5 pb-5 text-sm text-ink-mute">{m.lateReport.fotografEklenemiyorBuGunu}</p>
      </Card>
    );
  }
  if (!pendingOwn && closedCount >= 2) {
    return (
      <Card>
        <CardHeader icon={<CalendarClock />} title={m.lateReport.kasaRaporu(day)} description={m.lateReport.gecRapor} />
        <div className="space-y-2 px-5 pb-5 text-sm">
          <p className="text-ink">{m.lateReport.buGunIcinIki}</p>
          {own?.reviewNote ? <p className="text-ink-soft">{m.lateReport.yonetici(own.reviewNote)}</p> : null}
        </div>
      </Card>
    );
  }

  if (pendingOwn && !editing) {
    const f = pendingOwn.fields;
    return (
      <div className="space-y-3">
        {othersNote}
        <Card>
          <CardHeader
            icon={<ReceiptText />}
            title={m.lateReport.kasaRaporu(day)}
            description={m.lateReport.gecRaporGonderildi(stampTR(pendingOwn.updatedAt, dil))}
            meta={<Badge tone="amber">{m.lateReport.onayBekliyor}</Badge>}
          />
          <div className="space-y-3 px-5 pb-5 text-sm">
            <ul className="divide-y divide-line">
              {[
                [m.lateReport.toplamSatisZ, `${money(f.zTotal)}${f.zNo ? ` · Z no ${f.zNo}` : ""}`],
                [m.lateReport.nakitKart, `${money(f.cash)} · ${money(f.card)}`],
                ...(f.mobileMoney ? [[mobileMoneyLabel(dil), money(f.mobileMoney)]] : []),
                [m.lateReport.acilis, money(f.openingCash)],
                ...(f.cashIn ? [[m.lateReport.gunIcindeGiren, money(f.cashIn)]] : []),
                [m.lateReport.gunIcindeCikan, money(f.cashOut)],
                [m.lateReport.aksamSayilan, money(f.countedCash)],
                [m.lateReport.teslimEdilen, money(f.handedOver)],
              ].map(([label, value]) => (
                <li key={label} className="flex items-baseline justify-between gap-3 py-1.5">
                  <span className="text-ink-mute">{label}</span>
                  <span className="text-right text-ink tabular">{value}</span>
                </li>
              ))}
            </ul>
            <p className="flex flex-wrap items-center gap-2">
              <span className="text-ink-mute">{m.lateReport.kasaFarki}</span>
              <Badge tone={DIFF_TONE[diffKind(pendingOwn.cashDiff)]} dot>
                {diffText(pendingOwn.cashDiff, para, dil)}
              </Badge>
            </p>
            {pendingOwn.message ? <p className="break-words text-ink-soft">{m.lateReport.neden(pendingOwn.message)}</p> : null}
            <p className="text-ink-mute">{pendingOwn.photos.length || !asilpos ? m.lateReport.fotografEklendi(pendingOwn.photos.length) : m.lateReport.asilposGunSonuylaGonderildi}</p>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => setEditing(true)} disabled={busy}>
                <Pencil size={15} />{" "}{m.lateReport.duzenle}
              </Button>
              <Button variant="ghost" onClick={withdraw} disabled={busy}>
                <Undo2 size={15} />{" "}{m.lateReport.geriCek}
              </Button>
            </div>
          </div>
        </Card>
      </div>
    );
  }

  const late: LateFormState = {
    version: pendingOwn?.version ?? 0,
    reason: own?.message ?? "",
    handedTo: own?.handedTo ? (own.handedTo.kind === "user" ? { kind: "user", id: own.handedTo.id } : own.handedTo) : null,
    kept: keptPhotos(own, photoUi.me),
    updating: Boolean(pendingOwn),
  };
  return (
    <div className="space-y-3">
      {othersNote}
      {own?.status === "rejected" ? (
        <Notice
          tone="warn"
          live="assertive"
          title={m.lateReport.reddedildi(own.reviewedByName ? ` · ${own.reviewedByName}` : "", own.reviewNote ? `: ${own.reviewNote}` : "")}
          text={m.lateReport.oncekiDegerlerinizFormdaDuzeltip}
        />
      ) : null}
      <CashForm
        key={`gec:${branchId ?? ""}:${date}:${pendingOwn?.version ?? 0}:${own?.id ?? 0}`}
        date={date}
        branchId={branchId}
        report={null}
        carry={carry}
        whatsapp={null}
        recipients={0}
        canEdit
        photoUi={photoUi}
        saved={null}
        cashOuts={[]}
        counters={counters}
        elleTeslim={elleTeslim}
        mobilPara={mobilPara}
        turkiyeCihazi={turkiyeCihazi}
        mode="late"
        initial={own?.fields ?? null}
        late={late}
        onCancel={pendingOwn ? () => setEditing(false) : undefined}
        onSent={() => setEditing(false)}
        odemeler={odemeler}
        prevOkcZ={prevOkcZ}
        asilpos={asilpos}
        asilposMode={asilposMode}
      />
    </div>
  );
}

/**
 * "Girilmemiş günler" (personelin kasa sayfası): dünden eski son 14 günün raporu girilmemiş günleri, çip başına gün.
 * Telefonda 4'ten fazla gün tek çipte toplanır, dokununca açılır. Kanıt günün kasasına göre (G8): AsilPOS'un gün sonu
 * gelen günde (`asilpos`) fotoğraf gerekmez, çip fotoğraf deposu yokken de görünür; öteki günlerin çipi depo yoksa yok.
 */
export function LateDaysCard({ days, storage, isTuru, turkiyeCihazi = true }: { days: { date: string; state: "missing" | "pending" | "rejected"; asilpos?: boolean }[]; storage: boolean; isTuru?: string | null; turkiyeCihazi?: boolean }) {
  const dil = useDil();
  const m = useMetin(kasaGunIsleriMetin);
  const [open, setOpen] = useState(false);
  if (!days.length) return null;
  // Girilebilen günler: depo varsa hepsi, yoksa yalnız AsilPOS gün sonu gelenler
  const shown = storage ? days : days.filter((d) => d.asilpos);
  const hidden = days.length - shown.length;
  const collapse = shown.length > 4 && !open;
  const label = (d: (typeof days)[number]) => `${shortDayTR(d.date, dil)}${d.state === "pending" ? m.lateReport.onayBekliyor2 : d.state === "rejected" ? m.lateReport.reddedildi2 : ""}`;
  const asilposCount = days.filter((d) => d.asilpos).length;
  const description = !turkiyeCihazi
    ? m.lateReport.kafeAciktiysaGirin
    : !asilposCount
    ? m.lateReport.kafeAciktiysaZRaporunun
    : asilposCount === days.length
      ? m.lateReport.kafeAciktiysaGirinAsilpos
      : m.lateReport.kafeAciktiysaGirinAsilpos2;
  return (
    <Card>
      <CardHeader icon={<CalendarClock />} title={m.lateReport.girilmemisGunler} description={isYeriMetni(description, isTuru)} />
      <div className="space-y-2 px-5 pb-5">
        {shown.length ? (
          <>
            {collapse ? (
              <Button size="sm" variant="secondary" className="sm:hidden" onClick={() => setOpen(true)}>
                {m.lateReport.gun(shown.length)}
              </Button>
            ) : null}
            <div className={collapse ? "hidden flex-wrap gap-2 sm:flex" : "flex flex-wrap gap-2"}>
              {shown.map((d) => (
                <ButtonLink key={d.date} href={`/panel/kasa?gun=${d.date}`} size="sm" variant={d.state === "missing" ? "secondary" : "ghost"} className="pointer-coarse:min-h-11">
                  {label(d)}
                </ButtonLink>
              ))}
            </div>
          </>
        ) : null}
        {hidden ? <p className="text-sm text-ink-mute">{m.lateReport.fotografEklenemiyorYoneticiyeYazin(shown.length ? m.lateReport.otekiGunleri : m.lateReport.buGunleri)}</p> : null}
      </div>
    </Card>
  );
}
