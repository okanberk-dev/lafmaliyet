import { ESKI_KASA } from "@/lib/asilpos/kasa-adi";
import { withRemainder, type BreakdownGroup, type BreakdownRow } from "@/lib/breakdown";
import type { PnlMonthCalc, PnlRowDef } from "@/lib/calc/engine";
import type { Role } from "@/lib/constants";
import type { Dil } from "@/lib/dil";
import { bicim } from "@/lib/dil/bicim";
import { pnlSatirAdiEN } from "@/lib/calc/engine/pnl-motor-ceviri";
import { openableHref } from "@/lib/roles";

import { gelirGiderMetin } from "./gelir-gider-metin";
import type { GridSection } from "./pnl-grid";

/** Büyük harfli satır adlarını ("PERSONEL MAAŞ") cümle düzenine çevirir; kısaltmalar büyük kalır */
const ACRONYMS = ["POS", "SGK", "KDV", "AVM"]; // dil-sabit: Türkçe satır adlarının kısaltmaları
export function sentenceCase(s: string): string {
  let out = s.toLocaleLowerCase("tr-TR");
  // Kısaltmalar önce: ad bir kısaltmayla başlasa da ("KDV …") doğru kalır
  for (const a of ACRONYMS) out = out.replace(new RegExp(`(^|[^\\p{L}])${a.toLocaleLowerCase("tr-TR")}(?![\\p{L}])`, "gu"), `$1${a}`);
  return out.charAt(0).toLocaleUpperCase("tr-TR") + out.slice(1);
}

/**
 * Gelir-gider satırının görünen adı (tablo, kart dökümleri, Genel bakış'taki faturaya göre kâr): tedarikçi ve sabit
 * gider adları girildiği gibi, diğerleri cümle düzeninde. `fixedNames`: "fixed:<id>" → sabit giderin adı. İngilizcede
 * motorun satır adı katalogdan (pnl-motor-ceviri.ts); kişinin yazdığı ad çevrilmez
 */
export function pnlRowLabel(def: Pick<PnlRowDef, "key" | "label">, fixedNames: ReadonlyMap<string, string>, dil: Dil = "tr"): string {
  const soz = gelirGiderMetin(dil);
  if (def.key.startsWith("purchase:")) return def.key.slice("purchase:".length);
  if (def.key.startsWith("commission:") && def.key !== "commission:pos") return soz.komisyonu(def.key.slice("commission:".length));
  if (dil === "en") {
    const ad = pnlSatirAdiEN(def, fixedNames.get(`fixed:${def.key.slice(def.key.indexOf(":") + 1)}`));
    if (ad !== null) return ad;
  }
  return fixedNames.get(def.key) ?? sentenceCase(def.label);
}

/** Yılın ay hesaplarından dökümün kullandıkları (online satış laffogato.net'ten; çekilmemiş ayda yok) */
export type YearMonthCalc = Pick<PnlMonthCalc, "opening" | "closing" | "cogs" | "sections" | "revenueNet"> & Partial<Pick<PnlMonthCalc, "site">>;

/** Ciro dökümünün ay hesabından kullandıkları (açık gün: Satışlar'a girilen, girilmediyse null) */
export type RevenueMonthCalc = Pick<PnlMonthCalc, "month" | "revenue" | "revenueNet"> &
  Partial<Pick<PnlMonthCalc, "site">> & { info?: { openDays: number | null } | undefined };

/** Ayın KDV hariç cirosu: ModPOS + laffogato.net online satışı */
const monthRevenue = (c: Pick<PnlMonthCalc, "revenueNet"> & Partial<Pick<PnlMonthCalc, "site">>) => (c.revenueNet ?? 0) + (c.site?.total ?? 0);

/**
 * Yıl cirosu kartının dökümü: ay ay ciro (KDV hariç; ModPOS + laffogato.net online satışı), takvim sırasıyla; aya
 * dokununca Satışlar'da o ay açılır. Kalemler kartın rakamını (cirosu girilmiş ayların KDV hariç cirosu toplamı,
 * yearTotals) tutar. Gideri, açık günü ya da online satışı olup POS cirosu girilmemiş aylar toplama girmeyen ayrı
 * bölümde. `calcs` bu aya kadarki aylar (sonrakiler sayfada kesilir). `role` bakanın rolü: Satışlar'ı açamayan role
 * aylar bağlantısızdır, "Satışlar'da ciro girilir" de denmez (src/lib/roles.ts › openableHref).
 */
export function revenueBreakdown(calcs: RevenueMonthCalc[], activeMonths: string[], role: Role = "admin", dil: Dil = "tr"): BreakdownGroup[] {
  const soz = gelirGiderMetin(dil);
  const { monthLabel, num, tl } = bicim(dil);
  const days = (c: RevenueMonthCalc) => (c.info?.openDays ? soz.acikGunSayisi(num(c.info.openDays)) : null);
  const link = (href: string) => {
    const open = openableHref(role, href);
    return open ? { href: open } : {};
  };
  const canEnter = openableHref(role, "/panel/satislar") !== null;
  // POS cirosu girilmemiş ay yıl toplamına girmez (yearTotals): online satışı olsa da bu bölümde, kâra girmeden
  const missing = calcs.filter((c) => c.revenueNet === null && (activeMonths.includes(c.month) || c.site));
  return [
    {
      key: "ciro",
      rows: calcs
        .filter((c) => c.revenueNet !== null)
        .map((c) => ({
          key: c.month,
          label: monthLabel(c.month),
          sub: [
            c.revenueNet !== null ? soz.posCirosu(tl(c.revenue)) : soz.posCirosuYok,
            c.site ? soz.onlineCiro(tl(c.site.total)) : null,
            days(c),
          ]
            .filter(Boolean)
            .join(" · "),
          amount: monthRevenue(c),
          ...link(`/panel/satislar?ay=${c.month}`),
          // Sıfır girilen ay da görünsün: cirosu girilmemiş aydan ayrı
          ...(monthRevenue(c) === 0 ? { display: tl(0) } : {}),
        })),
    },
    {
      key: "girilmedi",
      label: soz.cirosuzAylar,
      note: soz.cirosuzNot(canEnter ? soz.cirosuzDokun : ""),
      apart: true,
      noSubtotal: true,
      rows: missing.map((c) => ({
        key: c.month,
        label: monthLabel(c.month),
        sub: [c.site ? soz.onlineKaraGirmedi(tl(c.site.total)) : null, days(c)].filter(Boolean).join(" · ") || undefined,
        amount: 0,
        display: soz.girilmedi,
        tone: "warn" as const,
        ...link(`/panel/satislar?ay=${c.month}#m-pos`),
      })),
    },
  ];
}

/** Satılan mal maliyetinden sonraki gider bölümleri (tablodaki sırayla) */
const EXPENSE_SECTIONS = [
  { key: "personel", ad: "personelGiderleri" },
  { key: "faturalar", ad: "faturalar" },
  { key: "kira", ad: "kira" },
  { key: "genel", ad: "genelGiderler" },
  { key: "komisyon", ad: "komisyonGiderleri" },
] as const;

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/**
 * Gelir-gider kartlarının yıl dökümü, tablonun satırlarından (yıl toplamı sütunu): giderler bölüm bölüm, satılan mal
 * maliyeti (mal alışları + stok devri) ve kâr (ciro − bölüm giderleri). Her bölüm ay hesaplarının toplamını tutar:
 * tabloda satırı olmayan bir tutar (ör. eski bir elle giriş) "Diğer" kalemi olur, döküm kartla aynı toplamı verir.
 */
export function yearBreakdowns(
  sections: GridSection[],
  calcs: YearMonthCalc[],
  /** Ayların kasası (src/lib/asilpos/kasa.ts periodKasa; geçiş günü boşken ModPOS) */
  kasa: string = ESKI_KASA,
  dil: Dil = "tr",
): { cogs: BreakdownGroup[]; expenses: BreakdownGroup[]; profit: BreakdownGroup[] } {
  const soz = gelirGiderMetin(dil);
  const rowsOf = (key: string): BreakdownRow[] =>
    (sections.find((s) => s.key === key)?.rows ?? [])
      .filter((r) => r.def.kind !== "total" && r.total !== null)
      .map((r) => ({ key: r.def.key, label: r.def.label, sub: r.def.sub, amount: r.total ?? 0 }));
  const cogsRows = withRemainder(
    [
      ...rowsOf("mal"),
      { key: "stock:change", label: soz.stokDevri, sub: soz.devirEksiStok, amount: sum(calcs.map((c) => c.opening - c.closing)) },
    ],
    sum(calcs.map((c) => c.cogs)),
    soz.diger,
    "cogs:other",
  );
  const expenses: BreakdownGroup[] = [
    { key: "cogs", label: soz.satilanMalMaliyeti, rows: cogsRows },
    ...EXPENSE_SECTIONS.map(({ key, ad }) => ({
      key,
      label: soz[ad],
      rows: withRemainder(rowsOf(key), sum(calcs.map((c) => c.sections[key])), soz.digerSatirsiz, `${key}:other`),
    })),
  ];
  const revenueNet = sum(calcs.map((c) => c.revenueNet ?? 0));
  // laffogato.net online satışı: yalnız çekilmiş aylar (KDV hariç), ayrı gelir satırları
  const online = calcs.some((c) => c.site);
  const siteRow = (key: "cafe" | "shop" | "karaoke", label: string): BreakdownRow => ({
    key: `site:${key}`,
    label,
    sub: soz.siteKdvHaric,
    amount: sum(calcs.map((c) => c.site?.[key] ?? 0)),
  });
  return {
    cogs: [{ key: "cogs", rows: cogsRows }],
    expenses,
    // Kâr: önce ciro, sonra bölüm giderleri eksi olarak, büyükten küçüğe
    profit: [
      {
        key: "gelir",
        label: soz.gelir,
        rows: [
          { key: "revenueNet", label: online ? soz.kasaCirosu(kasa) : soz.ciroKdvHaric, amount: revenueNet },
          ...(online ? [siteRow("cafe", soz.kafeOnline), siteRow("shop", soz.magazaOnline), siteRow("karaoke", soz.karaoke)] : []),
        ],
      },
      {
        key: "gider",
        label: soz.giderler,
        rows: expenses.map((g) => ({ key: g.key, label: g.label ?? g.key, amount: -sum(g.rows.map((r) => r.amount)) })).sort((a, b) => a.amount - b.amount),
      },
    ],
  };
}
