import { NextResponse, type NextRequest } from "next/server";

import { asistaniKendindenGuncelle } from "@/server/asistan-ses/kurulum-sunucu";
import { asistanGuncellemesiTamam, asistanGuncellemeTuru } from "@/server/jobs/asistan-guncelleme";
import { rejectUnlessCron } from "@/server/jobs/cron-auth";

// Sesli asistanın kendiliğinden güncellemesi (docs/ASISTAN-SES.md › Kendiliğinden güncelleme). Vercel'in zamanlayıcısı çağırmaz:
// panelin yeni sürümünden sonra gelen ilk istekler tetikler (src/server/jobs/asistan-guncelleme.ts). İş en geç 50. saniyede biter
// (KURULUM_YAZMA_SURESI_MS + tek istek). Yanıtta kimlik, adres ve ElevenLabs'in yanıtı yoktur.
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  const denied = await rejectUnlessCron(request);
  if (denied) return denied;
  const basladi = Date.now();
  const tur = await asistanGuncellemeTuru();
  const r = await asistaniKendindenGuncelle();
  // Duran, asistan kapalıyken ya da başkası sürdürürken gelen çağrı yarım saat sonra yeniden denenir
  if (r.durum === "guncel" || r.durum === "guncellendi") await asistanGuncellemesiTamam(tur);
  const neden = r.durum === "durdu" ? r.neden : undefined;
  console[neden ? "warn" : "info"]("[cron] asistan", { durum: r.durum, neden, ms: Date.now() - basladi });
  return NextResponse.json({ durum: r.durum, neden }, { status: neden ? 500 : 200 });
}
