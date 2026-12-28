import "server-only";

import { eq, sql } from "drizzle-orm";

import { gecerliYanitlar, sayimdanOnce, sonrakiBelgeler, yanitliRakam, type BelgeYaniti, type SonrakiBelge, type SonrakiSatir } from "@/lib/perakende/sayim-belgeleri";
import { BELGE_DEGISTI } from "@/lib/perakende/sayim-onay";
import { getDb, schema as s, type DB } from "@/server/db";
import { UserError } from "@/server/user-error";

import { subeninOrtakKodlulari } from "./bolum-sayimi";
import { belgeEtiketi, belgeKapisi, belgeKilitle, bildirimSirasi, gecisDenetle, gecmiseYaz, kisiKapisi, subeKilitle, yeniSurumle, type Belge, type EylemSonucu, type Exec, type StokKisisi, type Tx } from "./stok-belgesi";
import { sayimdaAyrilir } from "./tam-sayim";
import { yerde } from "./yer";
import { ms } from "./yer-toplami";

/*
 * Ürünün ilk okutmasından sonra tamamlanan mal belgeleri (docs/MAGAZA-STOK.md › Sayımdan sonra tamamlanan belge; kurallar
 * src/lib/perakende/sayim-belgeleri.ts). Yanıt satırlarda durur (`bolum_hesabi`): fark listesi, özet ve kasaya giden sayım aynı
 * satırdan okur. Kapısız okuma, yalnız `stok.onay` kapısından geçmiş çağrıda
 */

interface Satir {
  urunId: number;
  sayilan: number;
  /** Kasanın bildirdiği beklenen */
  kasa: number;
  yazili: BelgeYaniti[];
  bugunku: SonrakiSatir[];
}

/**
 * Onayla stoğa yazılacak satırlar, ilk okutmalarından sonra bu yere giren ya da buradan çıkan belgeleriyle; belgesi ve yanıtı olmayan
 * satır yoktur. Onaylanıp kasayı bekleyen belge de girer. Bölümlere ayrılmış deponun tam sayımında bitişe kadarki belgeler girmez:
 * onlara tam-sayim.ts bakmıştır. Kodu ortak üründe kasanın farkı iki ürünündür, satırı değiştirilmez
 */
async function satirlariOku(db: Exec, b: Belge): Promise<Satir[]> {
  const ayrilir = await sayimdaAyrilir(db, b);
  const rows = (await db.execute(sql`
    select r.urun_id, u.ad, r.sayilan, coalesce((r.bolum_hesabi->>'beklenen')::int, r.beklenen) kasa, r.bolum_hesabi->'belgeler' yanitlar, x.id belge, x.tur, ${ms(sql`x.an`)} an, x.adet
    from magaza_stok_belge_satirlari r join perakende_urunler u on u.id = r.urun_id
      left join (
        select y.id, y.tur, y.an, c.urun_id, case when y.giris then c.sayilan else -c.sayilan end adet
        from (
          select id, tur, coalesce(onaylandi_at, uygulandi_at) an, tur = 'mal_kabul' or (tur = 'transfer' and ${yerde(sql`hedef_depo_id`, b.depoId)}) giris from magaza_stok_belgeleri
          where branch_id = ${b.branchId} and tur <> 'sayim' and (durum = 'onaylandi' or (durum = 'uygulandi' and egitim is not distinct from ${b.egitim}::boolean))
            and (${yerde(sql`depo_id`, b.depoId)} or (tur = 'transfer' and ${yerde(sql`hedef_depo_id`, b.depoId)}))
        ) y join magaza_stok_belge_satirlari c on c.belge_id = y.id and c.sayilan > 0 and c.uygulanmadi is null
        ${ayrilir ? sql`where y.an > greatest(${b.bittiAt?.toISOString() ?? null}::timestamptz, (select max(o.zaman) from magaza_stok_okutmalari o where o.belge_id = ${b.id} and o.geri_alinan is null))` : sql``}
      ) x on x.urun_id = r.urun_id and x.an > coalesce(r.ilk_okutma, r.son_okutma)
    where r.belge_id = ${b.id} and not r.sayilmadi and not r.kasada_yok and r.karar is distinct from 'ret' and (r.fark is not null or r.bolum_hesabi is not null) and (x.id is not null or r.bolum_hesabi is not null)
    order by r.urun_id, x.an, x.id`)) as unknown as {
    urun_id: number;
    ad: string;
    sayilan: number;
    kasa: number;
    yanitlar: BelgeYaniti[] | null;
    belge: number | null;
    tur: SonrakiSatir["tur"];
    an: number;
    adet: number;
  }[];
  if (!rows.length) return [];
  const ortak = await subeninOrtakKodlulari(db, b.branchId);
  const out = new Map<number, Satir>();
  for (const x of rows) {
    if (ortak.has(x.urun_id) && !x.yanitlar) continue;
    let r = out.get(x.urun_id);
    if (!r) out.set(x.urun_id, (r = { urunId: x.urun_id, sayilan: x.sayilan, kasa: x.kasa, yazili: x.yanitlar ?? [], bugunku: [] }));
    if (x.belge !== null && !ortak.has(x.urun_id)) r.bugunku.push({ urunId: x.urun_id, ad: x.ad, sayilan: x.sayilan, yanitlar: r.yazili, belge: x.belge, tur: x.tur, an: Number(x.an), adet: x.adet });
  }
  return [...out.values()];
}

/** Yazılı yanıtın belgesi artık yok ya da adedi değişti: satırın rakamı eskidir */
const eskidi = (x: Satir) => gecerliYanitlar(x.yazili, x.bugunku).length !== x.yazili.length;

async function yanitlariYaz(tx: Tx, belgeId: number, l: readonly { satir: Satir; yanitlar: BelgeYaniti[] }[]): Promise<void> {
  for (let i = 0; i < l.length; i += 1000) {
    const parti = l.slice(i, i + 1000).map(({ satir: x, yanitlar }) => {
      const r = yanitliRakam(x.kasa, x.sayilan, yanitlar);
      return { u: x.urunId, b: r.beklenen, f: r.fark, h: yanitlar.length ? { beklenen: x.kasa, belgeler: yanitlar } : null };
    });
    await tx.execute(sql`
      update magaza_stok_belge_satirlari r set beklenen = x.b, fark = x.f, bolum_hesabi = x.h
      from jsonb_to_recordset(${JSON.stringify(parti)}::jsonb) x(u int, b int, f int, h jsonb) where r.belge_id = ${belgeId} and r.urun_id = x.u`);
  }
}

export interface BelgeSorulari {
  belgeler: SonrakiBelge[];
  /** Yanıtlanmış bir belge geri çekildi ya da satırı kasada uygulanmadı: onaydan önce satırlar tazelenir (`yanitlariTazele`) */
  eskidi: boolean;
}

/** Onay bekleyen düz sayımın soruları; bölüm sayımının hesabı mal hareketlerini kendisi izler */
export async function belgeSorulari(db: Exec, b: Belge): Promise<BelgeSorulari> {
  if (b.sayimBolumleri) return { belgeler: [], eskidi: false };
  const satirlar = await satirlariOku(db, b);
  return { belgeler: sonrakiBelgeler(satirlar.flatMap((x) => x.bugunku)), eskidi: satirlar.some(eskidi) };
}

/** Yanıtı geçmeyen satırları kasanın bildirdiğine döndürür; belge yeni sürüme geçer, onaylayan yeni rakamı görür */
export async function yanitlariTazele(tx: Tx, b: Belge): Promise<void> {
  const satirlar = await satirlariOku(tx, b);
  await yanitlariYaz(tx, b.id, satirlar.filter(eskidi).map((satir) => ({ satir, yanitlar: gecerliYanitlar(satir.yazili, satir.bugunku) })));
  await surumAtlat(tx, b);
}

async function surumAtlat(tx: Tx, b: Belge): Promise<number> {
  const ys = await yeniSurumle(tx, b.branchId);
  await tx.update(s.magazaStokBelgeleri).set({ ...ys, updatedAt: new Date() }).where(eq(s.magazaStokBelgeleri.id, b.id));
  return ys.surum;
}

/**
 * "Bu belgedeki mal sayılan adetlerin içinde mi?" yanıtı: belgenin sayımdaki bütün ürünlerine yazılır, beklenen ve fark yeniden
 * hesaplanır. Yalnız onay bekleyen sayımda; onaya kadar değiştirilebilir. Yeni sürüm: başka bir yetkilinin açık ekranı eski rakamla
 * onaylayamaz
 */
export async function sayimBelgesiniYanitla(kisi: StokKisisi, belgeId: number, girdi: { belge: number; icinde: boolean; surum?: number | null }, db: DB = getDb()): Promise<EylemSonucu> {
  kisiKapisi(kisi, "stok.onay");
  const { belge } = await belgeKapisi(db, kisi, belgeId, true);
  return db.transaction(async (tx) => {
    await subeKilitle(tx, belge.branchId);
    await bildirimSirasi(tx, belge.branchId);
    const b = await belgeKilitle(tx, belge.id, belge.branchId);
    gecisDenetle(kisi, "onayla", b, girdi.surum);
    const satirlar = b.sayimBolumleri ? [] : await satirlariOku(tx, b);
    const sorulan = satirlar.filter((x) => x.bugunku.some((y) => y.belge === girdi.belge));
    if (!sorulan.length) throw new UserError(BELGE_DEGISTI);
    const yanitlar = satirlar.map((satir) => ({ satir, yanitlar: gecerliYanitlar(satir.yazili, satir.bugunku, girdi) })).filter((x) => x.satir.yazili.length || x.yanitlar.length);
    await yanitlariYaz(tx, b.id, yanitlar);
    const surum = await surumAtlat(tx, b);
    const l = sorulan.map((x) => x.bugunku.find((y) => y.belge === girdi.belge)!);
    const adet = l.reduce((n, x) => n + Math.abs(x.adet), 0);
    const once = sayimdanOnce([girdi.belge, l[0].adet, girdi.icinde ? 1 : 0]);
    await gecmiseYaz(
      tx,
      kisi,
      b.branchId,
      "Sayımda belge yanıtlandı",
      `${belgeEtiketi(b)}: ${belgeEtiketi({ id: girdi.belge, tur: l[0].tur })} ile ${l[0].adet > 0 ? "gelen" : "çıkan"} ${l.length} ürün (${adet} adet) sayılan adetlerin içinde${girdi.icinde ? "" : " değil"}; beklenen ${once ? "bu belgeyle düzeltildi" : "kasanın bildirdiği"}`,
    );
    return { id: b.id, durum: b.durum as EylemSonucu["durum"], surum };
  });
}
