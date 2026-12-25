import "server-only";

import { and, desc, eq, gt, isNull, ne, notInArray, or, sql } from "drizzle-orm";

import { onayBulgulari, oncekiKaydiGereken, YOLDA_BELGE_EN_COK, type BekleyenTelefon, type OnayBulgulari, type OncekiKayit, type YoldakiBelgeler } from "@/lib/perakende/onay-noktalari";
import type { OnaySatiri } from "@/lib/perakende/sayim-onay";
import type { BelgeTuru } from "@/lib/perakende/stok-belgesi";
import { schema as s } from "@/server/db";

import { denemedeKalanlar } from "./deneme-uyarisi";
import type { Belge, Exec } from "./stok-belgesi";

/*
 * Sayım onaylanmadan önce bakılacakların okuması (docs/MAGAZA-STOK.md › Onaylamadan önce bakın; kurallar
 * src/lib/perakende/onay-noktalari.ts). Fark listesi ve onay (src/server/perakende/stok-belgesi.ts) aynı işlevi çağırır: ekranın
 * gösterdiği ile sunucunun istediği aynı. Kapısız iç okuma, yalnız `stok.onay` kapısından geçmiş çağrıda; hiçbir şey yazmaz
 */

/** Denemede uygulanıp gerçek stoğa girmeyen belgeler: stoğu değiştirmiş sayılmazlar */
async function stogaGirmeyenler(db: Exec, subeId: string): Promise<number[]> {
  const t = s.magazaStokBelgeleri;
  const adaylar = await db
    .select({ id: t.id })
    .from(t)
    .where(and(eq(t.branchId, subeId), eq(t.durum, "uygulandi"), eq(t.egitim, true), isNull(t.gercekOlduAt)));
  return [...(await denemedeKalanlar(subeId, adaylar.map((x) => x.id), db))];
}

/**
 * Ürünlerin stoğa daha önce girdiği uygulanmış belge, ürün başına bir tane: önce sayım (bu yerdeki, yoksa başka yerdeki), sayım
 * yoksa mal kabul ya da buraya gelen transfer; aynı sıradakilerin yenisi. Kasanın yazmadığı satır sayılmaz
 */
async function oncekiKayitlar(db: Exec, b: Belge, urunler: readonly number[]): Promise<Map<number, OncekiKayit>> {
  if (!urunler.length) return new Map();
  const t = s.magazaStokBelgeleri;
  const sr = s.magazaStokBelgeSatirlari;
  const d = s.magazaDepolari;
  const girmeyen = await stogaGirmeyenler(db, b.branchId);
  const buraya = sql`${t.tur} = 'transfer' and ${t.hedefDepoId} is not distinct from ${b.depoId}::int`;
  const burada = sql<boolean>`(${t.tur} = 'transfer' or ${t.depoId} is not distinct from ${b.depoId}::int)`;
  const sayim = sql`(${t.tur} = 'sayim')`;
  const rows = await db
    .selectDistinctOn([sr.urunId], { urunId: sr.urunId, id: t.id, tur: t.tur, adet: sr.sayilan, an: sql<Date>`coalesce(${t.bittiAt}, ${t.onaylandiAt}, ${t.uygulandiAt})`.mapWith(t.uygulandiAt), burada, yer: d.ad })
    .from(sr)
    .innerJoin(t, eq(t.id, sr.belgeId))
    .leftJoin(d, eq(d.id, t.depoId))
    .where(
      and(
        sql`${sr.urunId} = any(${`{${urunler.join(",")}}`}::int[])`,
        eq(sr.sayilmadi, false),
        eq(sr.kasadaYok, false),
        isNull(sr.uygulanmadi),
        sql`${sr.karar} is distinct from 'ret'`,
        eq(t.branchId, b.branchId),
        eq(t.durum, "uygulandi"),
        ne(t.id, b.id),
        girmeyen.length ? notInArray(t.id, girmeyen) : undefined,
        or(sayim, eq(t.tur, "mal_kabul"), buraya),
      ),
    )
    .orderBy(sr.urunId, desc(sayim), desc(burada), desc(t.uygulandiAt), desc(t.id));
  return new Map(rows.map((r) => [r.urunId, { id: r.id, tur: r.tur as OncekiKayit["tur"], adet: r.adet, an: r.an.toISOString(), ...(r.burada ? {} : { yer: r.yer }) }]));
}

/** Son bildiriminde gönderilmemiş okutması olan telefonlar; bekleyenini bildirmeyen cihaz (eski sayfa, kasa) bilinmez, sayılmaz */
async function bekleyenTelefonlar(db: Exec, belgeId: number): Promise<BekleyenTelefon[]> {
  const c = s.magazaStokCihazlari;
  const rows = await db.select().from(c).where(and(eq(c.belgeId, belgeId), gt(c.kuyrukta, 0))).orderBy(desc(c.sonTemas), c.cihaz, c.kisiId);
  return rows.map((x) => ({ cihaz: x.cihaz, cihazAdi: x.cihazAdi, kisi: x.kisiAdi, kuyrukta: x.kuyrukta ?? 0, sonTemas: x.sonTemas.toISOString() }));
}

/** Sayımın yerine giren ya da o yerden çıkan, onaylanmış ama kasanın henüz uygulamadığı belgeler; en yenisi başta */
async function yoldakiBelgeler(db: Exec, b: Belge): Promise<YoldakiBelgeler> {
  const t = s.magazaStokBelgeleri;
  const yer = (sutun: typeof t.depoId | typeof t.hedefDepoId) => sql`${sutun} is not distinct from ${b.depoId}::int`;
  const rows = await db
    .select({ id: t.id, tur: t.tur, sayi: sql<number>`count(*) over ()::int` })
    .from(t)
    .where(and(eq(t.branchId, b.branchId), eq(t.durum, "onaylandi"), ne(t.id, b.id), or(yer(t.depoId), and(eq(t.tur, "transfer"), yer(t.hedefDepoId)))))
    .orderBy(desc(t.id))
    .limit(YOLDA_BELGE_EN_COK);
  return { sayi: rows[0]?.sayi ?? 0, belgeler: rows.map((x) => ({ id: x.id, tur: x.tur as BelgeTuru })) };
}

export interface OkunanNoktalar extends OnayBulgulari {
  /** Ürün → stoğa daha önce girdiği belge (bakılan ürünler) */
  onceki: ReadonlyMap<number, OncekiKayit>;
}

/** Onay bekleyen sayımın noktaları; `satirlar` belgenin bütün satırları, `bilinmeyenler` ürüne bağlanmamış bütün barkodları */
export async function onayNoktalariOku(db: Exec, b: Belge, satirlar: readonly (OnaySatiri & { urunId: number })[], bilinmeyenler: readonly { sayilan: number }[]): Promise<OkunanNoktalar> {
  const onceki = await oncekiKayitlar(db, b, oncekiKaydiGereken(satirlar));
  const telefonlar = await bekleyenTelefonlar(db, b.id);
  const yolda = await yoldakiBelgeler(db, b);
  return { ...onayBulgulari({ satirlar, onceki, bilinmeyenler, telefonlar, yolda }), onceki };
}
