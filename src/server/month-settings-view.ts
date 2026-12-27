import "server-only";

import type { EffectiveMonths } from "@/app/panel/ayarlar/effective-picker";
import type { MonthChangeRow } from "@/app/panel/ayarlar/month-history";
import { currentMonthTR } from "@/lib/calc/engine";
import type { Settings } from "@/lib/calc/types";
import type { Dil } from "@/lib/dil";
import { cozHata } from "@/lib/dil/hata";
import {
  BASE_MONTH,
  changeMonthOptions,
  closedMonthIn,
  fromMonthAblative,
  isVersionKey,
  MONTH_SETTING_KEYS,
  POS_RATE_KEY,
  removalEffect,
  VERSION_KEY_INFO,
  versionsOf,
  versionValueText,
  type MonthSettingKey,
  type SettingVersion,
  type VersionKey,
} from "@/lib/month-settings";
import { ayDegeriMetin } from "@/lib/month-settings-metin";
import { loadClosedPeriods } from "@/server/closed-period";

/**
 * Ay bazlı ayar seçicisinin ayları (docs/AYARLAR.md): verinin ilk ayından bu aydan 12 ay sonrasına, kapalı aylarla
 * (Ayarlar, Maaşlar, Şubeler, Gelir-gider). `firstDataMonth`: modelin ilk ayı (yoksa bu ay)
 */
export async function loadEffectiveMonths(firstDataMonth: string | null): Promise<EffectiveMonths> {
  const current = currentMonthTR();
  const closed = Object.keys((await loadClosedPeriods()).months).sort();
  const first = [firstDataMonth, closed[0]].filter((m): m is string => Boolean(m)).sort()[0] ?? null;
  return { months: changeMonthOptions(first, current), current, closed };
}

/**
 * Ayarlar › Ay bazlı değişiklikler'in satırları: başlangıç sürümü (2000-01) dışındaki her sürüm, yeniden eskiye.
 * `bases`: genel anahtarın taban değeri (settings tablosu); şubenin POS oranında ilk sürüm tabandır. Sözler okuyanın dilinde
 */
export function monthChangeRows(
  versions: readonly SettingVersion[] | undefined,
  bases: Partial<Record<VersionKey, number>>,
  branchNames: ReadonlyMap<string, string>,
  closed: readonly string[],
  dil: Dil = "tr",
): MonthChangeRow[] {
  const soz = ayDegeriMetin(dil);
  const groups = new Map<string, SettingVersion[]>();
  for (const v of versions ?? []) {
    if (!isVersionKey(v.key)) continue;
    const id = `${v.key}|${v.branchId}`;
    groups.set(id, [...(groups.get(id) ?? []), v]);
  }
  const rows: MonthChangeRow[] = [];
  for (const list of groups.values()) {
    const key = list[0].key as VersionKey;
    const branchId = list[0].branchId;
    const sorted = versionsOf(list, key, branchId);
    const base = key === POS_RATE_KEY ? (sorted[0]?.value ?? 0) : (bases[key] ?? sorted[0]?.value ?? 0);
    const ad = cozHata(VERSION_KEY_INFO[key].label, dil);
    const label = key === POS_RATE_KEY ? `${ad} · ${branchNames.get(branchId) ?? branchId}` : ad;
    for (const v of sorted) {
      if (v.id == null || v.fromMonth <= BASE_MONTH) continue;
      const eff = removalEffect(sorted, base, v.fromMonth);
      rows.push({
        id: v.id,
        label,
        fromMonth: v.fromMonth,
        fromText: soz.itibaren(fromMonthAblative(v.fromMonth, dil)),
        valueText: versionValueText(key, v.value, dil),
        backText: versionValueText(key, eff.back, dil),
        by: v.createdBy ?? null,
        locked: closedMonthIn(eff, closed) !== null,
      });
    }
  }
  return rows.sort((a, b) => b.fromMonth.localeCompare(a.fromMonth) || a.label.localeCompare(b.label, dil));
}

/** Ay bazlı genel anahtarların seçilebilir aylardaki değerleri (Ayarlar formu seçilen ayın değeriyle karşılaştırır) */
export function monthValuesOf(settingsAt: (month: string) => Settings, months: readonly string[]): Record<string, Partial<Record<MonthSettingKey, number>>> {
  return Object.fromEntries(months.map((m) => [m, Object.fromEntries(MONTH_SETTING_KEYS.map((k) => [k, settingsAt(m)[k] as number]))]));
}
