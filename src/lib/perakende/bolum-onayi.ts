/**
 * Bölüm sayımının onayı (docs/MAGAZA-STOK.md › Bölüm sayımı › Onay): yanıtlar satırlara nasıl dağılır, onayı ne durdurur, hangi
 * noktaya bakıldığı işaretlenir. Onay ekranı da sunucunun onayı da bu kurallardan okur; satırın hesabı ./bolum-sayimi.ts'te.
 *
 * Saf: veritabanına, sunucuya ve Next'e bağlı değil; istemci de içe aktarır.
 */

import { bolumSonucu, type BolumHesabi, type BolumSonucu, type BulunamayanCevabi, type HesapCevabi, type KalanCevabi } from "./bolum-sayimi";
import { gerekenIsaretler, onayBulgulari, type OnayBulgulari, type OnayVerisi } from "./onay-noktalari";
import type { OnaySatiri } from "./sayim-onay";

/** Onaylayanın yanıtları: bulunamayan mal (bütün ürünler ve ürün başına), Bölümsüz'de kalan */
export interface BolumOnayCevaplari {
  bulunamayan?: BulunamayanCevabi | null;
  urunler?: readonly (readonly [urunId: number, cevap: BulunamayanCevabi])[] | null;
  kalan?: KalanCevabi | null;
}

export interface OnaylanacakSatir {
  urunId: number;
  hesap: BolumHesabi;
  /** Sayılan bölümlerde okutulan toplam */
  sayilan: number;
  /** Sayımdan çıkarıldı (`karar` ret) */
  cikarildi: boolean;
  kasadaYok: boolean;
}

export interface HesaplananSatir {
  urunId: number;
  cevap: HesapCevabi;
  /** Hesaba girmeyen satırda null: sayımdan çıkarılan, kasada olmayan, kasanın yanıtlamadığı, hesap dışı ürün */
  sonuc: BolumSonucu | null;
  /** Okutulup hesap dışı kalan adet: stoğa girmez. Kasada olmayan ürününki `kasada_yok` noktasında söylenir */
  girmeyen: number;
  /** Satırın onaydaki hali: giden satırda deponun gerçek farkı; gitmeyen "sayılmadı"dır (hiçbir şeyi değişmez) */
  onay: OnaySatiri & { urunId: number };
}

/** Satırların onaylayanın yanıtlarıyla sonucu. `tamami`: deponun etkin bölümlerinin hepsi sayıldı (`kalan` yalnız o zaman geçer) */
export function onayiHesapla(satirlar: readonly OnaylanacakSatir[], g: BolumOnayCevaplari, tamami: boolean): HesaplananSatir[] {
  const tek = new Map(g.urunler ?? []);
  return satirlar.map((x) => {
    const cevap: HesapCevabi = { bulunamayan: tek.get(x.urunId) ?? g.bulunamayan ?? null, kalan: tamami ? (g.kalan ?? null) : null };
    const girer = !x.cikarildi && !x.kasadaYok && !x.hesap.disarida && x.hesap.beklenen !== null;
    const sonuc = girer ? bolumSonucu(x.hesap, cevap) : null;
    const gider = sonuc?.gonderilir === true;
    // Kasanın yanıtlamadığı okutulan satır onayda ayrıca söylenir (`hesapsiz`, `kasada_yok`)
    const kasasiz = !sonuc && !x.cikarildi && !x.hesap.disarida;
    return {
      urunId: x.urunId,
      cevap,
      sonuc,
      girmeyen: x.hesap.disarida && !x.cikarildi && !x.kasadaYok ? Math.max(0, x.sayilan) : 0,
      onay: { urunId: x.urunId, sayilmadi: !gider && !kasasiz, kasadaYok: x.kasadaYok, karar: x.cikarildi ? "ret" : null, fark: gider ? sonuc.fark : null, beklenen: gider ? x.sayilan - sonuc.fark : null },
    };
  });
}

/** Onayı durduran yanıt: baştan sayılacak ya da yanıtsız ürün sayısı, Bölümsüz'de kalanın seçimi. Yoksa null */
export function onayEngeli(l: readonly HesaplananSatir[], g: BolumOnayCevaplari, tamami: boolean): { ne: "yeniden" | "bulunamayan" | "kalan"; urun: number } | null {
  const say = (durum: BolumSonucu["durum"]) => l.filter((x) => x.sonuc?.durum === durum).length;
  const yeniden = say("yeniden");
  if (yeniden) return { ne: "yeniden", urun: yeniden };
  const yanit = say("yanit");
  if (yanit) return { ne: "bulunamayan", urun: yanit };
  const kalan = tamami && !g.kalan ? l.filter((x) => x.sonuc?.eksikSorulur).length : 0;
  return kalan ? { ne: "kalan", urun: kalan } : null;
}

/** Onaydan önce bakılacaklar ve işaretleri: her sayımın noktaları, "başka bölümde de kayıtlı" ve hesaba girmeyen okutma */
export function bolumOnayBulgulari(l: readonly HesaplananSatir[], v: Omit<OnayVerisi, "satirlar">): { bulgular: OnayBulgulari; isaretler: string[] } {
  const bulgular = onayBulgulari({ ...v, satirlar: l.map((x) => x.onay) });
  return { bulgular, isaretler: isaretlerOf(l, bulgular) };
}

/**
 * İşaret, bakılan ürünlere ve adetlerine bağlıdır ("azalan:2:15:k3f9…"): onaylayan yanıtını değiştirince aynı sayıda ve adette
 * başka ürün azalabilir, eski işaret ona geçmez. Öbür noktalar yanıtla değişmez, her sayımınki gibidir (`noktaIsareti`)
 */
function urunIsareti(ad: string, l: readonly (readonly [urunId: number, adet: number])[]): string | null {
  if (!l.length) return null;
  const metin = [...l]
    .sort((a, b) => a[0] - b[0])
    .map((x) => x.join("="))
    .join(",");
  // FNV-1a: güvenlik değil, ürün listesinin kısa adı
  let h = 0x811c9dc5;
  for (let i = 0; i < metin.length; i++) h = Math.imul(h ^ metin.charCodeAt(i), 0x01000193) >>> 0;
  return [ad, l.length, l.reduce((n, [, adet]) => n + adet, 0), h.toString(36)].join(":");
}

export function isaretlerOf(l: readonly HesaplananSatir[], b: Pick<OnayBulgulari, "noktalar" | "azalanlar">): string[] {
  const azalanlar = new Set(b.azalanlar);
  const azalan = urunIsareti("azalan", l.flatMap((x) => (azalanlar.has(x.urunId) ? [[x.urunId, 0 - (x.onay.fark ?? 0)] as const] : [])));
  return [
    ...gerekenIsaretler(b.noktalar, "degistirme").flatMap((x) => (x.startsWith("azalan:") ? (azalan ?? []) : x)),
    urunIsareti("baska", l.flatMap((x) => (x.sonuc?.baskaYerde.length ? [[x.urunId, x.sonuc.fark] as const] : []))),
    urunIsareti("disarida", l.flatMap((x) => (x.girmeyen ? [[x.urunId, x.girmeyen] as const] : []))),
  ].filter((x) => x !== null);
}
