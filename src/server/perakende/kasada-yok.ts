import "server-only";

import { and, eq, gt, inArray, isNotNull, sql } from "drizzle-orm";

import { posMenuKasaKey } from "@/lib/menu/pos-menu";
import { bekleyenKasadaYok, tamamlarkenKasadaYok, type KasadaYok, type KasadaYokAdayi, type KasaninBildikleri, type KasayaGitmemeNedeni } from "@/lib/perakende/kasada-yok";
import { perakendeKdv } from "@/lib/perakende/kasa-menu";
import { bakiyeleriOku } from "@/lib/perakende/stok-ozeti";
import { schema as s, type DB } from "@/server/db";

import { kdvVarsayilaniOku } from "./katalog";

/**
 * Belgenin kasada olmayan ürünleri (docs/MAGAZA-STOK.md › Ürünü kasaya inmemiş belge): kasanın son stok bildirimi (denemedeki
 * kasada deneme bildirimi de), ürün listesini son aldığı an ve ürünün kasaya gönderilip gönderilmediği. Kural saf:
 * src/lib/perakende/kasada-yok.ts. Miktar okunmaz ve dönmez: kör sayımın yanıtına da girebilir.
 *
 * Kapısız: yalnız bu dizin, kapıdan sonra çağırır
 */

type Belge = typeof s.magazaStokBelgeleri.$inferSelect;
type Urun = Pick<typeof s.perakendeUrunler.$inferSelect, "id" | "ad" | "fiyat" | "vergiKodu" | "aktif" | "arsivlendiAt" | "updatedAt">;

const u = s.perakendeUrunler;
const URUN = { id: u.id, ad: u.ad, fiyat: u.fiyat, vergiKodu: u.vergiKodu, aktif: u.aktif, arsivlendiAt: u.arsivlendiAt, updatedAt: u.updatedAt };

async function kasaninBildikleri(db: DB, subeId: string): Promise<KasaninBildikleri> {
  const o = s.magazaStokOzetleri;
  const [ozetler, [menu]] = await Promise.all([
    db.select({ an: o.an, bakiyeler: o.bakiyeler }).from(o).where(and(eq(o.branchId, subeId), isNotNull(o.bakiyeler))),
    db.select({ at: sql<string | null>`${s.integrationState.value} ->> 'at'` }).from(s.integrationState).where(eq(s.integrationState.key, posMenuKasaKey(subeId))),
  ]);
  const an = new Date(menu?.at ?? Number.NaN);
  return {
    ozet: ozetler.length ? { an: new Date(Math.max(...ozetler.map((x) => x.an.getTime()))), urunler: new Set(ozetler.flatMap((x) => bakiyeleriOku(x.bakiyeler).map(([id]) => id))) } : null,
    menuAt: Number.isNaN(an.getTime()) ? null : an,
  };
}

/** Ürün kasaya neden hiç gitmez: menü ucunun kuralı (src/lib/perakende/kasa-menu.ts); satışta olmayan yeni ürünü kasa açmaz */
async function adaylar(db: DB, subeId: string, urunler: readonly Urun[]): Promise<KasadaYokAdayi[]> {
  const [[sube], kdv] = await Promise.all([db.select({ country: s.branches.country }).from(s.branches).where(eq(s.branches.id, subeId)), kdvVarsayilaniOku(db, subeId)]);
  const neden = (x: Urun): KasayaGitmemeNedeni | null => {
    if (x.arsivlendiAt) return "arsivde";
    if (!x.aktif) return "satis_disi";
    if (!(x.fiyat > 0)) return "fiyat_sifir";
    const vergi = perakendeKdv(x.vergiKodu, sube?.country ?? null, kdv);
    return vergi.ok ? null : vergi.neden;
  };
  return urunler.map((x) => ({ urunId: x.id, ad: x.ad, guncellendi: x.updatedAt, neden: neden(x) }));
}

/** Kasanın `urun_yok` ile beklettiği belgeler: belge başına kasada olmayan ürünler. Öyle belge yoksa sorgu yok */
// dışa açık: yalnız src/server/perakende/* kullanır
export async function bekleyenlerinKasadaYoklari(db: DB, subeId: string, belgeler: readonly Pick<Belge, "id" | "tur" | "durum" | "kasaDurumNeden" | "kasaDurumSayi">[]): Promise<Map<number, KasadaYok>> {
  const bekleyen = belgeler.filter((b) => b.tur !== "sayim" && b.durum === "onaylandi" && b.kasaDurumNeden === "urun_yok");
  if (!bekleyen.length) return new Map();
  const r = s.magazaStokBelgeSatirlari;
  const [satirlar, bildikleri] = await Promise.all([
    db.select({ belgeId: r.belgeId, ...URUN }).from(r).innerJoin(u, eq(u.id, r.urunId)).where(and(inArray(r.belgeId, bekleyen.map((b) => b.id)), gt(r.sayilan, 0))),
    kasaninBildikleri(db, subeId),
  ]);
  const aday = new Map((await adaylar(db, subeId, [...new Map(satirlar.map((x) => [x.id, x])).values()])).map((x) => [x.urunId, x]));
  return new Map(bekleyen.map((b) => [b.id, bekleyenKasadaYok(satirlar.filter((x) => x.belgeId === b.id).map((x) => aday.get(x.id)!), { ...bildikleri, sayi: b.kasaDurumSayi })]));
}

/** Tamamlanmak üzere olan belgenin (`kalemler`: adedi sıfırdan büyük ürünler) kasada görünmeyen ürünleri; yoksa null */
// dışa açık: yalnız src/server/perakende/* kullanır
export async function tamamlarkenKasadaYoklar(db: DB, subeId: string, urunIdler: readonly number[]): Promise<KasadaYok | null> {
  if (!urunIdler.length) return null;
  const bildikleri = await kasaninBildikleri(db, subeId);
  const olmayan = bildikleri.ozet ? urunIdler.filter((id) => !bildikleri.ozet!.urunler.has(id)) : [];
  if (!olmayan.length) return null;
  const urunler = await db.select(URUN).from(u).where(sql`${u.id} = any(${`{${olmayan.join(",")}}`}::int[])`);
  return tamamlarkenKasadaYok(await adaylar(db, subeId, urunler), bildikleri);
}
