import { bekleyenBelgeMetin } from "./bekleyen-belge-metin";
import { belgeYolu, fisYolu, MAGAZA_SAYIM_YOLU } from "./magaza-ekranlari";

/**
 * Kasanın uygulamasını bekleyen belgeler: uygulanınca Mağaza'nın ya da iç deponun stoğu artacak (docs/MAGAZA-STOK.md › Mağaza'da eksiye
 * düşen ürün). Kasanın özeti bu belgeleri henüz içermez; stok uyarısı aynı transferi, sayımı ya da mal kabulü yeniden istemesin diye onları
 * söyler. Üç yer aynı kuralı kullanır: Bugün'ün mağaza kartı, Stok özeti ve geçiş günü penceresi.
 *
 * Saf: veritabanına ve Next'e bağlı değil. Okuyan src/server/perakende/bekleyen-belge.ts, sözleri ./bekleyen-belge-metin.ts.
 */
export interface BekleyenBelge {
  id: number;
  tur: "transfer" | "mal_kabul" | "sayim";
  /** Bitmiş sayım: kasa farkı hesaplıyor, sonra onay ister; ne ekleyeceği henüz bilinmez */
  hesapta?: true;
  /** İç depoya mal kabul ya da iç deponun sayımı: deponun adı. Adedi Mağaza'ya değil o depoya yazılır, sonra depo transferi ister */
  depo?: string;
}

/** Belge ve girdiği yerin (Mağaza, `depo` varsa o iç depo) stoğuna etkisi: [ürün, adet] (onaylı sayımda onaylanan fark) */
export interface BekleyenGiris extends BekleyenBelge {
  girenler: readonly (readonly [number, number])[];
}

export const bekleyenKimligi = ({ id, tur, hesapta, depo }: BekleyenBelge): BekleyenBelge => ({ id, tur, ...(depo ? { depo } : {}), ...(hesapta ? { hesapta } : {}) });

/** Cümlede numarasıyla yazılan belge sayısı (türü başına); fazlası sayıyla */
const NO_EN_COK = 3;
/** Cümledeki sıra; birden çok belgenin adresi ilk türün listesidir */
const TURLER = ["transfer", "mal_kabul", "sayim"] as const;

/** Cümle başka bir cümlenin içinde sürerken ilk harfi küçük */
export const ilkHarfiKucuk = (x: string) => x.charAt(0).toLowerCase() + x.slice(1);
const birlestir = (parcalar: readonly string[], ara: string) => parcalar.map((x, i) => (i ? ilkHarfiKucuk(x) : x)).join(ara);

/** "Transfer #12 tamamlandı, kasanın uygulaması bekleniyor"; iç depoya girende yeriyle, "Mal kabul #13 (Arka depo) …" (sonunda nokta yok) */
export function bekleyenCumlesi(belgeler: readonly BekleyenBelge[], dil: string | null | undefined): string {
  const m = bekleyenBelgeMetin(dil);
  const nolar = (x: readonly BekleyenBelge[]) => x.map((b) => `#${b.id}${b.depo ? ` (${b.depo})` : ""}`).join(", ");
  const biten = belgeler.filter((b) => !b.hesapta);
  const hesapta = belgeler.filter((b) => b.hesapta);
  const parcalar = TURLER.flatMap((tur) => {
    const x = biten.filter((b) => b.tur === tur);
    return x.length ? [m.biten(tur, x.length > NO_EN_COK ? null : nolar(x), x.length)] : [];
  });
  return birlestir([...(biten.length ? [m.uygulama(birlestir(parcalar, ", "), biten.length)] : []), ...(hesapta.length ? [m.hesapta(nolar(hesapta))] : [])], "; ");
}

/** Bağlantının adı */
export const bekleyenBagi = (belgeler: readonly BekleyenBelge[], dil: string | null | undefined) => bekleyenBelgeMetin(dil).ac(belgeler.length);

/** Tek belgede belgenin kendisi, birden çokta ilk türün listesi (panel yolu) */
export function bekleyenYolu(belgeler: readonly BekleyenBelge[]): string {
  if (belgeler.length === 1) return belgeYolu(belgeler[0].tur, belgeler[0].id);
  const tur = TURLER.find((t) => belgeler.some((b) => b.tur === t));
  return tur === "transfer" || tur === "mal_kabul" ? fisYolu(tur) : MAGAZA_SAYIM_YOLU;
}
