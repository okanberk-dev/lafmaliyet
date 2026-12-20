import "server-only";

import { and, eq, isNotNull, sql } from "drizzle-orm";

import { urunBaglanir } from "@/lib/ad-esleme";
import { createPosMappingIndex } from "@/lib/calc/pos-paste";
import { GUN_KILIDI_ONEKI } from "@/lib/asilpos/eski-adlar";
import {
  buildSaleItemIndex,
  GUN_KABUL_PARA_BIRIMLERI,
  isParaBirimi,
  linePerakendeId,
  lineSaleItemId,
  parsePosDay,
  perakendePosLine,
  posDayCurrency,
  posDayTutarlari,
  POS_DAY_MAX_BYTES,
  resolvePosLine,
  siteSlotKey,
  yabanciPosLine,
  type PosDayPush,
} from "@/lib/asilpos/day";
import { ASILPOS_AUTO_BY } from "@/lib/asilpos/gun-sonu";
import { KESIR_NEDENI } from "@/lib/asilpos/status";
import { checkAsilposRequest } from "@/lib/asilpos/request";
import { paraBicimi } from "@/lib/format";
import { kesirAsar } from "@/lib/para";
import { longDateTR } from "@/lib/reminders";
import { isAsilposDay } from "@/lib/asilpos/switch";
import { isTuruOf, VARSAYILAN_PARA_BIRIMI } from "@/lib/sube-tipi";
import { onAsilposDaySaved } from "@/server/closed-days";
import { schema as s, type DB } from "@/server/db";
import { PARA_BIRIMI_DEGISTI } from "@/server/para";
import { subeKatalogKimlikleri } from "@/server/perakende/gun-satiri";
import { UserError } from "@/server/user-error";

import { switchDayOf } from "./branch";
import { dropAsilposCardExpenses, syncAsilposCardExpenses } from "./card-expenses";
import { detachAsilposCashOuts, syncAsilposCashOuts } from "./cash-moves";

/**
 * AsilPOS'un gün sonunun alınması (docs/ASILPOS.md): `POST /api/pos/gun`'un çekirdeği. Uç yalnız isteği okuyup buraya
 * verir; denetim sırası anahtar (503), boyut (413), imza (401), gövde (400), şube (409 wrong_branch), para birimi (503
 * currency_not_ready, 409 currency_mismatch), sonra yazım (o güne başka bir Z ile yazılmış özet varsa 409, hiçbir şey
 * yazılmaz). Veritabanını parametre alır
 * (tests/asilpos-db.test.ts doğrudan çalıştırır).
 */

/**
 * İsteği yapan kasa (çok şube): imzanın tuttuğu anahtarın şubesi ve o anahtar; anahtar yoksa uçların hepsi 503, imza hiçbir
 * kasanınkiyle tutmazsa 401 (src/server/asilpos/branch.ts resolvePosCaller)
 */
export { posKeysConfigured, posRequestCaller, type PosCaller } from "./branch";

export interface EndpointResult {
  status: number;
  body: Record<string, unknown>;
  /** Yanıtın ek başlıkları (503 currency_not_ready: Retry-After); uç yanıta ekler */
  headers?: Record<string, string>;
  /**
   * Retin yalnız durum kaydına giden ayrıntısı (P12 artığı; kasaya gitmez, gövde sözleşmesi aynı): kesirsiz para biriminde
   * küsurat `{ reason: KESIR_NEDENI, expected }` (Ayarlar › AsilPOS kartı ve zil küsuratı söyler; src/server/asilpos/status.ts)
   */
  kayit?: { reason: string; expected: string };
}

/**
 * 503 `currency_not_ready`'nin Retry-After'ı (saniye). Kasa (AsilPOS deposu server/sync/lafmaliyet.ts) 503'ü geçici sayar,
 * üstel beklemesiyle yeniden dener; başlık beklemeye taban olur
 */
export const CURRENCY_RETRY_AFTER_S = 3600;

/**
 * Para birimi denetimi (KP-8; docs/ASILPOS.md › Para birimi): şubenin para birimi (branches.currency) okunur, hiçbir şey
 * yazılmaz. Önce kabul kapısı: şubenin para birimi GUN_KABUL_PARA_BIRIMLERI'nde değilse ya da yükün para birimi panelin
 * tanımadığı bir kodsa 503 `{ error: "currency_not_ready", currency }` (`currency`: hazır olmayan birim, tanınmayan kod ya
 * da şubeninki) ve Retry-After. 503: kasa onu kendiliğinden yeniden dener; panel hazır olunca gün kendiliğinden gider. 409
 * `currency_mismatch`'i kasa park etmez, alarm çıkarmaz: günde bir ve şube profili gelince yeniden gönderir. 400'ü kalıcı
 * ret sayar (günü park eder, patrona alarm). Kapı önce: kapalı kapıda uyuşmazlık da 503 alır. Kapı açıkken yükün para
 * birimi (alan yoksa TRY) şubeninkinden başkaysa 409 `{ error: "currency_mismatch", currency, expected }`. Türkiye'nin
 * kasası alanı göndermez: TRY şubesinde TRY sayılır, denetim geçer; P12'den beri kapı açık olan yabancı para birimli şubeye
 * alansız yük 409 alır (eskiden 503). Son olarak kesirsiz para biriminde (KES) tutarlar tam sayı olmalı (posDayTutarlari,
 * kesirAsar): küsuratlı tutar sessizce yuvarlanmaz, 400 `{ error: "invalid", field }` (ilk alanın yolu; hepsi günlüğe, değer
 * yazılmaz). Türk lirasında bu denetim hiçbir şey reddetmez
 */
async function currencyRejection(db: DB, branchId: string, day: PosDayPush): Promise<EndpointResult | null> {
  const sent = posDayCurrency(day);
  const [row] = await db.select({ currency: s.branches.currency }).from(s.branches).where(eq(s.branches.id, branchId)).limit(1);
  const expected = row?.currency ?? VARSAYILAN_PARA_BIRIMI;
  const kabul = (GUN_KABUL_PARA_BIRIMLERI as readonly string[]).includes(expected);
  const notReady = !isParaBirimi(sent) ? sent : !kabul ? expected : null;
  if (notReady !== null) return { status: 503, body: { error: "currency_not_ready", currency: notReady }, headers: { "Retry-After": String(CURRENCY_RETRY_AFTER_S) } };
  if (sent !== expected) return { status: 409, body: { error: "currency_mismatch", currency: sent, expected } };
  const para = paraBicimi(expected);
  const kesirli = posDayTutarlari(day).filter(([, v]) => kesirAsar(v, para)).map(([yol]) => yol);
  if (kesirli.length) {
    console.warn("[asilpos] kesirsiz para biriminde küsuratlı tutar, gün yazılmadı:", day.date, expected, kesirli.slice(0, 20).join(", "));
    return { status: 400, body: { error: "invalid", field: kesirli[0] }, kayit: { reason: KESIR_NEDENI, expected } };
  }
  return null;
}

/** 200 yanıtında en çok bu kadar eşleşmeyen POS adı (AsilPOS bağlantı ekranında gösterir) */
export const UNMATCHED_MAX = 50;

/**
 * Yazımın sonucu: yazıldı (satır sayısı, ürüne, hizmete ya da perakende ürününe bağlanan satır sayısı, bağlanamayan POS adları:
 * çok satılan önce, en çok UNMATCHED_MAX) ya da o güne başka bir Z ile yazılmış özet var (`zNo` kayıtlı olanınki; hiçbir
 * şey yazılmadı)
 */
export type StorePosDayResult = { ok: true; lines: number; matched: number; unmatched: string[] } | { ok: false; zNo: number };

/**
 * Bir iş gününü yazar, idempotent: günün danışma kilidi altında özet (pos_day_reports) yenilenir, günün satırları
 * silinip yenisi yazılır; hepsi tek işlem. Aynı gün aynı Z no ile yeniden gelirse (düzeltme) öncekinin yerine geçer, aynı
 * anda iki gönderim sırayla yazılır. O güne başka bir Z no ile yazılmış özet varsa hiçbir şey yazılmaz (`ok: false`):
 * önceki Z'yi ve günün satırlarını sessizce silmek yerine uç 409 döner. Ürün (resolvePosLine): AsilPOS'un hizmet işareti,
 * sonra panelin satış kalemi ve boyu (POS-KİMLİK; kimlik satırla `sale_item_id` olarak saklanır), sonra sitenin kalemi ve
 * boyu, yoksa POS eşleştirmesi; para birimi ana para birimi olmayan şubede hiçbiri (P7: satır ürünsüz, yalnız kasanın hizmet
 * işareti). Mağaza satırı perakende kimliği taşıyorsa (KP-20b) bu adımların hiçbiri çalışmaz: kimlik satırla saklanır
 * (`perakende_kimligi`, kabul de edilse reddedilse de); şubenin kendi kataloğundaysa satır o perakende ürününe bağlanır
 * (`perakende_urun_id`), değilse ürünsüz kalır ve günlüğe yazılır; kafe şubesinde katalog okunmaz. Gün AsilPOS günüyse ve
 * satış varsa o günün kapalı işareti kalkar (onAsilposDaySaved).
 * Sayılan AsilPOS gününde kasa hareketleri "Kasadan çıkanlar"a satır satır yazılır (Faz 3; cash-moves.ts), aynı işlemde;
 * sayılmayan günde o günün AsilPOS satırları AsilPOS'tan ayrılır (detachAsilposCashOuts "drop"). `branchId`: kasanın şubesi
 * (imzanın tuttuğu anahtarın şubesi; çok şube). Gün her şubeye saklanır, yalnız şubenin kasası AsilPOS ve gün şubenin
 * geçiş gününden önce değilse sayılır (src/lib/pos/tills.ts)
 */
export async function storePosDay(db: DB, day: PosDayPush, now: Date, branchId: string, opts: { iadelerOkunamadi?: string } = {}): Promise<StorePosDayResult> {
  return db.transaction(async (tx) => {
    // Kilit ve Z denetimi (gün, şube) başına: başka şubenin aynı günkü kaydı (ör. Tuzla'daki eski deneme günü) bu şubenin
    // gün sonunu engellemez
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`${GUN_KILIDI_ONEKI}${branchId}:${day.date}`}))`);
    // K-05: şube satırı işlem sonuna dek paylaşımlı kilitlenir, para birimi kilitli satırdan okunur (paraKaydiKilidi'nin
    // kuralı, src/server/para.ts). Aşağıdaki P7'nin şube okumasıyla tek sorgu: kafe gününün sorgu sayısı artmaz. Şube bu arada
    // başka para birimine geçtiyse gün yazılmaz (uç 409 döner)
    const [sube] = await tx.select({ currency: s.branches.currency }).from(s.branches).where(eq(s.branches.id, branchId)).limit(1).for("key share");
    if (sube && sube.currency !== posDayCurrency(day)) throw new UserError(PARA_BIRIMI_DEGISTI);
    const [stored] = await tx
      .select({ z: s.posDayReports.z, receivedAt: s.posDayReports.receivedAt })
      .from(s.posDayReports)
      .where(and(eq(s.posDayReports.date, day.date), eq(s.posDayReports.branchId, branchId)))
      .limit(1);
    if (stored && stored.z.zNo !== day.z.zNo) return { ok: false, zNo: stored.z.zNo };
    // P7 (src/lib/ad-esleme.ts): para birimi ana para birimi olmayan şubenin satırı Türkiye ürünlerine bağlanmaz (kalem,
    // site ve ad adımı hiç çalışmaz; ürün tabloları ve ad hafızası okunmaz); kasanın hizmet işareti korunur
    const baglanir = urunBaglanir(sube);
    const linked = baglanir
      ? await tx
          .select({ id: s.products.id, siteMenuId: s.products.siteMenuId, slot: s.products.siteMenuSlot })
          .from(s.products)
          .where(isNotNull(s.products.siteMenuId))
      : [];
    const mappings = baglanir ? await tx.select().from(s.posMappings) : [];
    const bySite = new Map<string, number>();
    for (const p of linked) if (p.siteMenuId && p.slot) bySite.set(siteSlotKey(p.siteMenuId, p.slot), p.id);
    const index = createPosMappingIndex(mappings);
    // POS-KİMLİK: satırın panel satış kalemi (kasa gönderirse) ilk adım; yalnız satış kalemi gelen gün okunur
    const bySaleItem = baglanir && day.lines.some((l) => lineSaleItemId(l)) ? buildSaleItemIndex(
          await tx
            .select({ id: s.products.id, name: s.products.name, size: s.products.size, siteMenuId: s.products.siteMenuId, siteMenuSlot: s.products.siteMenuSlot, saleItemId: s.products.saleItemId })
            .from(s.products)
            .where(isNotNull(s.products.saleItemId)),
        ) : undefined;
    // KP-20b: mağaza satırının perakende kimliği (kasa yalnız panelden gelen mağaza ürününün satırında yazar). Kimlikli satır
    // gelince şubenin iş türü okunur; perakende şubesinde kimlikler şubenin KENDİ kataloğunda aranır (gun-satiri.ts), kafe
    // şubesinde katalog hiç okunmaz. Kimliksiz gün (kafe) burada hiçbir şey okumaz: sorguları bugünkü gibi
    const perakendeIds = [...new Set(day.lines.map(linePerakendeId).filter((id): id is number => id !== null))];
    let katalog: ReadonlySet<number> = new Set();
    let perakendeSube = false;
    if (perakendeIds.length) {
      const [tur] = await tx.select({ businessType: s.branches.businessType }).from(s.branches).where(eq(s.branches.id, branchId)).limit(1);
      perakendeSube = !!tur && isTuruOf(tur.businessType) === "perakende";
      if (perakendeSube) katalog = await subeKatalogKimlikleri(tx, branchId, perakendeIds);
    }
    const reddedilen: string[] = [];
    // Sitenin kalemi ve boyu satırla saklanır: ürün sonradan siteye bağlanınca satır yeniden gönderim olmadan bulunur
    // (src/server/asilpos/rematch.ts; yabancı şubenin ve kataloğa bağlı mağaza satırı orada da bağlanmaz)
    const rows = day.lines.map((l, i) => {
      // Kimlikli satır kafe adımlarına (kalem, site, ad) hiç düşmez: bulunursa perakende ürününe, bulunmazsa ürünsüz
      const p = perakendePosLine(l, katalog);
      if (p && p.via !== "perakende") reddedilen.push(`lines.${i}.perakendeId`);
      const m = p ?? (baglanir ? resolvePosLine(l, bySite, (n) => index.get(n), bySaleItem) : yabanciPosLine(l));
      return {
        date: day.date,
        posName: l.posName,
        productId: m.productId,
        siteMenuId: l.siteMenuId,
        slot: l.slot,
        // POS-KİMLİK: Satışlar'daki eşleştirme kalemle gelen satırı başka ürüne bağlayamaz (refuseUnstableMatch)
        saleItemId: lineSaleItemId(l),
        qty: l.qty,
        revenue: l.revenue,
        // Faz 2: indirimden önceki liste değeri ve ek işareti (eski AsilPOS göndermez: brüt boş, ek değil)
        gross: l.gross ?? null,
        isAddon: l.isAddon ?? false,
        // Şube fiyatı: dondurulan liste fiyatları (eski AsilPOS göndermez: null, durum "Bilinmiyor")
        listPrices: l.listPrices ?? null,
        isService: m.isService,
        // AsilPOS'un hizmet işareti ayrıca: Satışlar'daki eşleştirme bu satırı ürüne bağlayamaz (sonraki gün sonu geri alırdı)
        asilposService: l.isService,
        // KP-20b: kasanın gönderdiği kimlik, kabul de edilse reddedilse de (iş türü ne olursa olsun); doluyken productId boş
        // ve satır panelin ürününe hiçbir yoldan bağlanmaz (sonradan bağlama, Satışlar, okuma anı bu sütuna bakar). Kataloğa
        // bağlandıysa perakende ürünü ayrıca; kafe satırında ikisi de boş
        perakendeKimligi: linePerakendeId(l),
        perakendeUrunId: m.perakendeUrunId ?? null,
        createdAt: now,
        branchId,
      };
    });
    // Reddedilen kimlik: satır ürünsüz yazıldı (kimliği saklandı), sessiz kalmaz. Neden ayrı söylenir: perakende şubesinde
    // kimlik şubenin kataloğunda yok (başka şubenin ya da olmayan ürün), perakende olmayan şubede (katalog okunmadı) her kimlik.
    // Günlüğe gün, şube ve satırın yolu yazılır, kimliğin değeri değil
    if (reddedilen.length) {
      const neden = perakendeSube ? "perakende kimliği şubenin kataloğunda yok" : "perakende kimliği yok sayıldı, şube perakende değil";
      console.warn(`[asilpos] ${neden}; satır ürünsüz yazıldı:`, day.date, branchId, reddedilen.slice(0, 20).join(", "));
    }
    // Pavo karşılaştırması (bankPos): alanı taşımayan gönderim (eski AsilPOS ya da Pavo sonucundan önceki düzeltme)
    // kayıtlı karşılaştırmayı silmez; alan geldiyse (null da) yerine geçer. Düzeltme de öyle: AsilPOS onu yalnız
    // düzeltmeden sonraki ilk gövdeyle yollar, sonraki gönderim (Pavo sonucu) silmez. Faz 2'nin gün verisi (yazarkasadan
    // geçmeyen, iadeler, iptaller, sıra) günün kendisidir: gelmediyse (eski AsilPOS) boşalır
    const report = {
      z: day.z,
      payments: day.payments,
      ikram: day.ikram,
      offDevice: day.offDevice ?? null,
      refunds: day.refunds ?? null,
      iptal: day.iptal ?? null,
      cashMoves: day.cashMoves ?? null,
      // Şirket kartı harcamaları (AsilPOS 0.35.0): gün görünümü ve e-posta için (yazılamayan da görünsün). Kasa alanı yalnız
      // kart harcaması varken yollar: gelmediyse boşalır (Aylık harcamalar'daki kayıtlara bu dokunmaz; card-expenses.ts)
      companyCardExpenses: day.companyCardExpenses ?? null,
      // Gün sonu tam (24 Kasım 2026): yazarkasanın cihaz belgeleri, tahsilatlar, vardiya sayımları, indirim satırları
      // (günün kendisi: gelmediyse boşalır, eski AsilPOS)
      okc: day.okc ?? null,
      collections: day.collections ?? null,
      shiftCounts: day.shiftCounts ?? null,
      discountLines: day.discountLines ?? null,
      revision: day.revision ?? null,
      // Önceki gün iadeleri (KP-17a; mağaza kasası): günün kendisi, gelmediyse (kafe, iadesiz gün) boşalır. Gönderilip
      // okunamadıysa (parsePosDay iadelerOkunamadi) bloğun yerine işaret: nakit iadenin düşülmediği sessiz kalmaz
      iadeler: day.iadeler ?? (opts.iadelerOkunamadi !== undefined ? { okunamadi: opts.iadelerOkunamadi } : null),
      // Gönderen yeni adla saklanır, kasa hangi adı gönderirse göndersin (L12 aşama 1; eski satırlarda eski ad durur).
      // Bu sütunu okuyan yok: rakamlar gövdenin öbür alanlarından, tel adı sonucu değiştirmez
      source: "asilpos",
      receivedAt: now,
      ...(day.bankPos !== undefined ? { bankPos: day.bankPos } : {}),
      ...(day.correction !== undefined ? { correction: day.correction } : {}),
      // Çalışanların personel kimlikleri (LM-4b): bankPos gibi, alanı taşımayan gönderim kayıtlı listeyi silmez
      ...(day.workedStaffRefs !== undefined ? { workedStaff: day.workedStaffRefs } : {}),
    };
    // Çakışma hedefi (gün, şube) olmalı: şema 0056'dan sonra tek başına `date` benzersiz DEĞİL ve Postgres
    // "no unique or exclusion constraint matching" diye düşer.
    await tx
      .insert(s.posDayReports)
      .values({ date: day.date, branchId, ...report })
      .onConflictDoUpdate({ target: [s.posDayReports.date, s.posDayReports.branchId], set: report });
    await tx
      .delete(s.posDailySales)
      .where(and(eq(s.posDailySales.date, day.date), eq(s.posDailySales.branchId, branchId)));
    if (rows.length) await tx.insert(s.posDailySales).values(rows);
    // Okunamayan önceki gün iadeleri işlem geçmişine (neden; tutar yok): gün yazıldı, nakit iade düşülmedi
    if (opts.iadelerOkunamadi !== undefined) {
      await tx.insert(s.activityLog).values({
        userName: ASILPOS_AUTO_BY,
        userId: null,
        action: "Önceki gün iadeleri okunamadı (AsilPOS)",
        detail: `${longDateTR(day.date)}: blok tutmadı (neden: ${opts.iadelerOkunamadi}), gün yazıldı; nakit iade olması gerekenden düşülmedi`,
        branchId,
      });
    }
    // Sürüm geçmişi: kabul edilen her gövde, okunmuş hâliyle (yalnız eklenir; docs/ASILPOS.md › Sürüm geçmişi)
    await tx.insert(s.posDayRevisions).values({ date: day.date, branchId, revision: day.revision ?? null, zNo: day.z.zNo, correction: day.correction ?? null, body: day, receivedAt: now });
    // Satışlı AsilPOS günü kafenin açık olduğunun kanıtı (E-36): yalnız geçiş gününden sonraki günde, kasa raporunun
    // gelişi gibi o günün kapalı işaretini ve bekleyen "Kafe kapalıydı" bildirimini kaldırır; deneme günü dokunmaz.
    // Aynı günün satışlı gün sonu daha önce geldiyse (düzeltme) o andan sonra konan işaret yöneticinin kanıtı görerek
    // verdiği karardır: yeniden gönderim onu kaldırmaz
    const soldSince = stored && (stored.z.receipts > 0 || stored.z.zTotal > 0) ? stored.receivedAt : null;
    await onAsilposDaySaved(tx, day.date, day.z, now, soldSince, branchId);
    // Kasa hareketleri satır satır "Kasadan çıkanlar"a (Faz 3; cash-moves.ts): yalnız sayılan AsilPOS gününde ve gövde
    // listeyi taşıyorsa (eski AsilPOS ya da okunamayan liste satırlara dokunmaz). Deneme günü (geçişten önce) yazmaz; gün
    // sayılan iken yazılmış satırları varsa (geçiş günü sonradan sonraya alındı) onları AsilPOS'tan ayırır: AsilPOS'un
    // açtığı satır kalkar, sahiplenilen elle satır ve tedarikçi ödemesine bağlı satır kalır (inceleme LM-3)
    // Şirket kartıyla ödenen harcamalar (AsilPOS 0.35.0) kasadan çıkmaz: Kasadan çıkanlar'a değil, Aylık harcamalar'a
    // "Kart" ödemesiyle (card-expenses.ts); alan yoksa (kart harcaması yok ya da eski AsilPOS) kayıtlara dokunulmaz
    if (isAsilposDay(day.date, await switchDayOf(branchId, tx))) {
      if (day.cashMoves !== undefined) await syncAsilposCashOuts(tx, day.date, day.cashMoves, branchId);
      if (day.companyCardExpenses !== undefined) await syncAsilposCardExpenses(tx, day.date, day.companyCardExpenses, branchId);
    } else {
      await detachAsilposCashOuts(tx, day.date, "drop", { branchId });
      await dropAsilposCardExpenses(tx, day.date, { branchId });
    }
    // Kataloğa bağlı mağaza satırı (KP-20b) eşleşmiş sayılır: kasa onu "panelde eşleşmeyen" listesinde göstermez
    const bagli = (r: (typeof rows)[number]) => r.productId !== null || r.isService || r.perakendeUrunId !== null;
    const unmatched = rows
      .filter((r) => !bagli(r))
      .sort((a, b) => b.qty - a.qty || a.posName.localeCompare(b.posName, "tr"))
      .slice(0, UNMATCHED_MAX)
      .map((r) => r.posName);
    return { ok: true, lines: rows.length, matched: rows.filter(bagli).length, unmatched };
  });
}

/**
 * `POST /api/pos/gun`: imzalı gövdeyi denetler ve yazar. Yanıtlar: 200 `{ ok, date, lines, matched, unmatched }`
 * (`matched`: ürüne, hizmete ya da şubenin perakende kataloğundaki ürüne bağlanan satır; `unmatched`: bağlanamayan POS
 * adları, en çok 50), 400
 * `{ error: "invalid", field }` (ilk sorunlu alanın yolu), 401 `{ error: "unauthorized" }`, 409
 * `{ error: "wrong_branch", sube, expected }`, 409 `{ error: "currency_mismatch", currency, expected }` (yükün para birimi
 * şubeninki değil), 409 `{ error: "z_conflict", date, zNo }` (o güne başka bir Z ile yazılmış özet var; `zNo` kayıtlı
 * olanınki, hiçbir şey yazılmadı), 413 `{ error: "too_large" }`, 503 `{ error: "not_configured" }`, 503
 * `{ error: "currency_not_ready", currency }` (Retry-After: 3600; panel o para birimini henüz kabul etmiyor, kasa yeniden
 * dener). Retlerde hiçbir şey yazılmaz. Veritabanı hatası fırlar (uç 500 döner, AsilPOS yeniden dener).
 */
export async function receivePosDay(
  db: DB,
  input: { secret: string | null; branchId: string | null; url: URL; body: string; timestamp: string | null; signature: string | null },
  now: Date = new Date(),
): Promise<EndpointResult> {
  const check = checkAsilposRequest({ ...input, method: "POST", maxBytes: POS_DAY_MAX_BYTES, now: now.getTime() });
  if (!check.ok) return { status: check.status, body: { error: check.error } };
  const parsed = parsePosDay(input.body, now);
  if (!parsed.ok) return { status: 400, body: { error: "invalid", field: parsed.field } };
  // Beklenen şube anahtarın şubesidir (çok şube): kasa başka şubeye ayarlıysa gün yazılmaz, kasa ayarını düzeltene kadar
  // bekler. Şube göndermeyen eski kasanın günü anahtarın şubesine yazılır
  const expected = input.branchId;
  if (expected === null) return { status: 401, body: { error: "unauthorized" } };
  if (parsed.data.sube && parsed.data.sube !== expected) return { status: 409, body: { error: "wrong_branch", sube: parsed.data.sube, expected } };
  // Para birimi (KP-8): şubeden sonra; kapı kapalıysa ya da birim tanınmıyorsa 503, uyuşmuyorsa 409, kesirsiz para biriminde
  // küsuratlı tutar 400. Hiçbir şey yazılmaz
  const para = await currencyRejection(db, expected, parsed.data);
  if (para) return para;
  let r: StorePosDayResult;
  try {
    r = await storePosDay(db, parsed.data, now, expected, parsed.iadelerOkunamadi !== undefined ? { iadelerOkunamadi: parsed.iadelerOkunamadi } : {});
  } catch (e) {
    // Denetimden sonra, yazımdan önce şubenin para birimi değişti (K-05): hiçbir şey yazılmadı, kasa denetimin yanıtını alır
    const ret = e instanceof UserError && e.message === PARA_BIRIMI_DEGISTI ? await currencyRejection(db, expected, parsed.data) : null;
    if (!ret) throw e;
    return ret;
  }
  if (!r.ok) return { status: 409, body: { error: "z_conflict", date: parsed.data.date, zNo: r.zNo } };
  return { status: 200, body: { ok: true, date: parsed.data.date, lines: r.lines, matched: r.matched, unmatched: r.unmatched } };
}
