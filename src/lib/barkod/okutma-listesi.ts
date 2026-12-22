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
 * - Eski satıra eklenen okutma: olay listenin başına düşer; pencerede o satırın yerinde gösterilir (satiraYerlestir).
 *
 * Saf: DOM'a ve Next'e bağlı değil; tests/barkod-okutma-listesi.test.ts doğrudan çalıştırır.
 */

import { ARALIK_UST_MS, KOPMA_MS } from "./algilayici";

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

/**
 * Eski bir satıra (ilk olmayan) eklenen okutma o satırda kalır. Olay listenin başına düşer (en yeni) ve orada yeni bir satır
 * açardı: kullanıcı tuş takımına 5 yazıp başta 3'lük ikinci bir satır görürdü. Ekran eklediği olayı satırın anahtarına
 * bağlar (`baglar`: olay kimliği → satırın anahtarı, yani en eski üyesinin kimliği); burada olay o üyenin hemen önüne
 * (daha yeni tarafına) taşınır, satır bütün kalır, anahtarı değişmez. Yalnız pencerenin listesi içindir: olayların kendisi
 * ve sayfanın zaman sıralı listesi değişmez. Satır listede yoksa (son okutmaların penceresinden çıktı), olay kendine ya da
 * kendisi taşınan bir olaya bağlıysa yerinde kalır
 */
export function satiraYerlestir<T extends { id: string }>(olaylar: readonly T[], baglar: ReadonlyMap<string, string>): T[] {
  if (!baglar.size) return olaylar.slice();
  const kimlikler = new Set(olaylar.map((o) => o.id));
  const tasinir = (id: string) => {
    const hedef = baglar.get(id);
    return hedef !== undefined && hedef !== id && kimlikler.has(hedef) ? hedef : null;
  };
  /** Hedefin önüne gelecekler (en yeni önde) */
  const gruplar = new Map<string, T[]>();
  for (const o of olaylar) {
    const hedef = tasinir(o.id);
    // Hedefi kendisi taşınan olay: zincir kurulmaz, olay yerinde
    if (hedef === null || tasinir(hedef) !== null) continue;
    const g = gruplar.get(hedef);
    if (g) g.push(o);
    else gruplar.set(hedef, [o]);
  }
  const tasinan = new Set([...gruplar.values()].flat().map((o) => o.id));
  const out: T[] = [];
  for (const o of olaylar) {
    if (tasinan.has(o.id)) continue;
    const g = gruplar.get(o.id);
    if (g) out.push(...g);
    out.push(o);
  }
  return out;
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

/** Tuş takımına klavyeden gelen tuşların dizisi (okuyucu süzgeci; `klavyeTusu`) */
export interface KlavyeDizisi {
  /** Dizinin son tuşunun damgası (ms, KeyboardEvent.timeStamp) */
  zaman: number;
  /** Dizi okuyucu hızında geldi: kalanı yazılmaz */
  okuyucu: boolean;
}

/**
 * Tuş takımı açıkken klavyeden gelen tuş: el terminalinin ya da telefona bağlı Bluetooth okuyucunun okutması da tuş olarak
 * gelir, sayfanın okuyucu kancası (algilayici.ts) patlamayı ancak birkaç karakterden sonra tanıyıp yutar; ilk rakamlar
 * tuş takımına düşerdi. Ardışık iki tuş arası KOPMA_MS'yi geçmedikçe tuşlar bir dizidir. Dizide iki rakam arası
 * ARALIK_UST_MS ya da daha kısaysa dizi okuyucunundur (insan yazımı, hızlı daktilo da, bundan yavaştır): tuş takımı
 * dizinin başındaki hâline döner (`geri`), dizinin kalan tuşları (Sil ve Enter de) yazılmaz (`atla`). `yeni`: yeni dizinin
 * ilk rakamı (çağıran tuş takımının o anki hâlini saklar, sonra yazar); `yaz`: insan yazımı, tuş işlenir. Rakam dışı tuş
 * (`sil`, `tamam`) diziyi başlatmaz
 */
export function klavyeTusu(dizi: KlavyeDizisi | null, tus: string, zaman: number): { dizi: KlavyeDizisi | null; karar: "yeni" | "yaz" | "geri" | "atla" } {
  const ara = dizi ? zaman - dizi.zaman : Number.NaN;
  const surer = ara >= 0 && ara <= KOPMA_MS;
  if (!/^\d$/.test(tus)) return dizi?.okuyucu && surer ? { dizi: { zaman, okuyucu: true }, karar: "atla" } : { dizi, karar: "yaz" };
  if (!dizi || !surer) return { dizi: { zaman, okuyucu: false }, karar: "yeni" };
  if (dizi.okuyucu) return { dizi: { zaman, okuyucu: true }, karar: "atla" };
  if (ara <= ARALIK_UST_MS) return { dizi: { zaman, okuyucu: true }, karar: "geri" };
  return { dizi: { zaman, okuyucu: false }, karar: "yaz" };
}
