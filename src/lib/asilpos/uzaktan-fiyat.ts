import { createHash } from "node:crypto";

import { z } from "zod";

import { money } from "@/lib/format";
import {
  BRANCH_PRICE_MAX_AHEAD_MS,
  BRANCH_PRICE_PAST_SLACK_MS,
  branchPriceAt,
  defaultEffectiveFrom,
  effectiveFromText,
  type BranchPriceRule,
} from "@/lib/prices/branch";
import { dayMonthTR } from "@/lib/reminders";
import { SITE_MONEY_MAX_MINOR } from "@/lib/site-menu/schema";

/**
 * AsilPOS Uzaktan'ın fiyat ucu, saf kurallar (P7-a; docs/ASILPOS.md › Uzaktan'ın fiyat ucu; tasarım
 * docs/planlar/k5-p7-tasarim.md). Uzaktan'ın bulutu sahibin ya da yöneticinin telefondan girdiği
 * fiyatı panele yazar; panel fiyatın tek yazanıdır, kasa bugünkü yollarla (işaret, fiyat anı, gün açılışı) alır.
 * Sunucu çekirdeği src/server/asilpos/uzaktan-fiyat.ts; bu modül gövdeyi, kalemin görünümünü ve özetini (`surum`) kurar.
 *
 * - Para kuruştur (`priceMinor`, `priceMinorL`; tek boyda L 0).
 * - `surum`: kalemin şubedeki fiyat durumunun kısa özeti (taban + satırların hepsi). Uzaktan yazımda geri gönderir;
 *   tutmazsa panel yazmaz, 409 `stale` ve güncel kalemi döner (son yazan kazanır, ama bilerek).
 * - Hata gövdesi Uzaktan'ın menü işareti ucuyla aynı biçimde: `{ error: "<Türkçe, ekranda gösterilir>", code, ...ek }`.
 */

/** Uç (Uzaktan bunu panelin adresine ekler) */
export const UZAKTAN_FIYAT_YOLU = "/api/asilpos/uzaktan/menu";
/** Gövdenin üst sınırı (bayt) */
export const UZAKTAN_FIYAT_MAX_BODY = 4096;
/** E-posta başına yazım sınırı (sunucu örneği başına, kaba önlem; asıl saatlik sayaç Uzaktan'da) */
export const UZAKTAN_FIYAT_RATE = { limit: 60, windowMs: 3_600_000 } as const;
/** Aynı `requestId`'nin yanıtı bu kadar saklanır (yeniden gönderim ikinci satır yazmaz) */
export const UZAKTAN_ISTEK_SAKLAMA_MS = 48 * 3_600_000;
/** İşlenmekte görünen istek bu kadar sonra sahipsiz sayılır (çöken istek kimliği kilitlemesin) */
export const UZAKTAN_ISTEK_ISLENIYOR_MS = 2 * 60_000;
/** `integration_state` anahtarı: işlenen isteğin yanıtı */
export const uzaktanIstekKey = (requestId: string) => `uzaktan_fiyat:${requestId}`;
/** Geçmişte ve İşlem geçmişinde kişinin adının eki */
export const UZAKTAN_EKI = " (Uzaktan)";
export const uzaktanKisi = (name: string) => `${name.trim().slice(0, 60)}${UZAKTAN_EKI}`;

/** Uzaktan'daki roller: yalnız sahip ve yönetici fiyat yazar ("yalnız görür" yazamaz) */
export const UZAKTAN_ROLLERI = ["sahip", "yonetici"] as const;

/**
 * Tuzla'nın (tabanın) fiyatı değişince tabanı izleyen öteki şubeler (homeFollowers) ne olur (PR-P1; docs/ASILPOS.md ›
 * Uzaktan'ın fiyat ucu › Öteki şubeler):
 * - `sabitle`: önce her biri bugünkü fiyatında sabitlenir (kendi satırı olur; fiyatı değişmez), sonra taban yazılır. Şubeler
 *   birbirinden bağımsız kalır: Tuzla'nın fiyatı Marina'yı sessizce değiştirmez.
 * - `birlikte`: onlar da yeni fiyata geçer (eski `tabanOnay: true`). **Yalnız sahip** seçer (panel rolü yeniden denetler;
 *   yalnız gerçekten başka şube değişecekse, yani Tuzla'nın siteli kaleminde etkilenen şube varken).
 * Alan yoksa eski davranış: `tabanOnay: true` `birlikte` gibidir (bugün kurulu Uzaktan; aynı sahip denetimi), o da yoksa
 * etkilenen şube varken 409 `taban_etkiler`. İkisi birlikte gönderilmez: eski panel `takipci`'yi bilmez, `tabanOnay`'ı
 * `birlikte` sayardı (docs/ASILPOS.md › Öteki şubeler).
 */
export const UZAKTAN_TAKIPCI = ["sabitle", "birlikte"] as const;
export type UzaktanTakipci = (typeof UZAKTAN_TAKIPCI)[number];
/** `birlikte`'yi yalnız sahip seçer */
export const UZAKTAN_BIRLIKTE_ROLU = "sahip";

const zBranch = z.string().regex(/^[a-z0-9-]{1,24}$/);
const zActor = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
  name: z.string().trim().min(1).max(80),
  role: z.string().max(24),
});
const zItemRef = z.union([
  z.object({ id: z.string().regex(/^[1-9]\d{0,9}$/), siteMenuId: z.string().nullish() }),
  z.object({ siteMenuId: z.string().regex(/^[a-z0-9][a-z0-9-]{1,63}$/), id: z.string().nullish() }),
]);
const zMinor = z.number().int().min(1).max(SITE_MONEY_MAX_MINOR);
const zIso = z
  .string()
  .max(40)
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/)
  .refine((v) => Number.isFinite(Date.parse(v)));

const okuSchema = z.object({ v: z.literal(1), op: z.literal("oku"), branch: zBranch, actor: zActor, item: zItemRef.optional() });
const fiyatSchema = z.object({
  v: z.literal(1),
  op: z.literal("fiyat"),
  requestId: z.uuid(),
  branch: zBranch,
  actor: zActor,
  item: zItemRef,
  set: z.object({ priceMinor: zMinor.optional(), priceMinorL: zMinor.optional() }),
  effectiveFrom: zIso.nullish(),
  surum: z.string().regex(/^[0-9a-f]{12}$/),
  /** Öteki şubeler: `sabitle` ya da `birlikte` (UZAKTAN_TAKIPCI) */
  takipci: z.enum(UZAKTAN_TAKIPCI).optional(),
  /** Eski alan (bugün kurulu Uzaktan): `true` `takipci: "birlikte"` gibidir; `takipci` verilirse yok sayılır */
  tabanOnay: z.boolean().optional(),
});

/**
 * Bekleyen (anı gelmemiş) satırın iptali (Uzaktan dalga 2): kalemin şubedeki o andaki satırı silinir (siteli kalemde
 * önce sitede). `surum` okumadaki; tutmazsa hiçbir şey silinmez (409 `stale`). Yetenek `oku`'nun `iptal: true` alanıyla
 * duyurulur: eski panel `op: "iptal"`'i 400 `invalid` ile reddeder
 */
const iptalSchema = z.object({
  v: z.literal(1),
  op: z.literal("iptal"),
  requestId: z.uuid(),
  branch: zBranch,
  actor: zActor,
  item: zItemRef,
  effectiveFrom: zIso,
  surum: z.string().regex(/^[0-9a-f]{12}$/),
});

export type UzaktanOku = z.output<typeof okuSchema>;
export type UzaktanFiyat = z.output<typeof fiyatSchema>;
export type UzaktanIptal = z.output<typeof iptalSchema>;
export type UzaktanIstek = UzaktanOku | UzaktanFiyat | UzaktanIptal;
export type KalemRef = z.output<typeof zItemRef>;

const FIELD_TR: Record<string, string> = {
  branch: "Şube",
  actor: "Kişi",
  item: "Ürün",
  set: "Fiyat",
  effectiveFrom: "Geçerlilik",
  surum: "Sürüm",
  requestId: "İstek kimliği",
  takipci: "Öteki şubeler",
};

/** Gövde: JSON ve biçim; değilse 400 gövdesi (`bad_body` ya da `invalid` + `field`) */
export function parseUzaktanIstek(body: string): { ok: true; istek: UzaktanIstek } | { ok: false; hata: UzaktanHata } {
  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    return { ok: false, hata: hata(400, "Gövde okunamadı", "bad_body") };
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, hata: hata(400, "Gövde okunamadı", "bad_body") };
  const op = (raw as { op?: unknown }).op;
  const parsed = op === "oku" ? okuSchema.safeParse(raw) : op === "fiyat" ? fiyatSchema.safeParse(raw) : op === "iptal" ? iptalSchema.safeParse(raw) : null;
  if (!parsed) return { ok: false, hata: hata(400, "İşlem anlaşılamadı", "invalid", { field: "op" }) };
  if (!parsed.success) {
    const field = String(parsed.error.issues[0]?.path[0] ?? "body");
    return { ok: false, hata: hata(400, `${FIELD_TR[field] ?? "Gövde"} anlaşılamadı`, "invalid", { field }) };
  }
  return { ok: true, istek: parsed.data };
}

/**
 * Tabanı izleyen şubeler için istenen davranış: `takipci` verildiyse o; yoksa eski `tabanOnay: true` `birlikte`, o da
 * yoksa `sor` (etkilenen şube varken 409 `taban_etkiler`, bugünkü gibi)
 */
export function takipciKipi(istek: Pick<UzaktanFiyat, "takipci" | "tabanOnay">): UzaktanTakipci | "sor" {
  return istek.takipci ?? (istek.tabanOnay ? "birlikte" : "sor");
}

/**
 * İsteğin özeti (aynı `requestId` başka bir gövdeyle gelirse yeniden kullanılmaz). `takipci` yalnız verildiyse eklenir:
 * alanı göndermeyen (bugün kurulu) Uzaktan'ın yeniden gönderimi dağıtımdan önceki özetle aynı kalır
 */
export function govdeOzeti(istek: UzaktanFiyat | UzaktanIptal): string {
  // İptalin özeti ayrı: aynı kimlik bir fiyat yazımında kullanıldıysa iptal onu yeniden kullanamaz (409 `duplicate`)
  if (istek.op === "iptal") return createHash("sha256").update(JSON.stringify(["iptal", istek.branch, istek.actor.email, istek.item, istek.effectiveFrom, istek.surum])).digest("hex");
  const parts: unknown[] = [istek.branch, istek.actor.email, istek.item, istek.set, istek.effectiveFrom ?? null, istek.surum, istek.tabanOnay ?? false];
  if (istek.takipci) parts.push(istek.takipci);
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

export interface UzaktanHata {
  status: number;
  body: { error: string; code: string } & Record<string, unknown>;
}
export const hata = (status: number, error: string, code: string, extra: Record<string, unknown> = {}): UzaktanHata => ({ status, body: { error, code, ...extra } });

// ---------------------------------------------------------------- Kalem

export interface KalemGirdisi {
  /** Panelin satış kalemi (yoksa null: sitede olup panelde satırı olmayan kalem) */
  saleItemId: number | null;
  siteMenuId: string | null;
  ad: string;
  /** Tabanın kuruşu (siteli kalemde sitenin kalemi, sitesizde panelin satırı); tek boyda L 0 */
  base: { priceMinor: number; priceMinorL: number };
  /** Şubedeki fiyat satırları (ana şubede siteli kalemde boş: tabanın kendisi) */
  rows: readonly (BranchPriceRule & { createdBy?: string | null })[];
  /** Bu kalemin fiyatı buradan değişemezse nedeni */
  engel: string | null;
  /** Zamanlı fiyat (Yarın 05:00) seçilemezse nedeni (eski kasanın gördüğü; Tuzla'da `anaZamanli` olsa da kalır) */
  zamanEngeli: string | null;
  /**
   * Ana şubenin (Tuzla) siteli kaleminde zamanlı yazım açık (site `writes.homeBranchPrice` duyurdu; Uzaktan dalga 2). Eski
   * kasa bu alanı bilmez, `zamanli`'deki nedeni görür ve yalnız Hemen yazar (Tuzla'nın "satır M'yi taşır" ve "bekleyen
   * yerine geçer" notlarını göstermeyen pencere zamanlı yazım açmasın). Yeni kasa bu alanla açar
   */
  anaZamanli?: boolean;
}

export interface KalemGorunumu {
  id: string | null;
  siteMenuId: string | null;
  ad: string;
  kaynak: "panel" | "site";
  tekBoy: boolean;
  fiyat: { priceMinor: number; priceMinorL: number };
  /** Şubenin kendi fiyatı mı (değilse tabanı izliyor) */
  kendi: boolean;
  /** Anı gelmemiş satırlar, eskiden yeniye; `priceMinor: null` "o andan sonra tabana dön" */
  bekleyen: { effectiveFrom: string; priceMinor: number | null; priceMinorL: number; kim: string | null }[];
  surum: string;
  can: true | string;
  zamanli: true | string;
  /** Tuzla'nın siteli kaleminde zamanlı yazım açık (yalnız yeni kasa okur; `zamanli` eski kasa için nedenini korur) */
  anaZamanli?: true;
}

const at = (iso: string) => Date.parse(iso);

/** Kalemin şubedeki fiyat durumunun özeti: taban ve satırların hepsi (an sırasıyla); 12 hex */
export function fiyatSurumu(base: { priceMinor: number; priceMinorL: number }, rows: readonly BranchPriceRule[]): string {
  // Okunamayan an (bozuk satır) özeti bozmasın: metniyle girer
  const iso = (v: string) => (Number.isFinite(at(v)) ? new Date(at(v)).toISOString() : v);
  const sorted = [...rows].map((r) => [iso(r.effectiveFrom), r.priceMinor, r.priceMinorL]).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  return createHash("sha256")
    .update(JSON.stringify([base.priceMinor, base.priceMinorL > 0 ? base.priceMinorL : 0, sorted]))
    .digest("hex")
    .slice(0, 12);
}

/** Kalemin Uzaktan'a giden görünümü (`now` anında) */
export function kalemGorunumu(k: KalemGirdisi, now: Date): KalemGorunumu {
  const t = now.getTime();
  const p = branchPriceAt(k.base, k.rows, t);
  const bekleyen = k.rows
    .filter((r) => Number.isFinite(at(r.effectiveFrom)) && at(r.effectiveFrom) > t)
    .sort((a, b) => at(a.effectiveFrom) - at(b.effectiveFrom))
    .map((r) => ({ effectiveFrom: new Date(at(r.effectiveFrom)).toISOString(), priceMinor: r.priceMinor, priceMinorL: r.priceMinorL, kim: r.createdBy ?? null }));
  return {
    id: k.saleItemId === null ? null : String(k.saleItemId),
    siteMenuId: k.siteMenuId,
    ad: k.ad,
    kaynak: k.siteMenuId ? "site" : "panel",
    tekBoy: !(k.base.priceMinorL > 0),
    fiyat: { priceMinor: p.priceMinor, priceMinorL: p.priceMinorL },
    kendi: p.from !== null,
    bekleyen,
    surum: fiyatSurumu(k.base, k.rows),
    can: k.engel ?? true,
    zamanli: k.engel ?? k.zamanEngeli ?? true,
    ...(k.anaZamanli && !k.engel ? { anaZamanli: true as const } : {}),
  };
}

/** İstekteki kalem bu kalem mi: siteli kalemde site kimliği, sitesizde panelin kalem kimliği */
export function kalemTutar(ref: KalemRef, k: Pick<KalemGirdisi, "saleItemId" | "siteMenuId">): boolean {
  if (ref.siteMenuId) return k.siteMenuId === ref.siteMenuId;
  return ref.id != null && k.saleItemId !== null && String(k.saleItemId) === ref.id;
}

// ---------------------------------------------------------------- Geçerlilik

/** "Yarın 05:00"ın anı ve etiketi: gece 05:00'ten önce "Bugün 05:00 (3 Ara)", sonra "Yarın 05:00 (4 Ara)" */
export function yarin0500(now: Date = new Date()): { iso: string; etiket: string } {
  const iso = defaultEffectiveFrom(now);
  const local = new Date(at(iso) + 3 * 3_600_000).toISOString().slice(0, 10);
  const today = new Date(now.getTime() + 3 * 3_600_000).toISOString().slice(0, 10);
  return { iso, etiket: `${local === today ? "Bugün" : "Yarın"} 05:00 (${dayMonthTR(local).replace(/^(\d+)\s(\S{3})\S*$/u, "$1 $2")})` };
}

/**
 * İstekteki geçerlilik: yok ya da null "Hemen" (yazım anı); doluysa en çok 5 dakika geçmiş, en çok 90 gün ileri. Hata
 * metni Türkçe (422 `rule`)
 */
export function gecerlilik(effectiveFrom: string | null | undefined, now: Date): { ok: true; iso: string; hemen: boolean } | { ok: false; error: string } {
  if (effectiveFrom == null) return { ok: true, iso: new Date(Math.floor(now.getTime() / 1000) * 1000).toISOString(), hemen: true };
  const t = at(effectiveFrom);
  if (t < now.getTime() - BRANCH_PRICE_PAST_SLACK_MS) return { ok: false, error: "Geçerlilik geçmişte olamaz: satılmış ürünün fiyatı değişmez" };
  if (t > now.getTime() + BRANCH_PRICE_MAX_AHEAD_MS) return { ok: false, error: "Geçerlilik en çok 90 gün ileride olabilir" };
  return { ok: true, iso: new Date(t).toISOString(), hemen: false };
}

/** İstenen fiyat: tek boya L ya da hiçbir boy yoksa neden */
export function fiyatHatasi(set: { priceMinor?: number; priceMinorL?: number }, tekBoy: boolean): string | null {
  if (set.priceMinor === undefined && set.priceMinorL === undefined) return "Yeni fiyatı girin";
  if (tekBoy && set.priceMinorL !== undefined) return "Ürün tek boy: L fiyatı yok";
  return null;
}

/** "50 ₺ / 75 ₺" (tek boyda yalnız M) */
export const ciftFiyat = (p: { priceMinor: number; priceMinorL: number }) => `${money(p.priceMinor / 100)}${p.priceMinorL > 0 ? ` / ${money(p.priceMinorL / 100)}` : ""}`;

/** Yanıtın ve İşlem geçmişinin özeti: "Marina · Tea: 4 Aralık 05:00'ten 50 ₺ / 75 ₺ → 75 ₺ / 100 ₺" */
export function fiyatOzeti(o: { sube: string; ad: string; hemen: boolean; iso: string; onceki: { priceMinor: number; priceMinorL: number }; sonraki: { priceMinor: number; priceMinorL: number } }): string {
  return `${o.sube} · ${o.ad}: ${o.hemen ? "hemen" : effectiveFromText(o.iso)} ${ciftFiyat(o.onceki)} → ${ciftFiyat(o.sonraki)}`;
}

/**
 * Ana şubede siteli kalemin zamanlı fiyatı: site ana şubeye zamanlı satırı yalnız `writes.homeBranchPrice` duyurduysa
 * kabul eder (site #337); duyurmadıysa (eski site ya da menü çekilmedi) bu neden yazılır, yazım 422 `home_timed`
 */
export const ANA_SUBE_ZAMAN_ENGELI = "Ana şubede siteden gelen ürünün fiyatı hemen geçerli olur; zamanlı fiyat yok";

/** İptal edilecek satır kalemin bekleyenleri arasında yok (yürürlüğe girdi ya da bu arada silindi) */
export const IPTAL_YOK = "Bu bekleyen fiyat artık yok ya da yürürlüğe girdi; güncel fiyata bakın";

/** Bekleyen satırın İşlem geçmişi ve yanıt metni: "Tuzla · Latte: 7 Aralık 05:00'ten bekleyen 135 ₺ iptal edildi" */
export function iptalOzeti(o: { sube: string; ad: string; iso: string; satir: { priceMinor: number | null; priceMinorL: number } }): string {
  const fiyat = o.satir.priceMinor === null ? "ana şubenin fiyatına dönüş" : ciftFiyat({ priceMinor: o.satir.priceMinor, priceMinorL: o.satir.priceMinorL });
  return `${o.sube} · ${o.ad}: ${effectiveFromText(o.iso)} bekleyen ${fiyat} iptal edildi`;
}
/** Seçenek kalemi (şurup, ekstra shot…) şubeye göre fiyatlanmaz */
export const SECENEK_ENGELI = "Seçenek fiyatı şubeye göre değişmez (her şubede aynı)";
/**
 * Sitesiz (panel) kalem, kasası menüyü panelden almayan şubede (kip `site`; src/server/asilpos/menu.ts › servePosMenu bu
 * kipte kalem göndermez): fiyat panele yazılır ama kasaya hiç ulaşmaz. Uzaktan yazımı kabul etmesin. Metinde site sözü
 * yok (sitesiz şubede de aynı kural)
 */
export const KASAYA_ULASMAZ_ENGELI = "Bu şubenin kasası bu ürünü Asil yönetim panelinden almıyor (Şube ayarları › Menünün kaynağı): fiyatı buradan kasaya ulaşmaz";

/** Sabitlenen şubelerin yanıttaki ve İşlem geçmişindeki notu: " · Marina bugünkü fiyatında kaldı" (yoksa boş) */
export function sabitlemeNotu(sabitlenen: readonly { ad: string }[]): string {
  return sabitlenen.length ? ` · ${sabitlenen.map((b) => b.ad).join(", ")} bugünkü fiyatında kaldı` : "";
}

/**
 * Sabitlemeden sonra Tuzla'nın yazımı olmadıysa hata metninin eki: sabitleme kalır (fiyatı değişmedi), sahip bilsin ve
 * isterse geri alsın (yoksa boş)
 */
export function sabitlenenHataEki(sabitlenen: readonly { ad: string }[]): string {
  return sabitlenen.length ? ` (${sabitlenen.map((b) => b.ad).join(", ")} bugünkü fiyatında sabitlendi; fiyatı değişmedi, Fiyatlar › Sabitleme'den geri alınabilir)` : "";
}

/** Ana şubede siteli kalemin panelde satırı yok (taban panelin ürün satırından yazılır) */
export const SATIRSIZ_ENGELI = "Bu ürünün Asil yönetim panelinde satırı yok; fiyatı panelden bağlayın";
