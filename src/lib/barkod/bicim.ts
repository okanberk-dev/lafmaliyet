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

import { barkodDenkleri, denkBul, gs1SaglamaHanesi, gs1Tutar, gtinDenkleri, upcEDaralt, upcEGenislet, upcEKarsiligi } from "../gs1";

/**
 * GS1 sağlama hanesi, UPC-E genişletmesi ve barkodun denk biçimleri (okutulan kodla ürün bulmanın kuralı) okuyucu katmanının
 * dışında tek kopya (src/lib/gs1.ts: sunucunun ürün bulması da onu kullanır, okuyucu katmanını içe aktaramaz); burada
 * yeniden verilir
 */
export { barkodDenkleri, denkBul, gs1SaglamaHanesi, gs1Tutar, gtinDenkleri, upcEDaralt, upcEGenislet, upcEKarsiligi };

/** Tanınan biçimler. `diger`: Code 128 ya da başka bir simge (AIM kimliği yoksa ayırt edilemez) */
export type BarkodBicimi = "ean_13" | "ean_8" | "upc_a" | "upc_e" | "code_128" | "diger";

export const BICIM_ADI: Readonly<Record<BarkodBicimi, string>> = {
  ean_13: "EAN-13",
  ean_8: "EAN-8",
  upc_a: "UPC-A",
  upc_e: "UPC-E",
  code_128: "Code 128",
  // dil-sabit: biçimin kendi adı; ekrana çıkmaz
  diger: "Code 128 / diğer",
};

/** Kabul edilen en uzun kod (karakter); daha uzunu okutma sayılmaz */
export const BARKOD_EN_UZUN = 80;

export type CozumSonucu =
  | { tamam: true; kod: string; bicim: BarkodBicimi; /** UPC-E'nin 12 haneli UPC-A karşılığı */ upcA?: string }
  | { tamam: false; kod: string; neden: "saglama" | "gecersiz"; bicim?: BarkodBicimi };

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
    // 8 hane EAN-8 de UPC-E de olabilir; ikisi birden tutarsa adı EAN-8 (yalnız adlandırma: kod metni aynıdır; ürün bulma iki
    // okunuşa da bakar, `barkodDenkleri` UPC-A karşılığını da arar)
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
