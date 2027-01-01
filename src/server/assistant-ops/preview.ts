import "server-only";

import { and, asc, desc, eq, gt, inArray, isNotNull, max } from "drizzle-orm";
import { z } from "zod";

import { creditRoom, dueOf, invoiceLabel } from "@/lib/cari/account";
import { linkTolerance } from "@/lib/cari/match";
import { CARI_METHODS, EPS, isPartiallyPaid, openBalance, paidViaOf, round2, type BalanceInvoice, type CariMethod } from "@/lib/cari/balance";
import { countFactor, countUnitsFor, createModel, currentMonthTR, inRange, priceEconomics, priceProduct, shiftMonth } from "@/lib/calc/engine";
import { personelKalemi } from "@/lib/calc/gider-artisi";
import { COMMISSION_CATEGORY, groupVatRate, PACKAGING_CATEGORY, PACKAGING_COUNT_GROUP } from "@/lib/constants";
import { businessDate } from "@/lib/cash-report";
import { INVOICE_SHARED, invoiceBranchOptions } from "@/lib/invoice-branch";
import { ALL_BRANCHES, anaParaSubesi, kapsamIcerir, toplamaSubeleri, type BranchRow, type BranchScope } from "@/lib/branches";
import { isAsilposDay } from "@/lib/asilpos/switch";
import { bicim } from "@/lib/dil/bicim";
import { birimAdi } from "@/lib/dil/birim";
import { cozHata } from "@/lib/dil/hata";
import { paraDilde } from "@/lib/dil/ortak-bicim";
import { DILLER, type Dil } from "@/lib/dil";
import type { ParaBicimi } from "@/lib/format";
import { ANA_PARA_BICIMI, KESIRSIZ_TUTAR, kesirAsar, subeninParasi, subeParasi } from "@/lib/para";
import { yabanciParada } from "@/lib/yabanci-rapor";
import { branchPriceTargets, branchSlotFacts, effectiveFromText, OPTION_MENU_ITEM_IDS, rowsOf, type BranchSlotFacts } from "@/lib/prices/branch";
import { genitive, qtyLabel } from "@/lib/recipe-change";
import type { CiktiAdi } from "@/lib/cikti-para";
import { changedPayMonths, payAt, payTimelineChange, sameTimeline, timelineOf, type PayTimeline } from "@/lib/staff-pay";
import type { SiteMenuSlot } from "@/lib/site-menu/slot";
import { cleanName, foldName, ToolInputError } from "@/lib/mcp/answers/common";
import { monthAmbiguity, paidMonthly, PAY_CHANGE, PAY_WORDS, SETTING_CHANGE, settingScopeQuestion, turuTutuyor, weekAmbiguity } from "@/lib/assistant/ambiguity";
import { adKosulu, firmaCekirdegi } from "@/lib/assistant/ad-gecer";
import { ask, HaftaKopyaReddi, KartReddi, option, question, QuestionError } from "@/lib/assistant/ask";
import { cariKartMetin } from "@/lib/assistant/cari-kart-metin";
import { odemeKartMetin } from "@/lib/assistant/odeme-kart-metin";
import { stokKartMetin } from "@/lib/assistant/stok-kart-metin";
import { urunKartMetin } from "@/lib/assistant/urun-kart-metin";
import { onizlemeMetin } from "@/lib/assistant/onizleme-metin";
import { SHIFT_BATCH_MAX } from "@/lib/assistant/op-specs";
import type { OpMoney } from "@/lib/assistant/op-contract";
import type { OpInput, OpName } from "@/lib/assistant/op-specs";
import type { OpCardLine } from "@/lib/assistant/ops";
import { kayitliKategori } from "@/lib/harcama-kayit-metin";
import { isCountable, passiveRefusal } from "@/lib/ingredient-usage";
import { listedFromMonth } from "@/lib/count-item";
import type { NamedItem } from "@/lib/named-list";
import { bulkPrice } from "@/lib/supplier-prices";
import { categoryName, isSeparateCategory } from "@/lib/invoice-categories";
import { kararHata } from "@/lib/karar-hata-metin";
import {
  affectedText,
  closedMonthIn,
  fromMonthText,
  planChange,
  settingsAt,
  valueAt,
  versionValueText,
  versionValueValid,
  VERSION_KEY_INFO,
  type ChangePlan,
  type MonthSettingKey,
  type SettingVersion,
} from "@/lib/month-settings";
import { odemelerHata } from "@/lib/odemeler-hata-metin";
import { adminLevel } from "@/lib/roles";
import { sealedCountNotice } from "@/lib/stok-defteri/muhur";
import { staffCountIssue } from "@/app/panel/sayim/logic";
import { receiptCardWarnings } from "@/lib/assistant/receipt";
import { redMetin } from "@/lib/assistant/red-metin";
import { sinirMetin } from "@/lib/assistant/sinir-metin";
import { isletmeGeneliDedi, kisininSozu, turuSoyledi } from "@/lib/assistant/sorma-sinifi";
import { ayniMetin } from "@/lib/assistant/soz-istek";
import type { KartDegerleri } from "@/lib/assistant/soz-deger";
import { expenseDateFor } from "@/lib/photo-read/receipt";
import { ekranTipteAcik, tipKapaliMetni, tipliEkran } from "@/lib/sube-tipi";
import { addDays, isLastDayOfMonth, nextOccurrence, type PostponeBy, postponeDate, postponePlan, taxAmountTravels, todayTR, type ReminderRepeat } from "@/lib/reminders";
import { notListedAtHome, SITE_MENU_ID } from "@/lib/site-menu/schema";
import { hatirlaticiTuru, SABLON, type TakvimTuru } from "@/lib/vergi/takvim";
import { entryDayIssue, entryUnits, invoiceLineKey, sameDayInvoiceWarning } from "@/lib/stok-defteri/mal-girisi";
import {
  dayLong,
  expandShiftAbbr,
  formatShiftCell,
  gunKisaltmalari,
  hoursLabel,
  parseShiftCell,
  rowMinutes,
  refUserId,
  type ShiftCell,
  userRef,
  weekDays,
  weekLabel,
  weekStart,
} from "@/lib/vardiya";
import { loadModel } from "@/server/data/dataset";
import { loadPriceAlerts } from "@/server/data/price-alerts";
import { type HoldRow, loadPriceHolds, staleHold } from "@/server/data/price-holds";
import { loadCountGroups, loadIngredientCategories } from "@/server/ingredient-lists";
import { unlinkedProducts } from "@/server/parasut/sync";
import { currentSnapshot } from "@/server/data/recipe-snapshot";
import { ayniAlimSayisi, ayniDagitim, readAccountItems } from "@/server/cari/entries";
import { kasaCheck } from "@/server/cari/kasa";
import { cardResolver, paymentCredits } from "@/server/cari/settle";
import { DEBT_INVOICE_WAIT_DAYS, lateDebts, loadCariIndex } from "@/server/data/cari";
import type { PendingCashOutInvoice } from "@/server/data/cash-out-invoices";
import { loadFixedForReminders } from "@/server/data/fixed-reminders";
import { activeProductsUsing } from "@/server/data/ingredient-usage";
import { asilposSwitchDaysOf } from "@/server/data/asilpos-ikram";
import { branchTill } from "@/server/data/till-scope";
import { soldOutNoteFor } from "@/server/data/menu-status";
import { acceptedStockOnly, stockOnlyIds } from "@/server/data/stock-only-invoices";
import { getDb, schema as s } from "@/server/db";
import { loadBranchSwitchDay } from "@/server/asilpos/branch";
import { readInvoiceCategories } from "@/server/invoice-categories";
import { kapsamliKisiOf } from "@/server/kapsam-kosulu";
import { siteLinkSecret } from "@/server/site-link";
import { readBranchPrices, readSiteSnapshot } from "@/server/site-menu/sync";
import { kapsamKimlikleri } from "@/server/yonetici-kapsami";
import { loadShiftPresets } from "@/server/vardiya/presets";
import { loadShiftEntries, loadShiftWeek, shiftCandidate, type ShiftWeek, vardiyaSubesi } from "@/server/vardiya/store";
import { asilposIkramRefusal } from "@/server/waste/core";
// Elle stok hareketinin salt okur denetimleri (yazım çekirdeğinin yazımdan önce sorduklarının aynısı); yazım çekirdeği içe aktarılmaz
import { entryInvoiceLineDays, entryInvoiceWarning, periodsIssue } from "@/server/stok-girisi-denetim";
import { loadClosedPeriods } from "@/server/closed-period";
import { settingVersionState } from "@/server/setting-versions";
import { sealedClosingsOf, staffSealedCountIssue } from "@/server/stok-defteri-muhurlu";

import {
  ayniHatirlatici,
  bagliAlimReddi,
  bagliKalemi,
  bekleyenAlim,
  bekleyenAlimlar,
  faturaHali,
  fiyatYazabilir,
  giderinHatirlaticilari,
  faturaOku,
  type HatirlaticiHali,
  hatirlaticiHali,
  hatirlaticiHaliOf,
  hatirlaticiOku,
  izlenenSabitGider,
  kapaliFatura,
  kategoriEtkisi,
  kisiyeBagliHatirlatici,
  notAyir,
  planTahminEder,
  type SabitGiderHali,
  sabitGiderHali,
  sabitGiderOku,
  vadeErtelenince,
  vadeTahmini,
} from "./odemeler";
import {
  acikAlimiVar,
  adaylar,
  gucluAday,
  alimAdi,
  alimHaliOf,
  ayniKasaSatiri,
  bagsizAlimlar,
  alimSecenegi,
  bekleyenKasaSatirlari,
  beklenenDagitim,
  cariAlimBayat,
  cariAlimHali,
  faturaKimlikleri,
  hesaptakiPara,
  kartininMi,
  kartOku,
  kartVadeGunu,
  kasaSatiriHali,
  type KasaSatiriHali,
  kasaSatiriOku,
  odemeDagitimi,
  odenmemisFaturasiVar,
  odemePayi,
  tekAlim,
} from "./cari-okuma";
import { giderOku } from "./gider-okuma";
import { NAKIT_VE_GIDER } from "./gider-onizleme";
import { ayHali, ayKapandi, degisiklikYok, hammaddeBul, hatirlaticiSubesi, kapaliAy, latestDay, monthOf, NO_CHANGE, plainText, today, yazi, zYm } from "./onizleme-ortak";
import { chatReceipt, chatReceiptStale, type FisSubesi } from "./receipt";
import { expenseBranch, isletmeGeneliMi, type NameQuestion, optionHits, optionTexts, paraKartiKapisi, physicalBranch, pickByName, plainKey, secenekMetinleri } from "./resolve";
import { STOK_VE_TUTARLILIK } from "./stok-onizleme";
import { GORUNUM_VE_SITE } from "./gorunum-onizleme";
import { GUNLUK_ISLER } from "./gunluk-onizleme";
import { faturaSubesiOku, zFaturaSubesi } from "./stok-okuma";
import { batchPlan, calismaAyi, changedDates, closedMonthRefusal, izinHucreleri, NO_WAGES, partTimeMoney, weekCellsByRef, weekTexts, type ShiftTarget } from "./shift-week";
import { payrollCosts, staffAsModel, staffOfBranches, staffPayOf, type StaffRow } from "./staff";
import { azOnceYapildi } from "./store";
import type { OpPreview, Plan, PreviewCtx } from "./types";
import { girecegiKalem } from "./urun-okuma";

/*
 * İşlemlerin önizlemesi (SALT OKUR; docs/ASISTAN-ISLEMLER.md § 2). Sohbet ucu yalnız bunu çağırır: kartı sunucu yazar
 * (eski → yeni, şube, gün, kişi / ürün, dış etki, geri alma yolu), modelin verdiği adlar sunucu okumasıyla kimliğe
 * çözülür. "Değişiklik yok" durumunda kart açılmaz. Onayda `stale` aynı değeri yeniden okur; farklıysa iş yapılmaz.
 */

const db = () => getDb();

const branchNames = (ctx: PreviewCtx) => ctx.branches.map((b) => b.name);
/**
 * Göreli gün hafta sınırında mı ("cuma" cuma günü ya da sonra söylendi): iki hafta da olabilirse kart yerine soru. Şube
 * sorusundan önce sorulur; yoksa "Tuzla" yanıtında kullanıcının söylediği gün kaybolurdu. `past`: geçmiş gün de yazılabilir mi;
 * `names`: araca verilen kişi ya da başlık (sade istekte geçebilen adlar; şubeler eklenir)
 */
function askWeek(ctx: PreviewCtx, dates: readonly string[], past: boolean, names: readonly string[]): void {
  ask(
    weekAmbiguity({ turns: ctx.turns, dates, today: today(ctx), past, names: [...names, ...branchNames(ctx)], dil: ctx.dil }),
    // dil-sabit: model okur
    (options) => `Kullanıcının söylediği gün bu haftaya da gelecek haftaya da uyuyor. Kullanıcıya hangisi olduğunu sor (${options}); tarihi kendin seçme.`,
  );
}

/** Tek boylu ürünün boyu (kayıttaki değer) */
const TEK_BOY = "Tek"; // dil-sabit: kayıttaki değer

/** Ürünler adla ve boyla: önce ad (birebir, sonra adında geçen; tek ad kalmalı), sonra boy (birden çok boy varsa zorunlu) */
function pickProduct<T extends { name: string; size: string }>(rows: readonly T[], name: string, size: string | undefined, hint: string, dil: Dil = "tr"): T {
  const m = onizlemeMetin(dil);
  const names = [...new Map(rows.map((r) => [foldName(r.name), r])).values()];
  const chosen = pickByName(names, name, (r) => r.name, "Ürün", hint, { field: "urun", text: m.soru.urun }, dil);
  const sizes = rows.filter((r) => foldName(r.name) === foldName(chosen.name));
  if (size) {
    const hit = sizes.find((r) => r.size === size);
    if (!hit) throw new KartReddi(redMetin(dil).boyYok(cleanName(chosen.name), size, sizes.map((r) => r.size).join(", ")));
    return hit;
  }
  if (sizes.length > 1) {
    throw new QuestionError(
      `${cleanName(chosen.name)} birden çok boyda (${sizes.map((r) => r.size).join(", ")}); kullanıcıya hangi boy olduğunu sor.`,
      question("boy", m.soru.boy(cleanName(chosen.name)), sizes.map((r) => option(r.size === TEK_BOY ? m.tekBoy : m.boy(r.size)))),
    );
  }
  return sizes[0];
}

const productLabel = (p: { name: string; size?: string | null }) => (!p.size || p.size === TEK_BOY ? p.name : `${p.name} ${p.size}`);

// ---------------------------------------------------------------- Tükendi / satışa aç

/** Ana şubede listesiz kalem (P5) asistanın Tükendi / Satışa aç'ıyla değişmez */
export const NOT_LISTED_SOLD_OUT: string = onizlemeMetin.tr.tukendi.listesiz;

const soldOutArgs = z.object({ siteMenuId: z.string().regex(SITE_MENU_ID), soldOut: z.boolean(), name: z.string() });
const soldOutBefore = z.object({ isActive: z.boolean() });

/** Türkçe kartta kapatma anı ("1.12.2026 08:03") */
const kisaAn = (iso: string) => new Date(iso).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Istanbul" });

/** Siteye bağlı kalem, adıyla: bir kalem M ve L'yi birlikte taşır (`sizes`). Listesiz ya da kopyada olmayan kalemde kart açılmaz */
async function bagliSiteKalemi(urun: string, dil: Dil) {
  const m = onizlemeMetin(dil);
  if (!siteLinkSecret()) throw new KartReddi(redMetin(dil).siteKurulu);
  const rows = await db()
  .select({ id: s.products.id, name: s.products.name, size: s.products.size, active: s.products.active, siteMenuId: s.products.siteMenuId })
  .from(s.products);
  const linked = rows.filter((r) => r.active && r.siteMenuId !== null);
  // Bir site kalemi M ve L'yi birlikte taşır: kalem başına bir aday
  const items = [...new Map(linked.map((r) => [r.siteMenuId!, r])).values()];
  // Aynı adla iki site kalemi: panelde bağlı boylarıyla ayrılır
  const detail = (r: (typeof items)[number], d: Dil) => linked.filter((x) => x.siteMenuId === r.siteMenuId).map((x) => (x.size === TEK_BOY ? onizlemeMetin(d).tukendi.tekBoyKucuk : onizlemeMetin(d).boy(x.size))).join(", ");
  const hit = pickByName(items, urun, (r) => r.name, "Siteye bağlı ürün", "Ürün siteye bağlı değilse Tükendi yapılamaz: Ürünler › ürün › Site menüsü kartından bağlayın.", { field: "urun", text: m.soru.urun, detail }, dil);
  const siteMenuId = hit.siteMenuId!;
  const site = (await readSiteSnapshot()).items;
  const item = site.find((i) => i.id === siteMenuId);
  if (!item) throw new KartReddi(redMetin(dil).siteKopyada);
  // P5: ana şubede listesiz kalem (yalnız öbür şubenin müşteri menüsünde, ör. Marina'ya özel): ortak menünün
  // Tükendi / Satışa aç'ı ona dokunmaz (sold-out-core da reddeder); kart açılmaz
  if (notListedAtHome(item)) throw new KartReddi(m.tukendi.listesiz);
  // Sözde geçen daha uzun ad siteye bağlı olmayan, pasif ya da yalnız sitedeki bir ürünün de olabilir ("Vanilyalı Latte")
  const { adlar, belirsiz } = adKosulu(hit.name, items.map((r) => r.name));
  const { karisan } = adKosulu(hit.name, [...rows.map((r) => r.name), ...site.map((i) => i.name)]);
  return { hit, siteMenuId, item, sizes: linked.filter((r) => r.siteMenuId === siteMenuId).map((r) => r.size), kosul: { adlar, belirsiz, karisan, secenek: secenekMetinleri(items, hit, (r) => r.name, detail) } };
}

const hammaddeAdlari = async () => (await db().select({ name: s.ingredients.name }).from(s.ingredients)).map((x) => x.name);

function soldOutPreview(soldOut: boolean): OpPreview<"urun_tukendi_yap" | "urun_satisa_ac", z.output<typeof soldOutArgs>, z.output<typeof soldOutBefore>> {
  return {
    args: soldOutArgs,
    before: soldOutBefore,
    async preview(input, ctx) {
      const { m, e, dil, dayText, tarihSaat } = yazi(ctx.dil);
      const { hit, siteMenuId, item, sizes, kosul } = await bagliSiteKalemi(input.urun, dil);
      if (soldOut && !item.isActive) throw degisiklikYok(redMetin(dil).zatenTukendi(cleanName(hit.name)), dil);
      if (!soldOut && item.isActive) throw degisiklikYok(redMetin(dil).zatenSatista(cleanName(hit.name)), dil);
      const lines: OpCardLine[] = [
        { label: e.durum, from: item.isActive ? m.tukendi.satista : m.tukendi.tukendi, to: soldOut ? m.tukendi.tukendi : m.tukendi.satista },
        { label: e.boylar, to: sizes.filter((x) => x !== TEK_BOY).join(", ") || m.tekBoy },
      ];
      let durum = false;
      if (!soldOut) {
        const marker = await soldOutNoteFor(siteMenuId);
        // Kişi yalnız kendi kapattığını sormadan açar: işaret yoksa "kapalı tut" denmiş ya da sitede kapatılmıştır
        durum = marker?.byId !== ctx.userId;
        if (marker) lines.push({ label: e.kapatan, to: `${cleanName(marker.by, 40)} · ${dil === "en" ? tarihSaat(marker.at) : kisaAn(marker.at)}` });
      }
      return {
        card: {
          title: soldOut ? m.tukendi.baslik(cleanName(hit.name)) : m.tukendi.baslikAc(cleanName(hit.name)),
          subject: cleanName(hit.name),
          branch: m.butunSubeler,
          day: dayText(today(ctx)),
          lines,
          effects: ["site", "asilpos"],
          undo: soldOut ? m.tukendi.geri : m.tukendi.geriAc,
          undoable: true,
          warnings: [soldOut ? m.tukendi.uyari : m.tukendi.uyariAc],
        },
        args: { siteMenuId, soldOut, name: hit.name },
        before: { isActive: item.isActive },
        branch: null,
        ...kosul,
        kayitSubesi: ALL_BRANCHES,
        // "latte sütü bitti": biten ürün değil, hammadde
        sozluk: await hammaddeAdlari(),
        durum,
      };
    },
    async stale(args, before, dil) {
      const { tukendi: m } = onizlemeMetin(dil ?? "tr");
      const item = (await readSiteSnapshot()).items.find((i) => i.id === args.siteMenuId);
      if (!item) return m.kalemYok;
      if (notListedAtHome(item)) return m.listesiz;
      return item.isActive === before.isActive ? null : m.degisti(item.isActive);
    },
  };
}

// ---------------------------------------------------------------- Paraşüt ürünü → hammadde

const linkTriple = z.object({ ingredientId: z.number().int().positive(), factor: z.number().positive(), updatePrice: z.boolean() });
const linkArgs = linkTriple.extend({ productKey: z.string().min(2).max(300), productName: z.string().min(1).max(300) });
const linkBefore = z.object({ link: linkTriple.nullable() });

export async function currentLink(productKey: string) {
  const [l] = await db()
    .select({ ingredientId: s.parasutProductLinks.ingredientId, factor: s.parasutProductLinks.factor, updatePrice: s.parasutProductLinks.updatePrice })
    .from(s.parasutProductLinks)
    .where(eq(s.parasutProductLinks.productKey, productKey))
    .limit(1);
  return l ?? null;
}

const sameLink = (a: z.output<typeof linkTriple> | null, b: z.output<typeof linkTriple> | null) =>
  a === null || b === null ? a === b : a.ingredientId === b.ingredientId && Math.abs(a.factor - b.factor) < 1e-9 && a.updatePrice === b.updatePrice;

/** Aynı adlı fatura ürünlerini ayıran bilgi: hangi tedarikçinin faturasında (yalnız adı başka bir üründe de geçenler okunur) */
async function sellersOfSameNamed(products: readonly { productKey: string; productName: string }[]): Promise<Map<string, string>> {
  const byName = new Map<string, string[]>();
  for (const p of products) byName.set(foldName(p.productName), [...(byName.get(foldName(p.productName)) ?? []), p.productKey]);
  const keys = [...byName.values()].filter((k) => k.length > 1).flat();
  if (!keys.length) return new Map();
  const rows = await db()
    .select({ productKey: s.parasutBillLines.productKey, supplier: max(s.invoices.supplier) })
    .from(s.parasutBillLines)
    .innerJoin(s.invoices, eq(s.invoices.id, s.parasutBillLines.invoiceId))
    .where(inArray(s.parasutBillLines.productKey, keys))
    .groupBy(s.parasutBillLines.productKey);
  return new Map(rows.flatMap((r) => (r.supplier ? [[r.productKey, r.supplier] as const] : [])));
}

const parasutLink: OpPreview<"parasut_urun_bagla", z.output<typeof linkArgs>, z.output<typeof linkBefore>> = {
  args: linkArgs,
  before: linkBefore,
  async preview(input, ctx) {
    const { m, e, dil, num, dayText, yesNo } = yazi(ctx.dil);
    const keys = await db()
      .selectDistinct({ productKey: s.parasutBillLines.productKey, productName: s.parasutBillLines.productName })
      .from(s.parasutBillLines)
      .where(isNotNull(s.parasutBillLines.productKey));
    const byKey = [...new Map(keys.filter((k) => k.productKey).map((k) => [k.productKey!, { productKey: k.productKey!, productName: k.productName }])).values()].sort((a, b) => (a.productKey < b.productKey ? -1 : 1));
    const sellers = await sellersOfSameNamed(byKey);
    const product = pickByName(byKey, input.urun, (k) => k.productName, "Paraşüt ürünü", "Adı parasut_bekleyenler'den olduğu gibi alın.", {
      field: "urun",
      text: m.soru.faturaUrunu,
      detail: (k) => sellers.get(k.productKey) ?? null,
    }, dil);
    if (product.productKey.length > 300) throw new ToolInputError("Bu ürünün anahtarı çok uzun; Paraşüt › Ürün → hammadde bağlantıları ekranından bağlayın.");
    const ingredients = await db()
      .select({ id: s.ingredients.id, name: s.ingredients.name, unit: s.ingredients.unit, active: s.ingredients.active })
      .from(s.ingredients)
      .where(eq(s.ingredients.active, true));
    const ing = pickByName(ingredients, input.hammadde, (i) => i.name, "Hammadde", "Hammaddeyi Hammaddeler ekranında açın ya da adını ara ile bulun.", { field: "hammadde", text: m.soru.hammadde }, dil);
    const prev = await currentLink(product.productKey);
    const next = { ingredientId: ing.id, factor: input.carpan, updatePrice: input.fiyatGuncellensin };
    if (sameLink(prev, next)) throw NO_CHANGE("Bu ürün zaten bu hammaddeye bu çarpanla bağlı");
    const prevIng = prev ? (ingredients.find((i) => i.id === prev.ingredientId) ?? (await db().select({ name: s.ingredients.name, unit: s.ingredients.unit }).from(s.ingredients).where(eq(s.ingredients.id, prev.ingredientId)))[0]) : null;
    const factorText = (f: number, unit: string) => m.bagla.carpan(num(f, 3), birimAdi(unit, dil, num(f, 3)));
    const warnings = [m.bagla.uyari];
    if (input.fiyatGuncellensin) warnings.push(m.bagla.uyariFiyat);
    return {
      card: {
        title: prev ? m.bagla.baslikDegis(cleanName(product.productName)) : m.bagla.baslik(cleanName(product.productName)),
        subject: cleanName(product.productName),
        branch: m.isletmeGeneli,
        day: dayText(today(ctx)),
        lines: [
          { label: e.hammadde, from: prevIng ? cleanName(prevIng.name) : null, to: cleanName(ing.name) },
          { label: e.carpan, from: prev && prevIng ? factorText(prev.factor, prevIng.unit) : null, to: factorText(input.carpan, ing.unit) },
          { label: e.fiyatGuncellensin, from: prev ? yesNo(prev.updatePrice) : null, to: yesNo(input.fiyatGuncellensin) },
        ],
        effects: input.fiyatGuncellensin ? ["stok", "maliyet"] : ["stok"],
        undo: prev
          ? m.bagla.geri
          : m.bagla.geriElle,
        undoable: prev !== null,
        warnings,
      },
      args: { productKey: product.productKey, productName: product.productName.slice(0, 300), ...next },
      before: { link: prev },
      branch: null,
    };
  },
  async stale(args, before, dil = "tr") {
    return sameLink(await currentLink(args.productKey), before.link) ? null : onizlemeMetin(dil).bagla.degisti;
  },
};

// ---------------------------------------------------------------- Hatırlatıcı ekle

const reminderArgs = z.object({
  title: z.string().min(1).max(120),
  kind: z.enum(["odeme", "vergi", "kira", "maas", "fatura", "diger"]),
  amount: z.number().min(0).nullable(),
  dueDate: z.string(),
  repeat: z.enum(["none", "weekly", "monthly", "quarterly", "yearly"]),
  remindDaysBefore: z.number().int().min(0).max(60),
  branchId: z.string().nullable(),
});
const reminderBefore = z.object({ maxId: z.number().int() });

const reminderAdd: OpPreview<"hatirlatici_ekle", z.output<typeof reminderArgs>, z.output<typeof reminderBefore>> = {
  args: reminderArgs,
  before: reminderBefore,
  async preview(input, ctx) {
    const { m, e, dil, tl, dayText } = yazi(ctx.dil);
    // Yinelenen hatırlatıcıda gün adı tek bir güne değil tekrara aittir ("cumaları")
    if (input.tekrar === "none") askWeek(ctx, [input.ilkTarih], false, [input.baslik]);
    // Aylık ödemenin hatırlatıcısı: kullanıcı tekrarı söylemediyse "her ay mı, yalnız bu ay mı" sorulur (asistan seçmez)
    if ((input.tekrar === "none" || input.tekrar === "monthly") && paidMonthly(input.tur, input.baslik, dil)) {
      // dil-sabit: model okur
      ask(monthAmbiguity({ turns: ctx.turns, month: monthOf(input.ilkTarih), names: branchNames(ctx), dil }), (options) => `Kullanıcı ödemenin tekrarını söylemedi. Kullanıcıya sor: ${options}; kendin seçme.`);
    }
    const b = expenseBranch(input.sube, ctx.scope, ctx.branches, "islem:hatirlatici_ekle", dil);
    const title = plainText(input.baslik);
    if (!title) throw new QuestionError("Hatırlatıcının başlığı boş; kullanıcıya sor.", question("baslik", m.soru.hatirlaticiAdi, []));
    const [{ maxId }] = await db().select({ maxId: max(s.reminders.id) }).from(s.reminders);
    const same = await db()
      .select({ id: s.reminders.id, title: s.reminders.title })
      .from(s.reminders)
      .where(and(eq(s.reminders.active, true), eq(s.reminders.dueDate, input.ilkTarih)));
    const warnings = [m.hatirlatici.uyari];
    const ikizi = same.some((r) => foldName(r.title) === foldName(title));
    const gecmiste = input.ilkTarih < today(ctx);
    // Türü kişi söylemez, model yazar: başlıkla çelişen tür sorulur
    const celisir = !turuTutuyor(input.tur, title);
    if (celisir) warnings.unshift(m.hatirlatici.turCelisir(m.hatirlatici.tur[input.tur]));
    if (ikizi) warnings.push(m.hatirlatici.ayni);
    if (gecmiste) warnings.push(m.hatirlatici.gecmis);
    const days = input.kacGunOnce ?? 3;
    return {
      card: {
        title: m.hatirlatici.baslik(cleanName(title, 60)),
        subject: cleanName(title, 60),
        branch: b.label,
        day: dayText(input.ilkTarih),
        lines: [
          { label: e.baslik, to: title },
          { label: e.tur, to: m.hatirlatici.tur[input.tur] },
          { label: e.tutar, to: input.tutar === undefined ? m.yok : tl(input.tutar, 2) },
          { label: e.ilkTarih, to: dayText(input.ilkTarih) },
          { label: e.tekrar, to: m.hatirlatici.tekrar[input.tekrar] },
          { label: e.hatirlatma, to: days ? m.hatirlatici.gunOnce(days) : m.hatirlatici.oGun },
        ],
        effects: ["eposta", "nakit"],
        undo: m.hatirlatici.geri,
        undoable: true,
        warnings,
      },
      args: {
        title,
        kind: input.tur,
        amount: input.tutar ?? null,
        dueDate: input.ilkTarih,
        repeat: input.tekrar,
        remindDaysBefore: days,
        branchId: b.branchId,
      },
      before: { maxId: maxId ?? 0 },
      branch: b.scope,
      // İşletme geneli yalnız kişi öyle dediyse: modelin kendi seçtiği kapsam sorulur
      // yönetici-kapsamı: kapali hatırlatıcı kartı sınırlı yöneticiye kapalı (arac-kapsami.ts)
      ...(b.branchId === null && !isletmeGeneliDedi(kisininSozu(ctx.turns).soz ?? "") ? {} : { kayitSubesi: b.branchId }),
      adlar: [title],
      degerler: { sayi: input.tutar, gun: input.ilkTarih, tekrar: input.tekrar, once: { gun: days, varsayilan: 3 } },
      durum: ikizi || gecmiste || celisir,
    };
  },
  stale: async () => null,
};

/** Önizlemede okunan en büyük kimlikten sonra eklenen hatırlatıcı (eylem kimliği döndürmez) */
export async function createdReminderId(args: { title: string; dueDate: string }, maxId: number): Promise<number | null> {
  const [r] = await db()
    .select({ id: s.reminders.id })
    .from(s.reminders)
    .where(and(gt(s.reminders.id, maxId), eq(s.reminders.title, args.title), eq(s.reminders.dueDate, args.dueDate)))
    .orderBy(desc(s.reminders.id))
    .limit(1);
  return r?.id ?? null;
}

// ---------------------------------------------------------------- Hatırlatıcı ödendi

const reminderPaidArgs = z.object({ reminderId: z.number().int().positive(), title: z.string() });
const reminderPaidBefore = z.object({ dueDate: z.string(), active: z.boolean(), amount: z.number().nullable() });

export async function reminderState(id: number) {
  const [r] = await db().select({ dueDate: s.reminders.dueDate, active: s.reminders.active, amount: s.reminders.amount }).from(s.reminders).where(eq(s.reminders.id, id)).limit(1);
  return r ?? null;
}

/** Açık hatırlatıcı başlığıyla; aynı adlı ikisi şubesi ve günüyle sorulur */
async function acikHatirlatici(name: string, ctx: PreviewCtx) {
  const dil = ctx.dil ?? "tr";
  return pickByName(await acikHatirlaticilar(), name, (x) => x.title, "Açık hatırlatıcı", "Ödemeler › Hatırlatıcılar'daki başlığıyla yazın.", {
    field: "hatirlatici",
    text: onizlemeMetin(dil).soru.hatirlatici,
    detail: hatirlaticiAyirt(ctx),
  }, dil);
}

const acikHatirlaticilar = () => db().select().from(s.reminders).where(eq(s.reminders.active, true)).orderBy(asc(s.reminders.id));
/** Aynı adlı iki hatırlatıcı şubesi ve günüyle ayrılır; tutarı yazılmaz (maaş hatırlatıcısının tutarı modele gitmez) */
const hatirlaticiAyirt = (ctx: PreviewCtx) => (x: { branchId: string | null; dueDate: string }, d: Dil) => `${hatirlaticiSubesi(x, ctx, d)} · ${yazi(d).dateTR(x.dueDate)}`;

const KISISEL = { personal: true } as const;
/** Kişiye bağlı hatırlatıcının (kisiyeBagliHatirlatici) tutar satırına ve para etkisine eklenir: kart gösterir, modele gitmez */
const kisiselTutar = async (...haller: Parameters<typeof kisiyeBagliHatirlatici>): Promise<{ personal?: true }> => ((await kisiyeBagliHatirlatici(...haller)) ? KISISEL : {});

const reminderPaid: OpPreview<"hatirlatici_odendi", z.output<typeof reminderPaidArgs>, z.output<typeof reminderPaidBefore>> = {
  args: reminderPaidArgs,
  before: reminderPaidBefore,
  async preview(input, ctx) {
    const { m, e, dil, tl, dayText, monthLabel } = yazi(ctx.dil);
    const r = await acikHatirlatici(input.hatirlatici, ctx);
    // Hatırlatıcının şubesi yabancı para birimliyse kart kapalı (PN10): "Tümü"den ya da Tuzla'dan adıyla seçilen Nairobi
    // hatırlatıcısı Türk lirası işaretiyle gösterilmez (seçili kapsamın kapısı yalnız seçili şubeye bakar)
    paraKartiKapisi("islem:hatirlatici_odendi", r.branchId, ctx.branches);
    const next = nextOccurrence(r.dueDate, r.repeat as ReminderRepeat, r.anchorDate);
    const clear = next !== null && taxAmountTravels(r);
    const branch = hatirlaticiSubesi(r, ctx, dil);
    const warnings = [m.odendi.uyari];
    if (clear) warnings.unshift(m.odendi.vergi);
    if (next && next < today(ctx)) warnings.unshift(m.odendi.gecmis);
    const kisisel = r.amount === null ? {} : await kisiselTutar(r);
    return {
      card: {
        title: m.odendi.baslik(cleanName(r.title, 60)),
        subject: cleanName(r.title, 60),
        branch,
        day: dayText(r.dueDate),
        lines: [
          { label: e.tutar, to: r.amount === null ? m.yok : tl(r.amount, 2), ...kisisel },
          { label: e.kapananDonem, to: dayText(r.dueDate) },
          { label: e.siradakiDonem, to: next ? dayText(next) : m.odendi.siradakiYok },
        ],
        effects: ["nakit"],
        // Kapanan dönemin tutarı bekleyen ödemelerden düşer (yalnız işaret; banka ödemesi yapılmaz)
        money: r.amount === null ? [] : [{ label: m.odendi.bekleyen(monthLabel(monthOf(r.dueDate))), delta: -r.amount, month: monthOf(r.dueDate), ...kisisel }],
        undo: m.odendi.geri,
        undoable: true,
        warnings,
      },
      args: { reminderId: r.id, title: r.title },
      before: { dueDate: r.dueDate, active: r.active, amount: r.amount },
      branch: null,
      kayitSubesi: r.branchId,
    };
  },
  async stale(args, before, dil = "tr") {
    const { odendi: m } = onizlemeMetin(dil);
    const now = await reminderState(args.reminderId);
    if (!now) return m.yok;
    return now.dueDate === before.dueDate && now.active === before.active && now.amount === before.amount ? null : m.degisti;
  },
};

// ---------------------------------------------------------------- Fatura ödendi

const invoiceArgs = z.object({
  invoiceId: z.number().int().positive(),
  status: z.enum(["paid", "requested"]),
  date: z.string(),
  via: z.enum(["havale", "nakit", "kart", "cek", "diger"]).nullable(),
  separately: z.boolean(),
});
const creditState = z.object({ used: z.number(), closes: z.boolean(), last: z.object({ date: z.string(), method: z.string() }) });
type CreditState = z.output<typeof creditState>;
const invoiceState = z.object({
  unpaid: z.boolean(),
  paidAt: z.string().nullable(),
  paidVia: z.string().nullable(),
  paymentRequestedAt: z.string().nullable(),
  /** Kartın gösterdiği Ödenecek; eski kartta yok (o zaman bakılmaz) */
  payable: z.number().optional(),
  /** Kartın "Ödenmemiş faturalar" satırındaki kalan; yalnız ödendi kartlarında (ayrıca ödendi dahil), eski kartta yok */
  open: z.number().optional(),
  /** Kartın gösterdiği hesap tahmini (null: sayılmamış ödeme yoktu); eski kartta ve hesaba bakmayan kartta (ayrıca ödendi, ödeme talebi) yok */
  credit: creditState.nullable().optional(),
});
/** Tahmin aynı mı. Paranın hangi kartta durduğuna bakılmaz: iki tedarikçi kartı birleşince sonuç değişmez */
const sameCredit = (a: CreditState | null, b: CreditState | null) =>
  a?.used === b?.used && a?.closes === b?.closes && a?.last.date === b?.last.date && a?.last.method === b?.last.method;

export async function invoicePaymentState(id: number) {
  const [r] = await db()
    .select({ unpaid: s.invoices.unpaid, paidAt: s.invoices.paidAt, paidVia: s.invoices.paidVia, paymentRequestedAt: s.invoices.paymentRequestedAt })
    .from(s.invoices)
    .where(eq(s.invoices.id, id))
    .limit(1);
  return r ?? null;
}

/**
 * Önce hesaptaki para (settle.ts creditFirst'ün salt okunur tahmini): faturanın kartının hesabında sayılmamış ödeme
 * varsa en eski ödemeden başlayarak faturanın kalanına kadar sayılır. Fatura tamamen karşılanırsa defterle kapanır:
 * ödeme günü ve şekli son sayılan ödemeninki olur (kartın gösterdiği bugün ve seçilen şekil değil). `cardId`: paranın
 * hesabı (çok adımlı planda aynı hesabın parasına dayanan iki adım olamaz: plan-card.ts › planClash)
 */
/** Faturanın değiştirdiği tedarikçi hesabı (planda çakışma: types.ts › Plan.touches); kartsız tedarikçide yok */
async function faturaninHesabi(inv: { supplier: string; supplierTaxNumber: string | null }): Promise<string[]> {
  const id = (await cardResolver(db()))(inv.supplier, inv.supplierTaxNumber);
  return id === null ? [] : [`acik:${id}`];
}

async function creditEstimate(
  inv: BalanceInvoice & { supplier: string; supplierTaxNumber: string | null },
): Promise<{ used: number; closes: boolean; last: { date: string; method: CariMethod }; cardId: number } | null> {
  if (inv.payable <= 0) return null;
  const cardId = (await cardResolver(db()))(inv.supplier, inv.supplierTaxNumber);
  if (cardId === null) return null;
  const credits = (await paymentCredits(db(), cardId)).filter((p) => p.credit > EPS);
  if (!credits.length) return null;
  let room = creditRoom(inv);
  let used = 0;
  let last: { date: string; method: CariMethod } | null = null;
  for (const p of credits) {
    if (room <= EPS) break;
    const take = round2(Math.min(room, p.credit));
    used = round2(used + take);
    room = round2(room - take);
    last = { date: p.date, method: p.method };
  }
  return used > EPS && last ? { used, closes: room <= EPS, last, cardId } : null;
}

/** Var olan faturayı bulan alanlar (fatura kartlarının ortak girdisi) */
type FaturaBul = { tedarikci: string; faturaNo?: string; faturaTarihi?: string; tutar?: number };

/** Her fatura kartının aradığı fatura ve ayrılamayan faturada kullanıcının ekranda yapacağı (`yapar`). dil-sabit-blok: model okur */
const FATURA_SOZU = {
  odendi: { ne: "ödenmemiş fatura", nesi: "ödenmemiş faturası", yapin: "işaretleyin" },
  vade: { ne: "ödenmemiş fatura", nesi: "ödenmemiş faturası", yapin: "değiştirin" },
  kategori: { ne: "fatura", nesi: "faturası", yapin: "değiştirin" },
  kontrol: { ne: "kontrol bekleyen fatura", nesi: "kontrol bekleyen faturası", yapin: "onaylayın" },
  sube: { ne: "fatura", nesi: "faturası", yapin: "değiştirin" },
} as const;

type FaturaSatirAdi = { date: string; invoiceNo: string | null; payable: number };
/** Faturanın seçenekli sorudaki metni: günü, numarası, tutarı */
function faturaSecenegi(r: FaturaSatirAdi, dil: Dil): string {
  const { m, tl, dateTR } = yazi(dil);
  return `${dateTR(r.date)} · ${r.invoiceNo ? cleanName(r.invoiceNo, 30) : m.fatura.numarasiz} · ${tl(r.payable, 2)}`;
}

/**
 * Tek fatura: önce tedarikçi adı (birebir, sonra adında geçen), sonra numara, gün ve tutar. Birden çok uyarsa seçenekli soru;
 * seçenekler `rows`un sırasıyla
 */
function tekFatura<T extends { date: string; supplier: string; invoiceNo: string | null; payable: number }>(rows: readonly T[], input: FaturaBul, dil: Dil, kart: keyof typeof FATURA_SOZU): T {
  const { m } = yazi(dil);
  const soz = FATURA_SOZU[kart];
  const { hits, tedarikciler } = uyanFaturalar(rows, input);
  if (!tedarikciler.length) throw new ToolInputError(`“${cleanName(input.tedarikci, 60)}” adına ${soz.ne} bulunamadı (tedarikci_ozeti ile adı ve faturaları kontrol edin).`);
  if (tedarikciler.length > 1) {
    throw new QuestionError(
      `Birden çok tedarikçi eşleşti: ${tedarikciler.slice(0, 6).join(", ")}. Kullanıcıya hangisi olduğunu sor.`,
      question("tedarikci", m.soru.tedarikci, tedarikciler.map((n) => option(n))),
    );
  }
  if (!hits.length) throw new ToolInputError(`Verilen numara, tarih ya da tutarla ${soz.ne} bulunamadı; tedarikci_ozeti ile faturaları kontrol edin.`);
  if (hits.length > 1) {
    const texts = hits.map((r) => faturaSecenegi(r, dil));
    // dil-sabit: model okur
    const found = `Bu tedarikçinin ${hits.length} ${soz.nesi} var: ${texts.slice(0, 6).join("; ")}.`;
    // Günü, numarası ve tutarı aynı faturalar soruyla ayrılmaz: kullanıcı seçse de aynı soru dönerdi
    if (new Set(texts).size === 1) throw new KartReddi(redMetin(dil).ayniFaturalar(soz.yapin, "/panel/faturalar"));
    throw new QuestionError(`${found} Kullanıcıya hangisi olduğunu sor (numara, tarih ya da tutar).`, question("fatura", m.soru.fatura, texts.map((x) => option(x))));
  }
  return hits[0];
}

/** Tedarikçi adına uyan tedarikçiler ve (tek tedarikçiyse) numaraya, güne ve tutara da uyan faturalar */
function uyanFaturalar<T extends { date: string; supplier: string; invoiceNo: string | null; payable: number }>(rows: readonly T[], input: FaturaBul): { hits: T[]; tedarikciler: string[] } {
  const q = foldName(input.tedarikci);
  const bySupplier = rows.filter((r) => foldName(r.supplier) === q);
  let hits = bySupplier.length ? bySupplier : rows.filter((r) => foldName(r.supplier).includes(q));
  const tedarikciler = [...new Map(hits.map((r) => [foldName(r.supplier), cleanName(r.supplier)])).values()];
  if (input.faturaNo) {
    // Numara yerine sorunun düğmesindeki metin de gelebilir (sesli asistanda ekrandan seçilen; tekAlim'le aynı kural)
    const no = plainKey(input.faturaNo);
    const secilen = hits.filter((r) => DILLER.some((d) => plainKey(faturaSecenegi(r, d)) === no));
    hits = secilen.length ? secilen : hits.filter((r) => r.invoiceNo && foldName(r.invoiceNo) === foldName(input.faturaNo!));
  }
  if (input.faturaTarihi) hits = hits.filter((r) => r.date === input.faturaTarihi);
  if (input.tutar !== undefined) hits = hits.filter((r) => Math.abs(r.payable - input.tutar!) < 0.01);
  return { hits, tedarikciler };
}

/**
 * Ödenmemiş tek fatura (`rows` ödenmemişlerin hepsi). Söylenen ad hiçbirinde yoksa ve tek tedarikçi kartına uyuyorsa o kartın
 * öbür adlarıyla kayıtlı faturalarına bakılır; onlar da yoksa neden budur: ad yanlış duyulmuş değildir
 */
async function odenmemisFatura<T extends Parameters<typeof tekFatura>[0][number] & { supplierTaxNumber: string | null }>(rows: readonly T[], input: FaturaBul, dil: Dil, kart: "odendi" | "vade"): Promise<T> {
  if (uyanFaturalar(rows, input).tedarikciler.length) return tekFatura(rows, input, dil, kart);
  const t = await tedarikciKarti(input.tedarikci, dil, "").catch((e: unknown) => {
    if (e instanceof ToolInputError && !(e instanceof QuestionError)) return null;
    throw e;
  });
  if (!t) return tekFatura(rows, input, dil, kart);
  const onun = await kartininMi();
  const faturalari = rows.filter((r) => onun(r, t));
  if (!faturalari.length) throw new KartReddi(redMetin(dil).acikFaturaYok(cleanName(t.name)));
  const adiyla = faturalari.map((r) => ({ ...r, supplier: t.name }));
  return faturalari[adiyla.indexOf(tekFatura(adiyla, { ...input, tedarikci: t.name }, dil, kart))];
}

const invoicePaid: OpPreview<"fatura_odendi", z.output<typeof invoiceArgs>, z.output<typeof invoiceState>> = {
  args: invoiceArgs,
  before: invoiceState,
  async preview(input, ctx) {
    const { m, e, tl, dateTR, dayText } = yazi(ctx.dil);
    const rows = await db()
      .select({
        id: s.invoices.id,
        date: s.invoices.date,
        supplier: s.invoices.supplier,
        invoiceNo: s.invoices.invoiceNo,
        payable: s.invoices.payable,
        unpaid: s.invoices.unpaid,
        paidAt: s.invoices.paidAt,
        paidVia: s.invoices.paidVia,
        paymentRequestedAt: s.invoices.paymentRequestedAt,
        supplierTaxNumber: s.invoices.supplierTaxNumber,
        ledgerBase: s.invoices.ledgerBase,
        allocated: s.invoices.allocated,
        outstanding: s.invoices.outstanding,
        branchId: s.invoices.branchId,
        companyWide: s.invoices.companyWide,
      })
      // para-kapsamı: faturanın şubesi yabancı para birimli şube olamaz (P3, src/lib/invoice-branch.ts); ödenmemiş faturalar Türk lirasıdır
      .from(s.invoices)
      .where(eq(s.invoices.unpaid, true))
      // Seçenekler eskiden yeniye: sekizden çoksa en eski ödenmemişler düğme olur
      .orderBy(asc(s.invoices.date), asc(s.invoices.id));
    const inv = await odenmemisFatura(rows, input, ctx.dil ?? "tr", "odendi");
    const status = input.durum === "odendi" ? "paid" : "requested";
    if (status === "requested" && inv.paymentRequestedAt) throw degisiklikYok(redMetin(ctx.dil ?? "tr").talepEdilmis, ctx.dil);
    const date = input.odemeGunu ?? today(ctx);
    if (date > latestDay(ctx)) throw new KartReddi(redMetin(ctx.dil ?? "tr").odemeGunuIleri);
    const label = inv.invoiceNo ? cleanName(inv.invoiceNo, 40) : m.fatura.adsiz(dateTR(inv.date));
    const lines: OpCardLine[] = [
      { label: e.fatura, to: `${label} (${dateTR(inv.date)})` },
      { label: e.tutar, to: tl(inv.payable, 2) },
      { label: e.durum, from: inv.paymentRequestedAt ? m.fatura.istendi : m.fatura.odenmedi, to: status === "paid" ? m.fatura.odendi : m.fatura.istendi },
    ];
    const credit = status === "paid" && !input.ayricaOdendi ? await creditEstimate(inv) : undefined;
    const kalan = status === "paid" ? round2(openBalance(inv)) : undefined;
    if (credit) {
      lines.push({ label: e.hesaptan, to: credit.closes ? m.fatura.tamami(tl(credit.used, 2)) : m.fatura.kalani(tl(credit.used, 2), tl(round2(creditRoom(inv) - credit.used), 2)) });
    }
    if (credit?.closes) {
      // Defter kapatır: gün ve şekil ödemenin kendisinden (kartın seçtiği gün ve şekil yazılmaz)
      lines.push({ label: e.gunSekil, to: m.fatura.kendisinden(dateTR(credit.last.date), m.fatura.sekil[paidViaOf(credit.last.method)]) });
    } else if (status === "paid") {
      lines.push({ label: e.odemeGunu, to: dayText(date) });
      lines.push({ label: e.odemeSekli, to: input.odemeSekli ? m.fatura.sekil[input.odemeSekli] : m.belirtilmedi });
    }
    const warnings = [m.fatura.uyari];
    if (status === "paid")
      warnings.unshift(
        input.ayricaOdendi
          ? m.fatura.ayrica
          : credit
            ? credit.closes
              ? m.fatura.hesaptaKapanir
              : m.fatura.hesapta
            : m.fatura.hesapBos,
      );
    return {
      card: {
        title: status === "paid" ? m.fatura.baslik(cleanName(inv.supplier)) : m.fatura.baslikIste(cleanName(inv.supplier)),
        subject: cleanName(inv.supplier),
        branch: m.isletmeGeneli,
        day: dayText(status === "paid" ? date : today(ctx)),
        lines,
        effects: ["nakit"],
        // Ödendi: faturanın KALANI ödenmemişlerden çıkar (Ödemeler'in toplamıyla aynı kural: openBalance; kısmen ödenmiş
        // ya da dağıtımla karşılanmış kısım zaten sayılmıyor). Ödeme talebi parayı değiştirmez
        money: kalan && kalan > 0 ? [{ label: m.fatura.odenmemis, delta: -kalan }] : [],
        undo: m.fatura.geri,
        undoable: true,
        warnings,
        // Yüksek risk (§ 4.7, AS1-5): Onayla'dan sonra faturanın tutarı yeniden yazılır
        confirmAmounts: [{ label: e.faturaTutari, amount: inv.payable }],
      },
      ...(status === "requested" ? { soz: { tur: "istendi" } } : {}),
      args: { invoiceId: inv.id, status, date, via: status === "paid" ? (input.odemeSekli ?? null) : null, separately: Boolean(input.ayricaOdendi) },
      before: { unpaid: inv.unpaid, paidAt: inv.paidAt, paidVia: inv.paidVia, paymentRequestedAt: inv.paymentRequestedAt, payable: inv.payable, open: kalan, credit },
      branch: null,
      kayitSubesi: faturaninSubesi(inv),
      // Hesaptaki parayı harcar: aynı plandaki ikinci adımın kartı bu parayı yeniden sayardı (planda çakışma)
      ...(credit ? { keys: [`cari:${credit.cardId}`] } : {}),
      ...(status === "paid" ? { touches: await faturaninHesabi(inv) } : {}),
    };
  },
  async stale(args, before, dil = "tr") {
    const { fatura: m } = onizlemeMetin(dil);
    const [now] = await db().select().from(s.invoices).where(eq(s.invoices.id, args.invoiceId)).limit(1);
    if (!now) return m.yok;
    const same = now.unpaid === before.unpaid && now.paidAt === before.paidAt && now.paidVia === before.paidVia && now.paymentRequestedAt === before.paymentRequestedAt;
    if (!same || (before.payable !== undefined && now.payable !== before.payable)) return m.degisti;
    if (before.credit !== undefined && !sameCredit(before.credit, await creditEstimate(now))) return m.hesapDegisti;
    // Kalan başka yoldan değişti (kısmi ödeme girildi ya da silindi, eşitleme): kartın kapatacağını söylediği borç bu değil
    return before.open !== undefined && round2(openBalance(now)) !== before.open ? m.degisti : null;
  },
};

// ---------------------------------------------------------------- Tedarikçiye ödeme

const supplierPayArgs = z.object({
  cardId: z.number().int().positive(),
  amount: z.number().positive(),
  date: z.string(),
  method: z.enum(["havale", "elden", "kart", "cek", "diger"]),
  mode: z.enum(["auto", "none"]),
  note: z.string().max(500).nullable(),
});
const emptyBefore = z.object({}).strict();
/** `beklenen`: kartın söylediği kapanacak kalemler (yalnız otomatik dağıtımda); eski kartta yoktur, karşılaştırılmaz */
const supplierPayBefore = z.object({ beklenen: beklenenDagitim.optional() }).strict();

/**
 * Adı verilen tedarikçinin kartı: birebir ad ya da diğer ad, sorunun seçeneği, sonra adında geçen. Aynı adlı iki kart
 * açıldığı günle ayrılır (vergi numarası yazılmaz: şahısta kimlik numarasıdır). `ilkKayit`: kartı olmayanda ne yapılacağı
 */
async function tedarikciKarti(ad: string, dil: Dil, ilkKayit: string): Promise<{ id: number; name: string }> {
  const m = onizlemeMetin(dil);
  const cards = await db().select({ id: s.suppliers.id, name: s.suppliers.name, aliases: s.suppliers.aliases, createdAt: s.suppliers.createdAt }).from(s.suppliers).orderBy(s.suppliers.id);
  const nameOf = (c: (typeof cards)[number]) => c.name;
  const detail: NameQuestion<(typeof cards)[number]>["detail"] = (c, d) => onizlemeMetin(d).tedarikci.kart(yazi(d).dateTR(todayTR(c.createdAt)));
  const q = foldName(ad);
  const namesOf = (c: (typeof cards)[number]) => [c.name, ...(c.aliases ?? [])];
  let hits = cards.filter((c) => namesOf(c).some((n) => foldName(n) === q));
  if (!hits.length) hits = optionHits(cards, nameOf, detail, ad, dil);
  if (!hits.length) hits = cards.filter((c) => namesOf(c).some((n) => foldName(n).includes(q)));
  if (!hits.length) throw new ToolInputError(`“${cleanName(ad, 60)}” için tedarikçi kartı yok. ${ilkKayit} (/panel/tedarikciler).`);
  if (hits.length > 1) {
    const texts = optionTexts(cards, nameOf, detail, dil);
    const names = hits.map((c) => texts.get(c)!);
    throw new QuestionError(`Birden çok tedarikçi kartı eşleşti: ${names.slice(0, 6).join(", ")}. Kullanıcıya hangisi olduğunu sor.`, question("tedarikci", m.soru.tedarikci, names.map((n) => option(n))));
  }
  return hits[0];
}

/** Kartın yazdığı en çok kalem adı; ötesi "+3 kalem" */
const KALEM_EN_COK = 6;

/** Otomatik dağıtımın kart satırları: tam kapanan, kısmen sayılan ve hesapta kalan (beklenen; yazım kilit altında yeniden hesaplar) */
function dagitimSatirlari(d: Awaited<ReturnType<typeof odemeDagitimi>>, dil: Dil): OpCardLine[] {
  const { tl } = yazi(dil);
  const { etiket: et, odeme: m } = cariKartMetin(dil);
  const liste = (adlar: string[]) => [...adlar.slice(0, KALEM_EN_COK), ...(adlar.length > KALEM_EN_COK ? [m.fazla(adlar.length - KALEM_EN_COK)] : [])].join(", ");
  const kapanan = d.kalemler.filter((k) => k.kapanir).map((k) => m.kalem(k.ad, tl(k.sayilan, 2)));
  const kismen = d.kalemler.filter((k) => !k.kapanir).map((k) => m.kismi(k.ad, tl(k.sayilan, 2), tl(k.kalan, 2)));
  return [
    // Alımın adı ne alındığıdır: yalnız kartta görünür, modelin özetine girmez
    ...(kapanan.length ? [{ label: et.kapanacak, to: liste(kapanan), yalnizKart: true } as OpCardLine] : []),
    ...(kismen.length ? [{ label: et.kismen, to: liste(kismen), yalnizKart: true } as OpCardLine] : []),
    { label: et.hesapta, to: tl(d.beklenen.hesapta, 2) },
  ];
}

const supplierPayment: OpPreview<"tedarikci_odemesi_ekle", z.output<typeof supplierPayArgs>, z.output<typeof supplierPayBefore>> = {
  args: supplierPayArgs,
  before: supplierPayBefore,
  async preview(input, ctx) {
    const { m, e, dil, tl, dayText } = yazi(ctx.dil);
    if (input.tarih > latestDay(ctx)) throw new KartReddi(redMetin(ctx.dil ?? "tr").odemeGunuIleri);
    // dil-sabit: model okur
    const card = await tedarikciKarti(input.tedarikci, dil, "İlk ödeme kartı açar; bunu Tedarikçiler › tedarikçi › Ödeme ekle'den kullanıcı yapar");
    const dagitim = input.dagitim === "otomatik" ? await odemeDagitimi(card.id, input.tutar, dil) : null;
    const sameDay = await db()
      .select({ amount: s.supplierEntries.amount })
      .from(s.supplierEntries)
      .where(and(eq(s.supplierEntries.supplierId, card.id), eq(s.supplierEntries.kind, "odeme"), eq(s.supplierEntries.date, input.tarih)));
    const warnings = [m.tedarikci.uyari];
    if (sameDay.some((r) => Math.abs(r.amount - input.tutar) < 0.005)) warnings.unshift(m.tedarikci.ayni);
    const lines: OpCardLine[] = [
      { label: e.tedarikci, to: cleanName(card.name) },
      { label: e.tutar, to: tl(input.tutar, 2) },
      { label: e.odemeGunu, to: dayText(input.tarih) },
      { label: e.odemeSekli, to: m.tedarikci.sekil[input.odemeSekli] },
      {
        label: e.nereye,
        to: input.dagitim === "otomatik" ? m.tedarikci.otomatik : m.tedarikci.sayilmaz,
      },
      ...(dagitim ? dagitimSatirlari(dagitim, dil) : []),
    ];
    if (dagitim?.atlanan.length) warnings.push(cariKartMetin(dil).odeme.atlandi(dagitim.atlanan.slice(0, KALEM_EN_COK).join(", ")));
    const note = plainText(input.aciklama);
    if (note) lines.push({ label: e.not, to: note });
    return {
      card: {
        title: m.tedarikci.baslik(cleanName(card.name), tl(input.tutar, 2)),
        subject: cleanName(card.name),
        branch: m.isletmeGeneli,
        day: dayText(input.tarih),
        lines,
        effects: ["nakit"],
        money: [{ label: m.tedarikci.bakiye(cleanName(card.name, 40)), delta: -input.tutar, month: monthOf(input.tarih) }],
        undo: m.tedarikci.geri,
        undoable: false,
        warnings,
        // Yüksek risk (§ 4.7, AS1-5): Onayla'dan sonra ödemenin tutarı yeniden yazılır
        confirmAmounts: [{ label: e.odemeTutari, amount: input.tutar }],
      },
      args: { cardId: card.id, amount: input.tutar, date: input.tarih, method: input.odemeSekli, mode: input.dagitim === "otomatik" ? "auto" : "none", note },
      before: dagitim ? { beklenen: dagitim.beklenen } : {},
      branch: null,
      // Kapanacak kalemler ya da hesapta bekleyen para aynı plandaki öteki adımla değişir
      ...(dagitim ? { keys: [`cari:${card.id}`, `acik:${card.id}`] } : { touches: [`acik:${card.id}`] }),
    };
  },
  async stale(args, before, dil = "tr") {
    if (!before.beklenen) return null;
    const simdi = await odemeDagitimi(args.cardId, args.amount, dil);
    return ayniDagitim(simdi.beklenen, before.beklenen) ? null : cariKartMetin(dil).odeme.degisti;
  },
};

// ---------------------------------------------------------------- Hammadde fiyatı

const ingredientPriceArgs = z.object({ ingredientId: z.number().int().positive(), price: z.number().min(0), clearEstimate: z.boolean() });
const ingredientPriceBefore = z.object({ packagePrice: z.number(), isEstimate: z.boolean() });

export async function ingredientPrice(id: number) {
  const [r] = await db().select({ packagePrice: s.ingredients.packagePrice, isEstimate: s.ingredients.isEstimate }).from(s.ingredients).where(eq(s.ingredients.id, id)).limit(1);
  return r ?? null;
}

const ingredientPriceChange: OpPreview<"hammadde_fiyati_degistir", z.output<typeof ingredientPriceArgs>, z.output<typeof ingredientPriceBefore>> = {
  args: ingredientPriceArgs,
  before: ingredientPriceBefore,
  async preview(input, ctx) {
    const { m, e, dil, tl, tlUnit, pct, dayText, yesNo, miktar } = yazi(ctx.dil);
    const rows = await db().select().from(s.ingredients).where(eq(s.ingredients.active, true));
    const ing = pickByName(rows, input.hammadde, (r) => r.name, "Hammadde", "Adını ara ile bulun.", { field: "hammadde", text: m.soru.hammadde }, dil);
    if (ing.priceSource === "water") throw new KartReddi(redMetin(dil).suBuz);
    if (Math.abs(ing.packagePrice - input.paketFiyati) < 0.0001) throw degisiklikYok(redMetin(dil).paketZaten(cleanName(ing.name), tl(ing.packagePrice, 2)), dil);
    const clear = input.tahminiKalksin ?? true;
    const used = (await activeProductsUsing(db(), [ing.id])).get(ing.id) ?? [];
    const unit = (p: number) => `${tlUnit(p / ing.packageSize)} / ${birimAdi(ing.unit, dil, 1)}`;
    const lines: OpCardLine[] = [
      { label: e.paketFiyati, from: tl(ing.packagePrice, 2), to: tl(input.paketFiyati, 2) },
      { label: e.paket, to: ing.packageDesc ? cleanName(ing.packageDesc, 80) : miktar(ing.packageSize, ing.unit) },
      { label: e.birimFiyat, from: unit(ing.packagePrice), to: unit(input.paketFiyati) },
    ];
    if (ing.isEstimate) lines.push({ label: e.tahmini, from: m.evet, to: yesNo(!clear) });
    lines.push({ label: e.etkilenen, to: used.length ? m.hammadde.aktifUrun(used.length, `${used.slice(0, 5).map((p) => cleanName(productLabel(p), 30)).join(", ")}${used.length > 5 ? "…" : ""}`) : m.hammadde.aktifYok });
    const warnings = [m.hammadde.uyari];
    const change = ing.packagePrice > 0 ? (input.paketFiyati - ing.packagePrice) / ing.packagePrice : null;
    if (change !== null && Math.abs(change) > 0.4) warnings.unshift(m.hammadde.buyuk(pct(change)));
    return {
      card: {
        title: m.hammadde.baslik(cleanName(ing.name), tl(input.paketFiyati, 2)),
        subject: cleanName(ing.name),
        branch: m.isletmeGeneli,
        day: dayText(today(ctx)),
        lines,
        effects: ["maliyet"],
        money: [{ label: e.paketFiyati, delta: input.paketFiyati - ing.packagePrice }],
        undo: m.hammadde.geri,
        undoable: true,
        warnings,
      },
      args: { ingredientId: ing.id, price: input.paketFiyati, clearEstimate: clear },
      before: { packagePrice: ing.packagePrice, isEstimate: ing.isEstimate },
      branch: null,
    };
  },
  async stale(args, before, dil = "tr") {
    const { m, tl } = yazi(dil);
    const now = await ingredientPrice(args.ingredientId);
    if (!now) return m.hammadde.yok;
    return Math.abs(now.packagePrice - before.packagePrice) < 0.0001 ? null : m.hammadde.degisti(tl(now.packagePrice, 2));
  },
};

// ---------------------------------------------------------------- Ürün fiyatı

const productPriceArgs = z.object({ productId: z.number().int().positive(), price: z.number().positive() });
const productPriceBefore = z.object({ price: z.number() });

export async function productPrice(id: number) {
  const [r] = await db().select({ price: s.products.price }).from(s.products).where(eq(s.products.id, id)).limit(1);
  return r?.price ?? null;
}

/**
 * Şube fiyatı (docs/FIYATLAR.md › Şube fiyatı): siteye bağlı ürünün boyunun, şube fiyatı yazılabilen her şubedeki
 * durumu (sitenin son okumasının kopyasından; siteye gidilmez). Seçenek kalemi ve bağlı olmayan ürün şubeye göre
 * fiyatlanmaz: boş.
 */
async function branchPriceFacts(siteMenuId: string | null, slot: SiteMenuSlot | null, ctx: PreviewCtx): Promise<{ branch: BranchRow; facts: BranchSlotFacts }[]> {
  if (!siteMenuId || !slot || OPTION_MENU_ITEM_IDS.includes(siteMenuId)) return [];
  // Fiyat Türkiye'nin menüsünündür: yabancı para birimli şubenin fiyatı bu kartta yazılmaz (P6)
  const targets = branchPriceTargets(ctx.branches.filter(anaParaSubesi));
  if (!targets.length) return [];
  const [snapshot, prices] = await Promise.all([readSiteSnapshot(), readBranchPrices()]);
  const item = snapshot.items.find((i) => i.id === siteMenuId);
  if (!item) return [];
  const t = ctx.now.getTime();
  return targets.map((branch) => ({ branch, facts: branchSlotFacts(item, rowsOf(prices.rows, siteMenuId, branch.id), t, slot) }));
}

const productPriceChange: OpPreview<"urun_fiyati_degistir", z.output<typeof productPriceArgs>, z.output<typeof productPriceBefore>> = {
  args: productPriceArgs,
  before: productPriceBefore,
  async preview(input, ctx) {
    const { m, e, dil, tl, pct, dayText } = yazi(ctx.dil);
    const rows = await db()
      .select({ id: s.products.id, name: s.products.name, size: s.products.size, price: s.products.price, siteMenuId: s.products.siteMenuId, siteMenuSlot: s.products.siteMenuSlot })
      .from(s.products)
      .where(eq(s.products.active, true));
    const p = pickProduct(rows, input.urun, input.boy, "Adını ara ile bulun.", dil);
    if (Math.abs(p.price - input.yeniFiyat) < 0.005) throw new KartReddi(m.degisiklikYok(m.fiyat.zaten(cleanName(productLabel(p)), tl(p.price, 2))));
    const model = await loadModel();
    const calc = model.products.find((x) => x.product.id === p.id);
    const st = model.settings;
    // Birim ekonominin tek kaynağı (engine.ts › priceEconomics); maliyet yoksa ya da net ≤ 0 ise "–"
    const marginAt = (price: number) => {
      if (!calc || !calc.cost) return null;
      const e = priceEconomics(price, calc.cost, st);
      return e.net > 0 ? e.margin : null;
    };
    // Para etkisi: fiyat farkı ve (reçete varsa) satış başına net kâr farkı (KDV ve kart komisyonu sonrası), aynı motorla
    const money: OpMoney[] = [{ label: m.fiyat.paraSatis, delta: input.yeniFiyat - p.price }];
    if (calc?.cost) {
      money.push({ label: m.fiyat.paraNet, delta: priceEconomics(input.yeniFiyat, calc.cost, st).unitProfit - priceEconomics(p.price, calc.cost, st).unitProfit });
    }
    const change = p.price > 0 ? (input.yeniFiyat - p.price) / p.price : null;
    const linked = p.siteMenuId !== null;
    // Menü ortak, kasa şube başına (şube kapsamı A3): değişiklik her açık kasanın Kasaya işle listesine düşer. Kasaların
    // bugünkü türü (Fiyatlar › Kasaya işle ile aynı kural): AsilPOS gününde bağlı olmayan ürün de listeye düşer, AsilPOS'ta
    // yerel ürünse fiyat orada elle değişir
    const switchDays = await asilposSwitchDaysOf(db());
    // Menü ve fiyat Türkiye'nindir: kasalar ana para birimindeki kasalar (P6; yabancı para birimli şubenin kataloğu ayrı)
    const tills = toplamaSubeleri(ctx.branches).map((b) => branchTill(switchDays, b.id, ctx.now, ctx.branches));
    const asilposTill = tills.some((t) => t.asilpos);
    const modposTill = !tills.length || tills.some((t) => !t.asilpos);
    const lines: OpCardLine[] = [
      { label: e.satisFiyati, from: tl(p.price, 2), to: `${tl(input.yeniFiyat, 2)}${change !== null ? ` (${change >= 0 ? "+" : ""}${pct(change)})` : ""}` },
      { label: e.birimMaliyet, to: calc?.cost ? tl(calc.cost, 2) : m.fiyat.receteYok },
      { label: e.marj, from: marginAt(p.price) === null ? "–" : pct(marginAt(p.price)), to: marginAt(input.yeniFiyat) === null ? "–" : pct(marginAt(input.yeniFiyat)) },
      { label: e.siteMenusu, to: linked ? m.fiyat.bagli : m.fiyat.bagliDegil },
    ];
    const warnings = linked
      ? [
          m.fiyat.siteOnce,
          m.fiyat.asilposSiteden,
        ]
      : asilposTill
        ? [
            modposTill
              ? m.fiyat.ikiKasa
              : m.fiyat.yalnizAsilpos,
          ]
        : [m.fiyat.yalnizEski];
    if (change !== null && Math.abs(change) > 0.3) warnings.unshift(m.fiyat.buyuk(pct(change)));
    // Şube fiyatı: kart tabanı (sitenin kalemi, products.price) değiştirir. Kendi fiyatı olan şubede fiyat değişmez; kart
    // bunu satır satır söyler, açık ekranın şubesi kendi fiyatlıysa en başta uyarır. Şubenin fiyatı asistanla değişmez
    // (Fiyatlar › Şube fiyatı; rehber "sube-fiyati")
    const facts = linked ? await branchPriceFacts(p.siteMenuId, p.siteMenuSlot, ctx) : [];
    const own = facts.filter((f) => f.facts.own);
    for (const f of own) {
      lines.push({ label: m.fiyat.subedeSatir(f.branch.name), from: tl(f.facts.priceMinor / 100, 2), to: m.fiyat.subeFiyati(tl(f.facts.priceMinor / 100, 2)) });
    }
    for (const f of facts) {
      const next = f.facts.planned[0];
      if (!next) continue;
      warnings.push(
        next.priceMinor === null
          ? m.fiyat.planliTaban(m.fiyat.subede(f.branch.name), effectiveFromText(next.effectiveFrom, dil))
          : m.fiyat.planli(m.fiyat.subede(f.branch.name), effectiveFromText(next.effectiveFrom, dil), tl(next.priceMinor / 100, 2)),
      );
    }
    const shown = own.find((f) => f.branch.id === ctx.scope);
    if (shown) {
      warnings.unshift(
        m.fiyat.kendiFiyati(shown.branch.name, genitive(shown.branch.name, dil), m.fiyat.subede(shown.branch.name), tl(shown.facts.priceMinor / 100, 2)),
      );
    } else if (own.length) {
      warnings.push(m.fiyat.kalir(own.map((f) => f.branch.name).join(", ")));
    }
    return {
      card: {
        title: m.fiyat.baslik(cleanName(productLabel(p)), tl(input.yeniFiyat, 2)),
        subject: cleanName(productLabel(p)),
        branch: own.length ? m.fiyat.taban(own.map((f) => f.branch.name).join(", ")) : m.butunSubeler,
        day: dayText(today(ctx)),
        lines,
        effects: linked ? ["site", "asilpos", "modpos"] : [...(asilposTill ? (["asilpos"] as const) : []), ...(modposTill ? (["modpos"] as const) : [])],
        money,
        undo: m.fiyat.geri,
        undoable: true,
        warnings,
      },
      args: { productId: p.id, price: input.yeniFiyat },
      before: { price: p.price },
      branch: null,
      // Birim maliyet ve marj reçetedeki hammaddelerin şimdiki fiyatıyla: planda onları değiştiren adım varsa kart uyarır
      reads: [...new Set((calc?.lines ?? []).map((l) => `hammadde:${l.item.ingredientId}`))],
    };
  },
  async stale(args, before, dil = "tr") {
    const { m, tl } = yazi(dil);
    const now = await productPrice(args.productId);
    if (now === null) return m.fiyat.yok;
    return Math.abs(now - before.price) < 0.005 ? null : m.fiyat.degisti(tl(now, 2));
  },
};

// ---------------------------------------------------------------- Şubenin para birimi (PN10)

/**
 * Hazır ekrana yazan kartın (kasadan çıkan, harcama) para birimi kuralları (docs/PARA-BICIMI.md › PN10): tutar kaydın
 * şubesinin biçimiyle (Türk lirasında bugünkü işlevlerin kendisi: Türkiye kartı bayt bayt aynı), kesirsiz para biriminde
 * küsurat reddedilir (kartın gösterdiği yazılanla aynı olsun; yazım da reddeder). Fiş fotoğrafı yabancı şubede de eklenir:
 * kartın fiş okuması kaydın şubesinin parasıyla kurulur (`receiptPart` › chatReceipt; src/server/assistant-ops/receipt.ts)
 */
/** Panelin tanımadığı para birimli şube: biçimleyici tutarın yerine "—" yazardı; tutarı görünmeyen kart onaylanmasın */
export const PARA_TANINMIYOR: string = onizlemeMetin.tr.paraTaninmiyor;

function kartParasi(para: ParaBicimi, tutar: number, dil: Dil): void {
  if (!para.bilinen) throw new KartReddi(onizlemeMetin(dil).paraTaninmiyor);
  if (kesirAsar(tutar, para)) throw new KartReddi(cozHata(KESIRSIZ_TUTAR, dil));
}

/** Para etkisi satırının birimi: yalnız ana para birimi olmayan şubede yazılır (Türkiye kartının satırı değişmez) */
const paraBirimiAlani = (para: ParaBicimi): Pick<OpMoney, "birim"> => (yabanciParada(para.birim) ? { birim: para.kod } : {});

// ---------------------------------------------------------------- Kasadan çıkan

/**
 * Sohbete eklenen fiş (docs/ASISTAN-ISLEMLER.md › Fiş fotoğrafı): kimlik ve sahibi (bayatlık denetimi için), fişten
 * okunan tarih, numara ve KDV. Eski planlarda yok (alan isteğe bağlı): fotoğrafsız kart
 */
const receiptArgs = z
  .object({
    photoId: z.number().int().positive(),
    ownerId: z.number().int().positive(),
    receiptDate: z.string().nullable(),
    receiptNo: z.string().max(40).nullable(),
    vat: z.number().min(0).nullable(),
  })
  .nullable()
  .optional();
type ReceiptArgs = NonNullable<z.output<typeof receiptArgs>>;

/**
 * Modelin verdiği fiş kimliği: denetlenir, okunur; kartın satırı, uyarıları ve plana giden fiş alanları. `toExpenses`:
 * kasadan çıkan Aylık harcamalar'a da yazılıyor; giderin günü yazımın kuralıyla (`expenseDateFor`) hesaplanır, uyarıya
 * girer ve döner (kartın satırı ve para etkisi aynı değeri kullanır). Yazılmıyorsa `expenseDay` null. `sube`: kaydın
 * şubesi (işletme geneli harcamada null): okuma ve uyarıların tutarı onun parasıyla, kartın tutarıyla aynı biçimde
 */
async function receiptPart(photoId: number | undefined, ctx: PreviewCtx, sube: FisSubesi, card: { amount: number; day: string | null; toExpenses?: boolean }) {
  if (!photoId) return null;
  const { m, e, dil, dateTR } = yazi(ctx.dil);
  // Şubelerle sınırlı yöneticide fiş kapalı (alan ona gösterilmez; model yine de verirse): numaraya bakılmadan ret
  if (kapsamliKisiOf()) throw new KartReddi(sinirMetin(dil).kapali);
  const r = await chatReceipt(ctx.userId, photoId, sube, ctx.now, dil);
  const args: ReceiptArgs = { photoId, ownerId: ctx.userId, receiptDate: r.facts.receiptDate, receiptNo: r.facts.receiptNo, vat: r.facts.vat };
  const line: OpCardLine = { label: e.fis, to: r.facts.receiptDate ? m.fis.ekliTarih(dateTR(r.facts.receiptDate)) : m.fis.ekli };
  const expenseDay = card.toExpenses && card.day ? expenseDateFor(card.day, r.facts.receiptDate) : null;
  return { args, line, docType: r.facts.docType, expenseDay, parasut: r.parasut, warnings: receiptCardWarnings(r.facts, { amount: card.amount, day: card.day, expenseDay }, r.para, dil) };
}

const cashOutArgs = z.object({
  branchId: z.string().min(1).max(24),
  date: z.string(),
  kind: z.enum(["harcama", "teslim"]),
  amount: z.number().positive(),
  store: z.string().max(60).nullable(),
  description: z.string().max(200).nullable(),
  docType: z.enum(["fis", "e_arsiv", "fatura", "yok"]),
  categoryId: z.number().int().positive().nullable(),
  toExpenses: z.boolean(),
  /** Kart "gider karar bekler" dediyse (giderin ayı kapalı); yoksa gider ayın rakamına sayılır demiştir */
  giderBekler: z.literal(true).optional(),
  receipt: receiptArgs,
});

async function reportEntered(date: string, branchId: string): Promise<boolean> {
  const [r] = await db()
    .select({ id: s.cashReports.id })
    .from(s.cashReports)
    .where(and(eq(s.cashReports.date, date), eq(s.cashReports.branchId, branchId)))
    .limit(1);
  return Boolean(r);
}

async function activeCategories() {
  return db().select({ id: s.expenseCategories.id, name: s.expenseCategories.name }).from(s.expenseCategories).where(eq(s.expenseCategories.active, true));
}

const pickCategory = (rows: Awaited<ReturnType<typeof activeCategories>>, name: string, dil: Dil = "tr") =>
  pickByName(rows, name, (c) => c.name, "Gider kategorisi", "Kategoriler Aylık harcamalar › Kategoriler'de.", { field: "kategori", text: onizlemeMetin(dil).soru.kategori, gosterilen: (c, d) => kayitliKategori(c.name, d) }, dil);

const cashOutAdd: OpPreview<"kasadan_cikan_ekle", z.output<typeof cashOutArgs>, z.output<typeof emptyBefore>> = {
  args: cashOutArgs,
  before: emptyBefore,
  async preview(input, ctx) {
    const { m, e, dil, dayText, monthLabel, yesNo } = yazi(ctx.dil);
    const b = physicalBranch(input.sube, ctx.scope, ctx.branches, "islem:kasadan_cikan_ekle", dil);
    // Kaydın şubesinin para birimi (PN10): yazım da şubeninkiyle (saveCashOut › kayitParasi)
    const para = paraDilde(subeParasi(b), dil);
    kartParasi(para, input.tutar, dil);
    const date = businessDate(ctx.now);
    if (await reportEntered(date, b.id)) {
      throw new KartReddi(m.kasa.raporVar(b.name, dayText(date), `/panel/kasa?gun=${date}`));
    }
    const teslim = input.tur === "teslim";
    if (teslim && input.harcamalaraYaz) throw new ToolInputError("Teslim (birine verilen para) Aylık harcamalar'a yazılmaz; harcamalaraYaz false olmalı.");
    if (teslim && input.fisFotografi) throw new ToolInputError("Fiş fotoğrafı yalnız alışverişe (tür harcama) eklenir; teslimde fiş olmaz.");
    const receipt = await receiptPart(input.fisFotografi, ctx, b, { amount: input.tutar, day: date, toExpenses: input.harcamalaraYaz });
    // Aylık harcamalar'daki giderin günü yazımınkiyle aynı kural (cash-outs/write.ts): fiş kasanın gününden en çok 3 gün
    // önceyse fişin günü. Kartın gider satırı o günün ayını söyler (2 Ocak'ta 31 Aralık fişi Aralık'ın gideridir)
    const expenseDay = receipt?.expenseDay ?? date;
    // Fişin ayı kapalıysa kasa satırı yine yazılır (para bugün çıktı), gider karar bekler: ayın rakamına eklenmiş gibi söylenmez
    const bekler = input.harcamalaraYaz ? await kapaliAy(expenseDay, dil) : null;
    const giderSayilir = input.harcamalaraYaz && !bekler;
    const pastMonth = bekler ? [m.kasa.kapaliAy(bekler)] : input.harcamalaraYaz && monthOf(expenseDay) < monthOf(date) ? [m.kasa.gecmisAy(monthLabel(monthOf(expenseDay)))] : [];
    // Fotoğraflı satırın belgesi okunandan (belgesiz denmişse fiş): kasa formu da fişli satırı "Belgesiz" yazmaz
    const docType = receipt ? (input.belge === "yok" ? (receipt.docType ?? "fis") : input.belge) : input.belge;
    if (input.harcamalaraYaz && !input.kategori) {
      const names = (await activeCategories()).map((c) => c.name).sort((x, y) => x.localeCompare(y, "tr"));
      throw new QuestionError("Aylık harcamalar'a yazılacaksa gider kategorisi gerekli; kullanıcıya sor.", question("kategori", m.soru.kategori, names.map((n) => option(kayitliKategori(n, dil)))));
    }
    const cat = !teslim && input.kategori ? pickCategory(await activeCategories(), input.kategori, dil) : null;
    // Şubenin bu günü AsilPOS'taysa kasadan çıkan AsilPOS'ta girilir (docs/ASILPOS.md, KASA-RAPORU.md): panelden eklenen
    // satır AsilPOS'un nakit sayımına girmez; aynı tür ve tutarda AsilPOS hareketi gün sonunda bu satırı sahiplenir
    const asilposDay = isAsilposDay(date, await loadBranchSwitchDay(b.id, db()));
    const warnings = asilposDay
      ? [m.kasa.asilposGunu(b.name), m.kasa.toplam]
      : [m.kasa.toplamGitmez];
    const lines: OpCardLine[] = [
      { label: e.kasa, to: b.name },
      { label: e.gun, to: dayText(date) },
      { label: e.tur, to: teslim ? m.kasa.teslim : m.kasa.alisveris },
      { label: e.tutar, to: para.tl(input.tutar, 2) },
    ];
    const store = plainText(input.yer);
    const description = plainText(input.aciklama);
    if (store) lines.push({ label: teslim ? e.kime : e.yer, to: store });
    if (description) lines.push({ label: e.neAlindi, to: description });
    lines.push({ label: e.belge, to: m.kasa.belge[docType] });
    if (receipt) lines.push(receipt.line);
    if (cat) lines.push({ label: e.kategori, to: cleanName(kayitliKategori(cat.name, dil)) });
    lines.push({ label: e.harcamalara, to: yesNo(input.harcamalaraYaz) });
    if (input.harcamalaraYaz && expenseDay !== date) lines.push({ label: e.giderinGunu, to: m.kasa.fisinGunu(dayText(expenseDay)) });
    return {
      card: {
        title: m.kasa.baslik(b.name, para.tl(input.tutar, 2)),
        subject: cleanName(store ?? description ?? (teslim ? m.kasa.teslimKisa : m.kasa.alisveris), 60),
        branch: b.name,
        day: dayText(date),
        lines,
        effects: giderSayilir ? ["kasa", "gelirGider"] : ["kasa"],
        money: [
          { label: m.kasa.nakit(b.name), delta: -input.tutar, month: monthOf(date), ...paraBirimiAlani(para) },
          ...(giderSayilir ? [{ label: m.kasa.gideri(monthLabel(monthOf(expenseDay))), delta: input.tutar, month: monthOf(expenseDay), ...paraBirimiAlani(para) }] : []),
        ],
        undo: m.kasa.geri,
        undoable: false,
        warnings: [...(receipt?.warnings ?? []), ...pastMonth, ...warnings],
        ...(receipt ? { photoId: receipt.args.photoId } : {}),
      },
      args: {
        branchId: b.id,
        date,
        kind: input.tur,
        amount: input.tutar,
        store,
        description,
        docType,
        categoryId: cat?.id ?? null,
        toExpenses: input.harcamalaraYaz,
        ...(bekler ? { giderBekler: true as const } : {}),
        receipt: receipt?.args ?? null,
      },
      before: {},
      branch: b.id,
    };
  },
  async stale(args, _before, dil = "tr") {
    const { kasa: m } = onizlemeMetin(dil);
    if (businessDate(new Date()) !== args.date) return m.gunDegisti;
    if (await reportEntered(args.date, args.branchId)) return m.raporGirildi;
    const ay = await kapanisDegisti(args, dil);
    if (ay) return ay;
    return args.receipt ? chatReceiptStale(args.receipt.ownerId, args.receipt.photoId, dil) : null;
  },
};

// ---------------------------------------------------------------- Harcama (gider)

const expenseArgs = z.object({
  categoryId: z.number().int().positive(),
  date: z.string(),
  amount: z.number().positive(),
  paymentMethod: z.enum(["nakit", "kart", "havale", "diger"]).nullable(),
  description: z.string().max(200).nullable(),
  /** Önizlemede çözülen şube (null: işletme geneli, kullanıcı açıkça söyledi); eski bekleyen kartta yok: seçili şubeye yazılır */
  branchId: z.string().nullable().optional(),
  receipt: receiptArgs,
});

const expenseAdd: OpPreview<"harcama_ekle", z.output<typeof expenseArgs>, z.output<typeof emptyBefore>> = {
  args: expenseArgs,
  before: emptyBefore,
  async preview(input, ctx) {
    const { m, e, dil, dayText, monthLabel } = yazi(ctx.dil);
    if (input.tarih > latestDay(ctx)) throw new KartReddi(m.harcama.ileri);
    const kapali = await kapaliAyaHarcama(input.tarih, dil);
    if (kapali) throw new KartReddi(kapali);
    const eb = expenseBranch(input.sube, ctx.scope, ctx.branches, "islem:harcama_ekle", dil);
    // Kaydın şubesinin para birimi (PN10; işletme geneli kayıt ana para biriminde): yazım da (saveExpenseEntry › ayniParaKaydi)
    const para = paraDilde(eb.branchId ? subeninParasi(ctx.branches, eb.branchId) : ANA_PARA_BICIMI, dil);
    kartParasi(para, input.tutar, dil);
    const cat = pickCategory(await activeCategories(), input.kategori, dil);
    const kategoriAdi = cleanName(kayitliKategori(cat.name, dil));
    const lines: OpCardLine[] = [
      { label: e.kategori, to: kategoriAdi },
      { label: e.tutar, to: para.tl(input.tutar, 2) },
      { label: e.gun, to: dayText(input.tarih) },
      { label: e.odemeSekli, to: input.odemeSekli ? m.harcama.sekil[input.odemeSekli] : m.belirtilmedi },
      { label: e.sube, to: eb.label },
    ];
    const description = plainText(input.aciklama);
    if (description) lines.push({ label: e.aciklama, to: description });
    const receipt = await receiptPart(input.fisFotografi, ctx, eb.branchId ? (ctx.branches.find((x) => x.id === eb.branchId) ?? null) : null, { amount: input.tutar, day: input.tarih });
    if (receipt) {
      lines.push(receipt.line);
      if (receipt.args.vat !== null) lines.push({ label: e.kdvFisten, to: para.tl(receipt.args.vat, 2) });
    }
    const pastMonth = input.tarih.slice(0, 7) < today(ctx).slice(0, 7) ? [m.harcama.gecmisAy] : [];
    // Fatura ve e-Arşiv Paraşüt'ten de gelir: Aylık harcamalar'a ikinci kez yazılmasın (kasanın fiş formuyla aynı uyarı).
    // Paraşüt'ün olmadığı şubenin kaydında (şubenin profilinden; receipt.ts fisOkumaKapsami) uyarı yok: fatura başka yerden gelmez
    const invoice = receipt?.parasut && (receipt.docType === "fatura" || receipt.docType === "e_arsiv") ? [m.harcama.fatura] : [];
    return {
      card: {
        title: m.harcama.baslik(kategoriAdi, para.tl(input.tutar, 2)),
        subject: kategoriAdi,
        branch: eb.label,
        day: dayText(input.tarih),
        lines,
        effects: ["gelirGider"],
        money: [{ label: m.harcama.gideri(monthLabel(monthOf(input.tarih)), eb.label), delta: input.tutar, month: monthOf(input.tarih), ...paraBirimiAlani(para) }],
        undo: m.harcama.geri,
        undoable: false,
        warnings: [...invoice, ...(receipt?.warnings ?? []), ...pastMonth],
        ...(receipt ? { photoId: receipt.args.photoId } : {}),
      },
      args: { categoryId: cat.id, date: input.tarih, amount: input.tutar, paymentMethod: input.odemeSekli ?? null, description, branchId: eb.branchId, receipt: receipt?.args ?? null },
      before: {},
      branch: eb.scope,
    };
  },
  async stale(args, _before, dil = "tr") {
    const [c] = await db().select({ active: s.expenseCategories.active }).from(s.expenseCategories).where(eq(s.expenseCategories.id, args.categoryId)).limit(1);
    if (!c?.active) return onizlemeMetin(dil).harcama.kategoriYok;
    const kapali = await kapaliAyaHarcama(args.date, dil);
    if (kapali) return kapali;
    return args.receipt ? chatReceiptStale(args.receipt.ownerId, args.receipt.photoId, dil) : null;
  },
};

// ---------------------------------------------------------------- Zayi / ikram

/** Kartın ekranı şubenin tipinde kapalıysa kart açılmaz; eylemin kapısıyla (ekranAcikOlmali) aynı kural ve aynı metin */
function tipKapisi(href: string, b: BranchRow, dil: Dil): void {
  if (!ekranTipteAcik(href, b)) throw new KartReddi(tipKapaliMetni(tipliEkran(href)!, dil).baslik);
}

const wasteArgs = z.object({
  date: z.string(),
  kind: z.enum(["zayi", "ikram"]),
  productId: z.number().int().positive().nullable(),
  ingredientId: z.number().int().positive().nullable(),
  qty: z.number().positive().max(10_000),
  reason: z.string().max(60).nullable(),
  /** Kartın şubesi, formun gönderdiği gibi: bu arada kapanan şubeye yazılmaz. Sürümden önce açılmış bekleyen kartta yok */
  branchId: z.string().min(1).max(24).optional(),
});

const wasteAdd: OpPreview<"zayi_ikram_ekle", z.output<typeof wasteArgs>, z.output<typeof ayHali>> = {
  args: wasteArgs,
  before: ayHali,
  async preview(input, ctx) {
    const { m, e, dil, dayText, miktar, num } = yazi(ctx.dil);
    const b = physicalBranch(input.sube, ctx.scope, ctx.branches, "islem:zayi_ikram_ekle", dil);
    tipKapisi("/panel/zayi", b, dil);
    const date = input.tarih ?? businessDate(ctx.now);
    if (date > businessDate(ctx.now)) throw new KartReddi(redMetin(dil).zayiIleri);
    let target: { productId: number | null; ingredientId: number | null; name: string; unit: string };
    if (input.urun) {
      const rows = await db().select({ id: s.products.id, name: s.products.name, size: s.products.size }).from(s.products).where(eq(s.products.active, true));
      const p = pickProduct(rows, input.urun, input.boy, "Adını ara ile bulun.", dil);
      if (!Number.isInteger(input.miktar)) throw new KartReddi(redMetin(dil).zayiAdet);
      target = { productId: p.id, ingredientId: null, name: productLabel(p), unit: "adet" };
    } else {
      const rows = await db()
        .select({ id: s.ingredients.id, name: s.ingredients.name, unit: s.ingredients.unit, countUnit: s.ingredients.countUnit })
        .from(s.ingredients)
        .where(eq(s.ingredients.active, true));
      const i = pickByName(rows, input.hammadde!, (r) => r.name, "Hammadde", "Adını ara ile bulun.", { field: "hammadde", text: m.soru.hammadde }, dil);
      target = { productId: null, ingredientId: i.id, name: i.name, unit: i.countUnit ?? i.unit };
    }
    // AsilPOS gününün ürün ikramı kasada işaretlenir: eylemin reddedeceği kart açılmaz (eylemle aynı işlev, salt okur)
    const ikramReddi = await asilposIkramRefusal(db(), { date, kind: input.tur, productId: target.productId }, b.id, ctx.now, "kart");
    if (ikramReddi) throw new KartReddi(redMetin(dil).kartYok(ikramReddi[dil]));
    const kindLabel = input.tur === "zayi" ? m.zayi.zayi : m.zayi.ikram;
    const lines: OpCardLine[] = [
      { label: e.sube, to: b.name },
      { label: e.gun, to: dayText(date) },
      { label: e.tur, to: kindLabel },
      { label: target.productId ? e.urun : e.hammadde, to: cleanName(target.name) },
      { label: e.miktar, to: miktar(input.miktar, target.unit) },
    ];
    const reason = plainText(input.neden);
    if (reason) lines.push({ label: e.neden, to: reason });
    const kapali = await kapaliAy(date, dil);
    return {
      card: {
        title: m.zayi.baslik(kindLabel, cleanName(target.name), miktar(input.miktar, target.unit)),
        subject: cleanName(target.name),
        branch: b.name,
        day: dayText(date),
        lines,
        effects: ["stok"],
        undo: m.zayi.geri,
        undoable: false,
        warnings: [...(kapali ? [m.ay.kapali(kapali)] : []), ...(target.ingredientId ? [m.zayi.birim(birimAdi(target.unit, dil))] : [])],
      },
      args: { date, kind: input.tur, productId: target.productId, ingredientId: target.ingredientId, qty: input.miktar, reason, branchId: b.id },
      before: { kapali: kapali !== null },
      branch: b.id,
      kapaliAy: kapali !== null,
      soz: { tur: input.tur, miktar: { sayi: num(input.miktar, 3), birim: target.unit } },
    };
  },
  stale: (args, before, dil = "tr") => ayKapandi(args.date, before, dil),
};

// ---------------------------------------------------------------- Mal girişi (ST1-7)

const stockEntryArgs = z.object({
  branchId: z.string().min(1).max(24),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  ingredientId: z.number().int().positive(),
  qty: z.number().positive().max(1_000_000),
  unit: z.string().min(1).max(12),
  factor: z.number().positive().max(1_000_000),
  supplier: z.string().max(120).nullable(),
});

/** Eylemin iletisi cümle olarak (sonunda nokta yoksa eklenir) */
const sentence = (t: string) => (/[.!?]$/.test(t) ? t : `${t}.`);

/**
 * Faturasız malın girişi (Stok sayımı › Mal girişi): tek malzeme, tutarsız (son alış fiyatıyla değerlenir). Birim formun
 * önerdikleri (`entryUnits`: sayım birimi ya da malzemenin kendi birimi). Eylemin reddedeceği güne kart açılmaz: gün kuralı
 * (`entryDayIssue`: ileri gün, 62 günden eski) ve dönem (`periodsIssue`: mühürlü dönem, açık dönemin başından önce) eylemin ve
 * yazım çekirdeğinin sorduğu işlevlerden (salt okur); onayda eylem (`addStockEntries`) yetkiyi, günü, dönemi ve mührü kilidin içinde yeniden denetler.
 * Formun "faturası gelen malı yazmayın" uyarısı kartta da (`entryInvoiceWarning`, okuma); o gün o malzemenin fatura kalemi
 * deftere girdiyse formun satır uyarısı da (`entryInvoiceLineDays`, ST1-4c (6); engel değil). Kapalı ay zayideki gibi: kart söyler,
 * kart açıkken kapanırsa kart yeniden istenir
 */
const stockEntryAdd: OpPreview<"mal_girisi_ekle", z.output<typeof stockEntryArgs>, z.output<typeof ayHali>> = {
  args: stockEntryArgs,
  before: ayHali,
  async preview(input, ctx) {
    const { m, e, dil, dayText, miktar, num } = yazi(ctx.dil);
    const b = physicalBranch(input.sube, ctx.scope, ctx.branches, "islem:mal_girisi_ekle", dil);
    tipKapisi("/panel/sayim/mal-girisi", b, dil);
    const date = input.tarih ?? businessDate(ctx.now);
    // Gün kuralı eylemle aynı işlevden (ileri gün, 62 günden eski); kart yalnız yöneticiye açıldığı için yöneticinin kuralı
    const dayIssue = entryDayIssue(date, businessDate(ctx.now), "giris", dil);
    if (dayIssue) throw new KartReddi(redMetin(dil).kartYok(sentence(dayIssue)));
    const rows = await db()
      .select({ id: s.ingredients.id, name: s.ingredients.name, unit: s.ingredients.unit, countUnit: s.ingredients.countUnit })
      .from(s.ingredients)
      .where(eq(s.ingredients.active, true));
    const ing = pickByName(rows, input.hammadde, (r) => r.name, "Malzeme", "Adını ara ile bulun.", { field: "hammadde", text: m.soru.malzeme }, dil);
    const units = entryUnits(ing);
    const unit = input.birim ? units.find((u) => [u.unit, birimAdi(u.unit, "en", 1), birimAdi(u.unit, "en")].some((ad) => foldName(ad) === foldName(input.birim!))) : units[0];
    if (!unit) {
      throw new QuestionError(
        `${cleanName(ing.name)} şu birimlerle girilir: ${units.map((u) => u.unit).join(", ")}. Kullanıcıya hangisi olduğunu sor.`,
        question("birim", m.soru.birim(cleanName(ing.name)), units.map((u) => option(birimAdi(u.unit, dil)))),
      );
    }
    // Dönem: mühürlü dönem ve açık dönemin başından önce (yazım çekirdeğinin kendi ön denetimi, salt okur)
    const period = await periodsIssue(db(), date, [{ id: b.id }]);
    if (period) throw new KartReddi(redMetin(dil).kartYok(sentence(cozHata(period.message, dil))));
    const invoiced = await entryInvoiceWarning(db(), b.id, ctx.now);
    // Panelin formu ve kasanın formuyla aynı okuma
    const sameDay = (await entryInvoiceLineDays(db(), b.id, ctx.now)).includes(invoiceLineKey(date, ing.id));
    const kapali = await kapaliAy(date, dil);
    const supplier = plainText(input.tedarikci);
    const qtyText = miktar(input.miktar, unit.unit);
    const lines: OpCardLine[] = [
      { label: e.sube, to: b.name },
      { label: e.gun, to: dayText(date) },
      { label: e.malzeme, to: cleanName(ing.name) },
      { label: e.miktar, to: qtyText },
      ...(supplier ? [{ label: e.tedarikci, to: supplier }] : []),
      { label: e.tutar, to: m.giris.tutarsiz },
    ];
    return {
      card: {
        title: m.giris.baslik(cleanName(ing.name), qtyText),
        subject: cleanName(ing.name),
        branch: b.name,
        day: dayText(date),
        lines,
        effects: ["stok"],
        undo: m.giris.geri,
        undoable: false,
        warnings: [
          ...(kapali ? [m.ay.kapali(kapali)] : []),
          ...(invoiced ? [m.giris.faturali(b.name)] : []),
          ...(sameDay ? [sameDayInvoiceWarning(dil)] : []),
          m.giris.birim(birimAdi(unit.unit, dil)),
        ],
      },
      args: { branchId: b.id, date, ingredientId: ing.id, qty: input.miktar, unit: unit.unit, factor: unit.factor, supplier },
      before: { kapali: kapali !== null },
      branch: b.id,
      kapaliAy: kapali !== null,
      soz: { miktar: { sayi: num(input.miktar, 3), birim: unit.unit } },
    };
  },
  stale: (args, before, dil = "tr") => ayKapandi(args.date, before, dil),
};

// ---------------------------------------------------------------- Vardiya

const shiftArgs = z.object({
  branchId: z.string().min(1).max(24),
  monday: z.string(),
  ref: z.string().min(3).max(62),
  name: z.string().min(1).max(80),
  changes: z.array(z.object({ date: z.string(), text: z.string().max(120) })).min(1).max(7),
});
const shiftBefore = z.object({ cells: z.array(z.string()).length(7) });

/** Kişinin haftadaki yedi hücresi (kayıttan, taze) */
export async function personCells(branchId: string, monday: string, ref: string): Promise<(ShiftCell | null)[]> {
  const { entries } = await loadShiftEntries(db(), branchId, monday);
  const days = weekDays(monday);
  return days.map((d) => entries.find((e) => e.ref === ref && e.date === d)?.cell ?? null);
}

/** Vardiyanın kişisi; `hint`: aynı adlı ikisini ayıran bilgi, verilen dilde */
type ShiftPerson = { ref: string; name: string; hint: (dil: Dil) => string };

/** Vardiyaya yazılabilen kişiler ve aynı adlı ikisini ayıran bilgi: hesabı ve o haftaki günleri (ücret ve e-posta yazılmaz) */
function peopleOf(week: Pick<ShiftWeek, "rows" | "others">): ShiftPerson[] {
  const planned = (cells: readonly (ShiftCell | null)[], dil: Dil) => {
    const m = onizlemeMetin(dil).vardiya;
    const days = gunKisaltmalari(dil).filter((_, i) => cells[i]);
    return days.length ? m.yazili(days.join(", ")) : m.bos;
  };
  return [
    ...week.rows.map((r) => ({ ref: r.ref, name: r.name, hint: (dil: Dil) => onizlemeMetin(dil).vardiya[r.userId === null ? "hesapsiz" : "hesapli"](planned(r.cells, dil)) })),
    ...week.others.map((o) => ({ ref: userRef(o.id), name: o.name, hint: (dil: Dil) => onizlemeMetin(dil).vardiya.hesapli(planned([], dil)) })),
  ];
}

const pickPerson = (people: readonly ShiftPerson[], name: string, dil: Dil = "tr") =>
  pickByName(people, name, (p) => p.name, "Kişi", "Kişinin adını Vardiya ekranındaki gibi yazın.", { field: "kisi", text: onizlemeMetin(dil).soru.kim(cleanName(name, 40)), detail: (p, d) => p.hint(d) }, dil);

const shiftCells: OpPreview<"vardiya_hucre_yaz", z.output<typeof shiftArgs>, z.output<typeof shiftBefore>> = {
  args: shiftArgs,
  before: shiftBefore,
  async preview(input, ctx) {
    const { m, e, dil } = yazi(ctx.dil);
    askWeek(ctx, input.gunler.map((g) => g.gun), true, [input.kisi]);
    const b = physicalBranch(input.sube, ctx.scope, ctx.branches, "islem:vardiya_hucre_yaz", dil);
    const monday = weekStart(input.gunler[0].gun);
    if (input.gunler.some((g) => weekStart(g.gun) !== monday)) throw new ToolInputError("Günler aynı haftada olmalı (Pazartesi–Pazar); başka haftayı ayrı kartla iste.");
    if (new Set(input.gunler.map((g) => g.gun)).size !== input.gunler.length) throw new ToolInputError("Aynı gün iki kez verildi.");
    const [week, presets] = await Promise.all([loadShiftWeek(db(), { id: b.id, name: b.name }, monday, { roster: true }), loadShiftPresets(b.id, db())]);
    const person = pickPerson(peopleOf(week), input.kisi, dil);
    const days = weekDays(monday);
    const old = await personCells(b.id, monday, person.ref);
    // Bugünkü ekran hesabı: hücre kayıtta yoksa planlanmamış; kişi ızgarada satırı olmayan bir hesapsa da öyle
    const next = [...old];
    const changes: { date: string; text: string }[] = [];
    for (const g of input.gunler) {
      const i = days.indexOf(g.gun);
      const parsed = parseShiftCell(expandShiftAbbr(presets, g.metin, "tr"));
      if (!parsed.ok) throw new ToolInputError(`${dayLong(g.gun, i)}: ${parsed.error}`);
      next[i] = parsed.cell;
      // Yazılan hücre dile bakmaz (kayıttaki yazım); kartın satırı kişinin dilinde
      changes.push({ date: g.gun, text: formatShiftCell(parsed.cell, "tr") });
    }
    const changed = days.flatMap((d, i) => (formatShiftCell(old[i], "tr") !== formatShiftCell(next[i], "tr") || old[i]?.kind !== next[i]?.kind ? [i] : []));
    if (!changed.length) throw NO_CHANGE(`${cleanName(person.name)} için bu günler zaten böyle`);
    const closed = await closedMonthRefusal(changed.map((i) => days[i]), "tr");
    if (closed) throw new ToolInputError(`${closed} Kart açılmadı.`);
    // Müdürün kartında ücret farkı yok (AS1-6; NO_WAGES)
    const { money, note } = ctx.role === "manager" ? NO_WAGES : await partTimeMoney(b, monday, [{ ref: person.ref, name: person.name, old, next }], dil);
    const lines: OpCardLine[] = changed.map((i) => ({
      label: dayLong(days[i], i, dil),
      from: formatShiftCell(old[i], dil) || m.vardiya.planlanmadi,
      to: next[i] ? formatShiftCell(next[i], dil) : m.vardiya.bosaltilacak,
      danger: next[i] === null,
    }));
    lines.push({ label: e.haftalikToplam, from: hoursLabel(rowMinutes({ cells: old }), dil), to: hoursLabel(rowMinutes({ cells: next }), dil) });
    const warnings = [m.vardiya.uyari];
    if (note) warnings.push(note);
    if (changed.some((i) => next[i] === null)) warnings.unshift(m.vardiya.kirmiziGun);
    return {
      card: {
        title: m.vardiya.baslik(cleanName(person.name), b.name, weekLabel(monday, dil)),
        subject: cleanName(person.name),
        branch: b.name,
        day: weekLabel(monday, dil),
        lines,
        effects: ["personel"],
        undo: m.vardiya.geri,
        undoable: true,
        warnings,
        money,
      },
      args: { branchId: b.id, monday, ref: person.ref, name: person.name.slice(0, 80), changes: changes.filter((c) => changed.includes(days.indexOf(c.date))) },
      before: { cells: old.map((c) => formatShiftCell(c, "tr")) },
      branch: b.id,
    };
  },
  async stale(args, before, dil = "tr") {
    const now = (await personCells(args.branchId, args.monday, args.ref)).map((c) => formatShiftCell(c, "tr"));
    if (!now.every((c, i) => c === before.cells[i])) return onizlemeMetin(dil).vardiya.degisti;
    return closedMonthRefusal(args.changes.map((c) => c.date), dil);
  },
};

// ---------------------------------------------------------------- Toplu vardiya (AS1-2)

/*
 * Tek kart, tam fark, tek Geri al (docs/planlar/asistan-2.md § 5; docs/ASISTAN-ISLEMLER.md § 1.7): birden çok kişinin hücreleri
 * TEK saveShiftWeekAction çağrısıyla, tek veritabanı işleminde yazılır (biri yazılamazsa hiçbiri). Plan kişi başına yazılacak
 * yedi hücreyi (`args.rows`) ve kartın gördüğü haftayı (`before.rows`) taşır; kayıt yalnız ondan farklı günlere dokunur, arada
 * başkası değiştirdiyse reddedilir (weekSaveDiff). Kapalı aya düşen gün kartı açmaz; onayda ve Geri al'da yeniden denetlenir.
 */

const batchArgs = z.object({
  branchId: z.string().min(1).max(24),
  monday: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  rows: z
    .array(z.object({ ref: z.string().min(3).max(62), name: z.string().min(1).max(80), cells: z.array(z.string().max(120)).length(7) }))
    .min(1)
    .max(SHIFT_BATCH_MAX),
});
const batchBefore = z.object({
  rows: z.array(z.object({ ref: z.string().min(3).max(62), cells: z.array(z.string().max(120)).length(7) })).min(1).max(SHIFT_BATCH_MAX),
  /** Gün boşaltma: o günün dolu hücreli kişileri (arada o güne yeni kişi yazıldıysa kart bayattır) */
  gun: z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), refs: z.array(z.string().min(3).max(62)).max(SHIFT_BATCH_MAX) }).optional(),
});
type BatchArgs = z.output<typeof batchArgs>;
type BatchBefore = z.output<typeof batchBefore>;

/** Onayda: kartın gördüğü hafta hâlâ aynı mı, kapalı aya düşen gün var mı */
async function batchStale(args: BatchArgs, before: BatchBefore, dil: Dil = "tr"): Promise<string | null> {
  const m = onizlemeMetin(dil).vardiya;
  const now = await weekTexts(args.branchId, args.monday);
  const moved = before.rows.filter((r) => now(r.ref).some((c, i) => c !== r.cells[i]));
  if (moved.length) return m.degistiToplu(moved.length);
  if (before.gun) {
    const i = weekDays(args.monday).indexOf(before.gun.date);
    const dolu = [...(await weekCellsByRef(args.branchId, args.monday))].flatMap(([ref, row]) => (row.cells[i] ? [ref] : [])).sort();
    if (dolu.join("|") !== [...before.gun.refs].sort().join("|")) return m.gunDegisti;
  }
  const seen = new Map(before.rows.map((r) => [r.ref, r.cells]));
  return closedMonthRefusal([...new Set(args.rows.flatMap((r) => changedDates(args.monday, seen.get(r.ref) ?? [], r.cells)))], dil);
}

/** Şubenin vardiyaya yazılabilen kişileri: haftanın satırları ve "Kişi ekle" önerileri (ekranın listesi) */
async function shiftPeople(b: { id: string; name: string }, monday: string) {
  return peopleOf(await loadShiftWeek(db(), { id: b.id, name: b.name }, monday, { roster: true }));
}

const shiftWeekWrite: OpPreview<"vardiya_hafta_yaz", BatchArgs, BatchBefore> = {
  args: batchArgs,
  before: batchBefore,
  async preview(input, ctx) {
    const { m, dil } = yazi(ctx.dil);
    const all = input.kisiler.flatMap((k) => k.gunler.map((g) => g.gun));
    askWeek(ctx, all, true, input.kisiler.map((k) => k.kisi));
    const b = physicalBranch(input.sube, ctx.scope, ctx.branches, "islem:vardiya_hafta_yaz", dil);
    const monday = weekStart(all[0]);
    if (all.some((d) => weekStart(d) !== monday)) throw new ToolInputError("Bütün günler aynı haftada olmalı (Pazartesi–Pazar); başka haftayı ayrı kartla iste.");
    const [people, presets, fresh] = await Promise.all([shiftPeople(b, monday), loadShiftPresets(b.id, db()), weekCellsByRef(b.id, monday)]);
    const days = weekDays(monday);
    const targets: ShiftTarget[] = [];
    for (const k of input.kisiler) {
      const person = pickPerson(people, k.kisi, dil);
      if (targets.some((t) => t.ref === person.ref)) throw new ToolInputError(`${cleanName(person.name)} iki kez verildi; günlerini tek kişide birleştir.`);
      if (new Set(k.gunler.map((g) => g.gun)).size !== k.gunler.length) throw new ToolInputError(`${cleanName(person.name)} için aynı gün iki kez verildi.`);
      const old = fresh.get(person.ref)?.cells ?? Array<ShiftCell | null>(7).fill(null);
      const next = [...old];
      for (const g of k.gunler) {
        const i = days.indexOf(g.gun);
        const parsed = parseShiftCell(expandShiftAbbr(presets, g.metin, "tr"));
        if (!parsed.ok) throw new ToolInputError(`${cleanName(person.name)}, ${dayLong(g.gun, i)}: ${parsed.error}`);
        next[i] = parsed.cell;
      }
      targets.push({ ref: person.ref, name: fresh.get(person.ref)?.name ?? person.name, old, next });
    }
    const plan = await batchPlan(b, monday, targets, "Bu kişilerin bu günleri zaten böyle", ctx.now, undefined, ctx.role !== "manager", dil);
    const n = plan.diff.changed.length;
    return {
      card: {
        title: m.vardiya.baslikToplu(n, b.name, weekLabel(monday, dil)),
        subject: m.kisiHucre(n, plan.diff.cells),
        branch: b.name,
        day: weekLabel(monday, dil),
        lines: plan.diff.lines,
        effects: ["personel"],
        undo: m.vardiya.geriToplu,
        undoable: true,
        warnings: plan.warnings,
        money: plan.money,
      },
      args: plan.args,
      before: plan.before,
      branch: b.id,
    };
  },
  stale: batchStale,
};

const shiftWeekCopy: OpPreview<"vardiya_hafta_kopyala", BatchArgs, BatchBefore> = {
  args: batchArgs,
  before: batchBefore,
  async preview(input, ctx) {
    const { m, dil } = yazi(ctx.dil);
    const b = physicalBranch(input.sube, ctx.scope, ctx.branches, "islem:vardiya_hafta_kopyala", dil);
    const from = weekStart(input.kaynakHafta);
    const monday = weekStart(input.hedefHafta);
    if (from === monday) throw new ToolInputError("Kaynak ve hedef aynı hafta; kopyalanacak bir şey yok.");
    const [source, target, people] = await Promise.all([weekCellsByRef(b.id, from), weekCellsByRef(b.id, monday), shiftPeople(b, monday)]);
    if (![...source.values()].some((r) => r.cells.some(Boolean))) throw new HaftaKopyaReddi(`${weekLabel(from)} haftasının planı boş (${b.name}); kopyalanacak bir şey yok.`, { kod: "kaynakBos", hafta: from });
    // Hesabı artık bu şubede vardiyaya yazılamayan kişi (pasif, başka şubeye kilitli, vardiya rolü değil) kopyalanmaz: geçen
    // haftanın planı onu bugün çalışabilir kılmaz ("Kişi ekle" ve taslakla aynı kural, shiftCandidate)
    const ids = [...source.keys()].flatMap((r) => refUserId(r) ?? []);
    const accounts = ids.length ? await db().select({ id: s.users.id, role: s.users.role, branchId: s.users.branchId, active: s.users.active, subeKapsami: kapsamKimlikleri() }).from(s.users).where(inArray(s.users.id, ids)) : [];
    const sube = await vardiyaSubesi(db(), b.id);
    const allowed = new Set(accounts.filter((u) => u.active && shiftCandidate(u, sube, kapsamliKisiOf())).map((u) => u.id));
    const current = new Map(people.map((p) => [p.ref, p.name]));
    // Kalıcı izin: işe giriş ve ayrılış ayı dışındaki güne kişi yazılmaz (sabah kartı gören yok; sohbette kişi görür)
    const calisir = ctx.standing ? await calismaAyi(b.id, [...source.keys()]) : null;
    const days = weekDays(monday);
    const skipped: string[] = [];
    const ayDisi: string[] = [];
    const targets: ShiftTarget[] = [];
    for (const [ref, row] of source) {
      if (!row.cells.some(Boolean)) continue;
      const uid = refUserId(ref);
      if (uid !== null && !allowed.has(uid)) {
        skipped.push(cleanName(row.name));
        continue;
      }
      const old = target.get(ref)?.cells ?? Array<ShiftCell | null>(7).fill(null);
      let next = ctx.standing ? izinHucreleri(row.cells, old, monday, ctx.now) : row.cells.map((c, i) => c ?? (input.bosOlanlarBosaltilsin ? null : old[i]));
      if (calisir && next.some((c, i) => c && !old[i] && !calisir(ref, days[i]))) {
        ayDisi.push(cleanName(row.name));
        next = next.map((c, i) => old[i] ?? (calisir(ref, days[i]) ? c : null));
      }
      targets.push({ ref, name: uid !== null ? (current.get(ref) ?? row.name) : row.name, old, next });
    }
    const plan = await batchPlan(b, monday, targets, `${weekLabel(monday)} haftası zaten ${weekLabel(from)} gibi`, ctx.now, `Bütün haftayı kopyalamak için Vardiya ekranındaki “Geçen haftayı kopyala”yı kullanın (yalnız boş hücrelere kopyalar)${ctx.standing ? "" : " ya da vardiya_hafta_yaz ile kişi kişi isteyin"}.`, ctx.role !== "manager", dil);
    if (skipped.length) plan.warnings.unshift(skipped.length > 5 ? m.vardiya.kopyalanmayanFazla(skipped.slice(0, 5).join(", "), skipped.length - 5) : m.vardiya.kopyalanmayan(skipped.join(", ")));
    if (ayDisi.length) plan.warnings.unshift(ayDisi.length > 5 ? m.vardiya.ayDisiFazla(ayDisi.slice(0, 5).join(", "), ayDisi.length - 5) : m.vardiya.ayDisi(ayDisi.join(", ")));
    if (!input.bosOlanlarBosaltilsin) plan.warnings.push(m.vardiya.kaynakBos);
    const n = plan.diff.changed.length;
    return {
      card: {
        title: m.vardiya.baslikKopya(weekLabel(from, dil), weekLabel(monday, dil), b.name),
        subject: m.kisiHucre(n, plan.diff.cells),
        branch: b.name,
        day: weekLabel(monday, dil),
        lines: plan.diff.lines,
        effects: ["personel"],
        undo: m.vardiya.geriToplu,
        undoable: true,
        warnings: plan.warnings,
        money: plan.money,
      },
      args: plan.args,
      before: plan.before,
      branch: b.id,
    };
  },
  stale: batchStale,
};

const shiftDayClear: OpPreview<"vardiya_gun_bosalt", BatchArgs, BatchBefore> = {
  args: batchArgs,
  before: batchBefore,
  async preview(input, ctx) {
    const { m, dil } = yazi(ctx.dil);
    askWeek(ctx, [input.gun], true, []);
    const b = physicalBranch(input.sube, ctx.scope, ctx.branches, "islem:vardiya_gun_bosalt", dil);
    const monday = weekStart(input.gun);
    const i = weekDays(monday).indexOf(input.gun);
    const fresh = await weekCellsByRef(b.id, monday);
    const targets: ShiftTarget[] = [...fresh].flatMap(([ref, row]) => (row.cells[i] ? [{ ref, name: row.name, old: row.cells, next: row.cells.map((c, k) => (k === i ? null : c)) }] : []));
    const plan = await batchPlan(b, monday, targets, `${dayLong(input.gun, i)} planda kimse yok`, ctx.now, undefined, ctx.role !== "manager", dil);
    const gun = { date: input.gun, refs: plan.diff.changed.map((t) => t.ref) };
    const n = plan.diff.changed.length;
    return {
      card: {
        title: m.vardiya.baslikBosalt(dayLong(input.gun, i, dil), b.name, n),
        subject: m.kisi(n),
        branch: b.name,
        day: dayLong(input.gun, i, dil),
        lines: plan.diff.lines,
        effects: ["personel"],
        undo: m.vardiya.geriToplu,
        undoable: true,
        warnings: plan.warnings,
        money: plan.money,
      },
      args: plan.args,
      before: { ...plan.before, gun },
      branch: b.id,
    };
  },
  stale: batchStale,
};

// ---------------------------------------------------------------- Personel (AS1-5)

/**
 * Personel kartlarının "bu ay"ı: Türkiye saatiyle takvim ayı, Maaşlar ekranı ve dar eylemlerle (hireStaff, setStaffPay,
 * endStaff: currentMonthTR) aynı saat. İş gününün ayı değil: ayın 1'inde gece yarısından sonra kart bir önceki aya yazmaz
 */
const thisMonth = (ctx: PreviewCtx) => currentMonthTR(ctx.now);
/** Aydan aya (ikisi dahil); `to` önceyse boş */
function monthSpan(from: string, to: string): string[] {
  const out: string[] = [];
  for (let m = from; m <= to && out.length < 240; m = shiftMonth(m, 1)) out.push(m);
  return out;
}
/** Kapalı ay denetimi ayın ilk günüyle (docs/DONEM-KAPANISI.md: kapalı ayın her günü kapalıdır) */
const closedMonths = (months: readonly string[], dil: Dil = "tr") => closedMonthRefusal(months.map((m) => `${m}-01`), dil);
/** Ücret satırı: kişiye bağlı, yalnız kartta (modele giden özette değeri yazılmaz) */
const payLine = (tl: ParaBicimi["tl"], label: string, to: number, from?: number): OpCardLine => ({ label, ...(from === undefined ? {} : { from: tl(from, 2) }), to: tl(to, 2), personal: true });

/** Seçenekte kişiyi ayıran bilgi: şube, çalışma türü, başladığı ay (tutar yazılmaz) */
function staffHint(r: StaffRow, branches: readonly BranchRow[], dil: Dil = "tr"): string {
  const { m: { personel: m }, monthLabel } = yazi(dil);
  const b = branches.find((x) => x.id === r.branchId)?.name ?? m.subesiz;
  const kind = m.tur[r.kind] ?? r.kind;
  const range = [r.startMonth ? m.basladi(monthLabel(r.startMonth)) : null, r.endMonth ? m.sonAy(monthLabel(r.endMonth)) : null].filter(Boolean).join(", ");
  return [b, kind, range].filter(Boolean).join(", ");
}

/**
 * Kartın kişisi: şube verildiyse ya da panelde bir şube seçiliyse o şubenin Maaşlar satırlarında, "Tümü"de Türk lirası
 * şubelerinin hepsinde (aynı adlı iki kişi şubesiyle ayrılır). `keep`: kartın değiştirebileceği satırlar (ayrılmış kişinin
 * eski kaydı aday olmaz). Kişinin şubesinin para kapısı da burada
 */
async function pickStaff(input: { sube?: string; kisi: string }, ctx: PreviewCtx, cikti: CiktiAdi, keep: (r: StaffRow) => boolean, hint: string): Promise<{ row: StaffRow; branch: BranchRow }> {
  const all = toplamaSubeleri(ctx.branches);
  const scoped = !!input.sube || all.some((b) => b.id === ctx.scope);
  const pool = scoped ? [physicalBranch(input.sube, ctx.scope, ctx.branches, cikti, ctx.dil)] : all;
  const rows = (await staffOfBranches(pool.map((b) => b.id))).filter(keep);
  const row = pickByName(rows, input.kisi, (r) => r.name, "Kişi", hint, { field: "kisi", text: onizlemeMetin(ctx.dil ?? "tr").soru.kim(cleanName(input.kisi, 40)), detail: (r, d) => staffHint(r, ctx.branches, d) }, ctx.dil);
  const branch = ctx.branches.find((b) => b.id === row.branchId);
  if (!branch) throw new ToolInputError("Kişinin şubesi bulunamadı; Maaşlar ekranında bakın.");
  paraKartiKapisi(cikti, branch.id, ctx.branches);
  return { row, branch };
}

/** Bordro maliyetinin para etkisi satırı (kişiye bağlı: modele yalnız "kartta gösterildi" gider) */
function payrollMoney(rows: readonly { month: string; before: number | null; after: number | null }[], label: (month: string) => string): { money: OpMoney[]; unknown: boolean } {
  const money: OpMoney[] = [];
  let unknown = false;
  for (const r of rows) {
    if (r.before === null || r.after === null) {
      unknown = true;
      continue;
    }
    if (Math.abs(r.after - r.before) >= 0.005) money.push({ label: label(r.month), delta: r.after - r.before, month: r.month });
  }
  return { money, unknown };
}

// İşe giriş

const hireArgs = z.object({
  branchId: z.string().min(1).max(24),
  name: z.string().min(1).max(80),
  kind: z.enum(["full_time", "part_time"]),
  netSalary: z.number().min(0),
  extras: z.number().min(0),
  mealCard: z.boolean(),
  dailyWage: z.number().min(0),
  startMonth: zYm,
});
/** Şubede aynı adlı kişi sayısı: onaya dek aynı kişi başka yoldan eklendiyse kart bayattır */
const hireBefore = z.object({ sameName: z.number().int().min(0) });

async function sameNameCount(branchId: string, name: string): Promise<number> {
  return (await staffOfBranches([branchId])).filter((r) => foldName(r.name) === foldName(name)).length;
}

const staffHire: OpPreview<"personel_ise_giris", z.output<typeof hireArgs>, z.output<typeof hireBefore>> = {
  args: hireArgs,
  before: hireBefore,
  async preview(input, ctx) {
    const { m, e, dil, tl, monthLabel, yesNo } = yazi(ctx.dil);
    const g = m.personel.giris;
    const b = physicalBranch(input.sube, ctx.scope, ctx.branches, "islem:personel_ise_giris", dil);
    const name = plainText(input.kisi);
    if (!name || name.length < 2) throw new ToolInputError("Kişinin adı boş.");
    if (name.length > 80) throw new ToolInputError("Kişinin adı en çok 80 karakter olur.");
    const kind = input.tur === "part_time" ? "part_time" : "full_time";
    if (kind === "full_time" && input.gunlukUcret !== undefined) throw new ToolInputError("Tam zamanlıda günlük ücret verilmez; aylık net maaşı ver.");
    if (kind === "part_time" && input.netMaas !== undefined) throw new ToolInputError("Part-time'da net maaş verilmez; günlük ücreti ver.");
    if (kind === "full_time" && input.netMaas === undefined) {
      throw new QuestionError(`${name} için aylık net maaş söylenmedi. Kullanıcıya sor; tutarı kendin yazma.`, question("netMaas", m.soru.netMaas(name), []));
    }
    if (kind === "part_time" && input.gunlukUcret === undefined) {
      throw new QuestionError(`${name} için günlük ücret söylenmedi. Kullanıcıya sor; tutarı kendin yazma.`, question("gunlukUcret", m.soru.gunlukUcret(name), []));
    }
    const cur = thisMonth(ctx);
    const start = input.baslangicAyi ?? cur;
    if (start < shiftMonth(cur, -1)) throw new ToolInputError(`Başladığı ay en erken ${monthLabel(shiftMonth(cur, -1))} olabilir: daha önceki aylar asistanla değişmez (Maaşlar ekranından girilir). Kart açılmadı.`);
    if (start > shiftMonth(cur, 12)) throw new ToolInputError("Başladığı ay en çok 12 ay sonrası olabilir. Kart açılmadı.");
    const closed = await closedMonths(monthSpan(start, cur), "tr");
    if (closed) throw new ToolInputError(`${closed} Kart açılmadı.`);
    const pay = {
      netSalary: kind === "full_time" ? (input.netMaas ?? 0) : 0,
      extras: input.ekOdeme ?? 0,
      mealCard: input.yemekKarti ?? false,
      dailyWage: kind === "part_time" ? (input.gunlukUcret ?? 0) : 0,
    };
    const timeline = timelineOf(pay, []);
    // Yeni kişinin kimliği yok: modelde uydurma (eksi) kimlikle, öteki her şey bugünkü veriyle
    const fake = { id: -1, name, kind, userId: null, personRef: null, startMonth: start, endMonth: null, branchId: b.id } as const;
    const costs = await payrollCosts(b.id, fake.id, { staff: staffAsModel(fake, timeline, cur), timeline }, [start], false);
    const { money, unknown } = payrollMoney(costs, (ay) => m.personel.bordro(monthLabel(ay)));
    const same = await sameNameCount(b.id, name);
    const lines: OpCardLine[] = [
      { label: e.kisi, to: name },
      { label: e.calismaTuru, to: m.personel.tur[kind] },
      kind === "full_time" ? payLine(tl, e.netMaas, pay.netSalary) : payLine(tl, e.gunlukUcret, pay.dailyWage),
    ];
    if (input.ekOdeme !== undefined) lines.push(payLine(tl, e.ekOdeme, pay.extras));
    lines.push({ label: e.yemekKarti, to: yesNo(pay.mealCard) }, { label: e.basladigiAy, to: monthLabel(start) }, { label: e.vardiyaBaglantisi, to: g.baglantiYok });
    const warnings = [g.uyari(monthLabel(start))];
    if (same) warnings.unshift(g.ayni(b.name));
    if (start < cur) warnings.push(g.gecmisAy(monthLabel(start)));
    if (kind === "part_time") warnings.push(g.partTime);
    if (unknown) warnings.push(m.personel.bordroBilinmiyor);
    return {
      card: {
        title: g.baslik(name, b.name, monthLabel(start)),
        subject: name,
        branch: b.name,
        day: monthLabel(start),
        lines,
        effects: ["gelirGider", "nakit"],
        money,
        undo: g.geri,
        undoable: false,
        warnings,
        // Yüksek risk (§ 4.7): Onayla'dan sonra ücret yeniden yazılır
        confirmAmounts: [kind === "full_time" ? { label: e.netMaas, amount: pay.netSalary } : { label: e.gunlukUcret, amount: pay.dailyWage }],
      },
      args: { branchId: b.id, name, kind, ...pay, startMonth: start },
      before: { sameName: same },
      branch: b.id,
    };
  },
  async stale(args, before, dil = "tr") {
    if ((await sameNameCount(args.branchId, args.name)) !== before.sameName) return onizlemeMetin(dil).personel.giris.degisti;
    return closedMonths(monthSpan(args.startMonth, currentMonthTR()), dil);
  },
};

// İşten çıkış (son çalıştığı ay)

const leaveArgs = z.object({ id: z.number().int().positive(), name: z.string().max(80), branchId: z.string().min(1).max(24), endMonth: zYm.nullable() });
const leaveBefore = z.object({ startMonth: zYm.nullable(), endMonth: zYm.nullable() });

/** Bitiş ayı değişince maaş hesabına girip çıkan aylardan bugüne dek olanlar (kapalı ay denetimi) */
function leaveMonths(oldEnd: string | null, newEnd: string | null, cur: string): string[] {
  const lo = oldEnd === null ? newEnd : newEnd === null ? oldEnd : oldEnd < newEnd ? oldEnd : newEnd;
  if (lo === null) return [];
  const hi = oldEnd === null || newEnd === null ? cur : oldEnd > newEnd ? oldEnd : newEnd;
  return monthSpan(shiftMonth(lo, 1), hi < cur ? hi : cur);
}

/** Son ayın değişmesi kapalı ayı değiştiriyorsa reddin metni (yalnız Geri al okur: endStaff kapalı aya bakmaz); yoksa null */
export const leaveRefusal = (from: string | null, to: string | null, dil: Dil = "tr") => closedMonths(leaveMonths(from, to, currentMonthTR()), dil);

const staffLeave: OpPreview<"personel_bitis_ayi", z.output<typeof leaveArgs>, z.output<typeof leaveBefore>> = {
  args: leaveArgs,
  before: leaveBefore,
  async preview(input, ctx) {
    const { m, e, monthLabel } = yazi(ctx.dil);
    const c = m.personel.cikis;
    const cur = thisMonth(ctx);
    const prev = shiftMonth(cur, -1);
    const end = input.sonAy;
    // Ayrılmış kişinin eski kaydı aday değil: bitiş ayı kaldırılacaksa bitiş ayı olanlar, girilecekse çalışanlar
    const keep = (r: StaffRow) => (end === null ? r.endMonth !== null && r.endMonth >= prev : r.endMonth === null || r.endMonth >= prev);
    const { row, branch } = await pickStaff(input, ctx, "islem:personel_bitis_ayi", keep, "Kişinin adını Maaşlar ekranındaki gibi yazın; geçmişte ayrılmış kişinin kaydı asistanla değişmez.");
    const name = cleanName(row.name, 80);
    if (end === row.endMonth) throw NO_CHANGE(end ? `${name} için son ay zaten ${monthLabel(end)}` : `${name} için bitiş ayı zaten yok`);
    if (end && row.startMonth && end < row.startMonth) throw new ToolInputError(`Son ay başladığı aydan (${monthLabel(row.startMonth)}) önce olamaz. Kart açılmadı.`);
    if (end && end < prev) throw new ToolInputError(`Son ay en erken ${monthLabel(prev)} olabilir: daha önceki aylar asistanla değişmez (Maaşlar ekranından). Kart açılmadı.`);
    if (end && end > shiftMonth(cur, 12)) throw new ToolInputError("Son ay en çok 12 ay sonrası olabilir. Kart açılmadı.");
    const closed = await closedMonths(leaveMonths(row.endMonth, end, cur), "tr");
    if (closed) throw new ToolInputError(`${closed} Kart açılmadı.`);
    // Para etkisi: maaş hesabından çıkan (ya da yeniden giren) ilk ayın bordro maliyeti, motorun bordrosuyla
    const first = shiftMonth(end === null || (row.endMonth !== null && row.endMonth < end) ? row.endMonth! : end, 1);
    const fresh = await staffPayOf(row.id);
    if (!fresh) throw new ToolInputError("Kişi bulunamadı.");
    const costs = await payrollCosts(branch.id, row.id, { staff: staffAsModel({ ...row, endMonth: end }, fresh.timeline, cur), timeline: fresh.timeline }, [first]);
    const { money, unknown } = payrollMoney(costs, (ay) => m.personel.bordroSonrasi(monthLabel(ay)));
    const lines: OpCardLine[] = [
      { label: e.kisi, to: name },
      { label: e.sonAy, from: row.endMonth ? monthLabel(row.endMonth) : c.calisiyor, to: end ? monthLabel(end) : c.yeniden, danger: end !== null || undefined },
      { label: e.maasHesabi, to: end ? c.girmez(monthLabel(shiftMonth(end, 1))) : c.girer(monthLabel(first)) },
      { label: e.calismaTuru, to: m.personel.tur[row.kind] ?? row.kind },
    ];
    const warnings = [c.uyari];
    if (unknown) warnings.push(m.personel.bordroBilinmiyor);
    return {
      card: {
        title: end ? c.baslik(name, monthLabel(end), branch.name) : c.baslikKaldir(name, branch.name),
        subject: name,
        branch: branch.name,
        day: end ? monthLabel(end) : monthLabel(first),
        lines,
        effects: ["gelirGider", "nakit"],
        money,
        undo: c.geri,
        undoable: true,
        warnings,
      },
      args: { id: row.id, name, branchId: branch.id, endMonth: end },
      before: { startMonth: row.startMonth, endMonth: row.endMonth },
      branch: branch.id,
    };
  },
  async stale(args, before, dil = "tr") {
    const { personel: m } = onizlemeMetin(dil);
    const now = await staffPayOf(args.id);
    if (!now) return m.yok;
    if (now.row.startMonth !== before.startMonth || now.row.endMonth !== before.endMonth) return m.ayDegisti;
    return leaveRefusal(before.endMonth, args.endMonth, dil);
  },
};

// Ücret değişikliği

const payValuesSchema = z.object({ netSalary: z.number(), extras: z.number(), mealCard: z.boolean(), dailyWage: z.number() });
const payTimelineArgs = z.object({ base: payValuesSchema, versions: z.array(payValuesSchema.extend({ fromMonth: zYm })).max(240) });
const payArgs = z.object({
  id: z.number().int().positive(),
  name: z.string().max(80),
  branchId: z.string().min(1).max(24),
  month: zYm,
  onlyMonth: z.boolean(),
  netSalary: z.number().min(0).optional(),
  extras: z.number().min(0).optional(),
  dailyWage: z.number().min(0).optional(),
});
const payBefore = z.object({ timeline: payTimelineArgs, startMonth: zYm.nullable(), endMonth: zYm.nullable() });

/** Değişiklikten sonraki çizelge ve bugüne dek ücreti değişen aylar (kapalı ay denetimi) */
function payPlan(t: PayTimeline, row: { startMonth: string | null }, a: z.output<typeof payArgs>, cur: string) {
  const next = payTimelineChange(t, { month: a.month, onlyMonth: a.onlyMonth, pay: { netSalary: a.netSalary, extras: a.extras, dailyWage: a.dailyWage }, startMonth: row.startMonth });
  return { next, past: changedPayMonths(t, next, monthSpan(a.month, cur)) };
}

const staffPay: OpPreview<"personel_ucret_degistir", z.output<typeof payArgs>, z.output<typeof payBefore>> = {
  args: payArgs,
  before: payBefore,
  async preview(input, ctx) {
    const { m, e, dil, tl, monthLabel } = yazi(ctx.dil);
    const u = m.personel.ucret;
    const cur = thisMonth(ctx);
    const month = input.ay ?? cur;
    // "Bu aydan itibaren mi, yalnız bu ay mı": sade istekte kapsam söylenmediyse kart yerine soru (şube sorusundan önce)
    ask(
      monthAmbiguity({ turns: ctx.turns, month, names: [input.kisi, ...branchNames(ctx), ...PAY_WORDS], topic: PAY_CHANGE, dil }),
      // dil-sabit: model okur
      (options) => `Kullanıcı ücret değişikliğinin kapsamını söylemedi. Kullanıcıya sor (${options}); kendin seçme.`,
    );
    const prev = shiftMonth(cur, -1);
    if (month < prev) throw new ToolInputError(`Ücret en erken ${monthLabel(prev)} için değişir: önceki aylar asistanla değişmez (Maaşlar ekranından). Kart açılmadı.`);
    if (month > shiftMonth(cur, 12)) throw new ToolInputError("Değişikliğin ayı en çok 12 ay sonrası olabilir. Kart açılmadı.");
    const { row, branch } = await pickStaff(input, ctx, "islem:personel_ucret_degistir", (r) => inRange(r, month), `Kişinin adını Maaşlar ekranındaki gibi yazın; ${monthLabel(month)} ayında çalışan kişiler aranır.`);
    const name = cleanName(row.name, 80);
    if (row.kind === "part_time" && input.netMaas !== undefined) throw new ToolInputError(`${name} part-time çalışıyor: net maaşı yok, günlük ücreti değişir. Kart açılmadı.`);
    if (row.kind !== "part_time" && input.gunlukUcret !== undefined) throw new ToolInputError(`${name} tam zamanlı çalışıyor: günlük ücreti yok, net maaşı değişir. Kart açılmadı.`);
    const fresh = await staffPayOf(row.id);
    if (!fresh) throw new ToolInputError("Kişi bulunamadı.");
    const args = { id: row.id, name, branchId: branch.id, month, onlyMonth: input.kapsam === "yalniz_bu_ay", netSalary: input.netMaas, extras: input.ekOdeme, dailyWage: input.gunlukUcret };
    const { next, past } = payPlan(fresh.timeline, row, args, cur);
    if (sameTimeline(fresh.timeline, next)) throw NO_CHANGE(`${name} için ${monthLabel(month)} ücreti zaten bu`);
    const closed = await closedMonths(past, "tr");
    if (closed) throw new ToolInputError(`${closed} Kart açılmadı.`);
    const was = payAt(fresh.timeline, month);
    const will = payAt(next, month);
    const after = shiftMonth(month, 1);
    const last = row.endMonth !== null && row.endMonth < after;
    const costs = await payrollCosts(branch.id, row.id, { staff: staffAsModel(row, next, cur), timeline: next }, [month]);
    const { money, unknown } = payrollMoney(costs, (ay) => (args.onlyMonth ? m.personel.bordroYalniz(monthLabel(ay)) : m.personel.bordroSonrasi(monthLabel(ay))));
    const lines: OpCardLine[] = [{ label: e.kisi, to: name }];
    if (input.netMaas !== undefined) lines.push(payLine(tl, e.netMaas, will.netSalary, was.netSalary));
    if (input.gunlukUcret !== undefined) lines.push(payLine(tl, e.gunlukUcret, will.dailyWage, was.dailyWage));
    if (input.ekOdeme !== undefined) lines.push(payLine(tl, e.ekOdeme, will.extras, was.extras));
    lines.push({
      label: e.gecerliAylar,
      to: args.onlyMonth
        ? last
          ? u.yalnizSon(monthLabel(month))
          : u.yalniz(monthLabel(month), monthLabel(after))
        : u.sonrasi(monthLabel(month)),
    });
    const warnings = [u.uyari];
    const planned = fresh.timeline.versions.find((v) => v.fromMonth > (args.onlyMonth ? after : month));
    if (planned) warnings.push(u.planli(monthLabel(planned.fromMonth)));
    if (month < cur) warnings.push(u.gecenAy(monthLabel(month)));
    if (row.kind === "part_time") warnings.push(u.partTime);
    if (unknown) warnings.push(m.personel.bordroBilinmiyor);
    const confirmAmounts = [
      ...(input.netMaas !== undefined ? [{ label: e.yeniNetMaas, amount: will.netSalary }] : []),
      ...(input.gunlukUcret !== undefined ? [{ label: e.yeniGunlukUcret, amount: will.dailyWage }] : []),
      ...(input.ekOdeme !== undefined ? [{ label: e.yeniEkOdeme, amount: will.extras }] : []),
    ];
    return {
      card: {
        title: args.onlyMonth ? u.baslikYalniz(name, branch.name, monthLabel(month)) : u.baslik(name, branch.name, monthLabel(month)),
        subject: name,
        branch: branch.name,
        day: monthLabel(month),
        lines,
        effects: ["gelirGider", "nakit"],
        money,
        undo: u.geri,
        undoable: true,
        warnings,
        // Yüksek risk (§ 4.7): Onayla'dan sonra yeni tutar yeniden yazılır
        confirmAmounts,
      },
      args,
      before: { timeline: fresh.timeline, startMonth: row.startMonth, endMonth: row.endMonth },
      branch: branch.id,
    };
  },
  async stale(args, before, dil = "tr") {
    const { personel: m } = onizlemeMetin(dil);
    const now = await staffPayOf(args.id);
    if (!now) return m.yok;
    if (now.row.startMonth !== before.startMonth || now.row.endMonth !== before.endMonth) return m.ayDegisti;
    if (!sameTimeline(now.timeline, before.timeline)) return m.ucret.degisti;
    return closedMonths(payPlan(before.timeline, before, args, currentMonthTR()).past, dil);
  },
};

// ---------------------------------------------------------------- Reçete önerisi (AS1-5)

const recipeLine = z.object({ ingredientId: z.number().int().positive(), qty: z.number().min(0), qtyExpr: z.string().max(80).nullable(), note: z.string().max(300).nullable() });
const recipeArgs = z.object({
  userId: z.number().int().positive(),
  productId: z.number().int().positive(),
  label: z.string().max(200),
  ingredientId: z.number().int().positive(),
  qty: z.number().positive(),
  message: z.string().max(500).nullable(),
  note: z.string().max(1000).nullable(),
  items: z.array(recipeLine).min(1).max(40),
});
/** Kartın gördüğü reçete (bayatlık) ve önerilerin son kimliği (açılan öneriyi bulmak için) */
const recipeBefore = z.object({ items: z.array(recipeLine).max(40), note: z.string().max(1000).nullable(), maxId: z.number().int().min(0) });

const sameRecipeLines = (a: readonly z.output<typeof recipeLine>[], b: readonly z.output<typeof recipeLine>[]) =>
  a.length === b.length && a.every((x, i) => x.ingredientId === b[i].ingredientId && Math.abs(x.qty - b[i].qty) < 1e-9 && (x.qtyExpr ?? null) === (b[i].qtyExpr ?? null) && (x.note ?? null) === (b[i].note ?? null));

/** Ürünün bugünkü reçetesi, önerinin biçiminde */
async function recipeOf(productId: number) {
  const snap = await currentSnapshot(productId);
  return snap ? { note: snap.note, items: snap.items.map((i) => ({ ingredientId: i.ingredientId, qty: i.qty, qtyExpr: i.qtyExpr, note: i.note })), named: snap.items } : null;
}

/** Kullanıcının ürün için bekleyen önerisi (öneri onu güncellerdi: kart açılmaz) */
async function pendingProposal(productId: number, userId: number): Promise<number | null> {
  const [r] = await db()
    .select({ id: s.recipeChangeRequests.id })
    .from(s.recipeChangeRequests)
    .where(and(eq(s.recipeChangeRequests.productId, productId), eq(s.recipeChangeRequests.requestedBy, userId), eq(s.recipeChangeRequests.status, "pending")))
    .limit(1);
  return r?.id ?? null;
}

/** Kartın açtığı öneri (yalnız uygulama ve doğrulama okur): bu kullanıcının, bu ürün için, karttan sonra açılan bekleyen */
export async function createdRecipeRequestId(args: { productId: number; userId: number }, maxId: number): Promise<number | null> {
  const [r] = await db()
    .select({ id: s.recipeChangeRequests.id })
    .from(s.recipeChangeRequests)
    .where(and(gt(s.recipeChangeRequests.id, maxId), eq(s.recipeChangeRequests.productId, args.productId), eq(s.recipeChangeRequests.requestedBy, args.userId)))
    .orderBy(desc(s.recipeChangeRequests.id))
    .limit(1);
  return r?.id ?? null;
}

/** Önerinin durumu ve sürümü (geri çekme yalnız beklerken ve güncellenmemişken) */
export async function recipeRequestState(id: number) {
  const [r] = await db()
    .select({ status: s.recipeChangeRequests.status, version: s.recipeChangeRequests.version, requestedBy: s.recipeChangeRequests.requestedBy, productId: s.recipeChangeRequests.productId, after: s.recipeChangeRequests.after })
    .from(s.recipeChangeRequests)
    .where(eq(s.recipeChangeRequests.id, id))
    .limit(1);
  return r ?? null;
}

const recipeProposal: OpPreview<"recete_degisikligi_oner", z.output<typeof recipeArgs>, z.output<typeof recipeBefore>> = {
  args: recipeArgs,
  before: recipeBefore,
  async preview(input, ctx) {
    const { m, e, dil, tl, dayText, miktar } = yazi(ctx.dil);
    const products = await db()
      .select({ id: s.products.id, name: s.products.name, size: s.products.size, price: s.products.price })
      .from(s.products)
      .where(eq(s.products.active, true));
    const p = pickProduct(products, input.urun, input.boy, "Adını ara ile bulun.", dil);
    const label = cleanName(productLabel(p), 120);
    const recipe = await recipeOf(p.id);
    if (!recipe) throw new ToolInputError("Ürün bulunamadı.");
    const inRecipe = new Set(recipe.items.map((i) => i.ingredientId));
    const ingredients = await db().select({ id: s.ingredients.id, name: s.ingredients.name, unit: s.ingredients.unit, active: s.ingredients.active }).from(s.ingredients);
    // Pasif hammadde yeni satıra seçilmez; reçetede duruyorsa miktarı değişebilir (proposeRecipeChanges'in kuralı)
    const ing = pickByName(
      ingredients.filter((i) => i.active || inRecipe.has(i.id)),
      input.hammadde,
      (r) => r.name,
      "Hammadde",
      "Adını ara ile bulun.",
      { field: "hammadde", text: m.soru.hammadde },
      dil,
    );
    const ingName = cleanName(ing.name, 80);
    const at = recipe.items.flatMap((x, i) => (x.ingredientId === ing.id ? [i] : []));
    if (at.length > 1) throw new KartReddi(redMetin(dil).recete.cokSatir(ingName, genitive(label, dil)));
    const old = at.length ? recipe.named[at[0]] : null;
    if (old && !old.qtyExpr && Math.abs(old.qty - input.miktar) < 1e-9) throw degisiklikYok(redMetin(dil).recete.zaten(ingName, genitive(label, dil), qtyLabel(old, dil)), dil);
    if (!old && recipe.items.length >= 40) throw new KartReddi(redMetin(dil).recete.dolu);
    if (await pendingProposal(p.id, ctx.userId)) {
      throw new KartReddi(redMetin(dil).recete.bekleyen(label));
    }
    const items = old
      ? recipe.items.map((x, i) => (i === at[0] ? { ...x, qty: input.miktar, qtyExpr: null } : x))
      : [...recipe.items, { ingredientId: ing.id, qty: input.miktar, qtyExpr: null, note: null }];
    // Para etkisi motorun kendi işleviyle (priceProduct, priceEconomics): yalnız bu satır değişmiş reçete, öteki her şey bugünkü gibi
    const model = await loadModel();
    const calc = model.products.find((x) => x.product.id === p.id);
    const money: OpMoney[] = [];
    const costLines: OpCardLine[] = [];
    if (calc) {
      const lines = calc.lines.map((l) => ({ qty: l.item.ingredientId === ing.id ? input.miktar : l.qty, unitCost: l.unitCost, vatRate: l.vatRate, isPackaging: l.isPackaging }));
      if (!old) {
        const known = model.ingById.get(ing.id);
        lines.push({ qty: input.miktar, unitCost: model.unitCost.get(ing.id) ?? 0, vatRate: known?.vatRate ?? 0, isPackaging: known?.category === PACKAGING_CATEGORY });
      }
      const cost = priceProduct(calc.product, lines, model.settings).cost;
      const st = model.settings;
      costLines.push({ label: m.recete.maliyet, from: tl(calc.cost, 2), to: tl(cost, 2) });
      money.push({ label: m.recete.paraMaliyet, delta: cost - calc.cost });
      if (p.price > 0) {
        money.push({ label: m.recete.paraNet, delta: priceEconomics(p.price, cost, st).unitProfit - priceEconomics(p.price, calc.cost, st).unitProfit });
      }
    }
    const message = plainText(input.aciklama);
    const lines: OpCardLine[] = [
      { label: e.urun, to: label },
      { label: ingName, from: old ? qtyLabel(old, dil) : m.recete.recetedeYok, to: miktar(input.miktar, ing.unit).trim() },
      ...costLines,
    ];
    if (message) lines.push({ label: e.aciklama, to: message });
    const warnings = [m.recete.uyari];
    if (old?.qtyExpr) warnings.push(m.recete.formul(old.qtyExpr.replace(/^=/, "")));
    if (!old && !(model.unitCost.get(ing.id) ?? 0)) warnings.push(m.recete.fiyatsiz(ingName));
    const [last] = await db().select({ n: max(s.recipeChangeRequests.id) }).from(s.recipeChangeRequests);
    return {
      card: {
        title: m.recete.baslik(label, ingName, miktar(input.miktar, ing.unit)).trim(),
        subject: label,
        branch: m.recete.ortak,
        day: dayText(today(ctx)),
        lines,
        effects: [],
        money,
        undo: m.recete.geri,
        undoable: true,
        warnings,
      },
      args: { userId: ctx.userId, productId: p.id, label, ingredientId: ing.id, qty: input.miktar, message, note: recipe.note, items },
      before: { items: recipe.items, note: recipe.note, maxId: last?.n ?? 0 },
      branch: null,
      // Birim maliyet reçetedeki hammaddelerin şimdiki fiyatıyla: planda onları değiştiren adım varsa kart uyarır
      reads: [...new Set([...items.map((i) => `hammadde:${i.ingredientId}`)])],
      // Birden çok boyu olan üründe boy da sözde geçmeli
      adlar: [products.some((x) => x.id !== p.id && foldName(x.name) === foldName(p.name)) ? productLabel(p) : p.name, ing.name],
      karisan: [...products.flatMap((x) => [x.name, productLabel(x)]), ...ingredients.map((x) => x.name)],
      // Reçete bütün şubelerindir
      kayitSubesi: ALL_BRANCHES,
      // Eski miktar sözde geçiyorsa hangisinin yazılacağı belli değil ("200'den 180'e"): sorulur
      degerler: { sayi: input.miktar, metinler: message ? [message] : [] },
      birim: ing.unit,
    };
  },
  async stale(args, before, dil = "tr") {
    const m = onizlemeMetin(dil);
    const now = await recipeOf(args.productId);
    if (!now) return m.fiyat.yok;
    if (!sameRecipeLines(now.items, before.items) || (now.note ?? null) !== (before.note ?? null)) return m.recete.degisti;
    return (await pendingProposal(args.productId, args.userId)) ? m.recete.bekleyen : null;
  },
};

// ---------------------------------------------------------------- Stok sayımı satırı (AS1-6)

const countArgs = z.object({
  branchId: z.string().min(1).max(24),
  month: zYm,
  ingredientId: z.number().int().positive(),
  name: z.string().max(160),
  unit: z.string().min(1).max(12),
  qty: z.number().finite().min(0).max(1_000_000),
});
/** Kartın gördüğü sayım (sayılmamışsa null): miktar ve çarpanı */
const countBefore = z.object({ qty: z.number().nullable(), factor: z.number().nullable() });

/** Şubenin o ayki tek kaleminin sayımı (miktar ve sayıldığı andaki çarpan); sayılmamışsa null */
export async function countedQty(branchId: string, month: string, ingredientId: number): Promise<{ qty: number; factor: number | null } | null> {
  const [r] = await db()
    .select({ qty: s.stockCounts.qty, factor: s.stockCounts.factor })
    .from(s.stockCounts)
    .where(and(eq(s.stockCounts.branchId, branchId), eq(s.stockCounts.month, month), eq(s.stockCounts.ingredientId, ingredientId)))
    .limit(1);
  return r ?? null;
}

/**
 * Stok sayımının tek satırı (Stok sayımı ekranının kaydı, saveStockCounts): şube, ay, malzeme, eski → yeni miktar sayım
 * birimiyle. Tutar yok (mal girişi gibi). Eylemin reddedeceği sayıma kart açılmaz, kurallar eylemin kendi işlevlerinden
 * (salt okur): personelin ve müdürün ay kuralı (staffCountIssue; müdür eylemde personel düzeyindedir, adminActor), kapalı ay
 * (assertMonthOpen'ın okuması), müdürün mühürlü ayı (staffSealedCountIssue). Onayda eylem yetkiyi, şubeyi, kapalı ayı ve
 * mührü kilidin içinde yeniden denetler; kartın gördüğü miktar eylemin kendi bayatlık denetimine (base) gider. Aday yalnız
 * ekranın o ayki listesi (sayılabilir ve listeye girmiş ya da o ay sayılmış). Sayım birimi o sayımdan sonra değişen kalemde
 * kart açılmaz: Geri al eski miktarı bugünkü birimle yazardı
 */
const stockCount: OpPreview<"sayim_miktari", z.output<typeof countArgs>, z.output<typeof countBefore>> = {
  args: countArgs,
  before: countBefore,
  async preview(input, ctx) {
    const { m, e, dil, monthLabel, miktar, num } = yazi(ctx.dil);
    const b = physicalBranch(input.sube, ctx.scope, ctx.branches, "islem:sayim_miktari", dil);
    tipKapisi("/panel/sayim", b, dil);
    const cur = thisMonth(ctx);
    const prevMonth = shiftMonth(cur, -1);
    const month = input.ay ?? cur;
    // yönetici-kapsamı: sube sayımın ay kuralı rolden; şube kişinin kütüğünden (physicalBranch)
    const level = adminLevel(ctx.role ?? "admin");
    const red = redMetin(dil);
    if (month > cur) throw new KartReddi(red.sayim.ileri);
    const monthIssue = staffCountIssue(level, month, ctx.now, dil);
    if (monthIssue) throw new KartReddi(red.kartYok(sentence(monthIssue)));
    if (month < prevMonth) throw new KartReddi(red.sayim.enErken(monthLabel(prevMonth)));
    const closed = await closedMonths([month], dil);
    if (closed) throw new KartReddi(red.kartYok(closed));
    const sealed = await staffSealedCountIssue(db(), level, month, b.id);
    if (sealed) throw new KartReddi(red.kartYok(sentence(cozHata(sealed, dil))));
    const [rows, counts] = await Promise.all([
      db()
        .select({ id: s.ingredients.id, name: s.ingredients.name, countUnit: s.ingredients.countUnit, active: s.ingredients.active, countFrom: s.ingredients.countFrom })
        .from(s.ingredients),
      db()
        .select({ id: s.stockCounts.ingredientId, qty: s.stockCounts.qty, factor: s.stockCounts.factor })
        .from(s.stockCounts)
        .where(and(eq(s.stockCounts.branchId, b.id), eq(s.stockCounts.month, month))),
    ]);
    const counted = new Map(counts.map((c) => [c.id, c]));
    // Pasif ama aktif bir ürünün reçetesinde geçen malzeme listede kalır (eylemin ve ekranın kuralı: isCountable)
    const inUse = await activeProductsUsing(
      db(),
      rows.filter((i) => !i.active && i.countUnit).map((i) => i.id),
    );
    const listed = rows.filter((i) => isCountable(i, inUse.has(i.id)) && (!i.countFrom || i.countFrom <= month || counted.has(i.id)));
    const ing = pickByName(listed, input.hammadde, (r) => r.name, "Malzeme", "Stok sayımı listesindeki adıyla yazın; listede olmayan malzeme bu kartla sayılmaz.", {
      field: "hammadde",
      text: m.soru.malzeme,
    }, dil);
    const name = cleanName(ing.name, 80);
    const unit = ing.countUnit!;
    const prev = counted.get(ing.id) ?? null;
    if (prev && (prev.factor ?? countFactor(unit)) !== countFactor(unit)) {
      throw new KartReddi(red.sayim.birimDegisti(name));
    }
    const qtyText = (q: number) => miktar(q, unit);
    if (prev && Math.abs(prev.qty - input.miktar) < 1e-9) throw degisiklikYok(red.sayim.zaten(name, monthLabel(month), qtyText(prev.qty)), dil);
    const warnings = [m.sayim.birim(birimAdi(unit, dil))];
    if (month < cur) warnings.unshift(m.sayim.gecenAy(monthLabel(month)));
    // Yönetici mühürlü ayı değiştirebilir (eylemin kuralı); ekranın uyarısı kartta da: düzeltme deftere kendiliğinden geçmez
    if (level === "admin") {
      const seal = (await sealedClosingsOf(db(), month)).find((x) => x.branchId === b.id);
      if (seal) warnings.unshift(sealedCountNotice(b.name, seal.span, dil).text);
    }
    const lines: OpCardLine[] = [
      { label: e.sube, to: b.name },
      { label: e.ay, to: monthLabel(month) },
      { label: e.malzeme, to: name },
      { label: e.sayilan, from: prev ? qtyText(prev.qty) : m.sayim.sayilmadi, to: qtyText(input.miktar) },
    ];
    return {
      card: {
        title: m.sayim.baslik(monthLabel(month), name, qtyText(input.miktar), b.name),
        subject: name,
        branch: b.name,
        day: monthLabel(month),
        lines,
        effects: ["stok"],
        undo: prev ? m.sayim.geri : m.sayim.geriElle,
        // İlk sayımın geri alması silmedir: kartla değil, ekrandan (docs/ASISTAN-ISLEMLER.md § 2.7)
        undoable: prev !== null,
        warnings,
      },
      args: { branchId: b.id, month, ingredientId: ing.id, name, unit, qty: input.miktar },
      before: { qty: prev?.qty ?? null, factor: prev?.factor ?? null },
      branch: b.id,
      soz: { miktar: { sayi: num(input.miktar, 3), birim: unit } },
    };
  },
  async stale(args, before, dil = "tr") {
    const now = await countedQty(args.branchId, args.month, args.ingredientId);
    if ((now?.qty ?? null) !== before.qty || (now?.factor ?? null) !== before.factor) return onizlemeMetin(dil).sayim.degisti(args.name);
    return closedMonths([args.month], dil);
  },
};

// ---------------------------------------------------------------- Ay bazlı ayar (AS1-6)

/** Kartın ayar adı → Ayarlar'ın ay bazlı anahtarı (saveSettings'in yazdığı genel ayarlar; bordro oranları ve hesap sürümü değil) */
export const SETTING_KEYS = {
  satis_kdv: "kdv",
  hizmet_kdv: "kdvHizmet",
  pos_komisyonu: "komisyon",
  kartli_satis_orani: "kartOrani",
  fire_payi: "fire",
  yemek_karti_gunluk: "mealCardDaily",
  yemek_karti_gun: "mealCardDays",
  ambalaj_alis_kdv: "alisKdvAmbalaj",
  gida_alis_kdv: "alisKdvGida",
} as const satisfies Record<OpInput<"aylik_ayar_degistir">["ayar"], MonthSettingKey>;

type SettingKey = (typeof SETTING_KEYS)[keyof typeof SETTING_KEYS];
const SETTING_KEY_LIST = Object.values(SETTING_KEYS) as [SettingKey, ...SettingKey[]];
/** Eylemin (saveSettings › PCT_SANITY) %0,5'in altını (0 hariç) reddettiği oranlar */
const SETTING_PCT_SANITY: readonly SettingKey[] = ["kdv", "kdvHizmet", "komisyon"];

const zVersionList = z.array(z.object({ fromMonth: z.string().max(7), value: z.number().finite() })).max(400);
const settingArgs = z.object({ key: z.enum(SETTING_KEY_LIST), value: z.number().finite().min(0), month: zYm, onlyMonth: z.boolean() });
/** Kartın gördüğü sürümler ve taban değer (onayda aynısı okunur) */
const settingBefore = z.object({ versions: zVersionList, base: z.number().finite() });

const versionPairs = (list: readonly { fromMonth: string; value: number }[]) => list.map((v) => ({ fromMonth: v.fromMonth, value: v.value }));
const sameVersions = (a: readonly { fromMonth: string; value: number }[], b: readonly { fromMonth: string; value: number }[]) =>
  a.length === b.length && a.every((v, i) => v.fromMonth === b[i].fromMonth && v.value === b[i].value);

/** Ayarın değişiklikten sonraki sürümleri (applySettingChange'in planı: yazılan ve silinen sürümler) */
function versionsAfter(key: SettingKey, sorted: readonly SettingVersion[], plan: ChangePlan): SettingVersion[] {
  const merged = new Map(sorted.map((v) => [v.fromMonth, v.value]));
  for (const u of plan.upserts) merged.set(u.fromMonth, u.value);
  const gone = new Set(plan.deletes);
  return [...merged.entries()]
    .filter(([m]) => !gone.has(m))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([fromMonth, value]) => ({ key, branchId: "", fromMonth, value }));
}

/**
 * Para etkisi (docs/planlar/asistan-2.md § 4.2): ayın net kârı motorun Gelir-gider hesabıyla (pnlMonth), önce bugünkü
 * sürümlerle, sonra kartın yazacağı sürümlerle ("Tümü": ana para birimindeki şubeler). Öteki her şey aynı veri; hiçbir hesap
 * burada yeniden yazılmaz. Okunamazsa boş (kart uyarır)
 */
async function settingProfitDelta(key: SettingKey, after: readonly SettingVersion[], month: string): Promise<number | null> {
  try {
    // şube-ayrımı: asistan.ayar-etkisi
    const model = await loadModel({ scope: ALL_BRANCHES });
    const ds = model.ds;
    const versions = [...(ds.settingVersions ?? []).filter((v) => !(v.key === key && (v.branchId ?? "") === "")), ...after];
    const base = ds.settingsBase ?? ds.settings;
    const next = createModel({ ...ds, settingVersions: versions, settings: settingsAt(base, versions, ds.currentMonth ?? currentMonthTR()) });
    const delta = next.pnlMonth(month).profit - model.pnlMonth(month).profit;
    return Number.isFinite(delta) ? delta : null;
  } catch {
    return null;
  }
}

/**
 * Ay bazlı genel ayar (Ayarlar › Ay bazlı ayarlar; saveSettings tek alanla): eski → yeni değer, değeri değişen aylar ve
 * ayın net kârına etkisi. "Şu aydan itibaren mi, yalnız bu ay mı" ücretin yolundan sorulur (monthAmbiguity; sade istekte
 * kapsam söylenmediyse kart yerine soru). Planı (yazılacak ve silinecek sürümler), kapalı ay ve değer sınırı eylemin kendi
 * işlevlerinden (planChange, closedMonthIn, versionValueValid; salt okur); onayda eylem hepsini kilidin içinde yeniden denetler
 */
const monthSetting: OpPreview<"aylik_ayar_degistir", z.output<typeof settingArgs>, z.output<typeof settingBefore>> = {
  args: settingArgs,
  before: settingBefore,
  async preview(input, ctx) {
    const { m, e, dil, num, monthLabel } = yazi(ctx.dil);
    const a = m.ayar;
    const cur = thisMonth(ctx);
    const month = input.ay ?? cur;
    ask(
      monthAmbiguity({ turns: ctx.turns, month, names: branchNames(ctx), topic: SETTING_CHANGE, question: settingScopeQuestion(dil), dil }),
      // dil-sabit: model okur
      (options) => `Kullanıcı ayar değişikliğinin kapsamını söylemedi. Kullanıcıya sor (${options}); kendin seçme.`,
    );
    const prev = shiftMonth(cur, -1);
    if (month < prev) throw new ToolInputError(`Ayar asistanla en erken ${monthLabel(prev)} için değişir: önceki aylar Ayarlar ekranından. Kart açılmadı.`);
    if (month > shiftMonth(cur, 12)) throw new ToolInputError("Değişikliğin ayı en çok 12 ay sonrası olabilir. Kart açılmadı.");
    const key = SETTING_KEYS[input.ayar];
    const info = VERSION_KEY_INFO[key];
    const ad = cozHata(info.label, dil);
    const value = info.kind === "pct" ? Math.round(input.deger * 10_000) / 1_000_000 : input.deger;
    if (!versionValueValid(key, value)) {
      // dil-sabit: model okur
      const range = info.kind === "pct" ? "yüzde 0 ile 100 arası" : info.kind === "int" ? `${info.min ?? 0} ile ${info.max} arası tam sayı` : `0 ile ${num(info.max)} ₺ arası`;
      throw new ToolInputError(`${info.label} için değer ${range} olmalı. Kart açılmadı.`);
    }
    if (SETTING_PCT_SANITY.includes(key) && value > 0 && value < 0.005) throw new ToolInputError(`${info.label} ${versionValueText(key, value)} olamaz; yüzde olarak yazın (ör. %10 için 10). Kart açılmadı.`);
    const { sorted, base } = await settingVersionState(db(), key);
    const mode = input.kapsam === "yalniz_bu_ay" ? "only" : "from";
    const plan = planChange(sorted, base, value, month, mode);
    if (!plan) throw NO_CHANGE(`${info.label} ${monthLabel(month)} için zaten ${versionValueText(key, value)}`);
    const closed = closedMonthIn(plan.affected, Object.keys((await loadClosedPeriods(db())).months));
    if (closed) throw new ToolInputError(`${fromMonthText(closed)} kapalı: bu değişiklik kapalı ayın rakamını değiştirirdi. Kart açılmadı.`);
    const after = versionsAfter(key, sorted, plan);
    const delta = await settingProfitDelta(key, after, month);
    const money: OpMoney[] = delta === null ? [] : [{ label: a.kar(monthLabel(month)), delta, month }];
    const nextMonth = shiftMonth(month, 1);
    const lines: OpCardLine[] = [
      { label: e.ayar, to: ad },
      { label: monthLabel(month), from: versionValueText(key, plan.before, dil), to: versionValueText(key, value, dil) },
      { label: e.degisenAylar, to: affectedText(plan.affected, dil) },
    ];
    if (mode === "only") lines.push({ label: monthLabel(nextMonth), to: a.degismez(versionValueText(key, valueAt(after, base, nextMonth), dil)) });
    const warnings = [a.uyari];
    if (mode === "from" && plan.affected.through !== null) warnings.push(a.planli(fromMonthText(shiftMonth(plan.affected.through, 1), dil)));
    if (month < cur) warnings.push(a.gecenAy(monthLabel(month)));
    if (delta === null) warnings.push(a.hesaplanamadi);
    else if (mode === "from") warnings.push(a.ilkAy);
    return {
      card: {
        title: mode === "only" ? a.baslikYalniz(ad, versionValueText(key, value, dil), monthLabel(month)) : a.baslik(ad, versionValueText(key, value, dil), monthLabel(month)),
        subject: ad,
        branch: a.ortak,
        day: monthLabel(month),
        lines,
        effects: ["gelirGider"],
        money,
        undo: a.geri,
        undoable: true,
        warnings,
      },
      args: { key, value, month, onlyMonth: mode === "only" },
      before: { versions: versionPairs(sorted), base },
      branch: null,
    };
  },
  async stale(args, before, dil = "tr") {
    const { ayar: m } = onizlemeMetin(dil);
    const now = await settingVersionState(db(), args.key);
    if (!sameVersions(versionPairs(now.sorted), before.versions) || now.base !== before.base) return m.degisti(cozHata(VERSION_KEY_INFO[args.key].label, dil));
    const plan = planChange(now.sorted, now.base, args.value, args.month, args.onlyMonth ? "only" : "from");
    if (!plan) return null;
    const closed = closedMonthIn(plan.affected, Object.keys((await loadClosedPeriods(db())).months));
    return closed ? m.kapali(fromMonthText(closed, dil)) : null;
  },
};

// ---------------------------------------------------------------- Var olan hatırlatıcı (T24)

const POSTPONE: Record<"hafta" | "ay", PostponeBy> = { hafta: "week", ay: "month" };

/** Kartın hatırlatıcısı: yalnız açık olanlar; adı yalnız kapalı bir hatırlatıcıya uyuyorsa model rehbere yönlenir (asistan yeniden açmaz) */
async function duzenlenenHatirlatici(name: string, ctx: PreviewCtx) {
  try {
    return await acikHatirlatici(name, ctx);
  } catch (err) {
    if (!(err instanceof ToolInputError) || err instanceof QuestionError) throw err;
    const kapali = await db().select({ title: s.reminders.title }).from(s.reminders).where(eq(s.reminders.active, false));
    const hit = kapali.find((r) => foldName(r.title) === foldName(name));
    if (hit) throw new ToolInputError(`“${cleanName(hit.title, 60)}” kapalı bir hatırlatıcı: kapalı hatırlatıcı kartla değişmez. Yeniden açmak rehber: hatirlatici-yeniden-ac. Kart açılmadı.`);
    throw err;
  }
}

/** Hatırlatıcı hâlâ kartın okuduğu gibi mi: kartın göstermediği alan da sayılır (Geri al bütün satırı geri yazar) */
async function hatirlaticiBayat(id: number, before: HatirlaticiHali, dil: Dil): Promise<string | null> {
  const { hatirlatici: m } = odemeKartMetin(dil);
  const now = await hatirlaticiOku(id);
  if (!now) return m.yok;
  return ayniHatirlatici(now, before) ? null : m.degisti;
}

/** Vergi takvimi bu hatırlatıcıyı bir satırı sayar mı (sayarsa kapatılınca o satır "Ödemeler'de yok" olur) */
const takvimTanir = (h: Pick<HatirlaticiHali, "kind" | "title" | "muhtasarRolu">) => (Object.keys(SABLON) as TakvimTuru[]).some((tur) => hatirlaticiTuru(h, tur));

/** Hatırlatıcının sıradaki gününden başlayarak `son`a kadar beklenen günleri */
function donemler(h: Pick<HatirlaticiHali, "dueDate" | "repeat" | "anchorDate">, son: string): string[] {
  const out: string[] = [];
  for (let gun: string | null = h.dueDate; gun && gun <= son; gun = nextOccurrence(gun, h.repeat, h.anchorDate)) out.push(gun);
  return out;
}

const reminderEditArgs = z.object({
  reminderId: z.number().int().positive(),
  title: z.string(),
  values: hatirlaticiHali.pick({ title: true, kind: true, amount: true, dueDate: true, repeat: true, remindDaysBefore: true, note: true }),
});

/**
 * Var olan hatırlatıcının alanları (saveReminder satırın hepsini yazar): kart yalnız değişenleri gösterir, değişmeyen alan
 * okunan değeriyle gider ve onayda satır yeniden karşılaştırılır. Şube, muhtasar rolü ve "ayın son günü" gönderilmez: eylem
 * onlara dokunmaz. Tutarı ya da açıklamayı boşaltmak şemada yok
 */
const reminderEdit: OpPreview<"hatirlatici_duzenle", z.output<typeof reminderEditArgs>, HatirlaticiHali> = {
  args: reminderEditArgs,
  before: hatirlaticiHali,
  async preview(input, ctx) {
    const { m, e, dil, tl, dateTR, dayText, monthLabel } = yazi(ctx.dil);
    const { hatirlatici: h } = odemeKartMetin(dil);
    if ([input.yeniBaslik, input.tur, input.tutar, input.tarih, input.tekrar, input.kacGunOnce, input.aciklama].every((v) => v === undefined)) {
      throw new ToolInputError("Değişecek alan verilmedi (başlık, tür, tutar, gün, tekrar, kaç gün önce ya da açıklama). Kart açılmadı.");
    }
    if (input.tarih) askWeek(ctx, [input.tarih], false, [input.hatirlatici]);
    const r = await duzenlenenHatirlatici(input.hatirlatici, ctx);
    paraKartiKapisi("islem:hatirlatici_duzenle", r.branchId, ctx.branches);
    const before = hatirlaticiHaliOf(r);
    const not = notAyir(r.note);
    const aciklama = plainText(input.aciklama);
    const note = aciklama === null ? r.note : [not.bas, aciklama].filter(Boolean).join(" · ");
    if (note && note.length > 500) throw new ToolInputError("Açıklama hatırlatıcının notuyla birlikte 500 karakteri geçiyor; kısaltın. Kart açılmadı.");
    const values = {
      title: plainText(input.yeniBaslik) ?? r.title,
      kind: input.tur ?? r.kind,
      amount: input.tutar === undefined ? r.amount : round2(input.tutar),
      dueDate: input.tarih ?? r.dueDate,
      repeat: input.tekrar ?? r.repeat,
      remindDaysBefore: input.kacGunOnce ?? r.remindDaysBefore,
      note,
    };
    const tutar = (n: number | null) => (n === null ? m.yok : tl(n, 2));
    const once = (n: number) => (n ? m.hatirlatici.gunOnce(n) : m.hatirlatici.oGun);
    const et = odemeKartMetin(dil).etiket;
    // Yalnız eski ya da yalnız yeni hâli kişiye bağlıysa da: satır eski tutarı, para etkisi ikisinin farkını taşır
    const kisisel = await kisiselTutar(r, { ...values, branchId: r.branchId });
    const lines: OpCardLine[] = [];
    if (values.title !== r.title) lines.push({ label: e.baslik, from: r.title, to: values.title });
    if (values.kind !== r.kind) lines.push({ label: e.tur, from: m.hatirlatici.tur[r.kind], to: m.hatirlatici.tur[values.kind] });
    if (values.amount !== r.amount) lines.push({ label: e.tutar, from: tutar(r.amount), to: tutar(values.amount), ...kisisel });
    if (values.dueDate !== r.dueDate) lines.push({ label: et.siradakiGun, from: dayText(r.dueDate), to: dayText(values.dueDate) });
    const tarihDegisti = values.dueDate !== r.dueDate;
    // Gün elle değişince tekrar yeni güne bağlanır (eylemin kuralı); değişmezse bağlandığı gün kalır
    const after: HatirlaticiHali = { ...before, ...values, anchorDate: tarihDegisti ? values.dueDate : r.anchorDate };
    if (values.repeat !== r.repeat) {
      lines.push({ label: e.tekrar, from: m.hatirlatici.tekrar[r.repeat], to: m.hatirlatici.tekrar[values.repeat] });
      const sonraki = nextOccurrence(after.dueDate, after.repeat, after.anchorDate);
      if (sonraki) lines.push({ label: et.sonraki, to: dayText(sonraki) });
    }
    if (values.remindDaysBefore !== r.remindDaysBefore) lines.push({ label: e.hatirlatma, from: once(r.remindDaysBefore), to: once(values.remindDaysBefore) });
    // Kayıtlı açıklama kişinin serbest yazısı: modele gitmez
    if (values.note !== r.note) lines.push({ label: e.aciklama, from: not.kisi || m.yok, to: aciklama ?? m.yok, yalnizKart: true });
    if (!lines.length) throw NO_CHANGE(`“${cleanName(r.title, 60)}” hatırlatıcısı zaten böyle`);
    const warnings: string[] = [];
    if (tarihDegisti && values.repeat !== "none") warnings.push(h.seriKayar);
    // Yeni gün sonraki dönemi de geçiyorsa aradaki dönemler ödenmeden atlanır
    const atlanan = r.repeat !== "none" && values.repeat !== "none" && tarihDegisti ? donemler(before, values.dueDate).length - 1 : 0;
    if (atlanan > 0) warnings.push(h.donemDuser(dateTR(r.dueDate), atlanan));
    // 31'e bağlı tekrar zaten her ay son güne kırpılır; 28, 29 ve 30 ise o günde kalır
    const capaGunu = after.anchorDate.slice(8, 10);
    if ((tarihDegisti || values.repeat !== r.repeat) && (values.repeat === "monthly" || values.repeat === "quarterly") && isLastDayOfMonth(values.dueDate) && capaGunu === values.dueDate.slice(8, 10) && capaGunu !== "31") warnings.push(h.aySonu);
    if (tarihDegisti && values.dueDate < today(ctx)) warnings.push(h.gecmis);
    const gider = await izlenenSabitGider(r.id, before, ctx.branches);
    if (gider && !gider.izlerMi(after)) warnings.push(h.izlemez(cleanName(gider.ad, 60)));
    if (takvimTanir(before) && !takvimTanir(after)) warnings.push(h.vergiAdi);
    // Bekleyen ödemelere etkisi: eski ve yeni günün ayında beklenen dönemlerin tutarı, önce ve sonra (aylık seri Ocak'tan
    // Şubat'a taşınırsa yalnız Ocak'ınki düşer, Şubat'ınki zaten bekliyordu)
    const aydaki = (x: HatirlaticiHali, ay: string) => donemler(x, `${ay}-31`).filter((g) => monthOf(g) === ay).length * (x.amount ?? 0);
    const etki = [...new Set([monthOf(r.dueDate), monthOf(values.dueDate)])].map((ay) => ({ ay, delta: aydaki(after, ay) - aydaki(before, ay) }));
    return {
      card: {
        title: h.duzenle(cleanName(r.title, 60)),
        subject: cleanName(r.title, 60),
        branch: hatirlaticiSubesi(r, ctx, dil),
        day: dayText(values.dueDate),
        lines,
        effects: ["eposta", "nakit"],
        money: etki.filter((x) => Math.abs(x.delta) >= 0.005).map((x) => ({ label: m.odendi.bekleyen(monthLabel(x.ay)), delta: round2(x.delta), month: x.ay, ...kisisel })),
        undo: h.geriDuzenle,
        undoable: true,
        warnings,
      },
      args: { reminderId: r.id, title: r.title, values },
      before,
      branch: r.branchId,
    };
  },
  stale: (args, before, dil = "tr") => hatirlaticiBayat(args.reminderId, before, dil),
};

const reminderPostponeArgs = z.object({ reminderId: z.number().int().positive(), title: z.string(), by: z.enum(["week", "month"]), target: z.string(), next: z.string().nullable() });

/** Bu dönemi ertelemek: hesap eylemin kendi işlevinden (postponePlan); tekrarlıda dönem ayrı bir hatırlatıcıya taşınır, seri sürer */
const reminderPostpone: OpPreview<"hatirlatici_ertele", z.output<typeof reminderPostponeArgs>, HatirlaticiHali> = {
  args: reminderPostponeArgs,
  before: hatirlaticiHali,
  async preview(input, ctx) {
    const { m, e, dil, tl, dateTR, dayText } = yazi(ctx.dil);
    const { hatirlatici: h, etiket: et } = odemeKartMetin(dil);
    const r = await duzenlenenHatirlatici(input.hatirlatici, ctx);
    paraKartiKapisi("islem:hatirlatici_ertele", r.branchId, ctx.branches);
    const by = POSTPONE[input.sure];
    const before = hatirlaticiHaliOf(r);
    const { target, next, conflict } = postponePlan(r, by, latestDay(ctx));
    if (conflict && next) throw new KartReddi(kararHata(dil).siradakiDoneme(dateTR(next), by));
    const lines: OpCardLine[] = [
      r.amount === null ? { label: e.tutar, to: m.yok } : { label: e.tutar, to: tl(r.amount, 2), ...(await kisiselTutar(r)) },
      { label: et.buDonem, from: dayText(r.dueDate), to: dayText(target) },
    ];
    const warnings: string[] = [];
    if (next) lines.push({ label: et.seri, to: h.seriSurer(dayText(next)) }, { label: et.nasil, to: h.nasil });
    if (r.dueDate < latestDay(ctx)) warnings.push(h.gecikmis);
    const yinelenen = await azOnceYapildi(ctx.userId, "hatirlatici_ertele", { reminderId: r.id, by }, ctx.now, r.id);
    if (yinelenen) warnings.unshift(m.azOnceErtelendi);
    const bosalir = next !== null && taxAmountTravels(r);
    if (bosalir) warnings.push(h.tutarBosalir);
    const gider = next ? await izlenenSabitGider(r.id, before, ctx.branches) : null;
    if (next && gider && !gider.izlerMi({ ...before, dueDate: next, amount: bosalir ? null : before.amount })) warnings.push(h.izlemez(cleanName(gider.ad, 60)));
    const acik = await acikHatirlaticilar();
    return {
      card: {
        title: h.ertele(cleanName(r.title, 60), input.sure),
        subject: cleanName(r.title, 60),
        branch: hatirlaticiSubesi(r, ctx, dil),
        day: dayText(target),
        lines,
        effects: ["eposta", "nakit"],
        undo: next ? h.geriErteleSeri : h.geriErtele,
        undoable: true,
        warnings,
      },
      args: { reminderId: r.id, title: r.title, by, target, next },
      before,
      branch: r.branchId,
      kayitSubesi: r.branchId,
      ...adKosulu(r.title, acik.map((x) => x.title)),
      secenek: secenekMetinleri(acik, acik.find((x) => x.id === r.id) ?? r, (x) => x.title, hatirlaticiAyirt(ctx)),
      durum: yinelenen,
      degerler: { sure: input.sure, simdikiGun: r.dueDate, bilinenGunler: [r.dueDate], ...(r.amount === null ? {} : { bilinenSayilar: [r.amount] }) },
    };
  },
  async stale(args, before, dil = "tr") {
    const bayat = await hatirlaticiBayat(args.reminderId, before, dil);
    if (bayat) return bayat;
    // Gecikmiş dönem bugünden sayılır: gece yarısını geçen kart başka bir güne ertelerdi
    const now = postponePlan(before, args.by, todayTR());
    return now.target === args.target && now.next === args.next ? null : odemeKartMetin(dil).hatirlatici.gunDegisti;
  },
};

const reminderCloseArgs = z.object({ reminderId: z.number().int().positive(), title: z.string() });

/** Hatırlatıcıyı kapatmak (silmez, ödendi saymaz) */
const reminderClose: OpPreview<"hatirlatici_kapat", z.output<typeof reminderCloseArgs>, HatirlaticiHali> = {
  args: reminderCloseArgs,
  before: hatirlaticiHali,
  async preview(input, ctx) {
    const { m, e, dil, tl, dateTR, dayText, monthLabel } = yazi(ctx.dil);
    const { hatirlatici: h, etiket: et } = odemeKartMetin(dil);
    const r = await duzenlenenHatirlatici(input.hatirlatici, ctx);
    paraKartiKapisi("islem:hatirlatici_kapat", r.branchId, ctx.branches);
    const warnings = [h.odemekDegil];
    if (await planTahminEder(r, monthOf(today(ctx)), ctx.branches)) warnings.push(h.tahminSurer);
    if (r.dueDate <= addDays(today(ctx), 7)) warnings.unshift(h.bekliyor(dateTR(r.dueDate)));
    if (takvimTanir(r)) warnings.push(h.vergiTakvimi);
    const ay = monthOf(r.dueDate);
    const kisisel = r.amount === null ? {} : await kisiselTutar(r);
    return {
      card: {
        title: h.kapat(cleanName(r.title, 60)),
        subject: cleanName(r.title, 60),
        branch: hatirlaticiSubesi(r, ctx, dil),
        day: dayText(r.dueDate),
        lines: [
          { label: e.durum, from: h.etkin, to: h.kapali },
          { label: e.tutar, to: r.amount === null ? m.yok : tl(r.amount, 2), ...kisisel },
          { label: et.siradakiGun, to: dayText(r.dueDate) },
          { label: e.tekrar, to: m.hatirlatici.tekrar[r.repeat] },
        ],
        effects: ["eposta", "nakit"],
        // Kapanan hatırlatıcının sıradaki dönemi bekleyen ödemelerden düşer
        money: r.amount ? [{ label: m.odendi.bekleyen(monthLabel(ay)), delta: -r.amount, month: ay, ...kisisel }] : [],
        undo: h.geriKapat,
        undoable: true,
        warnings,
      },
      args: { reminderId: r.id, title: r.title },
      before: hatirlaticiHaliOf(r),
      branch: r.branchId,
    };
  },
  stale: (args, before, dil = "tr") => hatirlaticiBayat(args.reminderId, before, dil),
};

const fixedReminderArgs = z.object({ fixedExpenseId: z.number().int().positive(), title: z.string(), dueDate: z.string(), branchId: z.string().nullable() });
const fixedReminderBefore = z.object({ gider: sabitGiderHali });

/** Sabit giderden hatırlatıcı: alanları eylemin kendi işlevlerinden okunur. Aynı ödemenin ikinci hatırlatıcısına kart da eylem de bakar (`tek`); ekranın "yine ekle"si bakmaz */
const fixedReminder: OpPreview<"sabit_giderden_hatirlatici", z.output<typeof fixedReminderArgs>, z.output<typeof fixedReminderBefore>> = {
  args: fixedReminderArgs,
  before: fixedReminderBefore,
  async preview(input, ctx) {
    const { m, e, dil, tl, dateTR, dayText, monthLabel } = yazi(ctx.dil);
    const { sabit, etiket: et } = odemeKartMetin(dil);
    if (input.ilkTarih < latestDay(ctx)) throw new KartReddi(redMetin(dil).ilkOdemeGecmis);
    // Şube verildiyse o şubenin (ya da işletme genelinin) kalemleri; verilmediyse seçili kapsamın ve işletme genelinin
    const sube = input.sube ? expenseBranch(input.sube, ctx.scope, ctx.branches, "islem:sabit_giderden_hatirlatici", dil) : null;
    const { candidates } = await loadFixedForReminders(db(), monthOf(latestDay(ctx)), sube?.scope ?? ctx.scope, true, ctx.branches);
    const adaylar = sube ? candidates.filter((x) => x.branchId === sube.branchId) : candidates;
    // Tutarı yazılmaz (maaş kaleminin tutarı modele gitmez)
    const detail = (x: { branchId: string | null }, d: Dil) => hatirlaticiSubesi(x, ctx, d);
    const f = pickByName(adaylar, input.gider, (x) => x.name, "Sabit gider", "Giderler › Sabit giderler'deki adıyla yazın; bitmiş giderin hatırlatıcısı açılmaz.", { field: "gider", text: sabit.hangisi, detail }, dil);
    paraKartiKapisi("islem:sabit_giderden_hatirlatici", f.branchId, ctx.branches);
    const gider = (await sabitGiderOku(f.id, input.ilkTarih))!;
    const kisisel = personelKalemi((await giderOku(f.id))!) ? KISISEL : await kisiselTutar({ title: gider.name, kind: gider.kind, branchId: gider.branchId });
    if (gider.endMonth && monthOf(input.ilkTarih) > gider.endMonth) throw new KartReddi(odemelerHata(dil).giderBitiyor(gider.name, monthLabel(gider.endMonth)));
    if (!gider.repeat) throw new KartReddi(odemelerHata(dil).gunlukGider);
    const { acik, kapali, baskaSubede } = await giderinHatirlaticilari(gider.name, gider.branchId);
    if (acik) throw new KartReddi(odemelerHata(dil).acikHatirlaticiVar(cleanName(gider.name, 60), dateTR(acik.dueDate)));
    const warnings = [m.hatirlatici.uyari];
    if (gider.amount !== null && gider.changesFrom) warnings.push(sabit.izler(monthLabel(gider.changesFrom)));
    if (gider.endMonth) warnings.push(sabit.biter(monthLabel(gider.endMonth)));
    if (kapali) warnings.push(sabit.kapaliVar);
    for (const x of baskaSubede) warnings.push(sabit.baskaSubede(hatirlaticiSubesi(x, ctx, dil), dateTR(x.dueDate)));
    return {
      card: {
        title: sabit.baslik(cleanName(gider.name, 60)),
        subject: cleanName(gider.name, 60),
        branch: hatirlaticiSubesi(gider, ctx, dil),
        day: dayText(input.ilkTarih),
        lines: [
          { label: e.tutar, to: gider.amount === null ? sabit.tutarsiz : tl(gider.amount, 2), ...kisisel },
          { label: e.tekrar, to: m.hatirlatici.tekrar[gider.repeat] },
          { label: et.ilkGun, to: dayText(input.ilkTarih) },
          { label: e.tur, to: m.hatirlatici.tur[gider.kind] },
          { label: e.sube, to: hatirlaticiSubesi(gider, ctx, dil) },
        ],
        effects: ["eposta", "nakit"],
        undo: m.hatirlatici.geri,
        undoable: true,
        warnings,
      },
      args: { fixedExpenseId: f.id, title: gider.name, dueDate: input.ilkTarih, branchId: gider.branchId },
      before: { gider },
      branch: gider.branchId,
      kayitSubesi: gider.branchId,
      ...adKosulu(gider.name, adaylar.map((x) => x.name)),
      secenek: secenekMetinleri(adaylar, f, (x) => x.name, detail),
      degerler: { gun: input.ilkTarih, bilinenTekrar: gider.repeat, ...(gider.amount === null ? {} : { bilinenSayilar: [gider.amount] }) },
    };
  },
  async stale(args, before, dil = "tr") {
    const { sabit } = odemeKartMetin(dil);
    const now = await sabitGiderOku(args.fixedExpenseId, args.dueDate);
    if (!now) return sabit.yok;
    if ((Object.keys(sabitGiderHali.shape) as (keyof SabitGiderHali)[]).some((k) => now[k] !== before.gider[k])) return sabit.degisti;
    const { acik } = await giderinHatirlaticilari(args.title, args.branchId);
    return acik ? odemelerHata(dil).acikHatirlaticiVar(cleanName(args.title, 60), bicim(dil).tarih(acik.dueDate)) : null;
  },
};

// ---------------------------------------------------------------- Var olan fatura (T24)

/** Fatura kartlarının okuduğu alanlar */
const faturaSatirlari = () =>
  db()
    .select({
      id: s.invoices.id,
      date: s.invoices.date,
      supplier: s.invoices.supplier,
      supplierTaxNumber: s.invoices.supplierTaxNumber,
      invoiceNo: s.invoices.invoiceNo,
      amount: s.invoices.amount,
      discount: s.invoices.discount,
      payable: s.invoices.payable,
      unpaid: s.invoices.unpaid,
      outstanding: s.invoices.outstanding,
      allocated: s.invoices.allocated,
      ledgerBase: s.invoices.ledgerBase,
      dueDate: s.invoices.dueDate,
      category: s.invoices.category,
      needsReview: s.invoices.needsReview,
      source: s.invoices.source,
      branchId: s.invoices.branchId,
      companyWide: s.invoices.companyWide,
      createdAt: s.invoices.createdAt,
      periodDate: s.invoices.periodDate,
    })
    // para-kapsamı: faturanın şubesi yabancı para birimli şube olamaz (P3, src/lib/invoice-branch.ts); faturalar Türk lirasıdır
    .from(s.invoices)
    .$dynamic();
type FaturaSatiri = Awaited<ReturnType<typeof faturaSatirlari>>[number];
/** Faturanın şubesi; işletme geneli ya da seçilmemişse null */
const faturaninSubesi = (r: Pick<FaturaSatiri, "branchId" | "companyWide">): BranchScope | null => (r.companyWide ? null : r.branchId);

/** Kartın "Fatura" satırı: numarası (yoksa adı) ve günü */
function faturaAdi(r: { invoiceNo: string | null; date: string }, dil: Dil): string {
  const { m, dateTR } = yazi(dil);
  return `${r.invoiceNo ? cleanName(r.invoiceNo, 40) : m.fatura.adsiz(dateTR(r.date))} (${dateTR(r.date)})`;
}

/** Vadesi değişecek fatura: yalnız ödenmemişler; verilen alanlar yalnız ödenmiş faturalara uyuyorsa öyle söylenir */
async function vadeliFatura(input: FaturaBul, dil: Dil): Promise<FaturaSatiri> {
  const rows = await faturaSatirlari().orderBy(asc(s.invoices.date), asc(s.invoices.id));
  try {
    return await odenmemisFatura(rows.filter((r) => r.unpaid), input, dil, "vade");
  } catch (err) {
    if (err instanceof QuestionError || !(err instanceof ToolInputError)) throw err;
    const { hits, tedarikciler } = uyanFaturalar(rows, input);
    if (tedarikciler.length === 1 && hits.length && hits.every((r) => !r.unpaid)) throw new KartReddi(odemeKartMetin(dil).vade.odenmis);
    throw err;
  }
}

const vadeBefore = faturaHali.pick({ supplier: true, invoiceNo: true, date: true, payable: true, dueDate: true, unpaid: true });
type VadeBefore = z.output<typeof vadeBefore>;

/**
 * Tedarikçinin öbür türden de ödenmemiş kaydı varken (`obur`) söz hangisi olduğunu söylemiyor mu: "fatura" ya da "alım" geçmiyor,
 * kaydın düğmesi de seçilmedi. Öbür kayıt hangi şubenin olursa olsun sayılır; karta yalnız var olduğu yazılır
 */
async function turuBelirsiz(ctx: PreviewCtx, tedarikci: string, secenek: readonly string[], obur: () => Promise<boolean>): Promise<boolean> {
  const { soz = "", secim } = kisininSozu(ctx.turns);
  return !turuSoyledi(soz, tedarikci) && !(secim && secenek.some((x) => ayniMetin(x, secim))) && obur();
}

/** İki vade kartının ortak gövdesi: eski vade (yazılı ya da tahmini) → yeni vade. Yazılı vadesi olmayan faturada Geri al yok (yalnız boşaltmak eski hâli verirdi) */
function vadeKarti(r: FaturaSatiri, simdiki: string, hedef: string, ctx: PreviewCtx, ikiTur: boolean, yinelenen = false): Plan<{ invoiceId: number }, VadeBefore>["card"] {
  const dil = ctx.dil ?? "tr";
  const { m, e, tl, dateTR, dayText } = yazi(dil);
  const { vade, etiket: et } = odemeKartMetin(dil);
  const warnings = [vade.yalnizPanel];
  if (r.source === "parasut") warnings.push(vade.parasut);
  if (hedef < today(ctx)) warnings.unshift(vade.gecmis);
  if (ikiTur) warnings.unshift(vade.ikiTur);
  if (yinelenen) warnings.unshift(m.azOnceErtelendi);
  const undoable = r.dueDate !== null;
  return {
    title: vade.baslik(cleanName(r.supplier)),
    subject: cleanName(r.supplier),
    branch: m.isletmeGeneli,
    day: dayText(hedef),
    lines: [
      { label: e.fatura, to: faturaAdi(r, dil) },
      { label: et.odenecek, to: isPartiallyPaid(r) ? vade.kalan(tl(openBalance(r), 2), tl(r.payable, 2)) : tl(r.payable, 2) },
      { label: et.vade, from: r.dueDate === null ? vade.tahmini(dateTR(simdiki)) : dateTR(simdiki), to: dateTR(hedef) },
    ],
    effects: ["eposta", "nakit"],
    undo: undoable ? vade.geri : vade.geriElle,
    undoable,
    warnings,
  };
}

/** Üç haneden uzun olmayan sayı fatura numarasını ayırmaz: sözdeki "3" gün, adet ya da hafta da olabilir */
const KISA_NUMARA = /^\d{1,3}$/;

/**
 * Vade kartının sorma koşulları. Sözde aranacak ad tedarikçidir (şirket eki olmadan); birden çok ödenmemiş faturası varsa
 * faturanın numarası da. Kaydın şimdiki günü, vadesi ve tutarı sözde geçebilir
 */
async function vadeKosulu(r: FaturaSatiri, simdiki: string, yeni: KartDegerleri) {
  // para-kapsamı: yalnız ödenmemiş faturaların tedarikçi adı ve seçenek metni (sözde geçen ad ya da seçilen düğme hangisi)
  const rows = await db().select({ id: s.invoices.id, supplier: s.invoices.supplier, date: s.invoices.date, invoiceNo: s.invoices.invoiceNo, payable: s.invoices.payable }).from(s.invoices).where(eq(s.invoices.unpaid, true));
  const { adlar, karisan, belirsiz } = adKosulu(firmaCekirdegi(r.supplier), rows.map((x) => firmaCekirdegi(x.supplier)));
  const no = r.invoiceNo && !KISA_NUMARA.test(r.invoiceNo.trim()) ? r.invoiceNo : null;
  return {
    kayitSubesi: faturaninSubesi(r),
    adlar: belirsiz && no ? [...adlar, no] : adlar,
    karisan,
    belirsiz: belirsiz && !no,
    secenek: tekSecenek(rows.filter((x) => foldName(x.supplier) === foldName(r.supplier)), r, faturaSecenegi),
    degerler: { ...yeni, bilinenGunler: [r.date, simdiki], bilinenSayilar: [r.payable, openBalance(r)], ...(no ? { bilinenMetinler: [no] } : {}) },
  };
}

/** Kaydın seçenek metni iki dilde; aynı metinde ikinci kayıt varsa düğme hangisi olduğunu söylemez */
const tekSecenek = <T extends { id: number }>(rows: readonly T[], r: T, metin: (r: T, dil: Dil) => string): string[] => DILLER.map((d) => metin(r, d)).filter((x, i) => !rows.some((y) => y.id !== r.id && metin(y, DILLER[i]) === x));

const vadeHali = (r: FaturaSatiri): VadeBefore => ({ supplier: r.supplier, invoiceNo: r.invoiceNo, date: r.date, payable: r.payable, dueDate: r.dueDate, unpaid: r.unpaid });

async function vadeBayat(id: number, before: VadeBefore, dil: Dil): Promise<string | null> {
  const now = await faturaOku(id);
  if (!now) return onizlemeMetin(dil).fatura.yok;
  return (Object.keys(vadeBefore.shape) as (keyof VadeBefore)[]).every((k) => now[k] === before[k]) ? null : odemeKartMetin(dil).vade.degisti;
}

const invoicePostponeArgs = z.object({ invoiceId: z.number().int().positive(), by: z.enum(["week", "month"]), dueDate: z.string() });

/** Ödenmemiş faturanın vadesi bir hafta ya da bir ay ileri; vadesizse tahmini vadeden (eylemin hesabı: vadeErtelenince) */
const invoicePostpone: OpPreview<"fatura_vadesi_ertele", z.output<typeof invoicePostponeArgs>, VadeBefore> = {
  args: invoicePostponeArgs,
  before: vadeBefore,
  async preview(input, ctx) {
    const r = await vadeliFatura(input, ctx.dil ?? "tr");
    const by = POSTPONE[input.sure];
    const { simdiki, hedef } = await vadeErtelenince(r, by, latestDay(ctx));
    const yinelenen = await azOnceYapildi(ctx.userId, "fatura_vadesi_ertele", { invoiceId: r.id, by }, ctx.now);
    const kosul = await vadeKosulu(r, simdiki, { sure: input.sure, simdikiGun: simdiki });
    const ikiTur = await turuBelirsiz(ctx, r.supplier, kosul.secenek, () => acikAlimiVar(r));
    return {
      card: vadeKarti(r, simdiki, hedef, ctx, ikiTur, yinelenen),
      args: { invoiceId: r.id, by, dueDate: hedef },
      before: vadeHali(r),
      branch: null,
      touches: await faturaninHesabi(r),
      durum: yinelenen || ikiTur,
      ...kosul,
    };
  },
  async stale(args, before, dil = "tr") {
    const bayat = await vadeBayat(args.invoiceId, before, dil);
    if (bayat) return bayat;
    const [r] = await db().select({ supplier: s.invoices.supplier, supplierTaxNumber: s.invoices.supplierTaxNumber, date: s.invoices.date, dueDate: s.invoices.dueDate }).from(s.invoices).where(eq(s.invoices.id, args.invoiceId)).limit(1);
    // Gecikmiş vade bugünden, vadesiz fatura vade ayarından sayılır: ikisi de kart açıkken değişebilir
    return r && (await vadeErtelenince(r, args.by, todayTR())).hedef === args.dueDate ? null : odemeKartMetin(dil).vade.gunDegisti;
  },
};

const invoiceDueArgs = z.object({ invoiceId: z.number().int().positive(), dueDate: z.string() });

/** Ödenmemiş faturanın vadesi söylenen güne. Eylem ödenmiş faturaya ve olmayan kimliğe bakmaz: kart bakar */
const invoiceDue: OpPreview<"fatura_vadesi_ayarla", z.output<typeof invoiceDueArgs>, VadeBefore> = {
  args: invoiceDueArgs,
  before: vadeBefore,
  async preview(input, ctx) {
    askWeek(ctx, [input.vade], false, [input.tedarikci, "vade", "due date"]);
    const r = await vadeliFatura(input, ctx.dil ?? "tr");
    const red = redMetin(ctx.dil ?? "tr").vade;
    if (input.vade < r.date) throw new KartReddi(red.faturadanOnce(yazi(ctx.dil).dateTR(r.date)));
    const bugun = latestDay(ctx);
    if (input.vade > `${Number(bugun.slice(0, 4)) + 2}${bugun.slice(4)}`) throw new KartReddi(red.enUzak);
    if (input.vade === r.dueDate) throw degisiklikYok(red.faturaZaten, ctx.dil);
    const simdiki = await vadeTahmini(r);
    const kosul = await vadeKosulu(r, simdiki, { gun: input.vade, simdikiGun: simdiki });
    const ikiTur = await turuBelirsiz(ctx, r.supplier, kosul.secenek, () => acikAlimiVar(r));
    return { card: vadeKarti(r, simdiki, input.vade, ctx, ikiTur), args: { invoiceId: r.id, dueDate: input.vade }, before: vadeHali(r), branch: null, touches: await faturaninHesabi(r), durum: ikiTur, ...kosul };
  },
  stale: (args, before, dil = "tr") => vadeBayat(args.invoiceId, before, dil),
};

/** Tek tedarikçinin bütün faturalarında arayan kartın gösterdiği en çok seçenek; daha çoksa numarası ya da günü sorulur */
const KATEGORI_SECENEK = 8;
const invoiceCategoryArgs = z.object({ invoiceId: z.number().int().positive(), supplier: z.string(), category: z.string() });
const kategoriAlanlari = faturaHali.pick({ supplier: true, invoiceNo: true, date: true, payable: true, category: true, needsReview: true });
/** `fiyat`: kategori değişince hammadde fiyatı da yazılabilir; Geri al'ın iletisi bunu söyler */
const kategoriBefore = kategoriAlanlari.extend({ fiyat: z.literal(true).optional() });
type KategoriBefore = z.output<typeof kategoriBefore>;
const kategoriHali = (r: FaturaSatiri): KategoriBefore => ({ supplier: r.supplier, invoiceNo: r.invoiceNo, date: r.date, payable: r.payable, category: r.category, needsReview: r.needsReview });

async function kategoriBayat(id: number, before: KategoriBefore, dil: Dil): Promise<string | null> {
  const now = await faturaOku(id);
  if (!now) return onizlemeMetin(dil).fatura.yok;
  return (Object.keys(kategoriAlanlari.shape) as (keyof typeof kategoriAlanlari.shape)[]).every((k) => now[k] === before[k]) ? null : odemeKartMetin(dil).kategori.degisti;
}

/**
 * Tek faturanın kategorisi. Kapalı ay ve bağlı faturasız alım reddi eylemin kendi denetimiyle (salt okur) önceden söylenir;
 * eylem ikisini de kilidin içinde yeniden denetler. Pasif kategori önerilmez (eylem onu "Geri al" için kabul eder)
 */
const invoiceCategory: OpPreview<"fatura_kategorisi", z.output<typeof invoiceCategoryArgs>, KategoriBefore> = {
  args: invoiceCategoryArgs,
  before: kategoriBefore,
  async preview(input, ctx) {
    const { m, e, dil, tl, dayText } = yazi(ctx.dil);
    const { kategori: k, etiket: et } = odemeKartMetin(dil);
    // Yeniden eskiye: sorulursa düğmeler son faturalar olsun
    const rows = await faturaSatirlari().orderBy(desc(s.invoices.date), desc(s.invoices.id));
    const { hits, tedarikciler } = uyanFaturalar(rows, input);
    if (tedarikciler.length === 1 && hits.length > KATEGORI_SECENEK) {
      throw new QuestionError(`${tedarikciler[0]} adına ${hits.length} fatura var. Kullanıcıya faturanın numarasını ya da gününü sor; kendin seçme.`, question("fatura", k.cok(tedarikciler[0], hits.length), []));
    }
    const r = tekFatura(rows, input, dil, "kategori");
    const cats = await readInvoiceCategories(db());
    const etkin = cats.filter((c) => c.active);
    const hedef = pickByName(etkin, input.kategori, (c) => c.name, "Fatura kategorisi", `Kategoriler: ${etkin.map((c) => cleanName(c.name, 40)).join(", ")}.`, { field: "kategori", text: k.hangisi }, dil);
    if (hedef.key === r.category) {
      if (r.needsReview) throw new ToolInputError(`Faturanın kategorisi zaten ${cleanName(hedef.name)}; yalnız kontrol bekliyor (kullanıcı isterse fatura_islemi, is=kontrol_edildi). Kart açılmadı.`);
      throw NO_CHANGE(`Faturanın kategorisi zaten ${cleanName(hedef.name)}`);
    }
    const kapali = await kapaliFatura(r, dil);
    if (kapali) throw new KartReddi(kapali);
    const bagli = await bagliAlimReddi(cats, r, hedef.key, dil);
    if (bagli) throw new KartReddi(bagli);
    // Gelir-gider KDV hariç sayar: kartın "Tutar"ından (ödenecek) farklıdır
    const etki = await kategoriEtkisi(cats, r, hedef.key, dil);
    const warnings: string[] = [];
    if (etki.tasinan) warnings.push(k.yerDegisir(tl(etki.tasinan, 2), etki.eski, etki.yeni));
    if (etki.cikan) warnings.push(k.cikar(tl(etki.cikan, 2), etki.eski, cleanName(hedef.name)));
    if (etki.giren) warnings.push(k.girer(tl(etki.giren, 2), etki.yeni));
    if (!etki.tasinan && !etki.cikan && !etki.giren) warnings.push(k.yerinde);
    if (etki.bagliKalir) warnings.push(k.bagliKalir);
    // Bağlı kalemli komisyon faturasını eylem kontrole alır ya da kontrolde tutar
    const bekler = hedef.key === COMMISSION_CATEGORY && (await bagliKalemi(r.id));
    if (bekler) warnings.push(k.kontrolBekler);
    const [eskiAyri, yeniAyri] = [isSeparateCategory(cats, r.category), isSeparateCategory(cats, hedef.key)];
    if (eskiAyri !== yeniAyri) warnings.push(k.stok);
    const fiyat = eskiAyri && !yeniAyri && (await fiyatYazabilir(r));
    if (fiyat) warnings.push(k.fiyat);
    if ((await acceptedStockOnly(db())).has(r.id)) warnings.push(k.karar);
    const lines: OpCardLine[] = [
      { label: e.fatura, to: faturaAdi(r, dil) },
      { label: e.tutar, to: tl(r.payable, 2) },
      { label: e.kategori, from: cleanName(categoryName(cats, r.category)), to: cleanName(hedef.name) },
    ];
    if (bekler) lines.push({ label: et.kontrol, ...(r.needsReview ? {} : { from: k.edildi }), to: k.bekliyor });
    else if (r.needsReview) lines.push({ label: et.kontrol, from: k.bekliyor, to: k.edildi });
    return {
      card: {
        title: k.baslik(cleanName(r.supplier)),
        subject: cleanName(r.supplier),
        branch: m.isletmeGeneli,
        day: dayText(r.date),
        lines,
        effects: ["gelirGider"],
        undo: k.geri,
        undoable: true,
        warnings,
      },
      args: { invoiceId: r.id, supplier: cleanName(r.supplier), category: hedef.key },
      before: { ...kategoriHali(r), ...(fiyat ? { fiyat } : {}) },
      branch: null,
      kayitSubesi: faturaninSubesi(r),
    };
  },
  async stale(args, before, dil = "tr") {
    const bayat = await kategoriBayat(args.invoiceId, before, dil);
    if (bayat) return bayat;
    return (await readInvoiceCategories(db())).some((c) => c.key === args.category && c.active) ? null : odemeKartMetin(dil).kategori.pasif;
  },
};

const subeArgs = z.object({ invoiceId: z.number().int().positive(), supplier: z.string(), value: z.string().min(1).max(40), sube: z.string().nullable() });

/**
 * Tek faturanın şubesi (işletme geneli yalnız açıkça söylenince; "seçilmemiş" kartla yazılmaz). Kapalı ayın faturasında da
 * olur (docs/DONEM-KAPANISI.md): işletmenin toplamı değişmez, kart yalnız uyarır. Tedarikçinin varsayılan şubesi değişmez
 */
const invoiceBranch: OpPreview<"faturanin_geldigi_sube", z.output<typeof subeArgs>, z.output<typeof zFaturaSubesi>> = {
  args: subeArgs,
  before: zFaturaSubesi,
  async preview(input, ctx) {
    const { m, e, dil, tl, dayText } = yazi(ctx.dil);
    const { fatura: f, etiket: et } = stokKartMetin(dil);
    const secenekler = invoiceBranchOptions(ctx.branches).map((o) => ({ ...o, label: o.value === INVOICE_SHARED ? m.isletmeGeneli : o.label }));
    const hedef = secenekler.find((o) => o.value === input.sube || foldName(o.label) === foldName(input.sube) || (o.value === INVOICE_SHARED && isletmeGeneliMi(input.sube)));
    if (!hedef) throw new KartReddi(m.red.subeYok(cleanName(input.sube, 40), secenekler.map((o) => o.label).join(", ")));
    const rows = await faturaSatirlari().orderBy(desc(s.invoices.date), desc(s.invoices.id));
    const { hits, tedarikciler } = uyanFaturalar(rows, input);
    if (tedarikciler.length === 1 && hits.length > KATEGORI_SECENEK) {
      throw new QuestionError(`${tedarikciler[0]} adına ${hits.length} fatura var. Kullanıcıya faturanın numarasını ya da gününü sor; kendin seçme.`, question("fatura", odemeKartMetin(dil).kategori.cok(tedarikciler[0], hits.length), []));
    }
    const r = tekFatura(rows, input, dil, "sube");
    const once = await faturaSubesiOku(r.id);
    if (!once) throw new KartReddi(m.fatura.yok);
    if (once.value === hedef.value) throw NO_CHANGE(`Faturanın şubesi zaten ${hedef.label}`);
    const adi = (v: string | null) => (v === null ? f.secilmemis : v === INVOICE_SHARED ? m.isletmeGeneli : (ctx.branches.find((b) => b.id === v)?.name ?? v));
    const kapali = await kapaliAy(r.date, dil);
    return {
      card: {
        title: f.baslik(cleanName(r.supplier), hedef.label),
        subject: cleanName(r.supplier),
        branch: m.isletmeGeneli,
        day: dayText(r.date),
        lines: [
          { label: e.fatura, to: faturaAdi(r, dil) },
          { label: e.tutar, to: tl(r.payable, 2) },
          { label: et.faturaSubesi, from: adi(once.value), to: hedef.label },
        ],
        effects: ["gelirGider", "stok"],
        undo: f.geri,
        undoable: true,
        warnings: [...(kapali ? [f.kapali(kapali)] : []), f.uyari],
      },
      args: { invoiceId: r.id, supplier: cleanName(r.supplier), value: hedef.value, sube: hedef.value === INVOICE_SHARED ? null : hedef.label },
      before: once,
      branch: ALL_BRANCHES,
      // Kaydın eski ve yeni şubesi
      kayitSubesi: faturaninSubesi(r),
      oburSube: hedef.value === INVOICE_SHARED ? null : hedef.value,
    };
  },
  async stale(args, before, dil = "tr") {
    const now = await faturaSubesiOku(args.invoiceId);
    if (!now) return onizlemeMetin(dil).fatura.yok;
    return JSON.stringify(now) === JSON.stringify(before) ? null : stokKartMetin(dil).fatura.degisti;
  },
};

const invoiceCheckArgs = z.object({ invoiceId: z.number().int().positive(), supplier: z.string() });

/** Kontrol bekleyen tek fatura: kategorisi doğru denir. Kalemi hammaddeye bağlı ama kategorisi mal alışı olmayan fatura eylemde kontrolde kalır: kart açılmaz */
const invoiceCheck: OpPreview<"fatura_kontrol_edildi", z.output<typeof invoiceCheckArgs>, KategoriBefore> = {
  args: invoiceCheckArgs,
  before: kategoriBefore,
  async preview(input, ctx) {
    const { m, e, dil, tl, dayText } = yazi(ctx.dil);
    const { kategori: k, kontrol, etiket: et } = odemeKartMetin(dil);
    const rows = await faturaSatirlari().where(eq(s.invoices.needsReview, true)).orderBy(desc(s.invoices.date), desc(s.invoices.id));
    const r = tekFatura(rows, input, dil, "kontrol");
    const kararli = (await acceptedStockOnly(db())).has(r.id);
    if (!kararli && (await stockOnlyIds(db(), [r.id])).length) throw new KartReddi(kontrol.kalir);
    return {
      card: {
        title: kontrol.baslik(cleanName(r.supplier)),
        subject: cleanName(r.supplier),
        branch: m.isletmeGeneli,
        day: dayText(r.date),
        lines: [
          { label: e.fatura, to: faturaAdi(r, dil) },
          { label: e.tutar, to: tl(r.payable, 2) },
          { label: e.kategori, to: kontrol.tahmin(cleanName(categoryName(await readInvoiceCategories(db()), r.category))) },
          { label: et.kontrol, from: k.bekliyor, to: k.edildi },
        ],
        effects: [],
        undo: kontrol.geri,
        undoable: true,
        warnings: [kontrol.uyari, ...(kararli ? [kontrol.karar] : [])],
      },
      args: { invoiceId: r.id, supplier: cleanName(r.supplier) },
      before: kategoriHali(r),
      branch: null,
      kayitSubesi: faturaninSubesi(r),
    };
  },
  stale: (args, before, dil = "tr") => kategoriBayat(args.invoiceId, before, dil),
};

// ---------------------------------------------------------------- Faturası beklenen kasadan alım (T24)

const alimBefore = z.object({ date: z.string(), amount: z.number(), store: z.string().nullable(), receiptDate: z.string().nullable(), branchId: z.string() });
type AlimBefore = z.output<typeof alimBefore>;
const alimHali = (r: PendingCashOutInvoice): AlimBefore => ({ date: r.date, amount: r.amount, store: r.store, receiptDate: r.receiptDate, branchId: r.branchId });

/**
 * Faturası beklenen tek kasadan alım: gün, sonra yer ve tutar. Alışverişin yeri modele gitmez (isletme-tools.ts ile aynı):
 * modelin metni gün · tutar · şube, kişinin düğmeleri yeri de söyler
 */
async function bekleyenTekAlim(input: { gun: string; yer?: string; tutar?: number; sube?: string }, ctx: PreviewCtx, cikti: CiktiAdi): Promise<PendingCashOutInvoice> {
  const dil = ctx.dil ?? "tr";
  const { kasa } = odemeKartMetin(dil);
  const { tl, dateTR } = yazi(dil);
  const scope = input.sube ? physicalBranch(input.sube, ctx.scope, ctx.branches, cikti, dil).id : ctx.scope;
  let hits = (await bekleyenAlimlar(scope, ctx.branches)).filter((r) => r.date === input.gun);
  if (!hits.length) throw new ToolInputError(`${yazi("tr").dateTR(input.gun)} günü faturası beklenen kasadan alım yok (kasadan_cikanlar ile günü kontrol edin; liste Faturalar › Kontrol'de).`);
  if (input.yer) hits = hits.filter((r) => foldName(r.store ?? "").includes(foldName(input.yer!)));
  if (input.tutar !== undefined) hits = hits.filter((r) => Math.abs(r.amount - input.tutar!) < 0.01);
  if (!hits.length) throw new ToolInputError("Verilen yer ya da tutarla o gün faturası beklenen kasadan alım bulunamadı (kasadan_cikanlar ile tutarı kontrol edin; yerleri Faturalar › Kontrol'de).");
  if (hits.length > 1) {
    const ad = (r: PendingCashOutInvoice) => ctx.branches.find((b) => b.id === r.branchId)?.name ?? r.branchId;
    // dil-sabit: model okur
    const found = `O gün faturası beklenen ${hits.length} kasadan alım var: ${hits.slice(0, 6).map((r) => `${dateTR(r.date)} · ${tl(r.amount, 2)} · ${ad(r)}`).join("; ")}.`;
    const texts = hits.map((r) => `${dateTR(r.date)} · ${r.store ? cleanName(r.store, 40) : kasa.yersiz} · ${tl(r.amount, 2)} · ${ad(r)}`);
    if (new Set(texts).size === 1) throw new ToolInputError(`${found} Gün, yer ve tutar aynı: asistan ayıramaz; kullanıcı Faturalar ekranından seçer (/panel/faturalar).`);
    throw new QuestionError(`${found} Kullanıcıya hangisi olduğunu sor (yer ya da tutar).`, question("satir", kasa.hangisi, texts.map((x) => option(x))));
  }
  return hits[0];
}

/** Alım kartlarının ilk satırları: gün, yer (yalnız kartta), tutar, şube */
function alimSatirlari(r: PendingCashOutInvoice, ctx: PreviewCtx): { lines: OpCardLine[]; sube: string } {
  const dil = ctx.dil ?? "tr";
  const { e, tl, dayText } = yazi(dil);
  const { kasa, etiket: et } = odemeKartMetin(dil);
  const sube = ctx.branches.find((b) => b.id === r.branchId)?.name ?? r.branchId;
  return {
    sube,
    lines: [
      { label: et.kasaGunu, to: dayText(r.date) },
      { label: e.yer, to: r.store ? cleanName(r.store, 60) : kasa.yersiz, yalnizKart: true },
      { label: e.tutar, to: tl(r.amount, 2) },
      { label: e.sube, to: sube },
    ],
  };
}

async function alimBayat(id: number, before: AlimBefore, dil: Dil): Promise<string | null> {
  const { kasa } = odemeKartMetin(dil);
  const now = await bekleyenAlim(id);
  if (!now) return kasa.beklemiyor;
  const hal = alimHali(now);
  return (Object.keys(alimBefore.shape) as (keyof AlimBefore)[]).every((k) => hal[k] === before[k]) ? null : kasa.degisti;
}

/**
 * Kasadan çıkanın gideri: kart "gider sayılır" derken ay kapandıysa (ya da "karar bekler" derken açıldıysa) neden yazılmaz,
 * yoksa null. Bayatlık ve yazımdan hemen önce (apply.ts) sorulur; giderin günü yazımınkiyle aynı kuraldan
 */
export async function kapanisDegisti(args: { date: string; toExpenses: boolean; giderBekler?: true; receipt?: { receiptDate: string | null } | null }, dil: Dil): Promise<string | null> {
  if (!args.toExpenses) return null;
  const gun = expenseDateFor(args.date, args.receipt?.receiptDate ?? null);
  return Boolean(await kapaliAy(gun, dil)) === Boolean(args.giderBekler) ? null : onizlemeMetin(dil).kasa.kapanisDegisti(bicim(dil).monthLabel(monthOf(gun)));
}

/**
 * Giderin günü kapalı aydaysa neden yazılmaz (yoksa null). Eylem ve kasanın yazım yolu kapalı aya bakmaz: kayıt "bekleyen"
 * olur, Ayarlar › Dönem kapanışı'nda karar verilene dek hiçbir hesaba girmez. Kart öyle bir kayıt açmaz; önizleme, bayatlık
 * ve yazımdan hemen önce (apply.ts) sorulur
 */
export async function kapaliAyaGider(expenseDay: string, dil: Dil): Promise<string | null> {
  const ay = await kapaliAy(expenseDay, dil);
  return ay && odemeKartMetin(dil).kasa.kapali(ay);
}

/** Aynı kural Aylık harcamalar'ın kendi kaydında (harcama_ekle): kullanıcıyı o ekrana götürür */
export async function kapaliAyaHarcama(day: string, dil: Dil): Promise<string | null> {
  const ay = await kapaliAy(day, dil);
  return ay && onizlemeMetin(dil).harcama.kapaliAy(ay);
}

const alimGiderArgs = z.object({ cashOutId: z.number().int().positive(), categoryId: z.number().int().positive(), amount: z.number(), expenseDay: z.string(), branchId: z.string() });

/** Faturası gelmeyecek kasadan alımı Aylık harcamalar'a yazar. Geri alması silmek olurdu: kartta Geri al yok */
const cashOutExpense: OpPreview<"kasadan_alim_gidere_yaz", z.output<typeof alimGiderArgs>, AlimBefore> = {
  args: alimGiderArgs,
  before: alimBefore,
  async preview(input, ctx) {
    const { e, dil, dayText, monthLabel } = yazi(ctx.dil);
    const { kasa, etiket: et } = odemeKartMetin(dil);
    const r = await bekleyenTekAlim(input, ctx, "islem:kasadan_alim_gidere_yaz");
    paraKartiKapisi("islem:kasadan_alim_gidere_yaz", r.branchId, ctx.branches);
    const cat = pickCategory(await activeCategories(), input.kategori, dil);
    const expenseDay = expenseDateFor(r.date, r.receiptDate);
    const kapali = await kapaliAyaGider(expenseDay, dil);
    if (kapali) throw new KartReddi(kapali);
    const { lines, sube } = alimSatirlari(r, ctx);
    const ay = monthOf(expenseDay);
    const warnings = [kasa.ikiKez];
    if (r.date > addDays(today(ctx), -7)) warnings.push(kasa.yeni);
    return {
      card: {
        title: kasa.baslikYaz,
        subject: kasa.konu(yazi(dil).dateTR(r.date)),
        branch: sube,
        day: dayText(expenseDay),
        lines: [...lines, { label: e.kategori, to: cleanName(kayitliKategori(cat.name, dil)) }, { label: et.harcamaGunu, to: dayText(expenseDay) }, { label: et.odeme, to: kasa.nakit }],
        effects: ["gelirGider"],
        money: [{ label: kasa.harcamalar(monthLabel(ay)), delta: r.amount, month: ay }],
        undo: kasa.geriYaz,
        undoable: false,
        warnings,
      },
      args: { cashOutId: r.id, categoryId: cat.id, amount: r.amount, expenseDay, branchId: r.branchId },
      before: alimHali(r),
      branch: r.branchId,
    };
  },
  async stale(args, before, dil = "tr") {
    const bayat = await alimBayat(args.cashOutId, before, dil);
    if (bayat) return bayat;
    const [c] = await db().select({ active: s.expenseCategories.active }).from(s.expenseCategories).where(eq(s.expenseCategories.id, args.categoryId)).limit(1);
    if (!c?.active) return onizlemeMetin(dil).harcama.kategoriYok;
    return kapaliAyaGider(args.expenseDay, dil);
  },
};

const alimCikarArgs = z.object({ cashOutId: z.number().int().positive() });

/** Kasadan alımı fatura bekleyenler listesinden çıkarır; hiçbir hesaba yazılmaz. Yalnız bekleyen satırda açılır (eylem iki kez sayılanı da kabul eder) */
const cashOutDismiss: OpPreview<"kasadan_alim_listeden_cikar", z.output<typeof alimCikarArgs>, AlimBefore> = {
  args: alimCikarArgs,
  before: alimBefore,
  async preview(input, ctx) {
    const { dil, dateTR, dayText } = yazi(ctx.dil);
    const { kasa, etiket: et } = odemeKartMetin(dil);
    const r = await bekleyenTekAlim(input, ctx, "islem:kasadan_alim_listeden_cikar");
    paraKartiKapisi("islem:kasadan_alim_listeden_cikar", r.branchId, ctx.branches);
    const { lines, sube } = alimSatirlari(r, ctx);
    return {
      card: {
        title: kasa.baslikCikar,
        subject: kasa.konu(dateTR(r.date)),
        branch: sube,
        day: dayText(r.date),
        lines: [...lines, { label: et.liste, from: kasa.bekliyor, to: kasa.cikarildi }],
        effects: [],
        undo: kasa.geriCikar,
        undoable: true,
        warnings: [kasa.gorunmez, kasa.birSaat],
      },
      args: { cashOutId: r.id },
      before: alimHali(r),
      branch: r.branchId,
    };
  },
  stale: (args, before, dil = "tr") => alimBayat(args.cashOutId, before, dil),
};

// ---------------------------------------------------------------- Tedarikçinin hesabı (T24 2. bölüm)

const borcArgs = z.object({
  cardId: z.number().int().positive(),
  amount: z.number().positive(),
  date: z.string(),
  description: z.string().min(1).max(200),
  costMode: z.enum(["fatura", "gider"]),
  categoryId: z.number().int().positive().nullable(),
  /** Giderin şubesi; null işletme geneli. Yalnız gidere yazılan alımda anlamlı */
  branchId: z.string().nullable(),
  dueDate: z.string().nullable(),
  note: z.string().max(500).nullable(),
});
/** `ayni`: kart açılırken aynı gün ve tutarda kaç alım vardı (araya giren ikinci kayıt onayda yakalanır) */
const borcBefore = z.object({ ayni: z.number().int().min(0) });

/** Yakın günün, bu tedarikçinin adıyla eşleşen işlenmemiş kasa satırları (eylemin kendi denetimi): kart hangisi olduğunu seçemez */
async function kasadaVar(cardId: number, date: string, dil: Dil): Promise<string | null> {
  const card = await kartOku(cardId);
  if (!card) return cariKartMetin(dil).borc.kart;
  const { dateTR, tl } = yazi(dil);
  const bulunan = await kasaCheck(db(), card, date);
  return bulunan.length ? cariKartMetin(dil).borc.kasada(bulunan.slice(0, 6).map((l) => `${dateTR(l.date)}, ${tl(l.amount, 2)}`).join("; ")) : null;
}

const enUzakVade = (ctx: PreviewCtx) => `${Number(latestDay(ctx).slice(0, 4)) + 2}${latestDay(ctx).slice(4)}`;

/** Faturasız alımı tedarikçinin hesabına borç yazar. Geri alması silmek olurdu: kartta Geri al yok */
const supplierDebt: OpPreview<"tedarikci_borcu_ekle", z.output<typeof borcArgs>, z.output<typeof borcBefore>> = {
  args: borcArgs,
  before: borcBefore,
  async preview(input, ctx) {
    const { m, e, dil, tl, dateTR, dayText, monthLabel } = yazi(ctx.dil);
    const { borc, etiket: et } = cariKartMetin(dil);
    askWeek(ctx, [input.alimGunu], true, [input.tedarikci, input.neAlindi]);
    if (input.alimGunu > latestDay(ctx)) throw new ToolInputError("Alım günü ileri bir tarih olamaz.");
    if (monthOf(input.alimGunu) < monthOf(today(ctx))) throw new ToolInputError("Alım günü geçmiş ayda: geçmiş ayın alımını kullanıcı Tedarikçiler › tedarikçi › Borç ekle'den, ayı onaylayarak girer (/panel/tedarikciler). Kart açılmadı.");
    if (input.vade && input.vade < input.alimGunu) throw new ToolInputError("Vade alım gününden önce olamaz.");
    if (input.vade && input.vade > enUzakVade(ctx)) throw new ToolInputError("Vade en çok iki yıl sonrası olabilir. Kart açılmadı.");
    const gidere = input.gider === "gidere_yaz";
    if (!gidere && (input.kategori || input.sube)) throw new ToolInputError("kategori ve sube yalnız gidere_yaz ile verilir: faturası gelecek alımın gideri faturayla yazılır.");
    if (gidere && !input.kategori) {
      const adlar = (await activeCategories()).map((c) => cleanName(kayitliKategori(c.name, dil), 60));
      throw new QuestionError("Gidere yazılacak alımda gider kategorisi gerekir. Kullanıcıya hangi kategori olduğunu sor.", question("kategori", m.soru.kategori, adlar.map((x) => option(x))));
    }
    const neAlindi = plainText(input.neAlindi);
    if (!neAlindi) throw new ToolInputError("Ne alındığı boş olamaz.");
    // dil-sabit: model okur
    const card = await tedarikciKarti(input.tedarikci, dil, "İlk borç kartı açar; bunu Tedarikçiler › tedarikçi › Borç ekle'den kullanıcı yapar");
    const sube = gidere ? expenseBranch(input.sube, ctx.scope, ctx.branches, "islem:tedarikci_borcu_ekle", dil) : null;
    const cat = gidere ? pickCategory(await activeCategories(), input.kategori!, dil) : null;
    const kapali = gidere ? await kapaliAyaGider(input.alimGunu, dil) : null;
    if (kapali) throw new KartReddi(kapali);
    const kasada = await kasadaVar(card.id, input.alimGunu, dil);
    if (kasada) throw new KartReddi(kasada);
    const tam = (await kartOku(card.id))!;
    const vadeGunu = await kartVadeGunu(tam);
    const [ayni, para, items] = await Promise.all([ayniAlimSayisi(db(), card.id, input.alimGunu, input.tutar), hesaptakiPara(card.id), readAccountItems(db(), card.id, vadeGunu)]);
    const faturalar = (await faturaKimlikleri(items.filter((i) => i.kind === "invoice").map((i) => i.id))).filter((f) => f.payable > 0 && Math.abs(f.payable - input.tutar) <= linkTolerance(f.payable));
    const warnings = [
      ...(ayni ? [borc.ayni] : []),
      ...faturalar.slice(0, 2).map((f) => borc.faturasi(cleanName(invoiceLabel(f, dil), 40), tl(f.payable, 2))),
      ...(para > EPS ? [borc.hesaptaki(tl(para, 2))] : []),
      gidere ? borc.gideri : borc.gelecek,
    ];
    const vade = dueOf({ date: input.alimGunu, dueDate: input.vade ?? null }, vadeGunu);
    const not = plainText(input.aciklama);
    const ay = monthOf(input.alimGunu);
    const ad = cleanName(card.name);
    return {
      card: {
        title: borc.baslik(ad, tl(input.tutar, 2)),
        subject: ad,
        branch: sube?.label ?? m.isletmeGeneli,
        day: dayText(input.alimGunu),
        lines: [
          { label: et.alimGunu, to: dayText(input.alimGunu) },
          { label: e.neAlindi, to: neAlindi, yalnizKart: true },
          { label: e.tutar, to: tl(input.tutar, 2) },
          { label: et.vade, to: vade.estimated ? borc.tahmini(dateTR(vade.date)) : dateTR(vade.date) },
          { label: et.gider, to: cat && sube ? borc.gidere(cleanName(kayitliKategori(cat.name, dil)), sube.label) : borc.faturayla },
          ...(not ? [{ label: e.not, to: not }] : []),
        ],
        effects: gidere ? ["nakit", "gelirGider"] : ["nakit"],
        money: [{ label: m.tedarikci.bakiye(cleanName(card.name, 40)), delta: input.tutar, month: ay }, ...(gidere ? [{ label: borc.harcamalar(monthLabel(ay)), delta: input.tutar, month: ay }] : [])],
        undo: borc.geri,
        undoable: false,
        warnings,
        confirmAmounts: [{ label: et.borcTutari, amount: input.tutar }],
      },
      args: { cardId: card.id, amount: input.tutar, date: input.alimGunu, description: neAlindi, costMode: gidere ? "gider" : "fatura", categoryId: cat?.id ?? null, branchId: sube?.branchId ?? null, dueDate: input.vade ?? null, note: not },
      before: { ayni },
      branch: sube?.branchId ?? null,
      keys: [`cari:${card.id}`],
    };
  },
  async stale(args, before, dil = "tr") {
    const { borc } = cariKartMetin(dil);
    const kasada = await kasadaVar(args.cardId, args.date, dil);
    if (kasada) return kasada;
    if ((await ayniAlimSayisi(db(), args.cardId, args.date, args.amount)) !== before.ayni) return borc.arada;
    if (args.costMode !== "gider") return null;
    if (monthOf(args.date) < monthOf(businessDate())) return borc.gecmisAy;
    const [c] = await db().select({ active: s.expenseCategories.active }).from(s.expenseCategories).where(eq(s.expenseCategories.id, args.categoryId ?? 0)).limit(1);
    return c?.active ? kapaliAyaGider(args.date, dil) : borc.kategori;
  },
};

type AlimBul = { tedarikci: string; alim?: string; alimGunu?: string; tutar?: number };
type BagsizAlim = Awaited<ReturnType<typeof bagsizAlimlar>>[number];

/** Alımı bulmadan önce tedarikçi: kartı olmayanın hesabında alım da yoktur. dil-sabit-blok: model okur */
const alimTedarikcisi = (input: AlimBul, dil: Dil) => tedarikciKarti(input.tedarikci, dil, "Hesabında faturasız alım da yoktur; ad doğru mu kontrol edin");

/** Ödenmemiş tek faturasız alım (Ödemeler'de ve Tedarikçiler'de açık görünen) */
async function acikAlim(input: AlimBul, dil: Dil) {
  const card = await alimTedarikcisi(input, dil);
  const havuz = (await bagsizAlimlar(card.id)).filter((d) => d.kalan > EPS);
  return { card: (await kartOku(card.id))!, havuz, d: tekAlim(havuz, input, dil, () => new KartReddi(redMetin(dil).acikAlimYok(cleanName(card.name)))) };
}

const alimSatiri = (d: BagsizAlim, dil: Dil): OpCardLine => ({ label: cariKartMetin(dil).etiket.alim, to: `${alimAdi(d, dil)} · ${yazi(dil).dateTR(d.date)}`, yalnizKart: true });

const odenenAlimArgs = z.object({ debtId: z.number().int().positive(), cardId: z.number().int().positive() });
const odenenAlimBefore = cariAlimHali.omit({ remindAfter: true, dueDate: true }).extend({ hesaptan: z.number(), sekil: z.enum(CARI_METHODS), gun: z.string(), aday: z.number().int().nullable() });

/** Faturasız alımın kalanını ödendi yapar: hesaptaki para sayılır, kalan için ödeme kaydı. Geri alması yalnız ekrandan */
const debtPaid: OpPreview<"faturasiz_alim_odendi", z.output<typeof odenenAlimArgs>, z.output<typeof odenenAlimBefore>> = {
  args: odenenAlimArgs,
  before: odenenAlimBefore,
  async preview(input, ctx) {
    const { m, dil, tl, dayText } = yazi(ctx.dil);
    const { odendi, etiket: et } = cariKartMetin(dil);
    const { card, d } = await acikAlim(input, dil);
    const [{ hesaptan, sekil }, idx] = await Promise.all([odemePayi(card, d.id, d.kalan), loadCariIndex()]);
    const kayit = round2(d.kalan - hesaptan);
    const bugun = latestDay(ctx);
    const aday = gucluAday(idx, card.id, d.id);
    const [fatura] = aday ? await faturaKimlikleri([aday]) : [];
    const ad = cleanName(card.name);
    const { supplierId, date, amount, description, invoiceId, kalan } = alimHaliOf(d, d.kalan);
    return {
      card: {
        title: odendi.baslik(ad, tl(d.kalan, 2)),
        subject: ad,
        branch: m.isletmeGeneli,
        day: dayText(bugun),
        lines: [
          alimSatiri(d, dil),
          { label: et.kalan, to: tl(d.kalan, 2) },
          ...(hesaptan > EPS ? [{ label: et.hesaptan, to: tl(hesaptan, 2) }] : []),
          { label: et.kayit, to: kayit > EPS ? odendi.bugun(tl(kayit, 2), m.tedarikci.sekil[sekil === "kasa" ? "elden" : sekil]) : odendi.kayitYok },
        ],
        effects: ["eposta", "nakit"],
        // Hesaptan karşılanan kısım nakit çıkışı değildir: o para ödenirken yazılmıştı
        money: kayit > EPS ? [{ label: m.tedarikci.bakiye(cleanName(card.name, 40)), delta: -kayit, month: monthOf(bugun) }] : [],
        undo: kayit <= EPS ? odendi.geriHesaptan : hesaptan > EPS ? odendi.geriSayili(tl(hesaptan, 2)) : odendi.geri,
        undoable: false,
        warnings: [
          ...(fatura ? [odendi.faturasi(cleanName(invoiceLabel(fatura, dil), 40))] : []),
          ...(idx.kasaPending.some((l) => l.cardId === card.id) ? [odendi.kasada] : []),
          odendi.uyari,
        ],
        confirmAmounts: [{ label: et.kalan, amount: d.kalan }],
      },
      args: { debtId: d.id, cardId: card.id },
      before: { supplierId, date, amount, description, invoiceId, kalan, hesaptan, sekil, gun: bugun, aday },
      branch: null,
      keys: [`cari:${card.id}`, `acik:${card.id}`],
    };
  },
  async stale(args, before, dil = "tr") {
    const { hesaptan, sekil, gun, aday, ...hal } = before;
    const bayat = await cariAlimBayat(args.debtId, hal, dil);
    if (bayat) return bayat;
    const { odendi } = cariKartMetin(dil);
    // Ödeme onaylandığı günle yazılır: gece yarısını geçen kart gösterdiği aydan başka aya yazardı
    if (gun !== todayTR()) return odendi.gunDegisti;
    const [card, idx] = await Promise.all([kartOku(args.cardId), loadCariIndex()]);
    // Kart açıkken faturası gelen alım: uyarısı görülmeden ödenmez (aynı mal iki kez ödenebilir)
    if (gucluAday(idx, args.cardId, args.debtId) !== aday) return odendi.adayDegisti;
    const simdi = card ? await odemePayi(card, args.debtId, before.kalan) : null;
    return simdi && Math.abs(simdi.hesaptan - hesaptan) < 0.005 && simdi.sekil === sekil ? null : odendi.hesapDegisti;
  },
};

const alimVadeBefore = cariAlimHali.omit({ remindAfter: true });
type AlimVadeBefore = z.output<typeof alimVadeBefore>;

/** İki vade kartının ortak planı: eski vade (yazılı ya da tahmini) → yeni vade. Yazılı vadesi olmayan alımda Geri al yok */
function alimVadeKarti(card: { name: string }, d: BagsizAlim, simdiki: string, hedef: string, ctx: PreviewCtx, ikiTur: boolean, yinelenen = false): { card: Plan<unknown, AlimVadeBefore>["card"]; before: AlimVadeBefore } {
  const { m, dil, tl, dateTR, dayText } = yazi(ctx.dil);
  const { vade, borc, etiket: et } = cariKartMetin(dil);
  const { supplierId, date, amount, description, invoiceId, dueDate, kalan } = alimHaliOf(d, d.kalan);
  const undoable = dueDate !== null;
  return {
    card: {
      title: vade.baslik(cleanName(card.name)),
      subject: cleanName(card.name),
      branch: m.isletmeGeneli,
      day: dayText(hedef),
      lines: [alimSatiri(d, dil), { label: et.kalan, to: tl(d.kalan, 2) }, { label: et.vade, from: dueDate === null ? borc.tahmini(dateTR(simdiki)) : dateTR(simdiki), to: dateTR(hedef) }],
      effects: ["eposta", "nakit"],
      undo: undoable ? vade.geri : vade.geriElle,
      undoable,
      warnings: [...(yinelenen ? [m.azOnceErtelendi] : []), ...(ikiTur ? [vade.ikiTur] : []), ...(hedef < today(ctx) ? [vade.gecmis] : []), vade.yalniz],
    },
    before: { supplierId, date, amount, description, invoiceId, dueDate, kalan },
  };
}

/** Vade kartının sorma koşulları. Ad tedarikçidir (şirket eki olmadan); birden çok açık alımı varsa söz hangisi olduğunu söylemez */
async function alimKosulu(card: { name: string }, d: BagsizAlim, havuz: readonly BagsizAlim[], simdiki: string, yeni: KartDegerleri) {
  const kosul = adKosulu(firmaCekirdegi(card.name), (await db().select({ name: s.suppliers.name }).from(s.suppliers)).map((x) => firmaCekirdegi(x.name)));
  return {
    ...kosul,
    belirsiz: kosul.belirsiz || havuz.length > 1,
    // Tedarikçi hesabı bütün işletmenindir
    kayitSubesi: null,
    secenek: tekSecenek(havuz, d, alimSecenegi),
    degerler: { ...yeni, bilinenGunler: [d.date, simdiki], bilinenSayilar: [d.amount, d.kalan], ...(d.description ? { bilinenMetinler: [d.description] } : {}) },
  };
}

/** Eylemin hesabı (postponeSupplierDebt): yazılı ya da tahmini vadeden bir hafta / bir ay; gecikmişse bugünden */
async function alimErtelenince(d: { date: string; dueDate: string | null }, card: { paymentTermDays: number | null }, by: PostponeBy, bugun: string) {
  const simdiki = dueOf(d, await kartVadeGunu(card)).date;
  return { simdiki, hedef: postponeDate(simdiki, by, bugun) };
}

const alimErteleArgs = z.object({ debtId: z.number().int().positive(), by: z.enum(["week", "month"]), dueDate: z.string() });

const debtPostpone: OpPreview<"faturasiz_alim_ertele", z.output<typeof alimErteleArgs>, AlimVadeBefore> = {
  args: alimErteleArgs,
  before: alimVadeBefore,
  async preview(input, ctx) {
    const { card, d, havuz } = await acikAlim(input, ctx.dil ?? "tr");
    const by = POSTPONE[input.sure];
    const { simdiki, hedef } = await alimErtelenince({ date: d.date, dueDate: d.dueDate ?? null }, card, by, latestDay(ctx));
    const yinelenen = await azOnceYapildi(ctx.userId, "faturasiz_alim_ertele", { debtId: d.id, by }, ctx.now);
    const kosul = await alimKosulu(card, d, havuz, simdiki, { sure: input.sure, simdikiGun: simdiki });
    const ikiTur = await turuBelirsiz(ctx, card.name, kosul.secenek, () => odenmemisFaturasiVar(card));
    return {
      ...alimVadeKarti(card, d, simdiki, hedef, ctx, ikiTur, yinelenen),
      args: { debtId: d.id, by, dueDate: hedef },
      branch: null,
      touches: [`acik:${card.id}`],
      durum: yinelenen || ikiTur,
      ...kosul,
    };
  },
  async stale(args, before, dil = "tr") {
    const bayat = await cariAlimBayat(args.debtId, before, dil);
    if (bayat) return bayat;
    const card = await kartOku(before.supplierId);
    // Gecikmiş vade bugünden, vadesiz alım kartın vade gününden sayılır: ikisi de kart açıkken değişebilir
    return card && (await alimErtelenince(before, card, args.by, todayTR())).hedef === args.dueDate ? null : cariKartMetin(dil).vade.gunDegisti;
  },
};

const alimVadeArgs = z.object({ debtId: z.number().int().positive(), dueDate: z.string() });

const debtDue: OpPreview<"faturasiz_alim_vadesi", z.output<typeof alimVadeArgs>, AlimVadeBefore> = {
  args: alimVadeArgs,
  before: alimVadeBefore,
  async preview(input, ctx) {
    askWeek(ctx, [input.vade], false, [input.tedarikci, "vade", "due date"]);
    const { card, d, havuz } = await acikAlim(input, ctx.dil ?? "tr");
    const red = redMetin(ctx.dil ?? "tr").vade;
    if (input.vade < d.date) throw new KartReddi(red.alimdanOnce(yazi(ctx.dil).dateTR(d.date)));
    if (input.vade > enUzakVade(ctx)) throw new KartReddi(red.enUzak);
    if (input.vade === d.dueDate) throw degisiklikYok(red.alimZaten, ctx.dil);
    const simdiki = dueOf(d, await kartVadeGunu(card)).date;
    const kosul = await alimKosulu(card, d, havuz, simdiki, { gun: input.vade, simdikiGun: simdiki });
    const ikiTur = await turuBelirsiz(ctx, card.name, kosul.secenek, () => odenmemisFaturasiVar(card));
    return { ...alimVadeKarti(card, d, simdiki, input.vade, ctx, ikiTur), args: { debtId: d.id, dueDate: input.vade }, branch: null, touches: [`acik:${card.id}`], durum: ikiTur, ...kosul };
  },
  stale: (args, before, dil = "tr") => cariAlimBayat(args.debtId, before, dil),
};

const bekleArgs = z.object({ debtId: z.number().int().positive(), until: z.string() });
const bekleBefore = cariAlimHali.omit({ dueDate: true, kalan: true });

/** Faturası 45 gündür gelmeyen alımın uyarısını 45 gün erteler. Erken geri almanın yolu panelde de yok */
const debtSnooze: OpPreview<"faturasiz_alim_bekle", z.output<typeof bekleArgs>, z.output<typeof bekleBefore>> = {
  args: bekleArgs,
  before: bekleBefore,
  async preview(input, ctx) {
    const { m, e, dil, tl, dateTR, dayText } = yazi(ctx.dil);
    const { bekle, etiket: et } = cariKartMetin(dil);
    const card = await alimTedarikcisi(input, dil);
    // dil-sabit: model okur
    const d = tekAlim(lateDebts(await bagsizAlimlar(card.id), latestDay(ctx)), input, dil, () => new ToolInputError("Bu tedarikçide gelmeyen fatura uyarısı yok (faturası gelecek alım 45 gün sonra uyarır)."));
    const until = addDays(latestDay(ctx), DEBT_INVOICE_WAIT_DAYS);
    const { supplierId, date, amount, description, invoiceId, remindAfter } = alimHaliOf(d, d.kalan);
    return {
      card: {
        title: bekle.baslik(cleanName(card.name)),
        subject: cleanName(card.name),
        branch: m.isletmeGeneli,
        day: dayText(until),
        lines: [alimSatiri(d, dil), { label: e.tutar, to: tl(d.amount, 2) }, { label: et.yeniden, to: dateTR(until) }],
        effects: [],
        undo: bekle.geri,
        undoable: false,
        warnings: [bekle.uyari],
      },
      args: { debtId: d.id, until },
      before: { supplierId, date, amount, description, invoiceId, remindAfter },
      branch: null,
    };
  },
  async stale(args, before, dil = "tr") {
    const bayat = await cariAlimBayat(args.debtId, before, dil);
    if (bayat) return bayat;
    const { bekle } = cariKartMetin(dil);
    if (addDays(todayTR(), DEBT_INVOICE_WAIT_DAYS) !== args.until) return bekle.gunDegisti;
    return lateDebts(await bagsizAlimlar(before.supplierId), todayTR()).some((d) => d.id === args.debtId) ? null : bekle.kalmadi;
  },
};

const ayriAlimArgs = z.object({ debtId: z.number().int().positive(), invoiceId: z.number().int().positive() });
const ayriAlimBefore = cariAlimHali.omit({ dueDate: true, remindAfter: true, kalan: true }).extend({ fatura: z.object({ invoiceNo: z.string().nullable(), date: z.string(), payable: z.number() }) });

/** Önerilen faturayı bu alımın adayı olmaktan çıkarır. Birden çok alımı karşılayan aday ekrandan ayrılır (kart tek kayda yazar) */
const candidateDismiss: OpPreview<"aday_fatura_ayri_alim", z.output<typeof ayriAlimArgs>, z.output<typeof ayriAlimBefore>> = {
  args: ayriAlimArgs,
  before: ayriAlimBefore,
  async preview(input, ctx) {
    const { m, e, dil, tl, dateTR, dayText } = yazi(ctx.dil);
    const { aday: k, etiket: et } = cariKartMetin(dil);
    const card = await alimTedarikcisi(input, dil);
    const kartinAdaylari = adaylar(await loadCariIndex(), card.id);
    const faturalar = new Map((await faturaKimlikleri(kartinAdaylari.map((c) => c.invoiceId))).map((f) => [f.id, f]));
    const no = foldName(input.faturaNo);
    const adi = (id: number) => (faturalar.has(id) ? invoiceLabel(faturalar.get(id)!, "tr") : "");
    const uyan = kartinAdaylari.filter((c) => foldName(adi(c.invoiceId)) === no);
    if (!uyan.length) {
      const adlar = [...new Set(kartinAdaylari.map((c) => cleanName(adi(c.invoiceId), 40)))];
      throw new ToolInputError(`“${cleanName(input.faturaNo, 60)}” bu tedarikçinin bir alımına aday gösterilen fatura değil. ${adlar.length ? `Aday faturalar: ${adlar.slice(0, 6).join(", ")}.` : "Şu an aday fatura yok."}`);
    }
    const kimlikler = new Set(uyan.flatMap((c) => c.debtIds));
    // dil-sabit: model okur
    const d = tekAlim((await bagsizAlimlar(card.id)).filter((x) => kimlikler.has(x.id)), input, dil, () => new ToolInputError("Bu faturanın aday gösterildiği alım bulunamadı."));
    const aday = uyan.find((c) => c.debtIds.includes(d.id))!;
    if (aday.debtIds.length > 1) throw new ToolInputError("Bu aday fatura birden çok alımı karşılıyor; kullanıcı Tedarikçiler ekranından ayırır (/panel/tedarikciler).");
    const f = faturalar.get(aday.invoiceId)!;
    // Sessiz fatura yeniden ödenecek görünür: ödenmişse ya da başka bir alımın da güçlü adayıysa görünmez
    const yeniden = aday.guclu && f.unpaid && !uyan.some((c) => c.guclu && c.invoiceId === f.id && !c.debtIds.includes(d.id));
    const ad = cleanName(invoiceLabel(f, dil), 40);
    const { supplierId, date, amount, description, invoiceId } = alimHaliOf(d, d.kalan);
    return {
      card: {
        title: k.baslik(cleanName(card.name), ad),
        subject: cleanName(card.name),
        branch: m.isletmeGeneli,
        day: dayText(f.date),
        lines: [
          alimSatiri(d, dil),
          { label: e.tutar, to: tl(d.amount, 2) },
          { label: et.aday, to: `${ad} · ${dateTR(f.date)} · ${tl(f.payable, 2)}` },
          { label: et.oneri, from: k.gosteriliyor, to: k.gosterilmez },
        ],
        effects: yeniden ? ["eposta", "nakit"] : [],
        undo: k.geri,
        undoable: true,
        warnings: yeniden ? [k.yeniden] : [],
      },
      args: { debtId: d.id, invoiceId: f.id },
      before: { supplierId, date, amount, description, invoiceId, fatura: { invoiceNo: f.invoiceNo, date: f.date, payable: f.payable } },
      branch: null,
      touches: [`acik:${card.id}`],
    };
  },
  async stale(args, before, dil = "tr") {
    const { fatura, ...hal } = before;
    const bayat = await cariAlimBayat(args.debtId, hal, dil);
    if (bayat) return bayat;
    const { aday: k } = cariKartMetin(dil);
    const [[f], idx] = await Promise.all([faturaKimlikleri([args.invoiceId]), loadCariIndex()]);
    if (!f || !adaylar(idx, before.supplierId).some((c) => c.invoiceId === args.invoiceId && c.debtIds.length === 1 && c.debtIds[0] === args.debtId)) return k.kalmadi;
    return f.invoiceNo === fatura.invoiceNo && f.date === fatura.date && f.payable === fatura.payable ? null : k.degisti;
  },
};

const ayriTutArgs = z.object({ cashOutId: z.number().int().positive() });

/**
 * Tedarikçinin adıyla eşleşen kasa satırı: gün, sonra yer ve tutar. Satırın yeri yalnız kişinin düğmelerinde yazar
 * (bekleyenTekAlim ile aynı); modelin metni gün · tutar · şube
 */
async function bekleyenKasaSatiri(input: { gun: string; yer?: string; tutar?: number; sube?: string }, ctx: PreviewCtx) {
  const { dil, tl, dateTR } = yazi(ctx.dil);
  const scope = input.sube ? physicalBranch(input.sube, ctx.scope, ctx.branches, "islem:kasa_satiri_ayri_tut", dil).id : ctx.scope;
  const subeAdi = (id: string) => ctx.branches.find((b) => b.id === id)?.name ?? id;
  let hits = bekleyenKasaSatirlari(await loadCariIndex()).filter((r) => r.date === input.gun && kapsamIcerir(scope, r.branchId));
  if (!hits.length) throw new ToolInputError(`${yazi("tr").dateTR(input.gun)} günü tedarikçi hesabına işlenmeyi bekleyen kasa satırı yok (liste Tedarikçiler'de, son 60 gün).`);
  if (input.yer) hits = hits.filter((r) => foldName(r.store ?? "").includes(foldName(input.yer!)));
  if (input.tutar !== undefined) hits = hits.filter((r) => Math.abs(r.amount - input.tutar!) < 0.01);
  if (!hits.length) throw new ToolInputError("Verilen yer ya da tutarla o gün işlenmeyi bekleyen kasa satırı bulunamadı (kasadan_cikanlar ile tutarı kontrol edin).");
  if (hits.length === 1) return hits[0];
  // dil-sabit: model okur
  const found = `O gün işlenmeyi bekleyen ${hits.length} kasa satırı var: ${hits.slice(0, 6).map((r) => `${dateTR(r.date)} · ${tl(r.amount, 2)} · ${subeAdi(r.branchId)}`).join("; ")}.`;
  const texts = hits.map((r) => `${dateTR(r.date)} · ${r.store ? cleanName(r.store, 40) : odemeKartMetin(dil).kasa.yersiz} · ${tl(r.amount, 2)} · ${subeAdi(r.branchId)}`);
  if (new Set(texts).size === 1) throw new ToolInputError(`${found} Gün, yer ve tutar aynı: asistan ayıramaz; kullanıcı Tedarikçiler ekranından seçer (/panel/tedarikciler).`);
  throw new QuestionError(`${found} Kullanıcıya hangisi olduğunu sor (yer ya da tutar).`, question("satir", cariKartMetin(dil).kasa.hangisi, texts.map((x) => option(x))));
}

/** Kasa satırını tedarikçinin hesabına işlenecekler arasından çıkarır; hiçbir hesaba yazılmaz */
const cashOutApart: OpPreview<"kasa_satiri_ayri_tut", z.output<typeof ayriTutArgs>, KasaSatiriHali> = {
  args: ayriTutArgs,
  before: kasaSatiriHali,
  async preview(input, ctx) {
    const { e, dil, tl, dateTR, dayText } = yazi(ctx.dil);
    const { kasa, etiket: et } = cariKartMetin(dil);
    const { etiket: oet, kasa: okasa } = odemeKartMetin(dil);
    const r = await bekleyenKasaSatiri(input, ctx);
    paraKartiKapisi("islem:kasa_satiri_ayri_tut", r.branchId, ctx.branches);
    const sube = ctx.branches.find((b) => b.id === r.branchId)?.name ?? r.branchId;
    return {
      card: {
        title: kasa.baslik,
        subject: kasa.konu(dateTR(r.date)),
        branch: sube,
        day: dayText(r.date),
        lines: [
          { label: oet.kasaGunu, to: dayText(r.date) },
          { label: e.yer, to: r.store ? cleanName(r.store, 60) : okasa.yersiz, yalnizKart: true },
          { label: e.tutar, to: tl(r.amount, 2) },
          { label: e.sube, to: sube },
          { label: e.tedarikci, to: r.kartlar.map((k) => cleanName(k, 40)).join(", ") },
          { label: et.hesap, from: kasa.islenmedi, to: kasa.ayri },
        ],
        effects: [],
        undo: kasa.geri,
        undoable: true,
        warnings: [kasa.uyari],
      },
      args: { cashOutId: r.id },
      before: { date: r.date, kind: r.kind, amount: r.amount, store: r.store, branchId: r.branchId },
      branch: r.branchId,
    };
  },
  async stale(args, before, dil = "tr") {
    const { kasa } = cariKartMetin(dil);
    const now = await kasaSatiriOku(args.cashOutId);
    if (now && !ayniKasaSatiri(now, before)) return kasa.degisti;
    return now && bekleyenKasaSatirlari(await loadCariIndex()).some((l) => l.id === args.cashOutId) ? null : kasa.kalmadi;
  },
};

// ---------------------------------------------------------------- Liste

/**
 * Para kapısı (P6; src/lib/cikti-para.ts): para birimi Türk lirası olmayan şube seçiliyken tutar taşıyan kart açılmaz
 * (kapalı metinle ToolInputError; asistan kullanıcıya aktarır, kart "₺" göstermez). Kart şubeyi adıyla soruyorsa kapı
 * şubenin çözücüsündedir (physicalBranch, expenseBranch). Para dışı kartlar (Tükendi, vardiya) her şubede açık
 */
function paraKapili<N extends OpName>(name: N, op: OpPreview<N, unknown, unknown>): OpPreview<N, unknown, unknown> {
  return {
    ...op,
    preview: async (input, ctx) => {
      paraKartiKapisi(`islem:${name}`, ctx.scope, ctx.branches);
      return op.preview(input, ctx);
    },
  };
}

// ---------------------------------------------------------------- Ürün, hammadde ve fiyat önerisi (T25; docs/ASISTAN-ISLEMLER.md § 2.1–2.2)

const kapaliArgs = z.object({ siteMenuId: z.string().regex(SITE_MENU_ID) });
const kapaliBefore = z.object({ isActive: z.boolean(), isaret: z.string().nullable() });

/** Site kaleminin satış durumu, varsa "personel açabilir" işaretinin anı ve kalemin sitedeki son değişikliği */
export async function kalemDurumu(siteMenuId: string): Promise<(z.output<typeof kapaliBefore> & { updatedAt: string }) | null> {
  const [snap, isaret] = await Promise.all([readSiteSnapshot(), soldOutNoteFor(siteMenuId)]);
  const item = snap.items.find((i) => i.id === siteMenuId);
  return item ? { isActive: item.isActive, isaret: isaret?.at ?? null, updatedAt: item.updatedAt } : null;
}

const keepSoldOut: OpPreview<"urun_kapali_tut", z.output<typeof kapaliArgs>, z.output<typeof kapaliBefore>> = {
  args: kapaliArgs,
  before: kapaliBefore,
  async preview(input, ctx) {
    const { m, e, dil, dayText } = yazi(ctx.dil);
    const { kapali } = urunKartMetin(dil);
    const { hit, siteMenuId, sizes } = await bagliSiteKalemi(input.urun, dil);
    const once = (await kalemDurumu(siteMenuId))!;
    if (!once.isActive && once.isaret === null) throw NO_CHANGE(`${cleanName(hit.name)} zaten kapalı tutuluyor; satışa yalnız yönetici açar`);
    return {
      card: {
        title: kapali.baslik(cleanName(hit.name)),
        subject: cleanName(hit.name),
        branch: m.butunSubeler,
        day: dayText(today(ctx)),
        lines: [
          { label: e.durum, from: once.isActive ? m.tukendi.satista : m.tukendi.tukendi, to: kapali.durum },
          { label: e.boylar, to: sizes.filter((x) => x !== TEK_BOY).join(", ") || m.tekBoy },
        ],
        effects: ["site", "asilpos"],
        undo: once.isActive ? kapali.geri : kapali.geriElle,
        undoable: once.isActive,
        warnings: [kapali.uyari],
      },
      args: { siteMenuId },
      before: { isActive: once.isActive, isaret: once.isaret },
      branch: null,
    };
  },
  async stale(args, before, dil = "tr") {
    const now = await kalemDurumu(args.siteMenuId);
    return now && now.isActive === before.isActive && now.isaret === before.isaret ? null : urunKartMetin(dil).kapali.degisti;
  },
};

const zamArgs = z.object({ productId: z.number().int().positive() });
const zamBefore = z.object({ price: z.number(), cost: z.number() });

/** Zam uyarısı açık (fiyatı önerilenin altında kalan, "böyle kalsın" denmemiş) ürünler */
const zamUyarilari = async () => (await loadPriceAlerts(await loadModel())).actionable;

const priceAlertClose: OpPreview<"zam_uyarisini_kapat", z.output<typeof zamArgs>, z.output<typeof zamBefore>> = {
  args: zamArgs,
  before: zamBefore,
  async preview(input, ctx) {
    const { m, e, dil, tl, dayText } = yazi(ctx.dil);
    const { zam, etiket: et } = urunKartMetin(dil);
    const acik = (await zamUyarilari()).filter((i) => !input.boy || i.size === input.boy);
    const hit = pickByName(acik, input.urun, (i) => i.name, "Zam uyarısı açık ürün", "Yalnız maliyeti artan ve fiyatı önerilenin altında kalan ürünün uyarısı kapanır (Ürünler › Zam uyarısı).", {
      field: "urun",
      text: m.soru.urun,
      detail: (i, d) => (i.size === TEK_BOY ? onizlemeMetin(d).tukendi.tekBoyKucuk : onizlemeMetin(d).boy(i.size)),
    }, dil);
    const ad = cleanName(productLabel(hit));
    return {
      card: {
        title: zam.baslik(ad),
        subject: ad,
        branch: m.isletmeGeneli,
        day: dayText(today(ctx)),
        lines: [
          { label: e.satisFiyati, to: tl(hit.price, 2) },
          { label: e.birimMaliyet, from: tl(hit.costBefore, 2), to: tl(hit.costAfter, 2) },
          { label: et.zam, from: zam.acik, to: zam.kapali },
        ],
        effects: [],
        undo: zam.geri,
        undoable: true,
        warnings: [zam.uyari],
      },
      args: { productId: hit.productId },
      before: { price: hit.price, cost: hit.costAfter },
      branch: null,
    };
  },
  async stale(args, before, dil = "tr") {
    const now = (await zamUyarilari()).find((i) => i.productId === args.productId);
    return now && Math.abs(now.price - before.price) < 0.005 && Math.abs(now.costAfter - before.cost) < 0.005 ? null : urunKartMetin(dil).zam.degisti;
  },
};

const urunAcArgs = z.object({
  name: z.string().min(1).max(120),
  // dil-sabit: kayıttaki değer
  size: z.enum(["M", "L", "Tek"]),
  categoryId: z.number().int().positive(),
  price: z.number().positive(),
  copyFromId: z.number().int().positive().nullable(),
  branchId: z.string(),
});
const urunAcBefore = z.object({ kategori: z.string(), oburBoylar: z.array(z.string()), kalem: z.object({ boylar: z.array(z.string()), kaldirilmis: z.boolean() }).nullable(), kopya: z.string().nullable() });

/** Yeni ürünün kartının gördüğü: aynı adın boyları, kategorinin ve kopyalanacak ürünün adı (aynı ad ve boy varsa ya da biri silindiyse null) */
async function urunAcHali(a: Pick<z.output<typeof urunAcArgs>, "name" | "size" | "categoryId" | "copyFromId">): Promise<z.output<typeof urunAcBefore> | null> {
  const [ayni, kalem, [kategori], [kopya]] = await Promise.all([
    db().select({ size: s.products.size }).from(s.products).where(eq(s.products.name, a.name)).orderBy(asc(s.products.size)),
    girecegiKalem(a.name, a.size),
    db().select({ name: s.categories.name }).from(s.categories).where(eq(s.categories.id, a.categoryId)).limit(1),
    a.copyFromId ? db().select({ name: s.products.name, size: s.products.size }).from(s.products).where(eq(s.products.id, a.copyFromId)).limit(1) : Promise.resolve([]),
  ]);
  if (ayni.some((r) => r.size === a.size) || !kategori || (a.copyFromId && !kopya)) return null;
  return { kategori: kategori.name, oburBoylar: ayni.map((r) => r.size), kalem, kopya: kopya ? `${kopya.name} ${kopya.size}` : null };
}

const productAdd: OpPreview<"urun_ac", z.output<typeof urunAcArgs>, z.output<typeof urunAcBefore>> = {
  args: urunAcArgs,
  before: urunAcBefore,
  async preview(input, ctx) {
    const { e, dil, tl, dayText } = yazi(ctx.dil);
    const { urunAc, etiket: et } = urunKartMetin(dil);
    const kategoriler = await db().select({ id: s.categories.id, name: s.categories.name }).from(s.categories).orderBy(asc(s.categories.sortOrder), asc(s.categories.name));
    const kategori = pickByName(kategoriler, input.kategori, (k) => k.name, "Ürün kategorisi", "Yeni kategori Ayarlar'dan açılır.", { field: "kategori", text: urunAc.hangiKategori }, dil);
    const sube = physicalBranch(input.sube, ctx.scope, ctx.branches, "islem:urun_ac", dil);
    let kopya: { id: number; name: string; size: string } | null = null;
    if (input.kopyalanacakUrun) {
      const urunler = await db().select({ id: s.products.id, name: s.products.name, size: s.products.size }).from(s.products).where(eq(s.products.active, true));
      kopya = pickByName(urunler.filter((p) => !input.kopyalanacakBoy || p.size === input.kopyalanacakBoy), input.kopyalanacakUrun, (p) => p.name, "Ürün", "Adını ara ile bulun.", {
        field: "kopyalanacakUrun",
        text: urunAc.kopyaHangisi,
        detail: (p, d) => (p.size === TEK_BOY ? onizlemeMetin(d).tukendi.tekBoyKucuk : onizlemeMetin(d).boy(p.size)),
      }, dil);
    }
    const ayni = (await db().select({ name: s.products.name, size: s.products.size }).from(s.products)).find((p) => foldName(p.name) === foldName(input.ad) && p.size === input.boy);
    if (ayni) throw new ToolInputError(`“${cleanName(ayni.name)}” ${ayni.size} zaten var; kart açılmadı. Fiyatı için urun_fiyati_degistir, pasifse Ürünler'den açılır.`);
    const args = { name: input.ad, size: input.boy, categoryId: kategori.id, price: input.fiyat, copyFromId: kopya?.id ?? null, branchId: sube.id };
    const once = (await urunAcHali(args))!;
    // Yeni boy kaldırılmış kaleme girerdi: ürün açılır ama hiçbir menüde görünmezdi
    // dil-sabit: model okur
    if (once.kalem?.kaldirilmis) throw new ToolInputError(`“${cleanName(input.ad)}” menüden kaldırılmış; kart açılmadı. Önce Ürünler › ürün › Menüde kartından “Menüye geri koy”, sonra yeni boyu isteyin.`);
    const tekKalemde = once.kalem?.boylar ?? [];
    const ayri = once.oburBoylar.filter((b) => !tekKalemde.includes(b));
    const satir = kopya ? (await db().select({ id: s.recipeItems.id }).from(s.recipeItems).where(eq(s.recipeItems.productId, kopya.id))).length : 0;
    const ad = cleanName(productLabel({ name: input.ad, size: input.boy }));
    return {
      card: {
        title: urunAc.baslik(ad, tl(input.fiyat, 2)),
        subject: ad,
        branch: sube.name,
        day: dayText(today(ctx)),
        lines: [
          { label: e.kategori, to: cleanName(kategori.name) },
          { label: e.satisFiyati, to: tl(input.fiyat, 2) },
          { label: et.satis, to: cleanName(sube.name) },
          { label: et.recete, to: kopya ? urunAc.kopya(cleanName(productLabel(kopya)), satir) : urunAc.bos },
        ],
        effects: ["maliyet"],
        undo: urunAc.geri,
        undoable: false,
        warnings: [...(tekKalemde.length ? [urunAc.ayniKalem(tekKalemde.join(", "), cleanName(sube.name))] : []), ...(ayri.length ? [urunAc.ayriKalem(ayri.join(", "))] : []), ...(satir ? [] : [urunAc.receteYok]), urunAc.site],
      },
      args,
      before: once,
      branch: sube.id,
    };
  },
  async stale(args, before, dil = "tr") {
    const now = await urunAcHali(args);
    return now && JSON.stringify(now) === JSON.stringify(before) ? null : urunKartMetin(dil).urunAc.arada;
  },
};

/**
 * Hammaddenin kartların gördüğü hâli. `updatedAt` da: kart açıkken herhangi bir alanı değişen hammaddeye yazılmaz. Fiyat ayrıca:
 * faturanın fiyatını yazan eşitleme `updatedAt`'e dokunmaz
 */
export const hammaddeHali = z.object({
  name: z.string(),
  category: z.string(),
  supplier: z.string().nullable(),
  packageDesc: z.string().nullable(),
  countGroup: z.string().nullable(),
  note: z.string().nullable(),
  isEstimate: z.boolean(),
  active: z.boolean(),
  packagePrice: z.number(),
  packageSize: z.number(),
  updatedAt: z.string(),
});
export type HammaddeHali = z.output<typeof hammaddeHali>;

export async function hammaddeKaydi(id: number): Promise<typeof s.ingredients.$inferSelect | null> {
  const [r] = await db().select().from(s.ingredients).where(eq(s.ingredients.id, id)).limit(1);
  return r ?? null;
}
export const hammaddeHaliOf = (r: typeof s.ingredients.$inferSelect): HammaddeHali => ({
  name: r.name,
  category: r.category,
  supplier: r.supplier,
  packageDesc: r.packageDesc,
  countGroup: r.countGroup,
  note: r.note,
  isEstimate: r.isEstimate,
  active: r.active,
  packagePrice: r.packagePrice,
  packageSize: r.packageSize,
  updatedAt: r.updatedAt.toISOString(),
});
async function hammaddeBayat(id: number, before: HammaddeHali, dil: Dil): Promise<string | null> {
  const { hammadde: h } = urunKartMetin(dil);
  const now = await hammaddeKaydi(id);
  if (!now) return h.yok;
  return JSON.stringify(hammaddeHaliOf(now)) === JSON.stringify(before) ? null : h.degisti;
}

/** Hammadde kaydı bütün işletmenindir */
const hammaddeKosulu = async (ad: string) => ({ kayitSubesi: null, ...adKosulu(ad, await hammaddeAdlari()) });

const tahminArgs = z.object({ ingredientId: z.number().int().positive(), isEstimate: z.boolean() });

const ingredientEstimate: OpPreview<"hammadde_tahmini", z.output<typeof tahminArgs>, HammaddeHali> = {
  args: tahminArgs,
  before: hammaddeHali,
  async preview(input, ctx) {
    const { m, e, dil, tl, dayText, yesNo } = yazi(ctx.dil);
    const { hammadde: h } = urunKartMetin(dil);
    const r = await hammaddeBul(input.hammadde, dil);
    if (r.isEstimate === input.tahmini) throw degisiklikYok(redMetin(dil).hammadde.tahminiZaten(cleanName(r.name), input.tahmini), dil);
    return {
      card: {
        title: h.tahminiBaslik(cleanName(r.name), input.tahmini),
        subject: cleanName(r.name),
        branch: m.isletmeGeneli,
        day: dayText(today(ctx)),
        lines: [
          { label: e.tahmini, from: yesNo(r.isEstimate), to: yesNo(input.tahmini) },
          { label: e.paketFiyati, to: tl(r.packagePrice, 2) },
        ],
        effects: [],
        undo: h.geri,
        undoable: true,
        warnings: [input.tahmini ? h.tahminiUyari : h.tahminiKalkar],
      },
      args: { ingredientId: r.id, isEstimate: input.tahmini },
      soz: { tur: input.tahmini ? "evet" : "hayir" },
      before: hammaddeHaliOf(r),
      branch: null,
      ...(await hammaddeKosulu(r.name)),
      yon: input.tahmini,
    };
  },
  stale: (args, before, dil = "tr") => hammaddeBayat(args.ingredientId, before, dil),
};

const aktifArgs = z.object({ ingredientId: z.number().int().positive(), active: z.boolean() });

const ingredientActive: OpPreview<"hammadde_aktiflik", z.output<typeof aktifArgs>, HammaddeHali> = {
  args: aktifArgs,
  before: hammaddeHali,
  async preview(input, ctx) {
    const { m, dil, dayText, yesNo, monthLabel } = yazi(ctx.dil);
    const { hammadde: h, etiket: et } = urunKartMetin(dil);
    const r = await hammaddeBul(input.hammadde, dil);
    if (r.active === input.aktif) throw NO_CHANGE(`${cleanName(r.name)} zaten ${input.aktif ? "aktif" : "pasif"}`);
    if (!input.aktif) {
      // Eylemin kendi reddi: aktif bir üründe kullanılan hammadde pasif yapılmaz
      const ret = passiveRefusal(r.name, (await activeProductsUsing(db(), [r.id])).get(r.id) ?? [], dil);
      if (ret) throw new ToolInputError(ret);
    }
    const listeye = input.aktif && r.countUnit ? [h.sayimAy(monthLabel(listedFromMonth(r.countFrom, currentMonthTR())))] : [];
    return {
      card: {
        title: h.aktifBaslik(cleanName(r.name), input.aktif),
        subject: cleanName(r.name),
        branch: m.isletmeGeneli,
        day: dayText(today(ctx)),
        lines: [{ label: et.aktif, from: yesNo(r.active), to: yesNo(input.aktif) }],
        effects: ["stok"],
        undo: !input.aktif && r.countUnit ? h.geriSayim : h.geri,
        undoable: true,
        warnings: [input.aktif ? h.aktifUyari : h.pasifUyari, ...listeye],
      },
      args: { ingredientId: r.id, active: input.aktif },
      soz: { tur: input.aktif ? "evet" : "hayir" },
      before: hammaddeHaliOf(r),
      branch: null,
    };
  },
  async stale(args, before, dil = "tr") {
    const bayat = await hammaddeBayat(args.ingredientId, before, dil);
    if (bayat || args.active) return bayat;
    return passiveRefusal(before.name, (await activeProductsUsing(db(), [args.ingredientId])).get(args.ingredientId) ?? [], dil);
  },
};

const BILGI_ALANLARI = ["name", "category", "supplier", "packageDesc", "countGroup", "note"] as const;
const bilgiArgs = z.object({ ingredientId: z.number().int().positive(), yeni: hammaddeHali.pick({ name: true, category: true, supplier: true, packageDesc: true, countGroup: true, note: true }).partial() });

/** Listedeki hammadde kategorisi ya da sayım grubu, adıyla (yalnız aktif olanlar) */
async function listedekiAd(liste: readonly NamedItem[], ad: string, alan: "kategori" | "sayimGrubu", dil: Dil): Promise<NamedItem> {
  const { hammadde: h } = urunKartMetin(dil);
  return pickByName(liste.filter((x) => x.active), ad, (x) => x.name, alan === "kategori" ? "Hammadde kategorisi" : "Sayım grubu", "Yenisi Ayarlar'dan açılır.", { field: alan, text: alan === "kategori" ? h.hangiKategori : h.hangiGrup }, dil);
}

const ingredientEdit: OpPreview<"hammadde_bilgisi_duzenle", z.output<typeof bilgiArgs>, HammaddeHali> = {
  args: bilgiArgs,
  before: hammaddeHali,
  async preview(input, ctx) {
    const { m, e, dil, dayText } = yazi(ctx.dil);
    const { hammadde: h, etiket: et } = urunKartMetin(dil);
    const r = await hammaddeBul(input.hammadde, dil);
    const [kategoriler, gruplar] = await Promise.all([loadIngredientCategories(db()), loadCountGroups(db())]);
    if (input.sayimGrubu && !r.countUnit) throw new KartReddi(redMetin(dil).hammadde.sayimdaDegil(cleanName(r.name)));
    const istenen: z.output<typeof bilgiArgs>["yeni"] = {
      ...(input.ad ? { name: input.ad } : {}),
      ...(input.kategori ? { category: (await listedekiAd(kategoriler, input.kategori, "kategori", dil)).key } : {}),
      ...(input.tedarikci ? { supplier: input.tedarikci } : {}),
      ...(input.paketAciklamasi ? { packageDesc: input.paketAciklamasi } : {}),
      ...(input.sayimGrubu ? { countGroup: (await listedekiAd(gruplar, input.sayimGrubu, "sayimGrubu", dil)).key } : {}),
      ...(input.aciklama ? { note: input.aciklama } : {}),
    };
    const degisen = BILGI_ALANLARI.filter((k) => istenen[k] !== undefined && istenen[k] !== r[k]);
    if (!degisen.length) throw Object.keys(istenen).length ? degisiklikYok(redMetin(dil).hammadde.bilgiZaten(cleanName(r.name)), dil) : NO_CHANGE("Değişecek alan verilmedi (ad, kategori, tedarikci, paketAciklamasi, sayimGrubu, aciklama)");
    if (istenen.name && degisen.includes("name")) {
      const ayni = (await db().select({ id: s.ingredients.id, name: s.ingredients.name }).from(s.ingredients)).find((x) => x.id !== r.id && foldName(x.name) === foldName(istenen.name!));
      if (ayni) throw new KartReddi(redMetin(dil).hammadde.adVar(cleanName(ayni.name)));
    }
    const adi = (liste: readonly NamedItem[], key: string | null) => (key ? cleanName(liste.find((x) => x.key === key)?.name ?? key) : h.yok2);
    const goster = (k: (typeof BILGI_ALANLARI)[number], v: string | null) => (k === "category" ? adi(kategoriler, v) : k === "countGroup" ? adi(gruplar, v) : v ? cleanName(v, 120) : h.yok2);
    const etiket = { name: et.ad, category: e.kategori, supplier: e.tedarikci, packageDesc: et.paketAciklamasi, countGroup: et.sayimGrubu, note: e.not } as const;
    return {
      card: {
        title: h.bilgiBaslik(cleanName(r.name)),
        subject: cleanName(r.name),
        branch: m.isletmeGeneli,
        day: dayText(today(ctx)),
        lines: degisen.map((k) => ({ label: etiket[k], from: goster(k, r[k]), to: goster(k, istenen[k] ?? null) })),
        effects: [],
        undo: h.geri,
        undoable: true,
        warnings: [h.bilgiUyari],
      },
      args: { ingredientId: r.id, yeni: Object.fromEntries(degisen.map((k) => [k, istenen[k]])) },
      before: hammaddeHaliOf(r),
      branch: null,
      ...(await hammaddeKosulu(r.name)),
      // Sayım listesindeki yeri de değişir; dolu notun yerine yenisi geçer
      durum: degisen.includes("countGroup") || (degisen.includes("note") && !!r.note),
      alanlar: degisen,
      degerler: { metinler: degisen.map((k) => (k === "category" || k === "countGroup" ? goster(k, istenen[k] ?? null) : istenen[k]!)) },
    };
  },
  stale: (args, before, dil = "tr") => hammaddeBayat(args.ingredientId, before, dil),
};

const hammaddeAcArgs = z.object({
  name: z.string().min(1).max(120),
  category: z.string(),
  supplier: z.string().nullable(),
  packageDesc: z.string().nullable(),
  packagePrice: z.number().min(0),
  packageSize: z.number().positive(),
  unit: z.enum(["gr", "ml", "adet", "dilim"]),
  vatRate: z.number(),
  isEstimate: z.boolean(),
  // dil-sabit: kayıttaki değer
  countUnit: z.enum(["KG", "LT", "ADET", "DİLİM"]).nullable(),
  countGroup: z.string().nullable(),
});
const hammaddeAcBefore = z.object({});

/** Bu adla (büyük küçük harfe bakmadan) hammadde var mı */
const ayniHammadde = async (ad: string) => (await db().select({ name: s.ingredients.name }).from(s.ingredients)).find((x) => foldName(x.name) === foldName(ad)) ?? null;

const ingredientAdd: OpPreview<"hammadde_ac", z.output<typeof hammaddeAcArgs>, z.output<typeof hammaddeAcBefore>> = {
  args: hammaddeAcArgs,
  before: hammaddeAcBefore,
  async preview(input, ctx) {
    const { m, e, dil, tl, tlUnit, num, dayText, yesNo, miktar } = yazi(ctx.dil);
    const { hammadde: h, etiket: et } = urunKartMetin(dil);
    const ayni = await ayniHammadde(input.ad);
    if (ayni) throw new ToolInputError(`“${cleanName(ayni.name)}” adında bir hammadde zaten var; kart açılmadı. Fiyatı için hammadde_fiyati_degistir.`);
    if (input.sayimGrubu && !input.sayimda) throw new ToolInputError("Sayım grubu yalnız sayıma giren hammaddede yazılır (sayimda: true).");
    const [kategoriler, gruplar, model] = await Promise.all([loadIngredientCategories(db()), loadCountGroups(db()), loadModel()]);
    const kategori = await listedekiAd(kategoriler, input.kategori, "kategori", dil);
    // Ambalajın grubu ve KDV'si ekrandaki öneriyle aynı: grup söylenmediyse ambalaj grubu, ambalaj oranı
    const ambalajGrubu = kategori.key === PACKAGING_CATEGORY ? PACKAGING_COUNT_GROUP : null; // dil-sabit: kayıttaki anahtar
    const grup = input.sayimGrubu ? await listedekiAd(gruplar, input.sayimGrubu, "sayimGrubu", dil) : input.sayimda ? (gruplar.find((g) => g.active && g.key === ambalajGrubu) ?? null) : null;
    const countUnit = input.sayimda ? countUnitsFor(input.birim)[0] : null;
    const vatRate = groupVatRate(model.settings, grup?.key ?? ambalajGrubu);
    const ad = cleanName(input.ad);
    return {
      card: {
        title: h.acBaslik(ad),
        subject: ad,
        branch: m.isletmeGeneli,
        day: dayText(today(ctx)),
        lines: [
          { label: e.kategori, to: cleanName(kategori.name) },
          { label: e.paket, to: [miktar(input.paketIcerigi, input.birim), input.paketAciklamasi ? cleanName(input.paketAciklamasi, 80) : null].filter(Boolean).join(" · ") },
          { label: e.paketFiyati, to: tl(input.paketFiyati, 2) },
          { label: e.birimFiyat, to: `${tlUnit(input.paketFiyati / input.paketIcerigi)} / ${birimAdi(input.birim, dil, 1)}` },
          { label: e.tahmini, to: yesNo(input.tahmini) },
          { label: et.kdv, to: `%${num(vatRate * 100, 2)}` },
          { label: et.sayimda, to: countUnit ? [birimAdi(countUnit, dil, 1), grup ? cleanName(grup.name) : null].filter(Boolean).join(" · ") : h.yok2 },
          ...(input.tedarikci ? [{ label: e.tedarikci, to: cleanName(input.tedarikci, 80) }] : []),
        ],
        effects: countUnit ? ["stok"] : [],
        undo: h.geriAc,
        undoable: false,
        warnings: [h.acUyari],
      },
      args: {
        name: input.ad,
        category: kategori.key,
        supplier: input.tedarikci ?? null,
        packageDesc: input.paketAciklamasi ?? null,
        packagePrice: input.paketFiyati,
        packageSize: input.paketIcerigi,
        unit: input.birim,
        vatRate,
        isEstimate: input.tahmini,
        countUnit,
        countGroup: grup?.key ?? null,
      },
      before: {},
      branch: null,
    };
  },
  async stale(args, _before, dil = "tr") {
    const { hammadde: h } = urunKartMetin(dil);
    const [ayni, kategoriler, gruplar] = await Promise.all([ayniHammadde(args.name), loadIngredientCategories(db()), loadCountGroups(db())]);
    const acik = (liste: readonly NamedItem[], key: string) => liste.some((x) => x.active && x.key === key);
    return ayni || !acik(kategoriler, args.category) || (args.countGroup && !acik(gruplar, args.countGroup)) ? h.arada : null;
  },
};

// Fiyat önerisi: Hammaddeler › Onay bekleyen fiyatlar

const birimFiyati = (price: number, size: number) => (size > 0 ? price / size : 0);
const oneriHali = z.object({
  status: z.string(),
  decidedAt: z.string().nullable(),
  packagePrice: z.number(),
  packageSize: z.number(),
  simdiFiyat: z.number(),
  simdiPaket: z.number(),
  birim: z.string(),
  tahmini: z.boolean(),
});
type OneriHali = z.output<typeof oneriHali>;
const oneriHaliOf = (r: HoldRow): OneriHali => ({
  status: r.status,
  decidedAt: r.decidedAt,
  packagePrice: r.packagePrice,
  packageSize: r.packageSize,
  simdiFiyat: r.ingredient.packagePrice,
  simdiPaket: r.ingredient.packageSize,
  birim: r.ingredient.unit,
  tahmini: r.ingredient.isEstimate,
});

async function oneriBul(input: { hammadde: string; faturaNo?: string }, karar: "bekleyen" | "verilen", dil: Dil): Promise<HoldRow> {
  const { oneri } = urunKartMetin(dil);
  const { tarih, tlUnit } = bicim(dil);
  const hepsi = await loadPriceHolds();
  const rows = (karar === "bekleyen" ? hepsi.pending : hepsi.recent.filter((r) => r.status === "approved" || r.status === "rejected")).filter((r) => !input.faturaNo || foldName(r.invoiceNo ?? "") === foldName(input.faturaNo));
  if (!rows.length) {
    throw new ToolInputError(
      `${karar === "bekleyen" ? "Onay bekleyen fiyat önerisi" : "Son üç günde karara bağlanmış fiyat önerisi"}${input.faturaNo ? " bu fatura numarasıyla" : ""} yok (Hammaddeler › Onay bekleyen fiyatlar).`,
    );
  }
  return pickByName(rows, input.hammadde, (r) => r.ingredient.name, "Fiyat önerisi", "Hammaddenin adını öneride göründüğü gibi verin.", {
    field: "faturaNo",
    text: oneri.hangisi,
    detail: (r) => [cleanName(r.supplier, 40), r.invoiceNo, tarih(r.invoiceDate), tlUnit(birimFiyati(r.packagePrice, r.packageSize))].filter(Boolean).join(" · "),
  }, dil);
}

const oneriFaturasi = (r: HoldRow, dil: Dil) => [cleanName(r.supplier, 60), r.invoiceNo, bicim(dil).tarih(r.invoiceDate)].filter(Boolean).join(" · ");

/** Öneri ve hammaddenin fiyatı kartın gördüğü gibi mi; bekleyen öneride geçerliliği de (eylem geçersizi kapatır: kart ona uzanmaz) */
async function oneriBayat(holdId: number, before: OneriHali, dil: Dil): Promise<string | null> {
  const { oneri } = urunKartMetin(dil);
  const { pending, recent } = await loadPriceHolds();
  const r = [...pending, ...recent].find((x) => x.id === holdId);
  if (!r || JSON.stringify(oneriHaliOf(r)) !== JSON.stringify(before)) return oneri.degisti;
  return r.status === "pending" && (await staleHold(r)) ? oneri.gecersiz : null;
}

async function gecerliOneri(input: { hammadde: string; faturaNo?: string }, dil: Dil): Promise<HoldRow> {
  const r = await oneriBul(input, "bekleyen", dil);
  if (await staleHold(r)) throw new KartReddi(urunKartMetin(dil).oneri.gecersiz);
  return r;
}

const onayArgs = z.object({ holdId: z.number().int().positive(), ingredientId: z.number().int().positive() });

const holdApprove: OpPreview<"fiyat_onerisini_onayla", z.output<typeof onayArgs>, OneriHali> = {
  args: onayArgs,
  before: oneriHali,
  async preview(input, ctx) {
    const { m, e, dil, pct, dayText, yesNo } = yazi(ctx.dil);
    const { oneri, etiket: et } = urunKartMetin(dil);
    const r = await gecerliOneri(input, dil);
    const [eski, yeni] = [birimFiyati(r.ingredient.packagePrice, r.ingredient.packageSize), birimFiyati(r.packagePrice, r.packageSize)];
    const fark = eski > 0 ? yeni / eski - 1 : null;
    const ad = cleanName(r.ingredient.name);
    return {
      card: {
        title: oneri.onayBaslik(ad, bulkPrice(yeni, r.ingredient.unit)),
        subject: ad,
        branch: m.isletmeGeneli,
        day: dayText(today(ctx)),
        lines: [
          { label: e.birimFiyat, from: bulkPrice(eski, r.ingredient.unit), to: bulkPrice(yeni, r.ingredient.unit) },
          ...(fark === null ? [] : [{ label: et.fark, to: pct(fark) }]),
          { label: et.fatura, to: oneriFaturasi(r, dil) },
          { label: et.kalem, to: cleanName(r.productName, 100) },
          ...(r.ingredient.isEstimate ? [{ label: e.tahmini, from: yesNo(true), to: yesNo(false) }] : []),
        ],
        effects: ["maliyet", "stok"],
        undo: oneri.geri,
        undoable: true,
        warnings: [...(fark !== null && Math.abs(fark) > 0.4 ? [oneri.buyuk(pct(fark))] : []), oneri.miktar],
      },
      args: { holdId: r.id, ingredientId: r.ingredientId },
      before: oneriHaliOf(r),
      branch: null,
    };
  },
  stale: (args, before, dil = "tr") => oneriBayat(args.holdId, before, dil),
};

const retArgs = onayArgs.extend({ stopUpdates: z.boolean(), note: z.string().nullable() });

const holdReject: OpPreview<"fiyat_onerisini_reddet", z.output<typeof retArgs>, OneriHali> = {
  args: retArgs,
  before: oneriHali,
  async preview(input, ctx) {
    const { m, e, dil, dayText } = yazi(ctx.dil);
    const { oneri, etiket: et } = urunKartMetin(dil);
    const r = await gecerliOneri(input, dil);
    const ad = cleanName(r.ingredient.name);
    const kapanir = input.guncellemeKapansin ?? false;
    return {
      card: {
        title: oneri.retBaslik(ad),
        subject: ad,
        branch: m.isletmeGeneli,
        day: dayText(today(ctx)),
        lines: [
          { label: e.birimFiyat, to: bulkPrice(birimFiyati(r.ingredient.packagePrice, r.ingredient.packageSize), r.ingredient.unit) },
          { label: et.onerilen, to: oneri.yazilmaz(bulkPrice(birimFiyati(r.packagePrice, r.packageSize), r.ingredient.unit)) },
          { label: et.fatura, to: oneriFaturasi(r, dil) },
          { label: et.kalem, to: cleanName(r.productName, 100) },
          { label: et.guncelleme, to: kapanir ? oneri.kapanir : oneri.aynen },
          ...(input.neden ? [{ label: e.neden, to: cleanName(input.neden, 200) }] : []),
        ],
        effects: ["stok"],
        undo: oneri.geri,
        undoable: true,
        warnings: [oneri.retMiktar],
      },
      args: { holdId: r.id, ingredientId: r.ingredientId, stopUpdates: kapanir, note: input.neden ?? null },
      before: oneriHaliOf(r),
      branch: null,
    };
  },
  stale: (args, before, dil = "tr") => oneriBayat(args.holdId, before, dil),
};

const holdReopen: OpPreview<"fiyat_kararini_geri_al", z.output<typeof onayArgs>, OneriHali> = {
  args: onayArgs,
  before: oneriHali,
  async preview(input, ctx) {
    const { m, e, dil, dayText, yesNo } = yazi(ctx.dil);
    const { oneri, etiket: et } = urunKartMetin(dil);
    const r = await oneriBul(input, "verilen", dil);
    const ad = cleanName(r.ingredient.name);
    const onayli = r.status === "approved";
    const eskisi = onayli && r.prevPackagePrice !== null && r.prevPackageSize !== null ? birimFiyati(r.prevPackagePrice, r.prevPackageSize) : null;
    return {
      card: {
        title: oneri.geriBaslik(ad),
        subject: ad,
        branch: m.isletmeGeneli,
        day: dayText(today(ctx)),
        lines: [
          { label: et.karar, from: onayli ? oneri.onaylandi : oneri.reddedildi, to: oneri.bekler },
          ...(eskisi === null ? [] : [{ label: e.birimFiyat, from: bulkPrice(birimFiyati(r.ingredient.packagePrice, r.ingredient.packageSize), r.ingredient.unit), to: bulkPrice(eskisi, r.ingredient.unit) }]),
          ...(onayli && r.prevIsEstimate !== r.ingredient.isEstimate ? [{ label: e.tahmini, from: yesNo(r.ingredient.isEstimate), to: yesNo(r.prevIsEstimate) }] : []),
          ...(!onayli && r.stoppedUpdates ? [{ label: et.guncelleme, from: oneri.kapali, to: oneri.acilir }] : []),
          { label: et.fatura, to: oneriFaturasi(r, dil) },
        ],
        effects: onayli ? ["maliyet", "stok"] : ["stok"],
        undo: oneri.geriElle,
        undoable: false,
        warnings: [oneri.miktar],
      },
      args: { holdId: r.id, ingredientId: r.ingredientId },
      before: oneriHaliOf(r),
      branch: null,
    };
  },
  stale: (args, before, dil = "tr") => oneriBayat(args.holdId, before, dil),
};

const okutArgs = onayArgs.extend({ yeniden: z.boolean(), invoiceId: z.number().int().positive(), productKey: z.string() });

const holdRead: OpPreview<"fatura_okut", z.output<typeof okutArgs>, OneriHali> = {
  args: okutArgs,
  before: oneriHali,
  async preview(input, ctx) {
    const { m, dil, dayText } = yazi(ctx.dil);
    const { oneri, etiket: et } = urunKartMetin(dil);
    const r = await gecerliOneri(input, dil);
    const ad = cleanName(r.ingredient.name);
    const [fatura] = await faturaSatirlari().where(eq(s.invoices.id, r.invoiceId)).limit(1);
    return {
      card: {
        title: oneri.okutBaslik(ad),
        subject: ad,
        branch: m.isletmeGeneli,
        day: dayText(today(ctx)),
        lines: [
          { label: et.fatura, to: oneriFaturasi(r, dil) },
          { label: et.kalem, to: cleanName(r.productName, 100) },
        ],
        effects: [],
        undo: oneri.okutGeri,
        undoable: false,
        warnings: [oneri.okutUyari],
      },
      args: { holdId: r.id, ingredientId: r.ingredientId, yeniden: input.yeniden ?? false, invoiceId: r.invoiceId, productKey: r.productKey },
      before: oneriHaliOf(r),
      branch: null,
      kayitSubesi: fatura ? faturaninSubesi(fatura) : undefined,
    };
  },
  stale: (args, before, dil = "tr") => oneriBayat(args.holdId, before, dil),
};

const degilArgs = z.object({ productKey: z.string().min(1).max(600), productName: z.string().min(1).max(300) });
const degilBefore = z.object({});

/**
 * Paraşüt sayfasının bekleyen ürünleri, ekranın kendi listesinden (bütün şubeler). Ekranda beklemeyen kaleme kart açılmaz:
 * nedensiz işaret tedarikçinin "hep hammadde değil" kuralını ezer, giderin kategorisini değiştirirdi
 */
async function bekleyenParasutUrunleri(): Promise<{ productKey: string; productName: string }[]> {
  const { items } = await unlinkedProducts(Number.MAX_SAFE_INTEGER, ALL_BRANCHES, true);
  return items.map(({ productKey, productName }) => ({ productKey, productName })).sort((a, b) => (a.productKey < b.productKey ? -1 : 1));
}

const productIgnore: OpPreview<"parasut_hammadde_degil", z.output<typeof degilArgs>, z.output<typeof degilBefore>> = {
  args: degilArgs,
  before: degilBefore,
  async preview(input, ctx) {
    const { m, dil, dayText } = yazi(ctx.dil);
    const { parasut, etiket: et } = urunKartMetin(dil);
    const rows = await bekleyenParasutUrunleri();
    const sellers = await sellersOfSameNamed(rows);
    const r = pickByName(rows, input.urun, (k) => k.productName, "Bekleyen Paraşüt ürünü", "Adı parasut_bekleyenler'den olduğu gibi alın; hammaddeye bağlı ürün buradan çıkarılmaz.", { field: "urun", text: m.soru.faturaUrunu, detail: (k) => sellers.get(k.productKey) ?? null }, dil);
    const ad = cleanName(r.productName);
    return {
      card: {
        title: parasut.baslik(ad),
        subject: ad,
        branch: m.isletmeGeneli,
        day: dayText(today(ctx)),
        lines: [{ label: et.bekleyen, from: parasut.bekliyor, to: parasut.cikar }],
        effects: [],
        undo: parasut.geri,
        undoable: true,
        warnings: [parasut.uyari],
      },
      args: { productKey: r.productKey, productName: r.productName.slice(0, 300) },
      before: {},
      branch: null,
    };
  },
  stale: async (args, _before, dil = "tr") => ((await bekleyenParasutUrunleri()).some((k) => k.productKey === args.productKey) ? null : urunKartMetin(dil).parasut.degisti),
};

const ONIZLEMELER: { [N in OpName]: OpPreview<N, unknown, unknown> } = {
  urun_tukendi_yap: soldOutPreview(true) as OpPreview<"urun_tukendi_yap", unknown, unknown>,
  urun_satisa_ac: soldOutPreview(false) as OpPreview<"urun_satisa_ac", unknown, unknown>,
  parasut_urun_bagla: parasutLink as OpPreview<"parasut_urun_bagla", unknown, unknown>,
  hatirlatici_ekle: reminderAdd as OpPreview<"hatirlatici_ekle", unknown, unknown>,
  hatirlatici_odendi: reminderPaid as OpPreview<"hatirlatici_odendi", unknown, unknown>,
  fatura_odendi: invoicePaid as OpPreview<"fatura_odendi", unknown, unknown>,
  tedarikci_odemesi_ekle: supplierPayment as OpPreview<"tedarikci_odemesi_ekle", unknown, unknown>,
  hammadde_fiyati_degistir: ingredientPriceChange as OpPreview<"hammadde_fiyati_degistir", unknown, unknown>,
  urun_fiyati_degistir: productPriceChange as OpPreview<"urun_fiyati_degistir", unknown, unknown>,
  kasadan_cikan_ekle: cashOutAdd as OpPreview<"kasadan_cikan_ekle", unknown, unknown>,
  harcama_ekle: expenseAdd as OpPreview<"harcama_ekle", unknown, unknown>,
  zayi_ikram_ekle: wasteAdd as OpPreview<"zayi_ikram_ekle", unknown, unknown>,
  mal_girisi_ekle: stockEntryAdd as OpPreview<"mal_girisi_ekle", unknown, unknown>,
  vardiya_hucre_yaz: shiftCells as OpPreview<"vardiya_hucre_yaz", unknown, unknown>,
  vardiya_hafta_yaz: shiftWeekWrite as OpPreview<"vardiya_hafta_yaz", unknown, unknown>,
  vardiya_hafta_kopyala: shiftWeekCopy as OpPreview<"vardiya_hafta_kopyala", unknown, unknown>,
  vardiya_gun_bosalt: shiftDayClear as OpPreview<"vardiya_gun_bosalt", unknown, unknown>,
  personel_ise_giris: staffHire as OpPreview<"personel_ise_giris", unknown, unknown>,
  personel_bitis_ayi: staffLeave as OpPreview<"personel_bitis_ayi", unknown, unknown>,
  personel_ucret_degistir: staffPay as OpPreview<"personel_ucret_degistir", unknown, unknown>,
  recete_degisikligi_oner: recipeProposal as OpPreview<"recete_degisikligi_oner", unknown, unknown>,
  sayim_miktari: stockCount as OpPreview<"sayim_miktari", unknown, unknown>,
  aylik_ayar_degistir: monthSetting as OpPreview<"aylik_ayar_degistir", unknown, unknown>,
  hatirlatici_duzenle: reminderEdit as OpPreview<"hatirlatici_duzenle", unknown, unknown>,
  hatirlatici_ertele: reminderPostpone as OpPreview<"hatirlatici_ertele", unknown, unknown>,
  hatirlatici_kapat: reminderClose as OpPreview<"hatirlatici_kapat", unknown, unknown>,
  sabit_giderden_hatirlatici: fixedReminder as OpPreview<"sabit_giderden_hatirlatici", unknown, unknown>,
  fatura_vadesi_ertele: invoicePostpone as OpPreview<"fatura_vadesi_ertele", unknown, unknown>,
  fatura_vadesi_ayarla: invoiceDue as OpPreview<"fatura_vadesi_ayarla", unknown, unknown>,
  fatura_kategorisi: invoiceCategory as OpPreview<"fatura_kategorisi", unknown, unknown>,
  fatura_kontrol_edildi: invoiceCheck as OpPreview<"fatura_kontrol_edildi", unknown, unknown>,
  faturanin_geldigi_sube: invoiceBranch as OpPreview<"faturanin_geldigi_sube", unknown, unknown>,
  kasadan_alim_gidere_yaz: cashOutExpense as OpPreview<"kasadan_alim_gidere_yaz", unknown, unknown>,
  kasadan_alim_listeden_cikar: cashOutDismiss as OpPreview<"kasadan_alim_listeden_cikar", unknown, unknown>,
  tedarikci_borcu_ekle: supplierDebt as OpPreview<"tedarikci_borcu_ekle", unknown, unknown>,
  faturasiz_alim_odendi: debtPaid as OpPreview<"faturasiz_alim_odendi", unknown, unknown>,
  faturasiz_alim_ertele: debtPostpone as OpPreview<"faturasiz_alim_ertele", unknown, unknown>,
  faturasiz_alim_vadesi: debtDue as OpPreview<"faturasiz_alim_vadesi", unknown, unknown>,
  faturasiz_alim_bekle: debtSnooze as OpPreview<"faturasiz_alim_bekle", unknown, unknown>,
  aday_fatura_ayri_alim: candidateDismiss as OpPreview<"aday_fatura_ayri_alim", unknown, unknown>,
  kasa_satiri_ayri_tut: cashOutApart as OpPreview<"kasa_satiri_ayri_tut", unknown, unknown>,
  urun_kapali_tut: keepSoldOut as OpPreview<"urun_kapali_tut", unknown, unknown>,
  zam_uyarisini_kapat: priceAlertClose as OpPreview<"zam_uyarisini_kapat", unknown, unknown>,
  urun_ac: productAdd as OpPreview<"urun_ac", unknown, unknown>,
  hammadde_tahmini: ingredientEstimate as OpPreview<"hammadde_tahmini", unknown, unknown>,
  hammadde_aktiflik: ingredientActive as OpPreview<"hammadde_aktiflik", unknown, unknown>,
  hammadde_bilgisi_duzenle: ingredientEdit as OpPreview<"hammadde_bilgisi_duzenle", unknown, unknown>,
  hammadde_ac: ingredientAdd as OpPreview<"hammadde_ac", unknown, unknown>,
  fiyat_onerisini_onayla: holdApprove as OpPreview<"fiyat_onerisini_onayla", unknown, unknown>,
  fiyat_onerisini_reddet: holdReject as OpPreview<"fiyat_onerisini_reddet", unknown, unknown>,
  fiyat_kararini_geri_al: holdReopen as OpPreview<"fiyat_kararini_geri_al", unknown, unknown>,
  fatura_okut: holdRead as OpPreview<"fatura_okut", unknown, unknown>,
  parasut_hammadde_degil: productIgnore as OpPreview<"parasut_hammadde_degil", unknown, unknown>,
  // Nakit planı, ay kayıtları, sabit gider, yatırım ve kasa e-postası (T25 2. bölüm)
  ...NAKIT_VE_GIDER,
  // Kritik eşik, "Alım yok (0)" ve bulgular (T25, § 2.7)
  ...STOK_VE_TUTARLILIK,
  // Kontrol listeleri, karaoke sayacı ve kişisel hatırlatıcı (T25, § 2.8)
  ...GUNLUK_ISLER,
  ...GORUNUM_VE_SITE,
};

/** İşlem adı → önizleme (her işlem: kendi bağımsız değişken ve önceki değer şemasıyla), para kapısından geçerek */
export const PREVIEWS = Object.fromEntries((Object.keys(ONIZLEMELER) as OpName[]).map((n) => [n, paraKapili(n, ONIZLEMELER[n] as OpPreview<typeof n, unknown, unknown>)])) as {
  [N in OpName]: OpPreview<N, unknown, unknown>;
};
