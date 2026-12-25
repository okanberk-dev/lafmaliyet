/**
 * Kapanmış belgeye gelip yazılmayan okutmaların kaydı (docs/MAGAZA-STOK.md › Yazılmayan okutmalar): cihaz başına, her barkod
 * bir kez, adedi toplam. Kayıt gönderimle büyümez, barkodla büyür; hiçbir barkod düşmez. Kişi adı tutulmaz.
 *
 * Belgeyle kayıt birlikte gerçek toplamı verir: geri alma ve düzeltme açık belgenin kurallarına uyar (bir okutma bir kez geri
 * alınır), sonradan belgeye giren okutma kayıttan düşer. Bunun için son okutmaların izi satırı ve adediyle durur.
 *
 * Saf: veritabanına ve Next'e bağlı değil. Yazan src/server/perakende/stok-belgesi.ts (belge satırının kilidi altında).
 */

import type { YazilmayanCihaz } from "@/server/db/schema/perakende";

/** Cihaz başına hatırlanan okutma izi: bir gönderim en çok 200 okutmadır, yeniden deneyen cihaz son gönderimini yollar */
export const YAZILMAYAN_IZ_EN_COK = 1000;

/** Geri alınan okutma belgede: `uygun` geri alınabilir, `uymaz` açık belge de reddederdi (geri alınmış, adedi tutmuyor); `yok` belgede değil */
export type BelgedekiAsil = "uygun" | "uymaz" | "yok";

export interface YazilmayanOkutma {
  /** Okutmanın kimliğinin kısa izi */
  iz: string;
  barkod: string | null;
  urunId: number | null;
  /** Geri almada eksi */
  adet: number;
  /** Yalnız geri almada: geri alınan okutmanın izi ve belgedeki durumu */
  asil?: { iz: string; belgede: BelgedekiAsil };
}

export interface YazilmayanGonderim {
  cihaz: string;
  cihazAdi: string | null;
  an: string;
  okutmalar: readonly YazilmayanOkutma[];
  /** Elle düzeltme (geri alma + yeni adet): geri alması sayılmazsa yeni adedi de sayılmaz */
  duzeltme?: boolean;
  /** Gönderim cihazın bir seferde yollayabildiği kadar: kalanını yollamadan bırakmış olabilir */
  devamiOlabilir?: boolean;
}

type Satir = YazilmayanCihaz["satirlar"][number];
type Iz = YazilmayanCihaz["izler"][number];

/** Satırın anahtarı: barkod, yoksa ürün */
const anahtarOf = (barkod: string | null, urunId: number | null) => (barkod !== null ? `b${barkod}` : `u${urunId ?? ""}`);
const kopya = (c: YazilmayanCihaz): YazilmayanCihaz => ({ ...c, satirlar: c.satirlar.map((x): Satir => [...x]), izler: [...c.izler] });

/** Kayıttaki okutma (bütün cihazlarda); yoksa null */
export function yazilmayanBul(kayit: readonly YazilmayanCihaz[] | undefined, iz: string): { barkod: string | null; urunId: number | null; adet: number } | null {
  for (const c of kayit ?? []) {
    const x = c.izler.find((i) => i[0] === iz);
    if (x) return { barkod: c.satirlar[x[1]][0], urunId: c.satirlar[x[1]][1], adet: x[2] };
  }
  return null;
}

/** Cihazın yeni gönderimini kayda ekler; eklenecek bir şey yoksa (hepsi sayılmış, geri alması geçersiz) null */
export function yazilmayanEkle(onceki: readonly YazilmayanCihaz[] | undefined, gonderim: YazilmayanGonderim): YazilmayanCihaz[] | null {
  const cihazlar = (onceki ?? []).map(kopya);
  let bu = cihazlar.find((c) => c.cihaz === gonderim.cihaz);
  if (!bu) cihazlar.push((bu = { cihaz: gonderim.cihaz, cihazAdi: null, an: gonderim.an, satirlar: [], izler: [] }));
  const izler = new Map<string, { c: YazilmayanCihaz; x: Iz }>();
  const geriAlinan = new Set<string>();
  const ekle = (c: YazilmayanCihaz, x: Iz) => {
    izler.set(x[0], { c, x });
    if (x[3] !== undefined) geriAlinan.add(x[3]);
  };
  for (const c of cihazlar) for (const x of c.izler) ekle(c, x);
  const satirNo = new Map(bu.satirlar.map((x, i) => [anahtarOf(x[0], x[1]), i]));
  let yeni = false;
  for (const o of gonderim.okutmalar) {
    if (izler.has(o.iz)) continue;
    let c = bu;
    let no: number | undefined;
    if (o.asil) {
      const kayitta = izler.get(o.asil.iz);
      const uygun = !geriAlinan.has(o.asil.iz) && (kayitta ? kayitta.x[3] === undefined && o.adet === -kayitta.x[2] : o.asil.belgede === "uygun");
      if (!uygun) {
        // Asıl okutma hiçbir yerde yoksa geri alınacak adet de yoktur; düzeltmenin yeni adedi yine sayılır
        if (gonderim.duzeltme && (kayitta || o.asil.belgede !== "yok" || geriAlinan.has(o.asil.iz))) break;
        continue;
      }
      // Kayıttaki okutmanın geri alması onun satırından düşer (başka cihazdan gelse de)
      if (kayitta) {
        c = kayitta.c;
        no = kayitta.x[1];
      }
    }
    if (no === undefined) {
      const k = anahtarOf(o.barkod, o.urunId);
      no = satirNo.get(k);
      if (no === undefined) {
        satirNo.set(k, (no = bu.satirlar.length));
        bu.satirlar.push([o.barkod, o.urunId, 0]);
      }
    }
    const satir = c.satirlar[no];
    satir[1] ??= o.urunId;
    satir[2] += o.adet;
    const x: Iz = o.asil ? [o.iz, no, o.adet, o.asil.iz] : [o.iz, no, o.adet];
    c.izler.push(x);
    ekle(c, x);
    c.an = gonderim.an;
    yeni = true;
  }
  if (!yeni) return null;
  bu.cihazAdi = gonderim.cihazAdi ?? bu.cihazAdi;
  if (gonderim.devamiOlabilir) bu.devamiOlabilir = true;
  for (const c of cihazlar) c.izler = c.izler.slice(-YAZILMAYAN_IZ_EN_COK);
  return cihazlar.filter((c) => c.satirlar.length);
}

/**
 * Sonradan belgeye giren okutmaları kayıttan düşer; boşalan satır ve cihaz kalkar. Kayıtta hiçbiri yoksa null. `geriAlinanlar`:
 * belgede şimdi geri alınan okutmalar; kayıtta duran geri almaları da düşer, aynı okutma iki kez geri alınmış sayılmaz
 */
export function yazilmayanCikar(onceki: readonly YazilmayanCihaz[] | undefined, girenler: ReadonlySet<string>, geriAlinanlar: ReadonlySet<string> = new Set()): YazilmayanCihaz[] | null {
  const cikar = (x: Iz) => girenler.has(x[0]) || (x[3] !== undefined && geriAlinanlar.has(x[3]));
  if (!onceki?.some((c) => c.izler.some(cikar))) return null;
  return onceki
    .map((eski) => {
      const c = kopya(eski);
      const kalan = c.izler.filter((x) => {
        if (cikar(x)) c.satirlar[x[1]][2] -= x[2];
        return !cikar(x);
      });
      const izli = new Set(kalan.map((x) => x[1]));
      const yeniNo = new Map<number, number>();
      const satirlar = c.satirlar.filter((x, i) => {
        const kalir = x[2] !== 0 || izli.has(i);
        if (kalir) yeniNo.set(i, yeniNo.size);
        return kalir;
      });
      return { ...c, satirlar, izler: kalan.map((x): Iz => (x[3] === undefined ? [x[0], yeniNo.get(x[1])!, x[2]] : [x[0], yeniNo.get(x[1])!, x[2], x[3]])) };
    })
    .filter((c) => c.satirlar.length);
}

/** Yetkiliye gösterilecek bir şey var mı: toplamı sıfırdan farklı satır */
export function yazilmayanVar(kayit: readonly YazilmayanCihaz[] | undefined): boolean {
  return !!kayit?.some((c) => c.satirlar.some((x) => x[2] !== 0));
}
