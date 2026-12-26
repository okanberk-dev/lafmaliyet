/**
 * Kullanıcılar ekranının rol açıklamaları ve yetki tablosu, okuyanın dilinde. Türkçesi src/lib/roles.ts'in sabitleridir
 * (`ROLE_HINTS`, `ROLE_PERMISSIONS`). Mağazada (`sube`) tablo o şubenin açabildiği ekranları anlatır, kafenin sözü geçmez
 * (docs/DIL.md › Mağazanın sözü); kafede ve şube seçili değilken tablo kafenin tablosudur. Hangi ekranın açık olduğu burada
 * yazılmaz, menünün kuralından okunur. Yetkinin kendisi de burada yazılmaz: mağaza satırının hücreleri `can`'dan türer
 */

import { screenFeatureOn } from "@/components/panel/nav";

import { turkiyeCihaziOf } from "./branch-settings/groups";
import type { Dil } from "./dil";
import { katalog } from "./dil/katalog";
import { ASSIGNABLE_ROLES, can, ROLE_HINTS, ROLE_PERMISSIONS, type AssignableRole, type Capability, type YetkiId } from "./roles";
import { isTuruOf, paraBirimiOf, type SubeTipi } from "./sube-tipi";

/** Mağazanın kendi satırları: kafede karşılığı olmayan işler, yetenekleri ve tabloda hangi satırdan sonra geldikleri */
const MAGAZA_SATIRI = {
  stok: { yetenek: "stok.say", sonra: "vardiya" },
  stokOnayi: { yetenek: "stok.onay", sonra: "onaylar" },
  urunler: { yetenek: "katalog.yonet", sonra: "onaylar" },
} as const satisfies Record<string, { yetenek: Capability; sonra: YetkiId }>;
type MagazaYetkiId = keyof typeof MAGAZA_SATIRI;

/** Tek ekranı anlatan satırların ekranı. Personel satırlarınınki `ROLE_PERMISSIONS` › `paths`, parçalı satırlarınki `parca`nın anahtarları */
const SATIR_EKRANI: Partial<Record<YetkiId | MagazaYetkiId, string>> = {
  stok: "/panel/magaza/sayim",
  kasaRakamlari: "/panel/kasa",
  kasaDuzeltme: "/panel/kasa",
  onaylar: "/panel/onaylar",
  stokOnayi: "/panel/magaza/stok",
  urunler: "/panel/magaza/urunler",
  vardiyaYazma: "/panel/vardiya",
  teslimDefteri: "/panel/kasa/teslim",
  receteOnayi: "/panel/receteler",
  hammaddeFiyatlari: "/panel/hammaddeler",
  odemeler: "/panel/hatirlaticilar",
  vergi: "/panel/vergi",
  listeDuzenleme: "/panel/kontrol/duzenle",
};

export const rolYetkiMetin = katalog("rol yetkileri", {
  tr: {
    ipucu: ROLE_HINTS,
    ipucuMagaza: {
      admin: "Her şey (maliyet, kâr, ayarlar, sayım onayı dahil)",
      manager: ROLE_HINTS.manager,
      staff:
        "Bugün, kasa raporu, açılış / kapanış listeleri ve son 7 günü, sayım, mal kabul, stok çıkışı ve depo transferi, ürün bulma, vardiya planı, yardım; önemli düzeltmeler ve sayımlar yöneticinin ya da müdürün onayıyla; maliyet, maaş ve kâr görmez",
    },
    /** İşçilik / ciro'su ve Paraşüt'ü olmayan (yurt dışındaki) mağazanın müdürü */
    ipucuMudurYurtDisi:
      "Şubesinin günlük işletmesi: personelin her ekranı, kasa raporlarının rakamları ve onaysız düzeltme, personelin isteklerini onaylama, vardiya yazma, teslim defteri ve şubesinin günü; şubesine kilitli (şube zorunlu); maaş, ayarlar ve kullanıcılar yok",
    satir: Object.fromEntries(ROLE_PERMISSIONS.map((p) => [p.id, p.label])) as Record<YetkiId, string>,
    satirMagaza: {
      bugun: "Bugün: günün işleri (kasa raporu, açılış ve kapanış listeleri, süren sayım ve mal kabul)",
      kasa:
        "Gün sonu kasa raporu; Z raporu ve fişler fotoğraftan, kasadan çıkanlar; ertesi gün kasa düzeltmesi, kilitli ve eski güne ekleme, 14 güne kadar geç rapor, silme ve fotoğraf kaldırma isteği, dünü “mağaza kapalıydı” diye bildirme (yönetici onaylar)",
      stok: "Sayım, mal kabul, stok çıkışı ve depo transferi; Ürün bul (personelin sayımını ve stok çıkışını yönetici ya da müdür onaylar)",
      kasaDuzeltme: "Kasa raporunu onaysız düzeltme ve silme, kilitli ya da eski güne yazma, mağazanın kapalı olduğu günü işaretleme ve ileri tarihli kapalı günler (müdür şubesinin)",
      stokOnayi: "Sayımı ve stok çıkışını onaylama, stok özeti ve depolar (müdür şubesinin)",
      urunler: "Ürünler, satış fiyatları, etiketler ve ürünleri içe aktarma (müdür şubesinin; alış maliyetini görmez)",
      listeDuzenleme: "Kontrol listelerini düzenleme, 7 günden eski geçmiş",
    },
    /** Yazarkasası ve fiş fotoğrafı beklenmeyen (yurt dışındaki) mağazanın kasa satırları */
    satirCihazsiz: {
      kasa:
        "Gün sonu kasa raporu; kasadan çıkanlar; ertesi gün kasa düzeltmesi, kilitli ve eski güne ekleme, 14 güne kadar geç rapor, silme isteği, dünü “mağaza kapalıydı” diye bildirme (yönetici onaylar)",
      kasaRakamlari: "Kasa raporlarının rakamları ve geçmişi: fark, devir, beklenen nakit (müdür şubesinin)",
    },
    /** Birkaç ekranı anlatan satırlar, ekran ekran: mağazada yalnız açık ekranların sözü yan yana yazılır */
    parca: {
      subeninGunu: {
        "/panel/kasa": "şubenin günü (ciro, kasa farkı, geçen hafta; müdür yalnız şubesinin; bugün Kasa raporu'nda)",
        "/panel/raporlar/iscilik": "İşçilik / ciro (müdür yalnız şubesinin; kişi başı ücret yok)",
      },
      giderler: {
        "/panel/faturalar": "faturalar",
        "/panel/gelir-gider": "gelir-gider",
        "/panel/harcamalar": "aylık harcamalar",
        "/panel/ayarlar": "muhasebe paketinin indirmesi",
      },
      raporlar: {
        "/panel": "genel bakış",
        "/panel/raporlar": "şube karşılaştırma",
        "/panel/raporlar/kacak": "kaçak raporu",
        "/panel/raporlar/kayip": "kayıp önleme raporu",
      },
      urunMaliyeti: {
        "/panel/magaza/urunler": "ürünün alış maliyeti",
        "/panel/magaza/stok": "stoğun para değeri",
        "/panel/urunler": "kârlılık",
      },
      satislar: { "/panel/satislar": "satışlar", "/panel/komisyonlar": "komisyon", "/panel/analiz": "analiz" },
      maaslar: {
        "/panel/personel": "maaşlar, kişisel ücretler",
        "/panel/personel/avans": "avanslar",
        "/panel/personel/belgeler": "personel belgeleri",
        "/panel/giderler": "sabit giderleri düzenleme",
      },
      sistem: {
        "/panel/parasut": "Paraşüt",
        "/panel/ayarlar": "ayarlar, yedek, tam dışa aktarım",
        "/panel/subeler": "şube ayarları",
        "/panel/kullanicilar": "kullanıcı yönetimi",
        "/panel/hesap": "Claude bağlantısı",
      },
    },
    ve: " ve ",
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
    ipucuMudurYurtDisi:
      "The day-to-day running of their branch: every staff screen, the figures in cash reports and corrections without approval, approving staff requests, writing the shift plan, the handover log and their branch’s day; locked to their branch (a branch is required); doesn’t see pay, settings or users",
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
      listeDuzenleme: "Editing checklists, history older than 7 days",
    },
    satirCihazsiz: {
      kasa:
        "End-of-day cash report; cash-outs; correcting the till the next day, adding to a locked or old day, a late report up to 14 days back, asking to delete a report, reporting that “the store was closed” yesterday (an admin approves)",
      kasaRakamlari: "The figures and history of cash reports: difference, carry-over, expected cash (a manager: their own branch)",
    },
    parca: {
      subeninGunu: {
        "/panel/kasa": "the branch’s day (revenue, till difference, last week; a manager: only their own branch; today is in the Cash report)",
        "/panel/raporlar/iscilik": "Labour / revenue (a manager: only their own branch; no pay per person)",
      },
      giderler: {
        "/panel/faturalar": "invoices",
        "/panel/gelir-gider": "income & expenses",
        "/panel/harcamalar": "monthly spending",
        "/panel/ayarlar": "downloading the accounting package",
      },
      raporlar: {
        "/panel": "overview",
        "/panel/raporlar": "branch comparison",
        "/panel/raporlar/kacak": "leakage report",
        "/panel/raporlar/kayip": "loss prevention report",
      },
      urunMaliyeti: {
        "/panel/magaza/urunler": "purchase cost of a product",
        "/panel/magaza/stok": "the money value of stock",
        "/panel/urunler": "profitability",
      },
      satislar: { "/panel/satislar": "sales", "/panel/komisyonlar": "commission", "/panel/analiz": "analysis" },
      maaslar: {
        "/panel/personel": "payroll, individual pay",
        "/panel/personel/avans": "advances",
        "/panel/personel/belgeler": "staff documents",
        "/panel/giderler": "editing fixed expenses",
      },
      sistem: {
        "/panel/parasut": "Paraşüt",
        "/panel/ayarlar": "settings, backup, full export",
        "/panel/subeler": "branch settings",
        "/panel/kullanicilar": "user management",
        "/panel/hesap": "Claude connection",
      },
    },
    ve: " and ",
  },
});

const PARCA: Readonly<Record<string, Readonly<Record<string, string>>>> = rolYetkiMetin.tr.parca;

/** Satırın anlattığı ekranlar; "Bütün şubeler" ekran değil kapsamdır, listesi boş */
export function satirinEkranlari(id: string): readonly string[] {
  if (PARCA[id]) return Object.keys(PARCA[id]);
  const tek = SATIR_EKRANI[id as YetkiId];
  return tek ? [tek] : (ROLE_PERMISSIONS.find((p) => p.id === id)?.paths ?? []);
}

/**
 * Ekran mağazada açık mı: menünün kuralı (`screenFeatureOn`: şubenin tipi, ülkesi ve ülkesinin para birimi). Mağazanın
 * özellikleri açık sayılır: tablo rolü anlatır, şubenin özellik ayarını değil
 */
const magazadaAcik = (yol: string, sube: SubeTipi) => screenFeatureOn(yol, ["stok", "icdepo"], sube, paraBirimiOf(sube.country));

/** Mağazanın tipi; kafede ve şube seçili değilken null: metin kafenin metnidir */
const magazaTipi = (sube: SubeTipi | null | undefined): SubeTipi | null => (sube && isTuruOf(sube.businessType) !== "kafe" ? sube : null);

/** Rol seçicinin açıklaması: `sube` kişinin şubesi (formda seçilen), seçici çubuğunun şubesi değil */
export function rolIpucu(rol: AssignableRole, dil: Dil = "tr", sube?: SubeTipi | null): string {
  const m = rolYetkiMetin(dil);
  const magaza = magazaTipi(sube);
  if (!magaza) return m.ipucu[rol];
  if (rol === "manager" && !["/panel/raporlar/iscilik", "/panel/parasut"].every((yol) => magazadaAcik(yol, magaza))) return m.ipucuMudurYurtDisi;
  return m.ipucuMagaza[rol];
}

export type YetkiSatiriMetni = { id: string; label: string } & Record<AssignableRole, boolean>;

/**
 * Yetki tablosunun satırları: kafede ve şube seçili değilken `ROLE_PERMISSIONS`. Mağazada (`sube` seçili şubenin tipi)
 * satırlar aynı sırayla, kendi satırları araya girerek; hiçbir ekranı açık olmayan satır yok, birkaç ekranı anlatan satır
 * yalnız açık olanları anar
 */
export function yetkiSatirlari(dil: Dil = "tr", sube?: SubeTipi | null): YetkiSatiriMetni[] {
  const m = rolYetkiMetin(dil);
  const kafe = ROLE_PERMISSIONS.map(({ id, admin, manager, staff }) => ({ id, label: m.satir[id], admin, manager, staff }));
  const magaza = magazaTipi(sube);
  if (!magaza) return kafe;

  const kendi = Object.entries(MAGAZA_SATIRI).map(([id, { yetenek, sonra }]) => ({
    id,
    sonra,
    label: m.satirMagaza[id as MagazaYetkiId],
    ...(Object.fromEntries(ASSIGNABLE_ROLES.map((r) => [r, can(r, yetenek)])) as Record<AssignableRole, boolean>),
  }));
  const parcalar: Readonly<Record<string, Readonly<Record<string, string>>>> = m.parca;
  const sozler: Readonly<Record<string, string>> = { ...m.satirMagaza, ...(turkiyeCihaziOf(magaza.country) ? {} : m.satirCihazsiz) };
  return kafe
    .flatMap((k): YetkiSatiriMetni[] => [k, ...kendi.filter((x) => x.sonra === k.id).map(({ id, label, admin, manager, staff }) => ({ id, label, admin, manager, staff }))])
    .flatMap((satir) => {
      const ekranlar = satirinEkranlari(satir.id);
      const acik = ekranlar.filter((yol) => magazadaAcik(yol, magaza));
      if (ekranlar.length && !acik.length) return [];
      const parca = parcalar[satir.id];
      return [{ ...satir, label: parca ? yanYana(acik.map((yol) => parca[yol]), m.ve, dil) : (sozler[satir.id] ?? satir.label) }];
    });
}

/** "a, b ve c", cümle başı büyük */
function yanYana(sozler: readonly string[], ve: string, dil: Dil): string {
  const son = sozler.length - 1;
  const cumle = son > 0 ? sozler.slice(0, son).join(", ") + ve + sozler[son] : sozler[0];
  return cumle.charAt(0).toLocaleUpperCase(dil === "tr" ? "tr-TR" : "en-GB") + cumle.slice(1);
}
