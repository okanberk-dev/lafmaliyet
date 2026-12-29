import { AlertTriangle } from "lucide-react";
import type { ReactNode } from "react";

import { kendiligindenGelecek, type KasadaYok, type KasadaYokUrunu } from "@/lib/perakende/kasada-yok";
import { kasadaYokMetinleri } from "@/lib/perakende/kasada-yok-metin";
import type { SubeDili } from "@/lib/sube-tipi";

/** Bu kadarı açık yazılır, uzunu katlıdır: durum kartını ve pencerenin düğmelerini aşağı itmez. Panelde düzeltilecekler açık kalır */
const ACIK_AD = 5;

/**
 * Belgenin kasada olmayan ürünleri ve ne olacağı (docs/MAGAZA-STOK.md › Ürünü kasaya inmemiş belge): bekleyen belgenin ekranında
 * ve Tamamla penceresinde aynı kart. Kancasız: sunucu bileşeninde de istemcide de çizilir; `an` adların dayandığı stok
 * bildiriminin, çağıranın biçimlediği anıdır. `yetkili`: ürünü düzeltebilen ve belgeyi geri çekebilen kişi (yönetici, müdür)
 */
export function KasadaYokKarti({ veri: v, dil, yer, an, yetkili }: { veri: KasadaYok; dil: SubeDili; yer: "belge" | "tamamla"; an: ReactNode; yetkili: boolean }) {
  const m = kasadaYokMetinleri(dil);
  const tamamla = yer === "tamamla";
  const duzeltilecek = v.urunler.some((u) => u.neden);
  const gelecek = kendiligindenGelecek(v);
  const adsiz = v.kesin && v.sayi !== null ? v.sayi - v.urunler.length : 0;
  const acik = v.urunler.length > ACIK_AD ? v.urunler.filter((u) => u.neden).slice(0, ACIK_AD) : v.urunler;
  const katli = v.urunler.slice(acik.length);
  return (
    <div className="flex flex-col gap-2 rounded-card bg-warn-soft px-4 py-3 text-sm text-ink [overflow-wrap:anywhere]" role="status" data-kasada-yok={yer} {...(tamamla ? {} : { "data-kasa-bekliyor": "" })}>
      <p className="flex items-start gap-2 font-medium">
        <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
        <span className="min-w-0" data-kasada-yok-baslik="">
          {tamamla ? m.tamamlarken(v.sayi ?? v.urunler.length) : m.bekliyor(v.sayi)}
        </span>
      </p>
      {tamamla ? <p>{m.tamamlarkenNot}</p> : null}
      {v.urunler.length ? (
        <div>
          <p className="font-medium">{tamamla ? m.adlarTamamla : v.kesin ? m.adlar : v.an === null ? m.adlarGitmeyen : m.adlarBelirsiz(v.sayi)}</p>
          {acik.length ? <Adlar urunler={acik} m={m} adsiz={katli.length ? 0 : adsiz} /> : null}
          {katli.length ? (
            <details>
              <summary className="flex min-h-11 cursor-pointer items-center font-medium underline underline-offset-2">{m.goster(katli.length, acik.length > 0)}</summary>
              <Adlar urunler={katli} m={m} adsiz={adsiz} />
            </details>
          ) : null}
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
          {duzeltilecek ? <li>{m.adim.duzelt[yer](yetkili)}</li> : null}
          {gelecek ? <li>{m.adim.gelir(duzeltilecek)}</li> : null}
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
