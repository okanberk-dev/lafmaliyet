import "server-only";

import { and, asc, desc, eq, gt, inArray, sql } from "drizzle-orm";

import { isAnaAdmin, yalnizAsilYonetici } from "@/lib/asil-yonetici";
import { magazaHata } from "@/lib/perakende/hata-metin";
import { SILINENLER_GUN, silinenKalanGun, silinenSuresiDoldu, sayimSilinebilir } from "@/lib/perakende/sayim-silme";
import { ACIK_SAYIM_DURUMLARI, type BelgeDurumu } from "@/lib/perakende/stok-belgesi";
import { getDb, schema as s, type DB } from "@/server/db";
import { UserError } from "@/server/user-error";

import { toplamaMi } from "./bolum-sayimi";
import { belgeEtiketi, belgeKapisi, belgeKilitle, bildirimSirasi, gecmiseYaz, kisiKapisi, SILINMEDI, subeKapisi, subeKilitle, type Belge, type Exec, type StokKisisi } from "./stok-belgesi";

/**
 * Sayımı silme ve Silinenler (docs/MAGAZA-STOK.md › Sayımı silme; kurallar src/lib/perakende/sayim-silme.ts). Yalnız asıl yönetici;
 * iş panelin Sayımlar sayfasındadır, geri alınabildiği için Yönetim konsolu istenmez (docs/ROLLER.md). Yazılan yalnız silinme
 * işaretidir: durum, sürüm, okutmalar, satırlar ve stok değişmez, kasa hiçbir şey görmez. Satırı silen yol yoktur
 */

const H = magazaHata.tr.belge;

/** Kişi asıl yönetici mi: hesabın bugünkü rolü ve adresi, oturumunkiler değil */
async function asilKapisi(db: Exec, kisi: StokKisisi): Promise<void> {
  kisiKapisi(kisi, "stok.onay");
  const [u] = await db.select({ role: s.users.role, email: s.users.email, active: s.users.active }).from(s.users).where(eq(s.users.id, kisi.id));
  if (!u?.active || !isAnaAdmin(u)) throw new UserError(yalnizAsilYonetici("sayimSilme"));
}

const sayimMi = (b: Belge): Belge => {
  if (b.tur !== "sayim") throw new UserError(H.yok);
  return b;
};

/** Sayımın silinmesini engelleyen toplama: süren, ya da adetlerini stoğa yazmış olan */
export interface SilmeEngeli {
  neden: "suren" | "yazilan";
  toplama: number;
}

/**
 * Toplanan sayımlar, sayım başına. Sürenin onayı eski sayımları yeniden okur. Yerinin stoğa yazılmış son toplamasındaki sayım
 * silinseydi sonraki toplama onu bulamaz, mallarını sormadan stoktan düşürürdü; toplamanın kendisi silinmişse de. Denemedeki
 * toplama da sayılır: deneme bitince gerçek stok olur
 */
async function engelleriOku(db: Exec, subeId: string): Promise<Map<number, SilmeEngeli>> {
  const t = s.magazaStokBelgeleri;
  const rows = await db
    .select()
    .from(t)
    .where(and(eq(t.branchId, subeId), eq(t.tur, "sayim"), inArray(t.durum, [...ACIK_SAYIM_DURUMLARI, "uygulandi"]), sql`${t.sayimBolumleri}->'toplanan' is not null`))
    .orderBy(asc(t.id));
  const suren = rows.filter((x) => x.durum !== "uygulandi");
  const sonYazilan = new Map(rows.filter((x) => x.durum === "uygulandi").map((x) => [x.depoId, x])).values();
  const out = new Map<number, SilmeEngeli>();
  for (const [neden, l] of [["yazilan", [...sonYazilan]], ["suren", suren]] as const) for (const x of l) if (toplamaMi(x)) for (const y of x.sayimBolumleri.toplanan) out.set(y.belge, { neden, toplama: x.id });
  return out;
}

/** Sayımlar sayfasının "Sil" penceresi: silinemeyen sayımda nedeni yazar */
export async function silmeEngelleri(kisi: StokKisisi, subeId: string, db: DB = getDb()): Promise<Map<number, SilmeEngeli>> {
  await asilKapisi(db, kisi);
  return engelleriOku(db, (await subeKapisi(db, kisi, subeId, false)).id);
}

/**
 * Biten sayımı Silinenler'e taşır; zaten silinmişse bir şey yazmaz. Kilit sırası toplamanınki: şube, bildirim sırası, belge.
 * `uygulandi`: onay penceresi sayımı stoğa yazılmış mı gösterdi; kasanın haberi araya girdiyse silinmez, kişi yeniden bakar
 */
export async function sayimiSil(kisi: StokKisisi, belgeId: number, db: DB = getDb(), uygulandi?: boolean): Promise<{ id: number }> {
  await asilKapisi(db, kisi);
  const { belge } = await belgeKapisi(db, kisi, belgeId, true);
  return db.transaction(async (tx) => {
    await subeKilitle(tx, belge.branchId);
    await bildirimSirasi(tx, belge.branchId);
    const b = sayimMi(await belgeKilitle(tx, belge.id, belge.branchId));
    if (b.silindiAt) return { id: b.id };
    if (!sayimSilinebilir(b.durum)) throw new UserError((b.durum === "onaylandi" ? H.silme.onayli : H.silme.bitmedi)(b.id));
    if (uygulandi !== undefined && uygulandi !== (b.durum === "uygulandi")) throw new UserError(H.silme.durumDegisti);
    const engel = (await engelleriOku(tx, b.branchId)).get(b.id);
    if (engel) throw new UserError(H.silme[engel.neden](engel.toplama));
    await tx.update(s.magazaStokBelgeleri).set({ silindiAt: new Date(), silenId: kisi.id, silenAdi: kisi.name }).where(eq(s.magazaStokBelgeleri.id, b.id));
    await gecmiseYaz(tx, kisi, b.branchId, "Stok sayımı silindi", `${belgeEtiketi(b)}: stok değişmedi, ${SILINENLER_GUN} gün içinde geri alınabilir`);
    return { id: b.id };
  });
}

/** Silinen sayımı listeye döndürür; silinmemişse bir şey yazmaz. Süresi dolan dönmez. Şube kapalıyken de döner: süre işler */
export async function sayimiGeriAl(kisi: StokKisisi, belgeId: number, db: DB = getDb()): Promise<{ id: number }> {
  await asilKapisi(db, kisi);
  const { belge } = await belgeKapisi(db, kisi, belgeId, false);
  return db.transaction(async (tx) => {
    await tx.select({ id: s.branches.id }).from(s.branches).where(eq(s.branches.id, belge.branchId)).for("share");
    await bildirimSirasi(tx, belge.branchId);
    const b = sayimMi(await belgeKilitle(tx, belge.id, belge.branchId));
    if (!b.silindiAt) return { id: b.id };
    if (silinenSuresiDoldu(b.silindiAt)) throw new UserError(H.silme.sureDoldu(SILINENLER_GUN));
    await tx.update(s.magazaStokBelgeleri).set(SILINMEDI).where(eq(s.magazaStokBelgeleri.id, b.id));
    await gecmiseYaz(tx, kisi, b.branchId, "Silinen sayım geri alındı", belgeEtiketi(b));
    return { id: b.id };
  });
}

export interface SilinenSayim {
  id: number;
  durum: BelgeDurumu;
  acildi: string;
  silindi: string;
  kim: string | null;
  kalanGun: number;
}

/** Şubenin geri alınabilen silinmiş sayımları, son silinen önce; süresi dolan yazılmaz */
export async function silinenSayimlar(kisi: StokKisisi, subeId: string, db: DB = getDb()): Promise<SilinenSayim[]> {
  await asilKapisi(db, kisi);
  const sube = await subeKapisi(db, kisi, subeId, false);
  const t = s.magazaStokBelgeleri;
  const rows = await db
    .select({ id: t.id, durum: t.durum, acildi: t.acildiAt, silindi: t.silindiAt, kim: t.silenAdi })
    .from(t)
    .where(and(eq(t.branchId, sube.id), eq(t.tur, "sayim"), gt(t.silindiAt, sql`now() - make_interval(days => ${SILINENLER_GUN})`)))
    .orderBy(desc(t.silindiAt), desc(t.id));
  const simdi = new Date();
  return rows.flatMap((r) => (r.silindi && !silinenSuresiDoldu(r.silindi, simdi) ? [{ id: r.id, durum: r.durum as BelgeDurumu, acildi: r.acildi.toISOString(), silindi: r.silindi.toISOString(), kim: r.kim, kalanGun: silinenKalanGun(r.silindi, simdi) }] : []));
}
