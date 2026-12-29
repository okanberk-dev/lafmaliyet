/**
 * Okutma sayfasının bağlantısız açılan kabuğu (docs/MAGAZA-STOK.md › Bağlantı yokken açılış): telefon ağa ulaşamayınca sayım, mal
 * kabul, stok çıkışı ve depo transferi belgesinin yerine kişisiz bir sayfa (KABUK_YOLU) açılır, belgeyi telefondaki açılış
 * bilgisinden kurar. Saklanan: kabuk, derlenmiş dosyaları, kameranın okuyucusu ve bu bilgi. Sunucunun verdiği hiçbir sayfa ya da
 * girişli yanıt saklanmaz.
 *
 * Saf: DOM'a ve Next'e bağlı değil; işçi (public/okutma-sw.js) aynı adları kendi içinde taşır, test karşılaştırır
 */

import type { SubeDili } from "../sube-tipi";
import type { BolumNumaralari } from "./bolum-numarasi";
import type { SayilanBolumler } from "./bolum-sayimi";
import type { FisTuru } from "./mal-kabul";
import { MAGAZA_DEPO_TRANSFERI_YOLU, MAGAZA_MAL_KABUL_YOLU, MAGAZA_SAYIM_YOLU, MAGAZA_STOK_CIKISI_YOLU, MAGAZA_YOLU } from "./magaza-ekranlari";
import type { BelgeDurumu } from "./stok-belgesi";

export { KABUK_DEPOSU } from "./okutma-kabugu-adi";
export const KABUK_YOLU = "/okutma-kabugu";
export const KABUK_ISCISI = "/okutma-sw.js";
/** Kafelerin ekranları bildirim işçisinde (public/sw.js) kalır */
export const KABUK_KAPSAMI = `${MAGAZA_YOLU}/`;

export type OkutmaBelgesiTuru = "sayim" | FisTuru;

const YOLLAR: readonly (readonly [string, OkutmaBelgesiTuru])[] = [
  [MAGAZA_SAYIM_YOLU, "sayim"],
  [MAGAZA_MAL_KABUL_YOLU, "mal_kabul"],
  [MAGAZA_STOK_CIKISI_YOLU, "cikis"],
  [MAGAZA_DEPO_TRANSFERI_YOLU, "transfer"],
];

/** Kabuğun yerine açılabildiği sayfa: belgenin kendi okutma ekranı */
export function okutmaSayfasi(yol: string): { tur: OkutmaBelgesiTuru; id: number } | null {
  const m = /^(.+)\/(\d{1,10})\/?$/.exec(yol);
  const tur = m && YOLLAR.find(([kok]) => kok === m[1])?.[1];
  return tur ? { tur, id: Number(m[2]) } : null;
}

/**
 * Metindeki derlenmiş dosyalar: HTML'in bağlantıları, gömülü sayfa verisi ve derlenmiş koddaki tembel parçalar
 * (`"static/chunks/x.js"`). Stil dosyasının göreli yazı tipleri alınmaz: ekranın kullandığını HTML zaten ister, öbürü yoksa
 * telefonun yazı tipi çizer
 */
export function kabukDosyalari(metin: string): string[] {
  const out = new Set<string>();
  for (const m of metin.matchAll(/(?:\/_next\/|["'\\])(static\/(?:chunks|css|media)\/[\w./~@()[\]-]+?\.(?:js|css|woff2))(?![\w.])/g)) out.add(`/_next/${m[1]}`);
  return [...out];
}

/** Kabuğun belgeyi kurduğu bilgi. Adet, stok, ürün ve kategori taşımaz (kör sayım; telefonda veri kalmasın) */
export interface KabukKaydi {
  v: 1;
  kisi: number;
  sube: string;
  dil: SubeDili;
  tur: OkutmaBelgesiTuru;
  okuyucu: boolean;
  belge: {
    id: number;
    durum: BelgeDurumu;
    bolumSayimi?: { bolumler: Pick<SayilanBolumler["bolumler"][number], "id" | "ad" | "durum">[]; eklenebilir: { id: number; ad: string }[] };
  };
  bolumler?: { bolumler: { id: number; ad: string; arsiv: boolean }[]; varsayilanBolum: number | null };
  yer?: { depoId: number | null; numaralar: BolumNumaralari };
  /** Mal kabulde dosyadan eklenmiş satır var: ekran "yeniden okutmayın" der */
  dosyaVar?: true;
}

/** Okutma ekranının belgesi (sayim-ekrani.tsx) */
export interface SayimEkraniBelgesi {
  id: number;
  durum: BelgeDurumu;
  /** Belgenin sürümü (Bitir bununla gider; uçtan gelen yanıtta ve kabukta yok, sayılırken değişmez) */
  surum?: number;
  kapsam: "tam" | "bolum";
  kategoriler: string[];
  acilis: boolean;
  okutmayaAcik: boolean;
  /** Yalnız bölüm sayımında */
  bolumSayimi?: SayilanBolumler;
}

/** Belgenin bölümleri: etkin bölümler ve arşivde olup burada okutulanlar, bu belgede okutulan ürün ve adetle */
export interface EkranBolumleri {
  bolumler: { id: number; ad: string; arsiv: boolean; urun: number; adet: number }[];
  bolumsuz: { urun: number; adet: number };
  varsayilanBolum: number | null;
}

/** Ekrandan kayda: alanlar tek tek seçilir, ekrana sonradan eklenen bilgi kendiliğinden saklanmaz */
export function kabukKaydiOf(x: {
  kisi: number;
  sube: string;
  dil: SubeDili;
  tur: OkutmaBelgesiTuru;
  okuyucu: boolean;
  belge: SayimEkraniBelgesi;
  bolumler?: EkranBolumleri | null;
  yer?: KabukKaydi["yer"];
  dosyaVar?: boolean;
}): KabukKaydi {
  const s = x.belge.bolumSayimi;
  const adli = ({ id, ad }: { id: number; ad: string }) => ({ id, ad });
  return {
    v: 1,
    kisi: x.kisi,
    sube: x.sube,
    dil: x.dil,
    tur: x.tur,
    okuyucu: x.okuyucu,
    belge: {
      id: x.belge.id,
      durum: x.belge.durum,
      ...(s ? { bolumSayimi: { bolumler: s.bolumler.map((b) => ({ ...adli(b), durum: b.durum })), eklenebilir: s.eklenebilir.map(adli) } } : {}),
    },
    ...(x.bolumler ? { bolumler: { bolumler: x.bolumler.bolumler.map((b) => ({ ...adli(b), arsiv: b.arsiv })), varsayilanBolum: x.bolumler.varsayilanBolum } } : {}),
    ...(x.yer ? { yer: { depoId: x.yer.depoId, numaralar: { dolu: [...x.yer.numaralar.dolu], ayrilan: [...x.yer.numaralar.ayrilan] } } } : {}),
    ...(x.dosyaVar ? { dosyaVar: true as const } : {}),
  };
}

const nesne = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null;

/** Telefondaki kayıt bu belgenin ve bu biçimin mi (biçim değişirse `v` artar, eski kayıt okunmaz) */
export function kabukKaydiOku(ham: unknown, tur: OkutmaBelgesiTuru, id: number): KabukKaydi | null {
  if (!nesne(ham) || ham.v !== 1 || ham.tur !== tur || !nesne(ham.belge) || ham.belge.id !== id) return null;
  if (!Number.isInteger(ham.kisi) || typeof ham.sube !== "string" || !ham.sube) return null;
  return ham as unknown as KabukKaydi;
}

/** Kaydın okutma ekranı: sayılanlar bağlantı gelince okunur; belgenin sürümü yok, onu isteyen Bitir ve Tamamla çıkmaz */
export function kayittanEkran(k: KabukKaydi) {
  const s = k.belge.bolumSayimi;
  const belge: SayimEkraniBelgesi = {
    id: k.belge.id,
    durum: k.belge.durum,
    kapsam: "tam",
    kategoriler: [],
    acilis: false,
    okutmayaAcik: true,
    ...(s ? { bolumSayimi: { bolumler: s.bolumler.map((b) => ({ ...b, okutuldu: false })), eklenebilir: s.eklenebilir, yeniden: [] } } : {}),
  };
  const bolumler: EkranBolumleri | undefined = k.bolumler && { bolumler: k.bolumler.bolumler.map((b) => ({ ...b, urun: 0, adet: 0 })), bolumsuz: { urun: 0, adet: 0 }, varsayilanBolum: k.bolumler.varsayilanBolum };
  return { sube: k.sube, kisiId: k.kisi, dil: k.dil, tur: k.tur, okuyucu: k.okuyucu, belge, ...(bolumler ? { bolumler } : {}), ...(k.yer ? { yer: k.yer } : {}), ...(k.dosyaVar ? { dosyaVar: true } : {}), kabuk: true as const };
}
