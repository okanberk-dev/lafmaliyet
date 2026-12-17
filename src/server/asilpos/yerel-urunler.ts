import "server-only";

import { and, eq, isNull, ne } from "drizzle-orm";

import {
  baglaHedefleri,
  kasadaVarSatirlari,
  type KasadaVarSatiri,
  type PanelBoy,
  type SaklananYerelUrunler,
} from "@/lib/asilpos/yerel-urunler";
import { createPosMappingIndex, posMatchKey } from "@/lib/calc/pos-paste";
import { cleanName, nameKey } from "@/lib/count-item";
import { tl } from "@/lib/format";
import { pendingProposalIssue } from "@/lib/recipe-change";
import { UserError } from "@/server/actions/util";
import { insertProduct } from "@/server/data/product-create";
import { lockNewProducts, pendingNewProposalRows } from "@/server/data/recipe-requests";
import { currentBranchScope } from "@/server/branch-scope";
import { getDb, schema as s, type DB } from "@/server/db";
import { lockMenu } from "@/server/site-menu/sync";

import { yabanciHaric, yabanciSatirReddi, yabanciSubeler } from "./ad-esleme";
import { readMenuDurumu } from "./menu";
import { readYerelUrunler } from "./yerel-urunler-kayit";
import { writePosMapping } from "./pos-mapping";
import { rematchPosSalesByName } from "./rematch";

/**
 * "Kasada var, panelde yok" (HER-ÜRÜN panel payı; saf kurallar src/lib/asilpos/yerel-urunler.ts; kasa K7). Kasanın gün
 * sonuyla gelen yerel ürün listesi şubenin satırına saklanır; Ürünler › "Kasada var, panelde yok" onu panelin ürünleri ve
 * POS adı hafızasıyla karşılaştırır. "Panele al" ürünü panelde açar ve kasanın satır adlarını ona bağlar (o adla gelmiş
 * ürünsüz satırlar da bağlanır); "Bağla" panelde aynı adla var olan ürüne bağlar. **Kasaya hiçbir şey yazılmaz.** Para
 * birimi ana para birimi olmayan şubenin kasa ürünü panele alınmaz ve bağlanmaz; o şubenin satırları da bağlanmaz (P7;
 * src/lib/ad-esleme.ts).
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

/**
 * Satır adının hafızası ve o adla gelmiş ürünsüz satırların bağlanması (işlemin içinde). POS adı hafızası tektir (şubeye
 * göre değil): aynı adla gelmiş öbür şubenin ürünsüz satırları da bağlanır; dönen `diger` onların sayısıdır (bildirim
 * söyler). Dönen: bağlanan satır sayısı
 */
async function bindPosName(tx: Tx, posName: string, productId: number, storedNames: string[], branchId: string): Promise<{ lines: number; diger: number }> {
  await writePosMapping(tx, posName, productId, false, storedNames);
  const d = s.posDailySales;
  const key = posMatchKey(posName);
  // Perakende kimliği taşıyan mağaza satırı (KP-20b) bağlanmaz (rematch.ts), sayılmaz da
  const open = await tx
    .select({ posName: d.posName, branchId: d.branchId })
    .from(d)
    .where(and(isNull(d.productId), eq(d.isService, false), isNull(d.perakendeKimligi), ne(d.branchId, branchId), yabanciHaric(d.branchId, await yabanciSubeler(tx))));
  const diger = open.filter((r) => posMatchKey(r.posName) === key).length;
  const lines = await rematchPosSalesByName(tx, posName, { productId, isService: false });
  return { lines, diger: Math.min(diger, lines) };
}

/** POS adı hafızasında bir ürüne ya da HİZMET'e bağlı mı */
const bagliMi = (m: { productId: number | null; isService: boolean } | undefined) => Boolean(m && (m.productId !== null || m.isService));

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
  /** Bunlardan öbür şubelerin satırı (POS adı hafızası tek; aynı adla gelen her şubenin ürünsüz satırı bağlanır) */
  digerSube: number;
  /** Kasada Tükendi ya da gizli: ürün panelin müşteri menüsünde (QR) gösterilmeden açıldı */
  menudeGizli: boolean;
}

/**
 * "Panele al": kasanın yerel ürünü panelde açılır (Ürünler › Yeni ürün'ün kuralıyla: aynı ad + boy ve bekleyen öneri
 * denetimi, kategoriden zayi oranı, fiyat geçmişinin ilk satırı; reçete boş) ve kasanın satır adları ürüne bağlanır, o
 * adlarla gelmiş ürünsüz satırlar da. Fiyat kasanın listesindendir. **Şube:** kasası menüyü siteden (ya da sitesiz şubede
 * kendisinden) alan şubede ürün o şubenin menüsüne girer (kasa panelin listesini okumaz, hiçbir şey değişmez). Kasası menüyü
 * panelden de alan şubede (geçiş dönemi ya da panel) ürün şubesiz açılır: menüye girseydi kasada aynı ürünün panelli ikizi
 * açılırdı; şubesi, kasa yerel ürünü panele bağlayabilince yazılır. İkizli ürün alınmaz (çift ürün olurdu); POS adı
 * hafızasında zaten bir ürüne ya da HİZMET'e bağlı satır adı da (kilit altında okunur; hafızası yeni ürüne taşınır, aynı
 * ürün ikiye bölünürdü). Kasada Tükendi ya da gizli ürün müşteri menüsünde (showOnMenu) gösterilmeden açılır. Hafıza
 * tektir: aynı adla gelmiş öbür şubenin ürünsüz satırları da bağlanır (sonuçta `digerSube`).
 */
export async function paneleAl(user: { name: string; id?: number }, input: PaneleAlInput, db: DB = getDb()): Promise<PaneleAlResult> {
  yabanciSatirReddi(await yabanciSubeler(db), [input.branchId]);
  const urun = await kasaUrunu(db, input.branchId, input.kasaId);
  if (urun.twin)
    throw new UserError(
      `“${urun.name}” kasada ${urun.twin.source === "panel" ? "panelden" : "siteden"} gelen “${urun.twin.name}” ile ikiz: panele alınırsa çift ürün olur. Satır adlarını Satışlar › Ürünle eşleştir'den ikizin panel ürününe bağlayın (kasada yerel kopyayı gizlemek bu satırı düşürmez)`,
    );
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
  const result = await db.transaction(async (tx) => {
    // Kilit sırası (src/server/menu/sale-items.ts): önce menü kilidi, sonra yeni ürün önerisinin kilidi
    await lockMenu(tx);
    await lockNewProducts(tx);
    // İstenen satır adı zaten bir ürüne ya da HİZMET'e bağlıysa açılmaz: hafızası yeni ürüne taşınır, aynı ürün ikiye
    // bölünürdü (bayat sayfa, iki sekme, Tümü'de iki şubenin aynı adı, adı değiştirilmiş istek). Kilit altında okunur
    const mappings = createPosMappingIndex(await tx.select().from(s.posMappings));
    const bagli = rows.find((r) => bagliMi(mappings.get(r.posName)));
    if (bagli) {
      const m = mappings.get(bagli.posName)!;
      const hedef = m.productId !== null ? (await tx.select({ name: s.products.name, size: s.products.size }).from(s.products).where(eq(s.products.id, m.productId)).limit(1))[0] : undefined;
      throw new UserError(
        `Kasanın “${bagli.posName}” satırı panelde zaten ${m.isService ? "HİZMET'e" : hedef ? `“${hedef.name} · ${hedef.size}” ürününe` : "bir ürüne"} bağlı: Panele al yalnız bağsız satırları açar. Sayfayı yenileyin; aynı ürünse öbür satırı Satışlar › Ürünle eşleştir'den ona bağlayın`,
      );
    }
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
    // Kasada Tükendi ya da gizli ürün panelin müşteri menüsünde (QR) görünmesin; ürün yine aktif (satışları yazılır)
    const menudeGizli = urun.hidden || !urun.active;
    const created: PaneleAlResult["created"] = [];
    let lines = 0;
    let digerSube = 0;
    for (const r of rows) {
      const p = await insertProduct(tx, { name, size: r.size, categoryId: input.categoryId, price: r.price }, { changedBy: user.name, changedById: user.id ?? null, branches: onMenu ? [input.branchId] : [] });
      if (menudeGizli) await tx.update(s.products).set({ showOnMenu: false }).where(eq(s.products.id, p.id));
      created.push({ productId: p.id, size: r.size, price: r.price });
      const b = await bindPosName(tx, r.posName, p.id, mappings.storedNames(r.posName), input.branchId);
      lines += b.lines;
      digerSube += b.diger;
    }
    return { created, onMenu, lines, digerSube, menudeGizli };
  });
  return result;
}

/** "Bağla": kasanın bağsız satır adları panelde aynı adla var olan ürünlere (baglaHedefleri); dönen: bağlanan ad ve satır sayısı */
export async function yereliBagla(input: { branchId: string; kasaId: string }, db: DB = getDb()): Promise<{ names: { posName: string; product: string }[]; lines: number; digerSube: number }> {
  yabanciSatirReddi(await yabanciSubeler(db), [input.branchId]);
  const urun = await kasaUrunu(db, input.branchId, input.kasaId);
  const mappingRows = await db.select().from(s.posMappings);
  const index = createPosMappingIndex(mappingRows);
  const acik = urun.posNames.filter((n) => !bagliMi(index.get(n)));
  if (!acik.length) throw new UserError("Bu ürünün satırları zaten bağlı; sayfayı yenileyin");
  const urunler = await db.select({ id: s.products.id, name: s.products.name, size: s.products.size, active: s.products.active }).from(s.products);
  const key = nameKey(urun.name);
  const hedef = baglaHedefleri(urun, acik, urunler.filter((p) => nameKey(p.name) === key));
  const eksik = hedef.find((h) => h.productId === null);
  if (eksik) throw new UserError(`“${eksik.posName}” için panelde aynı ad ve boyda ürün bulunamadı: Satışlar › Ürünle eşleştir'den elle bağlayın`);
  const byId = new Map(urunler.map((p) => [p.id, p]));
  const { lines, digerSube } = await db.transaction(async (tx) => {
    let n = 0;
    let diger = 0;
    for (const h of hedef) {
      const b = await bindPosName(tx, h.posName, h.productId!, index.storedNames(h.posName), input.branchId);
      n += b.lines;
      diger += b.diger;
    }
    return { lines: n, digerSube: diger };
  });
  return { names: hedef.map((h) => ({ posName: h.posName, product: `${byId.get(h.productId!)!.name} · ${byId.get(h.productId!)!.size}` })), lines, digerSube };
}

/** İşlem geçmişinin satırı: "Papatya Çayı Tek 90 ₺ (Tuzla kasasından; menüde)" */
export function paneleAlDetay(name: string, branchName: string, r: PaneleAlResult): string {
  const boylar = r.created.map((c) => `${c.size} ${tl(c.price)}`).join(", ");
  return `${name} ${boylar} · ${branchName} kasasından${r.onMenu ? `; ${branchName} menüsünde` : "; şubesiz (kasa menüyü panelden de alıyor)"}${r.menudeGizli ? "; kasada Tükendi ya da gizli, müşteri menüsünde gösterilmiyor" : ""}${r.lines ? `; ${r.lines} geçmiş satır bağlandı${r.digerSube ? ` (${r.digerSube} tanesi başka şubenin)` : ""}` : ""}; reçete boş`;
}
