/**
 * Mağazanın kaçak raporu (PN13, K-13; docs/RAPORLAR.md › Kaçak raporu › Mağazada). Kafenin raporu (src/lib/kacak.ts) ayın
 * sayımını panelin tahmini stoğuyla (reçete, genel fire, zayi ve ikram) karşılaştırır; mağazada reçete ve hammadde yoktur,
 * beklenen stok kasanın kendi stok kaydıdır. Kasa sayımın sonucunda her ürünün beklenenini (t*'daki stok: önceki sayım + mal
 * kabul − satış − stok çıkışı) ve farkını (sayılan − beklenen) gönderir (docs/MAGAZA-STOK.md › Durumlar); rapor ayın onaylanmış
 * ya da uygulanmış sayımlarındaki bu farkları ürün başına toplar.
 *
 * - Satır onaya girmiyorsa (sayılmadı, kasada yok, reddedildi) ya da farkı bilinmiyorsa rapora girmez, sayısı yazılır.
 * - Sayılmayan ürün, yetkili onayda Sıfırla'yı seçtiyse ("rafta yoklar") kaçaktır: kasa stoğunu 0'a çeker, kayıp sonraki
 *   sayımlarda bir daha görünmez. Sayılan 0, fark −beklenen; kural onay penceresinin sıfırlanacaklarıyla aynı (farkDegeri:
 *   `sifirlamayaGirer`, yalnız silinen adet: `silinecekAdet`). Değiştirme'de stok olduğu gibi kalır, yalnız sayısı yazılır.
 * - Aynı ürün ayda birden çok sayımda geçerse beklenen, sayılan ve fark toplanır: önceki sayım stoğu düzelttiği için farklar
 *   ayrı ayrı bulunmuş kayıplardır.
 * - Değer, sayım ekranının farkın değeriyle (KP-24b) aynı kural: ürünün bugünkü alış maliyeti (alt birimde), satırda
 *   yuvarlanmış (src/lib/perakende/maliyet-tutari.ts). Maliyeti girilmemiş ürünün farkı adetle yazılır, değere girmez;
 *   eksik ve fazla listelerinden düşmez (yönü fark söyler, değer değil), listede değerlilerin ardından adedine göre gelir.
 *   Liste kesilirken iki payın yeri ayrıdır (en çok `top` değerli, en çok `top` maliyetsiz): değeri küçük on ürün, bin adetlik
 *   maliyetsiz ürünü listeden atmaz.
 * - Ayın hareketleri (mal kabul, satış, stok çıkışı) yalnız bilgidir, beklenen kasanınkidir. Satış, gün alımında perakende
 *   kimliğiyle şubenin kataloğuna bağlanan satırlardan (KP-20b; `pos_daily_sales.perakende_urun_id`); kataloğa bağlanmamış satış
 *   satırı sayılır, satış sütununa girmez.
 *
 * Tutarlar alt birimde (100 = 1 birim); ekran şubenin para biçimiyle yazar. Saf: veritabanına ve Next'e bağlı değil.
 */

import { bosYon, maliyetGirilmis, maliyetTutari, yoneEkle, type DegerYonu } from "./maliyet-tutari";
import { onayaGirer, sifirlamayaGirer, silinecekAdet, type OnaySatiri } from "./sayim-onay";

/** Ayın sayımlarının bir satırı (kasanın sonucuyla) */
export interface MagazaSayimSatiri extends OnaySatiri {
  belgeId: number;
  urunId: number;
  sayilan: number;
  /** Sayımın onayında sayılmayanlar kararı Sıfırla mı (belgenin `sayilmayanlar` kararı) */
  sifirla?: boolean;
}

/** Şubenin kataloğundaki ürün; `maliyet` bugünkü alış maliyeti (alt birimde; boş: girilmemiş) */
export interface MagazaKacakUrunu {
  id: number;
  ad: string;
  sku: string | null;
  maliyet: number | null;
}

/** Ürünün ayın içindeki hareketleri (adet) */
export interface MagazaHareketi {
  malKabul: number;
  satis: number;
  cikis: number;
}

export interface MagazaKacakSatiri {
  urunId: number;
  ad: string;
  sku: string | null;
  /** Ürünün geçtiği sayım sayısı */
  sayim: number;
  beklenen: number;
  sayilan: number;
  /** sayılan − beklenen (eksi kaçak) */
  fark: number;
  /** Bugünkü alış maliyeti (alt birimde); girilmemişse null */
  maliyet: number | null;
  /** Fark × maliyet (alt birimde, işaretli); maliyet yoksa null */
  deger: number | null;
  /** |fark| ÷ |beklenen|; beklenen 0 ise null */
  oran: number | null;
  hareket: MagazaHareketi;
  /** Farkın bir parçası sayılmayıp Sıfırla ile onaylanan sayımdan (yalnız o satırda) */
  sifirlandi?: true;
}

export interface MagazaKacakRaporu {
  ay: string;
  /** Rapora giren sayım (belge) sayısı */
  sayimSayisi: number;
  satirlar: MagazaKacakSatiri[];
  /** Eksik çıkan ürünler: değeri en yüksek `top`, ardından alış maliyeti olmayanlardan adedi en çok `top` (kalanı `eksikYon` sayar) */
  kacaklar: MagazaKacakSatiri[];
  /** Fazla çıkan ürünler, aynı sırayla */
  fazlalar: MagazaKacakSatiri[];
  /** Bütün eksik ve fazla ürünlerin sayısı ve adedi, maliyeti olmayanlarınki ayrıca (listeler gibi `top` ile kesilmez) */
  eksikYon: DegerYonu;
  fazlaYon: DegerYonu;
  /** Eksi değerlerin toplamı (eksi ya da 0), artıların toplamı ve net; alt birimde. Yalnız alış maliyeti olan ürünler */
  kacakToplam: number;
  fazlaToplam: number;
  net: number;
  /** Farkı olup alış maliyeti girilmemiş ürünler (ada göre) */
  maliyetsiz: string[];
  /** Rapora girmeyen sayım satırları: sayılmayan, kasada karşılığı olmayan, yetkilinin reddettiği, farkı bilinmeyen */
  sayilmayan: number;
  kasadaYok: number;
  reddedilen: number;
  farkBilinmiyor: number;
  /** Ayın kataloğa bağlanmamış satış satırları (hizmet hariç) ve en çok beş adı */
  bagsizSatis: { satir: number; adlar: string[] };
  /** Bağlanmamış satışların ayrı ad sayısı (`adlar` en çok beşini taşır) */
  bagsizAdSayisi: number;
}

/** Eksik ve fazla listelerinin iki payında (değeri bilinen, alış maliyeti olmayan) en çok kaç ürün yazılır */
export const KACAK_LISTESI = 10;

const SIFIR_HAREKET: MagazaHareketi = Object.freeze({ malKabul: 0, satis: 0, cikis: 0 });

export function magazaKacakRaporu(
  ay: string,
  sayimlar: readonly MagazaSayimSatiri[],
  urunler: readonly MagazaKacakUrunu[],
  hareketler: ReadonlyMap<number, MagazaHareketi>,
  bagsizSatis: { satir: number; adlar: readonly string[] } = { satir: 0, adlar: [] },
  opts: { top?: number } = {},
): MagazaKacakRaporu {
  const top = opts.top ?? KACAK_LISTESI;
  const urunOf = new Map(urunler.map((u) => [u.id, u]));
  const belgeler = new Set<number>();
  const toplam = new Map<number, { sayim: number; beklenen: number; sayilan: number; fark: number; sifirlandi?: true }>();
  let sayilmayan = 0;
  let kasadaYok = 0;
  let reddedilen = 0;
  let farkBilinmiyor = 0;
  for (const x of sayimlar) {
    belgeler.add(x.belgeId);
    if (x.sayilmadi) {
      const kayip = x.sifirla && sifirlamayaGirer(x) ? silinecekAdet(x) : 0;
      if (!(kayip > 0)) {
        sayilmayan++;
        continue;
      }
      const t = toplam.get(x.urunId) ?? { sayim: 0, beklenen: 0, sayilan: 0, fark: 0 };
      t.sayim++;
      t.beklenen += kayip;
      t.fark -= kayip;
      t.sifirlandi = true;
      toplam.set(x.urunId, t);
      continue;
    }
    if (x.kasadaYok) {
      kasadaYok++;
      continue;
    }
    if (!onayaGirer(x)) {
      reddedilen++;
      continue;
    }
    if (x.fark == null || !Number.isFinite(x.fark)) {
      farkBilinmiyor++;
      continue;
    }
    const t = toplam.get(x.urunId) ?? { sayim: 0, beklenen: 0, sayilan: 0, fark: 0 };
    t.sayim++;
    t.fark += x.fark;
    t.sayilan += x.sayilan;
    // Beklenen kasanın sonucundan; gelmediyse sayılan − farktan (aynı eşitlik)
    t.beklenen += x.beklenen ?? x.sayilan - x.fark;
    toplam.set(x.urunId, t);
  }
  const satirlar: MagazaKacakSatiri[] = [];
  const maliyetsiz: string[] = [];
  for (const [urunId, t] of toplam) {
    const u = urunOf.get(urunId);
    const ad = u?.ad ?? `#${urunId}`;
    const maliyet = u && maliyetGirilmis(u.maliyet) ? u.maliyet : null;
    let deger: number | null;
    if (t.fark === 0) deger = 0;
    else if (maliyet === null) {
      deger = null;
      maliyetsiz.push(ad);
    } else {
      const d = maliyetTutari(Math.abs(t.fark), maliyet);
      deger = t.fark < 0 ? 0 - d : d;
    }
    satirlar.push({
      urunId,
      ad,
      sku: u?.sku ?? null,
      sayim: t.sayim,
      beklenen: t.beklenen,
      sayilan: t.sayilan,
      fark: t.fark,
      maliyet,
      deger,
      oran: t.beklenen !== 0 ? Math.abs(t.fark) / Math.abs(t.beklenen) : null,
      hareket: hareketler.get(urunId) ?? SIFIR_HAREKET,
      ...(t.sifirlandi ? { sifirlandi: true as const } : {}),
    });
  }
  const adla = (a: MagazaKacakSatiri, b: MagazaKacakSatiri) => a.ad.localeCompare(b.ad, "tr") || a.urunId - b.urunId;
  // Yönü fark söyler: maliyeti olmayan (değeri bilinmeyen) ürün de eksik ya da fazladır
  const eksikler = satirlar.filter((l) => l.fark < 0);
  const fazlalar = satirlar.filter((l) => l.fark > 0);
  const eksikYon = bosYon();
  const fazlaYon = bosYon();
  for (const l of eksikler) yoneEkle(eksikYon, l.fark, l.deger !== null);
  for (const l of fazlalar) yoneEkle(fazlaYon, l.fark, l.deger !== null);
  const buyukten = (a: MagazaKacakSatiri, b: MagazaKacakSatiri) => Math.abs(b.deger ?? 0) - Math.abs(a.deger ?? 0) || Math.abs(b.fark) - Math.abs(a.fark) || adla(a, b);
  const enBuyukler = (liste: readonly MagazaKacakSatiri[]) => [true, false].flatMap((degerli) => liste.filter((l) => (l.deger !== null) === degerli).sort(buyukten).slice(0, top));
  const kacakToplam = eksikler.reduce((a, l) => a + (l.deger ?? 0), 0);
  const fazlaToplam = fazlalar.reduce((a, l) => a + (l.deger ?? 0), 0);
  return {
    ay,
    sayimSayisi: belgeler.size,
    satirlar: [...satirlar].sort((a, b) => (a.deger ?? 0) - (b.deger ?? 0) || a.fark - b.fark || adla(a, b)),
    kacaklar: enBuyukler(eksikler),
    fazlalar: enBuyukler(fazlalar),
    eksikYon,
    fazlaYon,
    kacakToplam,
    fazlaToplam,
    net: kacakToplam + fazlaToplam,
    maliyetsiz: maliyetsiz.sort((a, b) => a.localeCompare(b, "tr")),
    sayilmayan,
    kasadaYok,
    reddedilen,
    farkBilinmiyor,
    bagsizSatis: { satir: bagsizSatis.satir, adlar: [...bagsizSatis.adlar].slice(0, 5) },
    bagsizAdSayisi: bagsizSatis.adlar.length,
  };
}
