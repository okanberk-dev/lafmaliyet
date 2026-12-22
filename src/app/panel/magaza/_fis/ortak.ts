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

type Yer = { id: number; ad: string } | null | undefined;

/** Transferin yerleri: "Kaynak → Hedef" (Mağaza şubenin dilinde) */
export function transferYonu(b: { depo?: Yer; hedefDepo?: Yer }, dil: SubeDili): string {
  const fm = fisMetinleri(dil);
  return fm.kaynakHedef(b.depo?.ad ?? fm.magaza, b.hedefDepo?.ad ?? fm.magaza);
}

/** Listenin ve belgenin alt satırı: kaynak ya da neden (transferde yerler), belge numarası, tedarikçi, açan (şubenin dilinde) */
export function fisAltSatiri(
  b: { kaynakTur: string | null; kaynakNo: string | null; tedarikciAdi: string | null; neden: string | null; acan: string | null; depo?: Yer; hedefDepo?: Yer },
  tur: FisTuru,
  dil: SubeDili,
): string {
  const fm = fisMetinleri(dil);
  let parca: (string | null)[];
  switch (tur) {
    case "mal_kabul":
      parca = [kaynakMi(b.kaynakTur) ? fm.kaynak[b.kaynakTur] : null, b.kaynakNo ? fm.belgeNoSatiri(b.kaynakNo) : null, b.tedarikciAdi ? fm.tedarikciSatiri(b.tedarikciAdi) : null];
      break;
    case "cikis":
      parca = [nedenMi(b.neden) ? fm.neden[b.neden] : null];
      break;
    case "transfer":
      parca = [transferYonu(b, dil)];
      break;
    default: {
      const yok: never = tur;
      return yok;
    }
  }
  return [...parca, b.acan ? fm.acan(b.acan) : null].filter(Boolean).join(" · ");
}
