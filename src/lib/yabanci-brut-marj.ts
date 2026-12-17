/**
 * Yabancı para birimli mağazanın brüt marjı (PN12, K-12a, 17 Aralık 2026; docs/PARA-BICIMI.md › PN12): mağazanın kendi
 * perakende kataloğunun alış fiyatıyla. Genel bakış'ın kartı ve Gelir-gider'in tablosu bunu çağırır; ürünlerin alış fiyatı ve
 * KDV oranı src/server/perakende/brut-marj.ts'ten (yalnız alış maliyetini gören rol). Notların cümlesi
 * src/lib/yabanci-rapor.ts `YABANCI_BRUT_YERI`. Para dönüşümü yok; Türkiye şubeleri ve "Tümü" bu dosyaya inmez.
 *
 * Saf: veritabanına ve Next'e bağlı değil.
 */

import type { SalesLine } from "./calc/types";
import { pct } from "./format";
import { kurus, sumKurus } from "./money";
import { ALT_BIRIM } from "./perakende/katalog";
import { maliyetGirilmis, maliyetTutari } from "./perakende/maliyet-tutari";

/** Brüt marjın adı (PN12): Genel bakış'ın kartında ve Gelir-gider'in tablosunda aynı */
export const YABANCI_BRUT_ETIKETI = "Brüt kâr (alış fiyatıyla)";

/**
 * Brüt marjın nasıl bulunduğu (kartın ve tablonun alt yazısı). `iadeli`: ayda (ya da yılda) önceki günlerin fişinden iade var
 * (PN05): iadeler satış satırlarında olmadığı için brüt marja girmez, cümle yalnız o zaman
 */
export function yabanciBrutNotu(iadeli = false): string {
  return `KDV hariç satış − alış fiyatı × satılan adet, yalnız alış fiyatı bilinen satırlarla. Alış fiyatı girilmemiş, kataloğa bağlanmamış ya da vergi kodu tanınmayan satırlar maliyeti bilinmeyen satış olarak ayrı sayılır; brüt kâra maliyetsiz girmez. Alış fiyatı ürünün bugünkü fiyatıdır.${
    iadeli ? " Önceki günlerin fişinden yapılan iadeler satış satırlarında olmadığı için brüt marja girmez." : ""
  }`;
}

/** Brüt marjın ürün bilgisi (src/server/perakende/brut-marj.ts) */
export interface BrutMarjUrunu {
  /** Alış maliyeti, alt birimde (ALT_BIRIM); boş: girilmemiş */
  alis: number | null;
  /** Ürünün geçerli KDV oranı (0,16): kendi vergi kodu, yoksa mağazanın ve ülkenin varsayılanı; kod tabloda yoksa null */
  kdv: number | null;
}

/** Yabancı şubenin bir ayının brüt marjı (`yabanciBrutMarj`) */
export interface YabanciBrutMarj {
  /** Ayın bütün satış satırlarının cirosu, KDV dahil */
  ciro: number;
  /** Maliyeti bilinen satış: cirosu (KDV dahil), KDV hariç cirosu, alış maliyeti (alış fiyatı × adet) ve adedi */
  bilinen: { ciro: number; net: number; maliyet: number; adet: number };
  /** Brüt kâr: bilinen.net − bilinen.maliyet; maliyeti bilinen satış yoksa null */
  brut: number | null;
  /** Brüt marj: brüt kâr ÷ bilinen.net; bilinen KDV hariç ciro 0 ise null */
  marj: number | null;
  /**
   * Maliyeti bilinmeyen satış: cirosu (KDV dahil), satır (POS adı) sayısı ve cirodaki payı (ciro 0 ise null). Kataloğa
   * bağlanmamış gün, alış fiyatı girilmemiş ürün, vergi kodu tabloda olmayan ürün ve hizmet satırı buradadır
   */
  bilinmeyen: { ciro: number; kalem: number; pay: number | null };
}

/**
 * Yabancı para birimli mağazanın ayının brüt marjı (PN12, K-12a; docs/PARA-BICIMI.md › PN12). Satırlar motorun ayın satış
 * satırlarıdır (Satışlar ve aylık modelle aynı satırlar: kasa raporunu bekleyen günler ve bölünmüş dönem dışarıda); her
 * satırın katalog ürününe bağlı parçaları (`perakendeBaglari`, KP-20b'nin bağı) ürünün alış fiyatıyla maliyetlenir:
 * maliyet = alış fiyatı × satılan adet (src/lib/perakende/maliyet-tutari.ts kuralı: alt birimde satırda yuvarlanır), KDV
 * hariç ciro = parçanın cirosu ÷ (1 + ürünün KDV oranı). Brüt kâr = Σ KDV hariç ciro − Σ maliyet, yalnız maliyeti bilinen
 * parçalarla.
 *
 * Maliyeti bilinmeyen satış ayrı sayılır ve brüt kâra MALİYETSİZ GİRMEZ (marjı şişirmesin): satırın bağsız kalanı (kimliksiz,
 * reddedilen kimlik, katalog bağı düşmüş gün; ModPOS listesi satırı; hizmet), alış fiyatı girilmemiş ürün (0 girilmiş
 * fiyat bilinen sayılır, maliyet-tutari.ts) ve vergi kodu ülkenin tablosunda olmayan ürün (KDV hariç ciro bulunamaz).
 * Tutarlar tamsayı kuruşta toplanır; para dönüşümü yok (şubenin para birimi). Alış fiyatı ürünün bugünkü fiyatıdır (katalog
 * fiyat geçmişi tutmaz)
 */
export function yabanciBrutMarj(lines: readonly Pick<SalesLine, "qty" | "revenue" | "perakendeBaglari">[], urunler: ReadonlyMap<number, BrutMarjUrunu>): YabanciBrutMarj {
  const ciro: number[] = [];
  const bilinenCiro: number[] = [];
  const netler: number[] = [];
  const maliyetler: number[] = [];
  const bilinmeyen: number[] = [];
  let adet = 0;
  let kalem = 0;
  for (const l of lines) {
    ciro.push(l.revenue);
    let kalanAdet = l.qty;
    let kalanCiro = l.revenue;
    let eksik = false;
    for (const b of l.perakendeBaglari ?? []) {
      kalanAdet -= b.qty;
      kalanCiro -= b.revenue;
      const u = urunler.get(b.id);
      if (u && maliyetGirilmis(u.alis) && u.kdv !== null) {
        bilinenCiro.push(b.revenue);
        netler.push(b.revenue / (1 + u.kdv));
        maliyetler.push(maliyetTutari(b.qty, u.alis) / ALT_BIRIM);
        adet += b.qty;
      } else {
        bilinmeyen.push(b.revenue);
        eksik = true;
      }
    }
    // Satırın bağsız kalanı (bütün satır, bağı yoksa); kuruş artığı ve sıfır adet kalan sayılmaz
    kalanCiro = kurus(kalanCiro);
    if (kalanCiro !== 0 || Math.abs(kalanAdet) > 1e-9) {
      bilinmeyen.push(kalanCiro);
      eksik = true;
    }
    if (eksik) kalem++;
  }
  const toplam = sumKurus(ciro);
  const net = sumKurus(netler);
  const maliyet = sumKurus(maliyetler);
  const bilinenVar = netler.length > 0;
  const brut = bilinenVar ? sumKurus([net, -maliyet]) : null;
  const bilinmeyenCiro = sumKurus(bilinmeyen);
  return {
    ciro: toplam,
    bilinen: { ciro: sumKurus(bilinenCiro), net, maliyet, adet },
    brut,
    marj: brut !== null && net !== 0 ? brut / net : null,
    bilinmeyen: { ciro: bilinmeyenCiro, kalem, pay: toplam !== 0 ? bilinmeyenCiro / toplam : null },
  };
}

/** Ayların brüt marjlarının toplamı (Gelir-gider'in yıl sütunu): tutarlar toplanır, marj ve pay toplamlardan yeniden */
export function yabanciBrutMarjToplami(aylar: readonly YabanciBrutMarj[]): YabanciBrutMarj {
  const ciro = sumKurus(aylar.map((a) => a.ciro));
  const net = sumKurus(aylar.map((a) => a.bilinen.net));
  const maliyet = sumKurus(aylar.map((a) => a.bilinen.maliyet));
  const bilinenVar = aylar.some((a) => a.brut !== null);
  const brut = bilinenVar ? sumKurus([net, -maliyet]) : null;
  const bilinmeyenCiro = sumKurus(aylar.map((a) => a.bilinmeyen.ciro));
  return {
    ciro,
    bilinen: { ciro: sumKurus(aylar.map((a) => a.bilinen.ciro)), net, maliyet, adet: aylar.reduce((s, a) => s + a.bilinen.adet, 0) },
    brut,
    marj: brut !== null && net !== 0 ? brut / net : null,
    bilinmeyen: { ciro: bilinmeyenCiro, kalem: aylar.reduce((s, a) => s + a.bilinmeyen.kalem, 0), pay: ciro !== 0 ? bilinmeyenCiro / ciro : null },
  };
}

/**
 * Maliyeti bilinmeyen satışın tek satırlık metni (kartın ve tablonun alt yazısı): "Maliyeti bilinmeyen satış 12.000 KES
 * (KDV dahil, cirodaki payı %8,0; 3 kalem)"; bilinmeyen yoksa "Bütün satışların alış fiyatı bilinir". `tl` şubenin para
 * biçimi
 */
export function bilinmeyenMaliyetMetni(m: Pick<YabanciBrutMarj, "bilinmeyen">, tl: (v: number) => string): string {
  const b = m.bilinmeyen;
  if (b.ciro === 0 && b.kalem === 0) return "Bütün satışların alış fiyatı bilinir.";
  return `Maliyeti bilinmeyen satış ${tl(b.ciro)} (KDV dahil${b.pay !== null ? `, cirodaki payı ${pct(b.pay)}` : ""}; ${b.kalem} kalem).`;
}
