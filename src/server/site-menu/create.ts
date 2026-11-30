import "server-only";

import { eq, sql } from "drizzle-orm";

import { cleanName } from "@/lib/count-item";
import { karmaLinkBlockedText } from "@/lib/menu/branches";
import {
  buildCreateBody,
  cleanSiteName,
  createFailureMessage,
  createRows,
  duplicateMessage,
  existingSiteRows,
  isUnknownOutcome,
  OPEN_EXISTING_LINKED,
  otherBranchMessage,
  SITE_CREATE_PATH,
  SITE_CREATE_UNSUPPORTED,
  siteAdminHref,
  siteNameTaken,
  siteOnlyLinkMessage,
  siteOnlyMessage,
  siteScopeAllowed,
  type SiteCreateBody,
} from "@/lib/site-menu/create";
import type { PanelSize } from "@/lib/site-menu/new-product";
import type { SaleValues } from "@/lib/site-menu/plan";
import type { PushFailure } from "@/lib/site-menu/push";
import { errorCode, errorField, parseSiteMenuAnswer, type SiteMenuItem } from "@/lib/site-menu/schema";
import type { SiteMenuSlot } from "@/lib/site-menu/slot";
import { UserError } from "@/server/actions/util";
import { currentBranchScope } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { getDb, schema as s } from "@/server/db";
import { karmaSiteBlock } from "@/server/menu/sale-items";
import { siteLinkSecret, siteUrl } from "@/server/site-link";

import { assertNewFromSite, createLinkedProducts, LINK_OFF_ERROR, linkAllOrNothing, type LinkedProduct, type NewFromSiteResult } from "./link";
import { callSite, readMenuSyncState, readSiteSnapshot, SiteRequestError } from "./sync";

/**
 * Ürünler › Yeni ürün › "Sitede de satılsın" (B2; docs/SITE-MENU.md › Sitede de satılsın). Sıra: panelin kendi
 * denetimleri (aynı ad + boy, bekleyen öneri, sitenin kopyasında aynı adlı kalem; istek gitmeden) → kalem sitede açılır
 * (createOnSite) → aynı istekte panel ürün(ler)i açılır ve kaleme bağlanır (createLinkedProducts, var olan çekirdek).
 * Site ulaşılamazsa panelde hiçbir ürün yazılmaz.
 *
 * Sonucu bilinmeyen denemeler (zaman aşımı, ağ hatası, 5xx) ve sitede açılıp panelde açılamayan kalemler
 * integration_state'te `menu_create_attempts` altında `requestId` ile birkaç saat tutulur: aynı pencereden Tekrar dene
 * (aynı `requestId`) sitenin 409 `duplicate_name`'ini "ilk denemede açılmış" sayar, sitede açılmış kalemi yeniden
 * açmaya çalışmadan bağlar. Panel ürünü değildir; sitenin yanıtını yorumlamak için tutulan iz.
 */

const ATTEMPTS_KEY = "menu_create_attempts";
/** Deneme izi bu kadar süre tutulur (pencere açıkken yeniden denemeye yeter) */
const ATTEMPT_TTL_MS = 6 * 60 * 60_000;
/** En çok bu kadar iz */
const ATTEMPTS_MAX = 50;

interface Attempt {
  at: string;
  /** Kalem sitede açıldı ama panel ürünü açılamadı: kimliği; sonucu bilinmeyen denemede null */
  siteMenuId: string | null;
}

type Attempts = Record<string, Attempt>;

async function readAttempts(): Promise<Attempts> {
  const [row] = await getDb().select({ value: s.integrationState.value }).from(s.integrationState).where(eq(s.integrationState.key, ATTEMPTS_KEY)).limit(1);
  const v = row?.value;
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Attempts) : {};
}

/** İzi yazar (eski izler atılır); `siteMenuId` null = sonucu bilinmeyen deneme */
async function noteAttempt(requestId: string, siteMenuId: string | null): Promise<void> {
  const now = Date.now();
  const kept = Object.entries(await readAttempts())
    .filter(([id, a]) => id !== requestId && now - Date.parse(a.at) < ATTEMPT_TTL_MS)
    .sort((a, b) => Date.parse(b[1].at) - Date.parse(a[1].at))
    .slice(0, ATTEMPTS_MAX - 1);
  const value: Attempts = { [requestId]: { at: new Date(now).toISOString(), siteMenuId }, ...Object.fromEntries(kept) };
  await getDb().execute(sql`
    insert into integration_state (key, value) values (${ATTEMPTS_KEY}, ${JSON.stringify(value)}::jsonb)
    on conflict (key) do update set value = ${JSON.stringify(value)}::jsonb, updated_at = now()`);
}

/** Bu `requestId` ile önceki denemenin izi (süresi geçmediyse) */
async function priorAttempt(requestId: string): Promise<Attempt | null> {
  const a = (await readAttempts())[requestId];
  return a && Date.now() - Date.parse(a.at) < ATTEMPT_TTL_MS ? a : null;
}

export type CreateOnSiteOutcome =
  /** Kalem açık: 201 `created:true`, 200 `created:false` ya da sonucu bilinmeyen denemeden sonra 409 (`recovered`) */
  | { kind: "created"; item: SiteMenuItem | null; created: boolean; recovered: boolean }
  /** Sonucu bilinmeyen deneme (zaman aşımı, ağ, 5xx): aynı `requestId` ile yeniden denemek güvenli */
  | { kind: "unknown"; failure: PushFailure; message: string }
  /** İlk denemede 409 `duplicate_name`: sitede aynı adlı kalem var */
  | { kind: "duplicate"; item: SiteMenuItem | null };

/**
 * Kalemi sitede açar: POST {siteUrl}/api/panel/menu/items, panelin anahtarıyla imzalı, en çok 8 sn. Sitenin üç
 * yanıtını sözleşmedeki gibi işler (201, 200 `created:false`, 409 `duplicate_name`); sonucu bilinmeyen denemeyi iz
 * olarak yazar. Kesin ret (400, 401, 403, 404, 413, başka 409) UserError'dur; hiçbir şey açılmamıştır.
 */
export async function createOnSite(body: SiteCreateBody): Promise<CreateOnSiteOutcome> {
  const secret = siteLinkSecret();
  if (!secret) throw new UserError(LINK_OFF_ERROR);
  const prior = await priorAttempt(body.requestId);
  let res: Awaited<ReturnType<typeof callSite>>;
  try {
    res = await callSite(secret, SITE_CREATE_PATH, { method: "POST", body: JSON.stringify(body) });
  } catch (e) {
    if (!(e instanceof SiteRequestError)) throw e;
    await noteAttempt(body.requestId, null);
    return { kind: "unknown", failure: e.failure, message: createFailureMessage(e.failure) };
  }
  if (res.ok) {
    const created = res.status === 201 || (res.json as { created?: unknown } | null)?.created === true;
    return { kind: "created", item: parseSiteMenuAnswer(res.json), created, recovered: false };
  }
  const failure: PushFailure = { kind: "http", status: res.status, field: errorField(res.json), error: errorCode(res.json) };
  if (res.status === 409 && failure.error === "duplicate_name") {
    const item = parseSiteMenuAnswer(res.json);
    // Aynı `requestId`'nin sonucu bilinmeyen denemesinden sonra: kalem o denemede açılmış (site requestId'yi bulamadı)
    if (prior) return { kind: "created", item, created: false, recovered: true };
    return { kind: "duplicate", item };
  }
  if (isUnknownOutcome(failure)) {
    await noteAttempt(body.requestId, null);
    return { kind: "unknown", failure, message: createFailureMessage(failure) };
  }
  throw new UserError(createFailureMessage(failure), { cause: failure });
}

export interface SiteProductInput {
  /** Pencere açıkken sabit UUID */
  requestId: string;
  /** Paneldeki ad */
  name: string;
  /** Panel kategorisi */
  categoryId: number;
  /** Tek fiyatlı kalemde paneldeki boy (L fiyatı varsa M ve L açılır) */
  size: PanelSize;
  copyFromId: number | null;
  /** Sitedeki ad */
  siteName: string;
  categoryKey: string;
  priceMinor: number;
  priceMinorL: number;
  taxRatePct: number | null;
  onMenu: boolean;
  /**
   * Yeni ürün › "Hangi şubede satılacak" (Ş-E4): sitede açmak için sitenin ana şubesi seçilmiş olmalı. Siteye bağlı ürünün
   * şubeleri sitenin kuralıyla yazılır (site özelliği açık şubeler; tasarım §2.3, §8.1): öbür seçilen şubeler eklenmez.
   * Verilmezse bugünkü kural (şube seçici)
   */
  branches?: string[];
}

export type SiteProductResult =
  | {
      status: "created";
      siteMenuId: string;
      siteName: string;
      /** Sitenin ana şubesinin paneldeki adı (web ve uygulama onun) */
      homeName: string;
      /** Sitenin panelinde kalemin düzenleme sayfası (görsel, açıklama) */
      adminUrl: string;
      /** Kalem sitede Satışta açıldı */
      onMenu: boolean;
      /** Kalem ilk (sonucu bilinmeyen) denemede açılmıştı */
      recovered: boolean;
      created: NewFromSiteResult["created"];
      first: NewFromSiteResult["first"];
    }
  /** Sonucu bilinmeyen deneme: pencere açık kalır, sitenin alanları kilitlenir, Tekrar dene aynı `requestId`'yi gönderir */
  | { status: "retry"; message: string }
  /** Sitede aynı adlı kalem var: başka ad yazılır ya da o kalem Site menüsü'nden bağlanır */
  | { status: "duplicate"; message: string; siteMenuId: string | null }
  /** Kalem sitede açıldı, panel ürünü açılamadı: Tekrar dene (siteye yeniden gitmez) ya da Site menüsü › Yalnız sitede */
  | { status: "site-only"; message: string; siteMenuId: string | null };

/**
 * Yeni ürünü sitede de açar ve panelde bağlı açar. Çağıran yöneticiyi denetlemiştir (requireAdmin); site bağı,
 * sitenin `writes.create` ve `homeBranch` duyurusu, şube seçimi ("Tümü" ya da ana şube; bu adımda yalnız ana şube)
 * ve kategori burada yeniden denetlenir. Ret durumunda siteye istek gitmez.
 */
/**
 * Sitede kalem açmanın ortak koşulları ("Sitede de satılsın" ve "Sitede aç ve bağla"): site bağı, sitenin
 * `writes.create` ve `homeBranch` duyurusu, şube seçimi ("Tümü" ya da ana şube) ve sitenin kategorisi. Değilse
 * UserError; siteye istek gitmez.
 */
async function siteCreateContext(categoryKey: string, branches?: readonly string[]) {
  if (!siteLinkSecret()) throw new UserError(LINK_OFF_ERROR);
  const state = await readMenuSyncState();
  if (!state.writesCreate || !state.homeBranch) throw new UserError(SITE_CREATE_UNSUPPORTED);
  const scope = await currentBranchScope();
  const home = (await listBranches()).find((b) => b.id === state.homeBranch);
  if (!home) throw new UserError(SITE_CREATE_UNSUPPORTED);
  // Bu adımda yalnız ana şube için (K28): başka şube seçiliyken siteye istek gitmez, ürün kasadan ya da Uzaktan'dan eklenir.
  // Yeni ürün penceresi "Hangi şubede satılacak"ı gönderir (Ş-E4): ana şube seçildiyse açılır (şube seçiciden bağımsız);
  // göndermeyen eski istemcide bugünkü kural (şube seçici "Tümü" ya da ana şube)
  if (branches ? !branches.includes(home.id) : !siteScopeAllowed(scope, home.id)) throw new UserError(otherBranchMessage(home.name));
  if (!state.siteCategories.some((c) => c.key === categoryKey)) throw new UserError("Sitenin kategorisi bulunamadı; sayfayı yenileyin");
  return { scope, home };
}

/** Karma engeli varsa UserError (siteye istek gitmez); src/server/menu/sale-items.ts › karmaSiteBlock */
async function assertNoKarmaBlock(input: { productIds?: readonly number[]; name?: string }): Promise<void> {
  const blocked = await karmaSiteBlock(getDb(), input);
  if (blocked.length) throw new UserError(karmaLinkBlockedText(blocked.join(" ve ")));
}

export async function createSiteProduct(user: { id?: number; name: string }, input: SiteProductInput): Promise<SiteProductResult> {
  const { scope, home } = await siteCreateContext(input.categoryKey, input.branches);
  const name = cleanName(input.name);
  const siteName = cleanSiteName(input.siteName);
  const rows = createRows(input.priceMinorL, input.size);
  // Panelin kendi denetimleri siteye gitmeden: kalem sitede açılıp panel ürünü aynı adla takılmasın
  await assertNewFromSite(getDb(), { name, sizes: rows.map((r) => r.size), categoryId: input.categoryId }, scope);
  // Karma şubesinin menüsündeki aynı adlı bağsız kaleme girecek satır bağlanamaz (tasarım §4.2 madde 4): siteye istek
  // gitmeden reddedilir, kalem sitede sahipsiz kalmasın
  await assertNoKarmaBlock({ name });

  const prior = await priorAttempt(input.requestId);
  let siteMenuId: string;
  let recovered = false;
  if (prior?.siteMenuId) {
    // Önceki denemede sitede açıldı, panelde açılamadı: siteye yeniden gidilmez, yalnız panel ürünü açılır
    siteMenuId = prior.siteMenuId;
    recovered = true;
  } else {
    if (!prior) {
      // Sitenin kopyasında aynı adlı kalem: istek gitmez (sonucu bilinmeyen denemeden sonra kalem bu denemenin olabilir)
      const same = siteNameTaken(siteName, (await readSiteSnapshot()).items);
      if (same) return { status: "duplicate", message: duplicateMessage(same.name), siteMenuId: same.id };
    }
    const outcome = await createOnSite(
      buildCreateBody({
        requestId: input.requestId,
        actor: user.name,
        name: siteName,
        categoryKey: input.categoryKey,
        priceMinor: input.priceMinor,
        priceMinorL: input.priceMinorL,
        taxRatePct: input.taxRatePct,
        onMenu: input.onMenu,
      }),
    );
    if (outcome.kind === "unknown") return { status: "retry", message: outcome.message };
    if (outcome.kind === "duplicate") return { status: "duplicate", message: duplicateMessage(outcome.item?.name ?? siteName), siteMenuId: outcome.item?.id ?? null };
    if (!outcome.item) {
      // Site açtı ama yanıtındaki kalem okunamadı: Tekrar dene aynı requestId'yi gönderir (site aynı kalemi döner)
      await noteAttempt(input.requestId, null);
      return { status: "site-only", message: siteOnlyMessage("sitenin yanıtı okunamadı"), siteMenuId: null };
    }
    siteMenuId = outcome.item.id;
    recovered = outcome.recovered || !outcome.created;
  }

  let linked: NewFromSiteResult;
  try {
    linked = await createLinkedProducts(
      user,
      { siteMenuId, name, categoryId: input.categoryId, rows, copyFromId: input.copyFromId },
      { action: "Yeni ürün (sitede de açıldı)", note: recovered ? "kalem ilk denemede sitede açılmıştı" : undefined },
    );
  } catch (e) {
    if (!(e instanceof UserError)) console.error("[menu] sitede açılan ürün panelde açılamadı", e);
    await noteAttempt(input.requestId, siteMenuId);
    return { status: "site-only", message: siteOnlyMessage(e instanceof UserError ? e.message : "panelde beklenmeyen bir hata oluştu"), siteMenuId };
  }
  const onMenu = linked.created.some((c) => c.showOnMenu);
  return {
    status: "created",
    siteMenuId,
    siteName: linked.siteName,
    homeName: home.name,
    adminUrl: siteAdminHref(siteUrl(), siteMenuId),
    onMenu,
    recovered,
    created: linked.created,
    first: linked.first,
  };
}

export interface ExistingOnSiteInput {
  /** Pencere açıkken sabit UUID */
  requestId: string;
  /** Kartı açık panel ürünü; aynı adın M ve L satırları birlikte (existingSiteRows) */
  productId: number;
  siteName: string;
  categoryKey: string;
  /** M ya da tek fiyat (kuruş) */
  priceMinor: number;
  /** L fiyatı (kuruş): iki satırda zorunlu, tek satırda 0 */
  priceMinorL: number;
  taxRatePct: number | null;
  onMenu: boolean;
}

export type ExistingOnSiteResult =
  | {
      status: "linked";
      siteMenuId: string;
      siteName: string;
      homeName: string;
      adminUrl: string;
      onMenu: boolean;
      recovered: boolean;
      /** Bağlanan satırlar ve bağlandıktan sonraki (sitenin) değerleri */
      linked: { productId: number; label: string; slot: SiteMenuSlot; after: SaleValues }[];
    }
  | Extract<SiteProductResult, { status: "retry" | "duplicate" | "site-only" }>;

/**
 * Ürün kartı › Site menüsü › "Sitede aç ve bağla" (docs/SITE-MENU.md › Var olan ürünü sitede açmak): seçenek
 * görünmeden önce yalnız panelde açılmış ürünü sitede açar (createOnSite; üç yanıt ve deneme izi "Sitede de
 * satılsın"daki gibi) ve var olan satır(lar)ı kaleme bağlar (M → M yuvası, L → L yuvası). Yeni panel ürünü açılmaz;
 * reçete, fiyat geçmişi ve satışlar yerinde kalır. Çağıran yöneticiyi denetlemiştir (requireAdmin); koşullar
 * siteCreateContext'te, ek olarak satırların hiçbiri bağlı olmamalı. Ret durumunda siteye istek gitmez.
 */
export async function openExistingSiteProduct(user: { id?: number; name: string }, input: ExistingOnSiteInput): Promise<ExistingOnSiteResult> {
  const { home } = await siteCreateContext(input.categoryKey);
  const all = await getDb()
    .select({ id: s.products.id, name: s.products.name, size: s.products.size, price: s.products.price, siteMenuId: s.products.siteMenuId })
    .from(s.products);
  const product = all.find((p) => p.id === input.productId);
  if (!product) throw new UserError("Ürün bulunamadı; sayfayı yenileyin");
  const rows = existingSiteRows(product, all);
  if (rows.some((r) => all.find((p) => p.id === r.productId)?.siteMenuId)) throw new UserError(OPEN_EXISTING_LINKED);
  if (rows.length === 2 && input.priceMinorL <= 0) throw new UserError("L fiyatını girin: ürünün M ve L boyu var");
  if (rows.length === 1 && input.priceMinorL !== 0) throw new UserError("Bu ürün tek fiyatlı; L fiyatı girilmez. Sayfayı yenileyin");
  // Karma şubesinin menüsündeki bağsız ürün siteye bağlanmaz (tasarım §4.2 madde 4): siteye istek gitmeden reddedilir
  // (önce açıp sonra bağlamayı reddetmek kalemi sitede sahipsiz bırakır, site eşitlemesi kasada ikizini açardı)
  await assertNoKarmaBlock({ productIds: rows.map((r) => r.productId) });
  const siteName = cleanSiteName(input.siteName);

  const prior = await priorAttempt(input.requestId);
  let siteMenuId: string;
  let recovered = false;
  if (prior?.siteMenuId) {
    // Önceki denemede sitede açıldı, bağlanamadı: siteye yeniden gidilmez, yalnız bağlanır
    siteMenuId = prior.siteMenuId;
    recovered = true;
  } else {
    if (!prior) {
      const same = siteNameTaken(siteName, (await readSiteSnapshot()).items);
      if (same) return { status: "duplicate", message: duplicateMessage(same.name), siteMenuId: same.id };
    }
    const outcome = await createOnSite(
      buildCreateBody({
        requestId: input.requestId,
        actor: user.name,
        name: siteName,
        categoryKey: input.categoryKey,
        priceMinor: input.priceMinor,
        priceMinorL: input.priceMinorL,
        taxRatePct: input.taxRatePct,
        onMenu: input.onMenu,
      }),
    );
    if (outcome.kind === "unknown") return { status: "retry", message: outcome.message };
    if (outcome.kind === "duplicate") return { status: "duplicate", message: duplicateMessage(outcome.item?.name ?? siteName), siteMenuId: outcome.item?.id ?? null };
    if (!outcome.item) {
      await noteAttempt(input.requestId, null);
      return { status: "site-only", message: siteOnlyLinkMessage("sitenin yanıtı okunamadı"), siteMenuId: null };
    }
    siteMenuId = outcome.item.id;
    recovered = outcome.recovered || !outcome.created;
  }

  let linked: LinkedProduct[];
  try {
    linked = await linkAllOrNothing(
      user,
      rows.map((r) => ({ productId: r.productId, siteMenuId, slot: r.slot })),
      { action: "Ürün sitede açıldı ve bağlandı", note: recovered ? "kalem ilk denemede sitede açılmıştı" : undefined },
    );
  } catch (e) {
    if (!(e instanceof UserError)) console.error("[menu] sitede açılan ürün bağlanamadı", e);
    await noteAttempt(input.requestId, siteMenuId);
    return { status: "site-only", message: siteOnlyLinkMessage(e instanceof UserError ? e.message : "panelde beklenmeyen bir hata oluştu"), siteMenuId };
  }
  return {
    status: "linked",
    siteMenuId,
    siteName: linked[0]?.siteName ?? siteName,
    homeName: home.name,
    adminUrl: siteAdminHref(siteUrl(), siteMenuId),
    onMenu: linked.some((l) => l.after.showOnMenu),
    recovered,
    linked: linked.map((l) => ({ productId: l.productId, label: l.label, slot: l.slot, after: l.after })),
  };
}
