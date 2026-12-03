import { KASA_PANELE_GECIS } from "../asilpos/kasa-yollari";
import { BRANCH_ID_PATTERN } from "../branches";
import { MENU_ISARET_DESENI, MENU_KAYNAKLARI, type MenuKaynagi } from "./pos-menu";

/**
 * Kasanın "Panele geçişi dene" raporu, saf kurallar (tasarım docs/planlar/kasa-menu-panelden.md §5.3, §11.1 P6;
 * docs/ASILPOS.md › Kasanın geçiş raporu). Kasa (K4) raporun özetini `POST /api/panel/pos/menu/rapor` ucuna gönderir; panel
 * son raporu şubenin satırında saklar (integration_state › `pos_menu_rapor:<şube>`) ve Şube ayarları › AsilPOS ›
 * "Menünün kaynağı"nda gösterir. **`panel` kipine almanın şartı bu rapordur:** rapor yoksa, engelleyen satırı ya da genel
 * engeli varsa, çok eskiyse ya da şube geçiş döneminde (`karma`) değilse eylem reddeder (sunucu da aynı işlevle).
 * Tarayıcıda da okunur: sunucuya özgü hiçbir şey içe aktarmaz.
 */

/** Gövdenin sınırı (bayt): 50 satır ve 20 genel neden rahat sığar */
export const GECIS_RAPORU_MAX_BYTES = 64 * 1024;
/** Kasa en çok 50 satır gönderir (yalnız engelleyen, alan farkı ve açılacak olanlar) */
export const GECIS_RAPORU_SATIR_MAX = 50;
/** Satıra bağlı olmayan engel sayısının sınırı */
export const GECIS_RAPORU_GENEL_MAX = 20;
/**
 * `panel` kipine almak için raporun en çok bu kadar eski olması (panelin aldığı an; kasanın saati değil). Kasa geçişte
 * raporu zaten yeniden çıkarır; bu sınır yöneticinin eski bir "engel yok"a bakarak karar vermesini önler
 */
export const GECIS_RAPORU_TAZE_MS = 24 * 60 * 60_000;
/** Şube başına dakikada en çok bu kadar rapor (düğmeyle gelir; fazlası 429) */
export const GECIS_RAPORU_RATE = { limit: 12, windowMs: 60_000 } as const;
export const GECIS_RAPORU_RETRY_AFTER_S = GECIS_RAPORU_RATE.windowMs / 1000;

/** Şubenin son raporu: integration_state › `pos_menu_rapor:<şube>` */
export const posMenuRaporKey = (branchId: string) => `pos_menu_rapor:${branchId}`;

/** Raporun sayıları (kasa `GecisRaporu['sayilar']`); eksik alan 0, bilinmeyen alan atılır */
export const GECIS_SAYI_ALANLARI = ["eslesen", "alanFarki", "kasadaVar", "eskiSite", "paneldeVar", "cakisan", "yerel", "zatenPanel"] as const;
export type GecisSayiAlani = (typeof GECIS_SAYI_ALANLARI)[number];

/** Sayıların ekrandaki adı (sade Türkçe, TERİM-1; iç alan adları `GECIS_SAYI_ALANLARI` aynen kalır) */
export const GECIS_SAYI_ADI: Record<GecisSayiAlani, string> = {
  eslesen: "Panelle eşlenen",
  alanFarki: "Fiyatı, KDV'si, adı ya da kategorisi farklı olan",
  kasadaVar: "Kasada var, panelde yok",
  eskiSite: "Kasada kalmış eski site ürünü",
  paneldeVar: "Panelde var, kasada yok",
  cakisan: "Aynı site ürününe iki kez bağlı",
  yerel: "Yalnız kasada",
  zatenPanel: "Zaten panelden gelen",
};

/** Satır türlerinin ekrandaki adı (kasa `GecisSatirTuru`; tür değerleri aynen kalır); tanınmayan tür adıyla gösterilir */
export const GECIS_SATIR_ADI: Record<string, string> = {
  eslesen: "Eşlendi",
  "alan-farki": "Bilgisi farklı",
  "kasada-var": "Kasada var, panelde yok",
  "eski-site": "Eski site ürünü",
  "panelde-var": "Kasada açılacak",
  cakisan: "İki kez bağlı",
  yerel: "Yalnız kasada",
};

export interface GecisRaporuSatiri {
  tur: string;
  ad: string;
  panelId: string | null;
  siteMenuId: string | null;
  detay: string;
  engeller: boolean;
}

/** Kasanın gönderdiği rapor (doğrulanmış) */
export interface GecisRaporu {
  version: 1;
  sube: string;
  /** Raporun çıkarıldığı andaki panel listesinin işareti */
  isaret: string;
  /** Panelin o anki kipi (listenin `kaynak`ı) */
  kaynak: MenuKaynagi;
  /** Kasanın o anki kipi */
  kip: MenuKaynagi;
  /** Raporun anı (kasanın saati, ISO) */
  at: string;
  /** Engelleyen satır ve genel neden sayısı (gönderilmeyen satırlar dahil); 0 ise geçiş yapılabilir */
  engelleyen: number;
  genel: string[];
  sayilar: Record<GecisSayiAlani, number>;
  satirlar: GecisRaporuSatiri[];
}

/** Saklanan rapor: panelin aldığı an (`alindi`, panelin saati) eklenir */
export interface SaklananGecisRaporu extends GecisRaporu {
  alindi: string;
}

export type GecisRaporuOkuma =
  | { ok: true; data: GecisRaporu }
  | { ok: false; field: string }
  /** Gövdedeki şube anahtarın şubesi değil (409 wrong_branch) */
  | { ok: false; field: "sube"; sube: string; wrongBranch: true };

const SAYI_SINIRI = 1_000_000;
const PANEL_ID = /^[A-Za-z0-9_-]{1,40}$/;
const TUR = /^[a-z][a-z-]{0,29}$/;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const isCount = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= SAYI_SINIRI;
const isKip = (v: unknown): v is MenuKaynagi => (MENU_KAYNAKLARI as readonly unknown[]).includes(v);
/** Metin; uzunluk kırpılmış hâliyle sınırlanır */
const text = (v: unknown, min: number, max: number): string | null => {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t.length >= min && t.length <= max ? t : null;
};
const isoAt = (v: unknown): string | null => {
  if (typeof v !== "string" || v.length > 40) return null;
  const ms = Date.parse(v);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
};

/**
 * Gövdenin doğrulanması (sürüm 1). Alanlar: `version` 1; `sube` şube kimliği; `isaret` menü işareti biçimi; `kaynak` ve
 * `kip` tanınan kip; `at` tarih; `engelleyen` sayı (gönderilen engelleyen satırlardan ve genel nedenlerden az olamaz);
 * `genel` en çok 20 metin; `sayilar` bilinen alanlar sayı (eksik 0); `satirlar` en çok 50 satır. Bilinmeyen alanlar
 * atılır (kasa yeni alan ekleyebilir). İlk sorunlu alanın yolu `field`'da (ör. `satirlar.3.ad`). Gövdedeki şube
 * `expected` değilse (anahtarın şubesi) ayrı sonuç: uç 409 döner
 */
export function parseGecisRaporu(raw: string, expected: string): GecisRaporuOkuma {
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return { ok: false, field: "body" };
  }
  if (!isObj(v)) return { ok: false, field: "body" };
  if (v.version !== 1) return { ok: false, field: "version" };
  if (typeof v.sube !== "string" || !BRANCH_ID_PATTERN.test(v.sube)) return { ok: false, field: "sube" };
  if (v.sube !== expected) return { ok: false, field: "sube", sube: v.sube, wrongBranch: true };
  if (typeof v.isaret !== "string" || !MENU_ISARET_DESENI.test(v.isaret)) return { ok: false, field: "isaret" };
  if (!isKip(v.kaynak)) return { ok: false, field: "kaynak" };
  if (!isKip(v.kip)) return { ok: false, field: "kip" };
  const at = isoAt(v.at);
  if (!at) return { ok: false, field: "at" };
  if (!isCount(v.engelleyen)) return { ok: false, field: "engelleyen" };
  if (!Array.isArray(v.genel) || v.genel.length > GECIS_RAPORU_GENEL_MAX) return { ok: false, field: "genel" };
  const genel: string[] = [];
  for (const [i, g] of v.genel.entries()) {
    const t = text(g, 1, 500);
    if (t === null) return { ok: false, field: `genel.${i}` };
    genel.push(t);
  }
  if (!isObj(v.sayilar)) return { ok: false, field: "sayilar" };
  const sayilar = {} as Record<GecisSayiAlani, number>;
  for (const k of GECIS_SAYI_ALANLARI) {
    const n = v.sayilar[k];
    if (n === undefined) sayilar[k] = 0;
    else if (isCount(n)) sayilar[k] = n;
    else return { ok: false, field: `sayilar.${k}` };
  }
  if (!Array.isArray(v.satirlar) || v.satirlar.length > GECIS_RAPORU_SATIR_MAX) return { ok: false, field: "satirlar" };
  const satirlar: GecisRaporuSatiri[] = [];
  for (const [i, s] of v.satirlar.entries()) {
    const f = (name: string) => ({ ok: false as const, field: `satirlar.${i}.${name}` });
    if (!isObj(s)) return { ok: false, field: `satirlar.${i}` };
    if (typeof s.tur !== "string" || !TUR.test(s.tur)) return f("tur");
    const ad = text(s.ad, 1, 200);
    if (ad === null) return f("ad");
    if (s.panelId !== null && (typeof s.panelId !== "string" || !PANEL_ID.test(s.panelId))) return f("panelId");
    const siteMenuId = s.siteMenuId === null ? null : text(s.siteMenuId, 1, 80);
    if (s.siteMenuId !== null && siteMenuId === null) return f("siteMenuId");
    const detay = s.detay === undefined ? "" : text(s.detay, 0, 500);
    if (detay === null) return f("detay");
    if (typeof s.engeller !== "boolean") return f("engeller");
    satirlar.push({ tur: s.tur, ad, panelId: s.panelId, siteMenuId, detay, engeller: s.engeller });
  }
  // Kasa `engelleyen`'i bütün satırlardan sayar (gönderilenler en çok 50): gönderilenlerden az olamaz
  if (v.engelleyen < genel.length + satirlar.filter((s) => s.engeller).length) return { ok: false, field: "engelleyen" };
  return { ok: true, data: { version: 1, sube: v.sube, isaret: v.isaret, kaynak: v.kaynak, kip: v.kip, at, engelleyen: v.engelleyen, genel, sayilar, satirlar } };
}

/** Saklanan rapor; satır yoksa ya da bozuksa null (bozuk rapor "rapor yok" sayılır: `panel` kipine alınamaz) */
export function readSaklananRapor(v: unknown, branchId: string): SaklananGecisRaporu | null {
  if (!isObj(v)) return null;
  const alindi = isoAt(v.alindi);
  if (!alindi) return null;
  const rest: Record<string, unknown> = { ...v };
  delete rest.alindi;
  const r = parseGecisRaporu(JSON.stringify(rest), branchId);
  return r.ok ? { ...r.data, alindi } : null;
}

/** Engel sayısı: kasanın saydığı ya da gönderilen engelleyen satır ve genel neden (büyüğü) */
export function engelSayisi(r: GecisRaporu): number {
  return Math.max(r.engelleyen, r.genel.length + r.satirlar.filter((s) => s.engeller).length);
}

/** Engelleyen var mı */
export function raporEngelli(r: GecisRaporu): boolean {
  return engelSayisi(r) > 0;
}

/** Raporun yaşı (ms; panelin aldığı andan) */
export function raporYasi(r: SaklananGecisRaporu, now: Date): number {
  return now.getTime() - Date.parse(r.alindi);
}

/** "3 saat", "12 dakika", "2 gün" */
export function sureMetni(ms: number): string {
  const dk = Math.max(0, Math.floor(ms / 60_000));
  if (dk < 60) return dk <= 1 ? "1 dakika" : `${dk} dakika`;
  const sa = Math.floor(dk / 60);
  if (sa < 48) return `${sa} saat`;
  return `${Math.floor(sa / 24)} gün`;
}

const DENE = KASA_PANELE_GECIS.dene;

/**
 * `panel` kipine almanın şartı (tasarım §5.3: "Engelleyen satır varken panelde kip `panel`'e alınamaz"). Ekran ve eylem aynı
 * işlevi çağırır; eylem menü kilidinin altında, kayıttaki kip ve raporla. Alınabiliyorsa null, değilse nedeni (sade
 * Türkçe). Kip zaten `panel`'se null (eylem hiçbir şey yazmaz)
 */
export function panelKipiEngeli(input: { mevcut: MenuKaynagi; rapor: SaklananGecisRaporu | null; now: Date }): string | null {
  const { mevcut, rapor, now } = input;
  if (mevcut === "panel") return null;
  if (mevcut !== "karma") return "Önce geçiş dönemine alın (\"Geçiş dönemine al\" düğmesi): kasa karşılaştırma raporunu yalnız geçiş döneminde çıkarır.";
  if (!rapor) return `Kasanın karşılaştırma raporu yok: ${DENE}; rapor buraya gelir.`;
  if (rapor.kip !== "karma") return `Son rapor kasa geçiş dönemindeyken çıkarılmamış: ${DENE}.`;
  const yas = raporYasi(rapor, now);
  if (yas > GECIS_RAPORU_TAZE_MS) return `Kasanın son raporu ${sureMetni(yas)} önce geldi; çok eski. Yeniden deneyin: ${DENE}.`;
  if (raporEngelli(rapor)) return `Kasanın raporunda ${engelSayisi(rapor)} engel var. Önce panelde düzeltin, sonra ${DENE}.`;
  return null;
}

/** Kasanın menü ucunda bildirdiği: uyguladığı son işaret ve kip, bildirim anı (integration_state › `pos_menu_kasa:<şube>`) */
export interface KasaMenuBildirimi {
  uygulanan: string | null;
  kip: MenuKaynagi | null;
  at: string | null;
}

/** Kayıttaki bildirim; satır yoksa null, bozuk alan null */
export function readKasaBildirimi(v: unknown): KasaMenuBildirimi | null {
  if (!isObj(v)) return null;
  return {
    uygulanan: typeof v.uygulanan === "string" && MENU_ISARET_DESENI.test(v.uygulanan) ? v.uygulanan : null,
    kip: isKip(v.kip) ? v.kip : null,
    at: typeof v.at === "string" && Number.isFinite(Date.parse(v.at)) ? v.at : null,
  };
}

/** Şube ayarları › AsilPOS › "Menünün kaynağı" kartının verisi (sunucuda hesaplanır: raporun yaşı panelin saatiyle) */
export interface MenuGecisView {
  branchId: string;
  /** Panelin istediği kip (şubenin ayarı) */
  kaynak: MenuKaynagi;
  /** Menünün şu anki işareti */
  isaret: string;
  /** Kasanın bildirdiği (menü ucunun sorgusu); kasa hiç sormadıysa null */
  kasa: KasaMenuBildirimi | null;
  /** Kasanın son geçiş raporu; yoksa null */
  rapor: SaklananGecisRaporu | null;
  /** `panel` kipine alınamıyorsa nedeni; alınabiliyorsa null (eylem aynı kuralla yeniden denetler) */
  panelEngeli: string | null;
  /**
   * Sitesiz şubenin kasası kurulu değil: `panel` kasanın raporu olmadan alınır (DS-1; src/lib/menu/pos-menu.ts ›
   * panelRaporsuz). Siteli şubede her zaman false
   */
  raporsuz: boolean;
  /** Hesabın anı (ISO) */
  now: string;
}
