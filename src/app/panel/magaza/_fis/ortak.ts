import type { Tone } from "@/components/ui/badge";
import type { FisDurumu, FisTuru } from "@/lib/perakende/mal-kabul";
import { fisMetinleri } from "@/lib/perakende/mal-kabul-metin";
import { CIKIS_NEDENLERI, KAYNAK_TURLERI, type CikisNedeni, type KaynakTuru } from "@/lib/perakende/stok-belgesi";
import type { SubeDili } from "@/lib/sube-tipi";

/** Fiş durumunun rozet tonu (KP-49; sayım listesinin tonlarıyla aynı aile) */
export const DURUM_TONU: Record<FisDurumu, Tone> = {
  okutuluyor: "orange",
  onay_bekliyor: "amber",
  hazirlaniyor: "gray",
  kasaya_gidiyor: "blue",
  uygulandi: "green",
  uygulandi_egitim: "amber",
  iptal: "gray",
  geri_cekildi: "gray",
};

const kaynakMi = (v: string | null): v is KaynakTuru => !!v && (KAYNAK_TURLERI as readonly string[]).includes(v);
const nedenMi = (v: string | null): v is CikisNedeni => !!v && (CIKIS_NEDENLERI as readonly string[]).includes(v);

/** Listenin ve belgenin alt satırı: kaynak ya da neden, belge numarası, tedarikçi, açan (şubenin dilinde) */
export function fisAltSatiri(b: { kaynakTur: string | null; kaynakNo: string | null; tedarikciAdi: string | null; neden: string | null; acan: string | null }, tur: FisTuru, dil: SubeDili): string {
  const fm = fisMetinleri(dil);
  const parca =
    tur === "mal_kabul"
      ? [kaynakMi(b.kaynakTur) ? fm.kaynak[b.kaynakTur] : null, b.kaynakNo ? fm.belgeNoSatiri(b.kaynakNo) : null, b.tedarikciAdi ? fm.tedarikciSatiri(b.tedarikciAdi) : null]
      : [nedenMi(b.neden) ? fm.neden[b.neden] : null];
  return [...parca, b.acan ? fm.acan(b.acan) : null].filter(Boolean).join(" · ");
}
