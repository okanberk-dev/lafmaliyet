import "server-only";

import { inArray } from "drizzle-orm";

import { yazilanAnaSatiriAcik } from "@/lib/menu/ana-sube-plani";
import { pushFailureOf, runSiteGroups, type SiteWriteOutcome } from "@/lib/prices/bulk";
import {
  branchFailureMessage,
  branchPriceAt,
  cancelBranchBody,
  HOME_BRANCH_ID,
  OPTION_MENU_ITEM_IDS,
  planBranchPrice,
  rowsOf,
  storedRowsOf,
  type BranchPriceBody,
  type BranchPriceSet,
  type SlotPrices,
} from "@/lib/prices/branch";
import { pushActor, type PushFailure } from "@/lib/site-menu/push";
import { branchPriceLinkRefusal, ownPricedBranches, ownsBranchPrice } from "@/lib/site-menu/listed";
import { errorCode, errorField, errorMessage, parseBranchPriceAnswer, type SiteBranchPrice, type SiteMenuItem } from "@/lib/site-menu/schema";
import { fromMinor, toMinor, type SiteMenuSlot } from "@/lib/site-menu/slot";
import { UserError } from "@/server/actions/util";
import { GoneError } from "@/server/user-error";
import { listBranches } from "@/server/branches";
import { getDb, schema as s } from "@/server/db";
import { siteLinkSecret } from "@/server/site-link";
import { callSite, lockMenu, readBranchPrices, readMenuSyncState, readSiteSnapshot, replaceBranchRows, SiteRequestError } from "@/server/site-menu/sync";

import { CHANGED_ERROR } from "./batch";

/**
 * Şube fiyatı yazımı (Ürünler › Fiyatlar; docs/FIYATLAR.md › Şube fiyatı; sitenin docs/PANEL-MENU.md "Şube fiyatı").
 * Taban fiyat yazımından (src/server/prices/write.ts) ayrı yol: ürünün panel fiyatına (products.price) ve satış fiyatı
 * geçmişine dokunmaz; şubenin fiyatı sitenin satırıdır, geçmişi de sitenin satırlarıdır (Eski fiyattan satılanlar
 * oradan okur). Panel önce siteye yazar (imzalı POST /api/panel/menu `branchPrice`), site kabul edince kopyadaki
 * satırları yanıtın `branchPrices`'ıyla yeniler.
 *
 * - Yalnız site son çekmede `writes.branchPrice` duyurduysa (eski site bilinmeyen alanı 400 ile reddederdi).
 * - Bir kalemin M ve L'si tek gövdede (src/lib/prices/branch.ts planBranchPrice).
 * - `expect` gönderilmez (site şube fiyatıyla kabul etmez); çakışmayı site anahtarla yakalar: aynı anda başka fiyatlı
 *   satır 409 `stale` ve kalemin satırları döner, panel kopyasını onlarla yeniler.
 * - Yeniden gönderim güvenlidir: aynı satır zaten varsa site 200 ve aynı gövdeyle döner (zaman aşımından sonra
 *   "Tekrar dene" ikinci satır yazmaz).
 */

export interface BranchWriteInput {
  siteMenuId: string;
  branch: string;
  /** ISO an, saat dilimiyle (+03:00 ya da Z) */
  effectiveFrom: string;
  set: BranchPriceSet;
  /** Önizlemede görülen şube fiyatları (TL, boy boy): şubenin fiyatı bu arada değiştiyse yazılmaz */
  expectFrom?: Partial<SlotPrices>;
}

export type BranchWriteResult = { kind: "none" } | { kind: "written"; before: SlotPrices; after: SlotPrices; name: string };

/**
 * Site şube fiyatını kabul ediyor mu ve bağlantı kurulu mu; değilse UserError. Ana şube (Tuzla) için site ayrıca
 * `writes.homeBranchPrice` duyurmuş olmalı (site #337; eski site Tuzla satırını 400 `branch` ile reddeder)
 */
async function requireBranchWrites(consequence: string, branch: string): Promise<string> {
  const secret = siteLinkSecret();
  if (!secret) throw new UserError(branchFailureMessage({ kind: "off" }, consequence), { cause: { kind: "off" } });
  const state = await readMenuSyncState();
  if (!state.writesBranchPrice) throw new UserError(`Site şube fiyatını henüz kabul etmiyor (laffogato.net güncel değil ya da menü çekilmedi); ${consequence}.`);
  if (branch === HOME_BRANCH_ID && !state.writesHomeBranchPrice) {
    throw new UserError(`Site Tuzla için ileri tarihli fiyatı henüz kabul etmiyor (laffogato.net güncel değil ya da menü çekilmedi); ${consequence}. Tuzla'nın fiyatını Hemen seçimiyle değiştirin.`);
  }
  return secret;
}

/** İmzalı POST; ağ hatası ve zaman aşımı UserError (nedeniyle: toplu yazımın devre kesicisi okur) */
async function post(secret: string, body: BranchPriceBody, consequence: string, cancel: boolean) {
  try {
    return await callSite(secret, "/api/panel/menu", { method: "POST", body: JSON.stringify(body) });
  } catch (e) {
    if (!(e instanceof SiteRequestError)) throw e;
    const text =
      e.failure.kind === "timeout"
        ? `Site 8 saniyede yanıt vermedi; ${cancel ? "iptal" : "fiyat"} sitede yapılmış olabilir. Tekrar deneyin: aynı yazım ikinci kez yazılmaz.`
        : branchFailureMessage(e.failure, consequence, cancel);
    throw new UserError(text, { cause: e.failure });
  }
}

/**
 * Yanıtın satırlarını kopyaya ve aynaya yazar (kalemin o şubedeki satırları); yanıt okunamadıysa `fallback` (site saati
 * ilerlemez: panelin tahmini sitenin zamanı değildir). `iptal`: iptal edilen satırın anı; yanıtta yoksa aynadan da silinir
 */
async function storeRows(id: string, branch: string, rows: SiteBranchPrice[] | null, fallback: () => SiteBranchPrice[], iptal?: string): Promise<void> {
  await getDb().transaction(async (tx) => {
    await lockMenu(tx);
    await replaceBranchRows(tx, id, branch, rows ?? fallback(), rows !== null, iptal);
  });
}

/**
 * Sitenin hata yanıtı: 409 `stale`'de kalemin satırları kopyaya yazılır; her durumda UserError. `iptal`: iptali istenen
 * satırın anı (ilk denemenin yanıtı yolda kaybolduysa site "böyle satır yok" der: satır aynada da kalmaz)
 */
async function refuse(res: { status: number; json: unknown }, id: string, branch: string, consequence: string, iptal?: string): Promise<never> {
  const failure: PushFailure = { kind: "http", status: res.status, field: errorField(res.json), error: errorCode(res.json), message: errorMessage(res.json) };
  if (res.status === 409 && failure.error === "stale") {
    const rows = parseBranchPriceAnswer(res.json).branchPrices;
    if (rows) await storeRows(id, branch, rows, () => [], iptal);
  }
  throw new UserError(branchFailureMessage(failure, consequence, iptal !== undefined), { cause: failure });
}

/**
 * Bir kalemin şubedeki fiyatını bir andan itibaren yazar (tek ürün ya da toplu değişikliğin bir kalemi). Kalem son
 * listede yoksa, şubenin o andaki fiyatı önizlemedekinden farklıysa ya da kural reddederse UserError; değişmiyorsa
 * `none`.
 */
export async function writeBranchPrice(user: { name: string }, input: BranchWriteInput, consequence = "şube fiyatı yazılmadı"): Promise<BranchWriteResult> {
  const secret = await requireBranchWrites(consequence, input.branch);
  const [snapshot, prices] = await Promise.all([readSiteSnapshot(), readBranchPrices()]);
  const item = snapshot.items.find((i) => i.id === input.siteMenuId);
  if (!item) throw new UserError(`Kalem sitenin son listesinde yok; ${consequence}. Siteyle eşitleyip tekrar deneyin.`);
  const rows = rowsOf(prices.rows, item.id, input.branch);
  const now = branchPriceAt(item, rows, Date.parse(input.effectiveFrom));
  const seen = { M: fromMinor(now.priceMinor), L: fromMinor(now.priceMinorL) };
  for (const slot of ["M", "L"] as const) {
    const want = input.expectFrom?.[slot];
    if (want !== undefined && toMinor(want) !== toMinor(seen[slot])) throw new UserError(CHANGED_ERROR);
  }
  // Buraya Tuzla yalnız site `writes.homeBranchPrice` duyurduysa gelir (requireBranchWrites)
  const plan = planBranchPrice({ item, rows, branch: input.branch, effectiveFrom: input.effectiveFrom, set: input.set, actor: user.name, homeTimed: true });
  if (plan.kind === "none") return { kind: "none" };
  if (plan.kind === "refuse") throw new UserError(plan.error);
  const sent = plan.body.branchPrice as { priceMinor: number | null; priceMinorL: number; effectiveFrom: string };
  await pushRow(secret, { item, rows, allRows: prices.rows, branch: input.branch, body: plan.body, sent, consequence });
  return { kind: "written", before: plan.before, after: plan.after, name: item.name };
}

/**
 * Hazır satırı siteye yazar (şube fiyatı yazımı ve sabitleme): fiyat bağı kuralı, imzalı POST, yanıtın satırlarını
 * kopyaya yazma. Hata UserError
 */
async function pushRow(
  secret: string,
  input: {
    item: SiteMenuItem;
    rows: SiteBranchPrice[];
    allRows: SiteBranchPrice[];
    branch: string;
    body: BranchPriceBody;
    sent: { priceMinor: number | null; priceMinorL: number; effectiveFrom: string };
    consequence: string;
  },
): Promise<void> {
  const { item, rows, sent, consequence } = input;
  // Fiyat bağı kuralı (P10, src/lib/site-menu/listed.ts): yazım hep input.branch'in kendi satırına gider, taban
  // değişmez. Tuzla kalemi satmazken bu şube tabana dönecekse ve başka bir şube de tabanla satıyorsa iki şube aynı
  // taban üzerinden bağlanırdı: reddedilir. Şubenin kendi fiyatını girmek (Marina'ya özel kalem dahil) hep serbest:
  // Tuzla'ya eklemenin ön koşulu odur
  const [state, branches] = await Promise.all([readMenuSyncState(), listBranches()]);
  const when = Math.max(Date.now(), Date.parse(sent.effectiveFrom));
  const rowsAfter = [...rows.filter((r) => Date.parse(r.effectiveFrom) !== Date.parse(sent.effectiveFrom)), { ...sent, effectiveFrom: new Date(sent.effectiveFrom).toISOString() }];
  const linkRefusal = branchPriceLinkRefusal(item, {
    branch: input.branch,
    homeBranch: state.homeBranch,
    ownPriced: ownPricedBranches(item, input.allRows, state.homeBranch, Date.now()),
    ownsAfter: ownsBranchPrice(item, rowsAfter, when),
    names: Object.fromEntries(branches.map((b) => [b.id, b.name])),
  });
  if (linkRefusal) throw new UserError(linkRefusal);
  const res = await post(secret, input.body, consequence, false);
  if (!res.ok) await refuse(res, item.id, input.branch, consequence);
  // Yedek kopyanın ham satırlarından (işlenmiş Tuzla satırları dahil; replaceBranchRows kalemin o şubedeki bütün satırlarını yeniler)
  // Tuzla'nın az önce yazılan satırı işlenmemiş saklanır (yazilanAnaSatiriAcik): panelin tabanı bu fiyatı henüz bilmiyor
  const saved = yazilanAnaSatiriAcik(parseBranchPriceAnswer(res.json).branchPrices, input.branch, sent.effectiveFrom);
  await storeRows(item.id, input.branch, saved, () => [
    ...storedRowsOf(input.allRows, item.id, input.branch).filter((r) => Date.parse(r.effectiveFrom) !== Date.parse(sent.effectiveFrom)),
    { id: item.id, branch: input.branch, ...sent, effectiveFrom: new Date(sent.effectiveFrom).toISOString(), createdAt: new Date().toISOString() },
  ]);
}

/**
 * Şubenin hazır satırını siteye yazar (sabitleme ve geri alması, src/server/prices/pin.ts): fiyatı değiştirmeyen satır da
 * gider (planBranchPrice onu "değişmiyor" diye göndermezdi). Tuzla'ya ve seçenek kalemine yazılmaz. Satırı `make` kalemin
 * son satırlarıyla (ve Tuzla'nın işlenmemiş satırlarıyla) kurar; hata atarsa yazılmaz (ör. fiyat bu arada değişti).
 * Kalem sitenin son listesinde yoksa GoneError. `actor` sitedeki satırın "Kim"i
 */
export async function writeBranchRow(
  actor: string,
  input: {
    siteMenuId: string;
    branch: string;
    effectiveFrom: string;
    make: (item: SiteMenuItem, rows: SiteBranchPrice[], homeRows: SiteBranchPrice[]) => { priceMinor: number | null; priceMinorL: number };
  },
  consequence: string,
): Promise<{ name: string }> {
  if (input.branch === HOME_BRANCH_ID) throw new UserError("Tuzla'nın fiyatı tabanın kendisidir; sabitlenmez");
  await requireBranchWrites(consequence, input.branch);
  const [snapshot, prices] = await Promise.all([readSiteSnapshot(), readBranchPrices()]);
  const item = snapshot.items.find((i) => i.id === input.siteMenuId);
  if (!item) throw new GoneError(`Kalem sitenin son listesinde yok; ${consequence}.`);
  if (OPTION_MENU_ITEM_IDS.includes(item.id)) throw new UserError("Seçenek fiyatı şubeye göre değişmez (her şubede sitenin tabanı)");
  const row = input.make(item, rowsOf(prices.rows, item.id, input.branch), rowsOf(prices.rows, item.id, HOME_BRANCH_ID));
  await writeBranchRowOf(actor, { item, allRows: prices.rows, branch: input.branch, effectiveFrom: input.effectiveFrom, row }, consequence);
  return { name: item.name };
}

/**
 * Hazır satırı, çağıranın verdiği kalem ve satırlarla (panelin kopyası yerine) siteye yazar: bağlanan ürünün şube fiyatı
 * (src/server/site-menu/link-prices.ts) bağlamadan önce yazılır, kalem o an kopyada olmayabilir (az önce sitede açıldı);
 * kalem ve satırlar bağlamanın imzalı okuduğu sitenin listesinden. Kurallar writeBranchRow'unkiyle aynı (ana şubeye ve
 * seçenek kalemine yazılmaz, fiyat bağı kuralı, imzalı POST, yanıtın satırları kopyaya). Hata UserError
 */
export async function writeBranchRowOf(
  actor: string,
  input: { item: SiteMenuItem; allRows: SiteBranchPrice[]; branch: string; effectiveFrom: string; row: { priceMinor: number | null; priceMinorL: number } },
  consequence: string,
): Promise<void> {
  const { item, row } = input;
  if (input.branch === HOME_BRANCH_ID) throw new UserError("Tuzla'nın fiyatı tabanın kendisidir; sabitlenmez");
  const secret = await requireBranchWrites(consequence, input.branch);
  if (OPTION_MENU_ITEM_IDS.includes(item.id)) throw new UserError("Seçenek fiyatı şubeye göre değişmez (her şubede sitenin tabanı)");
  const rows = rowsOf(input.allRows, item.id, input.branch);
  const sent = { priceMinor: row.priceMinor, priceMinorL: row.priceMinor !== null && item.priceMinorL > 0 ? row.priceMinorL : 0, effectiveFrom: input.effectiveFrom };
  const body: BranchPriceBody = { id: item.id, branch: input.branch, actor: pushActor(actor), branchPrice: sent };
  await pushRow(secret, { item, rows, allRows: input.allRows, branch: input.branch, body, sent, consequence });
}

/** Anı gelmemiş bir şube fiyatı satırını geri alır (iptal); yürürlükteki satır geri alınmaz, yerine yeni satır yazılır */
export async function cancelBranchPrice(user: { name: string }, input: { siteMenuId: string; branch: string; effectiveFrom: string }): Promise<{ name: string }> {
  const consequence = "iptal edilmedi";
  if (!(Date.parse(input.effectiveFrom) > Date.now())) throw new UserError("Yürürlüğe girmiş şube fiyatı geri alınmaz; yeni bir fiyat yazın.");
  const secret = await requireBranchWrites(consequence, input.branch);
  const [snapshot, prices] = await Promise.all([readSiteSnapshot(), readBranchPrices()]);
  const rows = rowsOf(prices.rows, input.siteMenuId, input.branch);
  const held = rows.find((r) => Date.parse(r.effectiveFrom) === Date.parse(input.effectiveFrom));
  if (!held) throw new UserError("Bu satır panelin kopyasında yok; sayfayı yenileyin.");
  const res = await post(secret, cancelBranchBody({ id: input.siteMenuId, branch: input.branch, effectiveFrom: held.effectiveFrom, actor: user.name }), consequence, true);
  if (!res.ok) await refuse(res, input.siteMenuId, input.branch, consequence, held.effectiveFrom);
  await storeRows(input.siteMenuId, input.branch, parseBranchPriceAnswer(res.json).branchPrices, () =>
    storedRowsOf(prices.rows, input.siteMenuId, input.branch).filter((r) => Date.parse(r.effectiveFrom) !== Date.parse(held.effectiveFrom)),
    held.effectiveFrom,
  );
  return { name: snapshot.items.find((i) => i.id === input.siteMenuId)?.name ?? input.siteMenuId };
}

// ---------------------------------------------------------------- Toplu

export interface BranchBatchItem {
  productId: number;
  /** Önizlemedeki şube fiyatı */
  from: number;
  to: number;
}

export interface BranchBatchResult {
  applied: { productId: number; label: string; from: number; to: number }[];
  failed: { productId: number; label: string; from: number; to: number; reason: string }[];
  siteDown: boolean;
}

const DEADLINE_MS = 40_000;
const SITE_CONCURRENCY = 4;
const labelOf = (p: { name: string; size: string }) => `${p.name} · ${p.size}`;

/**
 * Toplu değişikliğin şube hâli: ürünler site kalemine göre gruplanır, her kalem tek gövde (M ve L birlikte). Siteye
 * bağlı olmayan ürün yazılmaz. Sıra, devre kesici ve süre taban yazımıyla aynı (runSiteGroups). Geri alma yok:
 * anı gelmemiş satır Şube fiyatı sekmesinde iptal edilir.
 */
export async function applyBranchPriceBatch(
  user: { name: string },
  input: { branch: string; effectiveFrom: string; items: readonly BranchBatchItem[] },
): Promise<BranchBatchResult> {
  const started = Date.now();
  const result: BranchBatchResult = { applied: [], failed: [], siteDown: false };
  const ids = [...new Set(input.items.map((i) => i.productId))];
  const products = ids.length
    ? await getDb()
        .select({ id: s.products.id, name: s.products.name, size: s.products.size, siteMenuId: s.products.siteMenuId, slot: s.products.siteMenuSlot })
        .from(s.products)
        .where(inArray(s.products.id, ids))
    : [];
  const byId = new Map(products.map((p) => [p.id, p]));
  const groups = new Map<string, { item: BranchBatchItem; label: string; slot: SiteMenuSlot }[]>();
  for (const item of input.items) {
    const p = byId.get(item.productId);
    if (!p) result.failed.push({ ...item, label: "Silinmiş ürün", reason: "Ürün bulunamadı" });
    else if (!p.siteMenuId || (p.slot !== "M" && p.slot !== "L")) result.failed.push({ ...item, label: labelOf(p), reason: "Şube fiyatı yalnız siteye bağlı üründe değişir" });
    else groups.set(p.siteMenuId, [...(groups.get(p.siteMenuId) ?? []), { item, label: labelOf(p), slot: p.slot }]);
  }
  // Bir grup (kalem) tek yazım: runSiteGroups'a her grup tek eleman olarak verilir
  const write = async ([siteMenuId, members]: [string, { item: BranchBatchItem; label: string; slot: SiteMenuSlot }[]]): Promise<SiteWriteOutcome> => {
    const set: { M?: number; L?: number } = {};
    const expectFrom: Partial<SlotPrices> = {};
    for (const m of members) {
      set[m.slot] = m.item.to;
      expectFrom[m.slot] = m.item.from;
    }
    try {
      const w = await writeBranchPrice(user, { siteMenuId, branch: input.branch, effectiveFrom: input.effectiveFrom, set, expectFrom }, "şube fiyatı yazılmadı");
      for (const m of members) result.applied.push({ ...m.item, label: m.label, to: w.kind === "written" ? w.after[m.slot] : m.item.to });
      return { ok: true };
    } catch (e) {
      const reason = e instanceof UserError ? e.message : "İşlem tamamlanamadı; tekrar dene";
      if (!(e instanceof UserError)) console.error("[fiyatlar] şube fiyatı toplu yazım", e);
      for (const m of members) result.failed.push({ ...m.item, label: m.label, reason });
      return { ok: false, reason, failure: pushFailureOf(e) };
    }
  };
  const run = await runSiteGroups([...groups.entries()].map((g) => [g]), write, { concurrency: SITE_CONCURRENCY, deadline: started + DEADLINE_MS });
  // Denenmeyen kalemler (devre kesici ya da süre): kalemin bütün ürünleri
  for (const f of run.failed) {
    const members = f.item[1];
    if (result.failed.some((x) => members.some((m) => m.item.productId === x.productId))) continue;
    for (const m of members) result.failed.push({ ...m.item, label: m.label, reason: f.reason });
  }
  result.siteDown = run.siteDown;
  return result;
}
