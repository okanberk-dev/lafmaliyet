/**
 * Mağazanın iç depolarının saf kuralları (docs/MAGAZA-STOK.md › İç depolar ve depo transferi; sözleşme seviyesi 3,
 * docs/MAGAZA-STOK-SOZLESME.md): depo sınırları ve kayıt şeması, ayrılmış ad ("Mağaza" satış alanıdır), kodun yazımı, stok
 * özetinin depo dağılımının okunması, seçilen yerin miktarları ve transferde kaynakta bilinenden fazlası.
 *
 * Yer seçimi: `null` = Mağaza (satış alanı; satır değildir, belgede ve kasada boş yer), sayı = depo kimliği. Özetin `bakiyeler`'i
 * ürünün TOPLAMIdır; Mağaza'nın miktarı toplam − Σ o ürünün depo miktarları.
 *
 * Saf: veritabanına, sunucuya ve Next'e bağlı değil; istemci de içe aktarır. Veri katmanı src/server/perakende/ic-depo.ts bu
 * kurallarla yazar; tests/ic-depo.test.ts sınar. Stok özetinin yer süzgecinin adresi ve Ürün bul'un dağılımı da burada. Hata cümleleri Türkçedir (veri katmanı fırlatır); ekran şubenin dilinde
 * src/lib/perakende/ic-depo-metin.ts'ten yazar.
 */

import { z } from "zod";

import type { BolumPayi } from "./depo-bolumu";
import { magazaHata } from "./hata-metin";
import { denetimKarakteriVar, metinYaz } from "./katalog";
import type { MagazaDagilimi } from "./magaza-bolumleri";

// ---------------------------------------------------------------- Sınırlar

/** Bir mağazada en çok depo (arşivdekiler dahil) */
export const DEPO_EN_COK = 50;
export const DEPO_AD_EN_COK = 60;
export const DEPO_KOD_EN_COK = 20;
export const DEPO_NOT_EN_COK = 500;
/** Depoya verilemeyen adlar (katlanmış karşılaştırma): satış alanının iki dildeki adı */
export const AYRILMIS_DEPO_ADLARI = ["mağaza", "magaza", "shop floor"] as const;
/** Kodun saklanan biçimi (veritabanının denetimiyle aynı) */
export const DEPO_KODU = /^[A-Z0-9][A-Z0-9_-]{0,19}$/;

// ---------------------------------------------------------------- Hata cümleleri (nokta ile bitmez, ham kimlik içermez)

export const DEPO_KAPALI = magazaHata.tr.depo.kapali;
export const DEPO_YOK = magazaHata.tr.depo.yok;
export const DEPO_ARSIVDE = magazaHata.tr.depo.arsivde;
export const DEPO_AD_VAR = magazaHata.tr.depo.adVar;
export const DEPO_KOD_VAR = magazaHata.tr.depo.kodVar;
export const DEPO_AD_AYRILMIS = magazaHata.tr.depo.adAyrilmis;
export const DEPO_COK = magazaHata.tr.depo.cok(DEPO_EN_COK);
export const DEPO_DOLU = magazaHata.tr.depo.dolu;
export const DEPO_ACIK_BELGE = magazaHata.tr.depo.acikBelge;
export const TRANSFER_AYNI_YER = magazaHata.tr.depo.ayniYer;
export const ACILIS_DEPODA = magazaHata.tr.depo.acilisDepoda;
export const DEPO_YETKI_YOK = magazaHata.tr.depo.yetkiYok;
/** Kayıt şemasının cümleleri */
export const DEPO_AD_BOS = magazaHata.tr.depo.adBos;
export const DEPO_AD_UZUN = magazaHata.tr.depo.adUzun(DEPO_AD_EN_COK);
export const DEPO_KOD_GECERSIZ = magazaHata.tr.depo.kodGecersiz(DEPO_KOD_EN_COK);
export const DEPO_NOT_UZUN = magazaHata.tr.belge.alan.not.uzun(DEPO_NOT_EN_COK);
export const DEPO_YAZDIRILAMAZ = magazaHata.tr.depo.yazdirilamaz;

// ---------------------------------------------------------------- Ad ve kod

/** Adın karşılaştırılan hali: Türkçe küçük harf, boşluklar tek */
function katla(ad: string): string {
  return metinYaz(ad).toLocaleLowerCase("tr");
}

/** Ad satış alanının (Mağaza / Shop floor) adı mı */
export function ayrilmisAdMi(ad: string): boolean {
  return (AYRILMIS_DEPO_ADLARI as readonly string[]).includes(katla(ad));
}

/**
 * Adın anahtarı: anahtarı aynı olan iki ad aynı addır. Büyük-küçük harf, boşluk ve I, İ, ı, i farkı sayılmaz. Veritabanının tekil
 * dizini `lower(ad)`'dir ve sonucu veritabanının diline bağlıdır ("KAPI İÇİ" C.UTF-8'de "kapi içi", Türkçe'de "kapı içi" olur);
 * anahtar hiçbir dilde ondan ince değildir (tests/magaza-bolumu-db.test.ts): burada ayrı olan iki ad dizine takılmaz
 */
export function adAnahtari(ad: string): string {
  // Harf harf: bağlama göre küçülen harf (kelime sonundaki Σ) iki yazımda ayrılmasın
  const harf = (h: string) => h.toLowerCase().toUpperCase().toLowerCase();
  return Array.from(metinYaz(ad), harf).join("").normalize("NFC").replaceAll("\u0307", "").normalize("NFC");
}

/** İki depo ya da bölüm adı aynı mı (`adAnahtari`). Sunucu, telefon ve sayım toplama aynı kuralı kullanır */
export function depoAdlariAyni(a: string, b: string): boolean {
  return adAnahtari(a) === adAnahtari(b);
}

/** Listede bu adla olan. Eskiden ayrı açılmış iki ad ("Alti", "Altı") bugün aynı sayılıyorsa tam yazılanı */
export function adiylaBul<T extends { ad: string }>(liste: readonly T[], ad: string): T | undefined {
  const yazilan = metinYaz(ad);
  return liste.find((x) => metinYaz(x.ad) === yazilan) ?? liste.find((x) => depoAdlariAyni(x.ad, ad));
}

/** Kodun saklanan hali: kırpılır, büyük harf; boşsa null (geçerliliğini şema denetler) */
export function depoKoduYaz(ham: string | null | undefined): string | null {
  const k = (ham ?? "").normalize("NFC").trim().toUpperCase();
  return k || null;
}

const kimlik = z.number({ message: DEPO_YOK }).int({ message: DEPO_YOK }).min(1, { message: DEPO_YOK }).max(2_147_483_647, { message: DEPO_YOK });

/** Depo kaydı (yeni depo ya da düzenleme): ad zorunlu, kod ve not isteğe bağlı. Bilinmeyen alan reddedilir */
export const depoKaydetSemasi = z
  .object({
    id: kimlik.optional(),
    ad: z
      .string({ message: DEPO_AD_BOS })
      .transform(metinYaz)
      .pipe(
        z
          .string()
          .min(1, { message: DEPO_AD_BOS })
          .max(DEPO_AD_EN_COK, { message: DEPO_AD_UZUN })
          .refine((v) => !denetimKarakteriVar(v), { message: DEPO_YAZDIRILAMAZ })
          .refine((v) => !ayrilmisAdMi(v), { message: DEPO_AD_AYRILMIS }),
      ),
    kod: z
      .union([z.string({ message: DEPO_KOD_GECERSIZ }), z.null()], { message: DEPO_KOD_GECERSIZ })
      .optional()
      .transform((v) => depoKoduYaz(v))
      .refine((v) => v === null || DEPO_KODU.test(v), { message: DEPO_KOD_GECERSIZ }),
    not: z
      .union([z.string({ message: DEPO_NOT_UZUN }), z.null()], { message: DEPO_NOT_UZUN })
      .optional()
      .transform((v) => metinYaz(v) || null)
      .refine((v) => v === null || v.length <= DEPO_NOT_EN_COK, { message: DEPO_NOT_UZUN })
      .refine((v) => !denetimKarakteriVar(v), { message: DEPO_YAZDIRILAMAZ }),
  }, { message: magazaHata.tr.belge.bilgiGecersiz })
  .strict();
export type DepoKaydiGirdisi = z.input<typeof depoKaydetSemasi>;
export type DepoKaydi = z.output<typeof depoKaydetSemasi>;

// ---------------------------------------------------------------- Yer ve dağılım

/** Yer seçimi: null = Mağaza (satış alanı), sayı = depo kimliği */
export type YerSecimi = number | null;

const pozitifTam = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 2_147_483_647;

/**
 * Özetin `depo_bakiyeleri`'nin okunması (jsonb): yalnız `[pozitif tam, pozitif tam, sonlu sayı]` öğeleri; bozuk öğe atılır.
 * Dizi değilse null (kasa depo dağılımını bildirmedi: bilinmiyor)
 */
export function depoBakiyeleriOku(raw: unknown): [number, number, number][] | null {
  if (!Array.isArray(raw)) return null;
  const out: [number, number, number][] = [];
  for (const x of raw) {
    if (!Array.isArray(x) || x.length !== 3) continue;
    const [d, u, q] = x as unknown[];
    if (pozitifTam(d) && pozitifTam(u) && typeof q === "number" && Number.isFinite(q)) out.push([d, u, q]);
  }
  return out;
}

/**
 * Ürün başına Mağaza'nın ve depoların miktarı: Mağaza = toplam − Σ depolar. Toplamı olmayan ama depo kaydı olan ürünün toplamı
 * 0 sayılır. Depo dağılımı bilinmiyorsa (null) null
 */
export function yerDagilimi(
  bakiyeler: readonly (readonly [number, number])[],
  depoBakiyeleri: readonly (readonly [number, number, number])[] | null,
): Map<number, { magaza: number; depolar: Map<number, number> }> | null {
  if (depoBakiyeleri === null) return null;
  const out = new Map<number, { magaza: number; depolar: Map<number, number> }>();
  for (const [urun, q] of bakiyeler) out.set(urun, { magaza: q, depolar: new Map() });
  for (const [depo, urun, q] of depoBakiyeleri) {
    const x = out.get(urun) ?? { magaza: 0, depolar: new Map<number, number>() };
    x.depolar.set(depo, (x.depolar.get(depo) ?? 0) + q);
    x.magaza -= q;
    out.set(urun, x);
  }
  return out;
}

/**
 * Seçilen yerin `[perakendeId, miktar]` listesi (ürüne göre sıralı): "tumu" → toplamlar (`bakiyeler`); null → Mağaza (toplam −
 * Σ depolar; dağılım bilinmiyorsa toplam); sayı → o depo (yalnız o depoda kaydı olan ürünler; dağılım bilinmiyorsa boş)
 */
export function yerBakiyeleri(
  bakiyeler: readonly (readonly [number, number])[],
  depoBakiyeleri: readonly (readonly [number, number, number])[] | null,
  yer: "tumu" | YerSecimi,
): [number, number][] {
  const sirali = (l: [number, number][]) => l.sort((a, b) => a[0] - b[0]);
  if (yer === "tumu") return sirali(bakiyeler.map(([u, q]) => [u, q]));
  if (yer === null) {
    const d = yerDagilimi(bakiyeler, depoBakiyeleri);
    if (!d) return sirali(bakiyeler.map(([u, q]) => [u, q]));
    return sirali([...d].map(([u, x]) => [u, x.magaza]));
  }
  if (!depoBakiyeleri) return [];
  const m = new Map<number, number>();
  for (const [depo, urun, q] of depoBakiyeleri) if (depo === yer) m.set(urun, (m.get(urun) ?? 0) + q);
  return sirali([...m]);
}

/**
 * Stok özetinin adres sorgusundaki yer (`?yer=`): yok ya da tanınmayan → "tumu" (bütün yerlerin toplamı); "magaza" → null
 * (Mağaza); pozitif tam sayı → depo kimliği (şubenin deposu olduğunu veri katmanı denetler, değilse Tümü)
 */
export function yerSorgusuOku(v: unknown): "tumu" | YerSecimi {
  if (v === "magaza") return null;
  if (typeof v !== "string" || !/^[1-9]\d{0,9}$/.test(v)) return "tumu";
  const n = Number(v);
  return pozitifTam(n) ? n : "tumu";
}

/** Adrese yazılan yer: Tümü yazılmaz (null), Mağaza "magaza", depo kimliği */
export function yerSorgusu(yer: "tumu" | YerSecimi): string | null {
  return yer === "tumu" ? null : yer === null ? "magaza" : String(yer);
}

/**
 * Ürünün yerlere dağılımı (Ürün bul): Mağaza (her zaman) ve kaydı olan depolar (miktarı ya da bölümlerinden biri sıfırdan farklı). `bolumler`
 * deponun bölümlerinde stoğu varken: payların toplamı `miktar`
 */
export interface UrunDagilimi {
  magaza: number;
  /** Mağaza'nın etkin bölümü varken: bölümlerin son sayımı ve kasayla farkı */
  magazaBolumleri?: MagazaDagilimi;
  /** `arsiv`: yalnız bölümlerinde stoğu olan arşivdeki depoda (taşıma bağlantısı Bölümsüz'den başlamaz) */
  depolar: { id: number; ad: string; miktar: number; bolumler?: BolumPayi[]; arsiv?: true }[];
}

/**
 * Bir ürünün yerlere dağılımı: Mağaza = toplam − Σ depolar; depolar verilen listenin sırasıyla (listede olmayan depo sayılmaz).
 * Dağılım bilinmiyorsa (null) ya da şubenin deposu yoksa null: ekran yalnız toplamı yazar. Hiçbir depoda sıfırdan farklı kaydı
 * olmayan ürünün hepsi Mağaza'dadır.
 * `bolumPaylari` deponun miktarının bölümlere dağılımı (bölümlerde stok yoksa boş): deponun miktarı sıfırken bölümlerde stok
 * görünüyorsa depo yine listelenir. `magazaBolumleri` verilirse Mağaza'nın miktarını bölümlere ayırır; şubenin deposu olmasa da döner
 */
export function urunDagilimi(
  urunId: number,
  toplam: number,
  depoBakiyeleri: readonly (readonly [number, number, number])[] | null,
  depolar: readonly { id: number; ad: string; arsiv?: boolean }[],
  bolumPaylari?: (depoId: number, miktar: number) => BolumPayi[],
  magazaBolumleri?: (miktar: number) => MagazaDagilimi | null,
): UrunDagilimi | null {
  if (!magazaBolumleri && (!depoBakiyeleri || !depolar.length)) return null;
  const miktar = new Map<number, number>();
  for (const [depo, urun, q] of depoBakiyeleri ?? []) if (urun === urunId) miktar.set(depo, (miktar.get(depo) ?? 0) + q);
  const out: UrunDagilimi["depolar"] = [];
  for (const d of depolar) {
    const q = miktar.get(d.id) ?? 0;
    const bolumler = bolumPaylari?.(d.id, q) ?? [];
    if (q !== 0 || bolumler.length) out.push({ id: d.id, ad: d.ad, miktar: q, ...(bolumler.length ? { bolumler, ...(d.arsiv ? { arsiv: true as const } : {}) } : {}) });
  }
  const magaza = out.reduce((m, d) => m - d.miktar, toplam);
  const bolumlu = magazaBolumleri?.(magaza);
  return bolumlu || (depoBakiyeleri && depolar.length) ? { magaza, depolar: out, ...(bolumlu ? { magazaBolumleri: bolumlu } : {}) } : null;
}

/**
 * Transferde kaynakta bilinenden fazlası (yalnız yetkilinin Tamamla penceresine girer; transferi engellemez): belgedeki net
 * adedi (> 0) kaynağın bilinen miktarından büyük olan ürünler, belgedeki sırayla. `bilinen` eksi de olabilir
 */
export function kaynakFazlalari(
  satirlar: readonly { urunId: number; ad: string; adet: number }[],
  kaynakMiktari: (urunId: number) => number,
): { ad: string; aktarilan: number; bilinen: number }[] {
  const out: { ad: string; aktarilan: number; bilinen: number }[] = [];
  for (const s of satirlar) {
    if (!(s.adet > 0)) continue;
    const bilinen = kaynakMiktari(s.urunId);
    if (s.adet > bilinen) out.push({ ad: s.ad, aktarilan: s.adet, bilinen });
  }
  return out;
}
