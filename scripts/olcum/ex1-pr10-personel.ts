// EX1 PR 10: hesap kuralı sürümü 3'ün (personel maliyeti yasal bordrodan) Aralık etkisi (SALT OKUR ölçüm; plan:
// lafmaliyet-ekler/ex1-plan.md › "PR 10").
//
// Bu betik hiçbir şey yazmaz. Yalnız bu bilgisayardaki bir veritabanına bağlanır (localhost / 127.0.0.1 / ::1; başka adres
// reddedilir), bağlantıyı salt okur açar (default_transaction_read_only=on, `show transaction_read_only` ile doğrulanır) ve
// yalnız SELECT çalıştırır. Kopyanın şeması geride olabilir: uygulamanın yükleyicisi kullanılmaz, yalnız personel, maaş
// değişiklikleri, ay bilgisi, kasa raporlarının cirosu, ayarlar ve bordronun saklı ayarı okunur; motor (createModel) bunlarla
// kurulur ve aynı ay sürüm 2 ile sürüm 3'te hesaplanır.
//
// Ölçülen: Aralık 2026'da (ya da AY) Tuzla, Marina ve Tümü için kişi kişi tam ay personel maliyeti sürüm 2 ile sürüm 3
// arasındaki fark. Kişi adı yazdırılmaz ("Kişi 1..n", personel kimliği sırasıyla). Canlıdaki ay ayarları kopyada yoksa
// (setting_versions) komut satırından verilir: İŞVEREN_SGK (varsayılan 0,1975: sahibin Aralık 2026'dan girdiği oran).
//
// Çalıştırma: DATABASE_URL=postgres://localhost/lm_p1_prova_yedek npx tsx scripts/olcum/ex1-pr10-personel.ts [AY] [İŞVEREN_SGK]
// Çıktı stdout'a markdown.

import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { parsePayrollSettings } from "../../src/lib/bordro/settings";
import { createModel, type Model } from "../../src/lib/calc/engine";
import type { Dataset, Month, Staff, StaffVersion } from "../../src/lib/calc/types";
import { settingsFromRows } from "../../src/lib/constants";
import { num } from "../../src/lib/format";
import { kurus, sumKurus } from "../../src/lib/money";
import { BASE_MONTH, CALC_VERSION_KEY, settingsAt, type SettingVersion } from "../../src/lib/month-settings";
import { SALT_OKUR_BAGLANTI, yerelAdresMi } from "./ex1-fark";

export interface PersonelGirdisi {
  ay: string;
  ayarSatirlari: { key: string; value: unknown }[];
  /** Kopyadaki ay bazlı ayarlar (yoksa boş) ve canlıdaki eksik ay ayarı (ör. işveren SGK) */
  ayAyarlari: SettingVersion[];
  personel: Staff[];
  maasDegisiklikleri: StaffVersion[];
  /** Şube → ay → ciro (KDV dahil): ilk satış ayı için */
  ciro: Record<string, Record<string, number>>;
  bordroAyari: unknown;
}

export interface KisiSatiri {
  kisi: string;
  sube: string;
  net: number;
  ilkAy: string;
  surum2: number;
  surum3: number;
  brut3: number;
}

const BOS = { ingredients: [], categories: [], products: [], recipeItems: [], salesLines: [], invoices: [], fixedExpenses: [], pnlEntries: [], stockCounts: [], stockExtras: [], purchaseQuantities: [] };

/** Saf hesap: verilen ayda sürüm 2 ve sürüm 3 modelleri; görünüm "Tümü" ya da bir şube */
export function personelOlc(g: PersonelGirdisi, gorunum: string | null): { satirlar: KisiSatiri[]; toplam2: number; toplam3: number; varsayim: string[] } {
  const base = settingsFromRows(g.ayarSatirlari);
  const subeler = Object.keys(g.ciro).sort();
  const aylar = [...new Set(Object.values(g.ciro).flatMap((x) => Object.keys(x)))].sort();
  const ayOf = (sube: string, m: string): Month => ({ month: m, openDays: 0, posRevenue: g.ciro[sube]?.[m] ?? 0, discounts: 0, offRevenue: 0, note: null });
  const tumu: Month[] = aylar.map((m) => ({ ...ayOf("", m), posRevenue: subeler.reduce((a, s) => a + (g.ciro[s][m] ?? 0), 0), byBranch: Object.fromEntries(subeler.map((s) => [s, ayOf(s, m)])) }));
  const months: Month[] = gorunum === null ? tumu : aylar.map((m) => ayOf(gorunum, m));
  const personel = gorunum === null ? g.personel : g.personel.filter((x) => (x.branchId ?? "tuzla") === gorunum);
  const modelOf = (surum: number): Model => {
    const v: SettingVersion[] = [
      ...g.ayAyarlari.filter((x) => x.key !== CALC_VERSION_KEY),
      { key: CALC_VERSION_KEY, branchId: "", fromMonth: BASE_MONTH, value: 1 },
      { key: CALC_VERSION_KEY, branchId: "", fromMonth: g.ay, value: surum },
    ];
    const ds: Dataset = {
      ...BOS,
      settings: settingsAt(base, v, g.ay),
      settingsBase: base,
      settingVersions: v,
      months,
      staff: personel,
      staffVersions: g.maasDegisiklikleri,
      currentMonth: g.ay,
      payrollSettings: (({ periodStart, overrides }) => ({ periodStart, overrides }))(parsePayrollSettings(g.bordroAyari)),
      // Şube görünümünde Tümü'nün ay bilgisi de (yükleyicinin companyMonths'u): işe başlama ayı boş kişi işletmenin ilk satış ayından
      ...(gorunum === null ? {} : { branchView: { id: gorunum, name: gorunum, kind: "fiziksel" as const }, companyMonths: tumu }),
    } as unknown as Dataset;
    return createModel(ds);
  };
  const m2 = modelOf(2);
  const m3 = modelOf(3);
  const r2 = m2.personnelFor(g.ay).rows;
  const r3 = m3.personnelFor(g.ay).rows;
  const sira = [...g.personel].sort((a, b) => a.id - b.id).map((x) => x.id);
  const satirlar = r3.map((r) => {
    const x = g.personel.find((p) => p.id === r.staff.id)!;
    const ilk = m3.legalInputOf(x, g.ay) ? (x.startMonth ?? "boş (işletmenin ilk satış ayı)") : "—";
    return {
      kisi: `Kişi ${sira.indexOf(r.staff.id) + 1}`,
      sube: r.staff.branchId ?? "tuzla",
      net: r.staff.kind === "part_time" ? 0 : r.staff.netSalary,
      ilkAy: ilk,
      surum2: r2.find((y) => y.staff.id === r.staff.id)!.total,
      surum3: r.total,
      brut3: r.gross,
    };
  });
  return {
    satirlar,
    toplam2: r2.reduce((a, r) => a + r.total, 0),
    toplam3: sumKurus(r3.map((r) => r.total)),
    varsayim: m3.legalStartAssumed(g.ay).map((x) => `Kişi ${sira.indexOf(x.id) + 1}`),
  };
}

/** Yerel kopyaya salt okur bağlanır ve girdiyi okur (yazmaz) */
export async function girdiOku(url: string, ay: string, isverenSgk: number): Promise<{ girdi: PersonelGirdisi; bilgi: Record<string, string> }> {
  if (!yerelAdresMi(url)) throw new Error("DATABASE_URL bu bilgisayardaki bir sunucuya işaret etmiyor: ölçüm yalnız yerel kopyaya bağlanır.");
  const postgres = (await import("postgres")).default;
  const client = postgres(url, { prepare: false, max: 1, ssl: false, onnotice: () => {}, connection: { ...SALT_OKUR_BAGLANTI } });
  try {
    const [{ transaction_read_only: ro }] = await client<{ transaction_read_only: string }[]>`show transaction_read_only`;
    if (ro !== "on") throw new Error(`Bağlantı salt okur değil (${ro}); ölçüm durduruldu.`);
    const [{ db }] = await client<{ db: string }[]>`select current_database() as db`;
    const [{ son }] = await client<{ son: string | null }[]>`select max(date) as son from cash_reports`;
    const [{ guncel }] = await client<{ guncel: string }[]>`select (select count(*) from staff)::text || ' personel satırı, ' || (select count(*) from staff_versions)::text || ' maaş değişikliği' as guncel`;
    const ayarSatirlari = (await client<{ key: string; value: unknown }[]>`select key, value from settings`).map((r) => ({ key: r.key, value: r.value }));
    const svVar = (await client<{ ok: boolean }[]>`select to_regclass('public.setting_versions') is not null as ok`)[0].ok;
    const ayAyarlari: SettingVersion[] = svVar
      ? (await client<{ key: string; branch_id: string; from_month: string; value: number }[]>`select key, branch_id, from_month, value::float8 as value from setting_versions`).map((r) => ({
          key: r.key,
          branchId: r.branch_id,
          fromMonth: r.from_month,
          value: Number(r.value),
        }))
      : [];
    // Canlıda girili ama kopyada olmayan işveren SGK oranı (sahibin Aralık 2026 girişi)
    if (!ayAyarlari.some((v) => v.key === "isverenSgk" && v.fromMonth <= ay && v.value === isverenSgk)) ayAyarlari.push({ key: "isverenSgk", branchId: "", fromMonth: ay, value: isverenSgk });
    const personel = (
      await client<{ id: number; net_salary: number; extras: number; active: boolean; start_month: string | null; end_month: string | null; branch_id: string | null; meal_card: boolean; kind: string; daily_wage: number }[]>`
        select id, net_salary, extras, active, start_month, end_month, branch_id, meal_card, kind, daily_wage from staff order by id`
    ).map(
      (r): Staff => ({
        id: r.id,
        name: `Kişi ${r.id}`,
        netSalary: Number(r.net_salary),
        extras: Number(r.extras),
        active: r.active,
        startMonth: r.start_month,
        endMonth: r.end_month,
        branchId: r.branch_id ?? "tuzla",
        mealCard: r.meal_card,
        kind: r.kind === "part_time" ? "part_time" : "full_time",
        dailyWage: Number(r.daily_wage ?? 0),
      }),
    );
    const maasDegisiklikleri = (
      await client<{ id: number; staff_id: number; from_month: string; net_salary: number; extras: number; meal_card: boolean; daily_wage: number }[]>`
        select id, staff_id, from_month, net_salary, extras, meal_card, daily_wage from staff_versions`
    ).map((v) => ({ id: v.id, staffId: v.staff_id, fromMonth: v.from_month, netSalary: Number(v.net_salary), extras: Number(v.extras), mealCard: v.meal_card, dailyWage: Number(v.daily_wage ?? 0) }));
    const ciro: Record<string, Record<string, number>> = {};
    const ekle = (b: string | null, m: string, v: number) => {
      const s = b ?? "tuzla";
      ciro[s] ??= {};
      ciro[s][m] = Math.max(ciro[s][m] ?? 0, v);
    };
    for (const r of await client<{ b: string | null; m: string; v: number }[]>`select branch_id as b, month as m, coalesce(pos_revenue, 0)::float8 as v from months`) ekle(r.b, r.m, Number(r.v));
    for (const r of await client<{ b: string | null; m: string; v: number }[]>`select branch_id as b, substr(date, 1, 7) as m, sum(z_total)::float8 as v from cash_reports group by 1, 2`) ekle(r.b, r.m, Number(r.v));
    const [bordro] = await client<{ value: unknown }[]>`select value from integration_state where key = 'tax.settings'`;
    return {
      girdi: { ay, ayarSatirlari, ayAyarlari, personel, maasDegisiklikleri, ciro, bordroAyari: bordro?.value },
      bilgi: { veritabani: db, sonKasaRaporu: son ?? "—", personelGuncellemesi: guncel ?? "—", saltOkur: ro, ayAyarlariKopyada: svVar ? "var" : "yok (şema geride)" },
    };
  } finally {
    await client.end({ timeout: 5 });
  }
}

const sayi = (v: number) => num(v, 2, 2);
const fark = (v: number) => `${v >= 0 ? "+" : "−"}${sayi(Math.abs(v))}`;

export function markdownYaz(g: PersonelGirdisi, bilgi: Record<string, string>): string {
  const out: string[] = [];
  const gorunumler: [string, string | null][] = [
    ["Tuzla", "tuzla"],
    ["Marina", "marina"],
    ["Tümü", null],
  ];
  out.push(`Kaynak: \`${bilgi.veritabani}\` (salt okur: ${bilgi.saltOkur}); son kasa raporu ${bilgi.sonKasaRaporu}; personel listesi kopyadaki gibi (${bilgi.personelGuncellemesi}); kopyada ay bazlı ayarlar ${bilgi.ayAyarlariKopyada}.`, "");
  const sonuc = gorunumler.map(([ad, id]) => ({ ad, ...personelOlc(g, id) }));
  for (const s of sonuc) {
    out.push(`### ${s.ad}`, "", "| Kişi | Şube | Net maaş | Yasal bordronun ilk ayı | Sürüm 2 maliyeti | Sürüm 3 maliyeti | Sürüm 3 brüt | Fark |", "|---|---|---:|---|---:|---:|---:|---:|");
    for (const r of s.satirlar) out.push(`| ${r.kisi} | ${r.sube} | ${sayi(r.net)} | ${r.ilkAy} | ${sayi(r.surum2)} | ${sayi(r.surum3)} | ${sayi(r.brut3)} | ${fark(r.surum3 - r.surum2)} |`);
    out.push("", `Toplam: sürüm 2 ${sayi(s.toplam2)} · sürüm 3 ${sayi(s.toplam3)} · **fark ${fark(s.toplam3 - s.toplam2)}** (tam ay)${s.varsayim.length ? ` · işe başlama ayı boş: ${s.varsayim.join(", ")}` : ""}`, "");
  }
  const [tz, mr, tm] = sonuc;
  const k = (v: number) => Math.round(kurus(v) * 100);
  const tumuFark = k(tm.toplam3) - k(tm.toplam2);
  const subeFark = k(tz.toplam3) - k(tz.toplam2) + k(mr.toplam3) - k(mr.toplam2);
  out.push(`Tümü = Tuzla + Marina: ${tumuFark === subeFark ? "tutuyor (kuruşu kuruşuna)" : `TUTMUYOR (${tumuFark} ≠ ${subeFark} kuruş)`}.`);
  return out.join("\n");
}

const giris = process.argv[1] ? resolve(process.argv[1]) : "";
if (giris === fileURLToPath(import.meta.url)) {
  const url = process.env.DATABASE_URL?.trim();
  const ay = process.argv[2] ?? "2026-12";
  const isveren = Number(process.argv[3] ?? "0.1975");
  (url ? girdiOku(url, ay, isveren) : Promise.reject(new Error("DATABASE_URL yok."))).then(
    ({ girdi, bilgi }) => {
      process.stdout.write(`${markdownYaz(girdi, bilgi)}\n`);
      process.exit(0);
    },
    (e: unknown) => {
      console.error(e instanceof Error ? e.message : e);
      process.exit(1);
    },
  );
}
