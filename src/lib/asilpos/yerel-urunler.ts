import { z } from "zod";

import { posMatchKey } from "@/lib/calc/pos-paste";
import { cleanName, nameKey } from "@/lib/count-item";
import { menuNameKey, similarNames } from "@/lib/site-menu/names";

/**
 * "Kasada var, panelde yok" (HER-ÜRÜN panel payı; kasa K7, kasa deposunun `docs/03-ENTEGRASYON.md` §4.13; tasarım
 * docs/planlar/kasa-menu-panelden.md §7, P9). Kasa gün sonu gövdesine (`POST /api/pos/gun`) yalnız ekleme alanı
 * `localProducts` koyar: kasada elle açılmış (kaynağı boş) ürünlerin listesi, gönderim anının hâli. Panel şubenin son
 * listesini saklar (integration_state › `pos_yerel_urunler:<şube>`) ve Ürünler › "Kasada var, panelde yok"ta gösterir;
 * "Panele al" ürünü panelde açar ve kasanın satır adlarını ona bağlar. **Kasa hiçbir ürünü değiştirmez; panel de kasaya
 * hiçbir şey yazmaz.** Saf modül (tarayıcıda da okunur).
 *
 * - Alan yoksa (eski kasa) "bilinmiyor": saklanan liste değişmez. Boş liste "yerel ürün yok" demektir.
 * - Alan bozuksa gün yine yazılır (gün sonu bu alan yüzünden reddedilmez), liste yazılmaz.
 * - Yeniden gönderilen eski gün de o anın listesini taşır (`at`); daha eski `at` saklanan listenin üzerine yazmaz.
 */

/** Şubenin son listesi: integration_state › `pos_yerel_urunler:<şube>` */
export const posYerelUrunlerKey = (branchId: string) => `pos_yerel_urunler:${branchId}`;

/** Kasanın sınırları (en çok 400 ürün); fazlası okunmaz */
export const YEREL_URUN_EN_COK = 400;

const KASA_ID = /^[A-Za-z0-9_-]{1,64}$/;
const tl = z.number().finite().min(0).max(1_000_000);
const text = (max: number) =>
  z
    .string()
    .transform((v) => cleanName(v))
    .pipe(z.string().min(1).max(max));

const ikizSchema = z.object({
  source: z.enum(["laffogato", "panel"]),
  name: z.string().max(200),
  siteMenuId: z.string().max(40).nullable(),
  panelId: z.string().max(40).nullable(),
  count: z.number().int().min(0).max(10_000),
  hidden: z.boolean(),
});

const urunSchema = z.object({
  id: z.string().regex(KASA_ID),
  name: text(120),
  category: z.string().max(80).nullable(),
  /** Gün sonu satırının adları: iki boyluda M ve L, tek boyluda bir ad */
  posNames: z.array(text(160)).min(1).max(2),
  price: tl,
  priceL: tl.nullable(),
  kdv: z.number().int().min(0).max(100),
  active: z.boolean(),
  hidden: z.boolean(),
  twin: ikizSchema.nullable(),
});

export const yerelUrunListesiSchema = z.object({
  version: z.literal(1),
  at: z.string().max(40).refine((v) => Number.isFinite(Date.parse(v))).transform((v) => new Date(v).toISOString()),
  total: z.number().int().min(0).max(1_000_000),
  truncated: z.number().int().min(0).max(1_000_000),
  twins: z.number().int().min(0).max(1_000_000),
  items: z.array(urunSchema).max(YEREL_URUN_EN_COK),
});

export type YerelUrun = z.output<typeof urunSchema>;
export type YerelUrunListesi = z.output<typeof yerelUrunListesiSchema>;
/** Saklanan liste: panelin aldığı an (`alindi`) eklenir */
export type SaklananYerelUrunler = YerelUrunListesi & { alindi: string };

/**
 * Gün sonu gövdesinden `localProducts`: okunmuş liste, alan yoksa `undefined` (eski kasa: bilinmiyor), bozuksa `null`
 * (gün yine yazılır; günlükte görünür). Gövdenin kendisi parsePosDay'de denetlenir; bu yalnız alanı okur
 */
export function readLocalProducts(body: string): YerelUrunListesi | null | undefined {
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return undefined;
  }
  if (!json || typeof json !== "object" || !("localProducts" in json)) return undefined;
  const raw = (json as { localProducts?: unknown }).localProducts;
  if (raw === undefined || raw === null) return undefined;
  const r = yerelUrunListesiSchema.safeParse(raw);
  return r.success ? r.data : null;
}

/** Saklanan satırı okur; bozuksa null */
export function readSaklananYerelUrunler(value: unknown): SaklananYerelUrunler | null {
  if (!value || typeof value !== "object") return null;
  const r = yerelUrunListesiSchema.safeParse(value);
  const alindi = (value as { alindi?: unknown }).alindi;
  if (!r.success || typeof alindi !== "string" || !Number.isFinite(Date.parse(alindi))) return null;
  return { ...r.data, alindi };
}

/** Satırın panelde durumu */
export type YerelDurum =
  /** Kasanın bütün satır adları panelde bir ürüne (ya da HİZMET'e) bağlı: listede görünmez */
  | "bagli"
  /** Panelde aynı adlı ürün var, satır adı ona bağlı değil: "Bağla" */
  | "ayni-ad"
  /** Siteli ya da panelli ikizi var: "Panele al" çift ürün açardı (MARINA-İKİZ'de çözülür) */
  | "ikiz"
  /** Panelde hiç yok: "Panele al" */
  | "yok";

export interface PanelUrunu {
  id: number;
  name: string;
  size: string;
  active: boolean;
}

export interface KasadaVarSatiri {
  branchId: string;
  urun: YerelUrun;
  durum: Exclude<YerelDurum, "bagli">;
  /** Bağlanmamış satır adları */
  acik: string[];
  /** "ayni-ad": aynı adlı panel ürünleri (boylarıyla; pasifler de: ekran "pasif" yazar) */
  ayniAd: PanelUrunu[];
  /** "yok": panelde benzer adlı ürünler ("Lotus Magnolya" ↔ "Lotus Magnolia"); Panele al penceresi uyarır */
  benzer: PanelUrunu[];
}

/**
 * Listenin panelle karşılaştırılması. `mapping`: POS adı hafızası (createPosMappingIndex › get): ürüne ya da HİZMET'e
 * bağlı ad bağlıdır. Bütün adları bağlı ürün listede görünmez (sayılır). İkizli ürün "ikiz"dir (eylem yok). Bağsız adı olan
 * ürün panelde aynı adlı (nameKey) ürün varsa "ayni-ad" (Bağla), yoksa "yok" (Panele al)
 */
export function kasadaVarSatirlari(
  branchId: string,
  liste: Pick<YerelUrunListesi, "items">,
  mapping: (posName: string) => { productId: number | null; isService: boolean } | undefined,
  urunler: readonly PanelUrunu[],
): { satirlar: KasadaVarSatiri[]; bagli: number } {
  const satirlar: KasadaVarSatiri[] = [];
  let bagli = 0;
  for (const urun of liste.items) {
    const acik = urun.posNames.filter((n) => {
      const m = mapping(n);
      return !(m && (m.productId !== null || m.isService));
    });
    if (!acik.length) {
      bagli++;
      continue;
    }
    const key = nameKey(urun.name);
    const ayniAd = urunler.filter((p) => nameKey(p.name) === key);
    const durum = urun.twin ? "ikiz" : ayniAd.length ? "ayni-ad" : "yok";
    const menuKey = menuNameKey(urun.name);
    const benzer = durum === "yok" && menuKey ? urunler.filter((p) => similarNames(menuNameKey(p.name), menuKey)) : [];
    satirlar.push({ branchId, urun, durum, acik, ayniAd, benzer });
  }
  return { satirlar, bagli };
}

/** Kasanın büyük harfli adı ("LOTUS MAGNOLYA") panelde sözcük başı büyük ("Lotus Magnolya"); karışık yazım olduğu gibi */
export function panelAdi(name: string): string {
  const n = cleanName(name);
  const harf = n.replace(/[^\p{L}]/gu, "");
  if (!harf || harf !== harf.toLocaleUpperCase("tr-TR")) return n;
  return n
    .toLocaleLowerCase("tr-TR")
    .split(" ")
    .map((w) => (w ? w.charAt(0).toLocaleUpperCase("tr-TR") + w.slice(1) : w))
    .join(" ");
}

export type PanelBoy = "M" | "L" | "Tek";

export interface PaneleAlSatiri {
  /** Kasanın satır adı (gün sonu bununla gelir) */
  posName: string;
  size: PanelBoy;
  /** Kasanın fiyatı (TL, KDV dahil) */
  price: number;
}

/**
 * "Panele al" penceresinin ön dolumu: ad (büyük harfli ad sadeleşir), kategori (kasanın kategori adıyla aynı ya da benzer
 * panel kategorisi; yoksa boş, yönetici seçer) ve boylar: iki satır adlı üründe M ve L (kasanın M ve L fiyatı), tek
 * adlıda "Tek" (kasanın fiyatı). Fiyat kasanındır, değiştirilmez
 */
export function paneleAlTaslagi(
  urun: Pick<YerelUrun, "name" | "category" | "posNames" | "price" | "priceL">,
  categories: readonly { id: number; name: string }[],
): { name: string; categoryId: number | null; rows: PaneleAlSatiri[] } {
  const rows: PaneleAlSatiri[] =
    urun.posNames.length === 2 && urun.priceL !== null
      ? [
          { posName: urun.posNames[0], size: "M", price: urun.price },
          { posName: urun.posNames[1], size: "L", price: urun.priceL },
        ]
      : [{ posName: urun.posNames[0], size: "Tek", price: urun.price }];
  const label = urun.category ? menuNameKey(urun.category) : "";
  const cat = label ? (categories.find((c) => menuNameKey(c.name) === label) ?? categories.find((c) => similarNames(menuNameKey(c.name), label))) : undefined;
  return { name: panelAdi(urun.name), categoryId: cat?.id ?? null, rows };
}

/**
 * "Bağla" (aynı adlı panel ürünü): her bağsız satır adının gideceği ürün. İki boylu kasa ürününde M adı panelin M'sine,
 * L adı L'sine; tek adlıda panelde o adın tek ürünü (boyu ne olursa olsun) ya da "Tek" boyu. Bulunamayan ad null
 * (pencere söyler; Satışlar › Ürünle eşleştir'den elle)
 */
export function baglaHedefleri(
  urun: Pick<YerelUrun, "posNames" | "priceL">,
  acik: readonly string[],
  ayniAd: readonly PanelUrunu[],
): { posName: string; productId: number | null }[] {
  const iki = urun.posNames.length === 2 && urun.priceL !== null;
  return acik.map((posName) => {
    const key = posMatchKey(posName);
    if (iki) {
      const size = posMatchKey(urun.posNames[1]) === key ? "L" : "M";
      return { posName, productId: ayniAd.find((p) => p.size === size)?.id ?? null };
    }
    const hit = ayniAd.length === 1 ? ayniAd[0] : ayniAd.find((p) => p.size === "Tek");
    return { posName, productId: hit?.id ?? null };
  });
}

/** Panel ürününün etiketi: "Ihlamur · Tek", pasifse "(pasif)" eklenir (Bağla pasif ürüne uyarısız bağlamasın) */
export const panelUrunEtiketi = (p: Pick<PanelUrunu, "name" | "size" | "active">) => `${p.name} · ${p.size}${p.active ? "" : " (pasif)"}`;
