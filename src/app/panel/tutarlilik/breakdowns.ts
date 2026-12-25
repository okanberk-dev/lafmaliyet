import type { BreakdownGroup, BreakdownRow } from "@/lib/breakdown";
import { listDaysText, type consistency, type ConsistencyRow } from "@/lib/calc/insights";
import type { Dil } from "@/lib/dil";
import { bicim } from "@/lib/dil/bicim";
import { birimAdi, miktarBirimi } from "@/lib/dil/birim";

import { ratioGuide, severityInfo, severityOf } from "./severity";
import { tutarlilikMetin } from "./tutarlilik-metin";

/** Sayfanın kullandığı tutarlılık hesabı (insights.consistency) */
export type ConsistencyCalc = Pick<ReturnType<typeof consistency>, "rows" | "sales">;

/** Tutarlılık'taki dört özet kartının dökümü */
export interface ConsistencyBreakdowns {
  /** Büyük fark (adet): büyük farklı malzemeler; fark var ve tutarlı olanlar toplama girmeden altta */
  severity: BreakdownGroup[];
  /** Fatura farkı: (alınan − reçeteye göre kullanılan) × birim maliyet, fazla ve az alınan ayrı */
  diff: BreakdownGroup[];
  /** Sayım sapması: (gerçek tüketim − reçeteye göre) × birim maliyet; alım girilmeli ve reçetesiz tüketim altta */
  variance: BreakdownGroup[];
  /** Satış ↔ POS: ürün listesi − indirimler − POS ciro raporu = fark */
  sales: BreakdownGroup[];
}

/** Tabloda o malzemeyi süzen bağlantı (aynı sayfa; pencere kapanır, tablo süzülür) */
export const tableHref = (month: string, name: string) => `/panel/tutarlilik?ay=${month}&ara=${encodeURIComponent(name)}#malzeme-tablosu`;

/** Miktar: gram ve mililitre tam, adet ve dilim bir ondalıkla (tablodaki gibi birimiyle) */
const amountOf = (v: number, unit: string, dil: Dil) => miktarBirimi(bicim(dil).num(v, unit === "gr" || unit === "ml" ? 0 : 1), unit, dil);

/** Oran yazısı: "2,35×"; ay içinde hiç kullanılmadığı hâlde alım varsa "Kullanım yok" */
function ratioText(r: ConsistencyRow, dil: Dil): string {
  if (r.ratio !== null) return `${bicim(dil).num(r.ratio, 2)}×`;
  return r.purchased !== null && r.purchased > 0 && !r.usage ? tutarlilikMetin(dil).kullanimYok : "–";
}

/** Bölümdeki eksi kalem varsa pay sütunu anlamsız (payda net toplam olur) */
export function hasNegative(groups: BreakdownGroup[]): boolean {
  return groups.some((g) => !g.apart && g.rows.some((r) => r.amount < 0));
}

/** Yazılar ve sayılar kişinin dilinde; satır, sıra, tutar ve bağlantı dile bakmaz */
export function consistencyBreakdowns(c: ConsistencyCalc, month: string, dil: Dil = "tr"): ConsistencyBreakdowns {
  const soz = tutarlilikMetin(dil);
  const { num, tlUnit } = bicim(dil);
  const derece = severityInfo(dil);
  const rehber = ratioGuide(dil);
  const miktar = (v: number | null, r: ConsistencyRow) => amountOf(v ?? 0, r.ingredient.unit, dil);
  const href = (r: ConsistencyRow) => tableHref(month, r.ingredient.name);

  // ---------------------------------------------------------------- Büyük fark (adet)
  // Her malzeme 1 sayılır, yanında oranı yazar; en çok sapan en üstte (kullanılmadan alınan en başta, ne alınan ne
  // kullanılan en sonda). Eşit sırada büyük fark tutarı, sonra ad.
  const rank = (r: ConsistencyRow) => r.ratio ?? ((r.purchased ?? 0) > 0 && !r.usage ? Infinity : -Infinity);
  const severityRows = (sev: "big" | "diff" | "ok", tone: BreakdownRow["tone"]): BreakdownRow[] =>
    c.rows
      .filter((r) => severityOf(r) === sev)
      .sort(
        (a, b) =>
          (rank(a) === rank(b) ? 0 : rank(b) - rank(a)) ||
          (b.diffAmount ?? 0) - (a.diffAmount ?? 0) ||
          a.ingredient.name.localeCompare(b.ingredient.name, "tr"),
      )
      .map((r) => ({
        key: `${sev}:${r.ingredient.id}`,
        label: r.ingredient.name,
        sub: soz.alinanReceteye(miktar(r.purchased, r), miktar(r.usage, r)),
        amount: 1,
        display: ratioText(r, dil),
        tone,
        href: href(r),
      }));
  const severity: BreakdownGroup[] = [
    { key: "big", label: `${derece.big.label} (${derece.big.range})`, note: soz.receteFireYaDa(rehber.bottles), rows: severityRows("big", "bad") },
    { key: "diff", label: `${derece.diff.label} (${derece.diff.range})`, note: soz.stokVeyaFireOlabilir, apart: true, rows: severityRows("diff", "warn") },
    { key: "ok", label: `${derece.ok.label} (${derece.ok.range})`, note: rehber.below1, apart: true, rows: severityRows("ok", "good") },
  ];

  // ---------------------------------------------------------------- Fatura farkı (₺)
  const priced = c.rows.filter((r) => r.diffAmount !== null);
  const diffRow = (r: ConsistencyRow): BreakdownRow => ({
    key: `diff:${r.ingredient.id}`,
    label: r.ingredient.name,
    sub: soz.alinanReceteyeBirim(miktar(r.purchased, r), miktar(r.usage, r), tlUnit(r.unitCost), birimAdi(r.ingredient.unit, dil, 1)),
    amount: r.diffAmount ?? 0,
    href: href(r),
  });
  const diff: BreakdownGroup[] = [
    { key: "fazla", label: soz.recetedenFazlaAlinan, rows: priced.filter((r) => (r.diffAmount ?? 0) > 0).map(diffRow) },
    {
      key: "az",
      label: soz.recetedenAzAlinan,
      note: soz.alinandanFazlasiOncekiAyin,
      rows: priced.filter((r) => (r.diffAmount ?? 0) < 0).map(diffRow),
    },
  ];

  // ---------------------------------------------------------------- Sayım sapması (₺)
  const complete = c.rows.filter((r) => r.stock === "complete");
  const varianceRow = (r: ConsistencyRow): BreakdownRow => ({
    key: `var:${r.ingredient.id}`,
    label: r.ingredient.name,
    sub: soz.gercekReceteye(r.inRecipe ? "" : soz.recetedeYokOn, miktar(r.actualUsage, r), miktar(r.usage, r)),
    amount: r.varianceAmount ?? 0,
    href: href(r),
  });
  const needs = c.rows.filter((r) => r.stock === "needsPurchase").sort((a, b) => a.ingredient.name.localeCompare(b.ingredient.name, "tr"));
  const held = c.rows.filter((r) => r.stock === "held").sort((a, b) => a.ingredient.name.localeCompare(b.ingredient.name, "tr"));
  const rejected = c.rows.filter((r) => r.stock === "rejected").sort((a, b) => a.ingredient.name.localeCompare(b.ingredient.name, "tr"));
  // insights.consistency'deki "reçetesiz tüketim" ile aynı süzgeç ve tutar (kartın alt satırı)
  const unreciped = c.rows.filter((r) => !r.inRecipe && r.stockDrop !== null && r.stockDrop + (r.purchased ?? 0) > 0);
  const variance: BreakdownGroup[] = [
    {
      key: "fazla",
      label: soz.recetedenFazlaTuketilen,
      note: soz.fireIkramPorsiyonKacagi,
      rows: complete.filter((r) => (r.varianceAmount ?? 0) > 0).map(varianceRow),
    },
    { key: "az", label: soz.recetedenAzTuketilen, rows: complete.filter((r) => (r.varianceAmount ?? 0) < 0).map(varianceRow) },
    {
      key: "eksik",
      label: soz.alimGirilmeli,
      note: soz.ikiAyiSayilmisAma,
      apart: true,
      display: soz.malzemeSayisi(num(needs.length)),
      rows: needs.map((r) => ({
        key: `eksik:${r.ingredient.id}`,
        label: r.ingredient.name,
        sub: soz.sayimAraligi(miktar(r.opening, r), miktar(r.closing, r)),
        amount: 0,
        display: soz.alimYok,
        tone: "warn" as const,
        href: href(r),
      })),
    },
    {
      key: "onay",
      label: soz.fiyatOnayiBekliyor,
      note: soz.buAyinBirFaturasinin,
      apart: true,
      display: soz.malzemeSayisi(num(held.length)),
      rows: held.map((r) => ({
        key: `onay:${r.ingredient.id}`,
        label: r.ingredient.name,
        sub: soz.faturaSayimAraligi(num(r.held?.invoices ?? 0), miktar(r.opening, r), miktar(r.closing, r)),
        amount: 0,
        display: soz.onayda,
        tone: "warn" as const,
        href: href(r),
      })),
    },
    {
      key: "reddedilen",
      label: soz.reddedilenGirmedi,
      note: soz.buAyinFiyatiReddedilen,
      apart: true,
      display: soz.malzemeSayisi(num(rejected.length)),
      rows: rejected.map((r) => ({
        key: `reddedilen:${r.ingredient.id}`,
        label: r.ingredient.name,
        sub: soz.faturaSayimAraligi(num(r.rejected?.invoices ?? 0), miktar(r.opening, r), miktar(r.closing, r)),
        amount: 0,
        display: soz.alimiYazin,
        tone: "warn" as const,
        href: href(r),
      })),
    },
    {
      key: "recetesiz",
      label: soz.recetesizTuketim,
      note: soz.hicbirRecetedeOlmayipStoktan,
      apart: true,
      rows: unreciped.map((r) => ({
        key: `recetesiz:${r.ingredient.id}`,
        label: r.ingredient.name,
        sub: soz.stoktanDusen(miktar(r.stockDrop, r), r.purchased !== null ? soz.alinanEk(miktar(r.purchased, r)) : soz.alimGirilmemisEk),
        amount: ((r.stockDrop ?? 0) + (r.purchased ?? 0)) * r.unitCost,
        href: href(r),
      })),
    },
  ];

  // ---------------------------------------------------------------- Satış ↔ POS (₺)
  const s = c.sales;
  const salesHref = `/panel/satislar?ay=${month}`;
  // Liste kasa raporlarından kısa bir dönemi kapsıyorsa (süren ayda yapıştırılan liste) indirim ve POS o dönemin
  const period = s.listPeriod ? soz.kasaRaporlari(listDaysText(s.listPeriod, dil)) : soz.ayBilgileri;
  const sales: BreakdownGroup[] = s.hasLines
    ? [
        {
          key: "hesap",
          label: soz.hesaplananCiro,
          rows: [
            { key: "liste", label: soz.urunListesiToplami, sub: soz.posUrunListesiIndirim, amount: s.listTotal, href: `${salesHref}#satirlar` },
            {
              key: "indirim",
              label: soz.yoneticiIndirimleri,
              // AsilPOS'un satırları indirimden sonradır: yalnız ModPOS listesi günlerinin indirimi (engine listDiscounts)
              sub: s.asilposLines ? soz.asilposHaric(period) : period,
              amount: -s.discounts,
              href: salesHref,
            },
          ],
        },
        {
          key: "pos",
          label: soz.posCiroRaporu,
          noSubtotal: s.pos === null,
          rows: [
            s.pos === null
              ? { key: "pos", label: soz.posCiroRaporu, sub: soz.ayBilgileri, amount: 0, display: soz.girilmedi, tone: "warn", href: salesHref }
              : { key: "pos", label: soz.posCiroRaporuDusulur, sub: period, amount: -s.pos, href: salesHref },
          ],
        },
        {
          key: "odenmez",
          label: soz.ciroyaGirmeyen,
          note: soz.satisListesineDahilDegil,
          apart: true,
          noSubtotal: true,
          rows: [
            { key: "odenmez", label: soz.odenmezSahipPersonelTuketimi, sub: soz.ayBilgileri, amount: s.offRevenue, href: salesHref },
            { key: "odenmez-maliyet", label: soz.odenmezlerinTahminiMalzemeMaliyeti, sub: soz.tutarKdvOrtalamaMaliyet, amount: s.offRevenueCost },
          ],
        },
      ]
    : [];

  return { severity, diff, variance, sales };
}
