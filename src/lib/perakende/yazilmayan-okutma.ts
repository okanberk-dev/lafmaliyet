/**
 * Kapanmış belgeye gelip yazılmayan okutmaların kaydı (docs/MAGAZA-STOK.md › Yazılmayan okutmalar): cihaz başına, her barkod
 * bir kez, adedi toplam. Kayıt gönderimle büyümez, barkodla büyür; hiçbir barkod düşmez. Kişi adı tutulmaz.
 *
 * Saf: veritabanına ve Next'e bağlı değil. Yazan src/server/perakende/stok-belgesi.ts (belge satırının kilidi altında).
 */

import type { YazilmayanCihaz } from "@/server/db/schema/perakende";

/** Cihaz başına hatırlanan okutma izi: bir gönderim en çok 200 okutmadır, yeniden deneyen cihaz son gönderimini yollar */
export const YAZILMAYAN_IZ_EN_COK = 1000;

export interface YazilmayanOkutma {
  /** Okutmanın kimliğinin kısa izi */
  iz: string;
  barkod: string | null;
  urunId: number | null;
  /** Geri almada eksi */
  adet: number;
}

/** Satırın anahtarı: barkod, yoksa ürün */
const anahtarOf = (barkod: string | null, urunId: number | null) => (barkod !== null ? `b${barkod}` : `u${urunId ?? ""}`);

/** Cihazın yeni gönderimini kayda ekler; hepsi önceden sayıldıysa null (yazılacak bir şey yok) */
export function yazilmayanEkle(
  onceki: readonly YazilmayanCihaz[] | undefined,
  gonderim: { cihaz: string; cihazAdi: string | null; an: string; okutmalar: readonly YazilmayanOkutma[] },
): YazilmayanCihaz[] | null {
  const cihazlar = onceki ?? [];
  const eski = cihazlar.find((c) => c.cihaz === gonderim.cihaz);
  const izler = new Set(eski?.kimlikler);
  const satirlar = new Map((eski?.satirlar ?? []).map((x): [string, YazilmayanCihaz["satirlar"][number]] => [anahtarOf(x[0], x[1]), [...x]]));
  let yeni = false;
  for (const o of gonderim.okutmalar) {
    if (izler.has(o.iz)) continue;
    izler.add(o.iz);
    yeni = true;
    const k = anahtarOf(o.barkod, o.urunId);
    const satir = satirlar.get(k);
    if (!satir) satirlar.set(k, [o.barkod, o.urunId, o.adet]);
    else {
      satir[1] ??= o.urunId;
      satir[2] += o.adet;
    }
  }
  if (!yeni) return null;
  const kayit: YazilmayanCihaz = {
    cihaz: gonderim.cihaz,
    cihazAdi: gonderim.cihazAdi ?? eski?.cihazAdi ?? null,
    an: gonderim.an,
    satirlar: [...satirlar.values()],
    kimlikler: [...izler].slice(-YAZILMAYAN_IZ_EN_COK),
  };
  return eski ? cihazlar.map((c) => (c === eski ? kayit : c)) : [...cihazlar, kayit];
}
