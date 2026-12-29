import "server-only";

import { and, desc, eq, isNull, ne, notInArray, or, sql } from "drizzle-orm";

import { BITIR_ORNEK_EN_COK, onayBulgulari, oncekiKaydiGereken, yerineGecer, YOLDA_BELGE_EN_COK, type BekleyenTelefon, type BitirNoktalari, type OnayBulgulari, type OncekiKayit, type YoldakiBelgeler } from "@/lib/perakende/onay-noktalari";
import { telefonMu, type OnaySatiri } from "@/lib/perakende/sayim-onay";
import type { BelgeTuru } from "@/lib/perakende/stok-belgesi";
import { schema as s, type DB } from "@/server/db";

import { denemedeKalanlar } from "./deneme-uyarisi";
import { belgeSorulari } from "./sayim-belgeleri";
import { yerdekiStok } from "./sayilmayan-satir";
import type { Belge, Exec } from "./stok-belgesi";
import { stokOzeti } from "./stok-kasa";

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
 * yoksa mal kabul ya da buraya gelen transfer; aynı sıradakilerin yenisi. Kasanın yazmadığı satır sayılmaz. Bölüm sayımının
 * adedi deponun o sayımla yazılan toplamıdır, yalnız sayılan bölümlerinki değil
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
    .selectDistinctOn([sr.urunId], { urunId: sr.urunId, id: t.id, tur: t.tur, adet: sql<number>`coalesce(case when ${sr.bolumHesabi}->'belgeler' is null then coalesce(${sr.bolumHesabi}->>'duzeltilen', ${sr.bolumHesabi}->>'beklenen')::int + ${sr.fark} + coalesce((${sr.bolumHesabi}->>'once')::int, 0) end, ${sr.sayilan})`, an: sql<Date>`coalesce(${t.bittiAt}, ${t.onaylandiAt}, ${t.uygulandiAt})`.mapWith(t.uygulandiAt), burada, yer: d.ad })
    .from(sr)
    .innerJoin(t, eq(t.id, sr.belgeId))
    .leftJoin(d, eq(d.id, t.depoId))
    .where(
      and(
        sql`${sr.urunId} = any(${`{${urunler.join(",")}}`}::int[])`,
        eq(sr.sayilmadi, false),
        eq(sr.kasadaYok, false),
        isNull(sr.uygulanmadi),
        // Sayımın dışında kalan ürün o sayımla stoğa girmedi (./tam-sayim.ts)
        sql`not (${sayim} and ${sr.fark} is null and coalesce(${sr.beklenen} <> ${sr.sayilan}, false))`,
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

/**
 * Belge telefonla sayıldı mı ve son bildiriminde gönderilmemiş okutması olan telefonlar; bekleyenini bildirmeyen cihaz (eski
 * sayfa, kasa) bilinmez, bekleyen sayılmaz
 */
async function belgeninTelefonlari(db: Exec, belgeId: number): Promise<{ telefonla: boolean; bekleyen: BekleyenTelefon[] }> {
  const c = s.magazaStokCihazlari;
  const rows = await db.select().from(c).where(eq(c.belgeId, belgeId)).orderBy(desc(c.sonTemas), c.cihaz, c.kisiId);
  return {
    telefonla: rows.some((x) => telefonMu(x.cihaz)),
    bekleyen: rows.flatMap((x) => (x.kuyrukta ? [{ cihaz: x.cihaz, cihazAdi: x.cihazAdi, kisi: x.kisiAdi, kuyrukta: x.kuyrukta, sonTemas: x.sonTemas.toISOString() }] : [])),
  };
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
  /** Telefonla sayıldı: kart çevrimdışı okutmayı tek satırla söyler (nokta değil) */
  telefonla: boolean;
  /** Yanıtlanmış belge sonradan geri çekildi ya da uygulanmadı: satırlar onaydan önce tazelenir */
  yanitEskidi: boolean;
}

/** Onay bekleyen sayımın noktaları; `satirlar` belgenin bütün satırları, `bilinmeyenler` ürüne bağlanmamış bütün barkodları, `sifirlaBekler` sayim-belgeleri.ts `sifirlamaRakamlari`'nın */
export async function onayNoktalariOku(db: Exec, b: Belge, satirlar: readonly (OnaySatiri & { urunId: number })[], bilinmeyenler: readonly { sayilan: number }[], sifirlaBekler = false): Promise<OkunanNoktalar> {
  const onceki = await oncekiKayitlar(db, b, oncekiKaydiGereken(satirlar));
  const telefon = await belgeninTelefonlari(db, b.id);
  const yolda = await yoldakiBelgeler(db, b);
  const { belgeler: sonraki, eskidi } = await belgeSorulari(db, b);
  return { ...onayBulgulari({ satirlar, onceki, bilinmeyenler, telefonlar: telefon.bekleyen, yolda, sonraki, sifirlaBekler }), onceki, telefonla: telefon.telefonla, yanitEskidi: eskidi };
}

/** Bölüm sayımının onay ekranı: gösterilen ürünlerin önceki belgeleri, bekleyen telefonlar ve yoldaki belgeler; noktaları istemci hesaplar */
export async function onayBaglamiOku(db: Exec, b: Belge, urunler: readonly number[]): Promise<{ onceki: [number, OncekiKayit][]; telefonlar: BekleyenTelefon[]; telefonlaSayildi: boolean; yolda: YoldakiBelgeler }> {
  const [onceki, telefon, yolda] = await Promise.all([oncekiKayitlar(db, b, urunler), belgeninTelefonlari(db, b.id), yoldakiBelgeler(db, b)]);
  return { onceki: [...onceki], telefonlar: telefon.bekleyen, telefonlaSayildi: telefon.telefonla, yolda };
}

/** Süren sayımın Bitir penceresinde onaylayana gösterilenler (yalnız `beklenenGorur`); söylenecek nokta yoksa null */
export async function bitirNoktalari(db: DB, b: Belge): Promise<BitirNoktalari | null> {
  const o = s.magazaStokOkutmalari;
  const u = s.perakendeUrunler;
  const [{ gercek, deneme }, yolda] = await Promise.all([stokOzeti(b.branchId, db), yoldakiBelgeler(db, b)]);
  // Kasa denemedeyken denemenin stoğunu bildirir: sonucu da onunla hesaplar
  const ozet = [gercek, deneme].filter((x) => x?.bakiyeler).sort((x, y) => y!.an.getTime() - x!.an.getTime())[0] ?? null;
  const okutulan = ozet
    ? await db
        .select({ urunId: u.id, ad: u.ad, sayilan: sql<number>`sum(${o.adet})`.mapWith(Number) })
        .from(o)
        .innerJoin(u, eq(u.id, o.urunId))
        .where(eq(o.belgeId, b.id))
        .groupBy(u.id, u.ad)
        // `satirOzeti`'nin kuralı: okutulup geri alınan ürün sayılmamıştır, satırı olmaz
        .having(sql`sum(${o.adet}) <> 0 or bool_or(${o.geriAlinan} is null and not exists (select 1 from ${o} g where g.geri_alinan = ${o}.id))`)
    : [];
  const stokOf = ozet ? yerdekiStok(ozet, b.depoId) : () => null;
  const degisen = okutulan.map((x) => ({ ...x, stok: stokOf(x.urunId) })).filter((x): x is typeof x & { stok: number } => x.stok !== null && x.stok !== x.sayilan);
  const onceki = await oncekiKayitlar(db, b, degisen.map((x) => x.urunId));
  const azalan = degisen.filter((x) => x.sayilan < x.stok && onceki.has(x.urunId)).sort((x, y) => y.stok - y.sayilan - (x.stok - x.sayilan) || x.urunId - y.urunId);
  const artan = degisen.filter((x) => x.sayilan > x.stok && yerineGecer(onceki.get(x.urunId))).length;
  if (!azalan.length && !artan && !yolda.sayi) return null;
  return {
    ...(azalan.length
      ? {
          azalan: {
            urun: azalan.length,
            adet: azalan.reduce((n, x) => n + x.stok - x.sayilan, 0),
            ornekler: azalan.slice(0, BITIR_ORNEK_EN_COK).map((x) => ({ ad: x.ad, stok: x.stok, sayilan: x.sayilan, onceki: onceki.get(x.urunId)! })),
          },
        }
      : {}),
    ...(artan ? { artan: { urun: artan } } : {}),
    ...(yolda.sayi ? { yolda } : {}),
    an: ozet?.an.toISOString() ?? null,
  };
}
