import "server-only";

import { and, eq, inArray, isNull, sql } from "drizzle-orm";

import { hasFeature } from "@/lib/branch-features";
import { magazaHata } from "@/lib/perakende/hata-metin";
import { magazaKacakRaporu, type MagazaHareketi, type MagazaKacakRaporu } from "@/lib/perakende/kacak";
import { saatDilimiOf } from "@/lib/perakende/urun-ekrani";
import { isTuruOf } from "@/lib/sube-tipi";
import { getDb, schema as s, type DB } from "@/server/db";
import { UserError } from "@/server/user-error";

import { okunanFark } from "./tam-sayim";

/**
 * Mağazanın kaçak raporunun okuması (PN13, K-13; docs/RAPORLAR.md › Kaçak raporu › Mağazada; hesap
 * src/lib/perakende/kacak.ts). Kafenin raporunun (src/server/data/kacak.ts) mağazadaki karşılığı: reçete ve hammadde yerine
 * mağazanın sayımları ve kasanın beklenen stoğu. Yalnız okur; yalnız yönetici (Raporlar sayfası requireAdmin; tutar KP-56 S5
 * gereği yalnız yöneticide). Çağıran şubenin iş türünü perakende bilerek çağırır; kafe şubesinde ve kütükte olmayan şubede
 * hata (kafe şubesinde mağaza tablosu okunmaz).
 *
 * Ay: sayımın bitiş anı (yoksa onay anı) şubenin saat diliminde. Rapora onaylanmış ya da kasada uygulanmış, deneme kipinde
 * olmayan, açılış sayımı olmayan sayımlar girer (açılış sayımının beklenen stoğu yoktur: farkı kayıp değil başlangıçtır).
 * Seçicide bu sayımların ayları; ay verilmezse son ay. Değer ürünün bugünkü alış maliyetiyle (sayım ekranının kuralı).
 */

export type MagazaKacakDurumu =
  /** Rapor var */
  | "ok"
  /** Şubede stok kapalı: sayım yok */
  | "stok-kapali"
  /** Seçilen ayda rapora girecek sayım yok */
  | "sayim-yok";

export interface MagazaKacakVerisi {
  ay: string;
  durum: MagazaKacakDurumu;
  subeAdi: string;
  /** Rapora girecek sayımı olan aylar (artan) */
  aylar: string[];
  rapor: MagazaKacakRaporu | null;
}

/** Rapora giren sayımın durumları (geri çekilen, iptal ve süren sayım girmez) */
const SAYIM_SONU = ["onaylandi", "uygulandi"] as const;
/** Ayın hareketine giren mal kabul ve stok çıkışı durumları */
const FIS_SONU = ["onaylandi", "uygulandi"] as const;

/** Anın ayı şubenin saat diliminde (YYYY-MM) */
export function ayOf(an: Date, saatDilimi: string): string {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: saatDilimi, year: "numeric", month: "2-digit" }).formatToParts(an);
  return `${p.find((x) => x.type === "year")?.value}-${p.find((x) => x.type === "month")?.value}`;
}

export async function magazaKacakOku(subeId: string, ay: string | null, now: Date = new Date(), db: DB = getDb()): Promise<MagazaKacakVerisi> {
  const [sube] = await db
    .select({ id: s.branches.id, name: s.branches.name, kind: s.branches.kind, active: s.branches.active, features: s.branches.features, country: s.branches.country, businessType: s.branches.businessType })
    .from(s.branches)
    .where(eq(s.branches.id, subeId));
  if (!sube || isTuruOf(sube.businessType) !== "perakende") throw new UserError(magazaHata.tr.ozet.kacakYalnizMagaza);
  const saatDilimi = saatDilimiOf(sube.country);
  const bosVeri = { subeAdi: sube.name, aylar: [] as string[], rapor: null };
  if (!hasFeature(sube, "stok")) return { ...bosVeri, ay: ay ?? ayOf(now, saatDilimi), durum: "stok-kapali" };

  const b = s.magazaStokBelgeleri;
  const sr = s.magazaStokBelgeSatirlari;
  const sayimlar = await db
    .select({ id: b.id, bitti: b.bittiAt, onay: b.onaylandiAt, sayilmayanlar: b.sayilmayanlar })
    .from(b)
    .where(and(eq(b.branchId, sube.id), eq(b.tur, "sayim"), inArray(b.durum, [...SAYIM_SONU]), sql`${b.egitim} is distinct from true`, eq(b.acilis, false)));
  const ayli = sayimlar.flatMap((x) => {
    const an = x.bitti ?? x.onay;
    return an ? [{ id: x.id, ay: ayOf(an, saatDilimi), sifirla: x.sayilmayanlar === "sifirla" }] : [];
  });
  const aylar = [...new Set(ayli.map((x) => x.ay))].sort();
  const secilen = ay ?? aylar[aylar.length - 1] ?? ayOf(now, saatDilimi);
  const ayinSayimlari = ayli.filter((x) => x.ay === secilen);
  const belgeIds = ayinSayimlari.map((x) => x.id);
  // Onayda Sıfırla seçilen sayımlar: sayılmayan ürünün stoğu 0'a çekildi, kaybı rapora girer (src/lib/perakende/kacak.ts)
  const sifirlayan = new Set(ayinSayimlari.filter((x) => x.sifirla).map((x) => x.id));
  if (!belgeIds.length) return { ...bosVeri, aylar, ay: secilen, durum: "sayim-yok" };

  const satirlar = await db
    .select({ belgeId: sr.belgeId, urunId: sr.urunId, sayilan: sr.sayilan, beklenen: sr.beklenen, fark: okunanFark, sayilmadi: sr.sayilmadi, kasadaYok: sr.kasadaYok, karar: sr.karar })
    .from(sr)
    .where(inArray(sr.belgeId, belgeIds));
  const urunIds = [...new Set(satirlar.map((x) => x.urunId))];
  const t = s.perakendeUrunler;
  const p = s.posDailySales;
  // İş günü metni (YYYY-MM-DD): ayın günleri
  const ayinGunu = sql`${p.date} like ${`${secilen}-%`}`;
  const [urunler, satislar, bagsiz, fisler] = await Promise.all([
    urunIds.length
      ? db
          .select({ id: t.id, ad: t.ad, sku: t.sku, maliyet: t.alisMaliyeti })
          .from(t)
          .where(and(eq(t.branchId, sube.id), inArray(t.id, urunIds)))
      : Promise.resolve([]),
    // Satış (KP-20b): gün alımında perakende kimliğiyle şubenin kataloğuna bağlanan satırlar
    urunIds.length
      ? db
          .select({ urunId: p.perakendeUrunId, adet: sql<number>`coalesce(sum(${p.qty}), 0)::float8` })
          .from(p)
          .where(and(eq(p.branchId, sube.id), ayinGunu, inArray(p.perakendeUrunId, urunIds)))
          .groupBy(p.perakendeUrunId)
      : Promise.resolve([]),
    // Kataloğa bağlanmamış satış satırları (kimliksiz ya da reddedilmiş kimlik; hizmet satırı ürün değildir)
    db
      .select({ ad: p.posName, satir: sql<number>`count(*)::int` })
      .from(p)
      .where(and(eq(p.branchId, sube.id), ayinGunu, isNull(p.perakendeUrunId), eq(p.isService, false)))
      .groupBy(p.posName)
      .orderBy(sql`count(*) desc`, p.posName),
    urunIds.length
      ? db
          .select({ tur: b.tur, urunId: sr.urunId, adet: sql<number>`coalesce(sum(${sr.sayilan}), 0)::int` })
          .from(sr)
          .innerJoin(b, eq(b.id, sr.belgeId))
          .where(
            and(
              eq(b.branchId, sube.id),
              inArray(b.tur, ["mal_kabul", "cikis"]),
              inArray(b.durum, [...FIS_SONU]),
              sql`${b.egitim} is distinct from true`,
              sql`to_char(${b.onaylandiAt} at time zone ${saatDilimi}, 'YYYY-MM') = ${secilen}`,
              inArray(sr.urunId, urunIds),
            ),
          )
          .groupBy(b.tur, sr.urunId)
      : Promise.resolve([]),
  ]);
  const hareketler = new Map<number, MagazaHareketi>();
  const hareketOf = (id: number) => {
    const h = hareketler.get(id) ?? { malKabul: 0, satis: 0, cikis: 0 };
    hareketler.set(id, h);
    return h;
  };
  for (const x of satislar) if (x.urunId !== null) hareketOf(x.urunId).satis += Number(x.adet);
  for (const x of fisler) {
    if (x.tur === "mal_kabul") hareketOf(x.urunId).malKabul += Number(x.adet);
    else hareketOf(x.urunId).cikis += Number(x.adet);
  }
  const rapor = magazaKacakRaporu(
    secilen,
    satirlar.map((x) => ({ ...x, sifirla: sifirlayan.has(x.belgeId) })),
    urunler.map((u) => ({ id: u.id, ad: u.ad, sku: u.sku, maliyet: u.maliyet })),
    hareketler,
    { satir: bagsiz.reduce((a, x) => a + Number(x.satir), 0), adlar: bagsiz.map((x) => x.ad) },
  );
  return { ...bosVeri, aylar, ay: secilen, durum: "ok", rapor };
}
