"use client";

import { ExternalLink, Globe, RefreshCw } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { useBicim, useDil, useMetin } from "@/components/dil/dil-saglayici";
import { tryAction, UNREACHABLE_TEXT, useActionTransition } from "@/components/ui/action-error";
import { Badge } from "@/components/ui/badge";
import { Button, IconButton } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Select } from "@/components/ui/form";
import { InfoTip } from "@/components/ui/misc";
import { Notice } from "@/components/ui/notice";
import { monthKasa } from "@/lib/asilpos/kasa";
import { kasaHal } from "@/lib/asilpos/kasa-adi";
import { cn } from "@/lib/utils";
import { refreshSiteSales } from "@/server/actions/site-sales";

import { gelirGiderTablo } from "./tablo-metin";

/** Bir ayın online satışı (KDV hariç, TL) ve kaydın bilgisi; sunucu sayfası hazırlar */
export interface SiteSalesMonthView {
  month: string;
  pulledAt: string;
  closed: boolean;
  cafe: number;
  shop: number;
  karaoke: number;
  total: number;
  cafeOrders: number;
  shopOrders: number;
  bookings: number;
  /**
   * Ayın KDV dahil dökümü (TL; kafe + mağaza + karaoke, kasada ödenen ve panelden elle girilen siparişler hariç):
   * `gross` iade düşülmeden toplam, `refunded` iade edilen, `net` köşkte kalan (gross − refunded), `vat` netin
   * içindeki KDV, `discount` sitenin uyguladığı indirim, `delivery` kargo ücreti (mağazada netin içinde).
   * KDV hariç gelir satırları (cafe / shop / karaoke) bu netten KDV ayrılarak çıkar
   */
  gross: number;
  refunded: number;
  net: number;
  vat: number;
  discount: number;
  delivery: number;
  /** Panelden elle girilen siparişler (KDV dahil): ModPOS'ta olduğu için eklenmedi */
  manualOrders: number;
  manualNet: number;
  /** Kasada (nakit / kart cihazı) ödenen uygulama ve web siparişleri (KDV dahil): ModPOS'ta da çalındığı için eklenmedi */
  counterOrders: number;
  counterNet: number;
  /** Karaoke iadesi bekleyen (KDV dahil): iptal edilmiş, parası henüz geri ödenmemiş; karaoke tutarının içinde */
  refundPending: number;
  /** Panel ürününe bağlı olmayan kafe satırı */
  unmapped: number;
}

export interface SiteSalesCardData {
  configured: boolean;
  lastPullAt: string | null;
  lastOkAt: string | null;
  lastError: string | null;
  /** Yılın çekilmiş ayları, yeniden eskiye */
  months: SiteSalesMonthView[];
  /** Elle çekilebilecek aylar (bu yılın bu aya kadarki ayları), yeniden eskiye */
  choices: string[];
  /** "Siteden yenile"nin çektiği aylar: bu ay ve önceki iki ay (günlük işle aynı) */
  refreshMonths: string[];
  sitePanelUrl: string;
  /** Bu ayın satış KDV'si (açıklama metni; her ay oranı saklı olmayan siparişlere kendi ayının oranı uygulanır) */
  kdvRate: number;
  /** Oranı saklı olmayan karaoke rezervasyonlarının oranı (Ayarlar › Hizmet satışı KDV) */
  serviceKdvRate: number;
  /** AsilPOS'a geçiş günü ve bu ay (metinlerde ayın kasası: src/lib/asilpos/kasa.ts monthKasa; denetim E-39) */
  switchDay: string | null;
  current: string;
}

/**
 * Gelir-gider'de laffogato.net online satışlarının kaynağı (docs/SITE-SATIS.md): hangi ayın ne zaman çekildiği, ayın
 * kapanıp kapanmadığı, son hata ve "Siteden yenile". Rakamlar tabloda Maliyet bölümünde ayrı gelir satırlarıdır (KDV
 * hariç); ModPOS cirosuna eklenmez, kâr / zarar ve oranlar ikisinin toplamıyla hesaplanır.
 */
export function SiteSalesCard({ data }: { data: SiteSalesCardData }) {
  const dil = useDil();
  const soz = useMetin(gelirGiderTablo);
  const { tarihSaat, monthLabel, money, num, pct, tl } = useBicim();
  const [pending, start] = useActionTransition();
  const [busyMonth, setBusyMonth] = useState<string | null>(null);
  const [pick, setPick] = useState(data.choices.find((m) => !data.months.some((x) => x.month === m)) ?? data.choices[0] ?? "");

  const health = !data.configured
    ? { tone: "gray" as const, text: soz.kurulmadi }
    : data.lastError
      ? { tone: "red" as const, text: soz.sonCekmeHatali }
      : data.lastOkAt
        ? { tone: "green" as const, text: soz.bagli }
        : { tone: "amber" as const, text: soz.henuzCekilmedi };

  // Ayın kasası: geçiş günü boşken her metin eski kasa der; sonra AsilPOS, geçiş ayında "kasada"
  const headKasa = monthKasa(data.current, data.switchDay, undefined, dil).both;
  const tillIn = (month: string) => {
    const k = monthKasa(month, data.switchDay, undefined, "tr"); // adını ve ekini kasaHal yazar
    return k.source === "gecis" ? soz.kasada : kasaHal(k.short, "ta", false, dil);
  };

  function pull(months: string[]) {
    setBusyMonth(months.length === 1 ? months[0] : "*");
    start(async () => {
      // Bağlantı yoksa "Kaydedilemedi" denmez (kaydedilen bir şey yok); aynı ayı yeniden çekmek zararsız
      const res = await tryAction(() => refreshSiteSales(months), { offline: UNREACHABLE_TEXT }); // dil-sabit: bildirim sayfanın dilinde yazar
      setBusyMonth(null);
      if (!res) return;
      if (!res.ok) return void toast.error(soz.siteCekilemedi, { description: res.error, duration: 10_000 });
      const { ok, failed } = res.data;
      if (failed.length) toast.warning(soz.cekildi(ok.join(", ")), { description: failed.map((f) => `${monthLabel(f.month)}: ${f.error}`).join(" · "), duration: 10_000 });
      else toast.success(soz.siteCekildi, { description: ok.join(", ") });
    });
  }

  return (
    <Card>
      <CardHeader
        icon={<Globe />}
        title={soz.siteBaslik}
        description={soz.siteAciklama(headKasa)}
        meta={
          <Badge tone={health.tone} dot>
            {health.text}
          </Badge>
        }
        actions={
          data.configured ? (
            <Button variant="secondary" size="sm" onClick={() => pull(data.refreshMonths)} disabled={pending}>
              <RefreshCw size={14} className={cn(pending && busyMonth === "*" && "animate-spin")} aria-hidden="true" />{soz.siteYenile}
            </Button>
          ) : undefined
        }
      />
      <CardContent className="space-y-3 text-sm">
        {!data.configured ? (
          <Notice
            tone="neutral"
            size="sm"
            title={soz.siteYok}
            tech={
              <>{soz.siteAnahtar}</>
            }
          />
        ) : (
          <>
            {data.lastError ? <Notice tone="bad" size="sm" title={data.lastError} /> : null}
            {data.months.length ? (
              <ul className="divide-y divide-line rounded-card bg-surface ring-1 ring-line">
                {data.months.map((m) => (
                  <li key={m.month} className="px-4 py-3">
                    <div className="flex items-start justify-between gap-3">
                      <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 pt-1 font-medium text-ink">
                        {monthLabel(m.month)}
                        <Badge tone={m.closed ? "gray" : "blue"}>{m.closed ? soz.ayKapandi : soz.aySuruyor}</Badge>
                      </p>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="text-base font-semibold text-ink tabular">{tl(m.total)}</span>
                        <IconButton label={soz.ayYenile(monthLabel(m.month))} onClick={() => pull([m.month])} disabled={pending}>
                          <RefreshCw size={14} className={cn(pending && busyMonth === m.month && "animate-spin")} />
                        </IconButton>
                      </div>
                    </div>
                    <p className="mt-1 text-[13px] leading-5 text-ink-soft tabular">
                      {soz.kafe(tl(m.cafe))}<span className="text-ink-mute">{soz.siparis(num(m.cafeOrders))}</span>{soz.magaza(tl(m.shop))}
                      <span className="text-ink-mute">({num(m.shopOrders)})</span>{soz.karaoke(tl(m.karaoke))}<span className="text-ink-mute">({num(m.bookings)})</span>
                    </p>
                    {/* KDV dahil döküm: siteden gelen ham rakamlar (docs/SITE-SATIS.md › Kâr-zarar) */}
                    <p className="mt-0.5 text-xs leading-5 text-ink-mute tabular">
                      {soz.kdvDahilDokum(money(m.net), m.gross !== m.net ? soz.iadeli(money(m.gross), money(m.refunded)) : "", money(m.vat), m.discount ? soz.indirim(money(m.discount)) : "", m.delivery ? soz.kargo(money(m.delivery)) : "")}
                    </p>
                    <p className="mt-0.5 text-xs leading-5 text-ink-mute">
                      {soz.cekilmeZamani(tarihSaat(m.pulledAt), m.manualOrders ? soz.elleSiparis(num(m.manualOrders), money(m.manualNet), tillIn(m.month)) : "", m.counterOrders ? soz.kasadaOdenen(num(m.counterOrders), money(m.counterNet), tillIn(m.month)) : "", m.refundPending ? soz.iadeBekleyen(money(m.refundPending)) : "", m.unmapped ? soz.bagliDegil(num(m.unmapped)) : "")}
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="rounded-card bg-surface px-4 py-3 text-[13px] text-ink-mute ring-1 ring-line">
                {soz.yilCekilmedi}
              </p>
            )}
            {data.choices.length ? (
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor="site-sales-month" className="text-[13px] text-ink-mute">
                  {soz.baskaAy}
                </label>
                <Select id="site-sales-month" value={pick} onChange={(e) => setPick(e.target.value)} className="w-auto">
                  {data.choices.map((m) => (
                    <option key={m} value={m}>
                      {monthLabel(m)}
                      {data.months.some((x) => x.month === m) ? "" : soz.cekilmedi}
                    </option>
                  ))}
                </Select>
                <Button variant="secondary" size="sm" onClick={() => pick && pull([pick])} disabled={pending || !pick}>
                  {soz.siteCek}
                </Button>
              </div>
            ) : null}
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] leading-5 text-ink-mute">
              <span>
                {soz.kdvHesabi(num(data.kdvRate * 100, 2))}
                <InfoTip
                  text={soz.kdvBilgi(pct(data.kdvRate, 0), pct(data.serviceKdvRate, 0))}
                />
              </span>
              <span>{soz.sonCekme(data.lastPullAt ? tarihSaat(data.lastPullAt) : "—")}</span>
              <a
                href={data.sitePanelUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-medium text-ink underline decoration-line-strong underline-offset-2 hover:decoration-ink"
              >
                {soz.sitePaneli}<ExternalLink size={13} aria-hidden="true" />
              </a>
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
