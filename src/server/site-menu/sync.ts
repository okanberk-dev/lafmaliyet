import "server-only";

import { and, eq, isNotNull, sql, type SQL } from "drizzle-orm";
import { cache } from "react";

import { anaSatirlariKapat, boyTabani, canliAnaSatirlar, cekmeSatirlari, yanitAnaSatirlari } from "@/lib/menu/ana-sube-plani";
import { siteKopyaFarki } from "@/lib/menu/site-aynasi";
import { HOME_BRANCH_ID } from "@/lib/prices/branch";
import { sitePriceRecord } from "@/lib/prices/history";
import {
  changeText,
  freshStamps,
  planMenuSync,
  planSummary,
  staleItemIds,
  type BrokenLink,
  type LinkedRow,
  type MenuSyncPlan,
  type PushedStamps,
  type UnlinkedRow,
} from "@/lib/site-menu/plan";
import { keptPlansText } from "@/lib/site-menu/link-prices";
import { pullFailureMessage, type PushFailure } from "@/lib/site-menu/push";
import { parseSiteMenuList, SiteMenuFormatError, type SiteBranchPrice, type SiteCategory, type SiteMenuItem, type SiteMenuList } from "@/lib/site-menu/schema";
import { toMinor, type SiteMenuSlot } from "@/lib/site-menu/slot";
import { logActivity } from "@/server/actions/log";
import { isaretleriIslemdenSonraTasi } from "@/server/asilpos/menu-isareti-tasiyici";
import { withPassiveRelist } from "@/server/data/ingredient-usage";
import { getDb, schema as s } from "@/server/db";
import { yazmaAcikOlmali } from "@/server/db/tasiniyor";
import { anaPlanIsaretle, mirrorSiteArchived, mirrorSiteBranches, mirrorSiteBranchPrices, mirrorSiteNames, sitePlansKeptOnUnlink, syncSaleItems, touchSiteCopy, type KeptSitePlan } from "@/server/menu/sale-items";
import { recordPriceChange } from "@/server/prices/record";
import { signedSiteFetch, siteLinkSecret, siteUrl } from "@/server/site-link";

/**
 * laffogato.net menüsü → panel: sitenin bütün kalemlerini imzalı çeker (GET /api/panel/menu) ve bağlı ürünlere
 * uygular (src/lib/site-menu/plan.ts). Ne zaman: sitenin pingi (/api/menu/ping), Ürünler sayfası açılınca (son
 * denemeden 5 dakika geçtiyse), günlük iş ve "Siteyle eşitle". Karaoke eşitlemesi gibi tek işlemde ve danışma
 * kilidiyle yazar; eski bir yanıt yenisinin (ya da sonraki bir panel yazımının) üstüne yazılmaz. Sonuç
 * integration_state'te: `menu_sync` (durum), `menu_site_items` (son listenin kopyası; ekranlar siteye gitmeden
 * kalemin adını, fiyatını ve durumunu gösterir) ve `menu_site_branch_prices` (sitenin şube fiyatı satırları; Fiyatlar ›
 * Şube fiyatı ve Eski fiyattan satılanlar okur, src/lib/prices/branch.ts). Ayrıntı: docs/SITE-MENU.md.
 */

type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];
type Exec = { execute: (query: SQL) => Promise<unknown> };

const STATE_KEY = "menu_sync";
const ITEMS_KEY = "menu_site_items";
const BRANCH_PRICES_KEY = "menu_site_branch_prices";
/** Sayfa açılışında site en çok bu kadar sürede bir sorulur (ping kaçtıysa) */
const PAGE_SYNC_INTERVAL_MS = 5 * 60_000;
/** Sitede silindiği için bağlantısı kaldırılan satırların raporu en çok bu kadar tutulur */
const UNLINKED_KEEP = 20;
/** İşlem geçmişinde sitenin yaptığı değişikliklerin "kullanıcısı" */
export const SITE_ACTOR = { name: "laffogato.net" };

export interface MenuSyncState {
  /** Son çekme denemesi (başarılı ya da değil) */
  lastPullAt: string | null;
  /** Son başarılı çekme */
  lastOkAt: string | null;
  lastError: string | null;
  /** Sitenin son pingi */
  lastPingAt: string | null;
  /** Uygulanan son listenin ya da panel yazımının site saati (eski yanıt yenisinin üstüne yazılmasın) */
  lastSiteNow: string | null;
  /** Son başarılı çekmede değişen panel satırı (fiyat, menü durumu ya da kaldırılan bağlantı) */
  changedRows: number | null;
  /** Bir şey değiştiren son çekme ve değişiklikleri */
  lastChangedAt: string | null;
  lastChanges: { productId: number; label: string; text: string }[];
  /** Kopuk bağlantılar (L yuvası, kalem sitede tek boy) */
  broken: BrokenLink[];
  /** Kalem sitede silindiği için bağlantısı kaldırılan satırlar, yeniden eskiye */
  unlinked: (UnlinkedRow & { at: string })[];
  /** Son listedeki kalem sayısı */
  itemCount: number | null;
  /** Panelin son bir saatte siteye yazdığı kalemlerin sitedeki zamanı: bundan eski liste o kalemi geri almaz */
  pushed: PushedStamps;
  /**
   * Son başarılı çekmede site yazma ucunda `expect`'i duyurdu (`writes.expect`): panel → site yazımı beklenen değeri
   * gönderir (src/server/site-menu/push.ts). Eski sitede false: yazım bugünkü gibi `expect`'siz
   */
  writesExpect: boolean;
  /**
   * Son başarılı çekmede site yazma ucunda şube fiyatını duyurdu (`writes.branchPrice`): Fiyatlar şube fiyatı yazımını
   * önerir (src/server/prices/branch-write.ts). Eski sitede false: Şube seçimi ve yazımı yok
   */
  writesBranchPrice: boolean;
  /**
   * Son başarılı çekmede site ana şubeye (Tuzla) de zamanlı fiyat satırını duyurdu (`writes.homeBranchPrice`, site
   * #337): Fiyatlar › Şube fiyatı Tuzla'da ileri bir an önerir. Eski sitede false: Tuzla'da yalnız "Hemen" (taban)
   */
  writesHomeBranchPrice: boolean;
  /**
   * Son başarılı çekmede site kalem açma ucunu duyurdu (`writes.create`): Ürünler › Yeni ürün "Sitede de satılsın"ı
   * gösterir (src/server/site-menu/create.ts). Eski sitede false: seçenek yok, eylem de reddeder
   */
  writesCreate: boolean;
  /**
   * Son başarılı çekmede site yazma ucunda kalemin adını duyurdu (`writes.name`, 29 Kas 2026): ürün kartı "Sitedeki
   * adı"nı ve Site menüsü "ModPOS adları"nı gösterir (src/server/site-menu/rename.ts). Eski sitede false
   */
  writesName: boolean;
  /** Uygulamanın ve webin şubesi (sitenin `homeBranch`'i); eski sitede null */
  homeBranch: string | null;
  /** Sitenin kategorileri (`categories`), menü sırasıyla: Yeni ürün'ün "Sitenin kategorisi" listesi; eski sitede boş */
  siteCategories: SiteCategory[];
  /**
   * Son başarılı çekmede site yazma ucunda kalemin şubesini duyurdu (`writes.listed`, P5): ürün kartı "Müşteri menüsünde
   * de göster"i ana şube dışındaki site şubesi için gösterir (src/server/site-menu/listed.ts). Eski sitede false
   */
  writesListed: boolean;
  /**
   * Son başarılı çekmede site kalem açma ucunda `branches`'ı duyurdu (`writes.createBranches`, P5): Yeni ürün Marina'ya
   * özel ürünü sitede yalnız Marina'da açar. Eski sitede false: seçenek yalnız ana şube seçiliyken
   */
  writesCreateBranches: boolean;
  /**
   * Son başarılı çekmede site yazma ucunda `archived`'ı duyurdu (`writes.archive`, S4): ürün kartı "Menüden kaldır" /
   * "Menüye geri koy"u bağlı kalem için açar (src/server/site-menu/item-writes.ts, P10). Eski sitede false
   */
  writesArchive: boolean;
  /**
   * Son başarılı çekmede site yazma ucunda kalemin kategorisini duyurdu (`writes.category`, S5): ürün kartı "Menü
   * kategorisi"ni bağlı kalem için açar (P10). Eski sitede false
   */
  writesCategory: boolean;
}

const EMPTY: MenuSyncState = {
  lastPullAt: null,
  lastOkAt: null,
  lastError: null,
  lastPingAt: null,
  lastSiteNow: null,
  changedRows: null,
  lastChangedAt: null,
  lastChanges: [],
  broken: [],
  unlinked: [],
  itemCount: null,
  writesCreate: false,
  writesName: false,
  homeBranch: null,
  siteCategories: [],
  writesListed: false,
  writesCreateBranches: false,
  writesArchive: false,
  writesCategory: false,
  writesBranchPrice: false,
  writesHomeBranchPrice: false,
  pushed: {},
  writesExpect: false,
};

/** Listenin yetenek bayrakları ve sitenin kategorileri: her başarılı çekmede (liste uygulanmasa da) yazılır */
function listFlags(
  list: SiteMenuList,
): Pick<
  MenuSyncState,
  "writesExpect" | "writesBranchPrice" | "writesHomeBranchPrice" | "writesCreate" | "writesName" | "homeBranch" | "siteCategories" | "writesListed" | "writesCreateBranches" | "writesArchive" | "writesCategory"
> {
  return {
    writesArchive: list.writesArchive,
    writesCategory: list.writesCategory,
    writesListed: list.writesListed,
    writesCreateBranches: list.writesCreateBranches,
    writesExpect: list.writesExpect,
    writesBranchPrice: list.writesBranchPrice,
    writesHomeBranchPrice: list.writesHomeBranchPrice,
    writesCreate: list.writesCreate,
    writesName: list.writesName,
    homeBranch: list.homeBranch,
    siteCategories: list.categories,
  };
}

export interface SiteItemsSnapshot {
  /** Listenin site saati */
  now: string | null;
  /** Panelin listeyi aldığı an */
  at: string | null;
  items: SiteMenuItem[];
}

/**
 * Sitenin şube fiyatı satırlarının kopyası (bütün şubeler, eskiden yeniye). Ana şubenin satırında `appliedAt` burada
 * "fiyatı panelin tabanında" demektir: yalnız tabanla birlikte gelen çekme ya da kabul edilen fiyat yazımı (kapatma) koyar;
 * şube fiyatı yazımının ve iptalin yanıtı taban getirmediği için koymaz (src/lib/menu/ana-sube-plani.ts)
 */
export interface BranchPricesSnapshot {
  /** Satırların alındığı listenin site saati */
  now: string | null;
  /** Panelin satırları aldığı an; hiç alınmadıysa null (eski site ya da henüz çekilmedi) */
  at: string | null;
  rows: SiteBranchPrice[];
  /**
   * Site ana şubenin (Tuzla) zamanlı satırını işliyor: son liste satırları `writes.homeBranchPrice` ile getirdi ya da site az
   * önce Tuzla satırını kabul etti. Kapalıysa (eski ya da geri alınmış site, bu alandan önceki kopya) plan kasaya
   * gitmez. Bayrak satırların yanında: aynı kilit altında yazılır (`menu_sync` bayrakları kilitsiz de yazılıyor)
   */
  home: boolean;
}

async function readKey<T>(key: string, db: Pick<ReturnType<typeof getDb>, "select"> = getDb()): Promise<Partial<T> | undefined> {
  const [row] = await db.select({ value: s.integrationState.value }).from(s.integrationState).where(eq(s.integrationState.key, key)).limit(1);
  return row?.value as Partial<T> | undefined;
}

export async function readMenuSyncState(db?: Pick<ReturnType<typeof getDb>, "select">): Promise<MenuSyncState> {
  return { ...EMPTY, ...((await readKey<MenuSyncState>(STATE_KEY, db)) ?? {}) };
}

export async function readSiteSnapshot(db?: Pick<ReturnType<typeof getDb>, "select">): Promise<SiteItemsSnapshot> {
  const v = await readKey<SiteItemsSnapshot>(ITEMS_KEY, db);
  return { now: v?.now ?? null, at: v?.at ?? null, items: Array.isArray(v?.items) ? v.items : [] };
}

/**
 * Sayfa işlemesinde istek başına tek okuma (React cache): panelin düzeni (⌘K'nın öteki adları), Fiyatlar ve Ürünler aynı
 * büyük kopyayı bir kez okur. Yazım yolları (eylemler, eşitleme) readSiteSnapshot'ı doğrudan okur: kopya yazımdan sonra
 * güncel okunmalı
 */
export const readSiteSnapshotOnce = cache((): Promise<SiteItemsSnapshot> => readSiteSnapshot());

export async function readBranchPrices(db?: Pick<ReturnType<typeof getDb>, "select">): Promise<BranchPricesSnapshot> {
  const v = await readKey<BranchPricesSnapshot>(BRANCH_PRICES_KEY, db);
  return { now: v?.now ?? null, at: v?.at ?? null, rows: Array.isArray(v?.rows) ? v.rows : [], home: v?.home === true };
}

async function writeBranchPrices(snapshot: BranchPricesSnapshot, db: Exec): Promise<void> {
  await db.execute(sql`
    insert into integration_state (key, value) values (${BRANCH_PRICES_KEY}, ${JSON.stringify(snapshot)}::jsonb)
    on conflict (key) do update set value = ${JSON.stringify(snapshot)}::jsonb, updated_at = now()`);
}

/**
 * Şube fiyatı yazımından sonra (yanıtın ya da 409 `stale`'in `branchPrices`'ı) kopyada bir kalemin bir şubedeki
 * satırlarını yeniler; sıra eskiden yeniye. `fromSite`: satırlar sitenin yanıtından (yanıt okunamadıysa panelin tahmini
 * değil): site saati yanıtın en yeni satırının `createdAt`'ine ilerler (advanceSiteClock), yazımdan önce alınmış liste
 * aynadan yeni satırı silmez. Ana şubenin kopyadaki satırının durumu (`appliedAt`) yanıtla değişmez (yanitAnaSatirlari);
 * planı değiştiyse menüsü yalnız panelden gelen şubelerin işareti oynar. `iptal`: sitenin kabul ettiği iptalin anı; o satır
 * kalemin son satırı olsa da aynadan silinir. Kilit altında (lockMenu) çağrılır.
 */
export async function replaceBranchRows(tx: Tx, id: string, branch: string, rows: readonly SiteBranchPrice[], fromSite = true, iptal?: string): Promise<void> {
  const cur = await readBranchPrices(tx);
  const kept = cur.rows.filter((r) => !(r.id === id && r.branch === branch));
  const own = rows.filter((r) => r.id === id && r.branch === branch);
  const gelen = branch === HOME_BRANCH_ID ? yanitAnaSatirlari(cur.rows.filter((r) => r.id === id && r.branch === branch), own) : own;
  const next = [...kept, ...gelen].sort((a, b) => Date.parse(a.effectiveFrom) - Date.parse(b.effectiveFrom));
  const yeni: BranchPricesSnapshot = { now: cur.now, at: cur.at ?? new Date().toISOString(), rows: next, home: cur.home || (branch === HOME_BRANCH_ID && fromSite) };
  await writeBranchPrices(yeni, tx);
  // Aynası da (GEÇ-Marina-b): yalnız bu kalemin bu şubesi; değiştiyse o şubenin işareti oynar
  await mirrorSiteBranchPrices(tx, next, new Date(), { siteMenuId: id, branch, iptal });
  if (fromSite) {
    const newest = Math.max(...rows.filter((r) => r.id === id && r.branch === branch).map((r) => (r.createdAt ? Date.parse(r.createdAt) : NaN)).filter(Number.isFinite));
    if (Number.isFinite(newest)) await advanceSiteClock(tx, new Date(newest).toISOString());
  }
  if (branch === HOME_BRANCH_ID) await anaPlanIsaretle(tx, cur, yeni, new Date());
}

/**
 * Ana şubenin anı gelmiş ama sitenin tabana henüz işlemediği planı ürün satırlarının tabanı olur (uygulanan `now` anıyla):
 * kasa ve tabanı izleyen şubeler o fiyatı andan beri satıyor, satırın hesaptan çıktığı yerde (bağ kalkınca, yanıtı okunamayan
 * fiyat yazımında öbür boy) kaybolmasın. Fiyat çekmenin yolundan yazılır (applyPlan: geçmişte Kim laffogato.net); yalnız
 * fiyat, menü durumuna dokunulmaz. Kopyada kalem yoksa hiçbir şey yapmaz. Kilit altında, bağ boşaltılmadan önce
 */
export async function anaPlanTabana(tx: Tx, siteMenuId: string, productIds: readonly number[], now: Date): Promise<void> {
  const satirlar = canliAnaSatirlar(await readBranchPrices(tx), siteMenuId);
  if (!satirlar.some((r) => r.t <= now.getTime())) return;
  const item = (await readSiteSnapshot(tx)).items.find((i) => i.id === siteMenuId);
  if (!item) return;
  const rows = (await loadLinkedRows(tx)).filter((r) => r.siteMenuId === siteMenuId && productIds.includes(r.id));
  const minor = (slot: SiteMenuSlot) => {
    const row = rows.find((r) => r.siteMenuSlot === slot);
    return row ? boyTabani(toMinor(row.price), slot, satirlar, now.getTime()) : null;
  };
  const planli = { ...item, priceMinor: minor("M") ?? item.priceMinor, priceMinorL: minor("L") ?? item.priceMinorL };
  const plan = planMenuSync([planli], rows, { partial: true });
  await applyPlan(tx, { changes: plan.changes.flatMap((c) => (c.set.price === undefined ? [] : [{ ...c, set: { price: c.set.price } }])), broken: [], unlinked: [] }, now);
}

/**
 * Site bir fiyat yazımını kabul etti (push.ts › applyPushed): kalemin `an`a dek anı gelmiş ana şube satırları kopyada
 * kapanır ("fiyatı tabanda"): yazılan fiyatın üstüne çıkmasınlar. Sitenin gerçeğini sonraki çekme getirir. İşaret burada
 * oynamaz: aynı işlem fiyatı değiştiren `recordPriceChange` ile biter. Kilit altında
 */
export async function anaPlanKapat(tx: Tx, siteMenuId: string, an: string): Promise<void> {
  const cur = await readBranchPrices(tx);
  const rows = cur.home ? anaSatirlariKapat(cur.rows, siteMenuId, an) : null;
  if (rows) await writeBranchPrices({ ...cur, rows }, tx);
}

/**
 * Panelin siteye yazımının yanıtından sonra site saati ilerler (`lastSiteNow`): bu yazımdan önce alınmış bir liste artık
 * uygulanmaz (applySiteList null döner), kopyada ve aynada yazımın hâli kalır. `item` verilirse kalemin kendi zamanı da
 * saklanır (`pushed`): listenin zamanı okumadan sonra alındığı için yalnız site saati yetmez (src/lib/site-menu/plan.ts ›
 * staleItemIds). Panelin saatinden bir dakikadan ileri bir zaman (sitede bozuk bir değer) sayılmaz, sonraki bütün
 * çekmeleri durdurmasın; okunamayan zamanda hiçbir şey yazılmaz. Kalem yazımı (applyPushed), ad yazımı ve şube fiyatı
 * yazımı (yanıtın satırlarının en yeni `createdAt`'i) çağırır. Kilit altında
 */
export async function advanceSiteClock(tx: Exec & Pick<Tx, "select">, siteTime: string | null | undefined, item?: Pick<SiteMenuItem, "id" | "updatedAt">): Promise<void> {
  const stamp = Math.min(siteTime ? Date.parse(siteTime) : NaN, Date.now() + 60_000);
  if (!Number.isFinite(stamp)) return;
  const cur = await readMenuSyncState(tx);
  await patchMenuState(
    {
      ...(!cur.lastSiteNow || stamp > Date.parse(cur.lastSiteNow) ? { lastSiteNow: new Date(stamp).toISOString() } : {}),
      ...(item ? { pushed: { ...freshStamps(cur.pushed, Date.now()), [item.id]: { updatedAt: item.updatedAt, at: new Date().toISOString() } } } : {}),
    },
    tx,
  );
}

/** Durumu birleştirerek yazar (verilen alanlar değişir, ötekiler kalır) */
export async function patchMenuState(patch: Partial<MenuSyncState>, db: Exec = getDb()): Promise<void> {
  await db.execute(sql`
    insert into integration_state (key, value) values (${STATE_KEY}, ${JSON.stringify(patch)}::jsonb)
    on conflict (key) do update set value = integration_state.value || ${JSON.stringify(patch)}::jsonb, updated_at = now()`);
}

async function writeSnapshot(snapshot: SiteItemsSnapshot, db: Exec): Promise<void> {
  await db.execute(sql`
    insert into integration_state (key, value) values (${ITEMS_KEY}, ${JSON.stringify(snapshot)}::jsonb)
    on conflict (key) do update set value = ${JSON.stringify(snapshot)}::jsonb, updated_at = now()`);
}

/**
 * Kalemin şube listesi değişti (panelin `listed` yazımı, P5): kopyada yalnız kalemin `branches`'ı yenilenir. Yanıttaki
 * kalem yazılan şubenin görünümüdür (fiyatı ve durumu o şubenin); ana şubenin kopyasına yalnız şube listesi geçer
 */
export async function replaceSnapshotBranches(tx: Tx, id: string, branches: readonly string[]): Promise<void> {
  const snapshot = await readSiteSnapshot(tx);
  if (!snapshot.at || !snapshot.items.some((i) => i.id === id)) return;
  await writeSnapshot({ ...snapshot, items: snapshot.items.map((i) => (i.id === id ? { ...i, branches: [...branches] } : i)) }, tx);
}

/**
 * Panelin yazımından sonra son listenin kopyasında tek kalemi yeniler (liste hiç alınmadıysa dokunmaz). Kopyanın kasaya
 * giden alanı (ad, sitedeki kategori ya da sıra; P10'dan beri menüden kaldırılma) değiştiyse aynı işlemde satış kalemine
 * yazılır ve işaret oynar (GEÇ-Marina-c)
 */
export async function replaceSnapshotItem(tx: Tx, item: SiteMenuItem): Promise<void> {
  const snapshot = await readSiteSnapshot(tx);
  if (!snapshot.at) return;
  const items = snapshot.items.some((i) => i.id === item.id) ? snapshot.items.map((i) => (i.id === item.id ? item : i)) : [...snapshot.items, item];
  await writeSnapshot({ ...snapshot, items }, tx);
  const at = new Date();
  await mirrorSiteNames(tx, [item], at);
  await mirrorSiteArchived(tx, [item], at);
  const before = snapshot.items.filter((i) => i.id === item.id);
  await touchSiteCopy(tx, siteKopyaFarki({ items: before, categories: [] }, { items: [item], categories: [] }), at);
}

export async function notePing(): Promise<void> {
  await patchMenuState({ lastPingAt: new Date().toISOString() });
}

/** Menü yazımları sırayla: çekme, bağlama ve panel → site yazımının yerel kısmı aynı danışma kilidini alır */
export async function lockMenu(tx: Exec): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('menu-sync'))`);
}

/** Siteye istek başarısız: neden (ağ, zaman aşımı, HTTP durumu) ve gösterilecek metin */
export class SiteRequestError extends Error {
  constructor(
    readonly failure: PushFailure,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Siteye imzalı istek; ağ hatası ve zaman aşımı SiteRequestError olur, HTTP durumu çağırana kalır. Gövde JSON
 * değilse ya da okunamazsa json null.
 */
export async function callSite(secret: string, path: string, init: { method?: "GET" | "POST"; body?: string } = {}): Promise<{ status: number; ok: boolean; json: unknown }> {
  // Sitenin menüsüne yazılan her değişikliğin kaydı panele de yazılır: panel taşınırken (veritabanı salt okunur) siteye hiç
  // gidilmez, yoksa fiyat sitede değişir, panelde eski kalırdı
  if (init.method === "POST" && path.startsWith("/api/panel/menu")) await yazmaAcikOlmali(getDb());
  let res: Response;
  try {
    res = await signedSiteFetch(secret, new URL(path, siteUrl()), init);
  } catch (e) {
    const failure: PushFailure = e instanceof Error && e.name === "TimeoutError" ? { kind: "timeout" } : { kind: "network" };
    throw new SiteRequestError(failure, pullFailureMessage(failure));
  }
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  return { status: res.status, ok: res.ok, json };
}

/** Sitenin bütün menüsü (imzalı). Hata: SiteRequestError, Türkçe açıklamalı */
export async function fetchSiteMenu(secret: string): Promise<SiteMenuList> {
  const res = await callSite(secret, "/api/panel/menu");
  if (!res.ok) {
    const failure: PushFailure = { kind: "http", status: res.status };
    throw new SiteRequestError(failure, pullFailureMessage(failure));
  }
  try {
    return parseSiteMenuList(res.json);
  } catch (e) {
    throw new SiteRequestError({ kind: "http", status: res.status }, e instanceof SiteMenuFormatError ? e.message : "Sitenin menü yanıtı okunamadı");
  }
}

/** Satış alanları ve bağlantı: planın okuduğu sütunlar */
export const linkColumns = {
  id: s.products.id,
  name: s.products.name,
  size: s.products.size,
  price: s.products.price,
  active: s.products.active,
  showOnMenu: s.products.showOnMenu,
  siteMenuId: s.products.siteMenuId,
  siteMenuSlot: s.products.siteMenuSlot,
};

/** Veritabanı satırı bağlıysa planın satırı, değilse null */
export function asLinkedRow(r: Omit<LinkedRow, "siteMenuId" | "siteMenuSlot"> & { siteMenuId: string | null; siteMenuSlot: string | null }): LinkedRow | null {
  if (!r.siteMenuId || (r.siteMenuSlot !== "M" && r.siteMenuSlot !== "L")) return null;
  return { ...r, siteMenuId: r.siteMenuId, siteMenuSlot: r.siteMenuSlot };
}

/** Bağlı bütün satırlar (kilit altında okunmalı) */
export async function loadLinkedRows(tx: Pick<Tx, "select">): Promise<LinkedRow[]> {
  const rows = await tx.select(linkColumns).from(s.products).where(isNotNull(s.products.siteMenuId));
  return rows.flatMap((r) => asLinkedRow(r) ?? []);
}

/**
 * Planı yazar; yalnız hâlâ aynı kaleme ve yuvaya bağlı satırlara (arada bağlantı değiştiyse dokunulmaz). Sitenin
 * değiştirdiği fiyat, satıra yazıldıysa, satış fiyatı geçmişine ve kasanın (ModPOS) listesine de girer (docs/FIYATLAR.md).
 */
export async function applyPlan(tx: Tx, plan: MenuSyncPlan, now: Date): Promise<string | null> {
  const same = (productId: number, siteMenuId: string, slot: SiteMenuSlot) =>
    and(eq(s.products.id, productId), eq(s.products.siteMenuId, siteMenuId), eq(s.products.siteMenuSlot, slot));
  // Site "Satışta" deyince pasif ürün aktif olur: reçetesindeki pasif malzeme sayım listesine bu aydan girer
  const activated = plan.changes.filter((c) => c.set.active === true).map((c) => c.productId);
  await withPassiveRelist(tx, activated, [], async () => {
    for (const c of plan.changes) {
      const updated = await tx
        .update(s.products)
        .set({ ...c.set, updatedAt: now })
        .where(same(c.productId, c.siteMenuId, c.slot))
        .returning({ id: s.products.id });
      const record = sitePriceRecord(c, updated.length > 0, SITE_ACTOR.name);
      if (record) await recordPriceChange(tx, record, now);
    }
  });
  // Site kalemi silindi: ana şubenin anı gelmiş planı önce tabana (kopya hâlâ eski liste), sonra bağ kalkar
  for (const id of new Set(plan.unlinked.map((u) => u.siteMenuId))) await anaPlanTabana(tx, id, plan.unlinked.filter((u) => u.siteMenuId === id).map((u) => u.productId), now);
  // Site kalemi silindi: eşitleme sitenin ileri tarihli planını panelin satırı yapar; önce, aynı anla, hangileri kalır
  // (sitePlansKeptOnUnlink; satırların bağı birlikte kalkar). Döner: İşlem geçmişinin cümlesi (logApplied)
  const kept = plan.unlinked.length ? await sitePlansKeptOnUnlink(tx, plan.unlinked.map((u) => u.productId), now.getTime(), { together: true }) : new Map<number, KeptSitePlan[]>();
  for (const u of plan.unlinked) {
    await tx.update(s.products).set({ siteMenuId: null, siteMenuSlot: null, updatedAt: now }).where(same(u.productId, u.siteMenuId, u.slot));
  }
  // Bağı kalkan satırın satış kalemi eşitlenir (docs/planlar/kasa-menu-panelden.md §2.3)
  await syncSaleItems(tx, plan.unlinked.map((u) => u.productId), { by: SITE_ACTOR.name, now, slots: new Map(plan.unlinked.map((u) => [u.productId, u.slot])) });
  const texts = plan.unlinked.flatMap((u) => {
    const text = keptPlansText(kept.get(u.productId) ?? []);
    return text ? [kept.size > 1 ? `${u.label}: ${text}` : text] : [];
  });
  return texts.length ? texts.join(" ") : null;
}

export interface AppliedList {
  plan: MenuSyncPlan;
  /** Bu çekmede yeni kopan bağlantılar (her çekmede yeniden yazılmasın) */
  newlyBroken: BrokenLink[];
  /** Silinen site kaleminin panelde kalan planı (applyPlan; yoksa null) */
  plansKept?: string | null;
}

/**
 * Sitenin bütün listesini kilit altında uygular: bağlı satırlar, son listenin kopyası ve durum. Arada daha yeni bir
 * liste ya da panel yazımı uygulandıysa (site saatine göre) null döner, hiçbir şey yazılmaz.
 */
export async function applySiteList(tx: Tx, list: SiteMenuList, at: Date, tryAt: string = at.toISOString()): Promise<AppliedList | null> {
  await lockMenu(tx);
  const cur = await readMenuSyncState(tx);
  const last = cur.lastSiteNow ? Date.parse(cur.lastSiteNow) : NaN;
  // Panelin saatinden on dakika ileri bir kayıt bozuktur: çekmeleri sonsuza dek durdurmasın
  if (last > Date.parse(list.now) && last < Date.now() + 10 * 60_000) return null;
  // Panelin kendi yazımından önce okunmuş kalemler uygulanmaz; kopyada yazımın hâli kalır (src/lib/site-menu/plan.ts › staleItemIds)
  const pushed = freshStamps(cur.pushed, Date.now());
  const stale = staleItemIds(list.items, pushed);
  const plan = planMenuSync(list.items, (await loadLinkedRows(tx)).filter((r) => !stale.has(r.siteMenuId)));
  const plansKept = await applyPlan(tx, plan, at);
  const previous = await readSiteSnapshot(tx);
  const kept = stale.size ? new Map(previous.items.map((i) => [i.id, i])) : null;
  const items = kept ? list.items.map((i) => (stale.has(i.id) ? (kept.get(i.id) ?? i) : i)) : list.items;
  await writeSnapshot({ now: list.now, at: at.toISOString(), items }, tx);
  // Kalemin şubeleri (P5): sitenin `branches`'ı bağlı kalemlerin şube satırlarına yansır (eski site göndermez: dokunulmaz)
  await mirrorSiteBranches(tx, items, at);
  // Kopyanın kasaya giden alanları (GEÇ-Marina-c): bağlı kalemin adı satış kalemine; sitedeki kategorisi, sırası ve
  // sitenin kategorileri değiştiyse ilgili şubelerin işareti. Değişmeyen çekim hiçbir şey yazmaz
  await mirrorSiteNames(tx, items, at);
  // Menüden kaldırılan ve geri konan bağlı kalem (P10; sitenin `archived`'ı): satış kaleminin aynası, işaret her şubede
  await mirrorSiteArchived(tx, items, at);
  await touchSiteCopy(tx, siteKopyaFarki({ items: previous.items, categories: cur.siteCategories }, { items, categories: list.categories }), at);
  // Şube fiyatı satırları: site gönderdiyse (eski site göndermez; kopya ve ayna olduğu gibi kalır). Aynası
  // sale_item_branch_prices'a `source = 'site'` ile (GEÇ-Marina-b; panelin satırı ezilmez)
  // Ana şubenin satırı aynalanmaz: durumu (`appliedAt`) kopyada tabanla birlikte tutulur (cekmeSatirlari), plan kasaya
  // okuma anında gider (src/server/asilpos/menu.ts). Satır göndermeyen liste `home`'u kapatır: site planı işlemiyor
  const eskiKopya = await readBranchPrices(tx);
  const kopya: BranchPricesSnapshot = list.branchPrices
    ? { now: list.now, at: at.toISOString(), rows: cekmeSatirlari(list.branchPrices, list.items, stale, eskiKopya.rows), home: list.writesHomeBranchPrice }
    : { ...eskiKopya, home: false };
  if (list.branchPrices) {
    await writeBranchPrices(kopya, tx);
    await mirrorSiteBranchPrices(tx, list.branchPrices, at);
  } else if (eskiKopya.home) {
    await writeBranchPrices(kopya, tx);
  }
  await anaPlanIsaretle(tx, eskiKopya, kopya, at);
  const iso = at.toISOString();
  const key = (b: BrokenLink) => `${b.productId}:${b.siteMenuId}:${b.slot}`;
  const known = new Set(cur.broken.map(key));
  const changed = plan.changes.length + plan.unlinked.length;
  await patchMenuState(
    {
      lastPullAt: tryAt,
      lastOkAt: iso,
      lastError: null,
      lastSiteNow: list.now,
      changedRows: changed,
      broken: plan.broken,
      unlinked: [...plan.unlinked.map((u) => ({ ...u, at: iso })), ...cur.unlinked].slice(0, UNLINKED_KEEP),
      itemCount: list.items.length,
      pushed,
      ...listFlags(list),
      ...(changed
        ? {
            lastChangedAt: iso,
            lastChanges: [
              ...plan.changes.map((c) => ({ productId: c.productId, label: c.label, text: changeText(c) })),
              ...plan.unlinked.map((u) => ({ productId: u.productId, label: u.label, text: `bağlantı kaldırıldı (${u.siteMenuId} sitede yok)` })),
            ].slice(0, 50),
          }
        : {}),
    },
    tx,
  );
  return { plan, newlyBroken: plan.broken.filter((b) => !known.has(key(b))), plansKept };
}

/** Çekmenin sonucunu işlem geçmişine yazar (sitenin yaptığı değişiklikler, kaldırılan ve kopan bağlantılar) */
export async function logApplied(applied: AppliedList): Promise<void> {
  const { plan, newlyBroken, plansKept } = applied;
  if (plan.changes.length) await logActivity(SITE_ACTOR, "Site menüsünden güncellendi", planSummary(plan.changes));
  if (plan.unlinked.length) {
    await logActivity(
      SITE_ACTOR,
      "Site bağlantısı kaldırıldı",
      `Kalem sitede silinmiş: ${plan.unlinked.map((u) => `${u.label} (${u.siteMenuId})`).join(", ")}${plansKept ? ` · ${plansKept}` : ""}`,
    );
  }
  if (newlyBroken.length) {
    await logActivity(
      SITE_ACTOR,
      "Site bağlantısı koptu",
      `Sitede L fiyatı silinmiş, fiyata dokunulmadı: ${newlyBroken.map((b) => `${b.label} → ${b.siteName}`).join(", ")}`,
    );
  }
}

export type MenuSyncResult =
  | { status: "off" }
  | { status: "fresh" }
  | { status: "ok"; changed: number; unlinked: number; broken: number; items: number }
  | { status: "error"; error: string };

/**
 * Sayfa açılışı eşitlemeyi beklemeli mi: site bağı kurulu, panelin kopyasında sitenin kalem açma duyurusu
 * (`writesCreate`) yok ve son deneme beş dakikadan eski (ya da hiç yok). Güncellemeden sonraki ilk açılışta bayrak
 * henüz yazılmamıştır; beklenmezse "Sitede de satılsın" ve "Sitede aç ve bağla" görünmez (sahip ürünü seçeneksiz
 * ekledi, 29 Kasım 2026). Bayrak bir kez yazılınca bekleme olmaz.
 */
export function pageSyncMustWait(state: Pick<MenuSyncState, "writesCreate" | "lastPullAt">, configured: boolean, now = Date.now()): boolean {
  if (!configured || state.writesCreate) return false;
  return !state.lastPullAt || now - Date.parse(state.lastPullAt) >= PAGE_SYNC_INTERVAL_MS;
}

/**
 * Ürünler ve ürün kartı sayfasının eşitlemesi: bayrak yokken (pageSyncMustWait) sayfa eşitlemeyi bekler (siteye en
 * çok SITE_TIMEOUT_MS; hata sayfayı düşürmez, durum son hata olarak yazılır) ve true döner, çağıran durumu sonra okur.
 * Öteki durumda eşitleme yanıt gittikten sonraya bırakılır (`schedule`: Next'in `after`'ı) ve false döner.
 */
export async function syncSiteMenuForPage(schedule: (task: () => Promise<void>) => void): Promise<boolean> {
  const run = async () => {
    try {
      await syncSiteMenu("page");
    } catch (e) {
      console.error("[menu] sayfa eşitlemesi", e);
    }
  };
  const configured = Boolean(siteLinkSecret());
  if (configured && pageSyncMustWait(await readMenuSyncState().catch(() => EMPTY), configured)) {
    await run();
    return true;
  }
  schedule(run);
  return false;
}

/**
 * Sitenin menüsünü çeker ve uygular. `page`: son denemeden beş dakika geçmediyse sormaz. Ağ ya da site hatasında
 * yalnız durum yazılır (son hata), panelde hiçbir satır değişmez.
 */
export async function syncSiteMenu(trigger: "ping" | "page" | "manual" | "cron"): Promise<MenuSyncResult> {
  const secret = siteLinkSecret();
  if (!secret) return { status: "off" };
  if (trigger === "page") {
    const state = await readMenuSyncState();
    if (state.lastPullAt && Date.now() - Date.parse(state.lastPullAt) < PAGE_SYNC_INTERVAL_MS) return { status: "fresh" };
  }
  const tryAt = new Date().toISOString();
  let list: SiteMenuList;
  try {
    list = await fetchSiteMenu(secret);
  } catch (e) {
    const error = (e instanceof Error ? e.message : "Bilinmeyen hata").slice(0, 300);
    await patchMenuState({ lastPullAt: tryAt, lastError: error });
    return { status: "error", error };
  }
  if (!list.items.length) {
    // Boş liste "her kalem silindi" demek olurdu ve bütün bağlantıları kaldırırdı; sitenin veritabanı boş ya da
    // yanlış olabilir: hiçbir şey uygulanmaz, hata olarak gösterilir
    const [linked] = await getDb().select({ id: s.products.id }).from(s.products).where(isNotNull(s.products.siteMenuId)).limit(1);
    if (linked) {
      const error = "Sitenin menüsü boş geldi; bağlantılar korunuyor (sitede bir sorun olabilir)";
      await patchMenuState({ lastPullAt: tryAt, lastError: error });
      return { status: "error", error };
    }
  }
  const at = new Date();
  // after içinde koşar (ping, sayfa, Ayarlar): menü işareti işlem işlendikten sonra taşınır (P4)
  const applied = await isaretleriIslemdenSonraTasi(() => getDb().transaction((tx) => applySiteList(tx, list, at, tryAt)));
  if (!applied) {
    // Arada daha yeni bir liste ya da panel yazımı uygulandı: panel zaten güncel (sitenin yetenek bayrağı yine yazılır).
    // Sitenin kategorileri yazılmaz: kopyanın parçasıdır (kasaya gider), işaretsiz yazılırsa sonraki çekme farkı göremezdi;
    // değiştiyse sonraki uygulanan çekme yazar ve işareti oynatır (GEÇ-Marina-c)
    const flags: Partial<MenuSyncState> = listFlags(list);
    delete flags.siteCategories;
    await patchMenuState({ lastPullAt: tryAt, lastOkAt: at.toISOString(), lastError: null, ...flags });
    return { status: "fresh" };
  }
  await logApplied(applied);
  return {
    status: "ok",
    changed: applied.plan.changes.length,
    unlinked: applied.plan.unlinked.length,
    broken: applied.plan.broken.length,
    items: list.items.length,
  };
}
