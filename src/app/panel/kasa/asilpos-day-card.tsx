import { Store } from "lucide-react";

import { Card, CardHeader } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import type { AsilposDayDetail } from "@/lib/asilpos/gun-ayrinti";
import { iadeBelgeBasligi, iadeOzetBasligi } from "@/lib/asilpos/iadeler";
import type { Dil } from "@/lib/dil";
import { kasaFormMetin } from "./form-metin";

/**
 * Yöneticinin Kasa gün görünümünde AsilPOS gününün ayrıntısı (Faz 2, 23 Kasım 2026; src/lib/asilpos/gun-ayrinti.ts):
 * yazarkasadan geçmeyen ödemeler, ödeme iptalleri (tahsilat iptalleri ayrı bölümde, `sections`'ta), iptal edilen kalemler (hazırlanmış zayi, hazırlanmamış bilgi), yazarkasa
 * Z no, KDV dökümü, gönderim sırası ve düzeltmenin nedeni. Eski AsilPOS'un gününde (bölüm yok) kart görünmez. Pavo'nun hata
 * kodu Pavo kartında. Türkiye'nin cihazı beklenmeyen şubede (`turkiyeCihazi` false) açıklama da yazarkasa demez. Sunucu bileşeni.
 */
export function AsilposDayCard({ detail, dil = "tr", turkiyeCihazi = true }: { detail: AsilposDayDetail & { sends: number }; dil?: Dil; turkiyeCihazi?: boolean }) {
  const m = kasaFormMetin(dil);
  // Önceki gün iadeleri (KP-17a) aynı ekranda kendi kartında (iade-card.tsx): burada yinelenmez
  const iadeler = [iadeOzetBasligi(dil), iadeBelgeBasligi(dil)];
  const sections = detail.sections.filter((x) => !iadeler.includes(x.title));
  if (!sections.length && !detail.correction) return null;
  const sends = detail.sends > 1 ? m.asilposDayCard.kezGonderildiPaneldeSon(detail.sends) : null;
  return (
    <Card>
      <CardHeader icon={<Store />} title={m.asilposDayCard.asilposGunSonuAyrintisi} description={turkiyeCihazi ? m.asilposDayCard.yazarkasadanGecmeyenOdemeler : m.asilposDayCard.iptallerKasaHareketleri} />
      <div className="space-y-3 px-5 pb-5 text-sm">
        {detail.correction ? <Notice tone="warn" title={detail.correction} text={sends ?? undefined} /> : sends ? <p className="text-ink-mute">{sends}</p> : null}
        {sections.map((sec) => (
          <section key={sec.title} aria-label={sec.title}>
            <h3 className="text-xs font-medium text-ink-mute">{sec.title}</h3>
            <ul className="divide-y divide-line">
              {/* Anahtar sıra numarasıyla: aynı etiketli iki satır (kodsuz eski günde iki "KDV %0") çakışmaz; HTML'e çıkmaz */}
              {sec.rows.map(([label, value], i) => (
                <li key={`${i}:${label}`} className="flex items-baseline justify-between gap-4 py-1.5">
                  <span className="min-w-0 break-words text-ink">{label}</span>
                  <span className="shrink-0 text-right text-ink tabular">{value}</span>
                </li>
              ))}
            </ul>
          </section>
        ))}
        {detail.refunds.length ? (
          <section aria-label={m.asilposDayCard.odemeIptalleri}>
            <h3 className="text-xs font-medium text-ink-mute">{m.asilposDayCard.iptalEdilenOdemeler}</h3>
            <ul className="divide-y divide-line">
              {detail.refunds.map((r, i) => (
                <li key={i} className="flex items-baseline justify-between gap-4 py-1.5">
                  <span className="min-w-0 break-words text-ink-soft">
                    {r.name}
                    {/* dil-sabit: neden kasada yazıldığı gibi */ r.reason ? ` · ${r.reason}` : ""}
                  </span>
                  <span className="shrink-0 text-right text-ink tabular">{r.amount}</span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </Card>
  );
}
