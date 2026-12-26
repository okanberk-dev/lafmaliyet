import type { BranchMenuItem } from "./sale-items";
import { kasaGorseli } from "./urun-gorseli";

/**
 * Kasanın menü ucu, saf kurallar (docs/planlar/kasa-menu-panelden.md §3, §5.1; docs/ASILPOS.md › Kasanın menü ucu). Uç
 * `GET /api/panel/pos/menu` (src/server/asilpos/menu.ts), bağlantı yanıtının `menu` alanı ve testler paylaşır:
 * şubenin kipi (menünün kaynağı), menü işaretinin biçimi, sorgunun okunuşu ve yanıtın gövdesi. Tarayıcıda da okunur
 * (Şube ayarları'ndaki salt okunur satır): sunucuya özgü hiçbir şey içe aktarmaz.
 */

/** Şubenin kipi: kasa menüyü nereden alır (tasarım §5.1). `site` bugünkü davranış ve varsayılan */
export const MENU_KAYNAKLARI = ["site", "karma", "panel"] as const;
export type MenuKaynagi = (typeof MENU_KAYNAKLARI)[number];
export const MENU_KAYNAGI_VARSAYILAN: MenuKaynagi = "site";

/** Kayıttaki kip; tanınmayan ya da boş değer varsayılana (`site`) düşer */
export function menuKaynagiOku(v: unknown): MenuKaynagi {
  return (MENU_KAYNAKLARI as readonly unknown[]).includes(v) ? (v as MenuKaynagi) : MENU_KAYNAGI_VARSAYILAN;
}

/**
 * Şube ayarları'ndaki satırın metni. `site` kipinde kasa bugünkü gibi çalışır: sitesi olan şubede ürünler
 * laffogato.net'ten gelir, sitesi olmayan şubede kasada tutulur
 */
export function menuKaynagiMetni(kaynak: MenuKaynagi, site: boolean): string {
  if (kaynak === "panel") return "Asil yönetim paneli";
  if (kaynak === "karma") return site ? "laffogato.net ve Asil yönetim paneli (geçiş dönemi)" : "Kasa ve Asil yönetim paneli (geçiş dönemi)";
  return site ? "laffogato.net (bugünkü gibi)" : "Kasa (bugünkü gibi)";
}

/** Şube ayarları › AsilPOS › "Menünün kaynağı"nın bir seçeneği: ekrandaki ad, ne olacağı ve seçilemiyorsa nedeni */
export interface MenuKaynagiSecenegi {
  kaynak: MenuKaynagi;
  label: string;
  text: string;
  /** Seçilemiyorsa nedeni (seçenek görünür, kapalı); seçilebiliyorsa null */
  disabled: string | null;
}

/**
 * Sitesiz şubenin `panel` kipi (DS-1; docs/planlar/disariya-satis.md §2, kasa-menu-panelden.md §10): yeni sitesiz şube
 * `panel` ile doğar (Yönetim konsolu › Şube ekle); var olan sitesiz şube **kasası kurulu değilse** (kasada ürün yok)
 * kasanın raporu olmadan `panel`'e alınır. Kasası kurulu sitesiz şubenin ürünleri kasadadır (bugünkü kasa tohumu): onun
 * geçişi ayrı adımdır (kasa payı DS-2, kalan ürünler DS-3). Metinlerde site sözü geçmez (Ş-E9)
 */
export const MENU_KAYNAGI_PANEL_SITESIZ = "Bu şubenin kasası kurulu ve ürünleri kasada; kurulu kasanın Asil yönetim paneline geçişi ayrı adımda gelecek.";
/**
 * Sitesi olmayan şube `karma` alamaz: geçiş dönemi yok, yalnız `panel` (tasarım §5.1). Metinde site sözü yok (Ş-E9). Bu
 * metin `panel` açıkken (kasası kurulu değil, `raporsuz`); kasası kuruluyken `panel` de kapalı, o zaman kısa metin
 * (MENU_KAYNAGI_SITESIZ_KURULU): kullanıcıya yapamayacağı yol gösterilmez
 */
export const MENU_KAYNAGI_SITESIZ = "Bu şubede geçiş dönemi yok: menü doğrudan Asil yönetim paneline alınır.";
/** Kasası kurulu sitesiz şubede `karma`nın kapalılık nedeni (`panel` de kapalı: MENU_KAYNAGI_PANEL_SITESIZ) */
export const MENU_KAYNAGI_SITESIZ_KURULU = "Bu şubede geçiş dönemi yok.";

/**
 * Sitesiz şubede `panel` kasanın raporu olmadan alınabilir mi: şube siteye bağlı değil ve kasası kurulu değil (kasada
 * ürün yok; src/lib/asilpos/kasa-durumu.ts › kasaDurumu `kurulu` değil). Siteli şubede her zaman hayır: rapor şartı
 * (src/lib/menu/gecis-raporu.ts › panelKipiEngeli) bugünkü gibi
 */
export function panelRaporsuz(site: boolean, kasaKurulu: boolean): boolean {
  return !site && !kasaKurulu;
}

/**
 * Kip seçenekleri (tasarım §5.1; P3, P6): yalnız yöneticiye. `site` ↔ `karma` serbest; `panel` sitesi olan şubede
 * seçilebilir ama **kasanın raporu şartıyla** (src/lib/menu/gecis-raporu.ts › panelKipiEngeli: kip `karma`, rapor var,
 * taze ve engelsiz; eylem de aynı işlevle reddeder). Sitesi olmayan şubede `karma` kapalı; `panel` yalnız kasası kurulu
 * değilken (`raporsuz`, panelRaporsuz) ve raporsuz açık (DS-1). Metinler sade Türkçe: kasanın ne yapacağını söyler;
 * sitesiz şubenin metinlerinde site sözü geçmez
 */
export function menuKaynagiSecenekleri(site: boolean, raporsuz = false): MenuKaynagiSecenegi[] {
  return [
    {
      kaynak: "site",
      label: menuKaynagiMetni("site", site),
      text: site ? "Kasa ürünleri ve fiyatları bugünkü gibi laffogato.net'ten alır." : "Ürünler ve fiyatlar bugünkü gibi kasada tutulur.",
      disabled: null,
    },
    {
      kaynak: "karma",
      label: menuKaynagiMetni("karma", site),
      text: "Kasa, panelden eklenen ürünleri de alır; sitedeki ürünler eskisi gibi siteden gelir. Kasa bunu güncel sürümdeyse ve gün kapalıyken uygular.",
      disabled: site ? null : raporsuz ? MENU_KAYNAGI_SITESIZ : MENU_KAYNAGI_SITESIZ_KURULU,
    },
    {
      kaynak: "panel",
      label: menuKaynagiMetni("panel", site),
      text: site
        ? "Kasa ürünleri ve fiyatları yalnız Asil yönetim panelinden alır. Kasa bunu gün kapalıyken uygular: güncel kasa engel yoksa kendiliğinden geçer; eski kasada yetkili kullanıcı \"Panele geç\"e basar."
        : "Ürünler ve fiyatlar Asil yönetim panelinde tutulur; şubenin kasası güncel sürümdeyse menüyü buradan alır.",
      disabled: site || raporsuz ? null : MENU_KAYNAGI_PANEL_SITESIZ,
    },
  ];
}

/** Kip yazımının reddi (eylem ve ekran aynı kural): seçilemeyen seçenekse nedeni, değilse null */
export function menuKaynagiYazimHatasi(kaynak: MenuKaynagi, site: boolean, raporsuz = false): string | null {
  return menuKaynagiSecenekleri(site, raporsuz).find((o) => o.kaynak === kaynak)?.disabled ?? null;
}

/**
 * Yeni şubenin ilk kipi (DS-1): sitesiz fiziksel şube `panel` ile doğar (menü baştan panelde; kasa ürünü yok). Siteli
 * şube (yalnız göçle açılır) ve online kanal için null: bugünkü varsayılan (`site`) kalır, hiçbir şey yazılmaz
 */
export function yeniSubeMenuKaynagi(b: { kind: string; site: boolean }): MenuKaynagi | null {
  return b.kind === "fiziksel" && !b.site ? "panel" : null;
}

/** Tek yanıtta en çok bu kadar kalem (emniyet sınırı; aşan şubede `complete: false` ve `nextAfter`) */
export const POS_MENU_MAX_ITEMS = 2000;
/** Şube başına dakikada en çok bu kadar istek; fazlası 429 */
export const POS_MENU_RATE = { limit: 12, windowMs: 60_000 } as const;
/** 429 yanıtının `Retry-After`'ı (saniye): sayacın penceresi */
export const POS_MENU_RETRY_AFTER_S = POS_MENU_RATE.windowMs / 1000;
/** Kabul edilen sorgu alanları; başkası 400 */
export const POS_MENU_QUERY = ["sube", "after", "uygulanan", "kip"] as const;

/** Şubenin menü işaretinin durumu: integration_state › `pos_menu:<şube>` */
export const posMenuStateKey = (branchId: string) => `pos_menu:${branchId}`;
/** Kasanın son bildirdiği (uyguladığı işaret ve kip): integration_state › `pos_menu_kasa:<şube>` */
export const posMenuKasaKey = (branchId: string) => `pos_menu_kasa:${branchId}`;

/**
 * İşaretin saklanan durumu. `n`: şubenin yazım sayacı (touchBranchMenu artırır). `digest`: son 200 yanıtının içerik
 * özeti; yazım onu boşaltır (sonraki yanıt yeniden yazar). `p`: özetin alındığı fiyat anı (saniye)
 */
export interface PosMenuMark {
  n: number;
  at: string | null;
  digest: string | null;
  p: number | null;
}

/** Kayıttaki durum; satır yoksa ya da bozuksa sıfırdan */
export function readPosMenuMark(v: unknown): PosMenuMark {
  const o = v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  const int = (x: unknown) => (typeof x === "number" && Number.isInteger(x) && x >= 0 ? x : null);
  return {
    n: int(o.n) ?? 0,
    at: typeof o.at === "string" ? o.at : null,
    digest: typeof o.digest === "string" && o.digest ? o.digest : null,
    p: int(o.p),
  };
}

/** Fiyat anı, saniye: şubenin geçmiş son fiyat anı; hiç yoksa 0 */
export function priceEpoch(last: Date | string | null | undefined): number {
  if (!last) return 0;
  const ms = last instanceof Date ? last.getTime() : Date.parse(last);
  return Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1000) : 0;
}

/** İşaretin değeri `"<n>.<p>"`: yazım sayacı ve fiyat anı. Yazım olmadan gelen fiyat anı da işareti değiştirir */
export function menuIsaret(n: number, p: number): string {
  return `${n}.${p}`;
}

/** İşaretin biçimi (kasanın `uygulanan` sorgusu bununla denetlenir) */
export const MENU_ISARET_DESENI = /^\d{1,10}\.\d{1,12}$/;

/** `ETag` başlığı: işaretin tırnaklı hâli */
export function menuEtag(isaret: string): string {
  return `"${isaret}"`;
}

/** `If-None-Match` bu işareti taşıyor mu (tırnaklı, zayıf ya da liste; `*` tutmaz: kasa işaretini söyler) */
export function etagTutuyor(header: string | null | undefined, isaret: string): boolean {
  if (!header) return false;
  return header
    .split(",")
    .map((t) => t.trim().replace(/^W\//, "").replace(/^"(.*)"$/, "$1"))
    .includes(isaret);
}

/**
 * Mağaza (perakende şubesi) kaleminin kimlik öneki (KP-22): kalem kimliği `r<ürün kimliği>` ("r184"). Kafenin kalem
 * kimlikleri yalnız rakamdır: iki ad alanı kasada çakışmaz (kasanın kimlik kuralı `[A-Za-z0-9_-]{1,40}`)
 */
export const PERAKENDE_KALEM_ONEKI = "r";

/** Sorgunun `after`'ı: kafede kalem kimliği (sayı); mağazada `r<n>` biçimi de (`"r184"`) */
export type PosMenuAfter = number | `r${number}`;

export type PosMenuQuery =
  | { ok: true; after: PosMenuAfter | null; uygulanan: string | null; kip: MenuKaynagi | null }
  | { ok: false; field: string };

/**
 * Sorgunun okunuşu (tasarım §3.1): `sube` (şube denetimi ayrı, wrongBranchBody), `after` (yalnız `complete: false`
 * yanıtının `nextAfter`'ı: kalem kimliği), `uygulanan` ve `kip` (kasanın raporu). Bilinmeyen alan ve bozuk `after` 400
 * (`field`: alanın adı). `after` rakamdır; mağaza kaleminin kimliği biçiminde (`r184`, KP-22) de okunur: o biçim yalnız
 * mağaza şubesinde geçer, kafe şubesinde uç yine 400 döner (src/server/asilpos/menu.ts). Kasanın raporu katı desenle
 * okunur; bozuksa yok sayılır, istek yine yanıtlanır (bağlantı sorusunun `psurum` kuralı)
 */
export function parsePosMenuQuery(url: URL): PosMenuQuery {
  for (const key of url.searchParams.keys()) {
    if (!(POS_MENU_QUERY as readonly string[]).includes(key)) return { ok: false, field: key.slice(0, 40) };
  }
  const rawAfter = url.searchParams.get("after");
  let after: PosMenuAfter | null = null;
  if (rawAfter !== null) {
    const m = /^(r?)([1-9]\d{0,9})$/.exec(rawAfter);
    if (!m || Number(m[2]) > 2_147_483_647) return { ok: false, field: "after" };
    after = m[1] ? (`${PERAKENDE_KALEM_ONEKI}${Number(m[2])}` as const) : Number(m[2]);
  }
  const rawMark = url.searchParams.get("uygulanan");
  const rawKip = url.searchParams.get("kip");
  return {
    ok: true,
    after,
    uygulanan: rawMark !== null && MENU_ISARET_DESENI.test(rawMark) ? rawMark : null,
    kip: (MENU_KAYNAKLARI as readonly unknown[]).includes(rawKip) ? (rawKip as MenuKaynagi) : null,
  };
}

export interface PosMenuCategory {
  key: string;
  name: string;
  sort: number;
  /** Siteye bağlı kategoride sitenin kategori anahtarı (kasa var olan site kategorisini yeniden kullanır) */
  siteKey?: string;
}

export interface PosMenuItem {
  /** Panelin kalem kimliği, metin */
  id: string;
  rev: number;
  name: string;
  /** `categories[].key` */
  category: string;
  /** KDV yüzdesi, tam sayı */
  kdv: number;
  /** Bu şubede şu an geçerli fiyat, kuruş, KDV dahil; L 0 = tek boy */
  priceMinor: number;
  priceMinorL: number;
  /** Şubenin menüsünde mi (kalıcı; Tükendi değil) */
  onMenu: boolean;
  sort: number;
  /**
   * Herkese açık https adresi, yalnız sitenin kökünde (yanıtın `imageBase`'i): panelde elle verilen görsel, yoksa bağlı
   * kalemde laffogato.net'teki görsel (src/lib/menu/urun-gorseli.ts › kasaGorseli); yoksa null
   */
  image: string | null;
  siteMenuId: string | null;
  /** Hizmet ürünü; yalnız doğruysa gider */
  service?: true;
  updatedAt: string | null;
  // Mağaza kaleminin alanları (KP-22; AsilPOS deposu docs/03-ENTEGRASYON.md §4i, §4j). Yalnız mağaza şubesinin kaleminde ve
  // yalnız doluyken gider (boşsa anahtar hiç yok): kafe kalemi bayt bayt aynı, eski kasa bilmediği alanı okumaz
  /** Barkod (boşluksuz, büyük harf) */
  barcode?: string;
  /** Stok kodu */
  sku?: string;
  /** Grup kodu: aynı grubu taşıyanlar birbirinin çeşididir (renk, ebat) */
  grup?: string;
  /** Ad ve değer çiftleri ("Colour" / "Beige") */
  nitelikler?: { name: string; value: string }[];
  /** Satış birimi kodu (`adet`, `cift`, `takim`, `paket`, `metre`, `kg`) */
  birim?: string;
  /** Vergi kodu (kodlu vergili ülkede: ürünün kodu, boşsa şubenin varsayılanı) */
  taxCode?: string;
  /** Liste fiyatı (üstü çizili eski fiyat), alt birimde, KDV dahil */
  listPriceMinor?: number;
  /**
   * Az kalan eşiği: ürününki, yoksa mağazanınki (src/lib/perakende/az-kalan.ts). Miktar sıfırdan büyük ve eşikten küçük ya da
   * eşitse az kalandır; 0 ise ürün hiç az kalan sayılmaz. İkisi de seçilmemişse yok:
   * panel bu üründe 3 sayar (STOK_AZ_ESIGI, kasanın varsayılanıyla aynı)
   */
  azEsigi?: number;
  /**
   * Mağaza ürününün son bilinen yeri (src/lib/perakende/raf-yeri.ts): bitmiş tek metin, "Raf 3 · Arka depo: R1, R4", en çok 120
   * harf. Yalnız adlar: miktar, tarih ve çevrilecek söz yok. Bilinmiyorsa yok; değişmesi `rev`'i ve `updatedAt`'i oynatmaz
   */
  raf?: string;
}

export interface PosMenuContent {
  categories: PosMenuCategory[];
  items: PosMenuItem[];
}

/** KDV'si boş kalemin oranı (tasarım §2.2: bağlı kalemde sitenin oranı panele gelene dek de bu) */
export const POS_MENU_KDV_VARSAYILAN = 10;
/** Kategorisi kalmamış kalemin kategorisi (kategori silinince kalemde boşalır) */
const KATEGORISIZ: PosMenuCategory = { key: "pc-0", name: "Diğer", sort: 9999 };
const SITE_KEY = /^[a-z0-9][a-z0-9_-]{0,39}$/;

/**
 * Şubenin kalemlerinden yanıtın içeriği (kategoriler ve kalemler). Kalemler kimlik sırasıyla: sıra `sort` alanındadır,
 * tel sırası sayfalama içindir (`after` bir kalem kimliğidir; liste değişse de kalem atlanmaz).
 *
 * - Kategori: siteye bağlı kalemde sitenin kategorisi (`siteKey`; sitenin son listesinin kopyasından), değilse panelin
 *   kategorisi (`pc-<kimlik>`). Bağlı kalemin sitedeki kategorisi bilinmiyorsa panelin kategorisi.
 * - `sort`: şubedeki sıra; boşsa bağlı kalemde sitedeki sıra, o da yoksa 0.
 * - `image`: panelde elle verilen görsel, yoksa bağlı kalemde sitenin görseli (kasaGorseli).
 * - Maliyet, reçete, kâr, Tükendi ve kasanın kendi alanları gitmez (tasarım §3.2 › Bilerek gitmeyenler).
 */
export function posMenuContent(input: {
  items: readonly BranchMenuItem[];
  /** Panelin kategorileri */
  categories: readonly { id: number; name: string; sortOrder: number }[];
  /** Sitenin son listesinin kopyası: kalem kimliği → kategorisi, sırası ve görselinin tam adresi (yoksa null) */
  siteItems: ReadonlyMap<string, { categoryKey: string; categoryLabel: string; sortOrder: number; image?: string | null }>;
  /** Sitenin kategorileri, menü sırasıyla */
  siteCategories: readonly { key: string; label: string }[];
}): PosMenuContent {
  const panelCats = new Map(input.categories.map((c) => [c.id, c]));
  const used = new Map<string, PosMenuCategory>();
  const items: PosMenuItem[] = [];
  for (const it of [...input.items].sort((a, b) => a.id - b.id)) {
    const site = it.siteMenuId ? input.siteItems.get(it.siteMenuId) : undefined;
    let cat: PosMenuCategory;
    if (site && SITE_KEY.test(site.categoryKey)) {
      const at = input.siteCategories.findIndex((c) => c.key === site.categoryKey);
      const name = (at >= 0 ? input.siteCategories[at].label : "") || site.categoryLabel || site.categoryKey;
      cat = { key: site.categoryKey, name: name.slice(0, 60), sort: at >= 0 ? at + 1 : 0, siteKey: site.categoryKey };
    } else {
      const c = it.categoryId !== null ? panelCats.get(it.categoryId) : undefined;
      cat = c ? { key: `pc-${c.id}`, name: c.name.slice(0, 60), sort: c.sortOrder } : KATEGORISIZ;
    }
    if (!used.has(cat.key)) used.set(cat.key, cat);
    items.push({
      id: String(it.id),
      rev: it.rev,
      name: it.name.trim().slice(0, 120),
      category: cat.key,
      kdv: it.kdvRate ?? POS_MENU_KDV_VARSAYILAN,
      priceMinor: it.priceMinor,
      priceMinorL: it.priceMinorL,
      onMenu: it.onMenu,
      sort: it.sortOrder ?? site?.sortOrder ?? 0,
      image: kasaGorseli(it, site?.image ?? null),
      siteMenuId: it.siteMenuId,
      ...(it.isService ? { service: true as const } : {}),
      updatedAt: it.updatedAt,
    });
  }
  const categories = [...used.values()].sort((a, b) => a.sort - b.sort || a.key.localeCompare(b.key));
  return { categories, items };
}

/** Kalem kimliğinin sayı kısmı: kafede kimliğin kendisi ("184"), mağazada önekten sonrası ("r184" → 184) */
export function kalemNumarasi(id: string): number {
  return Number(id.startsWith(PERAKENDE_KALEM_ONEKI) ? id.slice(PERAKENDE_KALEM_ONEKI.length) : id);
}

/** `after`'ın sayı kısmı (`r184` → 184) */
export function afterNumarasi(after: PosMenuAfter | null): number | null {
  return after === null ? null : typeof after === "number" ? after : kalemNumarasi(after);
}

/**
 * Yanıtın sayfası: `after`'dan (kalem kimliğinin sayı kısmı; `r184` de 184) sonraki en çok `max` kalem. Liste tamamlanmadıysa
 * `complete: false` ve `nextAfter` (son kalemin kimliğinin sayı kısmı: kafede kimliğin kendisi; mağazada `r184` → "184",
 * çünkü kurulu kasa yalnız rakamlı `nextAfter`'ı izler); kasa liste tamamlanmadan hiçbir ürünü kaldırmaz
 */
export function posMenuPage(items: readonly PosMenuItem[], after: PosMenuAfter | null, max: number = POS_MENU_MAX_ITEMS): { items: PosMenuItem[]; complete: boolean; nextAfter: string | null } {
  const sonra = afterNumarasi(after);
  const rest = sonra === null ? [...items] : items.filter((i) => kalemNumarasi(i.id) > sonra);
  const page = rest.slice(0, max);
  const complete = rest.length <= max;
  const last = page[page.length - 1];
  return { items: page, complete, nextAfter: complete || !last ? null : String(kalemNumarasi(last.id)) };
}
