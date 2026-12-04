import type { KasaFoyu } from "@/lib/modpos/foy";
import { sheetZ } from "@/lib/modpos/z";
import type { OkcVatLine } from "@/lib/okc-z";
import { addDays, shiftMonth } from "@/lib/reminders";

import { checkAsilposRequest } from "./request";
import { modposThroughOf } from "./sales";
import { toKurus } from "../money";

/**
 * AsilPOS'un ModPOS dönemi (docs/ASILPOS.md › ModPOS dönemi: `GET /api/panel/pos/modpos-gunler`; saf, testleri
 * tests/asilpos-modpos.test.ts). AsilPOS'un şubesinin (Marina) AsilPOS'a geçmeden önceki ModPOS günleri ve o dönemin ModPOS
 * ürün listesi, panelin kendi kaynaklarından: kasa AsilPOS Uzaktan'daki ve kendi Raporlar'ındaki "ModPOS" günlerini
 * buradan doldurur (sahibin 23 Kasım 2026 bildirimi: "Geçen hafta"da 16–21 Kasım görünmüyordu). Hiçbir şey yazılmaz.
 *
 * Kurallar:
 * - Günler geçiş gününden ÖNCE, en çok MODPOS_DAYS_MAX gün geriye; geçiş günü boşsa gün yok. Marina geçişten sonra
 *   ModPOS'a dönmez (sahip, 23 Kasım 2026): geçiş günü ve sonrasının föyü ya da raporu hiç gitmez.
 * - Kaynak (`kaynak`; ucun sırası MODPOS_UC_SIRASI, MP5, 1 Aralık 2026): yöneticinin ModPOS Patron'dan içe aktardığı gün
 *   (`ice_aktarim`, src/lib/asilpos/modpos-ice-aktarim.ts) varsa o esas; yoksa günün kasa raporu (`kasa_raporu`); o da
 *   yoksa kapanmış ModPOS föyü (`foy`, modposFoyInput). Kasa raporu › Günden güne'nin sırası değişmedi (rapor > föy >
 *   içe aktarılan; kasaImportedDays). Föy günü ay rakamına yedekten ve ay rakamının kesintisiz kısım kuralından BAĞIMSIZ gider
 *   (CONTRACT §9: Uzaktan boş gün göstermesin); panelin kendi ay kuralı değişmez (src/server/data/cash-reports.ts
 *   tillRows). Yükleyici src/server/asilpos/modpos-gunler.ts.
 * - `ciro` ödemelerin toplamıdır (kart + nakit + yemek + online + diğer): indirimden sonra, ödenmez / ikram hariç; Z
 *   toplamı ödenmezi içerse de (src/lib/cash-revenue.ts) ciro budur. Panel ödenmezle ikramı tek tutar tutar
 *   (`offRevenue`, föyün `ciroDisi`'si): hepsi `odenmez`'e, `ikram` 0.
 * - `indirim` bilinmiyorsa null (0 değil): föyde indirim yoktur, kasa raporunda alan isteğe bağlıdır (yazılmamışsa null;
 *   panelin ayı da yalnız yazılan günlerin indirimini sayar). AsilPOS null'ı "indirim bilinmiyor" diye gösterir.
 * - KDV: günün saklanan dökümü günün cirosunu kuruşu kuruşuna tutuyorsa oran oran o. Kasa raporunda bu yazarkasa
 *   dökümüdür (`okc_vat`); ModPOS föyü KDV dökümü vermez, panel de saklamaz (docs/arsiv/MODPOS-API.md). Yoksa ya da tutmuyorsa
 *   tek satır %10, matrah = round(ciro × 100 / 110) (kafenin satışı; AsilPOS'un `splitKdv`'si ile aynı yuvarlama). %20
 *   (Marina'da yalnız karaoke) hiç varsayılmaz: yalnız döküm söylerse gelir.
 * - Tutarlar TL, iki ondalık (hesap kuruşla), sıfırdan küçük değil. Satışı, indirimi, ödenmezi ve fişi olmayan gün gitmez.
 * - Ürün listesi: şubenin Satışlar'a yüklenen ModPOS listesi (sales_lines), indirim öncesi; dönem bloğu (`urunler`,
 *   modposProducts) ve ay ay listeler (`urunlerAylik`, modposProductsMonthly; yalnız ekleme, eski kasa `urunler`'i okur).
 *   Kişi adı, kasa ve sayım rakamı gitmez.
 */

/** Geçiş gününden geriye en çok bu kadar gün */
export const MODPOS_DAYS_MAX = 400;
/** Dökümü olmayan günün KDV oranı (kafe satışı) */
export const MODPOS_KDV_RATE = 10;
/** Ürün bloğunda en çok bu kadar satır (AsilPOS'un geçmiş ürün sınırı); fazlası "Diğer ürünler" satırında toplanır */
export const MODPOS_PRODUCTS_MAX = 500;
/** Toplanan fazla satırların adı */
export const MODPOS_PRODUCTS_REST = "Diğer ürünler";
/** Toplanan satırda ürüne bağlanmamış eksi satır (iade, düzeltme) da varsa adı */
export const MODPOS_PRODUCTS_REST_RETURNS = "Diğer ürünler ve iadeler";
/** Z no en çok bu kadar karakter (AsilPOS'un geçmiş gününün sınırı) */
const ZNO_MAX = 40;
/** Şube kimliği: gün sonu gövdesinin `sube` kuralı (src/lib/asilpos/day.ts) */
const SUBE = /^[a-z][a-z0-9-]{1,23}$/;

export interface ModposKdv {
  /** Oran (yüzde, tam sayı) */
  rate: number;
  /** Matrah (KDV hariç) */
  base: number;
  vat: number;
}

/**
 * Günün paneldeki kaynağı: ModPOS Patron'dan içe aktarılan gün, kasa raporu ya da kapanmış ModPOS föyü (hangisinin
 * kazandığı okuyana göre: uçta MODPOS_UC_SIRASI, Kasa raporu › Günden güne'de MODPOS_KASA_SIRASI). AsilPOS bilmediği
 * değeri yok sayar (gün yine alınır; `kaynak` isteğe bağlı)
 */
export type ModposDayKaynak = "kasa_raporu" | "foy" | "ice_aktarim";

/**
 * Ucun (kasaya giden ModPOS dönemi beslemesi) kaynak sırası (MP5, 1 Aralık 2026; docs/ASILPOS.md › ModPOS dönemi):
 * içe aktarılan ModPOS günü (Patron arşivi) varsa o esas, bütün alanlarıyla; yoksa kasa raporu, o da yoksa kapanmış föy.
 * Neden: Tuzla'nın ModPOS dönemi (9 Temmuz – 28 Kasım 2026) için Patron arşivi ham siparişlerle 143 günün 142'sinde
 * kuruşu kuruşuna tutuyor; elle girilen rapor ve föy günlerinde fiş 0, Z no yok, indirim bilinmiyor, ödenmez 0 ve 10
 * günde ciro farkı vardı. Kural değişince kasaların yeniden çekmesi için işaretin kural sürümü artar
 * (src/lib/asilpos/modpos-isaret.ts MODPOS_ISARET_KURALI)
 */
export const MODPOS_UC_SIRASI: readonly ModposDayKaynak[] = ["ice_aktarim", "kasa_raporu", "foy"];
/** Kasa raporu › Günden güne'nin sırası (değişmedi): kasa raporu (boş da) > kapanmış föy > içe aktarılan */
export const MODPOS_KASA_SIRASI: readonly ModposDayKaynak[] = ["kasa_raporu", "foy", "ice_aktarim"];

/**
 * Girdileri verilen kaynak sırasına dizer (aynı kaynağın girdileri kendi sıralarını korur): modposDays aynı günün ilkini
 * aldığından sıradaki ilk kaynak kazanır. Sıradaki kaynakların dışındaki girdi atılmaz, sona kalır
 */
export function modposKaynakSirasi(inputs: readonly ModposDayInput[], sira: readonly ModposDayKaynak[]): ModposDayInput[] {
  const rank = (k: ModposDayKaynak) => {
    const i = sira.indexOf(k);
    return i < 0 ? sira.length : i;
  };
  return inputs
    .map((r, i) => ({ r, i }))
    .sort((a, b) => rank(a.r.kaynak) - rank(b.r.kaynak) || a.i - b.i)
    .map((x) => x.r);
}

/** Yanıtın bir günü (sözleşmenin alan sırası; `kaynak` CONTRACT §9 ile sona eklendi) */
export interface ModposDay {
  date: string;
  ciro: number;
  kart: number;
  nakit: number;
  yemek: number;
  online: number;
  diger: number;
  /** Bilinmiyorsa null (föy günü, kasa raporunda yazılmamış indirim) */
  indirim: number | null;
  odenmez: number;
  ikram: number;
  fis: number;
  zNo: string | null;
  kdv: ModposKdv[];
  kaynak: ModposDayKaynak;
}

export interface ModposProductRow {
  ad: string;
  boy: "M" | "L" | null;
  adet: number;
  /** İndirim öncesi, KDV dahil */
  tutar: number;
}

/** Dönemin ModPOS ürün listesi: tek blok, [from, to] iki uç dahil */
export interface ModposProducts {
  from: string;
  to: string;
  rows: ModposProductRow[];
}

/**
 * Bir ayın ModPOS ürün listesi (`urunlerAylik`'in bir öğesi; modposProductsMonthly): `ay` YYYY-MM, [from, to] listenin
 * kapsadığı günler (iki uç dahil), `tam` ayın bütün ModPOS günleri [from, to] içinde mi. `rows` `urunler.rows` biçiminde
 */
export interface ModposProductsMonth {
  ay: string;
  from: string;
  to: string;
  tam: boolean;
  rows: ModposProductRow[];
}

/**
 * Ucun okuduğu (geçiş günü, günler, ürün bloğu, ay ay ürün listeleri). `urunlerAylik` yanıta sonradan eklendi (30 Kasım
 * 2026, yalnız ekleme): yükleyici (loadModposDays) hep verir, eski kasa okumaz; tipte isteğe bağlı
 */
export interface ModposDaysData {
  switchDay: string | null;
  days: ModposDay[];
  urunler: ModposProducts | null;
  urunlerAylik?: ModposProductsMonth[];
}

/** Günün kaynağı (kasa raporu ya da föyün Z'si), TL */
export interface ModposDayInput {
  kaynak: ModposDayKaynak;
  date: string;
  zNo: string | null;
  receipts: number | null;
  cash: number;
  card: number;
  mealCard: number;
  online: number;
  other: number;
  /** Kasa raporunda yazılmadıysa null; föyde hep null (föyde indirim yok): yanıtta null (bilinmiyor) */
  discounts: number | null;
  /** Ödenmez / ikram (ciro dışı) */
  offRevenue: number | null;
  /** Günün saklanan KDV dökümü: kasa raporunun yazarkasa dökümü ya da içe aktarılan dosyanınki; föyde yok */
  vat?: readonly OkcVatLine[] | null;
}

/** Saklanan föyün okunan alanları (src/server/modpos/store.ts ModposSheet) */
export interface ModposSheetInput {
  day: string;
  state: "KAPALI" | "ACIK" | "BOS";
  final: boolean;
  foy: KasaFoyu;
}

/** ModPOS listesinin bir satırı (sales_lines) ve bağlı ürünü */
export interface ModposListLine {
  month: string;
  posName: string;
  qty: number;
  revenue: number;
  /** Bağlı panel ürününün adı ve boyu (bağlı değilse null) */
  productName: string | null;
  productSize: string | null;
}

/** TL → kuruş, sıfırdan küçük değil (+0) */
const kurusOf = (v: number | null | undefined) => Math.max(0, toKurus(v ?? 0));
const tl = (k: number) => k / 100;

/** Geçiş gününden önceki pencere: [geçiş − 400, geçiş − 1], iki uç dahil */
export function modposWindow(switchDay: string): { from: string; to: string } {
  return { from: addDays(switchDay, -MODPOS_DAYS_MAX), to: addDays(switchDay, -1) };
}

/** Sorgunun `sube`'si: tek değer, gün sonunun kuralıyla; değilse null (400) */
export function modposSube(url: URL): string | null {
  const all = url.searchParams.getAll("sube");
  return all.length === 1 && SUBE.test(all[0]) ? all[0] : null;
}

export type ModposDaysCheck = { ok: true; sube: string } | { ok: false; status: 400 | 401 | 409 | 413 | 503; body: Record<string, unknown> };

/**
 * İsteğin denetimi: anahtar (503), imza (401; yol ve sıralı sorgu imzanın içinde, gövdesiz GET), sonra şube: yoksa ya
 * da bozuksa 400 `{ error: "invalid", field: "sube" }`, AsilPOS'un şubesi değilse 409 `{ error: "wrong_branch", sube,
 * expected }` (gün sonunun kuralı: başka şubeye ayarlı kasa başka şubenin rakamını almaz). İmzasız istek şubeyi öğrenmez.
 * `expected`: anahtarın şubesi (çok şube; sunucu imzanın tuttuğu anahtardan bulur, src/server/asilpos/branch.ts
 * resolvePosCaller); null: imza hiçbir kasanınkiyle tutmadı (401)
 */
export function checkModposDaysRequest(input: { secret: string | null; url: URL; timestamp: string | null; signature: string | null; now?: number; expected: string | null }): ModposDaysCheck {
  const check = checkAsilposRequest({ ...input, method: "GET", body: "", maxBytes: 0 });
  if (!check.ok) return { ok: false, status: check.status, body: { error: check.error } };
  if (input.expected === null) return { ok: false, status: 401, body: { error: "unauthorized" } };
  const sube = modposSube(input.url);
  if (sube === null) return { ok: false, status: 400, body: { error: "invalid", field: "sube" } };
  const expected = input.expected;
  if (sube !== expected) return { ok: false, status: 409, body: { error: "wrong_branch", sube, expected } };
  return { ok: true, sube };
}

/** Saklanan dökümün geçerli satırları (ciro kuruşla); döküm ciroyu tutmuyorsa ya da bozuksa null */
function storedKdv(ciro: number, vat: readonly OkcVatLine[] | null | undefined): ModposKdv[] | null {
  const lines = (vat ?? []).filter((l) => kurusOf(l.total) > 0);
  const valid =
    lines.length > 0 &&
    lines.every((l) => Number.isInteger(l.rate) && l.rate >= 0 && l.rate <= 100 && kurusOf(l.vat) <= kurusOf(l.total)) &&
    new Set(lines.map((l) => l.rate)).size === lines.length &&
    lines.reduce((a, l) => a + kurusOf(l.total), 0) === ciro;
  return valid ? [...lines].sort((a, b) => a.rate - b.rate).map((l) => ({ rate: l.rate, base: tl(kurusOf(l.total) - kurusOf(l.vat)), vat: tl(kurusOf(l.vat)) })) : null;
}

/**
 * Günün KDV satırları varsayımla mı geldi (ciro TL): null değil (döküm saklı ve ciroyu tutuyor; ya da ciro yok); "yok"
 * saklanan döküm boş; "tutmuyor" döküm var ama ciroyu kuruşu kuruşuna tutmuyor (ya da bozuk). İkisinde de satır tek
 * %10'dur (kdvOf): Kasa raporu › Günden güne bunu satırda söyler (varsayım ModPOS'un dökümü sanılmasın)
 */
export type ModposKdvVarsayim = "yok" | "tutmuyor" | null;

export function modposKdvVarsayim(ciro: number, vat: readonly OkcVatLine[] | null | undefined): ModposKdvVarsayim {
  const k = kurusOf(ciro);
  if (k === 0 || storedKdv(k, vat)) return null;
  return (vat ?? []).some((l) => kurusOf(l.total) > 0) ? "tutmuyor" : "yok";
}

/** KDV satırları, ciro kuruşla: döküm ciroyu tutuyorsa o, yoksa tek satır %10 (%20 hiç varsayılmaz) */
function kdvOf(ciro: number, vat: readonly OkcVatLine[] | null | undefined): ModposKdv[] {
  if (ciro === 0) return [];
  const stored = storedKdv(ciro, vat);
  if (stored) return stored;
  // 10 × ciro / 11 hiçbir kuruşta tam yarım olmaz: Math.round yarım-yukarı ile aynı
  const base = Math.round((ciro * 100) / (100 + MODPOS_KDV_RATE));
  return [{ rate: MODPOS_KDV_RATE, base: tl(base), vat: tl(ciro - base) }];
}

/** Günün KDV satırları (ciro TL): döküm ciroyu tutuyorsa o, yoksa %10 */
export function modposKdv(ciro: number, vat?: readonly OkcVatLine[] | null): ModposKdv[] {
  return kdvOf(kurusOf(ciro), vat);
}

/** Bir günün yanıttaki hâli; boş gün (satış, indirim, ödenmez, fiş yok) null */
export function modposDay(r: ModposDayInput): ModposDay | null {
  const kart = kurusOf(r.card);
  const nakit = kurusOf(r.cash);
  const yemek = kurusOf(r.mealCard);
  const online = kurusOf(r.online);
  const diger = kurusOf(r.other);
  const ciro = kart + nakit + yemek + online + diger;
  // Föyde indirim yok, raporda yazılmamış olabilir: bilinmeyen indirim null (0 "indirim yok" demek olurdu)
  const indirim = r.kaynak === "foy" || r.discounts === null ? null : kurusOf(r.discounts);
  const odenmez = kurusOf(r.offRevenue);
  const fis = Math.max(0, Math.round(r.receipts ?? 0));
  if (ciro === 0 && !indirim && odenmez === 0 && fis === 0) return null;
  const zNo = r.zNo?.trim().slice(0, ZNO_MAX) || null;
  return {
    date: r.date,
    ciro: tl(ciro),
    kart: tl(kart),
    nakit: tl(nakit),
    yemek: tl(yemek),
    online: tl(online),
    diger: tl(diger),
    indirim: indirim === null ? null : tl(indirim),
    odenmez: tl(odenmez),
    ikram: 0,
    fis,
    zNo,
    kdv: kdvOf(ciro, r.vat),
    kaynak: r.kaynak,
  };
}

/**
 * Raporsuz günün föyden girdisi: yalnız KAPANMIŞ föy (bütün kasalar kapalı ya da kasası açılmadan yapılmış, kesinleşmiş
 * föysüz satış; src/lib/modpos/z.ts sheetZ). Açık kasalı ya da gün içinde alınmış föysüz föyün tutarları daha değişir,
 * satışsız gün yok: null. Föy indirim ve KDV dökümü vermez (`discounts`, `vat` null). ModPOS ay rakamına
 * yedek'e bakılmaz (CONTRACT §9)
 */
export function modposFoyInput(sheet: ModposSheetInput): ModposDayInput | null {
  if (sheet.state === "ACIK") return null;
  const z = sheetZ(sheet);
  if (!z || z.durum !== "KAPALI") return null;
  return {
    kaynak: "foy",
    date: sheet.day,
    zNo: z.zNo,
    receipts: z.receipts,
    cash: z.cash,
    card: z.card,
    mealCard: z.mealCard,
    online: z.online,
    other: z.other,
    discounts: null,
    offRevenue: z.offRevenue,
    vat: null,
  };
}

/**
 * Pencere içindeki günler, güne göre sıralı; aynı gün iki kez verilirse ilki (boş olsa da: boş gün düşer, sonraki kaynak
 * yerine geçmez). Sıra çağıranındır: uç MODPOS_UC_SIRASI ile (içe aktarılan > rapor > föy), Kasa raporu › Günden güne
 * yükleyicinin verdiği sırayla (MODPOS_KASA_SIRASI: rapor > föy > içe aktarılan) verir
 */
export function modposDays(inputs: readonly ModposDayInput[], window: { from: string; to: string }): ModposDay[] {
  const seen = new Set<string>();
  const out: ModposDay[] = [];
  for (const r of inputs) {
    if (r.date < window.from || r.date > window.to || seen.has(r.date)) continue;
    seen.add(r.date);
    const d = modposDay(r);
    if (d) out.push(d);
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Kasa raporu › Günden güne'nin penceresi (src/server/asilpos/modpos-gunler.ts loadKasaImportedDays): [from, to] ile
 * ModPOS günlerinin kesişimi. Geçiş günü varsa ondan önceki günler (geçiş günü ve sonrası AsilPOS'un; ucun penceresinin
 * sonu gibi); yoksa şubenin her günü ModPOS günüdür. Kesişim boşsa null
 */
export function kasaImportWindow(from: string, to: string, switchDay: string | null): { from: string; to: string } | null {
  const last = switchDay !== null && addDays(switchDay, -1) < to ? addDays(switchDay, -1) : to;
  return from <= last ? { from, to: last } : null;
}

/** modposDays'in sonucundan yalnız içe aktarılandan gelen günler (rapor ya da kapanmış föy kazanan gün düşer) */
export function importedOnly(days: readonly ModposDay[]): ModposDay[] {
  return days.filter((d) => d.kaynak === "ice_aktarim");
}

/** Kasa raporu › Günden güne'nin içe aktarılan günü: ucun günü aynen, ve KDV satırının varsayım olup olmadığı */
export type KasaImportedDay = ModposDay & { kdvVarsayim: ModposKdvVarsayim };

/**
 * Kasa raporu › Günden güne'nin içe aktarılan günleri (src/server/asilpos/modpos-gunler.ts loadKasaImportedDays): Kasa
 * raporu'nun sırasıyla (MODPOS_KASA_SIRASI: kasa raporu ve kapanmış föy kazanır; ucun MP5 sırası buraya uygulanmaz,
 * Kasa raporu değişmez) kalan içe aktarılan günler, her biri günün saklanan dökümünden `kdvVarsayim` ile. Günü veren
 * girdi o tarihin ilk içe aktarılan girdisidir (modposDays aynı günün ilkini alır)
 */
export function kasaImportedDays(inputs: readonly ModposDayInput[], window: { from: string; to: string }): KasaImportedDay[] {
  const vat = new Map<string, ModposDayInput["vat"]>();
  for (const r of inputs) if (r.kaynak === "ice_aktarim" && !vat.has(r.date)) vat.set(r.date, r.vat);
  return importedOnly(modposDays(modposKaynakSirasi(inputs, MODPOS_KASA_SIRASI), window)).map((d) => ({ ...d, kdvVarsayim: modposKdvVarsayim(d.ciro, vat.get(d.date)) }));
}

/** Satırın adı ve boyu: bağlı ürünün adı ve boyu (M / L; tek boy null), bağlı değilse ModPOS'taki adı */
function productKey(l: ModposListLine): { ad: string; boy: "M" | "L" | null } {
  const name = l.productName?.trim();
  if (name) return { ad: name, boy: l.productSize === "M" || l.productSize === "L" ? l.productSize : null };
  return { ad: l.posName.trim().replace(/\s+/g, " "), boy: null };
}

/** Pencerenin içinde başlayan aylardaki boş olmayan liste satırları (ürün bloğunun ve ay ay listelerin girdisi) */
function listedLines(lines: readonly ModposListLine[], window: { from: string; to: string }): ModposListLine[] {
  return lines.filter((l) => `${l.month}-01` >= window.from && `${l.month}-01` <= window.to && (kurusOf(Math.abs(l.qty)) > 0 || kurusOf(Math.abs(l.revenue)) > 0));
}

/** Ayın listesinin son günü: şubenin kapsam kaydı (yoksa ayın sonu), pencerenin sonunu (geçiş gününden önceki gün) geçmez */
function listThrough(month: string, coverage: Readonly<Record<string, string>>, window: { from: string; to: string }): string {
  const through = modposThroughOf(month, coverage);
  return through < window.to ? through : window.to;
}

/**
 * Dönemin ModPOS ürün listesi (indirim öncesi; liste ↔ ciro + indirim). Satışlar'a ay ay yüklenen listeler gün gün
 * bölünemez; dönem bloğu şöyle kurulur:
 * - Aylar: pencerenin içinde başlayan, listesi olan en son aya kesintisiz uzanan aylar (arada listesi olmayan ay
 *   varsa öncesi girmez: blok boşluklu bir dönemi kapsıyormuş gibi görünmesin).
 * - `to`: son ayın listesinin son günü (kapsam kaydı, yoksa ayın sonu), geçiş gününden önceki günü geçmez (Satışlar'ın
 *   yükleme kuralı geçiş ayında listeyi zaten oraya kırpar). Kapsam şubenin kendi kaydıdır (yükleyici branchCoverage
 *   ile verir; öteki şubenin aynı aya yüklediği liste kaydırmaz).
 * - `from`: ilk ayın 1'i; o aydan itibaren ModPOS günü varsa ilki (ay ortasında açılan şube: Marina 13 Kasım).
 * - Satırlar productRows ile (aşağıda).
 * Listesi yoksa ya da toplamı eksiyse null.
 */
export function modposProducts(input: {
  lines: readonly ModposListLine[];
  coverage: Readonly<Record<string, string>>;
  window: { from: string; to: string };
  days: readonly { date: string }[];
}): ModposProducts | null {
  const { window } = input;
  const inWindow = listedLines(input.lines, window);
  const listed = new Set(inWindow.map((l) => l.month));
  if (!listed.size) return null;
  const last = [...listed].sort().at(-1)!;
  let first = last;
  while (listed.has(shiftMonth(first, -1))) first = shiftMonth(first, -1);
  const to = listThrough(last, input.coverage, window);
  const start = `${first}-01`;
  const firstDay = input.days.map((d) => d.date).find((d) => d >= start && d <= to);
  const from = firstDay ?? start;
  if (from > to) return null;
  const rows = productRows(inWindow.filter((l) => l.month >= first));
  return rows ? { from, to, rows } : null;
}

/**
 * Ay ay ModPOS ürün listeleri (`urunlerAylik`; docs/ASILPOS.md › ModPOS dönemi › Ay ay ürün listeleri): pencerenin
 * içinde başlayan, listesi olan HER ay için bir blok, aya göre sıralı (dönem bloğunun aksine boşluklu aylar da gelir:
 * her blok yalnız kendi ayını söyler). Satırlar Satışlar'daki o ayın satırlarıdır, dönem bloğunun kuralıyla
 * (productRows: (ad, boy) başına toplanır, eksi satır yok, en çok MODPOS_PRODUCTS_MAX satır).
 * - `to`: ayın listesinin son günü (şubenin kapsam kaydı, yoksa ayın sonu), geçiş gününden önceki günü geçmez.
 * - `from`: ayın ilk ModPOS günü ([ayın 1'i, to] içinde), yoksa ayın 1'i.
 * - `tam`: ayın bütün ModPOS günleri [from, to] içinde (liste ay içinde bir güne kadar yüklendiyse ve sonrasında ModPOS
 *   günü varsa false: kasa o ayın bloğunu ayın tamamı diye göstermez).
 * Listesi boş ya da toplamı eksi olan ay gelmez.
 */
export function modposProductsMonthly(input: {
  lines: readonly ModposListLine[];
  coverage: Readonly<Record<string, string>>;
  window: { from: string; to: string };
  days: readonly { date: string }[];
}): ModposProductsMonth[] {
  const { window } = input;
  const byMonth = new Map<string, ModposListLine[]>();
  for (const l of listedLines(input.lines, window)) (byMonth.get(l.month) ?? byMonth.set(l.month, []).get(l.month)!).push(l);
  const out: ModposProductsMonth[] = [];
  for (const ay of [...byMonth.keys()].sort()) {
    const to = listThrough(ay, input.coverage, window);
    const start = `${ay}-01`;
    const monthDays = input.days.map((d) => d.date).filter((d) => d.slice(0, 7) === ay);
    const from = monthDays.find((d) => d >= start && d <= to) ?? start;
    if (from > to) continue;
    const rows = productRows(byMonth.get(ay)!);
    if (!rows) continue;
    out.push({ ay, from, to, tam: monthDays.every((d) => d >= from && d <= to), rows });
  }
  return out;
}

/**
 * Liste satırlarından ürün satırları (dönem bloğu ve ay ay listeler aynı kuralla):
 * - Satırlar (ad, boy) başına toplanır, tutara göre sıralı; boş satır gitmez; MODPOS_PRODUCTS_MAX'ı aşan kısım tek satırda.
 * - Hiçbir satırın adedi ya da tutarı eksi değildir (AsilPOS eksi satırı düşürür): ürüne bağlı iade satırı ürünün satırında
 *   düşülür; bağlanmamış eksi satır toplanan satıra girer, eksiyi kapatacak kadar en küçük satırla birlikte ("Diğer
 *   ürünler ve iadeler"). Tutar ve adet toplamı listeninkidir (liste ↔ ciro + indirim denetimi bozulmaz).
 * Satır yoksa ya da toplamı eksiyse null.
 */
function productRows(lines: readonly ModposListLine[]): ModposProductRow[] | null {
  const rows = new Map<string, { ad: string; boy: "M" | "L" | null; adet: number; tutar: number }>();
  for (const l of lines) {
    const key = productKey(l);
    const id = `${key.ad}\u0000${key.boy ?? ""}`;
    const row = rows.get(id) ?? rows.set(id, { ...key, adet: 0, tutar: 0 }).get(id)!;
    row.adet += Math.round(l.qty * 100);
    row.tutar += Math.round(l.revenue * 100);
  }
  const all = [...rows.values()].filter((r) => r.adet !== 0 || r.tutar !== 0);
  // Eksi satır (iade, düzeltme; ürüne bağlıysa yukarıda ürünün satırında düşüldü) eksi gitmez: AsilPOS adedi ve tutarı
  // sıfırdan küçük satırı düşürür, blok listeden büyük görünürdü. Eksiler toplanan satırda, en küçük satırlarla
  // kapatılır (toplam ve adet değişmez); taşan satırlar da (MODPOS_PRODUCTS_MAX) aynı satıra
  const negative = all.filter((r) => r.adet < 0 || r.tutar < 0);
  const kept = all
    .filter((r) => r.adet >= 0 && r.tutar >= 0)
    .sort((a, b) => b.tutar - a.tutar || a.ad.localeCompare(b.ad, "tr") || (a.boy ?? "").localeCompare(b.boy ?? ""));
  const rest = { adet: negative.reduce((a, r) => a + r.adet, 0), tutar: negative.reduce((a, r) => a + r.tutar, 0) };
  const restShown = () => rest.adet !== 0 || rest.tutar !== 0;
  while (kept.length && (rest.adet < 0 || rest.tutar < 0 || kept.length + (restShown() ? 1 : 0) > MODPOS_PRODUCTS_MAX)) {
    const r = kept.pop()!;
    rest.adet += r.adet;
    rest.tutar += r.tutar;
  }
  // Liste toplamı eksi (ya da hepsi birbirini götürdü): anlamlı liste yok
  if (rest.adet < 0 || rest.tutar < 0 || (!kept.length && !restShown())) return null;
  const out = kept.map((r) => ({ ad: r.ad, boy: r.boy, adet: r.adet / 100, tutar: tl(r.tutar) }));
  if (restShown()) out.push({ ad: negative.length ? MODPOS_PRODUCTS_REST_RETURNS : MODPOS_PRODUCTS_REST, boy: null, adet: rest.adet / 100, tutar: tl(rest.tutar) });
  return out;
}
