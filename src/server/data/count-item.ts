import "server-only";

import { and, asc, eq, sql } from "drizzle-orm";
import { z } from "zod";

import { staffCountIssue, todayTR } from "@/app/panel/sayim/logic";
import { dilli, hataKaydet, ikiDilde, zMetin, type DilliMetin } from "@/lib/dil/hata";
import { stokHata } from "@/lib/stok-hata-metin";
import { countUnitsFor, currentMonthTR } from "@/lib/calc/engine";
import {
  BASE_UNIT,
  cleanName,
  COUNT_ITEM_NAME_MAX,
  COUNT_ITEM_NAME_MIN,
  COUNT_ITEM_PRICE_MAX,
  countFromMonth,
  countItemNote,
  countItemPriceRow,
  duplicateMessage,
  findDuplicate,
  formulaStartMessage,
  laterCountItem,
  nameKey,
  newCountItemValues,
  startsLikeFormula,
  type CountItemDuplicate,
  type CountItemSource,
} from "@/lib/count-item";
import { dateTR } from "@/lib/format";
import { canSuggest, countGroupName, NO_COUNT_GROUP } from "@/lib/ingredient-lists";
import { listIndex } from "@/lib/named-list";
import { UserError, zMonth, zOptText, zText } from "@/server/actions/util";
import { adminLevel } from "@/lib/roles";
import type { CurrentUser } from "@/server/auth/dal";
import { currentPhysicalBranch } from "@/server/branch-scope";
import { istekDili } from "@/server/dil";
import { getDb, schema as s } from "@/server/db";
import { lockedIngredientLists } from "@/server/ingredient-lists";
import { ledgerBranchIds, lockLedgerForCount, sealedListCheck } from "@/server/stok-defteri-muhurlu";

/**
 * Sayım listesine yeni kalem açmanın tek yeri: Stok sayımı › "Listeye ekle" (src/app/panel/sayim/actions.ts
 * addCountItem) ve reçete önerisindeki "Yeni malzeme" (src/server/actions/recipe-requests.ts addProposalIngredient)
 * aynı şemayla doğrular, aynı işlevi çağırır: personelin ay kuralı (mühürlü stok dönemini kapatan ay dahil), aynı ad denetimi, danışma kilidi, listeye girdiği
 * ay (count_from), Tahmini. Sunucu eylemi değil (dışarıdan çağrılamaz); yetki ve işlem geçmişi eylemlerde.
 */

/** "Paket fiyatı (₺, biliyorsanız)": kuruşa yuvarlanır, sonra 0'dan büyük ve sınırın altında olmalı */
const zPackagePrice = z
  .number({ message: zMetin(stokHata, (m) => m.paketFiyatiniSayiylaYazin) })
  .finite("Paket fiyatını sayıyla yazın")
  .transform((v) => Math.round(v * 100) / 100)
  .pipe(z.number().positive(zMetin(stokHata, (m) => m.paketFiyati0danBuyukOlmali)).max(COUNT_ITEM_PRICE_MAX, zMetin(stokHata, (m) => m.paketFiyatiCokBuyuk)));

/** İki eylemin ortak girdisi */
export const countItemSchema = z.object({
  month: zMonth,
  name: z
    .string({ message: zMetin(stokHata, (m) => m.kaleminAdiniYazin) })
    .transform(cleanName)
    .pipe(
      z
        .string()
        .min(COUNT_ITEM_NAME_MIN, zMetin(stokHata, (m) => m.adEnAzHarfOlmali(COUNT_ITEM_NAME_MIN)))
        .max(COUNT_ITEM_NAME_MAX, zMetin(stokHata, (m) => m.adCokUzun))
        // Ad ve paket Hammaddeler'in CSV'sine olduğu gibi gider: tablo programında formül diye çalışmasın
        .refine((v) => !startsLikeFormula(v), hataKaydet(ikiDilde((dil) => formulaStartMessage(stokHata(dil).ad, dil)))),
    ),
  group: zText("Grup", 80),
  countUnit: z.enum(["KG", "LT", "ADET", "DİLİM"], { message: zMetin(stokHata, (m) => m.sayimBiriminiSecin) }),
  packageDesc: zOptText(160).refine((v) => !v || !startsLikeFormula(v), hataKaydet(ikiDilde((dil) => formulaStartMessage(stokHata(dil).paket, dil)))),
  packageSize: z.number({ message: zMetin(stokHata, (m) => m.paketIceriginiYazin) }).finite(zMetin(stokHata, (m) => m.paketIceriginiYazin)).positive(zMetin(stokHata, (m) => m.paketIcerigi0danBuyukOlmali)).max(1_000_000, zMetin(stokHata, (m) => m.paketIcerigiCokBuyuk)),
  // Eski istemci alanı göndermez: yazılmamış sayılır
  packagePrice: zPackagePrice.nullish().transform((v) => v ?? null),
});

export type CountItemInput = z.output<typeof countItemSchema>;

/** Kalemin malzeme seçiminde gereken alanları (reçete önerisi listesine eklenir; fiyat yok) */
export interface CountItemRef {
  id: number;
  name: string;
  unit: string;
  /** Kategorinin kayıtlardaki değeri */
  category: string;
}

/**
 * Aynı adlı hammadde var (pasif ya da "Sayılmaz" olanlar dahil). Metni sayımdaki gibidir; reçete önerisi aktif olanı
 * "Onu seç" diye sunar.
 */
export class CountItemExists extends UserError {
  constructor(
    message: string | DilliMetin,
    readonly existing: CountItemRef & { active: boolean; kind: CountItemDuplicate["kind"] },
  ) {
    super(message);
  }
}

export interface CreatedCountItem extends CountItemRef {
  /** Sayım grubunun ekrandaki adı (kalem zaten vardıysa onunki) */
  group: string;
  /** Grubun sayım listesindeki değeri (grupsuz kalemde "DİĞER"): form süzgecini buna geçirir */
  groupKey: string;
  /** Kalem zaten vardı, daha sonraki bir aydan itibaren listedeydi; artık `from` ayından itibaren de */
  existed: boolean;
  /** Listeye girdiği ay */
  from: string;
  /** Yazılan paket fiyatı (kalem yeni açıldıysa); yoksa null */
  packagePrice: number | null;
  /**
   * O ayın "Listede olmayanlar"ında aynı adlı ek kalem (sayım listesine de girince stok iki kez sayılır): form uyarır,
   * kişi miktarı listedeki satıra yazıp ek kalemi kaldırır. Yoksa null
   */
  extraTwin?: { name: string; qty: number; unit: string } | null;
  /**
   * Yönetici, herhangi bir şubede mühürlü bir stok dönemini kapatan aya ekledi (izinli; ST1-6 dilim 6-3a, açık soru 1): form
   * gösterir. Yoksa null
   */
  sealedNote?: string | null;
}

/**
 * Kalemi hemen hammadde olarak açar, onay beklemez; gösterilen aydan itibaren her ay sayım listesinde çıkar (count_from:
 * sayımı bitmiş eski aylar "kalem kaldı" demesin). Paket fiyatı yazıldıysa o, yazılmadıysa 0 (zilde "Fiyatı girilmemiş
 * N hammadde"); iki durumda da "Tahmini", yönetici Hammaddeler'den doğrular. Yazılan fiyat aynı işlemde fiyat geçmişinin
 * başlangıcı olur (countItemPriceRow): kapanmış ay o fiyatla değerlenir, sonraki zam onu değiştirmez; zam uyarısı bu
 * satırı taban saymaz (personelin tahmini taban olsaydı ilk fatura zam ya da indirim gibi görünürdü). Kalem Tahmini
 * iken Hammaddeler'deki düzeltme bu satırın yerine geçer (src/server/data/ingredient-prices.ts). Fiyatsız kalem
 * satır yazmaz. Personel yalnız sayımını değiştirebildiği ayda ekler. Aynı ad
 * (Türkçe büyük/küçük harf ve boşluk farkı gözetmeden; pasif ya da "Sayılmaz" olanlar dahil) varsa eklenmez
 * (CountItemExists); kalem listede ama daha sonraki bir aydan itibaren çıkıyorsa gösterilen aydan itibaren de listeye
 * alınır.
 */
export async function createCountItem(me: CurrentUser, data: CountItemInput, source: CountItemSource = "sayim"): Promise<CreatedCountItem> {
  const m = data.month;
  const dil = await istekDili();
  // yönetici-kapsamı: sube yalnız metin ve ay kuralının düzeyi; şube formCountBranch'ten
  if (staffCountIssue(adminLevel(me.role), m, undefined, "tr")) throw new UserError(ikiDilde((dil) => staffCountIssue(adminLevel(me.role), m, undefined, dil)!));
  // Sayım sayfasının şubesi (mühür denetimi ve aynı adlı ek kalem uyarısı)
  const sube = (await currentPhysicalBranch()).id;
  const unit = BASE_UNIT[data.countUnit];
  if (!countUnitsFor(unit).includes(data.countUnit)) throw new UserError(dilli(stokHata, (m) => m.sayimBiriminiSecin));
  const from = countFromMonth(m, currentMonthTR());
  const created = await getDb().transaction(async (tx): Promise<CreatedCountItem> => {
    // Kategori ve grup listesinin kilidi işlemin ilk işi (src/server/ingredient-lists.ts): seçilen grup yazılana dek silinemez
    const lists = await lockedIngredientLists(tx);
    // Aynı adı iki kişi aynı anda eklemesin (büyük/küçük harf farkı ad sütununun benzersiz dizininden kaçar)
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('sayim-listeye-ekle'))`);
    // Sayım listesi şubelerde ortak: kalem defteri açılmış her şubenin o ayki sayımına girer. Bütün bu şubelerin defter
    // kilidi, paylaşımlı (sayım kaydıyla aynı; mühür açık eklemeyi bekler, ekleme süren mührü en çok birkaç saniye bekler)
    await lockLedgerForCount(tx, await ledgerBranchIds(tx));
    // Ay HERHANGİ bir şubenin mühürlü dönemini kapatıyorsa personel eklemez (açık soru 1, karar b; kendi şubesi mühürlüyse
    // bugünkü ileti), yönetici ekler ve uyarı görür. Yalnız gerçekten yazan dallarda (yeni kalem, kalemi o aya öne çekmek):
    // listede zaten olan adı yazan "zaten sayım listesinde" iletisini görür, "Listede olmayanlar'a yazın" değil (çift sayım).
    // Denetim kilidin içinde: arada yazılan mühür burada görülür. Çekirdekte: Listeye ekle (şube kapsamıyla) ve reçete
    // önerisinin Yeni malzemesi aynı denetimden geçer
    const checkSealed = async () => {
      const sealed = await sealedListCheck(tx, me.role, m, sube, dil);
      if (sealed.issue) throw new UserError(sealed.issue);
      return sealed.note;
    };
    const ingredients = await tx
      .select({
        id: s.ingredients.id,
        name: s.ingredients.name,
        unit: s.ingredients.unit,
        category: s.ingredients.category,
        vatRate: s.ingredients.vatRate,
        active: s.ingredients.active,
        countUnit: s.ingredients.countUnit,
        countGroup: s.ingredients.countGroup,
        countFrom: s.ingredients.countFrom,
        sortOrder: s.ingredients.sortOrder,
      })
      .from(s.ingredients)
      .orderBy(asc(s.ingredients.sortOrder), asc(s.ingredients.id));
    const rows = ingredients.map((r) => ({ ...r, categoryOpen: canSuggest(lists.categories, r.category) }));
    const later = laterCountItem(data.name, rows, from);
    if (later) {
      const sealed = await checkSealed();
      await tx.update(s.ingredients).set({ countFrom: from }).where(eq(s.ingredients.id, later.id));
      return { id: later.id, name: later.name, unit: later.unit, category: later.category, group: countGroupName(lists.groups, later.countGroup, dil), groupKey: later.countGroup ?? NO_COUNT_GROUP, existed: true, from, packagePrice: null, sealedNote: sealed };
    }
    const dup = findDuplicate(data.name, rows);
    if (dup) {
      // Adlar benzersiz (ad sütununun dizini): eşleşen kayıt tektir
      const row = rows.find((r) => r.name === dup.name);
      // yönetici-kapsamı: sube yalnız metin ve ay kuralının düzeyi; şube formCountBranch'ten
      throw new CountItemExists(ikiDilde((dil) => duplicateMessage(dup, adminLevel(me.role), dil)), {
        id: row?.id ?? 0,
        name: dup.name,
        unit: row?.unit ?? "",
        category: row?.category ?? "",
        active: row?.active ?? false,
        kind: dup.kind,
      });
    }
    // Yeni kalem yazımdır: mühür denetimi grup denetiminden önce (mühürlü ay bayat sayfadan önce söylenir)
    const sealed = await checkSealed();
    // Grup Ayarlar'daki listede ve aktif olmalı; listede olmayan eski değer, hammaddesi varken bugünkü gibi geçer
    if (!(listIndex(lists.groups).get(data.group)?.active ?? rows.some((r) => r.countGroup === data.group))) throw new UserError(dilli(stokHata, (m) => m.buSayimGrubuBulunamadiSayfayi));
    // yönetici-kapsamı: sube yalnız metin ve ay kuralının düzeyi; şube formCountBranch'ten
    const note = countItemNote(me.name, dateTR(todayTR()), { pricedBy: data.packagePrice !== null ? adminLevel(me.role) : null, source });
    // Personelin yazdığı fiş fiyatı KDV dahil: hammaddeye KDV hariç yazılır (netPackagePrice)
    // yönetici-kapsamı: sube yalnız metin ve ay kuralının düzeyi; şube formCountBranch'ten
    const values = newCountItemValues(data, rows, from, note, { priceIncludesVat: me.role !== "admin" });
    const [row] = await tx
      .insert(s.ingredients)
      .values(values)
      .returning({ id: s.ingredients.id, name: s.ingredients.name, unit: s.ingredients.unit, category: s.ingredients.category });
    // Başlangıç satırı hammaddeye yazılan (KDV hariç) fiyatla
    const start = countItemPriceRow(row.id, values, me.name);
    if (start) await tx.insert(s.ingredientPrices).values(start);
    return { ...row, group: countGroupName(lists.groups, data.group, dil), groupKey: data.group, existed: false, from, packagePrice: data.packagePrice !== null ? values.packagePrice : null, sealedNote: sealed };
  });
  // Aynı ayda aynı adlı ek kalem var mı (yalnız ad: birim farklı yazılmış olabilir). Ek kalemler şube başına: sayım
  // sayfasının şubesinin listesine bakılır, öbür şubenin kalemi bu sayımda iki kez sayılmaz (21 Kasım denetimi #19/#24)
  const extras = await getDb()
    .select({ name: s.stockExtras.name, qty: s.stockExtras.qty, unit: s.stockExtras.unit })
    .from(s.stockExtras)
    .where(and(eq(s.stockExtras.month, m), eq(s.stockExtras.branchId, sube)));
  const twin = extras.find((e) => nameKey(e.name) === nameKey(created.name)) ?? null;
  return { ...created, extraTwin: twin };
}
