import "server-only";

import { eq, sql } from "drizzle-orm";

import { siteBagli } from "@/lib/branch-features";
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
  type SiteFace,
} from "@/lib/site-menu/create";
import { createBranchesUnsettledMessage, extraCreateBranches } from "@/lib/site-menu/listed";
import type { PanelSize } from "@/lib/site-menu/new-product";
import type { SaleValues } from "@/lib/site-menu/plan";
import type { PushFailure } from "@/lib/site-menu/push";
import { errorCode, errorField, errorMessage, parseSiteMenuAnswer, type SiteMenuItem, type SiteMenuList } from "@/lib/site-menu/schema";
import type { SiteMenuSlot } from "@/lib/site-menu/slot";
import { UserError } from "@/server/actions/util";
import { currentBranchScope } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { getDb, schema as s } from "@/server/db";
import { karmaSiteBlock } from "@/server/menu/sale-items";
import { pinCreatedBranches } from "@/server/prices/pin";
import { siteLinkSecret, siteUrl } from "@/server/site-link";

import { assertNewFromSite, createLinkedProducts, fetchListOrFail, LINK_OFF_ERROR, linkAllOrNothing, type LinkedProduct, type NewFromSiteResult } from "./link";
import { homeOwnRefusals } from "./link-prices";
import { closeExtraBranch } from "./listed";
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
  | {
      kind: "created";
      item: SiteMenuItem | null;
      created: boolean;
      recovered: boolean;
      /** Sitenin `otherBranchesClosed`'u (öbür şubelerin satırı yazıldı mı); yanıtta yoksa null */
      closed: boolean | null;
    }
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
    const answer = res.json as { created?: unknown; otherBranchesClosed?: unknown } | null;
    const created = res.status === 201 || answer?.created === true;
    const closed = typeof answer?.otherBranchesClosed === "boolean" ? answer.otherBranchesClosed : null;
    return { kind: "created", item: parseSiteMenuAnswer(res.json), created, recovered: false, closed };
  }
  const failure: PushFailure = { kind: "http", status: res.status, field: errorField(res.json), error: errorCode(res.json), message: errorMessage(res.json) };
  if (res.status === 409 && failure.error === "duplicate_name") {
    const item = parseSiteMenuAnswer(res.json);
    // Aynı `requestId`'nin sonucu bilinmeyen denemesinden sonra: kalem o denemede açılmış (site requestId'yi bulamadı)
    if (prior) return { kind: "created", item, created: false, recovered: true, closed: null };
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
      /** Ürünün müşteri yüzü (P5: yalnız Marina'da ya da iki şubede); bildirim bunu söyler */
      face: SiteFace;
      /** Sitenin panelinde kalemin düzenleme sayfası (görsel, açıklama) */
      adminUrl: string;
      /** Kalem sitede Satışta açıldı */
      onMenu: boolean;
      /** Kalem ilk (sonucu bilinmeyen) denemede açılmıştı */
      recovered: boolean;
      created: NewFromSiteResult["created"];
      first: NewFromSiteResult["first"];
      /** P5-Ş1-c: ana şube dışında birlikte açılan şubelerin fiyatının sabitlenmesi (yazılan ya da yazılamayan) */
      pins: Awaited<ReturnType<typeof pinCreatedBranches>>;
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
  const all = await listBranches();
  const home = all.find((b) => b.id === state.homeBranch);
  if (!home) throw new UserError(SITE_CREATE_UNSUPPORTED);
  // Müşteri yüzü (P5): site `writes.createBranches` duyurduysa seçilen site şubeleri (ana şube dışındaki de, ör. yalnız
  // Marina) gövdenin `branches`'ı olur; yalnız ana şube seçiliyse alan gönderilmez (bugünkü istek bayt bayt aynı).
  // Duyurmadıysa bugünkü kural (K28): yalnız ana şube için; başka şube seçiliyken siteye istek gitmez, ürün kasadan ya
  // da Uzaktan'dan eklenir. Yeni ürün penceresi "Hangi şubede satılacak"ı gönderir (Ş-E4: şube seçiciden bağımsız);
  // göndermeyen eski istemcide şube seçici ("Tümü" ya da ana şube)
  let siteBranches: string[] | null = null;
  let face: SiteFace = { home: home.name, others: [] };
  const chosen = branches ? all.filter((b) => branches.includes(b.id) && b.kind === "fiziksel" && b.active && siteBagli(b)) : [];
  if (branches && state.writesCreateBranches && chosen.length) {
    const ids = chosen.map((b) => b.id);
    if (!(ids.length === 1 && ids[0] === home.id)) siteBranches = ids;
    face = { home: ids.includes(home.id) ? home.name : null, others: chosen.filter((b) => b.id !== home.id).map((b) => b.name) };
  } else if (branches ? !branches.includes(home.id) : !siteScopeAllowed(scope, home.id)) {
    throw new UserError(otherBranchMessage(home.name));
  }
  if (!state.siteCategories.some((c) => c.key === categoryKey)) throw new UserError("Sitenin kategorisi bulunamadı; sayfayı yenileyin");
  return { scope, home, siteBranches, face, names: new Map(all.map((b) => [b.id, b.name])) };
}

/**
 * `branches` ile açılan kalemin şubeleri istenen gibi mi (sitenin "P5 için" maddesi): yanıtta `otherBranchesClosed:
 * false` ya da `item.branches` istenenlerden fazlaysa önce aynı `requestId`'yle açılış bir kez yeniden denenir (site
 * eksik listesiz satırı yazar), olmazsa fazla şubeye `{id, branch, listed: false}` yazılır. Düzelmezse null: çağıran
 * panelde ürün açmaz, "Tekrar dene" aynı isteği gönderir (kalem sitede kalır; bir sonraki deneme yine düzeltir).
 * İstenen şube ana şubeyi içermiyorsa ve kalem bu yüzden taslak kaldıysa, düzeldikten sonra menüye konur (şubesiz
 * "menüye geri koy" listesiz ana şube satırını açmaz; sitenin docs/PANEL-MENU.md'si)
 */
async function settleCreateBranches(
  body: SiteCreateBody,
  first: { item: SiteMenuItem | null; closed: boolean | null },
  names: ReadonlyMap<string, string>,
): Promise<{ ok: true; item: SiteMenuItem | null } | { ok: false; message: string }> {
  const requested = body.branches;
  if (!requested?.length) return { ok: true, item: first.item };
  let item = first.item;
  let extra = extraCreateBranches(requested, item, first.closed);
  if (extra && !extra.length) return { ok: true, item };
  const secret = siteLinkSecret();
  const nameOf = (ids: readonly string[] | null) => (ids?.length ? ids.map((b) => names.get(b) ?? b).join(" ve ") : "öbür şube");
  if (!secret) return { ok: false, message: createBranchesUnsettledMessage(nameOf(extra)) };
  // 1) Aynı requestId: site ilk açılışın yazamadığı listesiz satırı şimdi yazar (fillNotListed)
  try {
    const again = await createOnSite(body);
    if (again.kind === "created" && again.item) item = again.item;
  } catch (e) {
    if (!(e instanceof UserError)) throw e;
  }
  extra = extraCreateBranches(requested, item, null);
  // 2) Fazla şubeye listed:false
  if (item && extra?.length) {
    for (const branch of extra) {
      try {
        item = await closeExtraBranch(secret, item, branch, body.actor, names.get(branch) ?? branch);
      } catch (e) {
        if (!(e instanceof UserError)) throw e;
        return { ok: false, message: createBranchesUnsettledMessage(nameOf(extra)) };
      }
    }
    extra = extraCreateBranches(requested, item, null);
  }
  if (!item || extra === null || extra.length) return { ok: false, message: createBranchesUnsettledMessage(nameOf(extra)) };
  // Ana şubenin satırı ilk açılışta yazılamadıysa kalem taslak kaldı: istenen menüdeyse şimdi menüye konur
  if (body.onMenu && item.onMenu === false) {
    try {
      const res = await callSite(secret, "/api/panel/menu", { method: "POST", body: JSON.stringify({ id: item.id, isActive: true, actor: body.actor }) });
      const answer = res.ok ? parseSiteMenuAnswer(res.json) : null;
      if (answer) item = { ...answer, branches: answer.branches ?? item.branches };
    } catch (e) {
      // Kalem taslak kalır (bildirim "menüde gizli" der); ürün kartından QR menüde göster ile açılır
      if (!(e instanceof SiteRequestError)) throw e;
    }
  }
  return { ok: true, item };
}

/** Ürünün kaleminin menüsünde (`on_menu`) olduğu, `site` özelliği açık şubeler (P5: "Sitede aç ve bağla"nın şubeleri) */
export async function productSiteBranches(productId: number): Promise<string[]> {
  const rows = (await getDb().execute(sql`
    select b.branch_id
    from products p
    join sale_item_branches b on b.sale_item_id = p.sale_item_id and b.on_menu
    join branches br on br.id = b.branch_id and br.active and br.kind = 'fiziksel' and 'site' = any (br.features)
    where p.id = ${productId}
    order by br.sort_order, br.name`)) as unknown as { branch_id: string }[];
  return rows.map((r) => r.branch_id);
}

/** Karma engeli varsa UserError (siteye istek gitmez); src/server/menu/sale-items.ts › karmaSiteBlock */
async function assertNoKarmaBlock(input: { productIds?: readonly number[]; name?: string }): Promise<void> {
  const blocked = await karmaSiteBlock(getDb(), input);
  if (blocked.length) throw new UserError(karmaLinkBlockedText(blocked.join(" ve ")));
}

export async function createSiteProduct(user: { id?: number; name: string }, input: SiteProductInput): Promise<SiteProductResult> {
  const { scope, home, siteBranches, face, names } = await siteCreateContext(input.categoryKey, input.branches);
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
    const body = buildCreateBody({
      requestId: input.requestId,
      actor: user.name,
      name: siteName,
      categoryKey: input.categoryKey,
      priceMinor: input.priceMinor,
      priceMinorL: input.priceMinorL,
      taxRatePct: input.taxRatePct,
      onMenu: input.onMenu,
      ...(siteBranches ? { branches: siteBranches } : {}),
    });
    const outcome = await createOnSite(body);
    if (outcome.kind === "unknown") return { status: "retry", message: outcome.message };
    if (outcome.kind === "duplicate") return { status: "duplicate", message: duplicateMessage(outcome.item?.name ?? siteName), siteMenuId: outcome.item?.id ?? null };
    if (!outcome.item) {
      // Site açtı ama yanıtındaki kalem okunamadı: Tekrar dene aynı requestId'yi gönderir (site aynı kalemi döner)
      await noteAttempt(input.requestId, null);
      return { status: "site-only", message: siteOnlyMessage("sitenin yanıtı okunamadı"), siteMenuId: null };
    }
    // Kalem istenen şubelerin dışında listelenmiş olabilir (bir satır yazılamadı): düzelmeden panelde ürün açılmaz
    const settled = await settleCreateBranches(body, { item: outcome.item, closed: outcome.closed }, names);
    if (!settled.ok) {
      await noteAttempt(input.requestId, null);
      return { status: "retry", message: settled.message };
    }
    siteMenuId = outcome.item.id;
    recovered = outcome.recovered || !outcome.created;
  }

  let linked: NewFromSiteResult;
  // Bağlamanın listesi (kalem açıldıktan sonra okunur, kopyaya yazılır): şubelerin fiyatının sabitlenmesinin kanıtı da o
  let list: SiteMenuList;
  try {
    list = await fetchListOrFail("ürün açılmadı");
    linked = await createLinkedProducts(
      user,
      { siteMenuId, name, categoryId: input.categoryId, rows, copyFromId: input.copyFromId },
      { action: "Yeni ürün (sitede de açıldı)", note: recovered ? "kalem ilk denemede sitede açılmıştı" : undefined, list },
    );
  } catch (e) {
    if (!(e instanceof UserError)) console.error("[menu] sitede açılan ürün panelde açılamadı", e);
    await noteAttempt(input.requestId, siteMenuId);
    return { status: "site-only", message: siteOnlyMessage(e instanceof UserError ? e.message : "panelde beklenmeyen bir hata oluştu"), siteMenuId };
  }
  const onMenu = linked.created.some((c) => c.showOnMenu);
  // P5-Ş1-c: Tuzla ile birlikte açılan şubenin (Marina) bugünkü fiyatı kendi satırı olur; hata atmaz, sonucu döner
  const pins = await pinCreatedBranches(user, { siteMenuId, list });
  return {
    status: "created",
    siteMenuId,
    siteName: linked.siteName,
    homeName: home.name,
    face,
    adminUrl: siteAdminHref(siteUrl(), siteMenuId),
    onMenu,
    recovered,
    created: linked.created,
    first: linked.first,
    pins,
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
      /** Ürünün müşteri yüzü (P5) */
      face: SiteFace;
      adminUrl: string;
      onMenu: boolean;
      recovered: boolean;
      /** Bağlanan satırlar ve bağlandıktan sonraki (sitenin) değerleri */
      linked: { productId: number; label: string; slot: SiteMenuSlot; after: SaleValues }[];
      /** Bağlanınca kalkan ileri tarihli panel şube fiyatları (iletinin sonuna); yoksa null */
      plansDropped: string | null;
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
  // P5: site `branches` ile açmayı duyurduysa ürün, kaleminin menüsünde olduğu site şubelerinde açılır (Marina'ya özel
  // ürün yalnız Marina'da); şubesiz ürün ya da eski site bugünkü kural (ana şube, şube seçici)
  const membership = (await readMenuSyncState()).writesCreateBranches ? await productSiteBranches(input.productId) : [];
  const { home, siteBranches, face, names } = await siteCreateContext(input.categoryKey, membership.length ? membership : undefined);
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
  // Ana şubenin elle girilmiş fiyatı sitenin fiyatından farklıysa bağlanmaz (KALANLAR §4 #11 a; link-prices.ts ›
  // homeOwnRefusals): siteye istek gitmeden reddedilir, kalem sitede sahipsiz kalmaz
  if (!siteBranches || siteBranches.includes(home.id)) {
    const checks = rows.map((r) => ({ productId: r.productId, siteMenuId: "", slot: r.slot, siteMinor: r.slot === "L" ? input.priceMinorL : input.priceMinor }));
    const [refusal] = (await homeOwnRefusals(getDb(), home.id, checks, Date.now())).values();
    if (refusal) throw new UserError(refusal);
  }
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
    const body = buildCreateBody({
      requestId: input.requestId,
      actor: user.name,
      name: siteName,
      categoryKey: input.categoryKey,
      priceMinor: input.priceMinor,
      priceMinorL: input.priceMinorL,
      taxRatePct: input.taxRatePct,
      onMenu: input.onMenu,
      ...(siteBranches ? { branches: siteBranches } : {}),
    });
    const outcome = await createOnSite(body);
    if (outcome.kind === "unknown") return { status: "retry", message: outcome.message };
    if (outcome.kind === "duplicate") return { status: "duplicate", message: duplicateMessage(outcome.item?.name ?? siteName), siteMenuId: outcome.item?.id ?? null };
    if (!outcome.item) {
      await noteAttempt(input.requestId, null);
      return { status: "site-only", message: siteOnlyLinkMessage("sitenin yanıtı okunamadı"), siteMenuId: null };
    }
    const settled = await settleCreateBranches(body, { item: outcome.item, closed: outcome.closed }, names);
    if (!settled.ok) {
      await noteAttempt(input.requestId, null);
      return { status: "retry", message: settled.message };
    }
    siteMenuId = outcome.item.id;
    recovered = outcome.recovered || !outcome.created;
  }

  let linked: LinkedProduct[];
  let plansDropped: string | null;
  try {
    ({ linked, plansDropped } = await linkAllOrNothing(
      user,
      rows.map((r) => ({ productId: r.productId, siteMenuId, slot: r.slot })),
      { action: "Ürün sitede açıldı ve bağlandı", note: recovered ? "kalem ilk denemede sitede açılmıştı" : undefined },
    ));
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
    face,
    adminUrl: siteAdminHref(siteUrl(), siteMenuId),
    onMenu: linked.some((l) => l.after.showOnMenu),
    recovered,
    linked: linked.map((l) => ({ productId: l.productId, label: l.label, slot: l.slot, after: l.after })),
    plansDropped,
  };
}
