import { NextResponse, type NextRequest } from "next/server";

import { asistaniKendindenGuncelle } from "@/server/asistan-ses/kurulum-sunucu";
import { asistanGuncellemesiTamam } from "@/server/jobs/asistan-guncelleme";
import { rejectUnlessCron } from "@/server/jobs/cron-auth";

// Sesli asistanın kendiliğinden güncellemesi (docs/ASISTAN-SES.md › Kendiliğinden güncelleme). Vercel'in zamanlayıcısı çağırmaz:
// panelin yeni sürümünden sonra gelen ilk istekler tetikler (src/server/jobs/asistan-guncelleme.ts). İş en geç 50. saniyede biter
// (KURULUM_YAZMA_SURESI_MS + tek istek). Yanıtta kimlik, adres ve ElevenLabs'in yanıtı yoktur.
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  const denied = await rejectUnlessCron(request);
  if (denied) return denied;
  const basladi = Date.now();
  const r = await asistaniKendindenGuncelle();
  // Duran ya da başkası sürerken gelen çağrı yarım saat sonra yeniden denenir
  if (r.durum !== "durdu" && r.durum !== "mesgul") await asistanGuncellemesiTamam();
  const neden = r.durum === "durdu" ? r.neden : undefined;
  console[neden ? "warn" : "info"]("[cron] asistan", { durum: r.durum, neden, ms: Date.now() - basladi });
  return NextResponse.json({ durum: r.durum, neden }, { status: neden ? 500 : 200 });
}
