/**
 * Ürünün son bilinen yeri, saf kural (docs/PERAKENDE-KATALOG.md §9 › Son bilinen yer): uygulanmış sayımların raf notundan ve
 * bölümünden, bir de sonradan yazılan kayıtlardan (düzeltme, transferde taşınan not, bölümler arası taşıma) ürünün hangi rafta
 * olduğu. Okuma src/server/perakende/raf-yeri.ts'te, yazma raf-kaydi.ts'te; Ürün bul'un kartı ve kasaya giden menü kalemi aynı
 * kuralı kullanır.
 *
 * - Yer: sayımın deposu (null: Mağaza). Her yerde en son söz geçer (sayım ya da kayıt; aynı anda söylendiyse kayıt); bir yerin
 *   sözü öbürünü değiştirmez. Boş kayıt "yeri bilinmiyor" demektir: yer yazılmaz, daha eski not geri gelmez.
 * - Bir sayımda birden çok raf varsa hepsi yazılır, ada göre: miktara göre sıra stoğu ele verirdi.
 * - Miktar bu dosyaya hiç girmez; yanıtta ve kasanın metninde yalnız adlar ve sayımın günü vardır.
 *
 * Saf: DOM'a, Next'e ve veritabanına bağlı değil.
 */

import { bolumleriSirala } from "./depo-bolumu";
import { bolumAnahtari } from "./sayim-onay";
import type { StokGorunumu } from "./urun-ekrani";

/** Kartta bir yerin en çok bu kadar rafı yazılır, gerisi "+2" */
export const RAF_KARTTA_EN_COK = 3;
/** Kasaya giden metnin sınırı (menü kaleminin `raf` alanı) */
export const KASA_RAF_EN_COK = 120;
/** Kayıtta bir yerin en çok bu kadar rafı durur */
export const RAF_EN_COK = 10;

/** Yeri yazan dört iş: Ürün bul'da düzeltme, transferden sonra taşınan not, sayımın toplu düzeltilen notu, bölümler arası taşıma */
export const RAF_KAYNAKLARI = ["elle", "transfer", "toplu", "bolum"] as const;
export type RafKaynagi = (typeof RAF_KAYNAKLARI)[number];

/** Bir sayımda bir ürünün okutulduğu raf ya da bölüm */
export interface RafKaydi {
  urunId: number;
  /** Sayılan yer; null: Mağaza */
  depoId: number | null;
  /** Deponun bugünkü adı (Mağaza'da null) */
  depoAdi: string | null;
  belgeId: number;
  /** Raf notu; bölümle okutulduysa bölümün bugünkü adı */
  raf: string | null;
  /** Bölüm arşivde: yazılmaz, ama sayımın sözü yine en sondur */
  arsiv: boolean;
  /** Bu rafta son okutma (ms) */
  an: number;
}

/** Sonradan yazılan söz (yazan src/server/perakende/raf-kaydi.ts): ürünün bir yerdeki raflarının tamamı */
export interface RafSozu {
  id: number;
  urunId: number;
  depoId: number | null;
  depoAdi: string | null;
  kaynak: RafKaynagi;
  /** Notların geldiği transfer ya da sayım */
  belgeId: number | null;
  /** Boş: yeri bilinmiyor */
  raflar: readonly string[];
  /** Sözün tarihi (ms) */
  an: number;
}

/** Bir raf ve en son söylendiği an (ms) */
export interface SonRaf {
  ad: string;
  an: number;
}

/** Bir yerde geçerli olan söz; `raflar` boşsa yer yazılmaz */
export interface RafDurumu {
  depoId: number | null;
  depoAdi: string | null;
  kaynak: "sayim" | RafKaynagi;
  /** Sayımın, taşınan notun ya da düzeltilen notun belgesi */
  belgeId: number | null;
  raflar: SonRaf[];
  an: number;
}

/** Ürünün bir yerdeki rafları */
export interface RafYeri {
  /** null: Mağaza; ekranda yer adı yazılmaz (iç depo açılmadan sayılan ürün arka odada da olabilir) */
  depoId: number | null;
  depoAdi: string | null;
  raflar: string[];
  /** Sayımda ürünün son notlu okutması (ISO) */
  an: string;
}

/** Harfle sayının arasındaki boşluk, nokta ve tire */
const HARF_SAYI_ARASI = /(?<=\p{L})[\s.\p{Pd}]+(?=\d)|(?<=\d)[\s.\p{Pd}]+(?=\p{L})/gu;

/**
 * Rafın karşılaştırılan hali: bölüm etiketinin anahtarı (`bolumAnahtari`), ayrıca harfle sayının arasındaki boşluk, nokta ve
 * tire yok sayılır (R1 = "r 1" = R-1). "Raf 1" ile "R1" ayrı kalır. `bolumAnahtari`'nın kendisi değişmez: "iki kez sayılmış
 * olabilir" denetimi onu kullanır
 */
export function rafAnahtari(raf: string | null | undefined): string | null {
  return bolumAnahtari(raf)?.replace(HARF_SAYI_ARASI, "") ?? null;
}

const oncekiMi = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Rafın yazılan hali: kenardaki ve art arda boşluklar atılır */
export const rafYaz = (raf: string): string => raf.replace(/\s+/g, " ").trim();

/** Aynı rafın yazımlarından en son yazılanı (eşitse ada göre öndeki); boşlar atılır */
function tekle(l: readonly SonRaf[]): SonRaf[] {
  const m = new Map<string, SonRaf>();
  for (const x of l) {
    const anahtar = rafAnahtari(x.ad);
    if (anahtar === null) continue;
    const ad = rafYaz(x.ad);
    const eski = m.get(anahtar);
    if (!eski || x.an > eski.an || (x.an === eski.an && ad < eski.ad)) m.set(anahtar, { ad, an: x.an });
  }
  return [...m.values()];
}

/** Yazımları birleşmiş raflar ada göre (R2, R10'dan önce). Sonuç girdinin sırasına bağlı değildir */
function raflariTopla(l: readonly SonRaf[], dil: string | null | undefined): SonRaf[] {
  const raflar = tekle(l).sort((a, b) => oncekiMi(a.ad, b.ad));
  return bolumleriSirala(raflar.map((x, id) => ({ id, ad: x.ad, x })), dil).map((y) => y.x);
}

/** En yeni `RAF_EN_COK` raf (aynı anda söylenenler ada göre) ve düşenlerin sayısı */
export function raflariSinirla(l: readonly SonRaf[]): { raflar: string[]; dusen: number } {
  const raflar = tekle(l).sort((a, b) => b.an - a.an || oncekiMi(a.ad, b.ad));
  return { raflar: raflar.slice(0, RAF_EN_COK).map((x) => x.ad), dusen: Math.max(0, raflar.length - RAF_EN_COK) };
}

/**
 * Bölüm sayımı sürerken taşınan ürünün yeni sözü: yalnız taşımanın iki bölümünün adı değişir (`dolu`: taşımadan sonra orada malı var).
 * Öteki adlar olduğu gibi kalır: sayılan bölümü eklemek ya da çıkarmak sayana orada kayıt olup olmadığını söylerdi
 */
export function sayimdaTasimaSozu(soz: readonly SonRaf[], iki: readonly { ad: string; dolu: boolean }[]): string[] {
  const degisen = new Set(iki.map((x) => rafAnahtari(x.ad)));
  return raflariSinirla([...soz.flatMap((x) => (degisen.has(rafAnahtari(x.ad)) ? [] : [{ ad: x.ad, an: 0 }])), ...iki.flatMap((x) => (x.dolu ? [{ ad: x.ad, an: 1 }] : []))]).raflar;
}

/**
 * Ürün başına ve yerde geçerli olan söz: sayımlar ve kayıtlar arasında tarihi en yeni olan (sayımınki son notlu okutması). Aynı anda
 * kayıt sayımı geçer, sonra kimliği büyük olan. Rafı kalmayan söz de sonuçtadır (boş liste). Önce Mağaza, sonra depolar ada göre
 */
export function rafDurumlari(kayitlar: readonly RafKaydi[], sozler: readonly RafSozu[], dil: string | null | undefined): Map<number, RafDurumu[]> {
  type Aday = Omit<RafDurumu, "raflar"> & { id: number; raflar: SonRaf[] };
  const sayimlar = new Map<string, Aday & { urunId: number }>();
  for (const x of kayitlar) {
    const k = `${x.urunId}:${x.depoId ?? ""}:${x.belgeId}`;
    const s = sayimlar.get(k) ?? { urunId: x.urunId, depoId: x.depoId, depoAdi: x.depoAdi, kaynak: "sayim" as const, belgeId: x.belgeId, id: x.belgeId, raflar: [], an: x.an };
    s.an = Math.max(s.an, x.an);
    if (!x.arsiv && x.raf !== null) s.raflar.push({ ad: x.raf, an: x.an });
    sayimlar.set(k, s);
  }
  const kayitMi = (x: Aday) => Number(x.kaynak !== "sayim");
  const yeni = (a: Aday, b: Aday) => (b.an - a.an || kayitMi(b) - kayitMi(a) || b.id - a.id) > 0;
  const urunler = new Map<number, Map<number | null, Aday>>();
  const ekle = (urunId: number, y: Aday) => {
    const yerler = urunler.get(urunId) ?? new Map<number | null, Aday>();
    const eski = yerler.get(y.depoId);
    if (!eski || yeni(eski, y)) yerler.set(y.depoId, y);
    urunler.set(urunId, yerler);
  };
  for (const { urunId, ...s } of sayimlar.values()) ekle(urunId, s);
  for (const { urunId, raflar, ...s } of sozler) ekle(urunId, { ...s, raflar: raflar.map((ad) => ({ ad, an: s.an })) });
  const out = new Map<number, RafDurumu[]>();
  for (const [urunId, yerler] of urunler) {
    const l = [...yerler.values()].map(({ depoId, depoAdi, kaynak, belgeId, raflar, an }): RafDurumu => ({ depoId, depoAdi: depoId === null ? null : depoAdi, kaynak, belgeId, raflar: raflariTopla(raflar, dil), an }));
    const magaza = l.filter((y) => y.depoId === null);
    const depolar = bolumleriSirala(l.filter((y) => y.depoId !== null).map((y) => ({ id: y.depoId!, ad: y.depoAdi ?? "", y })), dil).map((x) => x.y);
    out.set(urunId, [...magaza, ...depolar]);
  }
  return out;
}

/** Ürün başına son bilinen yerler (`rafDurumlari`): yazılacak rafı kalmayan yer ve ürün sonuçta yoktur; yerine daha eski not dönmez */
export function rafYeriSec(kayitlar: readonly RafKaydi[], dil: string | null | undefined, sozler: readonly RafSozu[] = []): Map<number, RafYeri[]> {
  const out = new Map<number, RafYeri[]>();
  for (const [urunId, yerler] of rafDurumlari(kayitlar, sozler, dil)) {
    const l = yerler.filter((y) => y.raflar.length).map((y): RafYeri => ({ depoId: y.depoId, depoAdi: y.depoAdi, raflar: y.raflar.map((x) => x.ad), an: new Date(y.an).toISOString() }));
    if (l.length) out.set(urunId, l);
  }
  return out;
}

/** İki listede aynı raflar aynı yazımla mı (sıraya bakılmaz) */
export function raflarAyni(a: readonly string[], b: readonly string[]): boolean {
  const x = new Set(a);
  return a.length === b.length && b.every((ad) => x.has(ad));
}

/**
 * Transferden sonra taşınan notla hedefin yeni sözü: hedefin bilinen raflarına taşınanlar eklenir (ikinci transfer ikinci rafı ekler,
 * ilkinin yerine geçmez), tarihi ikisinin yenisi. Hedefte transferden sonra bir söz söylendiyse (`sonra`) o kalır; değişen yoksa null
 */
export function tasinanSoz(not: Pick<RafDurumu, "raflar" | "an">, hedef: Pick<RafDurumu, "raflar" | "an"> | undefined, sonra: boolean): { raflar: string[]; dusen: number; an: number } | null {
  if (sonra) return null;
  const { raflar, dusen } = raflariSinirla([...(hedef?.raflar ?? []), ...not.raflar]);
  const an = Math.max(not.an, hedef?.an ?? not.an);
  return hedef && hedef.an === an && raflarAyni(hedef.raflar.map((x) => x.ad), raflar) ? null : { raflar, dusen, an };
}

/**
 * Karttaki yerler: stoğun dağılımında yerin adlı bir bölümü zaten yazıyorsa o yerin rafı tekrarlanmaz (bugünkü bölüm daha
 * doğrudur). Yalnız Bölümsüz yazıyorsa, stok gizliyse ya da deneme stoğuysa (bölümlere ayrılmaz) yer kalır
 */
export function kartYerleri(yerler: readonly RafYeri[] | undefined, stok: StokGorunumu): RafYeri[] {
  const adli = adliBolumluler(stok);
  return (yerler ?? []).filter((y) => !adli.has(y.depoId));
}

/** Stoğun dağılımında adlı bir bölümü yazan yerler (null: Mağaza) */
function adliBolumluler(stok: StokGorunumu): Set<number | null> {
  const d = stok.durum === "adet" ? stok.dagilim : undefined;
  return new Set([...(d?.magazaBolumleri?.bolumler.length ? [null] : []), ...(d?.depolar ?? []).filter((x) => x.bolumler?.some((b) => b.id !== null)).map((x) => x.id)]);
}

/**
 * "Yer yaz"da seçilecek yerler: kartta yeri yazmayan Mağaza ve depolar, önce Mağaza. Adlı bölümü yazan yer listede yoktur: depodaki
 * bölümler arası taşımayla, Mağaza'daki sayımla değişir
 */
export function yazilacakYerler(yerler: readonly RafYeri[] | undefined, stok: StokGorunumu, depolar: readonly { id: number; ad: string }[]): { depoId: number | null; depoAdi: string | null }[] {
  const yazili = new Set((yerler ?? []).map((y) => y.depoId));
  const adli = adliBolumluler(stok);
  return [{ depoId: null, depoAdi: null }, ...depolar.map((d) => ({ depoId: d.id, depoAdi: d.ad }))].filter((y) => !yazili.has(y.depoId) && !adli.has(y.depoId));
}

/** Bir yerin kartta yazılan rafları ve yazılmayanların sayısı */
export function kartRaflari(raflar: readonly string[]): { gorunen: string[]; fazla: number } {
  return { gorunen: raflar.slice(0, RAF_KARTTA_EN_COK), fazla: Math.max(0, raflar.length - RAF_KARTTA_EN_COK) };
}

/** Yerin günü, şubenin saat diliminde: "24 Ara"; bu yılın değilse yılıyla (yerin süresi dolmaz, eskisi yeni sanılmasın) */
export function rafTarihi(iso: string, yerel: string, saatDilimi: string, simdi: Date = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const yil = (x: Date) => x.toLocaleDateString("en", { year: "numeric", timeZone: saatDilimi });
  return d.toLocaleDateString(yerel, { day: "numeric", month: "short", ...(yil(d) === yil(simdi) ? {} : { year: "numeric" }), timeZone: saatDilimi });
}

/** En çok `n` harf; yarım kalan vekil karakter atılır */
function kes(s: string, n: number): string {
  return s.slice(0, Math.max(0, n)).replace(/[\ud800-\udbff]$/, "").trimEnd();
}

const KISALTMA = "…";

/**
 * Kasaya giden metin: "Raf 3 · Arka depo: R1, R4". Yalnız adlar: miktar, tarih ve çevrilen söz yok. 120 harfe sığmazsa son yerin
 * sonundan raflar, rafı kalmayan yer ve öyle sürer, sona "…" eklenir; ilk yerin ilk rafı hep kalır, onunla da sığmıyorsa deponun
 * adı kısalır. Yer yoksa null
 */
export function kasaRafMetni(yerler: readonly Pick<RafYeri, "depoAdi" | "raflar">[]): string | null {
  const l = yerler.filter((y) => y.raflar.length).map((y) => ({ depoAdi: y.depoAdi, raflar: [...y.raflar] }));
  if (!l.length) return null;
  const yaz = () => l.map((y) => `${y.depoAdi === null ? "" : `${y.depoAdi}: `}${y.raflar.join(", ")}`).join(" · ");
  let metin = yaz();
  if (metin.length <= KASA_RAF_EN_COK) return metin;
  const son = ` ${KISALTMA}`;
  while (l.length > 1 || l[0].raflar.length > 1) {
    const y = l[l.length - 1];
    y.raflar.pop();
    if (!y.raflar.length) l.pop();
    metin = yaz() + son;
    if (metin.length <= KASA_RAF_EN_COK) return metin;
  }
  const { depoAdi, raflar } = l[0];
  // Tek raf kaldı ve deponun adıyla sığmıyor: "…" adın sonundadır
  const ad = depoAdi === null ? "" : kes(depoAdi, KASA_RAF_EN_COK - raflar[0].length - KISALTMA.length - 2);
  return ad ? `${ad}${KISALTMA}: ${raflar[0]}` : raflar[0].length <= KASA_RAF_EN_COK ? raflar[0] : `${kes(raflar[0], KASA_RAF_EN_COK - 1)}${KISALTMA}`;
}
