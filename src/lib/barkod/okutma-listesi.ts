/**
 * Kamera penceresinin listesi ve adedin değiştirilmesi (telefonla okutma; docs/BARKOD.md › Kamerayla okutma › Adet). Girdi
 * sayım ekranının son okutmaları (en yeni önde; bu telefonun okutmaları ve sunucudan gelenler); yeni bir durum tutulmaz.
 *
 * - Satır: art arda gelen aynı anahtarlı okutmalar (anahtar: ürün ya da barkod ve bölüm). Satırın anahtarı en eski üyesinin
 *   kimliğidir: satır büyürken değişmez (pencerede seçili satır seçili kalır). Sunucunun reddettiği okutma sayılmaz ve
 *   satırı bölmez; geri alınan okutma satırda kalır (adedi 0, "Geri alındı").
 * - Adet: olaylar yalnız eklenir. Artış yeni bir okutma (artı adet), azalış geri alma (geri alınanın tam eksisi; en yeniden
 *   eskiye); gerekirse ardından kalan farkı ekleyen bir okutma. Böylece her geri alma canlı bir hedefin tam eksisidir ve
 *   her hedef bir kez geri alınır: sunucunun geri alma retleri (geri alınan yok, tutmuyor, zaten geri alındı, geri alma
 *   geri alınmaz) plandan çıkmaz; çıplak eksi okutma da hiç üretilmez.
 *
 * Saf: DOM'a ve Next'e bağlı değil; tests/barkod-okutma-listesi.test.ts doğrudan çalıştırır.
 */

/** Listedeki bir okutma */
export interface ListeOlayi {
  id: string;
  /** Ürün ya da barkod anahtarı + "\u0000" + bölüm (bölüm yoksa boş) */
  anahtar: string;
  /** Artı adet (geri alma olayları listede yer almaz: geri alınanı işaretler) */
  adet: number;
  geriAlindi: boolean;
  /** Sunucu yazmadı (gönderilemeyenler) */
  reddedildi: boolean;
}

/** Listenin bir satırı: art arda aynı anahtarlı okutmalar */
export interface OkutmaTuru {
  /** En eski üyenin kimliği: satır büyürken değişmez */
  anahtar: string;
  /** Üyeler, en yeni önde */
  olaylar: readonly ListeOlayi[];
  /** Geri alınmamış ve reddedilmemiş üyelerin adedi */
  adet: number;
}

/** Sayılan üye: geri alınmamış, reddedilmemiş, adedi artı (geri alınabilir hedef) */
function canli(o: ListeOlayi): boolean {
  return !o.geriAlindi && !o.reddedildi && o.adet > 0;
}

/**
 * Satırlar (en yeni önde). Art arda aynı anahtarlı okutmalar bir satırdır. Reddedilen okutma açık satırın anahtarındaysa
 * ona üye olur (sayılmaz), değilse atlanır: satırı bölmez, kendi satırını açmaz. `enCok`: en çok bu kadar satır (en yeniler)
 */
export function okutmaTurlari(olaylar: readonly ListeOlayi[], enCok: number = Number.POSITIVE_INFINITY): OkutmaTuru[] {
  const turlar: { olaylar: ListeOlayi[]; anahtar: string }[] = [];
  let acik: { olaylar: ListeOlayi[]; anahtar: string } | null = null;
  for (const o of olaylar) {
    if (acik && acik.anahtar === o.anahtar) {
      acik.olaylar.push(o);
      continue;
    }
    if (o.reddedildi) continue;
    if (turlar.length >= enCok) break;
    acik = { olaylar: [o], anahtar: o.anahtar };
    turlar.push(acik);
  }
  return turlar.map((t) => ({
    anahtar: t.olaylar[t.olaylar.length - 1].id,
    olaylar: t.olaylar,
    adet: t.olaylar.reduce((n, o) => (canli(o) ? n + o.adet : n), 0),
  }));
}

/** Satırın adedini hedefe getirmenin olayları: önce `geriAl` (kimlikler, en yeniden), sonra `ekle` adetli tek okutma (0: yok) */
export interface AdetPlani {
  geriAl: string[];
  ekle: number;
}

/**
 * Satırın adedini `hedef`e getiren plan; hedef [0, enCok] aralığında tam sayı değilse null. Artışta tek okutma; azalışta
 * canlı üyeler en yeniden geri alınır, kalan hedefin altına inince fark yeni okutmayla eklenir. Eklenen adet hiçbir zaman
 * hedefi (dolayısıyla `enCok`u) aşmaz
 */
export function adetPlani(tur: OkutmaTuru, hedef: number, enCok: number): AdetPlani | null {
  if (!Number.isInteger(hedef) || hedef < 0 || hedef > enCok) return null;
  const q = tur.adet;
  if (hedef === q) return { geriAl: [], ekle: 0 };
  if (hedef > q) return { geriAl: [], ekle: hedef - q };
  const geriAl: string[] = [];
  let kalan = q;
  for (const o of tur.olaylar) {
    if (kalan <= hedef) break;
    if (!canli(o)) continue;
    geriAl.push(o.id);
    kalan -= o.adet;
  }
  return { geriAl, ekle: hedef - kalan };
}

/**
 * Kamera penceresinin tuş takımı: yazılan adedin yeni hâli. `ilk`: tuş takımı açıldığından beri ilk tuş; gösterilen adet
 * ilk rakamla silinir (yeni sayı yazılır). Baştaki sıfır düşer; `enCok`u aşacak rakam yazılmaz (`cok`: uyarı gösterilir).
 * Tuşlar: "0"-"9" ve "sil" (son rakamı siler); başkası değiştirmez
 */
export function adetTusu(deger: string, tus: string, enCok: number, ilk = false): { deger: string; cok: boolean } {
  if (tus === "sil") return { deger: deger.slice(0, -1), cok: false };
  if (!/^\d$/.test(tus)) return { deger, cok: false };
  const taban = ilk || deger === "0" ? "" : deger;
  const yeni = taban + tus;
  if (Number(yeni) > enCok) return { deger, cok: true };
  return { deger: yeni, cok: false };
}
