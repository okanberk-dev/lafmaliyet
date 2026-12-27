/**
 * İçgörülerin karaoke notu (docs/ICGORULER.md): odanın son 4 haftadaki en boş saatleri. Hesap Doluluk ekranının kendisi
 * (`computeOccupancy`, `emptiestBlock`; ekranın varsayılan dönemi "Son 4 hafta"), yazılar da onunkiler: kart ve ekran aynı saatleri
 * aynı yüzdeyle söyler. Panelde saatlik satış yok, saat bilgisi yalnız karaoke oturumlarında. Saf; eşik ve cümle
 * src/lib/calc/icgoruler.ts karaokeBosIcgorusu, okuyan src/server/data/icgoruler.ts, testi tests/icgoruler-yeni-turler.test.ts.
 */

import { ICGORU_ESIK, type KaraokeBosOlgusu } from "@/lib/calc/icgoruler";
import type { Dil } from "@/lib/dil";
import { addDays } from "@/lib/reminders";

import { businessDay, computeOccupancy, emptiestBlock, KARAOKE_ROOMS, occupiedInterval, resolvePeriod, weekdayIndex, type OccSession, type RoomHours } from "./occupancy";
import { hourRangeLabel, insightLines, percentText, weekdayRange } from "./occupancy-text";

/**
 * Susar: ekranın öne çıkanları için veri azsa (`insightLines`), dört haftanın birinde hiç oturum yoksa (veri yeni başlamış ya da
 * oda kullanılmamış), oda genel olarak boşsa, bloğun gününde kapalı işaretli gün varsa (kapalı gün boş gün değildir; ekran
 * kapanışı bilmez)
 */
export function bosSaatOlgusu(o: { sessions: readonly OccSession[]; hours: RoomHours; now: number; kapali: (date: string) => boolean; dil: Dil }): KaraokeBosOlgusu | null {
  const e = ICGORU_ESIK.karaokeBos;
  const p = resolvePeriod("4h", undefined, o.now);
  const { grid, summary } = computeOccupancy(o.sessions, p, { hours: o.hours, rooms: KARAOKE_ROOMS });
  if (insightLines(grid, summary, p, o.dil).reason !== null || summary.ratio === null || summary.ratio < e.enAzGenel) return null;
  const gunler = new Set(o.sessions.filter((s) => occupiedInterval(s) !== null).map((s) => businessDay(s.startsAt)));
  const donem = Array.from({ length: p.days }, (_, i) => addDays(p.from, i));
  for (let i = 0; i < donem.length; i += 7) if (!donem.slice(i, i + 7).some((d) => gunler.has(d))) return null;
  const b = emptiestBlock(grid);
  if (!b || b.ratio >= e.enCokOran) return null;
  if (donem.some((d) => weekdayIndex(d) >= b.d0 && weekdayIndex(d) <= b.d1 && o.kapali(d))) return null;
  return {
    nerede: `${weekdayRange(b.d0, b.d1, o.dil)} ${hourRangeLabel(b.h0, b.h1)}`,
    oran: b.ratio,
    oranYazi: percentText(b.ratio, o.dil),
    genelYazi: percentText(summary.ratio, o.dil),
  };
}
