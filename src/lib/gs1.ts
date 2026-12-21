/**
 * GS1 sağlama hanesi, UPC-E genişletmesi ve barkodun denk biçimleri: tek kopya (docs/BARKOD.md › Biçim ve sağlama hanesi).
 * Okuyucu katmanının biçim tanıması (src/lib/barkod/bicim.ts), perakende kataloğunun barkod denetimi ve okutulan kodla ürün
 * bulma (src/lib/perakende/katalog.ts, src/server/perakende/*, telefonun sayım sözlüğü) buradan alır. Okuyucu katmanının
 * dışında durur: katalog her şubenin sunucu kodunca okunur, okuyucu modülleri ise yalnız mağaza ekranlarına girer
 * (tests/barkod-kapsam.test.ts); okuyucu katmanı bunları src/lib/barkod/bicim.ts'ten yeniden verir.
 *
 * Saf: DOM'a, Next'e ve başka modüle bağlı değil.
 */

/**
 * GS1 sağlama hanesi (EAN-13, EAN-8, UPC-A, GTIN): sağdan başlayarak rakamlar sırayla 3 ve 1 ile çarpılır, toplamı 10'un
 * katına tamamlayan rakam. `veri` sağlama hanesi OLMADAN verilir
 */
export function gs1SaglamaHanesi(veri: string): number {
  let toplam = 0;
  for (let i = 0; i < veri.length; i++) {
    const rakam = veri.charCodeAt(veri.length - 1 - i) - 48;
    toplam += rakam * (i % 2 === 0 ? 3 : 1);
  }
  return (10 - (toplam % 10)) % 10;
}

/** Sağlama hanesi dahil kodun sağlaması tutuyor mu (yalnız rakam, en az 2 hane) */
export function gs1Tutar(kod: string): boolean {
  if (!/^\d{2,}$/.test(kod)) return false;
  return gs1SaglamaHanesi(kod.slice(0, -1)) === kod.charCodeAt(kod.length - 1) - 48;
}

/**
 * UPC-E'yi (8 hane: sayı sistemi 0 ya da 1, altı veri hanesi, sağlama) 12 haneli UPC-A'ya genişletir. Son veri hanesi
 * kuralı seçer: 0–2 → üretici kodunun ilk ikisi + o hane + "0000" + ürünün üç hanesi; 3 → üç hane + "00000" + iki hane;
 * 4 → dört hane + "00000" + bir hane; 5–9 → beş hane + "0000" + o hane. Sağlama hanesi aynen taşınır (UPC-E'nin sağlaması
 * genişletilmiş UPC-A'nın sağlamasıdır). Biçim tutmazsa null
 */
export function upcEGenislet(kod: string): string | null {
  if (!/^[01]\d{7}$/.test(kod)) return null;
  const ns = kod[0];
  const d = kod.slice(1, 7);
  const c = kod[7];
  const son = Number(d[5]);
  let govde: string;
  if (son <= 2) govde = `${d[0]}${d[1]}${d[5]}0000${d[2]}${d[3]}${d[4]}`;
  else if (son === 3) govde = `${d[0]}${d[1]}${d[2]}00000${d[3]}${d[4]}`;
  else if (son === 4) govde = `${d[0]}${d[1]}${d[2]}${d[3]}00000${d[4]}`;
  else govde = `${d[0]}${d[1]}${d[2]}${d[3]}${d[4]}0000${d[5]}`;
  return `${ns}${govde}${c}`;
}

// ---------------------------------------------------------------- Denk biçimler (aynı barkodun başka yazımı)

/** GTIN boyları (EAN-8, UPC-A, EAN-13, GTIN-14): soldan sıfırla tamamlanınca aynı 14 haneli GTIN aynı üründür */
export const GTIN_BOYLARI = [8, 12, 13, 14] as const;

/**
 * Kasanın GTIN denkleri (AsilPOS shared/urun-alanlari.ts › barkodDenkleri; birebir aynı kural, tests/barkod-denkleri.test.ts
 * kasanın kopyasıyla karşılaştırır): yalnız rakamdan oluşan 8, 12, 13 ve 14 haneli kod GS1 kuralıyla soldan sıfırla GTIN-14'e
 * tamamlanır; aynı GTIN'in her GTIN boyundaki biçimi denktir (UPC-A `036000291452`, EAN-13 olarak okunan `0036000291452`,
 * koli kodu `00036000291452`). Kodun kendisi her zaman listededir; başka biçimdeki kod yalnız kendisidir. En çok dört değer,
 * kısadan uzuna
 */
export function gtinDenkleri(v: string): string[] {
  if (!/^\d+$/.test(v) || !(GTIN_BOYLARI as readonly number[]).includes(v.length)) return [v];
  const oz = v.replace(/^0+/, "");
  return GTIN_BOYLARI.filter((n) => n >= oz.length).map((n) => oz.padStart(n, "0"));
}

/**
 * 12 haneli UPC-A'nın UPC-E yazımları (genişletmenin tersi; `upcEGenislet`'in dört kuralı geriye işletilir). Sıkıştırılamayan
 * UPC-A'da boş; bir UPC-A'nın birden çok UPC-E yazımı olabilir (0–2 ile 3 kuralı aynı UPC-A'ya açılabilir), hepsi döner
 */
export function upcEDaralt(a: string): string[] {
  if (!/^[01]\d{11}$/.test(a)) return [];
  const ns = a[0];
  const c = a[11];
  const out = new Set<string>();
  if ("012".includes(a[3]) && a.slice(4, 8) === "0000") out.add(`${ns}${a[1]}${a[2]}${a[8]}${a[9]}${a[10]}${a[3]}${c}`);
  if (a.slice(4, 9) === "00000") out.add(`${ns}${a[1]}${a[2]}${a[3]}${a[9]}${a[10]}3${c}`);
  if (a.slice(5, 10) === "00000") out.add(`${ns}${a.slice(1, 5)}${a[10]}4${c}`);
  if (a.slice(6, 10) === "0000" && a[10] >= "5") out.add(`${ns}${a.slice(1, 6)}${a[10]}${c}`);
  return [...out].filter((u) => upcEGenislet(u) === a);
}

/**
 * 8 haneli kodun UPC-E olarak okunuşu: 0 ya da 1 ile başlar ve genişletilmiş UPC-A'nın GS1 sağlaması tutarsa o 12 haneli UPC-A,
 * yoksa null. EAN-8 sağlamasına bakmaz: iki sağlama birlikte de tutabilir (son hanesi 5–9 olan her UPC-E'de ağırlıklar aynı
 * düşer, 0–2 ve 4'te kodların beşte biri; yalnız 3 kuralında hiç), okuyucu simgeyi söylemezse 8 hane ikisi de olabilir
 */
export function upcEKarsiligi(kod: string): string | null {
  const a = upcEGenislet(kod);
  return a !== null && gs1Tutar(a) ? a : null;
}

/**
 * Barkodun panelde denk sayılan biçimleri (docs/BARKOD.md › Biçim ve sağlama hanesi): kasanın GTIN denkleri (`gtinDenkleri`:
 * 12 haneli UPC-A ↔ başına 0 eklenmiş 13 hane ↔ 14 haneli koli kodu) ve UPC-E ile 12 haneli UPC-A karşılığı (okuyucu UPC-E'yi
 * 8 hane, "Convert UPCE0 To UPCA" açıksa 12 hane gönderir): 8 haneli kodun UPC-E olarak okunuşu (`upcEKarsiligi`) ve onun GTIN
 * biçimleri; listedeki sağlaması tutan 12 haneli UPC-A'nın UPC-E yazımları. EAN-8 sağlaması da tutan 8 haneli kodda iki okunuş
 * birden listededir (EAN-8 olarak GTIN biçimleri ve UPC-E olarak UPC-A karşılığı): ikisi iki ürüne çıkarsa `denkBul` bulamaz,
 * yanlış ürün seçilmez. Kodun kendisi her zaman listededir; önce kasanın listesi (aynı sırayla), sonra UPC-E'den gelenler:
 * UPC-E işin içinde değilse liste kasanınkiyle aynıdır. Bağıntı simetriktir (b, a'nın denkiyse a da b'nin denkidir): tekillik
 * iki yönde de aynı çakışmayı görür. En çok on altı değer: sorgu dizinli `IN (…)` ile arar
 */
export function barkodDenkleri(v: string): string[] {
  const out = new Set<string>(gtinDenkleri(v));
  const a = upcEKarsiligi(v);
  if (a !== null) for (const x of gtinDenkleri(a)) out.add(x);
  for (const x of [...out]) if (x.length === 12 && gs1Tutar(x)) for (const u of upcEDaralt(x)) out.add(u);
  return [...out];
}

/**
 * Okutulan ya da yazılan kodun kaydı (ürün): önce tam eşitlik; yoksa denk biçimlerden (`barkodDenkleri`) YALNIZ biri bir
 * kayıtta varsa o kayıt. Birden çok kayıt denk çıkarsa bulunamadı sayılır (null): yanlış ürüne sayım ya da mal kabul yazılmaz.
 * `bul`: saklanan barkoddan kayıt (şubede barkod tekil: bir barkod en çok bir kayıt)
 */
export function denkBul<T>(kod: string, bul: (barkod: string) => T | null | undefined): T | null {
  const tam = bul(kod);
  if (tam != null) return tam;
  let tek: T | null = null;
  for (const x of barkodDenkleri(kod)) {
    if (x === kod) continue;
    const r = bul(x);
    if (r == null) continue;
    if (tek !== null) return null;
    tek = r;
  }
  return tek;
}
