import { z } from "zod";

/**
 * laffogato.net menüsünün panele görünen biçimi (sitedeki karşılığı src/lib/panel/menu-link-core.ts, sözleşme
 * sitenin docs/PANEL-MENU.md'si; panel tarafı docs/SITE-MENU.md). Saf modül: sunucu ve testler paylaşır.
 *
 * Okuma (GET /api/panel/menu): { version: 1, now, items: [...], writes?, branchPrices?, homeBranch?, categories? }, bütün kalemler, satışta
 * olmayanlar da. `branchPrices` (23 Kas 2026, sitenin "Şube fiyatı"): bütün şubelerin kendi fiyat satırları, eskiden
 * yeniye; panelin okumasında gelir (taban okumada da), kalemlerin fiyatı tabandır (Tuzla). Bozuksa yok sayılır.
 * `writes` sitenin yazma ucunun yeni isteğe bağlı alanları kabul ettiğinin duyurusudur (`{ expect: true }`;
 * docs/planlar/senkron.md §3.1 › Yetenek bayrağı): panel `expect`'i yalnız son çekmede bunu gördüyse gönderir.
 * Yazma (POST /api/panel/menu) yanıtı: { item } aynı biçimde; 409 `stale` yanıtı da güncel kalemi taşır.
 * `homeBranch` (uygulamanın ve webin şubesi), `categories` (sitenin kategorileri, menü sırasıyla) ve `writes.create`
 * (kalem açma ucu POST /api/panel/menu/items var; Ürünler › Yeni ürün › "Sitede de satılsın") isteğe bağlıdır; yoksa
 * ya da bozuksa yok sayılır, liste yine kabul edilir (docs/planlar/menu-yonetimi.md §6.1). `writes.name` (29 Kas 2026):
 * yazma ucu kalemin adını da alır (`name`, `expect.name`; ürün kartı › "Sitedeki adı", Site menüsü › "ModPOS adları").
 *
 * Kalemin şubeleri (P5, 30 Kas 2026; sitenin docs/PANEL-MENU.md › Kalemin şubeleri, tasarım
 * docs/planlar/kasa-menu-panelden.md §8.1): kalemde `branches` (kalemi listeleyen şubeler, sitenin sırasıyla), `listed`
 * (okumanın şubesi, panelde ana şube, kalemi listeliyor mu) ve `onMenu` (sitenin menü bayrağı, her şube). Üçü de isteğe
 * bağlıdır: eski sitede yoksa ya da bozuksa yok sayılır, kalem bugünkü gibi okunur. `writes.listed` (yazma ucu
 * `{id, branch, listed}` alır) ve `writes.createBranches` (kalem açma ucu `branches` alır) yeni bayraklardır.
 * Ana şubede listesiz kalem (yalnız öbür şubede satılan, ör. Marina'ya özel) okumada `isActive: false` gelir; panel onu
 * "Tükendi" saymaz: durumu `onMenu`'dur (normalizeListed).
 *
 * P10 (2 Ara 2026): kalemde `archived` (S4, menüden kaldırıldı; yalnız `true` saklanır), `writes.archive` (yazım
 * `archived`'ı alır) ve `writes.category` (S5, yazım var olan kalemin `categoryKey`'ini alır). Üçü de isteğe bağlıdır;
 * eski sitede yok: ürün kartında "Menüden kaldır" ve "Menü kategorisi" kapalı, nedeni yazılı.
 *
 * Fiyat ve durum alanları (id, priceMinor, priceMinorL, isActive) katıdır: biri bozuksa liste bütünüyle reddedilir
 * (bozuk satırı atlamak onu "sitede silinmiş" gösterip bağlantıyı kaldırırdı). Ad, kategori, sıra ve zaman gösterim
 * içindir; bozuksa boş ya da 0 sayılır, metinler kısaltılır. Bilinmeyen yeni alanlar atılır (site v1'e alan ekleyebilir).
 */

/** Sitenin liste sürümü; panel tanımadığı sürümü uygulamaz */
export const SITE_MENU_VERSION = 1;
/** Sitenin katalog tavanı (kuruş, KDV dahil): CATALOG_MONEY_MAX_MINOR = 1.000.000 ₺ */
export const SITE_MONEY_MAX_MINOR = 100_000_000;
/** Sitenin olay kaydına düşen panel kullanıcısı adı en çok bu kadar karakter */
export const SITE_ACTOR_MAX = 80;
/** Kalem kimliği (mnu-0011): sitenin yazma ucunun kuralıyla aynı */
export const SITE_MENU_ID = /^[a-z0-9][a-z0-9-]{1,63}$/;
/** Listede en çok bu kadar kalem (fazlası bozuk yanıt sayılır) */
export const SITE_MENU_MAX_ITEMS = 2000;

export interface SiteMenuItem {
  id: string;
  name: string;
  categoryKey: string;
  categoryLabel: string;
  /** Kuruş, KDV dahil: M ya da tek fiyat */
  priceMinor: number;
  /** Kuruş, KDV dahil: L; 0 = kalem tek boy */
  priceMinorL: number;
  /** "Satışta"; false = "Tükendi" */
  isActive: boolean;
  sortOrder: number;
  updatedAt: string;
  /**
   * Okumanın şubesi (panelde ana şube) kalemi listeliyor mu (P5); eski sitede yok. false: kalem ana şubenin menüsünde
   * değil (web ve şubesiz uygulamada görünmez), yalnız `branches`'taki şubelerde satılır
   */
  listed?: boolean;
  /** Kalemi listeleyen şubeler, sitenin sırasıyla (P5); eski sitede yok: bugünkü davranış (her site şubesi) */
  branches?: string[];
  /** Sitenin menü bayrağı (her şube; taslak ya da sitede menüden kaldırılmış: false); eski sitede yok */
  onMenu?: boolean;
  /**
   * Menüden kaldırıldı (S4, sitenin "Menüden kaldır"; her şube, uygulama, web, kasalar). Yalnız `true` gelince alanda
   * durur; eski sitede ya da kaldırılmamış kalemde yok (kopyanın eski biçimi aynı kalır). P10
   */
  archived?: boolean;
  /**
   * Kalemin görseli (S2, site src/lib/admin/menu-panel-images.ts): sitenin yolu (`/menu/studio/latte.webp`) ya da tam
   * adres, fotoğrafın kendisi asla. Yalnız gelince alanda durur; kasaya giden tam adres src/lib/menu/urun-gorseli.ts ›
   * siteGorselAdresi (yalnız sitenin kökünde https)
   */
  image?: string;
}

/** Sitenin görsel değeri en çok bu kadar karakter (fazlası yok sayılır) */
const SITE_IMAGE_MAX = 500;

/** Şube anahtarı (tuzla, marina): sitenin `SITE_BRANCHES`'ı, panelin şube kimliğiyle aynı */
export const SITE_BRANCH_KEY = /^[a-z][a-z0-9-]{1,23}$/;
/** Kalemin şube listesi en çok bu kadar (fazlası bozuk sayılır, alan yok sayılır) */
export const SITE_ITEM_BRANCHES_MAX = 20;

const isoTime = z
  .string()
  .max(40)
  .refine((v) => Number.isFinite(Date.parse(v)), "Geçersiz zaman");
const minor = z.number().int().min(0).max(SITE_MONEY_MAX_MINOR);
const label = (max: number) =>
  z
    .string()
    .catch("")
    .transform((v) => v.trim().slice(0, max));

export const siteMenuItemSchema = z.object({
  id: z.string().regex(SITE_MENU_ID),
  name: label(120),
  categoryKey: label(40),
  categoryLabel: label(60),
  priceMinor: minor,
  priceMinorL: minor,
  isActive: z.boolean(),
  sortOrder: z.number().int().catch(0),
  updatedAt: z
    .string()
    .catch("")
    .transform((v) => (Number.isFinite(Date.parse(v)) ? v.slice(0, 40) : "")),
  // P5: isteğe bağlı; bozuksa yok sayılır (kalem bugünkü gibi okunur)
  listed: z.boolean().optional().catch(undefined),
  branches: z
    .array(z.string().regex(SITE_BRANCH_KEY))
    .max(SITE_ITEM_BRANCHES_MAX)
    .transform((v) => [...new Set(v)])
    .optional()
    .catch(undefined),
  onMenu: z.boolean().optional().catch(undefined),
  // S4: isteğe bağlı; bozuksa yok sayılır (kaldırılmamış sayılır)
  archived: z.boolean().optional().catch(undefined),
  // S2 görsel: isteğe bağlı; yalnız site yolu ya da http(s) adresi; bozuk, `data:` ya da çok uzunsa yok sayılır
  image: z
    .string()
    .max(SITE_IMAGE_MAX)
    .transform((v) => v.trim())
    .refine((v) => (v.startsWith("/") && !v.startsWith("//")) || /^https?:\/\//i.test(v))
    .nullish()
    .catch(undefined),
});

type ParsedItem = z.output<typeof siteMenuItemSchema>;

/**
 * Ayrıştırılan kalem panelin biçiminde: gelmeyen isteğe bağlı alan nesnede hiç yer almaz (kopyada ve testlerde eski
 * biçim aynı kalır). Ana şubede listesiz kalemin durumu sitenin menü bayrağıdır (`onMenu`): kalem öbür şubede satılır,
 * panelin "Tükendi"si ana şubenin satırıdır ve ona yazılmaz (src/lib/site-menu/push.ts › planPush). Böylece Marina'ya
 * özel ürün panelde QR menüden kalkmış görünmez, Tükenenler'e düşmez.
 */
export function normalizeListed(item: ParsedItem): SiteMenuItem {
  const out: SiteMenuItem = {
    id: item.id,
    name: item.name,
    categoryKey: item.categoryKey,
    categoryLabel: item.categoryLabel,
    priceMinor: item.priceMinor,
    priceMinorL: item.priceMinorL,
    isActive: item.listed === false ? (item.onMenu ?? item.isActive) : item.isActive,
    sortOrder: item.sortOrder,
    updatedAt: item.updatedAt,
  };
  if (item.listed !== undefined) out.listed = item.listed;
  if (item.branches !== undefined) out.branches = item.branches;
  if (item.onMenu !== undefined) out.onMenu = item.onMenu;
  if (item.archived === true) out.archived = true;
  if (item.image) out.image = item.image;
  return out;
}

/** Kalem ana şubede listesiz mi (yalnız öbür şubede satılıyor); eski sitede hiçbir kalem değil */
export function notListedAtHome(item: Pick<SiteMenuItem, "listed"> | null | undefined): boolean {
  return item?.listed === false;
}

/**
 * Şubenin kendi fiyat satırı (sitenin `menu_item_branch_prices`'ı; src/lib/prices/branch.ts): `priceMinor` M ya da tek
 * boy, null = o andan sonra yine taban; `priceMinorL` 0 = taban L; `effectiveFrom` UTC ISO an (sitenin saklayışı)
 */
export interface SiteBranchPrice {
  /** Kalem kimliği (mnu-0011) */
  id: string;
  branch: string;
  priceMinor: number | null;
  priceMinorL: number;
  effectiveFrom: string;
  createdAt: string;
  /**
   * Ana şubenin (Tuzla) zamanlı satırı anı gelince sitenin tabanına bir kez işlenir; işlendiği an (site #337, isteğe
   * bağlı). İşlenmiş Tuzla satırı artık tabandadır, fiyat hesabına girmez (src/lib/prices/branch.ts › rowsOf). Eski
   * site göndermez
   */
  appliedAt?: string | null;
}

export const siteBranchPriceSchema = z
  .object({
    id: z.string().regex(SITE_MENU_ID),
    branch: z.string().regex(/^[a-z][a-z0-9-]{1,23}$/),
    priceMinor: z.number().int().min(1).max(SITE_MONEY_MAX_MINOR).nullable(),
    priceMinorL: minor,
    effectiveFrom: isoTime,
    createdAt: z
      .string()
      .catch("")
      .transform((v) => (Number.isFinite(Date.parse(v)) ? v.slice(0, 40) : "")),
    appliedAt: z.string().nullish().catch(null),
  })
  // `appliedAt` yalnız işlenmiş (Tuzla) satırda saklanır; yoksa ya da bozuksa alan hiç yok (eski satırla aynı biçim)
  .transform(({ appliedAt, ...r }): SiteBranchPrice => (appliedAt && Number.isFinite(Date.parse(appliedAt)) ? { ...r, appliedAt: appliedAt.slice(0, 40) } : r));

/** Sitenin şube fiyatı satırları en çok bu kadar (fazlası bozuk sayılır, satırlar yok sayılır) */
export const SITE_BRANCH_PRICES_MAX = 20_000;
/** Bozuk ya da yoksa null: liste yine kabul edilir (fiyat listesi şube satırlarından önemlidir) */
const branchPricesSchema = z.array(siteBranchPriceSchema).max(SITE_BRANCH_PRICES_MAX).optional().catch(undefined);

/** Yetenek bayrağı: yoksa ya da bozuksa hiçbir yeni alan duyurulmamış sayılır (eski site) */
const writesSchema = z
  .object({
    expect: z.boolean().catch(false),
    branchPrice: z.boolean().catch(false),
    homeBranchPrice: z.boolean().catch(false),
    create: z.boolean().catch(false),
    name: z.boolean().catch(false),
    listed: z.boolean().catch(false),
    createBranches: z.boolean().catch(false),
    archive: z.boolean().catch(false),
    category: z.boolean().catch(false),
  })
  .partial()
  .optional()
  .catch(undefined);

/** Sitenin bir kategorisi (`MENU_CATEGORY_KEYS`): anahtar yazımda gider, etiket ekranda görünür */
export interface SiteCategory {
  key: string;
  label: string;
}

/** Sitenin kategori anahtarı (espresso, soguk…): yazımda gönderilen değer */
export const SITE_CATEGORY_KEY = /^[a-z0-9][a-z0-9_-]{0,39}$/;
/** Kategori listesi en çok bu kadar (fazlası bozuk sayılır, liste yok sayılır) */
export const SITE_CATEGORIES_MAX = 100;

const siteCategorySchema = z.object({
  key: z.string().regex(SITE_CATEGORY_KEY),
  label: z
    .string()
    .transform((v) => v.trim().slice(0, 60))
    .pipe(z.string().min(1)),
});

/** Kategoriler: biri bozuksa ya da bir anahtar iki kez geçiyorsa liste bütünüyle yok sayılır (yanlış kategori seçilmesin) */
const categoriesSchema = z
  .array(siteCategorySchema)
  .max(SITE_CATEGORIES_MAX)
  .refine((list) => new Set(list.map((c) => c.key)).size === list.length)
  .optional()
  .catch(undefined);

/** Uygulamanın ve webin şubesi ("tuzla"); bozuksa yok sayılır */
const homeBranchSchema = z
  .string()
  .regex(/^[a-z][a-z0-9-]{1,23}$/)
  .optional()
  .catch(undefined);

const listSchema = z.object({
  version: z.literal(SITE_MENU_VERSION),
  now: isoTime,
  items: z.array(siteMenuItemSchema).max(SITE_MENU_MAX_ITEMS),
  writes: writesSchema,
  branchPrices: branchPricesSchema,
  homeBranch: homeBranchSchema,
  categories: categoriesSchema,
});

/** Sitenin yanıtı beklenen biçimde değil: yöneticiye gösterilecek açıklamayla */
export class SiteMenuFormatError extends Error {}

/** İlk sorunun yeri, ör. "items.3.priceMinor" */
function where(error: z.ZodError): string {
  const issue = error.issues[0];
  return issue?.path.length ? issue.path.join(".") : "biçim";
}

export interface SiteMenuList {
  /** Sitenin yanıt anındaki saati (eski yanıt yenisinin üstüne yazılmasın diye) */
  now: string;
  items: SiteMenuItem[];
  /** Site yazma ucunda `expect`'i kabul ediyor (GET'in `writes.expect` bayrağı); yoksa false */
  writesExpect: boolean;
  /** Site yazma ucunda şube fiyatını (`branchPrice`) kabul ediyor (`writes.branchPrice`); yoksa false: panel önermez */
  writesBranchPrice: boolean;
  /**
   * Site ana şubeye (Tuzla) de zamanlı fiyat satırı kabul ediyor (`writes.homeBranchPrice`, site #337): ileri bir an
   * Tuzla'da satır olarak yazılır, anı gelince site tabana işler. Yoksa false: Tuzla'da yalnız "Hemen" (taban yazımı)
   */
  writesHomeBranchPrice: boolean;
  /** Bütün şubelerin fiyat satırları; site göndermediyse (eski site) ya da bozuksa null */
  branchPrices: SiteBranchPrice[] | null;
  /** Site kalem açma ucunu duyurdu (`writes.create`; POST /api/panel/menu/items); yoksa false: "Sitede de satılsın" yok */
  writesCreate: boolean;
  /** Site yazma ucunda kalemin adını kabul ediyor (`writes.name`); yoksa false: panel ad değiştirmeyi önermez */
  writesName: boolean;
  /** Uygulamanın ve webin şubesi (`homeBranch`); eski sitede ya da bozuksa null */
  homeBranch: string | null;
  /** Sitenin kategorileri, menü sırasıyla; eski sitede ya da bozuksa boş */
  categories: SiteCategory[];
  /** Site yazma ucunda `{id, branch, listed}`'i kabul ediyor (`writes.listed`, P5); yoksa false: "Müşteri menüsünde de göster" yok */
  writesListed: boolean;
  /** Site kalem açma ucunda `branches`'ı kabul ediyor (`writes.createBranches`, P5); yoksa false: yalnız ana şube için açılır */
  writesCreateBranches: boolean;
  /** Site yazma ucunda `archived`'ı kabul ediyor (`writes.archive`, S4); yoksa false: "Menüden kaldır" kapalı (P10) */
  writesArchive: boolean;
  /** Site yazma ucunda var olan kalemin `categoryKey`'ini kabul ediyor (`writes.category`, S5); yoksa false: "Menü kategorisi" kapalı (P10) */
  writesCategory: boolean;
}

/** Okuma ucunun yanıtı. Tanınmayan sürüm, bozuk fiyat / durum alanı ya da iki kez geçen kimlik: hata */
export function parseSiteMenuList(json: unknown): SiteMenuList {
  const version = json && typeof json === "object" ? (json as { version?: unknown }).version : undefined;
  if (version !== SITE_MENU_VERSION) {
    throw new SiteMenuFormatError(
      version === undefined ? "Sitenin menü yanıtı okunamadı (sürüm yok)" : `Sitenin menü listesi tanınmayan sürümde (${String(version).slice(0, 20)}); panel güncel değil`,
    );
  }
  const parsed = listSchema.safeParse(json);
  if (!parsed.success) throw new SiteMenuFormatError(`Sitenin menü listesi okunamadı (${where(parsed.error)})`);
  const seen = new Set<string>();
  for (const item of parsed.data.items) {
    if (seen.has(item.id)) throw new SiteMenuFormatError(`Sitenin menü listesinde ${item.id} iki kez geçiyor`);
    seen.add(item.id);
  }
  return {
    now: parsed.data.now,
    items: parsed.data.items.map(normalizeListed),
    writesExpect: parsed.data.writes?.expect === true,
    writesBranchPrice: parsed.data.writes?.branchPrice === true,
    writesHomeBranchPrice: parsed.data.writes?.branchPrice === true && parsed.data.writes?.homeBranchPrice === true,
    branchPrices: parsed.data.branchPrices ?? null,
    writesCreate: parsed.data.writes?.create === true,
    writesName: parsed.data.writes?.name === true,
    homeBranch: parsed.data.homeBranch ?? null,
    categories: parsed.data.categories ?? [],
    writesListed: parsed.data.writes?.listed === true,
    writesCreateBranches: parsed.data.writes?.createBranches === true,
    writesArchive: parsed.data.writes?.archive === true,
    writesCategory: parsed.data.writes?.category === true,
  };
}

/** Yazma ucunun yanıtındaki kalem ({ item }); okunamazsa null (site yine de kabul etmiştir) */
export function parseSiteMenuAnswer(json: unknown): SiteMenuItem | null {
  const parsed = z.object({ item: siteMenuItemSchema }).safeParse(json);
  return parsed.success ? normalizeListed(parsed.data.item) : null;
}

/**
 * Tuzla dışındaki bir şube adına yazımın yanıtındaki kalemin fiyatı (sitenin docs/PANEL-MENU.md › Şube fiyatı: "yanıttaki
 * `item` o şubenin görünümüdür"; withBranchPrice, 23 Kasım 2026): şubede şu an geçerli fiyat, yürürlükteki taban (anı
 * gelmiş, tabana henüz işlenmemiş Tuzla satırı dahil; L 0 = tek boy) ve şubenin geçerli kendi satırının anı (`priceFrom`;
 * şube tabanla satıyorsa null). Panelin taban kopyasına yazılmaz; şubeye eklerken sabitlemenin kopyanın taze olduğunu
 * kanıtlamasıdır (src/lib/prices/pin.ts › pinFreshness)
 */
export interface SiteBranchView {
  priceMinor: number;
  priceMinorL: number;
  basePriceMinor: number;
  basePriceMinorL: number;
  priceFrom: string | null;
}

/** Yazma ucunun yanıtındaki kalemin şube görünümü; alanlar yoksa (Tuzla'nın görünümü, eski site) ya da bozuksa null */
export function parseBranchView(json: unknown): SiteBranchView | null {
  const parsed = z
    .object({ item: z.object({ priceMinor: minor, priceMinorL: minor, basePriceMinor: minor, basePriceMinorL: minor, priceFrom: isoTime.nullable() }) })
    .safeParse(json);
  return parsed.success ? parsed.data.item : null;
}

/**
 * Şube fiyatı yazımının yanıtı (200 ya da 409 `stale`): kalemin o şubedeki satırları (`branchPrices`). Yanıttaki `item`
 * şubenin görünümüdür (şubenin şu anki fiyatı): panelin taban kopyasına yazılmaz (sitenin docs/PANEL-MENU.md'si).
 */
export function parseBranchPriceAnswer(json: unknown): { branchPrices: SiteBranchPrice[] | null } {
  const parsed = z.object({ branchPrices: z.array(siteBranchPriceSchema).max(SITE_BRANCH_PRICES_MAX) }).safeParse(json);
  return { branchPrices: parsed.success ? parsed.data.branchPrices : null };
}

/** Hata yanıtındaki alan ({"error":"invalid","field":"priceMinor"}); yoksa null */
export function errorField(json: unknown): string | null {
  const parsed = z.object({ field: z.string().max(60) }).safeParse(json);
  return parsed.success ? parsed.data.field : null;
}

/**
 * Hata yanıtının Türkçe açıklaması ({"error":"invalid","field":"name","message":"Alkollü ürün menüye eklenemez: …"}; site
 * LM-S4, 3 Aralık 2026): site bir değeri kuralıyla reddettiğinde ne olduğunu kendi söyler. Boşlukları sadeleşir, en çok 300
 * karakter; yoksa, boşsa ya da metin değilse null (eski site göndermez)
 */
export function errorMessage(json: unknown): string | null {
  const parsed = z.object({ message: z.string().max(2000) }).safeParse(json);
  const text = parsed.success ? parsed.data.message.replace(/\s+/g, " ").trim().slice(0, 300) : "";
  return text || null;
}

/**
 * Hata yanıtının kodu ({"error":"stale"}, "single_size", "not_found"…); JSON değilse ya da kod yoksa null. Sitenin
 * kendi 404'ü (`not_found`: kalem yok) uç yokken dönen 404'ten (gövde JSON değil: site güncel değil) böyle ayrılır.
 */
export function errorCode(json: unknown): string | null {
  const parsed = z.object({ error: z.string().max(40) }).safeParse(json);
  return parsed.success ? parsed.data.error : null;
}
