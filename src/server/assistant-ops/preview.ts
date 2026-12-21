import "server-only";

import { and, asc, desc, eq, gt, inArray, isNotNull, max } from "drizzle-orm";
import { z } from "zod";

import { EPS, openBalance, paidViaOf, round2, type BalanceInvoice, type CariMethod } from "@/lib/cari/balance";
import { countFactor, createModel, currentMonthTR, inRange, priceEconomics, priceProduct, shiftMonth } from "@/lib/calc/engine";
import { PACKAGING_CATEGORY } from "@/lib/constants";
import { businessDate } from "@/lib/cash-report";
import { ALL_BRANCHES, anaParaSubesi, toplamaSubeleri, type BranchRow } from "@/lib/branches";
import { isAsilposDay } from "@/lib/asilpos/switch";
import { dateTR, locativeTR, monthLabel, num, pct, tl, tlUnit, type ParaBicimi } from "@/lib/format";
import { ANA_PARA_BICIMI, KESIRSIZ_TUTAR, kesirAsar, subeninParasi, subeParasi } from "@/lib/para";
import { yabanciParada } from "@/lib/yabanci-rapor";
import { branchPriceTargets, branchSlotFacts, effectiveFromText, OPTION_MENU_ITEM_IDS, rowsOf, type BranchSlotFacts } from "@/lib/prices/branch";
import { genitive, qtyLabel } from "@/lib/recipe-change";
import type { CiktiAdi } from "@/lib/cikti-para";
import { changedPayMonths, payAt, payTimelineChange, sameTimeline, timelineOf, type PayTimeline } from "@/lib/staff-pay";
import type { SiteMenuSlot } from "@/lib/site-menu/slot";
import { cleanName, foldName, ToolInputError } from "@/lib/mcp/answers/common";
import { monthAmbiguity, paidMonthly, PAY_CHANGE, PAY_WORDS, SETTING_CHANGE, SETTING_SCOPE_QUESTION, weekAmbiguity } from "@/lib/assistant/ambiguity";
import { ask, option, question, QuestionError } from "@/lib/assistant/ask";
import { SHIFT_BATCH_MAX } from "@/lib/assistant/op-specs";
import type { OpMoney } from "@/lib/assistant/op-contract";
import type { OpInput, OpName } from "@/lib/assistant/op-specs";
import type { OpCardLine } from "@/lib/assistant/ops";
import { isCountable } from "@/lib/ingredient-usage";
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
import { adminLevel } from "@/lib/roles";
import { sealedCountNotice } from "@/lib/stok-defteri/muhur";
import { staffCountIssue } from "@/app/panel/sayim/logic";
import { receiptCardWarnings } from "@/lib/assistant/receipt";
import { expenseDateFor } from "@/lib/photo-read/receipt";
import { addDays, longDateTR, nextOccurrence, taxAmountTravels, todayTR, type ReminderRepeat } from "@/lib/reminders";
import { notListedAtHome, SITE_MENU_ID } from "@/lib/site-menu/schema";
import { entryDayIssue, entryUnits, invoiceLineKey, SAME_DAY_INVOICE_WARNING, STOCK_ENTRY_BACK_DAYS } from "@/lib/stok-defteri/mal-girisi";
import {
  DAY_SHORT,
  dayLong,
  expandShiftAbbr,
  formatShiftCell,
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
import { currentSnapshot } from "@/server/data/recipe-snapshot";
import { cardResolver, paymentCredits } from "@/server/cari/settle";
import { activeProductsUsing } from "@/server/data/ingredient-usage";
import { asilposSwitchDaysOf } from "@/server/data/asilpos-ikram";
import { branchTill } from "@/server/data/till-scope";
import { soldOutNoteFor } from "@/server/data/menu-status";
import { getDb, schema as s } from "@/server/db";
import { loadBranchSwitchDay } from "@/server/asilpos/branch";
import { siteLinkSecret } from "@/server/site-link";
import { readBranchPrices, readSiteSnapshot } from "@/server/site-menu/sync";
import { loadShiftPresets } from "@/server/vardiya/presets";
import { loadShiftEntries, loadShiftWeek, shiftCandidate, type ShiftWeek } from "@/server/vardiya/store";
// Elle stok hareketinin salt okur denetimleri (yazım çekirdeğinin yazımdan önce sorduklarının aynısı); yazım çekirdeği içe aktarılmaz
import { entryInvoiceWarning, invoiceLineDays, periodsIssue } from "@/server/stok-girisi-denetim";
import { loadClosedPeriods } from "@/server/closed-period";
import { settingVersionState } from "@/server/setting-versions";
import { sealedClosingsOf, staffSealedCountIssue } from "@/server/stok-defteri-muhurlu";

import { chatReceipt, chatReceiptStale, type FisSubesi } from "./receipt";
import { expenseBranch, optionTexts, paraKartiKapisi, physicalBranch, pickByName, plainKey } from "./resolve";
import { batchPlan, changedDates, closedMonthRefusal, NO_WAGES, partTimeMoney, weekCellsByRef, weekTexts, type ShiftTarget } from "./shift-week";
import { payrollCosts, staffAsModel, staffOfBranches, staffPayOf, type StaffRow } from "./staff";
import type { OpPreview, PreviewCtx } from "./types";

/*
 * İşlemlerin önizlemesi (SALT OKUR; docs/ASISTAN-ISLEMLER.md § 2). Sohbet ucu yalnız bunu çağırır: kartı sunucu yazar
 * (eski → yeni, şube, gün, kişi / ürün, dış etki, geri alma yolu), modelin verdiği adlar sunucu okumasıyla kimliğe
 * çözülür. "Değişiklik yok" durumunda kart açılmaz. Onayda `stale` aynı değeri yeniden okur; farklıysa iş yapılmaz.
 */

const db = () => getDb();

const NO_CHANGE = (what: string) => new ToolInputError(`${what}; değişiklik yok, kart açılmadı.`);
const yesNo = (v: boolean) => (v ? "Evet" : "Hayır");
/**
 * Kartın "bugün"ü İŞ GÜNÜDÜR (05:00'te döner; businessDate): gece 02:00'de istenen ödemenin, giderin ve kartın günü
 * dündür, kasa ve zayi gibi. "İleri tarih olamaz" sınırı takvim günüdür (latestDay): gece yarısından sonra takvim
 * tarihiyle yazılan ödeme ya da gider reddedilmez.
 */
const today = (ctx: PreviewCtx) => businessDate(ctx.now);
const latestDay = (ctx: PreviewCtx) => todayTR(ctx.now);
const branchNames = (ctx: PreviewCtx) => ctx.branches.map((b) => b.name);
const dayText = (date: string) => `${longDateTR(date)} ${date.slice(0, 4)}`;
/** Para etkisinin ayı: "2026-11" → etiket "Kasım 2026" (satırın kendisi ayı ayrıca taşır) */
const monthOf = (date: string) => date.slice(0, 7);

/**
 * Modelin yazdığı serbest metin, kartta görünen ve yazılan AYNI olsun diye temizlenir (kırpılmaz; uzunluk girdi
 * şemasında): denetim, sıfır genişlikli ve yön değiştiren karakterler ile satır sonları boşluğa. Boş kalırsa null
 */
const plainText = (v: string | undefined | null): string | null => (v ? cleanName(v, Number.POSITIVE_INFINITY) || null : null);

/**
 * Göreli gün hafta sınırında mı ("cuma" cuma günü ya da sonra söylendi): iki hafta da olabilirse kart yerine soru. Şube
 * sorusundan önce sorulur; yoksa "Tuzla" yanıtında kullanıcının söylediği gün kaybolurdu. `past`: geçmiş gün de yazılabilir mi;
 * `names`: araca verilen kişi ya da başlık (sade istekte geçebilen adlar; şubeler eklenir)
 */
function askWeek(ctx: PreviewCtx, dates: readonly string[], past: boolean, names: readonly string[]): void {
  ask(
    weekAmbiguity({ turns: ctx.turns, dates, today: today(ctx), past, names: [...names, ...branchNames(ctx)] }),
    (options) => `Kullanıcının söylediği gün bu haftaya da gelecek haftaya da uyuyor. Kullanıcıya hangisi olduğunu sor (${options}); tarihi kendin seçme.`,
  );
}

/** Ürünler adla ve boyla: önce ad (birebir, sonra adında geçen; tek ad kalmalı), sonra boy (birden çok boy varsa zorunlu) */
function pickProduct<T extends { name: string; size: string }>(rows: readonly T[], name: string, size: string | undefined, hint = ""): T {
  const names = [...new Map(rows.map((r) => [foldName(r.name), r])).values()];
  const chosen = pickByName(names, name, (r) => r.name, "Ürün", hint, { field: "urun", text: "Hangi ürün?" });
  const sizes = rows.filter((r) => foldName(r.name) === foldName(chosen.name));
  if (size) {
    const hit = sizes.find((r) => r.size === size);
    if (!hit) throw new ToolInputError(`${cleanName(chosen.name)} için ${size} boyu yok; boyları: ${sizes.map((r) => r.size).join(", ")}.`);
    return hit;
  }
  if (sizes.length > 1) {
    throw new QuestionError(
      `${cleanName(chosen.name)} birden çok boyda (${sizes.map((r) => r.size).join(", ")}); kullanıcıya hangi boy olduğunu sor.`,
      question("boy", `${cleanName(chosen.name)}: hangi boy?`, sizes.map((r) => option(r.size === "Tek" ? "Tek boy" : `${r.size} boy`))),
    );
  }
  return sizes[0];
}

const productLabel = (p: { name: string; size?: string | null }) => (!p.size || p.size === "Tek" ? p.name : `${p.name} ${p.size}`);

// ---------------------------------------------------------------- Tükendi / satışa aç

/** Ana şubede listesiz kalem (P5) asistanın Tükendi / Satışa aç'ıyla değişmez */
export const NOT_LISTED_SOLD_OUT =
  "Bu ürün yalnız öbür şubenin müşteri menüsünde, ana şubenin ortak menüsünde değil: satışta / tükendi o şubenin kasasından değişir, buradan değiştirilmez. Kart açılmadı.";

const soldOutArgs = z.object({ siteMenuId: z.string().regex(SITE_MENU_ID), soldOut: z.boolean(), name: z.string() });
const soldOutBefore = z.object({ isActive: z.boolean() });

function soldOutPreview(soldOut: boolean): OpPreview<"urun_tukendi_yap" | "urun_satisa_ac", z.output<typeof soldOutArgs>, z.output<typeof soldOutBefore>> {
  return {
    args: soldOutArgs,
    before: soldOutBefore,
    async preview(input, ctx) {
      if (!siteLinkSecret()) throw new ToolInputError("Site bağlantısı kurulu değil: Tükendi yalnız laffogato.net menüsüne bağlı üründe çalışır (Ayarlar › Site bağlantısı).");
      const rows = await db()
        .select({ id: s.products.id, name: s.products.name, size: s.products.size, active: s.products.active, siteMenuId: s.products.siteMenuId })
        .from(s.products)
        .where(isNotNull(s.products.siteMenuId));
      const linked = rows.filter((r) => r.active);
      // Bir site kalemi M ve L'yi birlikte taşır: kalem başına bir aday
      const items = [...new Map(linked.map((r) => [r.siteMenuId!, r])).values()];
      const hit = pickByName(items, input.urun, (r) => r.name, "Siteye bağlı ürün", "Ürün siteye bağlı değilse Tükendi yapılamaz: Ürünler › ürün › Site menüsü kartından bağlayın.", {
        field: "urun",
        text: "Hangi ürün?",
        // Aynı adla iki site kalemi: panelde bağlı boylarıyla ayrılır
        detail: (r) => linked.filter((x) => x.siteMenuId === r.siteMenuId).map((x) => (x.size === "Tek" ? "tek boy" : `${x.size} boy`)).join(", "),
      });
      const siteMenuId = hit.siteMenuId!;
      const item = (await readSiteSnapshot()).items.find((i) => i.id === siteMenuId);
      if (!item) throw new ToolInputError("Ürünün site kalemi panelin kopyasında yok; önce Site menüsü'nden eşitleyin (/panel/urunler/site).");
      // P5: ana şubede listesiz kalem (yalnız öbür şubenin müşteri menüsünde, ör. Marina'ya özel): ortak menünün
      // Tükendi / Satışa aç'ı ona dokunmaz (sold-out-core da reddeder); kart açılmaz
      if (notListedAtHome(item)) throw new ToolInputError(NOT_LISTED_SOLD_OUT);
      if (soldOut && !item.isActive) throw NO_CHANGE(`${cleanName(hit.name)} zaten Tükendi`);
      if (!soldOut && item.isActive) throw NO_CHANGE(`${cleanName(hit.name)} zaten satışta`);
      const sizes = linked.filter((r) => r.siteMenuId === siteMenuId).map((r) => r.size);
      const lines: OpCardLine[] = [
        { label: "Durum", from: item.isActive ? "Satışta" : "Tükendi", to: soldOut ? "Tükendi" : "Satışta" },
        { label: "Boylar", to: sizes.filter((x) => x !== "Tek").join(", ") || "Tek boy" },
      ];
      if (!soldOut) {
        const marker = await soldOutNoteFor(siteMenuId);
        if (marker) lines.push({ label: "Kapatan", to: `${cleanName(marker.by, 40)} · ${new Date(marker.at).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Istanbul" })}` });
      }
      return {
        card: {
          title: soldOut ? `${cleanName(hit.name)} Tükendi yapılacak` : `${cleanName(hit.name)} yeniden satışa açılacak`,
          subject: cleanName(hit.name),
          branch: "Bütün şubeler (menü ortak)",
          day: dayText(today(ctx)),
          lines,
          effects: ["site", "asilpos"],
          undo: soldOut ? "Sonuç kartındaki Geri al ürünü yeniden satışa açar." : "Sonuç kartındaki Geri al ürünü yeniden Tükendi yapar.",
          undoable: true,
          warnings: [
            soldOut
              ? "Sitede, uygulamada ve QR menüde hemen kapanır (M ve L birlikte); AsilPOS kasası gün açıkken en geç 15 dakikada görür."
              : "Sitede, uygulamada ve QR menüde hemen açılır; AsilPOS kasası en geç 15 dakikada görür.",
          ],
        },
        args: { siteMenuId, soldOut, name: hit.name },
        before: { isActive: item.isActive },
        branch: null,
      };
    },
    async stale(args, before) {
      const item = (await readSiteSnapshot()).items.find((i) => i.id === args.siteMenuId);
      if (!item) return "Ürünün site kalemi artık yok; Site menüsü'ne bakın.";
      if (notListedAtHome(item)) return NOT_LISTED_SOLD_OUT;
      return item.isActive === before.isActive ? null : `Ürünün durumu bu arada değişti (şimdi ${item.isActive ? "satışta" : "Tükendi"}).`;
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
    const keys = await db()
      .selectDistinct({ productKey: s.parasutBillLines.productKey, productName: s.parasutBillLines.productName })
      .from(s.parasutBillLines)
      .where(isNotNull(s.parasutBillLines.productKey));
    const byKey = [...new Map(keys.filter((k) => k.productKey).map((k) => [k.productKey!, { productKey: k.productKey!, productName: k.productName }])).values()].sort((a, b) => (a.productKey < b.productKey ? -1 : 1));
    const sellers = await sellersOfSameNamed(byKey);
    const product = pickByName(byKey, input.urun, (k) => k.productName, "Paraşüt ürünü", "Adı parasut_bekleyenler'den olduğu gibi alın.", {
      field: "urun",
      text: "Hangi fatura ürünü?",
      detail: (k) => sellers.get(k.productKey) ?? null,
    });
    if (product.productKey.length > 300) throw new ToolInputError("Bu ürünün anahtarı çok uzun; Paraşüt › Ürün → hammadde bağlantıları ekranından bağlayın.");
    const ingredients = await db()
      .select({ id: s.ingredients.id, name: s.ingredients.name, unit: s.ingredients.unit, active: s.ingredients.active })
      .from(s.ingredients)
      .where(eq(s.ingredients.active, true));
    const ing = pickByName(ingredients, input.hammadde, (i) => i.name, "Hammadde", "Hammaddeyi Hammaddeler ekranında açın ya da adını ara ile bulun.", { field: "hammadde", text: "Hangi hammadde?" });
    const prev = await currentLink(product.productKey);
    const next = { ingredientId: ing.id, factor: input.carpan, updatePrice: input.fiyatGuncellensin };
    if (sameLink(prev, next)) throw NO_CHANGE("Bu ürün zaten bu hammaddeye bu çarpanla bağlı");
    const prevIng = prev ? (ingredients.find((i) => i.id === prev.ingredientId) ?? (await db().select({ name: s.ingredients.name, unit: s.ingredients.unit }).from(s.ingredients).where(eq(s.ingredients.id, prev.ingredientId)))[0]) : null;
    const factorText = (f: number, unit: string) => `1 fatura birimi = ${num(f, 3)} ${unit}`;
    const warnings = ["Bağlantı bütün faturalara yeniden uygulanır: bu ürünün alınan miktarları hammaddeye sayılır."];
    if (input.fiyatGuncellensin) warnings.push("Faturanın birim fiyatı hammaddeye yazılabilir; %40'tan büyük değişiklik Hammaddeler'de onaya düşer. Yazılan fiyat kendiliğinden geri dönmez.");
    return {
      card: {
        title: prev ? `Paraşüt ürününün bağlantısı değişecek: ${cleanName(product.productName)}` : `Paraşüt ürünü hammaddeye bağlanacak: ${cleanName(product.productName)}`,
        subject: cleanName(product.productName),
        branch: "İşletme geneli",
        day: dayText(today(ctx)),
        lines: [
          { label: "Hammadde", from: prevIng ? cleanName(prevIng.name) : null, to: cleanName(ing.name) },
          { label: "Çarpan", from: prev && prevIng ? factorText(prev.factor, prevIng.unit) : null, to: factorText(input.carpan, ing.unit) },
          { label: "Fiyat güncellensin", from: prev ? yesNo(prev.updatePrice) : null, to: yesNo(input.fiyatGuncellensin) },
        ],
        effects: input.fiyatGuncellensin ? ["stok", "maliyet"] : ["stok"],
        undo: prev
          ? "Sonuç kartındaki Geri al önceki bağlantıyı geri yazar (yazılmış fiyatlar kendiliğinden dönmez)."
          : "Bağlantıyı kaldırmak silmedir, asistan yapmaz: Paraşüt › Ürün → hammadde bağlantıları › satır › Sil.",
        undoable: prev !== null,
        warnings,
      },
      args: { productKey: product.productKey, productName: product.productName.slice(0, 300), ...next },
      before: { link: prev },
      branch: null,
    };
  },
  async stale(args, before) {
    return sameLink(await currentLink(args.productKey), before.link) ? null : "Bu ürünün bağlantısı bu arada değişti; Paraşüt ekranında bakın.";
  },
};

// ---------------------------------------------------------------- Hatırlatıcı ekle

const KIND_LABEL = { odeme: "Ödeme", vergi: "Vergi", kira: "Kira", maas: "Maaş", fatura: "Fatura", diger: "Diğer" } as const;
const REPEAT_LABEL = { none: "Tek sefer", weekly: "Her hafta", monthly: "Her ay", quarterly: "3 ayda bir", yearly: "Her yıl" } as const;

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
    // Yinelenen hatırlatıcıda gün adı tek bir güne değil tekrara aittir ("cumaları")
    if (input.tekrar === "none") askWeek(ctx, [input.ilkTarih], false, [input.baslik]);
    // Aylık ödemenin hatırlatıcısı: kullanıcı tekrarı söylemediyse "her ay mı, yalnız bu ay mı" sorulur (asistan seçmez)
    if ((input.tekrar === "none" || input.tekrar === "monthly") && paidMonthly(input.tur, input.baslik)) {
      ask(monthAmbiguity({ turns: ctx.turns, month: monthOf(input.ilkTarih), names: branchNames(ctx) }), (options) => `Kullanıcı ödemenin tekrarını söylemedi. Kullanıcıya sor: ${options}; kendin seçme.`);
    }
    const b = expenseBranch(input.sube, ctx.scope, ctx.branches, "islem:hatirlatici_ekle");
    const title = plainText(input.baslik);
    if (!title) throw new QuestionError("Hatırlatıcının başlığı boş; kullanıcıya sor.", question("baslik", "Hatırlatıcının adı ne olsun?", []));
    const [{ maxId }] = await db().select({ maxId: max(s.reminders.id) }).from(s.reminders);
    const same = await db()
      .select({ id: s.reminders.id, title: s.reminders.title })
      .from(s.reminders)
      .where(and(eq(s.reminders.active, true), eq(s.reminders.dueDate, input.ilkTarih)));
    const warnings = ["Sabah e-postasında ve nakit planında görünür; ödendi işaretini Ödemeler'den koyarsınız."];
    if (same.some((r) => foldName(r.title) === foldName(title))) warnings.push("Aynı gün aynı adla açık bir hatırlatıcı zaten var: iki kez eklemediğinizden emin olun.");
    if (input.ilkTarih < today(ctx)) warnings.push("İlk tarih geçmişte: hatırlatıcı hemen gecikmiş görünür.");
    const days = input.kacGunOnce ?? 3;
    return {
      card: {
        title: `Hatırlatıcı eklenecek: ${cleanName(title, 60)}`,
        subject: cleanName(title, 60),
        branch: b.label,
        day: dayText(input.ilkTarih),
        lines: [
          { label: "Başlık", to: title },
          { label: "Tür", to: KIND_LABEL[input.tur] },
          { label: "Tutar", to: input.tutar === undefined ? "Yok" : tl(input.tutar, 2) },
          { label: "İlk tarih", to: dayText(input.ilkTarih) },
          { label: "Tekrar", to: REPEAT_LABEL[input.tekrar] },
          { label: "Hatırlatma", to: days ? `${days} gün önce` : "O gün" },
        ],
        effects: ["eposta", "nakit"],
        undo: "Sonuç kartındaki Geri al hatırlatıcıyı kapatır (silmez); Ödemeler › Hatırlatıcılar'da kapalılar arasında kalır.",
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

const reminderPaid: OpPreview<"hatirlatici_odendi", z.output<typeof reminderPaidArgs>, z.output<typeof reminderPaidBefore>> = {
  args: reminderPaidArgs,
  before: reminderPaidBefore,
  async preview(input, ctx) {
    const rows = await db().select().from(s.reminders).where(eq(s.reminders.active, true));
    const branchOf = (x: { branchId: string | null }) => (x.branchId ? (ctx.branches.find((b) => b.id === x.branchId)?.name ?? x.branchId) : "İşletme geneli");
    rows.sort((a, b) => a.id - b.id);
    const r = pickByName(rows, input.hatirlatici, (x) => x.title, "Açık hatırlatıcı", "Ödemeler › Hatırlatıcılar'daki başlığıyla yazın.", {
      field: "hatirlatici",
      text: "Hangi hatırlatıcı?",
      // Aynı adlı iki hatırlatıcı şubesi ve günüyle ayrılır; tutarı yazılmaz (maaş hatırlatıcısının tutarı modele gitmez)
      detail: (x) => `${branchOf(x)} · ${dateTR(x.dueDate)}`,
    });
    // Hatırlatıcının şubesi yabancı para birimliyse kart kapalı (PN10): "Tümü"den ya da Tuzla'dan adıyla seçilen Nairobi
    // hatırlatıcısı Türk lirası işaretiyle gösterilmez (seçili kapsamın kapısı yalnız seçili şubeye bakar)
    paraKartiKapisi("islem:hatirlatici_odendi", r.branchId, ctx.branches);
    const next = nextOccurrence(r.dueDate, r.repeat as ReminderRepeat, r.anchorDate);
    const clear = next !== null && taxAmountTravels(r);
    const branch = branchOf(r);
    const warnings = ["Yalnız işaret: banka ödemesi yapmaz."];
    if (clear) warnings.unshift("Bu dönemin vergi tutarı sıradaki döneme taşınmaz (silinir); Geri al geri yazar.");
    if (next && next < today(ctx)) warnings.unshift("Sıradaki dönem de geçmişte: yalnız bir dönem kapanır. Birden çok dönemi birden kapatmak Ödemeler ekranından.");
    return {
      card: {
        title: `${cleanName(r.title, 60)} bu dönem ödendi işaretlenecek`,
        subject: cleanName(r.title, 60),
        branch,
        day: dayText(r.dueDate),
        lines: [
          { label: "Tutar", to: r.amount === null ? "Yok" : tl(r.amount, 2) },
          { label: "Kapanan dönem", to: dayText(r.dueDate) },
          { label: "Sıradaki dönem", to: next ? dayText(next) : "Yok (tek seferlik; kapanır)" },
        ],
        effects: ["nakit"],
        // Kapanan dönemin tutarı bekleyen ödemelerden düşer (yalnız işaret; banka ödemesi yapılmaz)
        money: r.amount === null ? [] : [{ label: `Bekleyen ödemeler (${monthLabel(monthOf(r.dueDate))})`, delta: -r.amount, month: monthOf(r.dueDate) }],
        undo: "Sonuç kartındaki Geri al eski hâline döndürür; ya da Ödemeler › Son ödenenler › Geri al (30 gün).",
        undoable: true,
        warnings,
      },
      args: { reminderId: r.id, title: r.title },
      before: { dueDate: r.dueDate, active: r.active, amount: r.amount },
      branch: null,
    };
  },
  async stale(args, before) {
    const now = await reminderState(args.reminderId);
    if (!now) return "Hatırlatıcı bulunamadı.";
    return now.dueDate === before.dueDate && now.active === before.active && now.amount === before.amount ? null : "Hatırlatıcı bu arada değişti (ödendi ya da ertelendi olabilir).";
  },
};

// ---------------------------------------------------------------- Fatura ödendi

const METHOD_LABEL = { havale: "Havale / EFT", nakit: "Nakit", kart: "Kart", cek: "Çek", diger: "Diğer" } as const;
const invoiceArgs = z.object({
  invoiceId: z.number().int().positive(),
  status: z.enum(["paid", "requested"]),
  date: z.string(),
  via: z.enum(["havale", "nakit", "kart", "cek", "diger"]).nullable(),
  separately: z.boolean(),
});
const invoiceState = z.object({ unpaid: z.boolean(), paidAt: z.string().nullable(), paidVia: z.string().nullable(), paymentRequestedAt: z.string().nullable() });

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
async function creditEstimate(
  inv: BalanceInvoice & { supplier: string; supplierTaxNumber: string | null },
): Promise<{ used: number; closes: boolean; last: { date: string; method: CariMethod }; cardId: number } | null> {
  if (inv.payable <= 0) return null;
  const cardId = (await cardResolver(db()))(inv.supplier, inv.supplierTaxNumber);
  if (cardId === null) return null;
  const credits = (await paymentCredits(db(), cardId)).filter((p) => p.credit > EPS);
  if (!credits.length) return null;
  // Faturanın sayılabilecek kalanı: takipteyse Ödenecek − taban − sayılan; takip ödemeyle başlayacaksa tabanı Paraşüt'ün
  // ödendi gösterdiği kısım olur, kalan yine bugünkü kalandır (openBalance ikisini de verir)
  let room = round2(Math.max(0, openBalance(inv)));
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

const invoicePaid: OpPreview<"fatura_odendi", z.output<typeof invoiceArgs>, z.output<typeof invoiceState>> = {
  args: invoiceArgs,
  before: invoiceState,
  async preview(input, ctx) {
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
      })
      // para-kapsamı: faturanın şubesi yabancı para birimli şube olamaz (P3, src/lib/invoice-branch.ts); ödenmemiş faturalar Türk lirasıdır
      .from(s.invoices)
      .where(eq(s.invoices.unpaid, true))
      // Seçenekler eskiden yeniye: sekizden çoksa en eski ödenmemişler düğme olur
      .orderBy(asc(s.invoices.date), asc(s.invoices.id));
    const q = foldName(input.tedarikci);
    const bySupplier = rows.filter((r) => foldName(r.supplier) === q);
    let hits = bySupplier.length ? bySupplier : rows.filter((r) => foldName(r.supplier).includes(q));
    if (!hits.length) throw new ToolInputError(`“${cleanName(input.tedarikci, 60)}” adına ödenmemiş fatura bulunamadı (tedarikci_ozeti ile adı ve faturaları kontrol edin).`);
    if (new Set(hits.map((r) => foldName(r.supplier))).size > 1) {
      const names = [...new Map(hits.map((r) => [foldName(r.supplier), cleanName(r.supplier)])).values()];
      throw new QuestionError(
        `Birden çok tedarikçi eşleşti: ${names.slice(0, 6).join(", ")}. Kullanıcıya hangisi olduğunu sor.`,
        question("tedarikci", "Hangi tedarikçi?", names.map((n) => option(n))),
      );
    }
    if (input.faturaNo) hits = hits.filter((r) => r.invoiceNo && foldName(r.invoiceNo) === foldName(input.faturaNo!));
    if (input.faturaTarihi) hits = hits.filter((r) => r.date === input.faturaTarihi);
    if (input.tutar !== undefined) hits = hits.filter((r) => Math.abs(r.payable - input.tutar!) < 0.01);
    if (!hits.length) throw new ToolInputError("Verilen numara, tarih ya da tutarla ödenmemiş fatura bulunamadı; tedarikci_ozeti ile faturaları kontrol edin.");
    if (hits.length > 1) {
      const texts = hits.map((r) => `${dateTR(r.date)} · ${r.invoiceNo ? cleanName(r.invoiceNo, 30) : "numarasız"} · ${tl(r.payable, 2)}`);
      const found = `Bu tedarikçinin ${hits.length} ödenmemiş faturası var: ${texts.slice(0, 6).join("; ")}.`;
      // Günü, numarası ve tutarı aynı faturalar soruyla ayrılmaz: kullanıcı seçse de aynı soru dönerdi
      if (new Set(texts).size === 1) throw new ToolInputError(`${found} Gün, numara ve tutar aynı: asistan ayıramaz; kullanıcı Faturalar ekranından işaretler (/panel/faturalar).`);
      throw new QuestionError(`${found} Kullanıcıya hangisi olduğunu sor (numara, tarih ya da tutar).`, question("fatura", "Hangi fatura?", texts.map((x) => option(x))));
    }
    const inv = hits[0];
    const status = input.durum === "odendi" ? "paid" : "requested";
    if (status === "requested" && inv.paymentRequestedAt) throw NO_CHANGE("Bu faturanın ödemesi zaten talep edilmiş");
    const date = input.odemeGunu ?? today(ctx);
    if (date > latestDay(ctx)) throw new ToolInputError("Ödeme günü ileri bir tarih olamaz.");
    const label = inv.invoiceNo ? cleanName(inv.invoiceNo, 40) : `${dateTR(inv.date)} faturası`;
    const lines: OpCardLine[] = [
      { label: "Fatura", to: `${label} (${dateTR(inv.date)})` },
      { label: "Tutar", to: tl(inv.payable, 2) },
      { label: "Durum", from: inv.paymentRequestedAt ? "Ödemesi istendi" : "Ödenmedi", to: status === "paid" ? "Ödendi" : "Ödemesi istendi" },
    ];
    const credit = status === "paid" && !input.ayricaOdendi ? await creditEstimate(inv) : null;
    if (credit) {
      lines.push({ label: "Hesaptan sayılacak", to: credit.closes ? `${tl(credit.used, 2)} (faturanın tamamı)` : `${tl(credit.used, 2)} (kalan ${tl(round2(inv.payable - credit.used), 2)} karttaki gün ve şekille ödendi yazılır)` });
    }
    if (credit?.closes) {
      // Defter kapatır: gün ve şekil ödemenin kendisinden (kartın seçtiği gün ve şekil yazılmaz)
      lines.push({ label: "Ödeme günü ve şekli", to: `Ödemenin kendisinden: ${dateTR(credit.last.date)}, ${METHOD_LABEL[paidViaOf(credit.last.method)]}` });
    } else if (status === "paid") {
      lines.push({ label: "Ödeme günü", to: dayText(date) });
      lines.push({ label: "Ödeme şekli", to: input.odemeSekli ? METHOD_LABEL[input.odemeSekli] : "Belirtilmedi" });
    }
    const warnings = ["Yalnız işaret: banka ödemesi yapmaz, Paraşüt'e yazmaz."];
    if (status === "paid")
      warnings.unshift(
        input.ayricaOdendi
          ? "“Ayrıca ödendi”: tedarikçinin hesabındaki ödeme bu faturaya sayılmaz."
          : credit
            ? `Tedarikçinin hesabında sayılmamış ödeme var: önce o sayılır${credit.closes ? "; fatura onunla kapanır" : ""}. Ayrıca ödendiyse asistana “ayrıca ödendi” deyin.`
            : "Tedarikçinin hesabında sayılmamış ödeme yok: fatura bu gün ve şekille işaretlenir.",
      );
    return {
      card: {
        title: status === "paid" ? `${cleanName(inv.supplier)} faturası ödendi işaretlenecek` : `${cleanName(inv.supplier)} faturasının ödemesi talep edilecek`,
        subject: cleanName(inv.supplier),
        branch: "İşletme geneli",
        day: dayText(status === "paid" ? date : today(ctx)),
        lines,
        effects: ["nakit"],
        // Ödendi: faturanın KALANI ödenmemişlerden çıkar (Ödemeler'in toplamıyla aynı kural: openBalance; kısmen ödenmiş
        // ya da dağıtımla karşılanmış kısım zaten sayılmıyor). Ödeme talebi parayı değiştirmez
        money: status === "paid" && round2(openBalance(inv)) > 0 ? [{ label: "Ödenmemiş faturalar", delta: -round2(openBalance(inv)) }] : [],
        undo: "Sonuç kartındaki Geri al eski durumu geri yazar; ya da Ödemeler › Son ödenenler › Geri al (30 gün).",
        undoable: true,
        warnings,
        // Yüksek risk (§ 4.7, AS1-5): Onayla'dan sonra faturanın tutarı yeniden yazılır
        confirmAmounts: [{ label: "Faturanın tutarı", amount: inv.payable }],
      },
      args: { invoiceId: inv.id, status, date, via: status === "paid" ? (input.odemeSekli ?? null) : null, separately: Boolean(input.ayricaOdendi) },
      before: { unpaid: inv.unpaid, paidAt: inv.paidAt, paidVia: inv.paidVia, paymentRequestedAt: inv.paymentRequestedAt },
      branch: null,
      // Hesaptaki parayı harcar: aynı plandaki ikinci adımın kartı bu parayı yeniden sayardı (planda çakışma)
      ...(credit ? { keys: [`cari:${credit.cardId}`] } : {}),
    };
  },
  async stale(args, before) {
    const now = await invoicePaymentState(args.invoiceId);
    if (!now) return "Fatura bulunamadı; silinmiş olabilir.";
    const same = now.unpaid === before.unpaid && now.paidAt === before.paidAt && now.paidVia === before.paidVia && now.paymentRequestedAt === before.paymentRequestedAt;
    return same ? null : "Faturanın ödeme durumu bu arada değişti; Faturalar ekranında bakın.";
  },
};

// ---------------------------------------------------------------- Tedarikçiye ödeme

const CARI_METHOD_LABEL = { havale: "Havale / EFT", elden: "Elden (nakit, kasa dışı)", kart: "Kart", cek: "Çek", diger: "Diğer" } as const;
const supplierPayArgs = z.object({
  cardId: z.number().int().positive(),
  amount: z.number().positive(),
  date: z.string(),
  method: z.enum(["havale", "elden", "kart", "cek", "diger"]),
  mode: z.enum(["auto", "none"]),
  note: z.string().max(500).nullable(),
});
const emptyBefore = z.object({}).strict();

const supplierPayment: OpPreview<"tedarikci_odemesi_ekle", z.output<typeof supplierPayArgs>, z.output<typeof emptyBefore>> = {
  args: supplierPayArgs,
  before: emptyBefore,
  async preview(input, ctx) {
    if (input.tarih > latestDay(ctx)) throw new ToolInputError("Ödeme günü ileri bir tarih olamaz.");
    const cards = await db().select({ id: s.suppliers.id, name: s.suppliers.name, aliases: s.suppliers.aliases, createdAt: s.suppliers.createdAt }).from(s.suppliers).orderBy(s.suppliers.id);
    // Aynı adlı iki kart açıldığı günle ayrılır (vergi numarası yazılmaz: şahısta kimlik numarasıdır)
    const texts = optionTexts(cards, (c) => c.name, (c) => `${dateTR(todayTR(c.createdAt))} tarihli kart`);
    const q = foldName(input.tedarikci);
    const namesOf = (c: (typeof cards)[number]) => [c.name, ...(c.aliases ?? [])];
    let hits = cards.filter((c) => namesOf(c).some((n) => foldName(n) === q));
    if (!hits.length) hits = cards.filter((c) => plainKey(texts.get(c)!) === plainKey(input.tedarikci));
    if (!hits.length) hits = cards.filter((c) => namesOf(c).some((n) => foldName(n).includes(q)));
    if (!hits.length)
      throw new ToolInputError(`“${cleanName(input.tedarikci, 60)}” için tedarikçi kartı yok. İlk ödeme kartı açar; bunu Tedarikçiler › tedarikçi › Ödeme ekle'den kullanıcı yapar (/panel/tedarikciler).`);
    if (hits.length > 1) {
      const names = hits.map((c) => texts.get(c)!);
      throw new QuestionError(`Birden çok tedarikçi kartı eşleşti: ${names.slice(0, 6).join(", ")}. Kullanıcıya hangisi olduğunu sor.`, question("tedarikci", "Hangi tedarikçi?", names.map((n) => option(n))));
    }
    const card = hits[0];
    const sameDay = await db()
      .select({ amount: s.supplierEntries.amount })
      .from(s.supplierEntries)
      .where(and(eq(s.supplierEntries.supplierId, card.id), eq(s.supplierEntries.kind, "odeme"), eq(s.supplierEntries.date, input.tarih)));
    const warnings = ["Yalnız kayıt: banka ödemesi yapmaz."];
    if (sameDay.some((r) => Math.abs(r.amount - input.tutar) < 0.005)) warnings.unshift("Bu tedarikçiye aynı gün aynı tutarda bir ödeme zaten girilmiş: iki kez girmediğinizden emin olun.");
    const lines: OpCardLine[] = [
      { label: "Tedarikçi", to: cleanName(card.name) },
      { label: "Tutar", to: tl(input.tutar, 2) },
      { label: "Ödeme günü", to: dayText(input.tarih) },
      { label: "Ödeme şekli", to: CARI_METHOD_LABEL[input.odemeSekli] },
      {
        label: "Nereye sayılır",
        to: input.dagitim === "otomatik" ? "En eski vadeli borçtan başlayarak açık kalemlere; artan hesapta durur" : "Hiçbir kaleme sayılmaz, hesapta bekler",
      },
    ];
    const note = plainText(input.aciklama);
    if (note) lines.push({ label: "Not", to: note });
    return {
      card: {
        title: `${cleanName(card.name)} için ${tl(input.tutar, 2)} ödeme kaydı girilecek`,
        subject: cleanName(card.name),
        branch: "İşletme geneli",
        day: dayText(input.tarih),
        lines,
        effects: ["nakit"],
        money: [{ label: `${cleanName(card.name, 40)} bakiyesi (borç)`, delta: -input.tutar, month: monthOf(input.tarih) }],
        undo: "Asistan geri almaz: Ödemeler › Son ödenenler › Geri al (30 gün) ya da Tedarikçiler › hareket › Sil.",
        undoable: false,
        warnings,
        // Yüksek risk (§ 4.7, AS1-5): Onayla'dan sonra ödemenin tutarı yeniden yazılır
        confirmAmounts: [{ label: "Ödemenin tutarı", amount: input.tutar }],
      },
      args: { cardId: card.id, amount: input.tutar, date: input.tarih, method: input.odemeSekli, mode: input.dagitim === "otomatik" ? "auto" : "none", note },
      before: {},
      branch: null,
    };
  },
  stale: async () => null,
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
    const rows = await db().select().from(s.ingredients).where(eq(s.ingredients.active, true));
    const ing = pickByName(rows, input.hammadde, (r) => r.name, "Hammadde", "Adını ara ile bulun.", { field: "hammadde", text: "Hangi hammadde?" });
    if (ing.priceSource === "water") throw new ToolInputError("Su ve buz maliyetsiz sayılır; fiyatı yazılmaz (Hammaddeler'de fiyat kaynağı Fatura / elle yapılırsa yazılır).");
    if (Math.abs(ing.packagePrice - input.paketFiyati) < 0.0001) throw NO_CHANGE(`${cleanName(ing.name)} paket fiyatı zaten ${tl(ing.packagePrice, 2)}`);
    const clear = input.tahminiKalksin ?? true;
    const used = (await activeProductsUsing(db(), [ing.id])).get(ing.id) ?? [];
    const unit = (p: number) => `${tlUnit(p / ing.packageSize)} / ${ing.unit}`;
    const lines: OpCardLine[] = [
      { label: "Paket fiyatı", from: tl(ing.packagePrice, 2), to: tl(input.paketFiyati, 2) },
      { label: "Paket", to: ing.packageDesc ? cleanName(ing.packageDesc, 80) : `${num(ing.packageSize, 3)} ${ing.unit}` },
      { label: "Birim fiyat", from: unit(ing.packagePrice), to: unit(input.paketFiyati) },
    ];
    if (ing.isEstimate) lines.push({ label: "Tahmini", from: "Evet", to: yesNo(!clear) });
    lines.push({ label: "Etkilenen ürünler", to: used.length ? `${used.length} aktif ürün: ${used.slice(0, 5).map((p) => cleanName(productLabel(p), 30)).join(", ")}${used.length > 5 ? "…" : ""}` : "Aktif ürün yok" });
    const warnings = ["Ürün maliyetleri, marjlar ve zam uyarıları yeni fiyatla hesaplanır; fiyat geçmişine yazılır."];
    const change = ing.packagePrice > 0 ? (input.paketFiyati - ing.packagePrice) / ing.packagePrice : null;
    if (change !== null && Math.abs(change) > 0.4) warnings.unshift(`Fiyat ${pct(change)} değişiyor: paket boyunu ve fiyatın paketin tamamı için olduğunu kontrol edin.`);
    return {
      card: {
        title: `${cleanName(ing.name)} paket fiyatı ${tl(input.paketFiyati, 2)} olacak`,
        subject: cleanName(ing.name),
        branch: "İşletme geneli",
        day: dayText(today(ctx)),
        lines,
        effects: ["maliyet"],
        money: [{ label: "Paket fiyatı", delta: input.paketFiyati - ing.packagePrice }],
        undo: "Sonuç kartındaki Geri al eski fiyatı geri yazar (fiyat geçmişinde iki satır kalır).",
        undoable: true,
        warnings,
      },
      args: { ingredientId: ing.id, price: input.paketFiyati, clearEstimate: clear },
      before: { packagePrice: ing.packagePrice, isEstimate: ing.isEstimate },
      branch: null,
    };
  },
  async stale(args, before) {
    const now = await ingredientPrice(args.ingredientId);
    if (!now) return "Hammadde bulunamadı.";
    return Math.abs(now.packagePrice - before.packagePrice) < 0.0001 ? null : `Paket fiyatı bu arada değişti (şimdi ${tl(now.packagePrice, 2)}).`;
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
    const rows = await db()
      .select({ id: s.products.id, name: s.products.name, size: s.products.size, price: s.products.price, siteMenuId: s.products.siteMenuId, siteMenuSlot: s.products.siteMenuSlot })
      .from(s.products)
      .where(eq(s.products.active, true));
    const p = pickProduct(rows, input.urun, input.boy, "Adını ara ile bulun.");
    if (Math.abs(p.price - input.yeniFiyat) < 0.005) throw NO_CHANGE(`${cleanName(productLabel(p))} fiyatı zaten ${tl(p.price, 2)}`);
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
    const money: OpMoney[] = [{ label: "Satış fiyatı (adet başına)", delta: input.yeniFiyat - p.price }];
    if (calc?.cost) {
      money.push({ label: "Net kâr (adet başına, KDV ve komisyon sonrası)", delta: priceEconomics(input.yeniFiyat, calc.cost, st).unitProfit - priceEconomics(p.price, calc.cost, st).unitProfit });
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
      { label: "Satış fiyatı", from: tl(p.price, 2), to: `${tl(input.yeniFiyat, 2)}${change !== null ? ` (${change >= 0 ? "+" : ""}${pct(change)})` : ""}` },
      { label: "Birim maliyet", to: calc?.cost ? tl(calc.cost, 2) : "Reçete yok" },
      { label: "Marj", from: marginAt(p.price) === null ? "–" : pct(marginAt(p.price)), to: marginAt(input.yeniFiyat) === null ? "–" : pct(marginAt(input.yeniFiyat)) },
      { label: "Site menüsü", to: linked ? "Bağlı: fiyat önce laffogato.net'te değişir" : "Bağlı değil" },
    ];
    const warnings = linked
      ? [
          "Önce siteye yazılır; site kabul etmezse hiçbir şey değişmez.",
          "AsilPOS fiyatı siteden alır (en geç 15 dakika). Eski kasa kullanan kasada fiyatı elle değiştirin: Fiyatlar › Kasaya işle listesine düşer.",
        ]
      : asilposTill
        ? [
            modposTill
              ? "Sitede değişmez. Eski kasa kullanan kasada elle değiştirin; AsilPOS ürünü siteden alıyorsa fiyat AsilPOS'ta da değişmez: Ürünler › Site menüsü'nde bağlayın ya da fiyatı sitede değiştirin; AsilPOS'ta yerel ürünse orada elle değiştirin. Her kasanın Kasaya işle listesine düşer."
              : "Sitede değişmez. AsilPOS ürünü siteden alıyorsa fiyat AsilPOS'ta da değişmez: Ürünler › Site menüsü'nde bağlayın ya da fiyatı sitede değiştirin; AsilPOS'ta yerel ürünse orada elle değiştirin. Fiyatlar › Kasaya işle listesine düşer.",
          ]
        : ["Sitede değişmez. Kasada elle değiştirilecek: Fiyatlar › Kasaya işle listesine düşer."];
    if (change !== null && Math.abs(change) > 0.3) warnings.unshift(`Fiyat ${pct(change)} değişiyor: tutarı kontrol edin.`);
    // Şube fiyatı: kart tabanı (sitenin kalemi, products.price) değiştirir. Kendi fiyatı olan şubede fiyat değişmez; kart
    // bunu satır satır söyler, açık ekranın şubesi kendi fiyatlıysa en başta uyarır. Şubenin fiyatı asistanla değişmez
    // (Fiyatlar › Şube fiyatı; rehber "sube-fiyati")
    const facts = linked ? await branchPriceFacts(p.siteMenuId, p.siteMenuSlot, ctx) : [];
    const own = facts.filter((f) => f.facts.own);
    for (const f of own) {
      lines.push({ label: locativeTR(f.branch.name), from: tl(f.facts.priceMinor / 100, 2), to: `${tl(f.facts.priceMinor / 100, 2)} (şube fiyatı, değişmez)` });
    }
    for (const f of facts) {
      const next = f.facts.planned[0];
      if (!next) continue;
      warnings.push(
        next.priceMinor === null
          ? `${locativeTR(f.branch.name)} ${effectiveFromText(next.effectiveFrom)} taban fiyat planlı: o andan sonra bu değişiklik ${locativeTR(f.branch.name)} da geçerli olur.`
          : `${locativeTR(f.branch.name)} ${effectiveFromText(next.effectiveFrom)} ${tl(next.priceMinor / 100, 2)} planlı (şube fiyatı): bu değişiklik ${locativeTR(f.branch.name)} o fiyatı değiştirmez.`,
      );
    }
    const shown = own.find((f) => f.branch.id === ctx.scope);
    if (shown) {
      warnings.unshift(
        `Açık ekranda ${shown.branch.name} seçili ve ${genitive(shown.branch.name)} kendi fiyatı var (${tl(shown.facts.priceMinor / 100, 2)}): bu kart ${locativeTR(shown.branch.name)} fiyatı değiştirmez, tabanı değiştirir. ${genitive(shown.branch.name)} fiyatı Fiyatlar › Şube fiyatı'ndan değişir.`,
      );
    } else if (own.length) {
      warnings.push(`${own.map((f) => f.branch.name).join(", ")} kendi fiyatıyla kalır; bu kart yalnız tabanı değiştirir.`);
    }
    return {
      card: {
        title: `${cleanName(productLabel(p))} fiyatı ${tl(input.yeniFiyat, 2)} olacak`,
        subject: cleanName(productLabel(p)),
        branch: own.length ? `Taban fiyat (${own.map((f) => f.branch.name).join(", ")} hariç: kendi fiyatı var)` : "Bütün şubeler (menü ortak)",
        day: dayText(today(ctx)),
        lines,
        effects: linked ? ["site", "asilpos", "modpos"] : [...(asilposTill ? (["asilpos"] as const) : []), ...(modposTill ? (["modpos"] as const) : [])],
        money,
        undo: "Sonuç kartındaki Geri al eski fiyatı geri yazar (fiyat bu arada başka yerde değişmediyse).",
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
  async stale(args, before) {
    const now = await productPrice(args.productId);
    if (now === null) return "Ürün bulunamadı.";
    return Math.abs(now - before.price) < 0.005 ? null : `Ürünün fiyatı bu arada değişti (şimdi ${tl(now, 2)}).`;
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
export const PARA_TANINMIYOR = "Bu şubenin para birimi panelde tanınmıyor; tutar gösterilemediği için kart açılmaz.";

function kartParasi(para: ParaBicimi, tutar: number): void {
  if (!para.bilinen) throw new ToolInputError(PARA_TANINMIYOR);
  if (kesirAsar(tutar, para)) throw new ToolInputError(KESIRSIZ_TUTAR);
}

/** Para etkisi satırının birimi: yalnız ana para birimi olmayan şubede yazılır (Türkiye kartının satırı değişmez) */
const paraBirimiAlani = (para: ParaBicimi): Pick<OpMoney, "birim"> => (yabanciParada(para.birim) ? { birim: para.kod } : {});

// ---------------------------------------------------------------- Kasadan çıkan

const DOC_LABEL = { fis: "Fiş", e_arsiv: "e-Arşiv", fatura: "Fatura", yok: "Belgesiz" } as const;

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
  const r = await chatReceipt(ctx.userId, photoId, sube, ctx.now);
  const args: ReceiptArgs = { photoId, ownerId: ctx.userId, receiptDate: r.facts.receiptDate, receiptNo: r.facts.receiptNo, vat: r.facts.vat };
  const line: OpCardLine = { label: "Fiş fotoğrafı", to: r.facts.receiptDate ? `Ekli (fişin tarihi ${dateTR(r.facts.receiptDate)})` : "Ekli" };
  const expenseDay = card.toExpenses && card.day ? expenseDateFor(card.day, r.facts.receiptDate) : null;
  return { args, line, docType: r.facts.docType, expenseDay, parasut: r.parasut, warnings: receiptCardWarnings(r.facts, { amount: card.amount, day: card.day, expenseDay }, r.para) };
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

const pickCategory = (rows: Awaited<ReturnType<typeof activeCategories>>, name: string) =>
  pickByName(rows, name, (c) => c.name, "Gider kategorisi", "Kategoriler Aylık harcamalar › Kategoriler'de.", { field: "kategori", text: "Hangi gider kategorisi?" });

const cashOutAdd: OpPreview<"kasadan_cikan_ekle", z.output<typeof cashOutArgs>, z.output<typeof emptyBefore>> = {
  args: cashOutArgs,
  before: emptyBefore,
  async preview(input, ctx) {
    const b = physicalBranch(input.sube, ctx.scope, ctx.branches, "islem:kasadan_cikan_ekle");
    // Kaydın şubesinin para birimi (PN10): yazım da şubeninkiyle (saveCashOut › kayitParasi)
    const para = subeParasi(b);
    kartParasi(para, input.tutar);
    const date = businessDate(ctx.now);
    if (await reportEntered(date, b.id)) {
      throw new ToolInputError(
        `${b.name} kasasının ${dayText(date)} raporu girilmiş; asistan raporu girilmiş güne yazmaz. Kullanıcı Kasa › gün › Kasadan çıkanlar'dan ekler: /panel/kasa?gun=${date}`,
      );
    }
    const teslim = input.tur === "teslim";
    if (teslim && input.harcamalaraYaz) throw new ToolInputError("Teslim (birine verilen para) Aylık harcamalar'a yazılmaz; harcamalaraYaz false olmalı.");
    if (teslim && input.fisFotografi) throw new ToolInputError("Fiş fotoğrafı yalnız alışverişe (tür harcama) eklenir; teslimde fiş olmaz.");
    const receipt = await receiptPart(input.fisFotografi, ctx, b, { amount: input.tutar, day: date, toExpenses: input.harcamalaraYaz });
    // Aylık harcamalar'daki giderin günü yazımınkiyle aynı kural (cash-outs/write.ts): fiş kasanın gününden en çok 3 gün
    // önceyse fişin günü. Kartın gider satırı o günün ayını söyler (2 Ocak'ta 31 Aralık fişi Aralık'ın gideridir)
    const expenseDay = receipt?.expenseDay ?? date;
    const pastMonth = input.harcamalaraYaz && monthOf(expenseDay) < monthOf(date) ? [`Gider geçmiş aya (${monthLabel(monthOf(expenseDay))}) yazılır: o ayın kârı değişir.`] : [];
    // Fotoğraflı satırın belgesi okunandan (belgesiz denmişse fiş): kasa formu da fişli satırı "Belgesiz" yazmaz
    const docType = receipt ? (input.belge === "yok" ? (receipt.docType ?? "fis") : input.belge) : input.belge;
    if (input.harcamalaraYaz && !input.kategori) {
      const names = (await activeCategories()).map((c) => c.name).sort((x, y) => x.localeCompare(y, "tr"));
      throw new QuestionError("Aylık harcamalar'a yazılacaksa gider kategorisi gerekli; kullanıcıya sor.", question("kategori", "Hangi gider kategorisi?", names.map((n) => option(n))));
    }
    const cat = !teslim && input.kategori ? pickCategory(await activeCategories(), input.kategori) : null;
    // Şubenin bu günü AsilPOS'taysa kasadan çıkan AsilPOS'ta girilir (docs/ASILPOS.md, KASA-RAPORU.md): panelden eklenen
    // satır AsilPOS'un nakit sayımına girmez; aynı tür ve tutarda AsilPOS hareketi gün sonunda bu satırı sahiplenir
    const asilposDay = isAsilposDay(date, await loadBranchSwitchDay(b.id, db()));
    const warnings = asilposDay
      ? [
          `${b.name} bu gün AsilPOS'ta: kasadan çıkanı AsilPOS'ta (Kasa › Harcama / Teslim) girin. Aynı tür ve tutarda AsilPOS girişi gün sonunda bu satırı sahiplenir; AsilPOS'a girilmezse AsilPOS'un kasa sayımı eksik çıkar, tutarı farklıysa panelde ayrı bir satır olarak kalır.`,
          "Akşam kasa raporunun “Gün içinde kasadan çıkan” toplamına girer.",
        ]
      : ["Akşam kasa raporunun “Gün içinde kasadan çıkan” toplamına girer; AsilPOS'a gitmez."];
    const lines: OpCardLine[] = [
      { label: "Kasa", to: b.name },
      { label: "Gün", to: dayText(date) },
      { label: "Tür", to: teslim ? "Teslim (birine verilen para)" : "Alışveriş" },
      { label: "Tutar", to: para.tl(input.tutar, 2) },
    ];
    const store = plainText(input.yer);
    const description = plainText(input.aciklama);
    if (store) lines.push({ label: teslim ? "Kime" : "Yer", to: store });
    if (description) lines.push({ label: "Ne alındı", to: description });
    lines.push({ label: "Belge", to: DOC_LABEL[docType] });
    if (receipt) lines.push(receipt.line);
    if (cat) lines.push({ label: "Kategori", to: cleanName(cat.name) });
    lines.push({ label: "Aylık harcamalar'a", to: yesNo(input.harcamalaraYaz) });
    if (input.harcamalaraYaz && expenseDay !== date) lines.push({ label: "Giderin günü", to: `${dayText(expenseDay)} (fişin günü)` });
    return {
      card: {
        title: `${b.name} kasasından ${para.tl(input.tutar, 2)} çıkış eklenecek`,
        subject: cleanName(store ?? description ?? (teslim ? "Teslim" : "Alışveriş"), 60),
        branch: b.name,
        day: dayText(date),
        lines,
        effects: input.harcamalaraYaz ? ["kasa", "gelirGider"] : ["kasa"],
        money: [
          { label: `${b.name} kasasındaki nakit`, delta: -input.tutar, month: monthOf(date), ...paraBirimiAlani(para) },
          ...(input.harcamalaraYaz ? [{ label: `${monthLabel(monthOf(expenseDay))} gideri`, delta: input.tutar, month: monthOf(expenseDay), ...paraBirimiAlani(para) }] : []),
        ],
        undo: "Asistan geri almaz (silmek gerekir): Kasa › Kasadan çıkanlar › satır › Sil (bildirimde 15 dk Geri al).",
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
        receipt: receipt?.args ?? null,
      },
      before: {},
      branch: b.id,
    };
  },
  async stale(args) {
    if (businessDate(new Date()) !== args.date) return "İş günü değişti (05:00); kartı yeniden isteyin.";
    if (await reportEntered(args.date, args.branchId)) return "Bu arada günün kasa raporu girildi; satırı Kasa ekranından ekleyin.";
    return args.receipt ? chatReceiptStale(args.receipt.ownerId, args.receipt.photoId) : null;
  },
};

// ---------------------------------------------------------------- Harcama (gider)

const PAY_LABEL = { nakit: "Nakit", kart: "Kart", havale: "Havale / EFT", diger: "Diğer" } as const;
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
    if (input.tarih > latestDay(ctx)) throw new ToolInputError("Harcamanın günü ileri bir tarih olamaz.");
    const eb = expenseBranch(input.sube, ctx.scope, ctx.branches, "islem:harcama_ekle");
    // Kaydın şubesinin para birimi (PN10; işletme geneli kayıt ana para biriminde): yazım da (saveExpenseEntry › ayniParaKaydi)
    const para = eb.branchId ? subeninParasi(ctx.branches, eb.branchId) : ANA_PARA_BICIMI;
    kartParasi(para, input.tutar);
    const cat = pickCategory(await activeCategories(), input.kategori);
    const lines: OpCardLine[] = [
      { label: "Kategori", to: cleanName(cat.name) },
      { label: "Tutar", to: para.tl(input.tutar, 2) },
      { label: "Gün", to: dayText(input.tarih) },
      { label: "Ödeme şekli", to: input.odemeSekli ? PAY_LABEL[input.odemeSekli] : "Belirtilmedi" },
      { label: "Şube", to: eb.label },
    ];
    const description = plainText(input.aciklama);
    if (description) lines.push({ label: "Açıklama", to: description });
    const receipt = await receiptPart(input.fisFotografi, ctx, eb.branchId ? (ctx.branches.find((x) => x.id === eb.branchId) ?? null) : null, { amount: input.tutar, day: input.tarih });
    if (receipt) {
      lines.push(receipt.line);
      if (receipt.args.vat !== null) lines.push({ label: "KDV (fişten)", to: para.tl(receipt.args.vat, 2) });
    }
    const pastMonth = input.tarih.slice(0, 7) < today(ctx).slice(0, 7) ? ["Geçmiş ayın giderine yazılır: o ayın kârı değişir."] : [];
    // Fatura ve e-Arşiv Paraşüt'ten de gelir: Aylık harcamalar'a ikinci kez yazılmasın (kasanın fiş formuyla aynı uyarı).
    // Paraşüt'ün olmadığı şubenin kaydında (şubenin profilinden; receipt.ts fisOkumaKapsami) uyarı yok: fatura başka yerden gelmez
    const invoice = receipt?.parasut && (receipt.docType === "fatura" || receipt.docType === "e_arsiv") ? ["Bu bir fatura: Paraşüt'e de gelecekse Aylık harcamalar'a ikinci kez yazılmasın; öyleyse Vazgeç deyin."] : [];
    return {
      card: {
        title: `${cleanName(cat.name)} gideri eklenecek: ${para.tl(input.tutar, 2)}`,
        subject: cleanName(cat.name),
        branch: eb.label,
        day: dayText(input.tarih),
        lines,
        effects: ["gelirGider"],
        money: [{ label: `${monthLabel(monthOf(input.tarih))} gideri (${eb.label})`, delta: input.tutar, month: monthOf(input.tarih), ...paraBirimiAlani(para) }],
        undo: "Asistan geri almaz (silmek gerekir): Aylık harcamalar › kayıt › Sil (bildirimde Geri al).",
        undoable: false,
        warnings: [...invoice, ...(receipt?.warnings ?? []), ...pastMonth],
        ...(receipt ? { photoId: receipt.args.photoId } : {}),
      },
      args: { categoryId: cat.id, date: input.tarih, amount: input.tutar, paymentMethod: input.odemeSekli ?? null, description, branchId: eb.branchId, receipt: receipt?.args ?? null },
      before: {},
      branch: eb.scope,
    };
  },
  async stale(args) {
    const [c] = await db().select({ active: s.expenseCategories.active }).from(s.expenseCategories).where(eq(s.expenseCategories.id, args.categoryId)).limit(1);
    if (!c?.active) return "Kategori bu arada pasife alındı ya da silindi.";
    return args.receipt ? chatReceiptStale(args.receipt.ownerId, args.receipt.photoId) : null;
  },
};

// ---------------------------------------------------------------- Zayi / ikram

const wasteArgs = z.object({
  date: z.string(),
  kind: z.enum(["zayi", "ikram"]),
  productId: z.number().int().positive().nullable(),
  ingredientId: z.number().int().positive().nullable(),
  qty: z.number().positive().max(10_000),
  reason: z.string().max(60).nullable(),
});

const wasteAdd: OpPreview<"zayi_ikram_ekle", z.output<typeof wasteArgs>, z.output<typeof emptyBefore>> = {
  args: wasteArgs,
  before: emptyBefore,
  async preview(input, ctx) {
    const b = physicalBranch(input.sube, ctx.scope, ctx.branches, "islem:zayi_ikram_ekle");
    const date = input.tarih ?? businessDate(ctx.now);
    if (date > businessDate(ctx.now)) throw new ToolInputError("İleri bir güne zayi ya da ikram girilemez.");
    let target: { productId: number | null; ingredientId: number | null; name: string; unit: string };
    if (input.urun) {
      const rows = await db().select({ id: s.products.id, name: s.products.name, size: s.products.size }).from(s.products).where(eq(s.products.active, true));
      const p = pickProduct(rows, input.urun, input.boy, "Adını ara ile bulun.");
      if (!Number.isInteger(input.miktar)) throw new ToolInputError("Ürün adetle girilir (ör. 2).");
      target = { productId: p.id, ingredientId: null, name: productLabel(p), unit: "adet" };
    } else {
      const rows = await db()
        .select({ id: s.ingredients.id, name: s.ingredients.name, unit: s.ingredients.unit, countUnit: s.ingredients.countUnit })
        .from(s.ingredients)
        .where(eq(s.ingredients.active, true));
      const i = pickByName(rows, input.hammadde!, (r) => r.name, "Hammadde", "Adını ara ile bulun.", { field: "hammadde", text: "Hangi hammadde?" });
      target = { productId: null, ingredientId: i.id, name: i.name, unit: i.countUnit ?? i.unit };
    }
    const kindLabel = input.tur === "zayi" ? "Zayi" : "İkram";
    const lines: OpCardLine[] = [
      { label: "Şube", to: b.name },
      { label: "Gün", to: dayText(date) },
      { label: "Tür", to: kindLabel },
      { label: target.productId ? "Ürün" : "Hammadde", to: cleanName(target.name) },
      { label: "Miktar", to: `${num(input.miktar, 3)} ${target.unit}` },
    ];
    const reason = plainText(input.neden);
    if (reason) lines.push({ label: "Neden", to: reason });
    return {
      card: {
        title: `${kindLabel} kaydı girilecek: ${cleanName(target.name)} ${num(input.miktar, 3)} ${target.unit}`,
        subject: cleanName(target.name),
        branch: b.name,
        day: dayText(date),
        lines,
        effects: ["stok"],
        undo: "Asistan geri almaz (silmek gerekir): Zayi › kayıt › Sil.",
        undoable: false,
        warnings: target.ingredientId ? [`Miktar hammaddenin sayım biriminde (${target.unit}); kontrol edin.`] : [],
      },
      args: { date, kind: input.tur, productId: target.productId, ingredientId: target.ingredientId, qty: input.miktar, reason },
      before: {},
      branch: b.id,
    };
  },
  stale: async () => null,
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
 * deftere girdiyse formun satır uyarısı da (`invoiceLineDays`, ST1-4c (6); engel değil)
 */
const stockEntryAdd: OpPreview<"mal_girisi_ekle", z.output<typeof stockEntryArgs>, z.output<typeof emptyBefore>> = {
  args: stockEntryArgs,
  before: emptyBefore,
  async preview(input, ctx) {
    const b = physicalBranch(input.sube, ctx.scope, ctx.branches, "islem:mal_girisi_ekle");
    const date = input.tarih ?? businessDate(ctx.now);
    // Gün kuralı eylemle aynı işlevden (ileri gün, 62 günden eski); kart yalnız yöneticiye açıldığı için yöneticinin kuralı
    const dayIssue = entryDayIssue(date, businessDate(ctx.now));
    if (dayIssue) throw new ToolInputError(`${sentence(dayIssue)} Kart açılmadı.`);
    const rows = await db()
      .select({ id: s.ingredients.id, name: s.ingredients.name, unit: s.ingredients.unit, countUnit: s.ingredients.countUnit })
      .from(s.ingredients)
      .where(eq(s.ingredients.active, true));
    const ing = pickByName(rows, input.hammadde, (r) => r.name, "Malzeme", "Adını ara ile bulun.", { field: "hammadde", text: "Hangi malzeme?" });
    const units = entryUnits(ing);
    const unit = input.birim ? units.find((u) => foldName(u.unit) === foldName(input.birim!)) : units[0];
    if (!unit) {
      throw new QuestionError(
        `${cleanName(ing.name)} şu birimlerle girilir: ${units.map((u) => u.unit).join(", ")}. Kullanıcıya hangisi olduğunu sor.`,
        question("birim", `${cleanName(ing.name)}: hangi birimle?`, units.map((u) => option(u.unit))),
      );
    }
    // Dönem: mühürlü dönem ve açık dönemin başından önce (yazım çekirdeğinin kendi ön denetimi, salt okur)
    const period = await periodsIssue(db(), date, [{ id: b.id }]);
    if (period) throw new ToolInputError(`${sentence(period.message)} Kart açılmadı.`);
    const invoiced = await entryInvoiceWarning(db(), b.id, ctx.now);
    // Panelin formuyla aynı pencere (yöneticinin yazabildiği 62 gün, bugüne dek); üst sınır kartın günü: o güne dek kabul edilen
    // fatura o gün ya da önce girer
    const sameDay = (await invoiceLineDays(db(), b.id, addDays(businessDate(ctx.now), -STOCK_ENTRY_BACK_DAYS), date)).includes(invoiceLineKey(date, ing.id));
    const supplier = plainText(input.tedarikci);
    const qtyText = `${num(input.miktar, 3)} ${unit.unit}`;
    const lines: OpCardLine[] = [
      { label: "Şube", to: b.name },
      { label: "Gün", to: dayText(date) },
      { label: "Malzeme", to: cleanName(ing.name) },
      { label: "Miktar", to: qtyText },
      ...(supplier ? [{ label: "Tedarikçi", to: supplier }] : []),
      { label: "Tutar", to: "Girilmez: son alış fiyatıyla değerlenir" },
    ];
    return {
      card: {
        title: `Mal girişi yazılacak: ${cleanName(ing.name)} ${qtyText}`,
        subject: cleanName(ing.name),
        branch: b.name,
        day: dayText(date),
        lines,
        effects: ["stok"],
        undo: "Asistan geri almaz: Stok sayımı › Mal girişi › Son kayıtlar › kayıt › İptal (yalnız yönetici, nedenle).",
        undoable: false,
        warnings: [
          ...(invoiced ? [`${b.name} şubesinin faturaları panele geliyor: faturası gelen malı yazmayın, fatura stoğa zaten girer, iki kez sayılır. Bu kart faturasız mal için.`] : []),
          ...(sameDay ? [SAME_DAY_INVOICE_WARNING] : []),
          `Miktar ${unit.unit} biriminde; kontrol edin.`,
        ],
      },
      args: { branchId: b.id, date, ingredientId: ing.id, qty: input.miktar, unit: unit.unit, factor: unit.factor, supplier },
      before: {},
      branch: b.id,
    };
  },
  stale: async () => null,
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

/** Vardiyaya yazılabilen kişiler ve aynı adlı ikisini ayıran bilgi: hesabı ve o haftaki günleri (ücret ve e-posta yazılmaz) */
function peopleOf(week: Pick<ShiftWeek, "rows" | "others">): { ref: string; name: string; hint: string }[] {
  const planned = (cells: readonly (ShiftCell | null)[]) => {
    const days = DAY_SHORT.filter((_, i) => cells[i]);
    return days.length ? `o hafta ${days.join(", ")} yazılı` : "o hafta boş";
  };
  return [
    ...week.rows.map((r) => ({ ref: r.ref, name: r.name, hint: `${r.userId === null ? "hesabı yok" : "hesabı var"}, ${planned(r.cells)}` })),
    ...week.others.map((o) => ({ ref: userRef(o.id), name: o.name, hint: "hesabı var, o hafta boş" })),
  ];
}

const pickPerson = (people: readonly { ref: string; name: string; hint: string }[], name: string) =>
  pickByName(people, name, (p) => p.name, "Kişi", "Kişinin adını Vardiya ekranındaki gibi yazın.", { field: "kisi", text: `“${cleanName(name, 40)}” kim?`, detail: (p) => p.hint });

const shiftCells: OpPreview<"vardiya_hucre_yaz", z.output<typeof shiftArgs>, z.output<typeof shiftBefore>> = {
  args: shiftArgs,
  before: shiftBefore,
  async preview(input, ctx) {
    askWeek(ctx, input.gunler.map((g) => g.gun), true, [input.kisi]);
    const b = physicalBranch(input.sube, ctx.scope, ctx.branches, "islem:vardiya_hucre_yaz");
    const monday = weekStart(input.gunler[0].gun);
    if (input.gunler.some((g) => weekStart(g.gun) !== monday)) throw new ToolInputError("Günler aynı haftada olmalı (Pazartesi–Pazar); başka haftayı ayrı kartla iste.");
    if (new Set(input.gunler.map((g) => g.gun)).size !== input.gunler.length) throw new ToolInputError("Aynı gün iki kez verildi.");
    const [week, presets] = await Promise.all([loadShiftWeek(db(), { id: b.id, name: b.name }, monday, { roster: true }), loadShiftPresets(b.id, db())]);
    const person = pickPerson(peopleOf(week), input.kisi);
    const days = weekDays(monday);
    const old = await personCells(b.id, monday, person.ref);
    // Bugünkü ekran hesabı: hücre kayıtta yoksa planlanmamış; kişi ızgarada satırı olmayan bir hesapsa da öyle
    const next = [...old];
    const changes: { date: string; text: string }[] = [];
    for (const g of input.gunler) {
      const i = days.indexOf(g.gun);
      const parsed = parseShiftCell(expandShiftAbbr(presets, g.metin));
      if (!parsed.ok) throw new ToolInputError(`${dayLong(g.gun, i)}: ${parsed.error}`);
      next[i] = parsed.cell;
      changes.push({ date: g.gun, text: formatShiftCell(parsed.cell) });
    }
    const changed = days.flatMap((d, i) => (formatShiftCell(old[i]) !== formatShiftCell(next[i]) || old[i]?.kind !== next[i]?.kind ? [i] : []));
    if (!changed.length) throw NO_CHANGE(`${cleanName(person.name)} için bu günler zaten böyle`);
    const closed = await closedMonthRefusal(changed.map((i) => days[i]));
    if (closed) throw new ToolInputError(`${closed} Kart açılmadı.`);
    // Müdürün kartında ücret farkı yok (AS1-6; NO_WAGES)
    const { money, note } = ctx.role === "manager" ? NO_WAGES : await partTimeMoney(b, monday, [{ ref: person.ref, name: person.name, old, next }]);
    const lines: OpCardLine[] = changed.map((i) => ({
      label: dayLong(days[i], i),
      from: formatShiftCell(old[i]) || "Planlanmadı",
      to: next[i] ? formatShiftCell(next[i]) : "Boşaltılacak",
      danger: next[i] === null,
    }));
    lines.push({ label: "Haftalık toplam", from: hoursLabel(rowMinutes({ cells: old })), to: hoursLabel(rowMinutes({ cells: next })) });
    const warnings = ["Personel planı Vardiya ekranında görür; PDF kayıttan çizilir. Vardiyası değişen kişiye Vardiya ekranındaki kayıttaki gibi bildirim gider."];
    if (note) warnings.push(note);
    if (changed.some((i) => next[i] === null)) warnings.unshift("Kırmızı günler plandan çıkar (hücre boşaltılır).");
    return {
      card: {
        title: `${cleanName(person.name)} için vardiya ayarlanacak (${b.name}, ${weekLabel(monday)})`,
        subject: cleanName(person.name),
        branch: b.name,
        day: weekLabel(monday),
        lines,
        effects: ["personel"],
        undo: "Sonuç kartındaki Geri al eski hücreleri geri yazar (bu arada değişmediyse).",
        undoable: true,
        warnings,
        money,
      },
      args: { branchId: b.id, monday, ref: person.ref, name: person.name.slice(0, 80), changes: changes.filter((c) => changed.includes(days.indexOf(c.date))) },
      before: { cells: old.map(formatShiftCell) },
      branch: b.id,
    };
  },
  async stale(args, before) {
    const now = (await personCells(args.branchId, args.monday, args.ref)).map(formatShiftCell);
    if (!now.every((c, i) => c === before.cells[i])) return "Bu kişinin o haftaki vardiyası bu arada değişti; Vardiya ekranında bakın.";
    return closedMonthRefusal(args.changes.map((c) => c.date));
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

const BATCH_UNDO = "Sonuç kartındaki tek Geri al bütün hücreleri eski hâline yazar (bu arada değişmediyse).";

/** Onayda: kartın gördüğü hafta hâlâ aynı mı, kapalı aya düşen gün var mı */
async function batchStale(args: BatchArgs, before: BatchBefore): Promise<string | null> {
  const now = await weekTexts(args.branchId, args.monday);
  const moved = before.rows.filter((r) => now(r.ref).some((c, i) => c !== r.cells[i]));
  if (moved.length) return `Vardiya bu arada değişti (${moved.length} kişi); Vardiya ekranında bakın.`;
  if (before.gun) {
    const i = weekDays(args.monday).indexOf(before.gun.date);
    const dolu = [...(await weekCellsByRef(args.branchId, args.monday))].flatMap(([ref, row]) => (row.cells[i] ? [ref] : [])).sort();
    if (dolu.join("|") !== [...before.gun.refs].sort().join("|")) return "O güne bu arada başka vardiya yazıldı ya da silindi; Vardiya ekranında bakın.";
  }
  const seen = new Map(before.rows.map((r) => [r.ref, r.cells]));
  return closedMonthRefusal([...new Set(args.rows.flatMap((r) => changedDates(args.monday, seen.get(r.ref) ?? [], r.cells)))]);
}

/** Şubenin vardiyaya yazılabilen kişileri: haftanın satırları ve "Kişi ekle" önerileri (ekranın listesi) */
async function shiftPeople(b: { id: string; name: string }, monday: string) {
  return peopleOf(await loadShiftWeek(db(), { id: b.id, name: b.name }, monday, { roster: true }));
}

const shiftWeekWrite: OpPreview<"vardiya_hafta_yaz", BatchArgs, BatchBefore> = {
  args: batchArgs,
  before: batchBefore,
  async preview(input, ctx) {
    const all = input.kisiler.flatMap((k) => k.gunler.map((g) => g.gun));
    askWeek(ctx, all, true, input.kisiler.map((k) => k.kisi));
    const b = physicalBranch(input.sube, ctx.scope, ctx.branches, "islem:vardiya_hafta_yaz");
    const monday = weekStart(all[0]);
    if (all.some((d) => weekStart(d) !== monday)) throw new ToolInputError("Bütün günler aynı haftada olmalı (Pazartesi–Pazar); başka haftayı ayrı kartla iste.");
    const [people, presets, fresh] = await Promise.all([shiftPeople(b, monday), loadShiftPresets(b.id, db()), weekCellsByRef(b.id, monday)]);
    const days = weekDays(monday);
    const targets: ShiftTarget[] = [];
    for (const k of input.kisiler) {
      const person = pickPerson(people, k.kisi);
      if (targets.some((t) => t.ref === person.ref)) throw new ToolInputError(`${cleanName(person.name)} iki kez verildi; günlerini tek kişide birleştir.`);
      if (new Set(k.gunler.map((g) => g.gun)).size !== k.gunler.length) throw new ToolInputError(`${cleanName(person.name)} için aynı gün iki kez verildi.`);
      const old = fresh.get(person.ref)?.cells ?? Array<ShiftCell | null>(7).fill(null);
      const next = [...old];
      for (const g of k.gunler) {
        const i = days.indexOf(g.gun);
        const parsed = parseShiftCell(expandShiftAbbr(presets, g.metin));
        if (!parsed.ok) throw new ToolInputError(`${cleanName(person.name)}, ${dayLong(g.gun, i)}: ${parsed.error}`);
        next[i] = parsed.cell;
      }
      targets.push({ ref: person.ref, name: fresh.get(person.ref)?.name ?? person.name, old, next });
    }
    const plan = await batchPlan(b, monday, targets, "Bu kişilerin bu günleri zaten böyle", ctx.now, undefined, ctx.role !== "manager");
    const n = plan.diff.changed.length;
    return {
      card: {
        title: `${n} kişinin vardiyası ayarlanacak (${b.name}, ${weekLabel(monday)})`,
        subject: `${n} kişi · ${plan.diff.cells} hücre`,
        branch: b.name,
        day: weekLabel(monday),
        lines: plan.diff.lines,
        effects: ["personel"],
        undo: BATCH_UNDO,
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
    const b = physicalBranch(input.sube, ctx.scope, ctx.branches, "islem:vardiya_hafta_kopyala");
    const from = weekStart(input.kaynakHafta);
    const monday = weekStart(input.hedefHafta);
    if (from === monday) throw new ToolInputError("Kaynak ve hedef aynı hafta; kopyalanacak bir şey yok.");
    const [source, target, people] = await Promise.all([weekCellsByRef(b.id, from), weekCellsByRef(b.id, monday), shiftPeople(b, monday)]);
    if (![...source.values()].some((r) => r.cells.some(Boolean))) throw new ToolInputError(`${weekLabel(from)} haftasının planı boş (${b.name}); kopyalanacak bir şey yok.`);
    // Hesabı artık bu şubede vardiyaya yazılamayan kişi (pasif, başka şubeye kilitli, vardiya rolü değil) kopyalanmaz: geçen
    // haftanın planı onu bugün çalışabilir kılmaz ("Kişi ekle" ve taslakla aynı kural, shiftCandidate)
    const ids = [...source.keys()].flatMap((r) => refUserId(r) ?? []);
    const accounts = ids.length ? await db().select({ id: s.users.id, role: s.users.role, branchId: s.users.branchId, active: s.users.active }).from(s.users).where(inArray(s.users.id, ids)) : [];
    const allowed = new Set(accounts.filter((u) => u.active && shiftCandidate(u, b.id)).map((u) => u.id));
    const current = new Map(people.map((p) => [p.ref, p.name]));
    const skipped: string[] = [];
    const targets: ShiftTarget[] = [];
    for (const [ref, row] of source) {
      if (!row.cells.some(Boolean)) continue;
      const uid = refUserId(ref);
      if (uid !== null && !allowed.has(uid)) {
        skipped.push(cleanName(row.name));
        continue;
      }
      const old = target.get(ref)?.cells ?? Array<ShiftCell | null>(7).fill(null);
      // Kalıcı izin (başında onaylayan yok): yalnız hedefte boş hücreye yazar, elle yazılmış hücre kalır
      const next = row.cells.map((c, i) => (ctx.standing ? (old[i] ?? c) : (c ?? (input.bosOlanlarBosaltilsin ? null : old[i]))));
      targets.push({ ref, name: uid !== null ? (current.get(ref) ?? row.name) : row.name, old, next });
    }
    const noChange = ctx.standing ? `${weekLabel(monday)} haftasında ${weekLabel(from)} planından doldurulacak boş hücre yok` : `${weekLabel(monday)} haftası zaten ${weekLabel(from)} gibi`;
    const plan = await batchPlan(b, monday, targets, noChange, ctx.now, "Bütün haftayı kopyalamak için Vardiya ekranındaki “Geçen haftayı kopyala”yı kullanın (yalnız boş hücrelere kopyalar) ya da vardiya_hafta_yaz ile kişi kişi isteyin.", ctx.role !== "manager");
    if (skipped.length) plan.warnings.unshift(`Kopyalanmayan (hesabı bu şubede vardiyaya yazılamıyor): ${skipped.slice(0, 5).join(", ")}${skipped.length > 5 ? ` ve ${skipped.length - 5} kişi daha` : ""}.`);
    if (ctx.standing) plan.warnings.push("Kalıcı izin yalnız hedefte boş olan hücrelere yazar: hedefte yazılmış hücre, kaynakta boş olan günler ve kaynakta olmayan kişiler olduğu gibi kalır.");
    else if (!input.bosOlanlarBosaltilsin) plan.warnings.push("Kaynakta boş olan günler hedefte olduğu gibi kalır; kaynakta olmayan kişilere dokunulmaz.");
    const n = plan.diff.changed.length;
    return {
      card: {
        title: `${weekLabel(from)} vardiyası ${weekLabel(monday)} haftasına kopyalanacak (${b.name})`,
        subject: `${n} kişi · ${plan.diff.cells} hücre`,
        branch: b.name,
        day: weekLabel(monday),
        lines: plan.diff.lines,
        effects: ["personel"],
        undo: BATCH_UNDO,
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
    askWeek(ctx, [input.gun], true, []);
    const b = physicalBranch(input.sube, ctx.scope, ctx.branches, "islem:vardiya_gun_bosalt");
    const monday = weekStart(input.gun);
    const i = weekDays(monday).indexOf(input.gun);
    const fresh = await weekCellsByRef(b.id, monday);
    const targets: ShiftTarget[] = [...fresh].flatMap(([ref, row]) => (row.cells[i] ? [{ ref, name: row.name, old: row.cells, next: row.cells.map((c, k) => (k === i ? null : c)) }] : []));
    const plan = await batchPlan(b, monday, targets, `${dayLong(input.gun, i)} planda kimse yok`, ctx.now, undefined, ctx.role !== "manager");
    const gun = { date: input.gun, refs: plan.diff.changed.map((t) => t.ref) };
    const n = plan.diff.changed.length;
    return {
      card: {
        title: `${dayLong(input.gun, i)} vardiyası boşaltılacak (${b.name}, ${n} kişi)`,
        subject: `${n} kişi`,
        branch: b.name,
        day: dayLong(input.gun, i),
        lines: plan.diff.lines,
        effects: ["personel"],
        undo: BATCH_UNDO,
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

const STAFF_KIND_LABEL = { full_time: "Tam zamanlı", part_time: "Part-time" } as const;
const zYm = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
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
const closedMonths = (months: readonly string[]) => closedMonthRefusal(months.map((m) => `${m}-01`));
/** Ücret satırı: kişiye bağlı, yalnız kartta (modele giden özette değeri yazılmaz) */
const payLine = (label: string, to: number, from?: number): OpCardLine => ({ label, ...(from === undefined ? {} : { from: tl(from, 2) }), to: tl(to, 2), personal: true });

/** Seçenekte kişiyi ayıran bilgi: şube, çalışma türü, başladığı ay (tutar yazılmaz) */
function staffHint(r: StaffRow, branches: readonly BranchRow[]): string {
  const b = branches.find((x) => x.id === r.branchId)?.name ?? "şubesiz";
  const kind = STAFF_KIND_LABEL[r.kind] ?? r.kind;
  const range = [r.startMonth ? `${monthLabel(r.startMonth)} başladı` : null, r.endMonth ? `son ay ${monthLabel(r.endMonth)}` : null].filter(Boolean).join(", ");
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
  const pool = scoped ? [physicalBranch(input.sube, ctx.scope, ctx.branches, cikti)] : all;
  const rows = (await staffOfBranches(pool.map((b) => b.id))).filter(keep);
  const row = pickByName(rows, input.kisi, (r) => r.name, "Kişi", hint, { field: "kisi", text: `“${cleanName(input.kisi, 40)}” kim?`, detail: (r) => staffHint(r, ctx.branches) });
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
const PAYROLL_UNKNOWN = "Bordro bu ayı hesaplamıyor (hesap dönemi başlamadan önceki ay): maliyet farkı kartta yok.";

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
    const b = physicalBranch(input.sube, ctx.scope, ctx.branches, "islem:personel_ise_giris");
    const name = plainText(input.kisi);
    if (!name || name.length < 2) throw new ToolInputError("Kişinin adı boş.");
    if (name.length > 80) throw new ToolInputError("Kişinin adı en çok 80 karakter olur.");
    const kind = input.tur === "part_time" ? "part_time" : "full_time";
    if (kind === "full_time" && input.gunlukUcret !== undefined) throw new ToolInputError("Tam zamanlıda günlük ücret verilmez; aylık net maaşı ver.");
    if (kind === "part_time" && input.netMaas !== undefined) throw new ToolInputError("Part-time'da net maaş verilmez; günlük ücreti ver.");
    if (kind === "full_time" && input.netMaas === undefined) {
      throw new QuestionError(`${name} için aylık net maaş söylenmedi. Kullanıcıya sor; tutarı kendin yazma.`, question("netMaas", `${name}: aylık net maaş kaç ₺?`, []));
    }
    if (kind === "part_time" && input.gunlukUcret === undefined) {
      throw new QuestionError(`${name} için günlük ücret söylenmedi. Kullanıcıya sor; tutarı kendin yazma.`, question("gunlukUcret", `${name}: günlük ücret kaç ₺?`, []));
    }
    const cur = thisMonth(ctx);
    const start = input.baslangicAyi ?? cur;
    if (start < shiftMonth(cur, -1)) throw new ToolInputError(`Başladığı ay en erken ${monthLabel(shiftMonth(cur, -1))} olabilir: daha önceki aylar asistanla değişmez (Maaşlar ekranından girilir). Kart açılmadı.`);
    if (start > shiftMonth(cur, 12)) throw new ToolInputError("Başladığı ay en çok 12 ay sonrası olabilir. Kart açılmadı.");
    const closed = await closedMonths(monthSpan(start, cur));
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
    const { money, unknown } = payrollMoney(costs, (m) => `${monthLabel(m)} bordro maliyeti (işveren)`);
    const same = await sameNameCount(b.id, name);
    const lines: OpCardLine[] = [
      { label: "Kişi", to: name },
      { label: "Çalışma türü", to: STAFF_KIND_LABEL[kind] },
      kind === "full_time" ? payLine("Net maaş (aylık)", pay.netSalary) : payLine("Günlük ücret", pay.dailyWage),
    ];
    if (input.ekOdeme !== undefined) lines.push(payLine("Ek ödeme (aylık)", pay.extras));
    lines.push({ label: "Yemek kartı", to: yesNo(pay.mealCard) }, { label: "Başladığı ay", to: monthLabel(start) }, { label: "Vardiya bağlantısı", to: "Yok (Maaşlar ekranından bağlanır)" });
    const warnings = [`Maaşı ${monthLabel(start)} ve sonrasında Gelir-gider'e, nakit planına ve bordroya girer; önceki aylar değişmez.`];
    if (same) warnings.unshift(`${b.name} şubesinde bu adla bir kişi zaten var: iki kez eklemediğinizden emin olun.`);
    if (start < cur) warnings.push(`Başladığı ay geçmiş bir ay (${monthLabel(start)}): o ayın maaş hesabı da değişir.`);
    if (kind === "part_time") warnings.push("Part-time ücreti Vardiya'da çağrıldığı günle hesaplanır: kişi Maaşlar ekranından Vardiya'ya bağlanana dek ücreti hesaba girmez.");
    if (unknown) warnings.push(PAYROLL_UNKNOWN);
    return {
      card: {
        title: `${name} maaş listesine eklenecek (${b.name}, ${monthLabel(start)} itibarıyla)`,
        subject: name,
        branch: b.name,
        day: monthLabel(start),
        lines,
        effects: ["gelirGider", "nakit"],
        money,
        undo: "Asistan geri almaz (silme): Maaşlar › kişi › Sil; ya da son çalıştığı ayı girin.",
        undoable: false,
        warnings,
        // Yüksek risk (§ 4.7): Onayla'dan sonra ücret yeniden yazılır
        confirmAmounts: [kind === "full_time" ? { label: "Net maaş (aylık)", amount: pay.netSalary } : { label: "Günlük ücret", amount: pay.dailyWage }],
      },
      args: { branchId: b.id, name, kind, ...pay, startMonth: start },
      before: { sameName: same },
      branch: b.id,
    };
  },
  async stale(args, before) {
    if ((await sameNameCount(args.branchId, args.name)) !== before.sameName) return "Bu şubeye bu adla bir kişi bu arada eklendi; Maaşlar ekranında bakın.";
    return closedMonths(monthSpan(args.startMonth, currentMonthTR()));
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
export const leaveRefusal = (from: string | null, to: string | null) => closedMonths(leaveMonths(from, to, currentMonthTR()));

const staffLeave: OpPreview<"personel_bitis_ayi", z.output<typeof leaveArgs>, z.output<typeof leaveBefore>> = {
  args: leaveArgs,
  before: leaveBefore,
  async preview(input, ctx) {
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
    const closed = await closedMonths(leaveMonths(row.endMonth, end, cur));
    if (closed) throw new ToolInputError(`${closed} Kart açılmadı.`);
    // Para etkisi: maaş hesabından çıkan (ya da yeniden giren) ilk ayın bordro maliyeti, motorun bordrosuyla
    const first = shiftMonth(end === null || (row.endMonth !== null && row.endMonth < end) ? row.endMonth! : end, 1);
    const fresh = await staffPayOf(row.id);
    if (!fresh) throw new ToolInputError("Kişi bulunamadı.");
    const costs = await payrollCosts(branch.id, row.id, { staff: staffAsModel({ ...row, endMonth: end }, fresh.timeline, cur), timeline: fresh.timeline }, [first]);
    const { money, unknown } = payrollMoney(costs, (m) => `${monthLabel(m)} ve sonrası bordro maliyeti (işveren, aylık)`);
    const lines: OpCardLine[] = [
      { label: "Kişi", to: name },
      { label: "Son çalıştığı ay", from: row.endMonth ? monthLabel(row.endMonth) : "Yok (çalışıyor)", to: end ? monthLabel(end) : "Yok (yeniden çalışıyor)", danger: end !== null || undefined },
      { label: "Maaş hesabı", to: end ? `${monthLabel(shiftMonth(end, 1))} ve sonrasında girmez` : `${monthLabel(first)} ve sonrasında yeniden girer` },
      { label: "Çalışma türü", to: STAFF_KIND_LABEL[row.kind] ?? row.kind },
    ];
    const warnings = ["Kişi silinmez: Maaşlar'da kalır, önceki aylar değişmez."];
    if (unknown) warnings.push(PAYROLL_UNKNOWN);
    return {
      card: {
        title: end ? `${name} için son çalıştığı ay ${monthLabel(end)} olacak (${branch.name})` : `${name} için bitiş ayı kaldırılacak (${branch.name})`,
        subject: name,
        branch: branch.name,
        day: end ? monthLabel(end) : monthLabel(first),
        lines,
        effects: ["gelirGider", "nakit"],
        money,
        undo: "Sonuç kartındaki Geri al eski son ayı geri yazar (bu arada değişmediyse).",
        undoable: true,
        warnings,
      },
      args: { id: row.id, name, branchId: branch.id, endMonth: end },
      before: { startMonth: row.startMonth, endMonth: row.endMonth },
      branch: branch.id,
    };
  },
  async stale(args, before) {
    const now = await staffPayOf(args.id);
    if (!now) return "Kişi bulunamadı.";
    if (now.row.startMonth !== before.startMonth || now.row.endMonth !== before.endMonth) return "Kişinin başladığı ya da son çalıştığı ay bu arada değişti; Maaşlar ekranında bakın.";
    return leaveRefusal(before.endMonth, args.endMonth);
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
    const cur = thisMonth(ctx);
    const month = input.ay ?? cur;
    // "Bu aydan itibaren mi, yalnız bu ay mı": sade istekte kapsam söylenmediyse kart yerine soru (şube sorusundan önce)
    ask(
      monthAmbiguity({ turns: ctx.turns, month, names: [input.kisi, ...branchNames(ctx), ...PAY_WORDS], topic: PAY_CHANGE }),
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
    const closed = await closedMonths(past);
    if (closed) throw new ToolInputError(`${closed} Kart açılmadı.`);
    const was = payAt(fresh.timeline, month);
    const will = payAt(next, month);
    const after = shiftMonth(month, 1);
    const last = row.endMonth !== null && row.endMonth < after;
    const costs = await payrollCosts(branch.id, row.id, { staff: staffAsModel(row, next, cur), timeline: next }, [month]);
    const { money, unknown } = payrollMoney(costs, (m) => (args.onlyMonth ? `Yalnız ${monthLabel(m)} bordro maliyeti (işveren)` : `${monthLabel(m)} ve sonrası bordro maliyeti (işveren, aylık)`));
    const lines: OpCardLine[] = [{ label: "Kişi", to: name }];
    if (input.netMaas !== undefined) lines.push(payLine("Net maaş (aylık)", will.netSalary, was.netSalary));
    if (input.gunlukUcret !== undefined) lines.push(payLine("Günlük ücret", will.dailyWage, was.dailyWage));
    if (input.ekOdeme !== undefined) lines.push(payLine("Ek ödeme (aylık)", will.extras, was.extras));
    lines.push({
      label: "Geçerli olduğu aylar",
      to: args.onlyMonth
        ? last
          ? `Yalnız ${monthLabel(month)} (son çalıştığı ay)`
          : `Yalnız ${monthLabel(month)}; ${monthLabel(after)} ve sonrası eski tutarla`
        : `${monthLabel(month)} ve sonrası; önceki aylar eski tutarla`,
    });
    const warnings = ["Maaş geçmişine yazılır (Maaşlar › kişi › geçmiş); önceki aylar değişmez."];
    const planned = fresh.timeline.versions.find((v) => v.fromMonth > (args.onlyMonth ? after : month));
    if (planned) warnings.push(`Kişinin ${monthLabel(planned.fromMonth)} için girilmiş bir ücret değişikliği daha var: o ay ve sonrası o tutarla kalır.`);
    if (month < cur) warnings.push(`Geçen ayın ücreti değişiyor: ${monthLabel(month)} maaş hesabı ve bordrosu da değişir.`);
    if (row.kind === "part_time") warnings.push("Part-time ücreti Vardiya'da çağrıldığı günle hesaplanır; bordro farkı o ayın planına göre.");
    if (unknown) warnings.push(PAYROLL_UNKNOWN);
    const confirmAmounts = [
      ...(input.netMaas !== undefined ? [{ label: "Yeni net maaş (aylık)", amount: will.netSalary }] : []),
      ...(input.gunlukUcret !== undefined ? [{ label: "Yeni günlük ücret", amount: will.dailyWage }] : []),
      ...(input.ekOdeme !== undefined ? [{ label: "Yeni ek ödeme (aylık)", amount: will.extras }] : []),
    ];
    return {
      card: {
        title: `${name} için ücret değişecek (${branch.name}, ${args.onlyMonth ? `yalnız ${monthLabel(month)}` : `${monthLabel(month)} itibarıyla`})`,
        subject: name,
        branch: branch.name,
        day: monthLabel(month),
        lines,
        effects: ["gelirGider", "nakit"],
        money,
        undo: "Sonuç kartındaki Geri al önceki ücreti geri yazar (bu arada değişmediyse).",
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
  async stale(args, before) {
    const now = await staffPayOf(args.id);
    if (!now) return "Kişi bulunamadı.";
    if (now.row.startMonth !== before.startMonth || now.row.endMonth !== before.endMonth) return "Kişinin başladığı ya da son çalıştığı ay bu arada değişti; Maaşlar ekranında bakın.";
    if (!sameTimeline(now.timeline, before.timeline)) return "Kişinin ücreti bu arada değişti; Maaşlar ekranında bakın.";
    return closedMonths(payPlan(before.timeline, before, args, currentMonthTR()).past);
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
    const products = await db()
      .select({ id: s.products.id, name: s.products.name, size: s.products.size, price: s.products.price })
      .from(s.products)
      .where(eq(s.products.active, true));
    const p = pickProduct(products, input.urun, input.boy, "Adını ara ile bulun.");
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
      { field: "hammadde", text: "Hangi hammadde?" },
    );
    const ingName = cleanName(ing.name, 80);
    const at = recipe.items.flatMap((x, i) => (x.ingredientId === ing.id ? [i] : []));
    if (at.length > 1) throw new ToolInputError(`${ingName} ${genitive(label)} reçetesinde birden çok satırda; bu satırlar Reçeteler ekranından değişir. Kart açılmadı.`);
    const old = at.length ? recipe.named[at[0]] : null;
    if (old && !old.qtyExpr && Math.abs(old.qty - input.miktar) < 1e-9) throw NO_CHANGE(`${genitive(label)} reçetesinde ${ingName} zaten ${qtyLabel(old)}`);
    if (!old && recipe.items.length >= 40) throw new ToolInputError("Reçetede en çok 40 satır olur; yeni satır Reçeteler ekranından. Kart açılmadı.");
    if (await pendingProposal(p.id, ctx.userId)) {
      throw new ToolInputError(`${label} için Onaylar'da bekleyen bir öneriniz var; yeni öneri onun yerine geçerdi. Önce Onaylar'da karara bağlayın ya da Reçeteler'den güncelleyin. Kart açılmadı.`);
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
      costLines.push({ label: "Birim maliyet (onaylanırsa)", from: tl(calc.cost, 2), to: tl(cost, 2) });
      money.push({ label: "Birim maliyet (adet başına, onaylanırsa)", delta: cost - calc.cost });
      if (p.price > 0) {
        money.push({ label: "Net kâr (adet başına, KDV ve komisyon sonrası; onaylanırsa)", delta: priceEconomics(p.price, cost, st).unitProfit - priceEconomics(p.price, calc.cost, st).unitProfit });
      }
    }
    const message = plainText(input.aciklama);
    const lines: OpCardLine[] = [
      { label: "Ürün", to: label },
      { label: ingName, from: old ? qtyLabel(old) : "Reçetede yok", to: `${num(input.miktar, 3)} ${ing.unit}`.trim() },
      ...costLines,
    ];
    if (message) lines.push({ label: "Açıklama", to: message });
    const warnings = ["Reçete şimdi değişmez: öneri Onaylar'a düşer; yönetici karşılaştırıp onaylayınca reçete ve maliyet değişir."];
    if (old?.qtyExpr) warnings.push(`Bu satırın miktarı formüldü (${old.qtyExpr.replace(/^=/, "")}): öneri formülün yerine sabit miktar yazar.`);
    if (!old && !(model.unitCost.get(ing.id) ?? 0)) warnings.push(`${ingName} fiyatı yok: maliyet farkı eksik görünür.`);
    const [last] = await db().select({ n: max(s.recipeChangeRequests.id) }).from(s.recipeChangeRequests);
    return {
      card: {
        title: `${label} reçetesi için öneri: ${ingName} ${num(input.miktar, 3)} ${ing.unit}`.trim(),
        subject: label,
        branch: "İşletme geneli (reçete ortak)",
        day: dayText(today(ctx)),
        lines,
        effects: [],
        money,
        undo: "Sonuç kartındaki Geri al öneriyi geri çeker (onaylanmadıysa).",
        undoable: true,
        warnings,
      },
      args: { userId: ctx.userId, productId: p.id, label, ingredientId: ing.id, qty: input.miktar, message, note: recipe.note, items },
      before: { items: recipe.items, note: recipe.note, maxId: last?.n ?? 0 },
      branch: null,
      // Birim maliyet reçetedeki hammaddelerin şimdiki fiyatıyla: planda onları değiştiren adım varsa kart uyarır
      reads: [...new Set([...items.map((i) => `hammadde:${i.ingredientId}`)])],
    };
  },
  async stale(args, before) {
    const now = await recipeOf(args.productId);
    if (!now) return "Ürün bulunamadı.";
    if (!sameRecipeLines(now.items, before.items) || (now.note ?? null) !== (before.note ?? null)) return "Ürünün reçetesi bu arada değişti; Reçeteler ekranında bakın.";
    return (await pendingProposal(args.productId, args.userId)) ? "Bu ürün için bu arada bekleyen bir öneri açıldı; Onaylar'da bakın." : null;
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
    const b = physicalBranch(input.sube, ctx.scope, ctx.branches, "islem:sayim_miktari");
    const cur = thisMonth(ctx);
    const prevMonth = shiftMonth(cur, -1);
    const month = input.ay ?? cur;
    const level = adminLevel(ctx.role ?? "admin");
    if (month > cur) throw new ToolInputError("İleri bir ayın sayımı girilmez. Kart açılmadı.");
    const monthIssue = staffCountIssue(level, month, ctx.now);
    if (monthIssue) throw new ToolInputError(`${sentence(monthIssue)} Kart açılmadı.`);
    if (month < prevMonth) throw new ToolInputError(`Sayım asistanla en erken ${monthLabel(prevMonth)} için yazılır: daha eski ay Stok sayımı ekranından. Kart açılmadı.`);
    const closed = await closedMonths([month]);
    if (closed) throw new ToolInputError(`${closed} Kart açılmadı.`);
    const sealed = await staffSealedCountIssue(db(), level, month, b.id);
    if (sealed) throw new ToolInputError(`${sentence(sealed)} Kart açılmadı.`);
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
      text: "Hangi malzeme?",
    });
    const name = cleanName(ing.name, 80);
    const unit = ing.countUnit!;
    const prev = counted.get(ing.id) ?? null;
    if (prev && (prev.factor ?? countFactor(unit)) !== countFactor(unit)) {
      throw new ToolInputError(`${name} malzemesinin sayım birimi bu sayımdan sonra değişti; miktarı Stok sayımı ekranından düzeltin. Kart açılmadı.`);
    }
    const qtyText = (q: number) => `${num(q, 3)} ${unit}`;
    if (prev && Math.abs(prev.qty - input.miktar) < 1e-9) throw NO_CHANGE(`${name} ${monthLabel(month)} sayımında zaten ${qtyText(prev.qty)}`);
    const warnings = [`Miktar sayım biriminde (${unit}); kontrol edin.`];
    if (month < cur) warnings.unshift(`Geçen ayın (${monthLabel(month)}) sayımı değişiyor: o ayın ay sonu stoğu ve sonraki ayın devri yeniden hesaplanır.`);
    // Yönetici mühürlü ayı değiştirebilir (eylemin kuralı); ekranın uyarısı kartta da: düzeltme deftere kendiliğinden geçmez
    if (level === "admin") {
      const seal = (await sealedClosingsOf(db(), month)).find((x) => x.branchId === b.id);
      if (seal) warnings.unshift(sealedCountNotice(b.name, seal.span).text);
    }
    const lines: OpCardLine[] = [
      { label: "Şube", to: b.name },
      { label: "Ay", to: monthLabel(month) },
      { label: "Malzeme", to: name },
      { label: "Sayılan miktar", from: prev ? qtyText(prev.qty) : "Sayılmadı", to: qtyText(input.miktar) },
    ];
    return {
      card: {
        title: `${monthLabel(month)} sayımı yazılacak: ${name} ${qtyText(input.miktar)} (${b.name})`,
        subject: name,
        branch: b.name,
        day: monthLabel(month),
        lines,
        effects: ["stok"],
        undo: prev ? "Sonuç kartındaki Geri al eski miktarı geri yazar (bu arada değişmediyse)." : "Asistan geri almaz (ilk sayım): Stok sayımı › kalemin miktarını silip kaydedin.",
        // İlk sayımın geri alması silmedir: kartla değil, ekrandan (docs/ASISTAN-ISLEMLER.md § 2.7)
        undoable: prev !== null,
        warnings,
      },
      args: { branchId: b.id, month, ingredientId: ing.id, name, unit, qty: input.miktar },
      before: { qty: prev?.qty ?? null, factor: prev?.factor ?? null },
      branch: b.id,
    };
  },
  async stale(args, before) {
    const now = await countedQty(args.branchId, args.month, args.ingredientId);
    if ((now?.qty ?? null) !== before.qty || (now?.factor ?? null) !== before.factor) return `${args.name} sayımı bu arada değişti; Stok sayımı ekranında bakın.`;
    return closedMonths([args.month]);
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
    const cur = thisMonth(ctx);
    const month = input.ay ?? cur;
    ask(
      monthAmbiguity({ turns: ctx.turns, month, names: branchNames(ctx), topic: SETTING_CHANGE, question: SETTING_SCOPE_QUESTION }),
      (options) => `Kullanıcı ayar değişikliğinin kapsamını söylemedi. Kullanıcıya sor (${options}); kendin seçme.`,
    );
    const prev = shiftMonth(cur, -1);
    if (month < prev) throw new ToolInputError(`Ayar asistanla en erken ${monthLabel(prev)} için değişir: önceki aylar Ayarlar ekranından. Kart açılmadı.`);
    if (month > shiftMonth(cur, 12)) throw new ToolInputError("Değişikliğin ayı en çok 12 ay sonrası olabilir. Kart açılmadı.");
    const key = SETTING_KEYS[input.ayar];
    const info = VERSION_KEY_INFO[key];
    const value = info.kind === "pct" ? Math.round(input.deger * 10_000) / 1_000_000 : input.deger;
    if (!versionValueValid(key, value)) {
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
    const money: OpMoney[] = delta === null ? [] : [{ label: `${monthLabel(month)} net kâr (Gelir-gider, Tümü)`, delta, month }];
    const nextMonth = shiftMonth(month, 1);
    const lines: OpCardLine[] = [
      { label: "Ayar", to: info.label },
      { label: monthLabel(month), from: versionValueText(key, plan.before), to: versionValueText(key, value) },
      { label: "Değeri değişen aylar", to: affectedText(plan.affected) },
    ];
    if (mode === "only") lines.push({ label: monthLabel(nextMonth), to: `${versionValueText(key, valueAt(after, base, nextMonth))} (değişmez)` });
    const warnings = ["Ayarlar › Ay bazlı ayarlar'a yazılır; önceki aylar değişmez."];
    if (mode === "from" && plan.affected.through !== null) warnings.push(`${fromMonthText(shiftMonth(plan.affected.through, 1))} için girilmiş bir değişiklik daha var: o ay ve sonrası o değerle kalır.`);
    if (month < cur) warnings.push(`Geçen ayın (${monthLabel(month)}) ayarı değişiyor: o ayın Gelir-gider'i de yeniden hesaplanır.`);
    if (delta === null) warnings.push("Ayın net kârına etkisi hesaplanamadı; Gelir-gider ekranında bakın.");
    else if (mode === "from") warnings.push("Para etkisi yalnız ilk ayın; sonraki aylar da aynı ayarla hesaplanır.");
    return {
      card: {
        title: `${info.label} ${versionValueText(key, value)} olacak (${mode === "only" ? `yalnız ${monthLabel(month)}` : `${monthLabel(month)} itibarıyla`})`,
        subject: info.label,
        branch: "İşletme geneli (ayar ortak)",
        day: monthLabel(month),
        lines,
        effects: ["gelirGider"],
        money,
        undo: "Sonuç kartındaki Geri al ayarın eski sürümlerini geri yazar (bu arada değişmediyse).",
        undoable: true,
        warnings,
      },
      args: { key, value, month, onlyMonth: mode === "only" },
      before: { versions: versionPairs(sorted), base },
      branch: null,
    };
  },
  async stale(args, before) {
    const now = await settingVersionState(db(), args.key);
    if (!sameVersions(versionPairs(now.sorted), before.versions) || now.base !== before.base) return `${VERSION_KEY_INFO[args.key].label} bu arada değişti; Ayarlar ekranında bakın.`;
    const plan = planChange(now.sorted, now.base, args.value, args.month, args.onlyMonth ? "only" : "from");
    if (!plan) return null;
    const closed = closedMonthIn(plan.affected, Object.keys((await loadClosedPeriods(db())).months));
    return closed ? `${fromMonthText(closed)} kapalı: bu değişiklik kapalı ayın rakamını değiştirirdi.` : null;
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
};

/** İşlem adı → önizleme (her işlem: kendi bağımsız değişken ve önceki değer şemasıyla), para kapısından geçerek */
export const PREVIEWS = Object.fromEntries((Object.keys(ONIZLEMELER) as OpName[]).map((n) => [n, paraKapili(n, ONIZLEMELER[n] as OpPreview<typeof n, unknown, unknown>)])) as {
  [N in OpName]: OpPreview<N, unknown, unknown>;
};
