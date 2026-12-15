import { ClipboardList } from "lucide-react";
import type { ReactNode } from "react";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import {
  modposAraKasaText,
  modposBreakdownText,
  modposCash,
  modposClock,
  modposCollectionLabel,
  modposExpenseLabel,
  modposFacts,
  modposFoysuzText,
  modposGapTitle,
  modposHeadline,
  modposNoCountText,
  modposOffLines,
  modposOpenFor,
  modposPaymentDetail,
  modposPaymentGap,
  modposPayments,
  modposPeople,
  modposPreviousLine,
  modposSheetMeta,
  modposUnknownCodesText,
  type ModposSheetView,
} from "@/lib/cash-modpos";
import type { LadminReport } from "@/lib/cash-ladmin";
import { money, num } from "@/lib/format";
import type { FoyKasa, FoysuzGun } from "@/lib/modpos/foy";
import { finalAfter, type ModposZ } from "@/lib/modpos/z";

import { FactGrid, H3, LineList, MutedLines } from "./day-parts";
import { LadminReportCard } from "./ladmin-report";

/**
 * Yöneticinin gün görünümündeki iki bölüm (docs/KASA-RAPORU.md; yalnız yönetici dalında, kasa raporu formunun altında):
 * **Eski kasa kaydı** (saklanan kasa föyünün Z özeti, kasaları ve ödeme yöntemleri) ve **Panelde yazılan rapor**. Eski
 * kasayla canlı bağlantı kaldırıldı (docs/planlar/modpos-kaldirma.md) ve MK4-b1'de karşılaştırma kalktı: iki bölümün
 * alan alan karşılaştırması, "farklı" rozeti ve uyarıları, föyün uyarıları, belgede olmayan alanları ve ham XML'i artık
 * gösterilmez (veri durur). Kayıt bölümü yalnız föyü saklanmış eski günde çizilir; föyü olmayan eski kasa gününde yalnız
 * panelde yazılan rapor kalır. Sunucu bileşenidir: föyün kendisi tarayıcıya veri olarak gitmez, yalnız çizilen metin
 * (saklanan föy; src/server/data/modpos-day.ts).
 */
// para-ağacı: ModPOS yalnız Türkiye şubelerinin eski kasası
export function ModposSections({
  date,
  sheet,
  z,
  report,
  ladmin,
  now,
}: {
  date: string;
  sheet: ModposSheetView | null;
  z: ModposZ | null;
  /** Günün kayıtlı raporu (yoksa null: "Rapor yok") */
  report: LadminReport | null;
  /** Panelde yazılan rapor bölümünün öteki girdileri: günün kasadan çıkanları, fotoğraf sayısı, sürümler, devir zinciri */
  ladmin: Omit<Parameters<typeof LadminReportCard>[0], "report">;
  now: Date;
}) {
  return (
    <div className="space-y-4" aria-label="Eski kasa kaydı ve panelde yazılan rapor" role="group">
      {sheet ? <ModposSheetCard date={date} sheet={sheet} z={z} now={now} /> : null}
      <LadminReportCard report={report} {...ladmin} />
    </div>
  );
}

/**
 * Kesinleşmeden alınmış boş föyün kesin föyü hâlâ bekleniyor mu: ertesi sabahın sabah işi bitene kadar (kesinleşme anı
 * 07:00 + 2 saat = 09:00 TR). Sonrası beklenmez: o sabah alınamamıştır
 */
function awaitingFinal(sheet: ModposSheetView | null, date: string, now: Date): boolean {
  return Boolean(sheet && !sheet.final && now.getTime() < finalAfter(date) + 2 * 3_600_000);
}

/**
 * "Eski kasa kaydı" bölümü: föyün künyesi (Z no, durum, kesin mi, alındığı an), karolar (ciro, adisyon ve ortalaması, kişi ve
 * kişi başı, ciro dışı, bahşiş, kasa farkı), ödeme dağılımı ve nakit kasanın hesabı, föyün kendi içindeki tutarsızlığı,
 * notlar, her kasanın ayrıntısı (açılış / kapanış ve açık kalma süresi, ödeme yöntemleri ve banka kırılımı, giderler, cari
 * tahsilatlar, ara kasalar, notlar), föysüz satış ve föy değiştiyse önceki sürüm
 */
export function ModposSheetCard({ date, sheet, z, now }: { date: string; sheet: ModposSheetView; z: ModposZ | null; now: Date }) {
  const gap = z ? modposGapTitle(z) : null;
  const multi = sheet.foy.kasalar.length > 1;
  // Gün açıkken alınan föyde sayımın yokluğunu üstteki not söyler
  const notes = z ? [z.durum === "ACIK" ? null : modposNoCountText(z), modposFoysuzText(z), modposUnknownCodesText(z)].filter((t): t is string => t !== null) : [];
  const previous = modposPreviousLine(sheet, z, now);
  return (
    <Card aria-label="Eski kasa kaydı">
      <CardHeader icon={<ClipboardList />} title="Eski kasa kaydı" description={`Kasa verisi · ${modposHeadline(sheet, z, now)}`} actions={<StateBadge sheet={sheet} z={z} />} />
      <CardContent className="space-y-4">
        {z ? null : (
          <p className="text-sm text-ink-mute">
            {sheet.final
              ? "Bu gün eski kasada kasa açılmamış, satış yok."
              : awaitingFinal(sheet, date, now)
                ? "Veri alındığında eski kasada kasa henüz açılmamıştı, satış yoktu; kesin veri ertesi sabah gelir."
                : "Veri alındığında eski kasada kasa henüz açılmamıştı; kesin veri alınamadı."}
          </p>
        )}
        {gap ? <Notice tone="warn" risk="para" size="sm" title={gap} text="Eski kasada ödemeleri kontrol edin." /> : null}
        {z ? (
          <>
            <FactGrid facts={modposFacts(z)} label="Eski kasa kaydı özeti" />
            <div className="grid gap-5 sm:grid-cols-2">
              <LineList title="Ödeme dağılımı" lines={modposPayments(z)} />
              <LineList title="Nakit kasa" lines={modposCash(z, sheet.foy)} />
              <LineList title="Ödenmez / ikram dökümü" lines={modposOffLines(sheet.foy, z)} />
              <LineList title="Kişiler" lines={modposPeople(sheet.foy)} />
            </div>
          </>
        ) : null}
        {notes.length ? <MutedLines lines={notes} /> : null}
        {sheet.foy.kasalar.map((k, i) => (
          <KasaDetail key={`${k.sube}:${k.kasaAdi}:${i}`} kasa={k} heading={multi ? [k.sube, k.kasaAdi, k.zNo ? `Z ${k.zNo}` : null].filter(Boolean).join(" · ") : null} />
        ))}
        {sheet.foy.foysuzGunler.length ? <FoysuzList list={sheet.foy.foysuzGunler} /> : null}
        <MutedLines lines={[...modposSheetMeta(sheet, now), ...(previous ? [previous] : [])]} />
      </CardContent>
    </Card>
  );
}

/** Eski kasa kaydı başlığının rozeti: kesin / kesin değil (gün açıkken alındı) / kasa açılmamış */
function StateBadge({ sheet, z }: { sheet: ModposSheetView; z: ModposZ | null }) {
  // Kesinleşmeden alınan boş föy (gün içinde "Bu günü çek", kasa açılmadan): gün sürüyor, "kasa açılmamış" kesin değil
  if (!z) return <Badge tone="gray">{sheet.final ? "Kasa açılmamış" : "Kesin değil"}</Badge>;
  if (z.durum === "ACIK") return <Badge tone="gray">Gün açıkken alındı</Badge>;
  return sheet.final ? (
    <Badge tone="blue" dot>
      Kesin
    </Badge>
  ) : (
    <Badge tone="gray">Kesin değil</Badge>
  );
}

/** Tek satır: solda ad (altında soluk ayrıntı), sağda tutar */
function Row({ label, value, sub, extra }: { label: ReactNode; value: string; sub?: string | null; extra?: ReactNode }) {
  return (
    <li className="py-1.5 text-sm">
      <div className="flex items-baseline justify-between gap-4">
        <span className="min-w-0 break-words text-ink">{label}</span>
        <span className="shrink-0 text-right text-ink tabular">{value}</span>
      </div>
      {sub || extra ? (
        <p className="text-xs break-words text-ink-mute">
          {sub}
          {sub && extra ? " · " : null}
          {extra}
        </p>
      ) : null}
    </li>
  );
}

/** Bir kasanın föyü: açılış / kapanış, ödeme yöntemleri (kırılımıyla), giderler, cari tahsilatlar, ara kasalar, notlar */
function KasaDetail({ kasa: k, heading }: { kasa: FoyKasa; heading: string | null }) {
  const who = (n: string | null | undefined) => (n ? ` (${n})` : "");
  const opened = [modposClock(k.acilis.zaman), k.acilis.nakit !== null ? money(k.acilis.nakit) : null].filter(Boolean).join(", ") + (k.acilis.zaman || k.acilis.nakit !== null ? who(k.acilis.personel) : "");
  const closed = [modposClock(k.kapanis.zaman), k.kapanis.nakit !== null ? money(k.kapanis.nakit) : null].filter(Boolean).join(", ") + (k.kapanis.zaman || k.kapanis.nakit !== null ? who(k.kapanis.personel) : "");
  const times = [
    k.gunNo !== null ? `Gün no ${k.gunNo}` : null,
    opened ? `açılış ${opened}` : null,
    k.durum === "KAPALI" ? (closed ? `kapanış ${closed}` : "kapandı") : "kapanmadı",
    modposOpenFor(k) ? `açık kaldı ${modposOpenFor(k)}` : null,
    k.defterGirildi ? "kasa defteri girildi" : "kasa defteri girilmedi",
  ].filter(Boolean);
  const notes = [k.notlar.kapanis ? `Kapanış notu: ${k.notlar.kapanis}` : null, k.notlar.fark ? `Fark notu: ${k.notlar.fark}` : null].filter((t): t is string => t !== null);
  return (
    <div className="space-y-3">
      {heading ? <p className="text-sm font-semibold text-ink">{heading}</p> : null}
      <p className="text-[13px] leading-5 text-ink-mute">{times.join(" · ").replace(/^./, (c) => c.toLocaleUpperCase("tr"))}</p>
      <div className="grid gap-5 sm:grid-cols-2">
        {k.odemeler.length ? (
          <section aria-label="Ödeme yöntemleri">
            <h3 className={H3}>Ödeme yöntemleri (eski kasadaki adıyla)</h3>
            <ul className="divide-y divide-line">
              {k.odemeler.map((o, i) => {
                const gap = modposPaymentGap(o);
                const parts = modposBreakdownText(o);
                return (
                  <Row
                    key={`${o.kod}:${i}`}
                    label={
                      <>
                        {o.yontem} <span className="font-mono text-[11px] text-ink-mute">{o.kod}</span>
                      </>
                    }
                    value={money(o.satis)}
                    sub={[modposPaymentDetail(o), parts].filter(Boolean).join(" · ")}
                    extra={gap ? <span className={gap.off ? "text-warn" : undefined}>{gap.text}</span> : null}
                  />
                );
              })}
            </ul>
          </section>
        ) : null}
        {k.giderler.kalemler.length || k.giderler.toplam ? (
          <section aria-label="Giderler">
            <h3 className={H3}>Giderler · {money(k.giderler.toplam)}</h3>
            <ul className="divide-y divide-line">
              {k.giderler.kalemler.map((g, i) => (
                <Row key={i} label={modposExpenseLabel(g)} value={money(g.tutar)} />
              ))}
            </ul>
          </section>
        ) : null}
        {k.cariTahsilatlar.kalemler.length || k.cariTahsilatlar.toplam ? (
          <section aria-label="Cari tahsilatlar">
            <h3 className={H3}>
              Cari tahsilatlar · {money(k.cariTahsilatlar.toplam)}
              {k.cariTahsilatlar.nakit ? ` (nakit ${money(k.cariTahsilatlar.nakit)})` : ""}
            </h3>
            <ul className="divide-y divide-line">
              {k.cariTahsilatlar.kalemler.map((t, i) => (
                <Row key={i} label={modposCollectionLabel(t)} value={money(t.tutar)} />
              ))}
            </ul>
          </section>
        ) : null}
        {k.araKasalar.length ? (
          <section aria-label="Ara kasalar">
            <h3 className={H3}>Ara kasalar</h3>
            <ul className="divide-y divide-line">
              {k.araKasalar.map((a, i) => (
                <li key={i} className="py-1.5 text-[13px] leading-5 break-words text-ink-soft tabular">
                  {modposAraKasaText(a)}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {notes.length ? (
          <section aria-label="Notlar">
            <h3 className={H3}>Notlar</h3>
            {notes.map((t) => (
              <p key={t} className="pt-1.5 text-sm break-words whitespace-pre-line text-ink">
                {t}
              </p>
            ))}
          </section>
        ) : null}
      </div>
    </div>
  );
}

/** Kasası açılmamış satış (föysüz gün; belge §5.1): şube, ciro, adisyon ve ödemeler */
function FoysuzList({ list }: { list: FoysuzGun[] }) {
  return (
    <section aria-label="Kasası açılmamış satış">
      <h3 className={H3}>Kasası açılmamış satış</h3>
      <ul className="divide-y divide-line">
        {list.map((f, i) => (
          <Row
            key={`${f.sube}:${i}`}
            label={f.sube}
            value={money(f.ciro)}
            sub={[f.adisyonSayisi !== null ? `${num(f.adisyonSayisi)} adisyon` : null, ...f.odemeler.map((o) => `${o.yontem} ${money(o.tutar)}`)].filter(Boolean).join(" · ") || null}
          />
        ))}
      </ul>
    </section>
  );
}
