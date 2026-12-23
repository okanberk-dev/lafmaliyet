import "server-only";

import { and, asc, eq, gte, lte } from "drizzle-orm";

import { iadelerOf, iadelerOkunamadiOf, iadeVar } from "@/lib/asilpos/iadeler";
import { hasFeature, mobilParaAcik } from "@/lib/branch-features";
import { anaParaSubesi, type BranchRow } from "@/lib/branches";
import { businessDate } from "@/lib/cash-report";
import { isAsilposDay } from "@/lib/asilpos/switch";
import { monthLastDay } from "@/lib/closed-period";
import { paraBicimi } from "@/lib/format";
import { sumKurus } from "@/lib/money";
import {
  buildYabanciAylikWorkbook,
  yabanciAylikDosyaAdi,
  type YabanciAylikVeri,
  type YabanciGun,
  type YabanciIade,
  type YabanciOdemeler,
  type YabanciVergiSatiri,
  zOdemeleri,
} from "@/lib/muhasebe/yabanci-aylik";
import { isTuruOf } from "@/lib/sube-tipi";
import { getDb, schema as s } from "@/server/db";
import { switchDayOf } from "@/server/pos/tills";
import { ayinStokCikislari } from "@/server/perakende/stok-belgesi";

/*
 * Yabancı şubenin aylık muhasebe dosyasının verisi (KP-50, PN11; çalışma kitabı src/lib/muhasebe/yabanci-aylik.ts). Yalnız
 * TEK şube ve yalnız para birimi Türk lirası olmayan şube: Türk lirası şubesi (Tuzla, Marina) ve "Tümü" burada reddedilir
 * (uç da reddeder: src/app/api/muhasebe/yabanci-aylik/route.ts); Türkiye'nin muhasebe paketi (./paket.ts) değişmez. Okunan
 * her satır şubenin kimliğiyle süzülür: başka şubenin ve Türk lirasının tutarı dosyaya giremez.
 *
 * Kaynak kasanın günüdür (pos_day_reports): Z toplamı, ödemeler, vergi dökümü (`z.vat`, kod ve oran başına) ve önceki gün
 * iadeleri (`iadeler`, iadenin yapıldığı gün). Kasa raporu (cash_reports) okunmaz: dosyadaki her tutar kasanın Z'siyle
 * aynıdır. Şubenin AsilPOS'a geçiş gününden önceki gün denemedir (panelin her yerindeki kural, isAsilposDay; geçiş günü
 * boşken her gün öyle): satışı, vergisi ve iadesi dosyaya girmez, dosya sayısını yazar. Stok çıkışları mağaza stok belgelerinden (adet; tutar yok), stok belgesinin veri katmanıyla ve yalnız perakende
 * şubede (src/server/perakende/stok-belgesi.ts ayinStokCikislari): bu dosya stok ve katalog tablolarını kendisi okumaz.
 */

/** Dosya verilemez: metin kullanıcıya dönüktür, uç `status` ile düz metin döner */
export class YabanciAylikRet extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404 | 409,
  ) {
    super(message);
  }
}

/** Türk lirası şubesinin metni (uç 409 ile verir) */
export const turkLirasiSubesiMetni = (ad: string) =>
  `${ad} Türk lirasıyla çalışıyor: aylık muhasebe dosyası para birimi Türk lirası olmayan şube içindir. Bu şubenin dosyası Ayarlar › Muhasebe paketi'nde.`;

const BOS: YabanciOdemeler = { cash: 0, card: 0, mobile: 0, other: 0, mealCard: 0, online: 0 };

/** Vergi satırları: kod yoksa null (kodsuz şube), tutarlar olduğu gibi */
const vergiSatirlari = (xs: readonly { rate: number; code?: string; base: number; vat: number }[]): YabanciVergiSatiri[] =>
  xs.map((v) => ({ code: v.code ?? null, rate: v.rate, base: v.base, vat: v.vat }));

/** İadenin ödeme türleri: yolun Z alanına göre; mobil para `kind: mobil` (Diğer'den ayrı) */
function iadeOdemeleri(payments: readonly { zField: string; kind?: string; amount: number }[]): YabanciOdemeler {
  const yol = (p: { zField: string; kind?: string }): keyof YabanciOdemeler =>
    p.kind === "mobil" ? "mobile" : p.zField === "cash" ? "cash" : p.zField === "card" ? "card" : p.zField === "meal_card" ? "mealCard" : p.zField === "online" ? "online" : "other";
  const out = { ...BOS };
  for (const k of Object.keys(out) as (keyof YabanciOdemeler)[]) out[k] = sumKurus(payments.filter((p) => yol(p) === k).map((p) => p.amount));
  return out;
}

/** Ayın gün sınırları (YYYY-AA-GG) */
const ayGunleri = (month: string) => ({ from: `${month}-01`, to: monthLastDay(month) });

/**
 * Şubenin ayının verisi. `branch` kütükten (listBranches) okunmuş tek şube; Türk lirası şubesinde ya da tanınmayan para
 * biriminde reddeder (dosya hiç kurulmaz)
 */
export async function loadYabanciAylik(branch: BranchRow, month: string, now = new Date()): Promise<YabanciAylikVeri> {
  if (anaParaSubesi(branch)) throw new YabanciAylikRet(turkLirasiSubesiMetni(branch.name), 409);
  if (!paraBicimi(branch.currency).bilinen) throw new YabanciAylikRet(`${branch.name} şubesinin para birimi (${branch.currency}) panelde tanınmıyor: dosya verilemez.`, 409);
  const db = getDb();
  const { from, to } = ayGunleri(month);
  const perakende = isTuruOf(branch.businessType) === "perakende";
  const gelen = await db
    .select({ date: s.posDayReports.date, z: s.posDayReports.z, payments: s.posDayReports.payments, iadeler: s.posDayReports.iadeler })
    .from(s.posDayReports)
    .where(and(eq(s.posDayReports.branchId, branch.id), gte(s.posDayReports.date, from), lte(s.posDayReports.date, to)))
    .orderBy(asc(s.posDayReports.date));
  const gecisGunu = await switchDayOf(branch.id, db);
  const gunler = gelen.filter((g) => isAsilposDay(g.date, gecisGunu));
  const denemeGunu = gelen.length - gunler.length;

  const days: YabanciGun[] = [];
  const iadeler: YabanciIade[] = [];
  const iadeOkunamadi: string[] = [];
  const mobileNames = new Set<string>();
  for (const g of gunler) {
    const z = g.z;
    const payments = g.payments ?? [];
    for (const p of payments) if (p.kind === "mobil") mobileNames.add(p.name);
    const { pay, over } = zOdemeleri(z, payments);
    days.push({
      date: g.date,
      zNo: z.zNo,
      receipts: z.receipts,
      sales: z.zTotal,
      discounts: z.discounts,
      vat: Array.isArray(z.vat) ? vergiSatirlari(z.vat) : null,
      pay,
      ...(over ? { mobileOver: true as const } : {}),
    });
    // Önceki gün iadeleri (PN05'in kuralı, src/lib/asilpos/iadeler.ts iadeAlani): blok belge listesi çıkarılmış okunur;
    // okunamayan işaret ve sayılmayan blok düşülmez, okunamayan Özet'te söylenir
    if (iadelerOkunamadiOf(g.iadeler) !== null) {
      iadeOkunamadi.push(g.date);
      continue;
    }
    if (!g.iadeler || typeof g.iadeler !== "object") continue;
    const b = iadelerOf({ ...g.iadeler, docs: [] });
    if (!iadeVar(b)) continue;
    iadeler.push({ date: g.date, count: b.count, total: b.total, pay: iadeOdemeleri(b.payments), vat: vergiSatirlari(b.vat) });
  }

  return {
    month,
    branch: { id: branch.id, name: branch.name, country: branch.country ?? "", currency: branch.currency ?? "", locale: branch.locale ?? null },
    createdAt: now,
    ...(month === businessDate(now).slice(0, 7) ? { ayBitmedi: true as const } : {}),
    ...(denemeGunu ? { deneme: { gun: denemeGunu, gecisGunu } } : {}),
    days,
    iadeler,
    iadeOkunamadi,
    mobileNames: [...mobileNames].sort((a, b) => a.localeCompare(b)),
    mobileOn: mobilParaAcik(branch),
    // Stok çıkışları stok belgesinin veri katmanından, yalnız perakende şubede (kafe şubesinde stok belgesi olmaz: şube
    // profili kilidi belgesi olan şubenin iş türünü değiştirmez); kafede sorgu yok
    stok: { acik: perakende && hasFeature(branch, "stok"), satirlar: perakende ? await ayinStokCikislari(branch.id, month) : [] },
  };
}

/** Şubenin ayının dosyası (.xlsx) */
export async function yabanciAylikDosya(branch: BranchRow, month: string, now = new Date()): Promise<{ bytes: Uint8Array; filename: string; data: YabanciAylikVeri }> {
  const data = await loadYabanciAylik(branch, month, now);
  const buffer = await buildYabanciAylikWorkbook(data).xlsx.writeBuffer();
  return { bytes: new Uint8Array(buffer as ArrayBuffer), filename: yabanciAylikDosyaAdi(data), data };
}
