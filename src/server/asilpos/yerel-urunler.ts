import "server-only";

import { eq } from "drizzle-orm";

import {
  baglaHedefleri,
  kasadaVarSatirlari,
  type KasadaVarSatiri,
  type PanelBoy,
  type SaklananYerelUrunler,
} from "@/lib/asilpos/yerel-urunler";
import { createPosMappingIndex } from "@/lib/calc/pos-paste";
import { cleanName, nameKey } from "@/lib/count-item";
import { tl } from "@/lib/format";
import { pendingProposalIssue } from "@/lib/recipe-change";
import { UserError } from "@/server/actions/util";
import { insertProduct } from "@/server/data/product-create";
import { lockNewProducts, pendingNewProposalRows } from "@/server/data/recipe-requests";
import { currentBranchScope } from "@/server/branch-scope";
import { getDb, schema as s, type DB } from "@/server/db";
import { lockMenu } from "@/server/site-menu/sync";

import { readMenuDurumu } from "./menu";
import { readYerelUrunler } from "./yerel-urunler-kayit";
import { writePosMapping } from "./pos-mapping";
import { rematchPosSalesByName } from "./rematch";

/**
 * "Kasada var, panelde yok" (HER-ÜRÜN panel payı; saf kurallar src/lib/asilpos/yerel-urunler.ts; kasa K7). Kasanın gün
 * sonuyla gelen yerel ürün listesi şubenin satırına saklanır; Ürünler › "Kasada var, panelde yok" onu panelin ürünleri ve
 * POS adı hafızasıyla karşılaştırır. "Panele al" ürünü panelde açar ve kasanın satır adlarını ona bağlar (o adla gelmiş
 * ürünsüz satırlar da bağlanır); "Bağla" panelde aynı adla var olan ürüne bağlar. **Kasaya hiçbir şey yazılmaz.**
 */

type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];

export interface KasadaVarSube {
  branchId: string;
  liste: SaklananYerelUrunler;
  satirlar: KasadaVarSatiri[];
  /** Bütün satır adları panelde bağlı olan ürün sayısı */
  bagli: number;
}

/** Ekranın verisi: verilen şubelerin listeleri panelle karşılaştırılmış (liste gelmemiş şube yok) */
export async function loadKasadaVar(branchIds: readonly string[], db: DB = getDb()): Promise<KasadaVarSube[]> {
  if (!branchIds.length) return [];
  const listeler = await readYerelUrunler(db, branchIds);
  if (!listeler.size) return [];
  const [mappings, urunler] = await Promise.all([
    db.select().from(s.posMappings),
    db.select({ id: s.products.id, name: s.products.name, size: s.products.size, active: s.products.active }).from(s.products),
  ]);
  const index = createPosMappingIndex(mappings);
  return branchIds.flatMap((branchId) => {
    const liste = listeler.get(branchId);
    if (!liste) return [];
    const r = kasadaVarSatirlari(branchId, liste, (n) => index.get(n), urunler);
    return [{ branchId, liste, ...r }];
  });
}

/** Ürünler başlığındaki sayaç: panele alınacak ya da bağlanacak ürün sayısı (ikizliler sayılmaz); okunamazsa 0 */
export async function kasadaVarSayisi(branchIds: readonly string[], db: DB = getDb()): Promise<number> {
  try {
    const subeler = await loadKasadaVar(branchIds, db);
    return subeler.reduce((n, x) => n + x.satirlar.filter((r) => r.durum !== "ikiz").length, 0);
  } catch (e) {
    console.error("[kasada var] sayılamadı:", e instanceof Error ? e.message : e);
    return 0;
  }
}

/** Kasanın listesindeki ürünü bulur (şube ve kasa kimliğiyle); yoksa UserError */
async function kasaUrunu(db: DB, branchId: string, kasaId: string) {
  const liste = (await readYerelUrunler(db, [branchId])).get(branchId);
  const urun = liste?.items.find((u) => u.id === kasaId);
  if (!urun) throw new UserError("Bu ürün kasanın son listesinde yok (kasada kaldırılmış ya da adı değişmiş olabilir); sayfayı yenileyin");
  return urun;
}

/** Satır adının hafızası ve o adla gelmiş ürünsüz satırların bağlanması (işlemin içinde); dönen: bağlanan satır sayısı */
async function bindPosName(tx: Tx, posName: string, productId: number, storedNames: string[]): Promise<number> {
  await writePosMapping(tx, posName, productId, false, storedNames);
  return rematchPosSalesByName(tx, posName, { productId, isService: false });
}

export interface PaneleAlInput {
  branchId: string;
  kasaId: string;
  name: string;
  categoryId: number;
  /** Panelde açılacak boylar: kasanın satır adıyla (fiyat kasanın listesinden, istemciden alınmaz) */
  rows: { posName: string; size: PanelBoy }[];
}

export interface PaneleAlResult {
  created: { productId: number; size: PanelBoy; price: number }[];
  /** Ürün şubenin menüsüne girdi mi (kasası menüyü siteden ya da kendisinden alıyorsa); değilse şubesiz açıldı */
  onMenu: boolean;
  /** Bağlanan geçmiş satır sayısı */
  lines: number;
}

/**
 * "Panele al": kasanın yerel ürünü panelde açılır (Ürünler › Yeni ürün'ün kuralıyla: aynı ad + boy ve bekleyen öneri
 * denetimi, kategoriden zayi oranı, fiyat geçmişinin ilk satırı; reçete boş) ve kasanın satır adları ürüne bağlanır, o
 * adlarla gelmiş ürünsüz satırlar da. Fiyat kasanın listesindendir. **Şube:** kasası menüyü siteden (ya da sitesiz şubede
 * kendisinden) alan şubede ürün o şubenin menüsüne girer (kasa panelin listesini okumaz, hiçbir şey değişmez). Kasası menüyü
 * panelden de alan şubede (geçiş dönemi ya da panel) ürün şubesiz açılır: menüye girseydi kasada aynı ürünün panelli ikizi
 * açılırdı; şubesi, kasa yerel ürünü panele bağlayabilince yazılır. İkizli ürün alınmaz (çift ürün olurdu)
 */
export async function paneleAl(user: { name: string; id?: number }, input: PaneleAlInput, db: DB = getDb()): Promise<PaneleAlResult> {
  const urun = await kasaUrunu(db, input.branchId, input.kasaId);
  if (urun.twin) throw new UserError(`“${urun.name}” kasada ${urun.twin.source === "panel" ? "panelden" : "siteden"} gelen “${urun.twin.name}” ile ikiz: panele alınırsa çift ürün olur. Önce kasada yerel kopya gizlenir (AsilPOS Uzaktan › Yerel ikizler)`);
  const name = cleanName(input.name);
  if (name.length < 2) throw new UserError("Ürün adı en az 2 harf olmalı");
  const rows = input.rows.map((r) => {
    const i = urun.posNames.indexOf(r.posName);
    if (i < 0) throw new UserError("Kasanın satır adı değişmiş; sayfayı yenileyin");
    const price = i === 1 ? urun.priceL : urun.price;
    if (price === null) throw new UserError("Kasada bu boyun fiyatı yok; sayfayı yenileyin");
    return { ...r, price };
  });
  if (!rows.length) throw new UserError("En az bir boy seçin");
  if (new Set(rows.map((r) => r.size)).size !== rows.length) throw new UserError("İki satıra aynı boy seçildi");
  const scope = await currentBranchScope();
  const [branch] = await db.select({ id: s.branches.id, active: s.branches.active }).from(s.branches).where(eq(s.branches.id, input.branchId)).limit(1);
  if (!branch?.active) throw new UserError("Şube bulunamadı ya da kapalı");
  const mappings = createPosMappingIndex(await db.select().from(s.posMappings));
  const result = await db.transaction(async (tx) => {
    // Kilit sırası (src/server/menu/sale-items.ts): önce menü kilidi, sonra yeni ürün önerisinin kilidi
    await lockMenu(tx);
    await lockNewProducts(tx);
    const [category] = await tx.select({ id: s.categories.id }).from(s.categories).where(eq(s.categories.id, input.categoryId)).limit(1);
    if (!category) throw new UserError("Kategori bulunamadı; sayfayı yenileyin");
    const sizes = rows.map((r) => r.size);
    // Aynı ad (boyu ne olursa olsun): yeni boy var olan kaleme girip onun şubelerini oynatırdı; "Bağla" ya da Ürünler'den
    const same = (await tx.select({ name: s.products.name, size: s.products.size }).from(s.products)).find((p) => nameKey(p.name) === nameKey(name));
    if (same) throw new UserError(`“${same.name} · ${same.size}” panelde zaten var; yenisini açmak yerine “Bağla” ile ona bağlayın (öbür boyu Ürünler'den açılır)`);
    const pending = pendingProposalIssue(name, sizes, await pendingNewProposalRows(tx, scope, "adsiz"), "önce Onaylar'da onaylayın ya da reddedin");
    if (pending) throw new UserError(pending);
    const { kaynak } = await readMenuDurumu(tx, input.branchId);
    const onMenu = kaynak === "site";
    const created: PaneleAlResult["created"] = [];
    let lines = 0;
    for (const r of rows) {
      const p = await insertProduct(tx, { name, size: r.size, categoryId: input.categoryId, price: r.price }, { changedBy: user.name, changedById: user.id ?? null, branches: onMenu ? [input.branchId] : [] });
      created.push({ productId: p.id, size: r.size, price: r.price });
      lines += await bindPosName(tx, r.posName, p.id, mappings.storedNames(r.posName));
    }
    return { created, onMenu, lines };
  });
  return result;
}

/** "Bağla": kasanın bağsız satır adları panelde aynı adla var olan ürünlere (baglaHedefleri); dönen: bağlanan ad ve satır sayısı */
export async function yereliBagla(input: { branchId: string; kasaId: string }, db: DB = getDb()): Promise<{ names: { posName: string; product: string }[]; lines: number }> {
  const urun = await kasaUrunu(db, input.branchId, input.kasaId);
  const mappingRows = await db.select().from(s.posMappings);
  const index = createPosMappingIndex(mappingRows);
  const acik = urun.posNames.filter((n) => {
    const m = index.get(n);
    return !(m && (m.productId !== null || m.isService));
  });
  if (!acik.length) throw new UserError("Bu ürünün satırları zaten bağlı; sayfayı yenileyin");
  const urunler = await db.select({ id: s.products.id, name: s.products.name, size: s.products.size, active: s.products.active }).from(s.products);
  const key = nameKey(urun.name);
  const hedef = baglaHedefleri(urun, acik, urunler.filter((p) => nameKey(p.name) === key));
  const eksik = hedef.find((h) => h.productId === null);
  if (eksik) throw new UserError(`“${eksik.posName}” için panelde aynı ad ve boyda ürün bulunamadı: Satışlar › Ürünle eşleştir'den elle bağlayın`);
  const byId = new Map(urunler.map((p) => [p.id, p]));
  const lines = await db.transaction(async (tx) => {
    let n = 0;
    for (const h of hedef) n += await bindPosName(tx, h.posName, h.productId!, index.storedNames(h.posName));
    return n;
  });
  return { names: hedef.map((h) => ({ posName: h.posName, product: `${byId.get(h.productId!)!.name} · ${byId.get(h.productId!)!.size}` })), lines };
}

/** İşlem geçmişinin satırı: "Papatya Çayı Tek 90 ₺ (Tuzla kasasından; menüde)" */
export function paneleAlDetay(name: string, branchName: string, r: PaneleAlResult): string {
  const boylar = r.created.map((c) => `${c.size} ${tl(c.price)}`).join(", ");
  return `${name} ${boylar} · ${branchName} kasasından${r.onMenu ? `; ${branchName} menüsünde` : "; şubesiz (kasa menüyü panelden de alıyor)"}${r.lines ? `; ${r.lines} geçmiş satır bağlandı` : ""}; reçete boş`;
}
