// Modelin bölümü: Gelir-gider tablosunun satır tanımları ve satırın aydaki değeri.

import { kurus } from "../../money";
import { FIXED_SECTIONS, MANUAL_PNL_ROWS } from "../../constants";
import { MONTH_TOTALS_LOCKED_TEXT } from "../../branches";
import { fixedIdOfKey } from "../../fixed-expense-rules";
import { money, num } from "../../format";
import { datasetIngredientCategories, OTHER_INGREDIENT_CATEGORY } from "../../ingredient-lists";
import { categoryName } from "../../invoice-categories";
import { listName } from "../../named-list";
import { periodKasa } from "../../asilpos/kasa";
import { kasaHal } from "../../asilpos/kasa-adi";
import type { FixedSection } from "../types";
import { normalizeSupplier } from "./yardimcilar";
import { inRange } from "./surumler";
import { pnlMotorMetin } from "./pnl-motor-metin";
import { officialRentGross, stopajKey } from "./sabit-giderler";
import {
  COGS_METHOD_LABELS,
  IADE_NET_KEY,
  MEAL_CARD_HINT,
  MEAL_CARD_KEY,
  MEAL_CARD_ROW_LABEL,
  PART_TIME_HINT,
  PART_TIME_KEY,
  PART_TIME_ROW_LABEL,
  PERSONNEL_EXTRA_HINT,
  PERSONNEL_EXTRA_LABEL,
  type PnlCell,
  type PnlMonthCalc,
  type PnlRowDef,
  SHARED_KEY,
  SHARED_ROW_HINT,
  SHARED_ROW_LABEL,
  sharedInfoText,
} from "./model-tanimlari";
import type { AyKurallari, TemelBolumu } from "./model-temel";
import type { PosKomisyonuBolumu } from "./model-pos-komisyonu";
import type { SiteSatislariBolumu } from "./model-site-satislari";
import type { PersonelSabitBolumu } from "./model-personel-sabit";
import type { HarcamalarBolumu } from "./model-harcamalar";
import type { GelirGiderBolumu } from "./model-gelir-gider";

const soz = pnlMotorMetin.tr;

export type GelirGiderSatirlariBolumu = ReturnType<typeof gelirGiderSatirlariBolumu>;

/** Gelir-gider satırları (pnlRowDefs) ve hücre değeri (pnlValue). Önbelleği yok; ayın hesabını pnlMonth'tan alır */
export function gelirGiderSatirlariBolumu(
  { st, stOf }: AyKurallari,
  { ds, firstDataMonth }: TemelBolumu,
  { posCommission }: PosKomisyonuBolumu,
  { siteByMonth }: SiteSatislariBolumu,
  { allFixed, fixedById, sharedHidden }: PersonelSabitBolumu,
  { invoiceCats, expenseCats, invoiceCategoryMappable }: HarcamalarBolumu,
  { pnlMonth }: GelirGiderBolumu,
) {
  /**
   * Tedarikçinin sattığı ürünler (Hammaddeler'deki tedarikçi adından): Gelir-gider'deki "SÜTAŞ (süt)" açıklaması.
   * Kategoriler Ayarlar'daki adlarıyla yazılır; kategorisi belli olmayan malzeme kendi adıyla
   */
  const firstWord = (x: string) => x.trim().split(/\s+/)[0]?.toLocaleLowerCase("tr-TR") ?? "";
  function supplierProducts(supplier: string): string | undefined {
    const key = firstWord(supplier);
    if (!key) return undefined;
    const cats: string[] = [];
    const others: string[] = [];
    for (const i of ds.ingredients) {
      if (!i.active || !i.supplier) continue;
      if (!i.supplier.split("/").some((part) => firstWord(normalizeSupplier(part)) === key)) continue;
      if (i.category === OTHER_INGREDIENT_CATEGORY) {
        if (!others.includes(i.name)) others.push(i.name);
      } else if (!cats.includes(i.category)) cats.push(i.category);
    }
    const list = datasetIngredientCategories(ds);
    const parts = [...cats.map((c) => listName(list, c)), ...others.slice(0, 2)].map((x) => x.toLocaleLowerCase("tr-TR"));
    return parts.length ? parts.slice(0, 4).join(", ") : undefined;
  }

  /** Gelir-gider yıllık tablo satır tanımları (aylardan bağımsız sabit sıra) */
  function pnlRowDefs(months: string[]): PnlRowDef[] {
    const monthsCalc = months.map((m) => pnlMonth(m));
    const suppliers = new Set<string>();
    const commSuppliers = new Set<string>();
    const fixedKeysWithValue = new Set<string>();
    const stopajKeysWithValue = new Set<string>();
    const expenseKeysWithValue = new Set<string>();
    for (const pm of monthsCalc) {
      for (const [k, c] of pm.cells) {
        if (k.startsWith("purchase:")) suppliers.add(k);
        if (k.startsWith("commission:") && k !== "commission:pos") commSuppliers.add(k);
        if (k.startsWith("fixed:") && c.overridden) fixedKeysWithValue.add(k);
        if (k.startsWith("stopaj:") && c.overridden) stopajKeysWithValue.add(k);
        if (k.startsWith("expense:") && c.value) expenseKeysWithValue.add(k);
      }
    }
    // Aylık harcama kategorileri: etkin olanlar ve bu aylarda tutarı olan pasifler
    const expenseRows = (section: string) =>
      expenseCats
        .filter((c) => c.section === section && (c.active || expenseKeysWithValue.has(`expense:${c.id}`)))
        .map((c) => ({
          key: `expense:${c.id}`,
          label: c.name.toLocaleUpperCase("tr-TR"),
          kind: "auto" as const,
          editable: false,
          hint: soz.harcamaIpucu(invoiceCategoryMappable(c.invoiceCategory) ? soz.harcamaIpucuFatura(categoryName(invoiceCats, c.invoiceCategory)) : ""),
        }));
    const rows: PnlRowDef[] = [];
    const sec = (section: string) => (r: Omit<PnlRowDef, "section">) => rows.push({ ...r, section });
    // İşletmenin toplamı olan hücreler (devir, personel, POS komisyonu) şube seçiliyken yazılmaz: elle girilen tutar
    // işletmenindir, şubede hesaplanan değer geçer (veri yükleyici bu hücreleri şube görünümüne almaz)
    const companyCell = !ds.branchView;

    // Tedarikçiler alfabetik ve sabit sırada (tutar değiştikçe satırlar yer değiştirmez)
    const mal = sec("mal");
    for (const k of [...suppliers].sort((a, b) => a.localeCompare(b, "tr-TR"))) {
      const name = k.slice("purchase:".length);
      mal({ key: k, label: name.toLocaleUpperCase("tr-TR"), sub: supplierProducts(name), kind: "auto", editable: false, hint: soz.faturalardanOtomatik });
    }
    for (const r of expenseRows("mal")) mal(r);
    for (const r of MANUAL_PNL_ROWS.filter((r) => r.section === "mal")) mal({ key: r.key, label: r.label, kind: "manual", editable: true, hint: r.hint });
    mal({ key: "total:mal", label: soz.malAlimiToplami, kind: "total", editable: false, strong: true });

    const devir = sec("devir");
    devir({ key: "stock:opening", label: soz.oncekiAydanDevir, kind: "auto", editable: companyCell, hint: soz.oncekiAydanDevirIpucu });
    devir({ key: "stock:purchased", label: soz.ayIcindeAlinan, kind: "auto", editable: false });
    devir({ key: "stock:closing", label: soz.sonrakiAyaDevreden, kind: "auto", editable: companyCell, hint: soz.sonrakiAyaDevredenIpucu });
    devir({
      key: "total:cogs",
      label: soz.cirodaKullanilanMal,
      kind: "total",
      editable: false,
      strong: true,
      hint: soz.cirodaKullanilanMalIpucu,
    });

    const sectionLabels: Record<FixedSection, string> = {
      personel: soz.personelToplami,
      faturalar: soz.faturaToplami,
      kira: soz.kiraToplami,
      genel: soz.genelToplami,
    };
    for (const { key } of FIXED_SECTIONS) {
      const add = sec(key);
      if (key === "personel") {
        add({
          key: "personnel:net",
          label: soz.personelMaas,
          kind: "auto",
          editable: companyCell,
          hint: soz.personelMaasIpucu,
        });
        add({ key: "personnel:employer", label: PERSONNEL_EXTRA_LABEL, kind: "auto", editable: companyCell, hint: PERSONNEL_EXTRA_HINT });
        // Yemek kartı ve part-time (Faz 5): yalnız bu aylardan birinde işaretli / part-time kişi ya da elle tutar varsa
        if (monthsCalc.some((pm) => pm.cells.has(MEAL_CARD_KEY))) {
          add({ key: MEAL_CARD_KEY, label: MEAL_CARD_ROW_LABEL, kind: "auto", editable: companyCell, hint: MEAL_CARD_HINT });
        }
        if (monthsCalc.some((pm) => pm.cells.has(PART_TIME_KEY))) {
          add({ key: PART_TIME_KEY, label: PART_TIME_ROW_LABEL, kind: "auto", editable: companyCell, hint: PART_TIME_HINT });
        }
      }
      // Bu aylardan en az birinde (verisi olan dönemde) geçerli olan ya da elle tutarı girilmiş kalemler. Şube seçiliyken
      // işletme geneli kalemler (şubesi boş) satır olmaz: "İşletme geneli payı (bilgi)" satırındadır (Faz 5)
      for (const fe of allFixed.filter((f) => f.section === key && !(ds.branchView && (f.branchId ?? null) === null))) {
        const shown =
          fixedKeysWithValue.has(`fixed:${fe.id}`) ||
          months.some((m) => (!firstDataMonth || m >= firstDataMonth) && inRange(fe, m));
        if (!shown) continue;
        add({ key: `fixed:${fe.id}`, fixedId: fe.id, label: fe.name.toLocaleUpperCase("tr-TR"), kind: "auto", editable: true, hint: fe.note ?? undefined });
        if (officialRentGross(fe, 0.2) !== null || stopajKeysWithValue.has(stopajKey(fe.id))) {
          add({
            key: stopajKey(fe.id),
            fixedId: fe.id,
            // Şirkete kirada saklı resmi kira stopaja girmez (officialRentGross): ad yalnız stopajlı kalemler sayılarak
            label: allFixed.filter((f) => officialRentGross(f, 0.2) !== null).length > 1 ? soz.giderStopajiBaslik(fe.name.toLocaleUpperCase("tr-TR")) : soz.kiraStopaji,
            kind: "auto",
            editable: true,
            hint: soz.kiraStopajiIpucu,
          });
        }
      }
      if (key === "genel" && !ds.branchView) {
        for (const k of [...fixedKeysWithValue].filter((k) => !fixedById.has(Number(k.slice(6)))).sort()) {
          add({ key: k, fixedId: Number(k.slice(6)), label: soz.silinmisGider(k.slice(6)), kind: "auto", editable: true, hint: soz.silinmisGiderIpucu });
        }
      }
      for (const r of expenseRows(key)) add(r);
      // Elle hücreler işletme genelidir: şube seçiliyken satır yok, Tümü'de yazılır (Faz 5)
      if (!ds.branchView) for (const r of MANUAL_PNL_ROWS.filter((r) => r.section === key)) add({ key: r.key, label: r.label, kind: "manual", editable: true, hint: r.hint });
      add({ key: `total:${key}`, label: sectionLabels[key], kind: "total", editable: false, strong: true });
    }

    const kom = sec("komisyon");
    // Etiketin oranı: gösterilen ayların hepsinde aynıysa (kasa kartı olan ayda şubenin oranı, olmayanda Ayarlar'daki)
    const posRates = new Set(months.flatMap((m) => posCommission(m)?.parts.map((p) => p.rate) ?? [stOf(m).komisyon]));
    kom({
      key: "commission:pos",
      label: posRates.size === 1 ? soz.bankaPosKomisyonuOran(([...posRates][0] * 100).toLocaleString("tr-TR")) : soz.bankaPosKomisyonu,
      kind: "auto",
      editable: companyCell,
      hint: soz.bankaPosKomisyonuIpucu,
    });
    // Komisyon faturaları işletme genelidir: şube seçiliyken satır yok (Faz 5)
    for (const k of ds.branchView ? [] : [...commSuppliers].sort((a, b) => a.localeCompare(b, "tr-TR"))) {
      kom({ key: k, label: soz.komisyonuBaslik(k.slice("commission:".length).toLocaleUpperCase("tr-TR")), kind: "auto", editable: false, hint: soz.komisyonFaturalarindan });
    }
    kom({ key: "total:komisyon", label: soz.komisyonToplami, kind: "total", editable: false, strong: true });
    // İşletme geneli payı (Faz 5, sahibin kararı 4): yalnız şube seçiliyken, bilgi satırı (kâra girmez). İşletme geneli
    // giderler alanı "Yalnız not" kipindeyse (şube ayrımı parça 6) satır yok: ekranın notu söyler
    if (ds.branchView && !sharedHidden) {
      sec("isletme")({ key: SHARED_KEY, label: SHARED_ROW_LABEL, kind: "info", editable: false, hint: SHARED_ROW_HINT });
    }

    const top = sec("toplam");
    top({ key: "total:cogs", label: soz.satilanMalMaliyeti, kind: "total", editable: false });
    for (const { key, label } of FIXED_SECTIONS) top({ key: `total:${key}`, label: label.toLocaleUpperCase("tr-TR"), kind: "total", editable: false });
    top({ key: "total:komisyon", label: soz.komisyonGiderleri, kind: "total", editable: false });
    top({ key: "total:expenses", label: soz.giderlerGenelToplami, kind: "total", editable: false, strong: true });

    const sonuc = sec("sonuc");
    const pctOf = (r: number) => `%${(r * 100).toLocaleString("tr-TR")}`;
    // Gösterilen ayların oranı (docs/AYARLAR.md): hepsinde aynıysa tek oran, değilse ay ay (ilk ay → son ay)
    const ratesOf = (key: "kdv" | "kdvHizmet") => {
      const vals = [...new Set(months.map((m) => stOf(m)[key]))];
      return vals.length <= 1 ? pctOf(vals[0] ?? st[key]) : soz.ayAyOran(vals.map(pctOf).join(" / "));
    };
    sonuc({
      key: "revenue",
      label: soz.aylikCiroDahil,
      kind: "manual",
      // "Tümü" birden çok kasanın toplamıyken yazılmaz: yazılan tek şubenin ay satırına inerdi (monthTotalsLocked)
      editable: !ds.monthTotalsLocked,
      hint: soz.aylikCiroIpucu(ds.monthTotalsLocked ? ` ${ds.monthLockText ?? MONTH_TOTALS_LOCKED_TEXT}` : ""),
    });
    // Önceki gün iadeleri (PN05): yalnız gösterilen aylardan biri iadeliyse satır ve cümle; iadesiz yılın tablosu bugünkü gibi
    const iadeli = monthsCalc.some((pm) => pm.iade);
    if (iadeli) {
      sonuc({
        key: IADE_NET_KEY,
        label: soz.netCiroDahil,
        kind: "total",
        editable: false,
        hint: soz.netCiroIpucu,
      });
    }
    sonuc({
      key: "revenueNet",
      label: soz.aylikCiroHaric,
      kind: "total",
      editable: false,
      hint: soz.aylikCiroHaricIpucu(ratesOf("kdv"), ratesOf("kdvHizmet"), iadeli ? soz.iadeMatrahiDusuldu : ""),
    });
    // laffogato.net online satışları: yalnız bu aylardan en az biri siteden çekildiyse (çekilmemiş ay boş kalır, 0 değil)
    if (months.some((m) => siteByMonth.has(m))) {
      // Yılın kasası (metinler; geçiş günü boşken "ModPOS", sonra "AsilPOS", iki kasalı yılda ikisi; denetim E-39)
      const yk = periodKasa(months, st.asilposGecisGunu);
      const from = soz.siteKaynagi;
      const vat = (what: string, r: string) => soz.siteKdv(what, r, yk.both);
      sonuc({ key: "site:cafe", label: soz.kafeOnline, sub: soz.siteKdvHaric, kind: "auto", editable: false, hint: soz.kafeOnlineIpucu(yk.short === "Kasa" ? "kasada" : kasaHal(yk.short, "ta"), vat(soz.siparislerin, ratesOf("kdv")), from) });
      sonuc({ key: "site:shop", label: soz.magazaOnline, sub: soz.siteKdvHaric, kind: "auto", editable: false, hint: soz.magazaOnlineIpucu(vat(soz.siparislerin, ratesOf("kdv")), from) });
      sonuc({ key: "site:karaoke", label: soz.karaokeOnOdemeli, sub: soz.siteKdvHaric, kind: "auto", editable: false, hint: soz.karaokeIpucu(vat(soz.rezervasyonlarin, ratesOf("kdvHizmet")), from) });
      sonuc({ key: "revenue:total", label: soz.toplamCiro, kind: "total", editable: false, hint: soz.toplamCiroIpucu(yk.short) });
    }
    sonuc({ key: "total:expenses", label: soz.malVeGiderToplamlari, kind: "total", editable: false });
    sonuc({ key: "profit", label: soz.karZarar, kind: "total", editable: false, strong: true });
    sonuc({ key: "ratio:expenses", label: soz.maliyetOrani, kind: "ratio", editable: false, format: "percent" });

    const oran = sec("oran");
    oran({ key: "ratio:cogs", label: soz.malMaliyeti, kind: "ratio", editable: false, format: "percent" });
    for (const { key, label } of FIXED_SECTIONS) oran({ key: `ratio:${key}`, label: label.toLocaleUpperCase("tr-TR"), kind: "ratio", editable: false, format: "percent" });
    oran({ key: "ratio:komisyon", label: soz.komisyonGiderleri, kind: "ratio", editable: false, format: "percent" });
    oran({ key: "ratio:profit", label: soz.kar, kind: "ratio", editable: false, format: "percent", strong: true });
    return rows;
  }

  /** Bir satırın belirli aydaki değeri (tablo için) */
  function pnlValue(pm: PnlMonthCalc, key: string): PnlCell {
    const c = pm.cells.get(key);
    if (c) return c;
    const v = (value: number | null): PnlCell => ({ value, computed: value, overridden: false });
    // Oranlar bütün cironun (ModPOS + online) payı; online satış yoksa ModPOS cirosuyla aynı
    const rn = pm.revenueTotalNet;
    const r = (x: number) => (rn ? x / rn : null);
    switch (key) {
      case "total:mal":
        return v(pm.purchases);
      case "total:cogs":
        return { ...v(pm.cogs), ...(pm.cogsMethod ? { tag: COGS_METHOD_LABELS[pm.cogsMethod], info: pm.cogsInfo ?? undefined } : {}) };
      case "total:personel":
      case "total:faturalar":
      case "total:kira":
      case "total:genel":
      case "total:komisyon":
        return v(pm.sections[key.slice(6) as FixedSection | "komisyon"]);
      case "total:expenses":
        return v(pm.expenses);
      case "revenue": {
        // Kasa raporlarından gelen ciro hesaplanan değer gibidir: elle yazılan onun üzerine yazılmıştır, boşaltınca kasaya döner
        const info = pm.info;
        return {
          value: pm.revenue,
          computed: info?.kasa?.values.posRevenue ?? null,
          overridden: info?.sources ? info.sources.posRevenue === "manual" : pm.revenue !== null,
        };
      }
      case "revenueNet":
        return v(pm.revenueNet);
      case IADE_NET_KEY: {
        // Net ciro (KDV dahil) = AYLIK CİRO − önceki gün iadeleri (PN05); iadesiz ayda AYLIK CİRO'nun kendisi
        if (pm.revenue === null) return v(null);
        if (!pm.iade) return v(pm.revenue);
        const net = kurus(pm.revenue - pm.iade.total);
        // Motor şubenin para birimini bilmez: yabancı şubede (ds.yabanciKdv) tutar para işaretsiz yazılır (lira işareti
        // şilinin yanında yanlış olurdu; bu hücreyi yabancı tablonun kendisi değil, ham çıktı okur)
        const yaz = (x: number) => (ds.yabanciKdv ? num(x, Number.isInteger(x) ? 0 : 2) : money(x));
        return { ...v(net), info: soz.iadeHesabi(yaz(pm.revenue), yaz(pm.iade.total), pm.iade.count, yaz(net)) };
      }
      case "revenue:total":
        return v(pm.revenueTotalNet);
      case "profit":
        return v(pm.profit);
      case SHARED_KEY:
        // Şube seçiliyken işletme geneli giderlerin toplamı (bilgi; kâra girmez) ve bileşimi
        return { ...v(pm.shared.total), info: sharedInfoText(pm.shared.parts) };
      case "ratio:expenses":
        return v(r(pm.expenses));
      case "ratio:cogs":
        return v(r(pm.cogs));
      case "ratio:personel":
      case "ratio:faturalar":
      case "ratio:kira":
      case "ratio:genel":
      case "ratio:komisyon":
        return v(r(pm.sections[key.slice(6) as FixedSection | "komisyon"]));
      case "ratio:profit":
        return v(r(pm.profit));
      default: {
        // Sabit gider ve stopaj satırının hesapta olmayan hücresi: kalem bu ay aralık dışında (başlamadı ya da bitti) ya da
        // silinmiş, elle girişi de yok. Gelir-gider'de salt okunur (aralık dışı; setPnlCell de yeni tutarı reddeder,
        // fixed-expense-rules.ts). Hücre listesine (pm.cells) eklenmez: vergi ve dışa aktarma onu okur
        const id = fixedIdOfKey(key);
        if (id !== null) {
          const fe = fixedById.get(id);
          if (!fe || !inRange(fe, pm.month)) return { ...v(null), outOfRange: true };
        }
        return v(null);
      }
    }
  }

  return { pnlRowDefs, pnlValue };
}
