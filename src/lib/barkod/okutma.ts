/**
 * Okutmanın işlenmesi (KP-47a; docs/BARKOD.md): algılayıcının ya da okutma kutusunun verdiği ham metin çözülür (biçim,
 * sağlama hanesi; bicim.ts) ve aynı kodun kısa sürede tekrarı susturulur. Sonuç üç türlüdür: okundu, okunamadı (sesli
 * uyarı), susturuldu (sessiz; hiçbir şey yapılmaz).
 *
 * Susturma: son kabul edilen kod TEKRAR_SUSTURMA_MS içinde yeniden gelirse susturulur (okuyucunun çift okuması, tetiğe iki
 * kez basmak). Süre son KABUL edilen okutmadan sayılır. Sayımda aynı ürünü art arda okutmak bilinçli bir eylemdir (KP-48):
 * ekran susturmayı kapatabilir (`tekrarSustur: false`).
 *
 * Saf: DOM'a ve Next'e bağlı değil; tests/barkod-okuyucu.test.ts doğrudan çalıştırır.
 */

import { barkodCoz, type BarkodBicimi } from "./bicim";

/** Aynı kodun tekrarının susturulduğu süre (ms) */
export const TEKRAR_SUSTURMA_MS = 1500;

/**
 * Okutmanın geldiği yol: klavye gibi okuyucu (tuş patlaması), tek seferde gelen metin (DataWedge dize biçimi), elle yazılıp
 * Enter, telefonun kamerası (KP-47b; kamera.ts)
 */
export type OkutmaKaynagi = "okuyucu" | "metin" | "elle" | "kamera";

export interface Okutma {
  kod: string;
  bicim: BarkodBicimi;
  /** UPC-E'nin 12 haneli UPC-A karşılığı */
  upcA?: string;
  kaynak: OkutmaKaynagi;
  /** ms (performance.now() saati) */
  zaman: number;
}

export interface OkutmaHatasi {
  /** Okunan metin (kırpılmış) */
  kod: string;
  /** `saglama`: EAN/UPC sağlama hanesi tutmadı; `gecersiz`: boş, çok uzun ya da yazdırılamayan karakterli */
  neden: "saglama" | "gecersiz";
  bicim?: BarkodBicimi;
  kaynak: OkutmaKaynagi;
  zaman: number;
}

export type IslemSonucu = { tur: "okundu"; okutma: Okutma } | { tur: "okunamadi"; hata: OkutmaHatasi } | { tur: "susturuldu"; kod: string };

export class OkutmaIsleyici {
  /** Aynı kodun tekrarı susturulsun mu (sayımda bilinçli tekrar için kapatılır) */
  tekrarSustur: boolean;
  readonly susturmaMs: number;
  private son: { kod: string; zaman: number } | null = null;

  constructor(o: { tekrarSustur?: boolean; susturmaMs?: number } = {}) {
    this.tekrarSustur = o.tekrarSustur ?? true;
    this.susturmaMs = o.susturmaMs ?? TEKRAR_SUSTURMA_MS;
  }

  isle(ham: string, kaynak: OkutmaKaynagi, zaman: number): IslemSonucu {
    const c = barkodCoz(ham);
    if (!c.tamam) return { tur: "okunamadi", hata: { kod: c.kod, neden: c.neden, bicim: c.bicim, kaynak, zaman } };
    if (this.tekrarSustur && this.son && this.son.kod === c.kod && zaman - this.son.zaman < this.susturmaMs) return { tur: "susturuldu", kod: c.kod };
    this.son = { kod: c.kod, zaman };
    return { tur: "okundu", okutma: { kod: c.kod, bicim: c.bicim, ...(c.upcA ? { upcA: c.upcA } : {}), kaynak, zaman } };
  }

  /** Susturmanın hafızasını siler (ör. ekranda adet girildikten sonra aynı ürün yeniden okutulabilsin) */
  unut(): void {
    this.son = null;
  }
}
