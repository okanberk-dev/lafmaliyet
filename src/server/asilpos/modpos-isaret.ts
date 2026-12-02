import "server-only";

import { inArray, sql } from "drizzle-orm";

import { modposWindow } from "@/lib/asilpos/modpos-gunler";
import { modposIsaret, modposKapsamOzeti, modposKasaKey, readModposKasa, type ModposKasaKaydi } from "@/lib/asilpos/modpos-isaret";
import { SALES_COVERAGE_BRANCH_KEY, SALES_COVERAGE_KEY } from "@/lib/sales-coverage";
import { schema as s, type DB } from "@/server/db";

import { loadBranchSwitchDay } from "./branch";

/**
 * Kasanın ModPOS dönemi işareti ve son çekimi, veritabanı tarafı (docs/ASILPOS.md › ModPOS dönemi › İşaret, günlük ve
 * kasanın son çekimi; kurallar src/lib/asilpos/modpos-isaret.ts). Bağlantı ucu (10 dakikada bir, kasa başına) işareti
 * okur: geçiş günü (önbellekli ayar) ve tek toplu sorgu. ModPOS dönemi ucu 200 döndükten sonra kasanın son çekimini yazar.
 */

type Reader = Pick<DB, "select" | "execute">;

/**
 * Şubenin ModPOS dönemi işareti; geçiş günü yoksa null. Girdiler (tek sorgu, hepsi şubenin kendi satırları): içe
 * aktarmalar (sayı, geri alınan, son içe aktarma ve son Geri al anı), dönem penceresindeki kasa raporlarının uçun
 * okuduğu sütunları ve son güncellenme anı, saklanan föylerin durumu, parmak izi ve son değişikliği, dönemin aylarındaki
 * Satışlar satırları ve bağlı ürünlerin adı ve boyu, listenin son günü (şubenin kendi kapsamı, yalnız dönemin ayları).
 * Okuma hatası fırlatılır (çağıran yutar)
 */
export async function loadModposIsaret(db: Reader, branchId: string): Promise<string | null> {
  const switchDay = await loadBranchSwitchDay(branchId, db);
  if (switchDay === null) return null;
  const { from, to } = modposWindow(switchDay);
  const rows = await db.execute<{ ice: string; rapor: string; foy: string; liste: string; kapsam_ortak: string | null; kapsam_sube: string | null }>(sql`
    select
      (select concat_ws('|', count(*), count(undone_at), max(imported_at), max(undone_at))
         from modpos_imports where branch_id = ${branchId}) as ice,
      (select concat_ws('|', count(*), max(updated_at), sum(revision),
              md5(coalesce(string_agg(row(date, z_no, receipts, cash, card, meal_card, online, other, discounts, off_revenue, okc_vat)::text, ';' order by date), '')))
         from cash_reports where branch_id = ${branchId} and date >= ${from} and date <= ${to}) as rapor,
      (select concat_ws('|', count(*), max(changed_at),
              md5(coalesce(string_agg(row(day, state, final, fingerprint, revision)::text, ';' order by day), '')))
         from modpos_cash_sheets where branch_id = ${branchId} and day >= ${from} and day <= ${to}) as foy,
      (select concat_ws('|', count(*), max(sl.id),
              md5(coalesce(string_agg(row(sl.id, sl.month, sl.pos_name, sl.qty, sl.revenue, sl.product_id, sl.is_service, p.name, p.size)::text, ';' order by sl.id), '')))
         from sales_lines sl left join products p on p.id = sl.product_id
         where sl.branch_id = ${branchId} and sl.month >= ${from.slice(0, 7)} and sl.month <= ${to.slice(0, 7)}) as liste,
      (select value::text from integration_state where key = ${SALES_COVERAGE_KEY}) as kapsam_ortak,
      (select (value -> ${branchId})::text from integration_state where key = ${SALES_COVERAGE_BRANCH_KEY}) as kapsam_sube`);
  const r = rows[0];
  if (!r) throw new Error("işaret okunamadı");
  // Kapsam ucun okuduğu gibi süzülür: yalnız şubenin kendi kaydı (yoksa ortak kayıt) ve dönemin ayları
  const kapsam = modposKapsamOzeti(json(r.kapsam_ortak), { [branchId]: json(r.kapsam_sube) }, branchId, { from, to });
  return modposIsaret({ switchDay, iceAktarim: r.ice ?? "", rapor: r.rapor ?? "", foy: r.foy ?? "", liste: r.liste ?? "", kapsam });
}

/** Veritabanının jsonb metni; yoksa ya da bozuksa null */
function json(v: string | null | undefined): unknown {
  if (!v) return null;
  try {
    return JSON.parse(v);
  } catch {
    return null;
  }
}

/**
 * Bağlantı yanıtının `modpos` alanı: `{ isaret }` ya da null (geçiş günü yok ya da okunamadı; alan gitmez, bağlantı
 * yanıtı yine döner). Hata fırlatmaz
 */
export async function baglantiModpos(db: Reader, branchId: string): Promise<{ isaret: string } | null> {
  try {
    const isaret = await loadModposIsaret(db, branchId);
    return isaret === null ? null : { isaret };
  } catch (e) {
    console.error("[asilpos baglanti] eski kasa işareti okunamadı:", e instanceof Error ? e.message : e);
    return null;
  }
}

/**
 * Kasanın son çekimini yazar (integration_state › `pos_modpos_kasa:<şube>` = `{ at, gun, isaret }`): ModPOS dönemi ucu
 * 200 döndükten sonra (`after`). Hata yanıtı bozmaz; günlüğe yalnız iletisi düşer
 */
export async function noteModposKasa(db: Pick<DB, "execute">, branchId: string, r: { gun: number; isaret: string | null }, now: Date = new Date()): Promise<boolean> {
  try {
    const value = JSON.stringify({ at: now.toISOString(), gun: r.gun, isaret: r.isaret } satisfies ModposKasaKaydi);
    await db.execute(sql`
      insert into integration_state (key, value) values (${modposKasaKey(branchId)}, ${value}::jsonb)
      on conflict (key) do update set value = excluded.value, updated_at = now()`);
    return true;
  } catch (e) {
    console.error("[asilpos modpos] kasanın son çekimi yazılamadı:", e instanceof Error ? e.message : e);
    return false;
  }
}

/** Ayarlar › ModPOS geçmişi kartında bir şube: geçiş günü, bugünkü işaret ve kasanın son çekimi */
export interface ModposKasaDurumu {
  branchId: string;
  switchDay: string | null;
  isaret: string | null;
  kayit: ModposKasaKaydi | null;
}

/** Şubelerin durumları (verilen sırayla); işaret okunamazsa null (kart son alımı olduğu gibi söyler) */
export async function loadModposKasaDurumlari(db: Reader, branchIds: readonly string[]): Promise<ModposKasaDurumu[]> {
  if (!branchIds.length) return [];
  const kayitlar = await db
    .select({ key: s.integrationState.key, value: s.integrationState.value })
    .from(s.integrationState)
    .where(inArray(s.integrationState.key, branchIds.map(modposKasaKey)));
  return Promise.all(
    branchIds.map(async (branchId) => {
      const switchDay = await loadBranchSwitchDay(branchId, db);
      const isaret = switchDay === null ? null : await loadModposIsaret(db, branchId).catch(() => null);
      const kayit = readModposKasa(kayitlar.find((k) => k.key === modposKasaKey(branchId))?.value);
      return { branchId, switchDay, isaret, kayit };
    }),
  );
}
