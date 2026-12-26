/**
 * Kullanıcılar ekranının rol açıklamaları ve yetki tablosu, okuyanın dilinde. Türkçesi src/lib/roles.ts'in sabitleridir
 * (`ROLE_HINTS`, `ROLE_PERMISSIONS`). Mağaza seçiliyken satırlar mağazanın işini anlatır, kafenin sözü geçmez (docs/DIL.md ›
 * Mağazanın sözü); kafede ve iki işin birlikte göründüğü Tümü'nde tablo kafenin tablosudur. Yetkinin kendisi burada
 * yazılmaz: mağaza satırının hücreleri `can`'dan türer
 */

import type { IsYeri } from "./branch-features";
import type { Dil } from "./dil";
import { katalog } from "./dil/katalog";
import { ASSIGNABLE_ROLES, can, ROLE_HINTS, ROLE_PERMISSIONS, type AssignableRole, type Capability, type YetkiId } from "./roles";

/** Mağazanın kendi satırları: kafede karşılığı olmayan işler ve yetenekleri */
const MAGAZA_YETENEGI = { stok: "stok.say", stokOnayi: "stok.onay", urunler: "katalog.yonet" } as const satisfies Record<string, Capability>;
type MagazaYetkiId = keyof typeof MAGAZA_YETENEGI;

/** Mağazanın tablosu, sırasıyla. Kafenin ekranları (Siparişler, Karaoke, Zayi, Reçete defteri, Stok sayımı, hammaddeler) yok */
export const MAGAZA_SATIRLARI: readonly (YetkiId | MagazaYetkiId)[] = [
  "bugun", "kasa", "kontrol", "vardiya", "stok", "hatirlaticilarim", "hesap", "yardim",
  "kasaRakamlari", "kasaDuzeltme", "onaylar", "stokOnayi", "urunler", "vardiyaYazma", "teslimDefteri", "subeninGunu",
  "giderler", "butunSubeler", "raporlar", "urunMaliyeti", "satislar", "maaslar", "odemeler", "vergi", "listeDuzenleme", "sistem",
];

export const rolYetkiMetin = katalog("rol yetkileri", {
  tr: {
    ipucu: ROLE_HINTS,
    ipucuMagaza: {
      admin: "Her şey (maliyet, kâr, ayarlar, sayım onayı dahil)",
      manager: ROLE_HINTS.manager,
      staff:
        "Bugün, kasa raporu, açılış / kapanış listeleri ve son 7 günü, sayım, mal kabul, stok çıkışı ve depo transferi, ürün bulma, vardiya planı, yardım; önemli düzeltmeler ve sayımlar yöneticinin ya da müdürün onayıyla; maliyet, maaş ve kâr görmez",
    },
    satir: Object.fromEntries(ROLE_PERMISSIONS.map((p) => [p.id, p.label])) as Record<YetkiId, string>,
    satirMagaza: {
      bugun: "Bugün: günün işleri (kasa raporu, açılış ve kapanış listeleri, süren sayım ve mal kabul)",
      kasa:
        "Gün sonu kasa raporu; Z raporu ve fişler fotoğraftan, kasadan çıkanlar; ertesi gün kasa düzeltmesi, kilitli ve eski güne ekleme, 14 güne kadar geç rapor, silme ve fotoğraf kaldırma isteği, dünü “mağaza kapalıydı” diye bildirme (yönetici onaylar)",
      stok: "Sayım, mal kabul, stok çıkışı ve depo transferi; Ürün bul (personelin sayımını ve stok çıkışını yönetici ya da müdür onaylar)",
      kasaDuzeltme: "Kasa raporunu onaysız düzeltme ve silme, kilitli ya da eski güne yazma, mağazanın kapalı olduğu günü işaretleme ve ileri tarihli kapalı günler (müdür şubesinin)",
      stokOnayi: "Sayımı ve stok çıkışını onaylama, stok özeti ve depolar (müdür şubesinin)",
      urunler: "Ürünler, satış fiyatları, etiketler ve ürünleri içe aktarma (müdür şubesinin; alış maliyetini görmez)",
      urunMaliyeti: "Ürünün alış maliyeti, stoğun para değeri ve kârlılık",
      listeDuzenleme: "Kontrol listelerini düzenleme, 7 günden eski geçmiş",
    },
  },
  en: {
    ipucu: {
      admin: "Everything (including costs, profit, settings and recipe approval)",
      manager:
        "The day-to-day running of their branch: every staff screen, the figures in cash reports and corrections without approval, approving staff requests, writing the shift plan, the handover log, their branch’s day and labour / revenue; locked to their branch (a branch is required); no payroll, Paraşüt, settings or users",
      staff:
        "Today, the cash report and the prices on the till, opening / closing checklists and their last 7 days, waste and comps, stock count, the recipe book (suggestions), app orders, table calls and sold-out products, karaoke and the bar screen, the shift plan, help; important corrections need an admin’s approval; doesn’t see costs, pay or profit",
    },
    ipucuMagaza: {
      admin: "Everything (including costs, profit, settings and stock count approval)",
      manager:
        "The day-to-day running of their branch: every staff screen, the figures in cash reports and corrections without approval, approving staff requests, writing the shift plan, the handover log, their branch’s day and labour / revenue; locked to their branch (a branch is required); no payroll, Paraşüt, settings or users",
      staff:
        "Today, the cash report, opening / closing checklists and their last 7 days, stock counts, goods receipts, stock removals and stock transfers, finding a product, the shift plan, help; important corrections and stock counts need an admin’s or manager’s approval; doesn’t see costs, pay or profit",
    },
    satir: {
      bugun: "Today: the day’s jobs (cash report, opening and closing checklists, waste, month-end stock count)",
      siparisler: "Orders: the stage of app orders (Preparing, Ready, Delivered), marking a table call as Seen, marking a product as sold out; refunds and cancellations are in the website’s panel",
      karaoke: "Karaoke and the bar screen: room timer, bookings (staff don’t see the amounts)",
      kasa:
        "End-of-day cash report; Z report and receipts from a photo, cash-outs; sale prices to change on the old till; correcting the till the next day, adding to a locked or old day, a late report up to 14 days back, asking to delete a report or remove a photo, reporting that “the café was closed” yesterday (an admin approves)",
      kontrol: "Opening and closing checklists; the last 7 days (read only)",
      vardiya: "Shift plan: seeing the week’s shifts and downloading the PDF (the plan is written by an admin or manager)",
      zayi: "Waste and comps; late entries up to 14 days back and asking to delete someone else’s entry (an admin approves)",
      receteler: "Recipe book; suggesting changes and new products, with a sale price (an admin approves)",
      sayim: "Stock count; adding an item to the count list (Add to list)",
      hatirlaticilarim: "Their own reminders and notifications",
      hesap: "Their own password and 2-step verification",
      yardim: "Help: how their own screens work (the admin sections aren’t shown)",
      kasaRakamlari: "The figures and history of cash reports: difference, carry-over, expected cash, cash register Z (a manager: their own branch)",
      kasaDuzeltme:
        "Correcting and deleting a cash report without approval, writing to a locked or old day, marking a day the café was closed and closed days ahead (a manager: their own branch)",
      onaylar: "Approving staff requests (Approvals; a manager: only their own branch’s)",
      vardiyaYazma: "Writing the shift plan (a manager: their own branch)",
      teslimDefteri: "Handover log: the month’s handovers and who took them (a manager: their own branch)",
      subeninGunu:
        "The branch’s day (revenue, till difference, last week) and Labour / revenue (a manager: only their own branch; no pay per person; in a store, today is in the Cash report)",
      giderler: "Invoices, income & expenses, monthly spending and downloading the accounting package",
      butunSubeler: "All branches (a manager is locked to their own branch)",
      receteOnayi: "Editing a recipe directly; approving recipe suggestions",
      raporlar: "Overview, branch comparison, leakage and loss prevention reports",
      urunMaliyeti: "Product cost, changing prices and profitability",
      hammaddeFiyatlari: "Ingredient prices",
      satislar: "Sales, commission and analysis",
      maaslar: "Payroll, individual pay, advances and staff documents; editing fixed expenses",
      odemeler: "Payments, reminders, email notifications",
      vergi: "Tax (estimate): VAT, profit tax, provisional tax, payroll taxes and the tax calendar; company type",
      listeDuzenleme: "Editing checklists, history older than 7 days, karaoke occupancy",
      sistem: "Paraşüt, settings, backup, full export, user management, Claude connection",
    },
    satirMagaza: {
      bugun: "Today: the day’s jobs (cash report, opening and closing checklists, stock counts and goods receipts in progress)",
      kasa:
        "End-of-day cash report; Z report and receipts from a photo, cash-outs; correcting the till the next day, adding to a locked or old day, a late report up to 14 days back, asking to delete a report or remove a photo, reporting that “the store was closed” yesterday (an admin approves)",
      stok: "Stock counts, goods receipts, stock removals and stock transfers; Find product (stock counts and removals by staff are approved by an admin or manager)",
      kasaDuzeltme:
        "Correcting and deleting a cash report without approval, writing to a locked or old day, marking a day the store was closed and closed days ahead (a manager: their own branch)",
      stokOnayi: "Approving stock counts and removals, stock summary and warehouses (a manager: their own branch)",
      urunler: "Products, sale prices, labels and importing products (a manager: their own branch; doesn’t see the purchase cost)",
      urunMaliyeti: "Purchase cost of a product, the money value of stock and profitability",
      listeDuzenleme: "Editing checklists, history older than 7 days",
    },
  },
});

/** Rol seçicinin ve rol kartlarının açıklaması */
export const rolIpucu = (rol: AssignableRole, dil: Dil = "tr", isYeri: IsYeri = "kafe"): string => rolYetkiMetin(dil)[isYeri === "magaza" ? "ipucuMagaza" : "ipucu"][rol];

export type YetkiSatiriMetni = { id: string; label: string } & Record<AssignableRole, boolean>;

/** Yetki tablosunun satırları: kafede ve Tümü'nde `ROLE_PERMISSIONS`, mağazada `MAGAZA_SATIRLARI` */
export function yetkiSatirlari(dil: Dil = "tr", isYeri: IsYeri = "kafe"): YetkiSatiriMetni[] {
  const m = rolYetkiMetin(dil);
  const kafe = ROLE_PERMISSIONS.map(({ id, admin, manager, staff }) => ({ id: id as string, label: m.satir[id], admin, manager, staff }));
  if (isYeri !== "magaza") return kafe;
  const magaza: Partial<Record<string, string>> = m.satirMagaza;
  return MAGAZA_SATIRLARI.map((id) => {
    const yetenek = (MAGAZA_YETENEGI as Partial<Record<string, Capability>>)[id];
    const hucre = yetenek ? (Object.fromEntries(ASSIGNABLE_ROLES.map((r) => [r, can(r, yetenek)])) as Record<AssignableRole, boolean>) : kafe.find((k) => k.id === id)!;
    return { ...hucre, id, label: magaza[id] ?? m.satir[id as YetkiId] };
  });
}
