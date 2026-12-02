import "server-only";

import { and, asc, eq, gte, inArray, lte, min } from "drizzle-orm";

import { ASILPOS_VERSION } from "@/lib/asilpos/day";
import {
  checkModposDaysRequest,
  kasaImportedDays,
  kasaImportWindow,
  modposDays,
  modposFoyInput,
  modposKaynakSirasi,
  modposProducts,
  modposProductsMonthly,
  modposSube,
  modposWindow,
  MODPOS_UC_SIRASI,
  type KasaImportedDay,
  type ModposDayInput,
  type ModposDaysData,
} from "@/lib/asilpos/modpos-gunler";
import { modposGunlukSatiri } from "@/lib/asilpos/modpos-isaret";
import { readCoverage, SALES_COVERAGE_BRANCH_KEY, SALES_COVERAGE_KEY } from "@/lib/sales-coverage";
import { getDb, schema as s, type DB } from "@/server/db";
import { loadBranchSwitchDay } from "./branch";
import { loadImportedDays } from "./modpos-gecmis";
import { loadModposIsaret } from "./modpos-isaret";
import { loadModposSheets } from "@/server/modpos/store";

import type { EndpointResult } from "./ingest";

/**
 * `GET /api/panel/pos/modpos-gunler`'in çekirdeği (docs/ASILPOS.md › ModPOS dönemi): AsilPOS'un şubesinin geçiş gününden
 * önceki ModPOS günleri, dönemin ModPOS ürün listesi ve aynı liste ay ay. Yalnız AsilPOS'un imzasıyla (makine ucu; oturumla açılmaz).
 * Biçim ve kurallar saf dosyada (src/lib/asilpos/modpos-gunler.ts); burada yalnız okuma. Dönemin verisine hiçbir şey
 * yazılmaz; yalnız 200'den sonra kasanın son çekimi (`pos_modpos_kasa:<şube>`, uç `after` ile; modpos-isaret.ts).
 */

/**
 * Şubenin ModPOS dönemi, hep şubenin kendi satırlarından (seçili şube okunmaz; Tuzla'nın içe aktarımı Marina'ya, Marina'nınki
 * Tuzla'ya karışmaz). Günün kaynağı (MP5, 1 Aralık 2026; MODPOS_UC_SIRASI) önce ModPOS Patron'dan içe aktarılan gün
 * (`ice_aktarim`, eskiden Ayarlar › ModPOS geçmişi'nden içe aktarılmış; okuma src/server/asilpos/modpos-gecmis.ts), bütün alanlarıyla; içe aktarılan gün
 * yoksa kasa raporu (`kasa_raporu`), o da yoksa kapanmış föy (`foy`). Föy günü ay rakamına yedekten ve ay
 * rakamının kesintisiz kısım kuralından bağımsız gider (CONTRACT §9: Uzaktan boş gün göstermesin); panelin ay rakamı
 * (tillRows) bundan etkilenmez. Ayrıntılar (Z no, ödeme türleri, yazarkasa KDV dökümü) raporun ve föyün kendisinden.
 * Geçiş günü boşsa gün ve liste yok; geçiş günü ve sonrası hiç okunmaz (Marina ModPOS'a dönmez). Ürün listesinin son
 * günü şubenin kendi kapsam kaydından (`sales.coverage.sube`), yoksa ortak kayıttan (src/lib/sales-coverage.ts). Ay ay
 * listeler (`urunlerAylik`) aynı satırlardan ve aynı kapsamdan; geçiş günü boşken boş dizi.
 */
export async function loadModposDays(db: DB, sube: string): Promise<ModposDaysData> {
  const switchDay = await loadBranchSwitchDay(sube, db);
  if (switchDay === null) return { switchDay: null, days: [], urunler: null, urunlerAylik: [] };
  const window = modposWindow(switchDay);
  const [inputs, lines, coverage] = await Promise.all([
    loadModposDayInputs(db, sube, window),
    db
      .select({
        month: s.salesLines.month,
        posName: s.salesLines.posName,
        qty: s.salesLines.qty,
        revenue: s.salesLines.revenue,
        productName: s.products.name,
        productSize: s.products.size,
      })
      .from(s.salesLines)
      .leftJoin(s.products, eq(s.salesLines.productId, s.products.id))
      .where(and(eq(s.salesLines.branchId, sube), gte(s.salesLines.month, window.from.slice(0, 7)), lte(s.salesLines.month, window.to.slice(0, 7))))
      .orderBy(asc(s.salesLines.month), asc(s.salesLines.sortOrder), asc(s.salesLines.id)),
    db
      .select({ key: s.integrationState.key, value: s.integrationState.value })
      .from(s.integrationState)
      .where(inArray(s.integrationState.key, [SALES_COVERAGE_KEY, SALES_COVERAGE_BRANCH_KEY])),
  ]);
  // İçe aktarılan gün esas (MP5); Kasa raporu › Günden güne aynı girdileri kendi sırasıyla okur (loadKasaImportedDays)
  const days = modposDays(modposKaynakSirasi(inputs, MODPOS_UC_SIRASI), window);
  // Listenin son günü şubenin kendi kaydından (öteki şubenin aynı aya yüklediği liste ortak kaydı ezer); kaydı olmayan
  // ayda (şube kaydından önce yüklenen liste) ortak kayıt
  const stored = (key: string) => coverage.find((c) => c.key === key)?.value;
  const listCoverage = readCoverage(stored(SALES_COVERAGE_KEY), stored(SALES_COVERAGE_BRANCH_KEY), sube);
  const list = { lines, coverage: listCoverage, window, days };
  // `urunlerAylik` sona eklenir (yalnız ekleme): önceki alanlar ve sıraları aynı, eski kasa yeni alanı okumaz
  return { switchDay, days, urunler: modposProducts(list), urunlerAylik: modposProductsMonthly(list) };
}

/**
 * Şubenin [from, to] içindeki günlerinin kaynakları (ucun ve Kasa raporu › Günden güne'nin tek kaynağı), Kasa raporu'nun
 * sırasıyla: kasa raporu, kapanmış föy, içe aktarılan gün. Uç bunları MODPOS_UC_SIRASI'na dizer (içe aktarılan esas);
 * Kasa raporu bu sırayla okur (rapor kazanır, boş rapor da). Hep verilen şubenin satırları (seçili şube okunmaz)
 */
async function loadModposDayInputs(db: DB, sube: string, window: { from: string; to: string }): Promise<ModposDayInput[]> {
  const [reports, sheets, imported] = await Promise.all([
    db
      .select({
        date: s.cashReports.date,
        zNo: s.cashReports.zNo,
        receipts: s.cashReports.receipts,
        cash: s.cashReports.cash,
        card: s.cashReports.card,
        mealCard: s.cashReports.mealCard,
        online: s.cashReports.online,
        other: s.cashReports.other,
        discounts: s.cashReports.discounts,
        offRevenue: s.cashReports.offRevenue,
        vat: s.cashReports.okcVat,
      })
      .from(s.cashReports)
      .where(and(eq(s.cashReports.branchId, sube), gte(s.cashReports.date, window.from), lte(s.cashReports.date, window.to)))
      .orderBy(asc(s.cashReports.date)),
    loadModposSheets(window.from, window.to, db, { branchId: sube }),
    loadImportedDays(db, sube, window.from, window.to),
  ]);
  // Kasa raporu'nun sırası: rapor föyden, föy içe aktarılandan önce (uç modposKaynakSirasi ile yeniden dizer)
  return [
    ...reports.map((r): ModposDayInput => ({ kaynak: "kasa_raporu", ...r })),
    ...sheets.flatMap((sh) => (sh.branchId === sube ? (modposFoyInput(sh) ?? []) : [])),
    ...imported.map((d): ModposDayInput => ({ kaynak: "ice_aktarim", ...d })),
  ];
}

/**
 * Kasa raporu › Günden güne'nin içe aktarılan ModPOS günleri (docs/KASA-RAPORU.md › Yönetici; docs/ASILPOS.md › ModPOS
 * geçmişini içe aktarma): şubenin [from, to] içinde kasa raporu ve kapanmış föyü OLMAYAN, ModPOS Patron'dan içe
 * aktarılan günleri, ucun gün biçimiyle ve Kasa raporu'nun sırasıyla (loadModposDayInputs, kasaImportedDays: rapor > föy
 * > içe aktarılan; ucun MP5 sırası burada uygulanmaz, Kasa raporu değişmez; aynı gün iki kez gelmez). Yalnız
 * ModPOS günleri: şubenin geçiş günü varsa ondan önceki günler (ucun penceresi gibi; geçiş günü ve sonrası AsilPOS'un).
 * Salt okunur bilgidir: ayın Z toplamına, kasa farkına, rapor girilen güne ve ay rakamına (tillRows) girmez. Her gün
 * ucun günü aynen, artı `kdvVarsayim` (saklanan KDV dökümü yok ya da ciroyu tutmuyorsa satır %10 varsayımını söyler)
 */
export async function loadKasaImportedDays(db: DB, sube: string, from: string, to: string): Promise<KasaImportedDay[]> {
  const switchDay = await loadBranchSwitchDay(sube, db);
  const window = kasaImportWindow(from, to, switchDay);
  if (!window) return [];
  return kasaImportedDays(await loadModposDayInputs(db, sube, window), window);
}

/**
 * Kasa raporu › Günden güne'nin ay seçicisinin başı: şubenin en eski günü (kasa raporu, saklanan föy ya da içe aktarılan
 * ModPOS günü); hiçbiri yoksa null. Hep verilen şubenin satırları
 */
export async function loadKasaFirstDay(db: DB, sube: string): Promise<string | null> {
  const [report, sheet, imported] = await Promise.all([
    db.select({ d: min(s.cashReports.date) }).from(s.cashReports).where(eq(s.cashReports.branchId, sube)),
    db.select({ d: min(s.modposCashSheets.day) }).from(s.modposCashSheets).where(eq(s.modposCashSheets.branchId, sube)),
    db.select({ d: min(s.modposImportDays.date) }).from(s.modposImportDays).where(eq(s.modposImportDays.branchId, sube)),
  ]);
  return [report[0]?.d, sheet[0]?.d, imported[0]?.d].reduce<string | null>((a, d) => (d && (a === null || d < a) ? d : a), null);
}

/** serveModposDays'in günlüğe `durum=500` satırını yazdığı hatalar (route'un catch'i aynı satırı yinelemesin) */
const gunlugeYazilan = new WeakSet<object>();

/**
 * Ucun 500'ünün günlük satırı (route'un catch'i): serveModposDays yazmadıysa (kasa anahtarları okunamadı:
 * posRequestCaller düştü, serveModposDays hiç çağrılmadı) `anahtar=- durum=500`; yazdıysa hiçbir şey. Her istek yine
 * tek satır
 */
export function modposHataGunlugu(url: URL, e: unknown): void {
  if (e !== null && typeof e === "object" && gunlugeYazilan.has(e)) return;
  console.info(modposGunlukSatiri({ anahtar: null, sube: modposSube(url), durum: 500 }));
}

/**
 * Ucun sonucu; yalnız 200'de kasanın son çekimi (`kasa`; yanıttan sonra yazılır: src/server/asilpos/modpos-isaret.ts
 * noteModposKasa). Hata sonucunda alan hiç yok (`{ status, body }` aynen)
 */
export interface ModposDaysResult extends EndpointResult {
  kasa?: { sube: string; gun: number; isaret: string | null };
}

/**
 * İmza ve şube denetimi, sonra okuma: 200 `{ version: 1, now, sube, switchDay, days, urunler, urunlerAylik }`
 * (`now` okumadan sonra), 400 `{ error: "invalid", field: "sube" }`, 401, 409 `{ error: "wrong_branch", sube, expected }`, 503.
 * Her istekte tek günlük satırı (`[asilpos modpos] …`, src/lib/asilpos/modpos-isaret.ts modposGunlukSatiri; okuma
 * düşerse `durum=500`). 200'de işaret içerikten ÖNCE okunur (kayıttaki işaret kasanın aldığından yeni olmasın);
 * okunamazsa null, yanıt yine döner. Yanıtın biçimi işaretten bağımsız: işaret yalnız `kasa`'da
 */
export async function serveModposDays(
  input: { secret: string | null; branchId: string | null; url: URL; timestamp: string | null; signature: string | null; now?: Date },
  load: (sube: string) => Promise<ModposDaysData> = (sube) => loadModposDays(getDb(), sube),
  mark: (sube: string) => Promise<string | null> = (sube) => loadModposIsaret(getDb(), sube),
): Promise<ModposDaysResult> {
  // Beklenen şube anahtarın şubesi (çok şube; imzanın tuttuğu anahtar)
  const check = checkModposDaysRequest({ ...input, now: (input.now ?? new Date()).getTime(), expected: input.branchId });
  // Günlükteki şube yalnız desene uyuyorsa (ham sorgu yazılmaz)
  const log = (durum: number, data?: ModposDaysData) =>
    console.info(
      modposGunlukSatiri({
        anahtar: input.branchId,
        sube: check.ok ? check.sube : modposSube(input.url),
        durum,
        days: data?.days,
        switchDay: data?.switchDay,
        urun: data?.urunler?.rows.length,
      }),
    );
  if (!check.ok) {
    log(check.status);
    return { status: check.status, body: check.body };
  }
  const isaret = await mark(check.sube).catch((e) => {
    console.error("[asilpos modpos] işaret okunamadı:", e instanceof Error ? e.message : e);
    return null;
  });
  let data: ModposDaysData;
  try {
    data = await load(check.sube);
  } catch (e) {
    log(500);
    if (e !== null && typeof e === "object") gunlugeYazilan.add(e);
    throw e;
  }
  log(200, data);
  return {
    status: 200,
    body: { version: ASILPOS_VERSION, now: (input.now ?? new Date()).toISOString(), sube: check.sube, ...data },
    kasa: { sube: check.sube, gun: data.days.length, isaret },
  };
}
