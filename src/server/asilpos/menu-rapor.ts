import "server-only";

import { inArray, sql } from "drizzle-orm";

import { checkAsilposRequest, wrongBranchBody } from "@/lib/asilpos/request";
import {
  GECIS_RAPORU_MAX_BYTES,
  GECIS_RAPORU_RATE,
  GECIS_RAPORU_RETRY_AFTER_S,
  panelKipiEngeli,
  parseGecisRaporu,
  posMenuRaporKey,
  readKasaBildirimi,
  readSaklananRapor,
  type MenuGecisView,
  type SaklananGecisRaporu,
} from "@/lib/menu/gecis-raporu";
import type { Dil } from "@/lib/dil";
import { menuIsaret, menuKaynagiOku, panelRaporsuz, posMenuKasaKey } from "@/lib/menu/pos-menu";
import { createLimiter } from "@/server/auth/rate-limit";
import { getDb, schema as s, type DB } from "@/server/db";

import { loadKasaDurumu } from "./kasa-durumu";
import { readMenuDurumu } from "./menu";

/**
 * Kasanın geçiş raporu ucu `POST /api/panel/pos/menu/rapor`'un çekirdeği ve Şube ayarları › AsilPOS › "Menünün
 * kaynağı"nın verisi (tasarım docs/planlar/kasa-menu-panelden.md §5.3, §11.1 P6; docs/ASILPOS.md › Kasanın geçiş raporu).
 * Kasa (K4) "Panele geçişi dene"nin özetini gönderir; panel şubenin son raporunu saklar (integration_state ›
 * `pos_menu_rapor:<şube>`, tek satır, üzerine yazılır). **Uç kipi değiştirmez**: kip yalnız yöneticinin Şube ayarları'ndaki
 * eylemiyle değişir (src/server/actions/menu-kaynagi.ts); rapor yalnız `panel` kipine almanın şartıdır.
 */

type Exec = Pick<DB, "execute">;

/** Şube başına dakikada 12 rapor (sunucu örneği başına; imzası tutmayan istek sayılmaz) */
export const menuRaporuLimiter = createLimiter(GECIS_RAPORU_RATE);

export interface MenuRaporuResult {
  status: number;
  body: Record<string, unknown>;
  headers: Record<string, string>;
  /** İmzası tutan istekte anahtarın şubesi (günlük satırı için); yoksa null */
  branchId: string | null;
}

const QUERY = ["sube"] as const;

/**
 * Denetim sırası: anahtar yok 503, gövde 64 KB'tan büyük 413, imza 401 (anahtar hiçbir şubenin değilse de), bilinmeyen
 * sorgu 400, sorgudaki şube anahtarın şubesi değilse 409 `wrong_branch`, şube başına dakikada 12'den çok 429 + `Retry-After`,
 * gövde sözleşmeye uymazsa 400 `{ error: "invalid", field }`, gövdedeki şube anahtarın şubesi değilse 409 `{ error:
 * "wrong_branch", sube, expected }` (hiçbir şey yazılmaz). Kabul edilince şubenin son raporu yazılır (panelin aldığı anla),
 * 200 `{ ok: true, engelleyen }`. Veritabanı hatası fırlar (uç 500 döner; kasa raporu yine kendinde tutar)
 */
export async function receiveMenuRaporu(
  input: { secret: string | null; branchId: string | null; url: URL; body: string; timestamp: string | null; signature: string | null; now?: Date },
  deps: { db?: Exec; limiter?: { hit(key: string, now?: number): boolean } } = {},
): Promise<MenuRaporuResult> {
  const now = input.now ?? new Date();
  const fail = (status: number, body: Record<string, unknown>, branchId: string | null = null, headers: Record<string, string> = {}): MenuRaporuResult => ({ status, body, headers, branchId });
  const check = checkAsilposRequest({ ...input, method: "POST", maxBytes: GECIS_RAPORU_MAX_BYTES, now: now.getTime() });
  if (!check.ok) return fail(check.status, { error: check.error });
  // yönetici-kapsamı: muaf makine ucu, imzasız istek
  if (input.branchId === null) return fail(401, { error: "unauthorized" });
  const branchId = input.branchId;
  for (const key of input.url.searchParams.keys()) if (!(QUERY as readonly string[]).includes(key)) return fail(400, { error: "invalid", field: key.slice(0, 40) }, branchId);
  const wrong = wrongBranchBody(input.url, branchId);
  if (wrong) return fail(409, wrong, branchId);
  if (!(deps.limiter ?? menuRaporuLimiter).hit(branchId, now.getTime())) return fail(429, { error: "rate_limited" }, branchId, { "Retry-After": String(GECIS_RAPORU_RETRY_AFTER_S) });
  const parsed = parseGecisRaporu(input.body, branchId);
  if (!parsed.ok) {
    if ("wrongBranch" in parsed) return fail(409, { error: "wrong_branch", sube: parsed.sube, expected: branchId }, branchId);
    return fail(400, { error: "invalid", field: parsed.field }, branchId);
  }
  const value = JSON.stringify({ ...parsed.data, alindi: now.toISOString() } satisfies SaklananGecisRaporu);
  await (deps.db ?? getDb()).execute(sql`
    insert into integration_state (key, value) values (${posMenuRaporKey(branchId)}, ${value}::jsonb)
    on conflict (key) do update set value = excluded.value, updated_at = now()`);
  return { status: 200, body: { ok: true, engelleyen: parsed.data.engelleyen }, headers: {}, branchId };
}

/** Şubenin son raporu; yoksa ya da bozuksa null. İşlemin içinden de okunur (eylem menü kilidinin altında okur) */
export async function readGecisRaporu(db: Exec, branchId: string): Promise<SaklananGecisRaporu | null> {
  const rows = (await db.execute(sql`select value from integration_state where key = ${posMenuRaporKey(branchId)}`)) as unknown as { value: unknown }[];
  return readSaklananRapor(rows[0]?.value, branchId);
}

/**
 * Şube ayarları › AsilPOS › "Menünün kaynağı" kartının verisi (src/lib/menu/gecis-raporu.ts › MenuGecisView). `site`:
 * şube siteye bağlı mı (siteBagli). Sitesiz şubede kasanın kurulu olup olmadığı da okunur: kurulu değilse `panel` raporsuz
 * (DS-1). Siteli şubede kasa durumu okunmaz, kart bugünkü gibi
 */
export async function menuGecisGorunumu(branchId: string, opts: { site: boolean }, db: DB = getDb(), now: Date = new Date(), dil: Dil = "tr"): Promise<MenuGecisView> {
  const [durum, rows, kasa] = await Promise.all([
    readMenuDurumu(db, branchId, now),
    db
      .select({ key: s.integrationState.key, value: s.integrationState.value })
      .from(s.integrationState)
      .where(inArray(s.integrationState.key, [posMenuKasaKey(branchId), posMenuRaporKey(branchId)])),
    opts.site ? Promise.resolve(null) : loadKasaDurumu(branchId, db, now),
  ]);
  const raporsuz = kasa !== null && panelRaporsuz(opts.site, kasa.durum === "kurulu");
  const value = (key: string) => rows.find((r) => r.key === key)?.value;
  const kaynak = menuKaynagiOku(durum.kaynak);
  const rapor = readSaklananRapor(value(posMenuRaporKey(branchId)), branchId);
  return {
    branchId,
    kaynak,
    isaret: menuIsaret(durum.mark.n, durum.p),
    kasa: readKasaBildirimi(value(posMenuKasaKey(branchId))),
    rapor,
    panelEngeli: raporsuz ? null : panelKipiEngeli({ mevcut: kaynak, rapor, now }, dil),
    raporsuz,
    now: now.toISOString(),
  };
}
