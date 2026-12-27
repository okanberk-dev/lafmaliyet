import "server-only";

import { sql, type SQL } from "drizzle-orm";

import { anaParaSubesi } from "@/lib/branches";
import type { DB } from "@/server/db";

/*
 * Şubenin kapanmış aylardaki para kayıtları (docs/SUBE.md › Silme ve Silinenler; docs/DONEM-KAPANISI.md). Silinenler'e taşıma,
 * geri alma ve kalıcı silme "Tümü"nün rakamını şubenin bütün aylarında değiştirir: kapanmış ayda kaydı olan şubede yapılmaz.
 * Kapalı ay listesi çağırandan, eylemin kendi işleminde ve kapanışla sıraya girerek okunur (closed-period.ts
 * closedMonthsLocked). Şube ve gün/ay sütunu taşıyan her tablo burada sınıflı: tests/sube-silinenler-db.test.ts denetler.
 * Boş ay satırı (months) da sayılır: motor ilk veri ayını ondan okur, ay satırı gidince tam ay giderlerin başlangıcı kayar.
 */

/** Günü ya da ayı kapanmış aya düşen satırı engel olan tablolar (metin sütunları: YYYY-MM-DD ya da YYYY-MM) */
export const KAPALI_AY_TABLOLARI: readonly { tablo: string; sutunlar: readonly string[] }[] = [
  { tablo: "asilpos_day_ends", sutunlar: ["date"] },
  { tablo: "cash_counts", sutunlar: ["date"] },
  { tablo: "cash_outs", sutunlar: ["date"] },
  { tablo: "cash_reports", sutunlar: ["date"] },
  // Kapalı dönem kararı verilmiş harcama karar gününün ayında sayılır (accountDate): ikisi de bakılır
  { tablo: "expense_entries", sutunlar: ["date", "period_date"] },
  { tablo: "investments", sutunlar: ["date"] },
  { tablo: "modpos_cash_sheets", sutunlar: ["day"] },
  { tablo: "modpos_import_days", sutunlar: ["date"] },
  { tablo: "months", sutunlar: ["month"] },
  { tablo: "pos_daily_sales", sutunlar: ["date"] },
  { tablo: "pos_day_reports", sutunlar: ["date"] },
  { tablo: "sales_lines", sutunlar: ["month"] },
  // Stok ve sayım satılan malın maliyetine girer; vardiya günü part-time ücretine
  { tablo: "shifts", sutunlar: ["date"] },
  { tablo: "stock_count_zero_fills", sutunlar: ["month"] },
  { tablo: "stock_counts", sutunlar: ["month"] },
  { tablo: "stock_entries", sutunlar: ["date"] },
  { tablo: "stock_extras", sutunlar: ["month"] },
  { tablo: "stock_ledger_moves", sutunlar: ["date"] },
  { tablo: "waste_entries", sutunlar: ["date"] },
];

/**
 * Süren kalemler: kapanmış ayda geçerli ve maliyeti olan sabit gider ve personel o ayın giderindedir. Tutar motorun kuralıyla
 * okunur (src/lib/calc/engine.ts fixedAt, staffAt): o ay geçerli en yeni sürüm, sürüm yoksa kalemin kendisi. `taban`
 * sürümlenmeyen maliyettir (resmi kiranın stopajı: officialRentGross)
 */
export const KAPALI_AY_SUREN: readonly { tablo: string; surumler: string; bag: string; tutarlar: readonly string[]; isaretler: readonly string[]; taban: SQL | null }[] = [
  {
    tablo: "fixed_expenses",
    surumler: "fixed_expense_versions",
    bag: "fixed_expense_id",
    tutarlar: ["amount"],
    isaretler: [],
    taban: sql`(x.official_amount > 0 and x.landlord_type is distinct from 'sirket')`,
  },
  // Maaşı yazılmamış kişinin yemek kartı da maliyettir (mealCardOf)
  { tablo: "staff", surumler: "staff_versions", bag: "staff_id", tutarlar: ["net_salary", "extras", "daily_wage"], isaretler: ["meal_card"], taban: null },
];

/** Gün taşıyan ama ayın rakamına girmeyen tablolar, gerekçesiyle. dil-sabit-blok: gerekçe ekrana çıkmaz */
export const KAPALI_AY_DISI: Readonly<Record<string, string>> = {
  checklist_runs: "kontrol listesi: para değil",
  invoices: "faturası olan şube hangi ayda olursa olsun taşınmaz ve kalıcı silinmez (FATURA_ENGELI)",
  pos_day_revisions: "gün raporunun önceki hâlleri: rakam güncel rapordadır (pos_day_reports)",
  reminders: "ödeme hatırlatıcısı: gideri harcama ya da fatura yazar",
  setting_versions: "ayarın sürümü: satışı olmayan ayda rakamı değiştirmez",
  special_days: "takvim notu: para değil",
};

type Okuyucu = Pick<DB, "execute">;
const t = (ad: string) => sql.identifier(ad);

/**
 * Şubenin sabit giderlerine elle yazılmış Gelir-gider hücreleri (`fixed:<kimlik>`, `stopaj:<kimlik>`): pnl_entries'in şube
 * sütunu yok, hücre kalemin adıyla bağlıdır. Kalemin tutarı 0 olsa da, ay kalemin aralığı dışında kalsa da hücre o ayın
 * gideridir. Koşul `row_key` sütununa yazılır (dışa aktarma ve kalıcı silme de bunu kullanır). dil-sabit-blok: sorgu
 */
export const subeninElleHucreleri = (id: string): SQL =>
  sql`row_key in (select o.onek || f.id from fixed_expenses f cross join (values ('fixed:'), ('stopaj:')) as o(onek) where f.branch_id = ${id})`;

/**
 * Şubenin kaydı olan kapanmış aylar (eskiden yeniye); `kapaliAylar` boşsa sorgu yok. Yabancı para birimli şubede boş: o şube
 * "Tümü"de ve kapanışın sağlamasında hiç yoktur (tumuDisindakiSubeIdleri), taşınması kapanmış ayı değiştirmez.
 * dil-sabit-blok: sorgu
 */
export async function subeninKapaliAylari(db: Okuyucu, id: string, kapaliAylar: readonly string[]): Promise<string[]> {
  if (!kapaliAylar.length) return [];
  const [sube] = (await db.execute(sql`select currency from branches where id = ${id}`)) as unknown as { currency: string }[];
  if (sube && !anaParaSubesi(sube)) return [];
  const parcalar: SQL[] = [sql`select x.month as ay from pnl_entries x where ${subeninElleHucreleri(id)}`];
  for (const k of KAPALI_AY_TABLOLARI) {
    for (const c of k.sutunlar) parcalar.push(sql`select left(x.${t(c)}, 7) as ay from ${t(k.tablo)} x where x.branch_id = ${id} and x.${t(c)} is not null`);
  }
  for (const k of KAPALI_AY_SUREN) {
    const dolu = (takma: string) => sql.join([...k.tutarlar.map((c) => sql`${t(takma)}.${t(c)} <> 0`), ...k.isaretler.map((c) => sql`${t(takma)}.${t(c)}`)], sql` or `);
    parcalar.push(sql`select k.ay from kapali k join ${t(k.tablo)} x on x.branch_id = ${id}
      and coalesce(x.start_month, '0000-00') <= k.ay and coalesce(x.end_month, '9999-12') >= k.ay
      left join lateral (select * from ${t(k.surumler)} y where y.${t(k.bag)} = x.id and y.from_month <= k.ay order by y.from_month desc, y.id desc limit 1) v on true
      where ${k.taban ?? sql`false`} or case when v.id is null then (${dolu("x")}) else (${dolu("v")}) end`);
  }
  const rows = (await db.execute(sql`
    with kapali as (select unnest(string_to_array(${kapaliAylar.join(",")}::text, ',')) as ay)
    select distinct k.ay from kapali k join (${sql.join(parcalar, sql` union all `)}) r on r.ay = k.ay order by k.ay`)) as unknown as { ay: string }[];
  return rows.map((r) => r.ay);
}
