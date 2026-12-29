import { Badge } from "@/components/ui/badge";
import type { DegisiklikSatiri } from "@/lib/perakende/ice-aktarma";
import { alanDegeriMetni, alanEtiketi, iceAktarmaMetinleri, sutunAdi } from "@/lib/perakende/ice-aktarma-metin";
import { niteliklerOzeti } from "@/lib/perakende/katalog";
import type { SubeDili } from "@/lib/sube-tipi";

/** Önizlemenin değişiklik satırı: satır no, ad, varyant ve fiyat, işlem; yeni üründe yazılacak kodlar, güncellemede alan başına eski → yeni */
export function Degisiklik({ d, dil, currency, country, yerel, sayi }: { d: DegisiklikSatiri; dil: SubeDili; currency: string; country: string | null; yerel: string; sayi: (n: number) => string }) {
  const m = iceAktarmaMetinleri(dil);
  const deger = (alan: string, v: unknown) => alanDegeriMetni(alan, v, { dil, currency, country, yerel });
  const alanlar = Object.entries(d.alanlar);
  const kodlar = d.islem === "ekle" ? (["sku", "barkod"] as const).flatMap((k) => (d[k] ? [`${sutunAdi(k, dil, country)}: ${d[k]}`] : [])).join(" · ") : "";
  // Fiyat ve varyant adın yanında; değişen alan aşağıda [eski → yeni] yazdığından burada yinelenmez
  const yaninda = d.urun ? [niteliklerOzeti(d.alanlar.nitelikler ? null : d.urun.nitelikler), d.urun.fiyat === null || d.alanlar.fiyat ? "" : deger("fiyat", d.urun.fiyat)].filter(Boolean).join(" · ") : "";
  return (
    <li className="flex flex-col gap-1 rounded-card bg-sunken px-3 py-2 text-sm" data-ice-degisiklik={d.islem}>
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="text-xs text-ink-mute">{m.satir(sayi(d.satir))}</span>
        <span className="font-medium text-ink [overflow-wrap:anywhere]">{d.ad}</span>
        {yaninda ? <span className="text-ink-soft [overflow-wrap:anywhere]" data-ice-urun="">{yaninda}</span> : null}
        {d.islem === "ekle" ? (
          <Badge tone="green">{m.yeniUrun}</Badge>
        ) : d.islem === "arsivden_al" ? (
          <Badge tone="blue">{m.arsivdenDonecek}</Badge>
        ) : null}
      </span>
      {kodlar ? (
        <span className="text-xs text-ink-mute [overflow-wrap:anywhere]" data-ice-yeni-kodlar="">
          {kodlar}
        </span>
      ) : null}
      {alanlar.length ? (
        <ul className="flex flex-col gap-0.5">
          {alanlar.map(([alan, [eski, yeni]]) => (
            <li key={alan} className="text-ink-soft [overflow-wrap:anywhere]">
              <span className="text-ink-mute">{alanEtiketi(alan, dil, country)}: </span>
              {deger(alan, eski)} → <strong className="font-semibold text-ink">{deger(alan, yeni)}</strong>
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}
