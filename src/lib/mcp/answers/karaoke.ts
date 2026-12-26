/*
 * karaoke_ozeti aracının yanıtı (saf; tests/claude-isletme.test.ts). Karaoke ekranının "Bu ay" kartı (src/lib/karaoke/month.ts
 * monthStats) ve Karaoke › Doluluk'un beş göstergesi (src/lib/karaoke/occupancy.ts, occupancy-text.ts kpiTexts). Yalnız ayın
 * toplamları: oturumların misafir adı, notu, kaydedeni ve bitireni buraya hiç gelmez.
 */

import type { MonthStats } from "../../karaoke/month";
import type { computeOccupancy, Period, RoomHours } from "../../karaoke/occupancy";
import { hoursText, insightLines, kpiTexts } from "../../karaoke/occupancy-text";
import { monthLabel, panelUrl, r2 } from "./common";

const duz = (s: string) => s.replace(/\u00a0/g, " ");

export function karaokeAyi(
  ay: { ay: string; stats: MonthStats },
  doluluk: ReturnType<typeof computeOccupancy> & { period: Period; hours: RoomHours },
  ctx: { base: string },
) {
  const { stats } = ay;
  const kpi = kpiTexts(doluluk.summary);
  const gosterge = (k: keyof typeof kpi) => ({ deger: duz(kpi[k].value), aciklama: duz(kpi[k].sub) });
  const { lines, reason } = insightLines(doluluk.grid, doluluk.summary, doluluk.period);
  const uyarilar: string[] = [];
  if (doluluk.period.partial) uyarilar.push("Ay sürüyor: rezervasyon sayıları ayın kalanına alınmış olanları da sayar, doluluk yalnız tamamlanmış günlerden.");
  return {
    ay: ay.ay,
    ayAdi: monthLabel(ay.ay),
    paraBirimi: "TRY",
    rezervasyon: { sayi: stats.reservations, saat: r2(stats.hours), tutar: r2(stats.revenueMinor / 100), iptal: stats.cancelled, gelmeyen: stats.noShows },
    rezervasyonsuzSayac: { sayi: stats.walkIns, saat: r2(stats.walkInHours) },
    doluluk: {
      gun: doluluk.period.days,
      odaSaatleri: hoursText(doluluk.hours),
      oran: gosterge("occupancy"),
      saatBasinaGelir: gosterge("revenue"),
      uzatma: gosterge("extension"),
      sonDakikaIptal: gosterge("cancel"),
      kacGunOnceden: gosterge("lead"),
      oneCikanlar: lines.length ? lines.map(duz) : reason ? [duz(reason)] : [],
    },
    kaynak:
      "Rezervasyon sayısı, saati ve tutarı Karaoke ekranının ay kartından (ödenmiş ya da kasada ödenecek; iptaller ve kapatılan saatler hariç; KDV dahil), doluluk Karaoke › Doluluk'tan. Gelmeyen (misafiri gelmedi diye işaretlenen) rezervasyon ayrı sayılır: sayıya, saate ve doluluğa girmez; sitede ödediği ücret tutarda kalır, kasada ödeyecek olanınki çıkar. Rezervasyonsuz sayacın tutarı burada yok: kasada satılır, cironun içindedir. Misafir adı ve notu verilmez.",
    panelAdresi: panelUrl(ctx.base, `/panel/karaoke/doluluk?donem=ay&ay=${ay.ay}`),
    ...(uyarilar.length ? { uyarilar } : {}),
  };
}
