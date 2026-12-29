import { AlertTriangle } from "lucide-react";
import type { ReactNode } from "react";

import type { KasadaYok, KasadaYokUrunu } from "@/lib/perakende/kasada-yok";
import { kasadaYokMetinleri } from "@/lib/perakende/kasada-yok-metin";
import type { SubeDili } from "@/lib/sube-tipi";

/** Bu kadarı açık yazılır, uzunu katlıdır: durum kartını ve pencerenin düğmelerini aşağı itmez */
const ACIK_AD = 5;

/**
 * Belgenin kasada olmayan ürünleri ve ne olacağı (docs/MAGAZA-STOK.md › Ürünü kasaya inmemiş belge): bekleyen belgenin ekranında
 * ve Tamamla penceresinde aynı kart. Kancasız: sunucu bileşeninde de istemcide de çizilir; `an` adların dayandığı stok
 * bildiriminin, çağıranın biçimlediği anıdır
 */
export function KasadaYokKarti({ veri: v, dil, yer, an }: { veri: KasadaYok; dil: SubeDili; yer: "belge" | "tamamla"; an: ReactNode }) {
  const m = kasadaYokMetinleri(dil);
  const tamamla = yer === "tamamla";
  const duzeltilecek = v.urunler.some((u) => u.neden);
  // Yalnız panelde düzeltilecek ürün kaldıysa kendiliğinden gelecek bir şey yoktur
  const gelecek = !duzeltilecek || (v.sayi ?? v.urunler.length + 1) > v.urunler.filter((u) => u.neden).length;
  const adlar = v.urunler.length ? <Adlar urunler={v.urunler} m={m} adsiz={v.kesin && v.sayi !== null ? v.sayi - v.urunler.length : 0} /> : null;
  return (
    <div className="flex flex-col gap-2 rounded-card bg-warn-soft px-4 py-3 text-sm text-ink [overflow-wrap:anywhere]" role="status" data-kasada-yok={yer} {...(tamamla ? {} : { "data-kasa-bekliyor": "" })}>
      <p className="flex items-start gap-2 font-medium">
        <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
        <span className="min-w-0" data-kasada-yok-baslik="">
          {tamamla ? m.tamamlarken(v.sayi ?? v.urunler.length) : m.bekliyor(v.sayi)}
        </span>
      </p>
      {tamamla ? <p>{m.tamamlarkenNot}</p> : null}
      {adlar ? (
        <div>
          <p className="font-medium">{v.kesin || tamamla ? m.adlar : m.adlarBelirsiz(v.sayi)}</p>
          {v.urunler.length > ACIK_AD ? (
            <details>
              <summary className="flex min-h-11 cursor-pointer items-center font-medium underline underline-offset-2">{m.goster(v.urunler.length)}</summary>
              {adlar}
            </details>
          ) : (
            adlar
          )}
          {an ? (
            <p className="mt-1 text-xs text-ink-mute">
              {m.bildirim} {an}
            </p>
          ) : null}
        </div>
      ) : null}
      <div>
        <p className="font-medium">{m.adimlar(duzeltilecek)}</p>
        <ol className="flex list-decimal flex-col gap-1 ps-5" data-kasada-yok-adimlar="">
          {duzeltilecek ? <li>{m.adim.duzelt}</li> : null}
          {gelecek ? <li>{m.adim.gelir}</li> : null}
          {gelecek ? <li>{m.adim.acele}</li> : null}
          <li>{m.adim.islenir}</li>
        </ol>
      </div>
      <p>{m.sayimlar}</p>
    </div>
  );
}

function Adlar({ urunler, adsiz, m }: { urunler: readonly KasadaYokUrunu[]; adsiz: number; m: ReturnType<typeof kasadaYokMetinleri> }) {
  return (
    <ul className="flex list-disc flex-col gap-0.5 ps-5" data-kasada-yok-adlar="">
      {urunler.map((u) => (
        <li key={u.urunId}>
          {u.ad}
          {u.neden ? <span className="text-ink-mute"> ({m.neden[u.neden]})</span> : null}
        </li>
      ))}
      {adsiz > 0 ? <li className="list-none text-ink-mute">{m.adsiz(adsiz)}</li> : null}
    </ul>
  );
}
