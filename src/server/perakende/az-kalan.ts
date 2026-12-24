import "server-only";

import { and, eq, isNull } from "drizzle-orm";

import { STORE_LOW_STOCK_GROUP } from "@/lib/branch-settings/groups";
import { AZ_VARSAYILAN_HATASI, magazaAzEsigiGecerli, STOK_AZ_ESIGI } from "@/lib/perakende/az-kalan";
import { logSetting, putBranchSetting } from "@/server/branch-settings";
import { getDb, schema as s, type DB } from "@/server/db";
import { touchBranchMenu } from "@/server/menu/sale-items";
import { UserError } from "@/server/user-error";

import { kapi, subeKilitle, type KatalogKisisi } from "./katalog";

/**
 * Mağazanın varsayılan az kalan eşiği (docs/MAGAZA-STOK.md › Az kalan eşiği; şube ayarı `magaza.az-kalan`): kendi eşiği
 * yazılmamış ürünler bununla az kalan sayılır. Okuma mağaza kapısından geçmiş ekranlarda (Stok özeti, ürün formu, toplu
 * işlem); kafede hiç okunmaz. Yazma `katalog.yonet` ile, yalnız kişinin kendi mağazasında. Kasaya menü
 * kaleminin `azEsigi` alanıyla gider: varsayılan değişince menü işareti aynı işlemde oynar, ürünlerin sürümü artmaz.
 */

type Exec = DB | Parameters<Parameters<DB["transaction"]>[0]>[0];

export interface AzVarsayilani {
  /** Geçen varsayılan eşik */
  esik: number;
  /** Mağaza kendisi mi seçti (seçmediyse panelin varsayılanı geçer) */
  secildi: boolean;
}

/** Kapısız: yalnız kapıdan geçmiş mağaza okumaları çağırır */
// dışa açık: yalnız src/server/perakende/* kullanır
export async function azVarsayilaniOku(db: Exec, subeId: string): Promise<AzVarsayilani> {
  const bs = s.branchSettings;
  const [r] = await db
    .select({ value: bs.value })
    .from(bs)
    .where(and(eq(bs.branchId, subeId), eq(bs.grp, STORE_LOW_STOCK_GROUP.id), isNull(bs.sameAs)));
  const v = r?.value;
  const { varsayilan } = STORE_LOW_STOCK_GROUP.read(v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {}, {});
  return { esik: varsayilan ?? STOK_AZ_ESIGI, secildi: varsayilan !== null };
}

/** Ürün formunun ve toplu işlemin göstereceği varsayılan (kapı `katalog.yonet`) */
export async function magazaAzVarsayilani(kisi: KatalogKisisi, subeId: string, db: DB = getDb()): Promise<AzVarsayilani> {
  const sube = await kapi(db, kisi, subeId, false);
  return azVarsayilaniOku(db, sube.id);
}

/**
 * Mağazanın varsayılanını yazar (Stok özeti ekranı). Tek işlem: şubenin satırı kilitlenir ve yeniden denetlenir (iş türü,
 * açıklık), ayar ve işlem geçmişine "Şube ayarı" satırı yazılır. Aynı değer yazılmaz
 */
export async function magazaAzVarsayilaniYaz(kisi: KatalogKisisi, subeId: string, esik: unknown, db: DB = getDb()): Promise<{ degisti: boolean; esik: number }> {
  const sube = await kapi(db, kisi, subeId, true);
  if (!magazaAzEsigiGecerli(esik)) throw new UserError(AZ_VARSAYILAN_HATASI);
  return db.transaction(async (tx) => {
    const b = await subeKilitle(tx, sube.id, "no key update");
    const once = await azVarsayilaniOku(tx, b.id);
    if (once.esik === esik) return { degisti: false, esik };
    await putBranchSetting(tx, STORE_LOW_STOCK_GROUP, b.id, { varsayilan: esik }, kisi.name);
    await touchBranchMenu(tx, [b.id]);
    await logSetting(tx, { id: kisi.id, name: kisi.name }, "Şube ayarı", `${b.name} · ${STORE_LOW_STOCK_GROUP.label}: ${once.esik} → ${esik}`, b.id);
    return { degisti: true, esik };
  });
}
