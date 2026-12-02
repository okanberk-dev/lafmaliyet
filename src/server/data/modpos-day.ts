import "server-only";

import { isAsilposDay } from "@/lib/asilpos/switch";
import { switchDayFor } from "@/lib/pos/tills";
import { sheetZ, type ModposZ } from "@/lib/modpos/z";
import { DEFAULT_BRANCH_ID } from "@/lib/branches";
import { currentTillBranch } from "@/server/branch-scope";
import { getDb, type DB } from "@/server/db";
import { loadSwitchDays } from "@/server/pos/tills";
import { loadModposSheet, loadModposSheets, type ModposSheet } from "@/server/modpos/store";

/**
 * Yöneticinin Kasa ekranının ModPOS kasa föyü (geçmiş; docs/arsiv/MODPOS-API.md › Nerede görünür): günün kasası ModPOS mu ve
 * o günün saklanan föyü. Yalnız veritabanını okur; ModPOS'la canlı bağlantı kaldırıldı (docs/planlar/modpos-kaldirma.md),
 * yeni föy gelmez. Yalnız yönetici dalında çağrılır: föyün tutarları, giderleri ve notları personele gitmez
 * (tests/modpos-kasa.test.ts).
 *
 * `modpos`: gün ModPOS günü (AsilPOS geçiş günü boş ya da gün ondan önce; src/lib/asilpos/switch.ts). Geçiş gününden
 * itibaren AsilPOS'un şubesinin kasası AsilPOS'tur, föy karşılaştırılmaz: `sheet` ve `z` null (o güne yanlışlıkla çekilmiş
 * föy de okunmaz). Geçiş günü yalnız o şubenindir (branchSwitchDay): ModPOS'ta kalan şubenin her günü ModPOS günüdür.
 */
export interface KasaModpos {
  modpos: boolean;
  /** Saklanan föy (yoksa ya da AsilPOS günüyse null) */
  sheet: ModposSheet | null;
  /** Föyün formun diline çevrilmiş özeti (foyZ; satışsız ve kasasız günde null) */
  z: ModposZ | null;
}

/** AsilPOS günü ya da föyü okunamayan gün: kart ve rozet çıkmaz */
export const NO_MODPOS: KasaModpos = { modpos: false, sheet: null, z: null };

/** Rapor ile föyün eşleşme anahtarı: (şube, gün). Şubesi verilmeyen kayıt Tuzla'nındır (şubeler öncesi) */
function modposPairKey(branchId: string | null | undefined, day: string): string {
  return `${branchId ?? DEFAULT_BRANCH_ID}|${day}`;
}

const withZ = (sheet: ModposSheet | null): KasaModpos => ({ modpos: true, sheet, z: sheet ? sheetZ(sheet) : null });

/**
 * Bir günün ModPOS föyü (yöneticinin gün görünümü, `?gun=`): AsilPOS gününde `{ modpos: false }` ve föy okunmaz. Föy
 * tek şubenindir (docs/arsiv/MODPOS-API.md › Şubeler): verilen şube (ekranda duran raporun şubesi), yoksa seçili şube;
 * "Tümü"de Tuzla (store.ts gunSubesi). Başka şubenin föyü bu günün raporuyla karşılaştırılmaz.
 */
export async function loadKasaModpos(date: string, db: DB = getDb(), branchId?: string): Promise<KasaModpos> {
  const [switchDays, sube] = await Promise.all([loadSwitchDays(db), branchId ?? currentTillBranch()]);
  if (isAsilposDay(date, switchDayFor(switchDays, sube))) return NO_MODPOS;
  // Günün görünümü ham XML'i de gösterir (ModPOS bölümünün "Ham föy"ü)
  return withZ(await loadModposSheet(date, db, { raw: true, branchId: sube }));
}

/**
 * [from, to] içindeki günlerin ModPOS föyleri (yöneticinin günden güne listesi; tek sorgu): `of(gün, şube)`
 * loadKasaModpos'un aynısını verir. Föyler (şube, gün) ile tutulur: "Tümü"de iki şubenin aynı günü birbirini ezmez,
 * satır kendi raporunun şubesinin föyünü alır; şube verilmezse `fallback` (seçili şube, "Tümü"de Tuzla). AsilPOS'un
 * kasalarının her birinin kendi geçiş gününden itibaren günleri föysüzdür (switchDayFor); ModPOS'ta kalan şubenin föyleri aralığın
 * tamamında okunur.
 */
export async function loadKasaModposDays(from: string, to: string, db: DB = getDb(), fallback?: string): Promise<(date: string, branchId?: string | null) => KasaModpos> {
  const [switchDays, sube] = await Promise.all([loadSwitchDays(db), fallback ?? currentTillBranch()]);
  const out = new Map<string, KasaModpos>();
  const of = (date: string, branchId?: string | null): KasaModpos => {
    const b = branchId ?? sube;
    return isAsilposDay(date, switchDayFor(switchDays, b)) ? NO_MODPOS : (out.get(modposPairKey(b, date)) ?? withZ(null));
  };
  for (const sheet of await loadModposSheets(from, to, db)) out.set(modposPairKey(sheet.branchId, sheet.day), withZ(sheet));
  return of;
}
