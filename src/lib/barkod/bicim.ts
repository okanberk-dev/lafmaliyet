/**
 * Barkodun biçimi ve sağlama hanesi (KP-47a; docs/BARKOD.md › Biçim ve sağlama hanesi). Klavye gibi çalışan okuyucu
 * yalnız metni gönderir, simgeyi söylemez: biçim metnin kendisinden tanınır. Yalnız rakamlardan oluşan 13, 12 ve 8 haneli
 * kod EAN/UPC sayılır ve sağlama hanesi denetlenir (GS1 mod 10); tutmazsa okutma reddedilir ("okunamadı"). Öbür kodlar
 * (Code 128 ve başkaları) olduğu gibi kabul edilir: Code 128'in dış sağlama hanesi yoktur, okuyucu kendi içinde denetler.
 *
 * Okuyucu AIM simge kimliği gönderecek biçimde kurulduysa (`]E0`, `]E4`, `]C0` …) kimlik metnin başından atılır ve biçim
 * ondan okunur: `]C` ile gelen 8, 12 ya da 13 haneli sayı Code 128'dir, sağlaması aranmaz (kendi etiketleri Code 128 ile
 * basılmış mağaza için).
 *
 * Saf: DOM'a ve Next'e bağlı değil; tests/barkod-okuyucu.test.ts doğrudan çalıştırır.
 */

/** Tanınan biçimler. `diger`: Code 128 ya da başka bir simge (AIM kimliği yoksa ayırt edilemez) */
export type BarkodBicimi = "ean_13" | "ean_8" | "upc_a" | "upc_e" | "code_128" | "diger";

export const BICIM_ADI: Readonly<Record<BarkodBicimi, string>> = {
  ean_13: "EAN-13",
  ean_8: "EAN-8",
  upc_a: "UPC-A",
  upc_e: "UPC-E",
  code_128: "Code 128",
  diger: "Code 128 / diğer",
};

/** Kabul edilen en uzun kod (karakter); daha uzunu okutma sayılmaz */
export const BARKOD_EN_UZUN = 80;

export type CozumSonucu =
  | { tamam: true; kod: string; bicim: BarkodBicimi; /** UPC-E'nin 12 haneli UPC-A karşılığı */ upcA?: string }
  | { tamam: false; kod: string; neden: "saglama" | "gecersiz"; bicim?: BarkodBicimi };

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

/** UPC-E'nin sağlaması tutuyor mu (genişletilmiş UPC-A'nın sağlamasıyla) */
export function upcETutar(kod: string): boolean {
  const a = upcEGenislet(kod);
  return a !== null && gs1Tutar(a);
}

/** Yazdırılamayan karakter (denetim karakterleri, satır sonu): okutma metninde olmaz */
const DENETIM = /[\u0000-\u001f\u007f-\u009f]/;

/** AIM simge kimliği: "]" + simge harfi + değiştirici (ISO/IEC 15424) */
const AIM = /^\]([A-Za-z])([0-9A-Za-z])/;

/** Sayısal kodun EAN/UPC çözümü (uzunluk 8, 12, 13); başka uzunlukta null */
function eanUpc(kod: string): CozumSonucu | null {
  if (kod.length === 13) return gs1Tutar(kod) ? { tamam: true, kod, bicim: "ean_13" } : { tamam: false, kod, neden: "saglama", bicim: "ean_13" };
  if (kod.length === 12) return gs1Tutar(kod) ? { tamam: true, kod, bicim: "upc_a" } : { tamam: false, kod, neden: "saglama", bicim: "upc_a" };
  if (kod.length === 8) {
    // 8 hane EAN-8 de UPC-E de olabilir; ikisi birden tutarsa EAN-8 sayılır (kod metni aynıdır, bulma ona göre)
    if (gs1Tutar(kod)) return { tamam: true, kod, bicim: "ean_8" };
    const upcA = upcETutar(kod) ? upcEGenislet(kod) : null;
    if (upcA) return { tamam: true, kod, bicim: "upc_e", upcA };
    return { tamam: false, kod, neden: "saglama", bicim: /^[01]/.test(kod) ? "upc_e" : "ean_8" };
  }
  return null;
}

/**
 * Okunan metnin çözümü: baştaki ve sondaki boşluk atılır; boş, çok uzun ya da denetim karakterli metin `gecersiz`;
 * 8, 12, 13 haneli sayı EAN/UPC (sağlaması tutmazsa `saglama`); öbürü `diger` (AIM kimliğiyle `code_128`)
 */
export function barkodCoz(ham: string): CozumSonucu {
  let kod = ham.trim();
  let simge: string | null = null;
  const aim = AIM.exec(kod);
  if (aim) {
    simge = aim[1].toUpperCase();
    kod = kod.slice(3).trim();
  }
  if (!kod || [...kod].length > BARKOD_EN_UZUN || DENETIM.test(kod)) return { tamam: false, kod, neden: "gecersiz" };
  const sayisal = /^\d+$/.test(kod);
  if (simge === "C") return { tamam: true, kod, bicim: "code_128" };
  if (simge === "E") {
    // EAN/UPC simgesi: yalnız 8, 12, 13 haneli sayı olabilir
    return (sayisal && eanUpc(kod)) || { tamam: false, kod, neden: "gecersiz", bicim: "ean_13" };
  }
  if (sayisal) {
    const s = eanUpc(kod);
    if (s) return s;
  }
  return { tamam: true, kod, bicim: "diger" };
}
