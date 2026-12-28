import "server-only";

import { connection, type NextRequest } from "next/server";

import { kodKasaBilgisi } from "@/lib/asilpos/kasa-acilis";
import { KOD_RE } from "@/lib/asilpos/kurulum";
import { tasiniyorMetin } from "@/lib/tasiniyor-metin";
import { clientIp, createLimiter } from "@/server/auth/rate-limit";
import { getDb } from "@/server/db";
import { tasiniyorYaniti } from "@/server/db/tasiniyor";
import { redeemInstallCode } from "@/server/asilpos/kurulum";

const NO_STORE = { "Cache-Control": "no-store" };
/**
 * Kod tahmini olanaksız (32 bayt) ama uç herkese açık: IP başına 15 dakikada 20 deneme. Sınır bu modülde durur: yeni
 * yol (/api/asilpos/kurulum) ve kurulu kasaların çağırdığı eski yol aynı işleyiciyi ve aynı sayacı kullanır
 */
const ipLimit = createLimiter({ limit: 20, windowMs: 15 * 60_000 });

/**
 * Şube kurulumu (docs/ASILPOS.md › Şube kurulumu): ladmin'in şubeye özel kurucusuyla kurulan kasa ilk açılışta
 * tek kullanımlık kodu verir; yanıt şube (kimlik, ad) ve kasanın bağlantı bilgileri (lafmaliyet adresi ve anahtarı;
 * tanımlıysa AsilPOS Uzaktan ve site). 400 gövde, 404 kod yok, 410 kullanılmış / iptal / süresi dolmuş, 429 çok deneme.
 * Gövde `{kod, surum?}`; yeni kasa ek olarak `kimlik` ve `acikAnahtar` gönderebilir (kasa kaydı ve ilk personel).
 * İki yol bunu dışa verir: src/app/api/asilpos/kurulum/route.ts ve eski yolun klasörü (ESKI_KURULUM_YOLU; yeni kasa
 * yeni yolu dener, 404'te eskisine düşer). Kasa tarafı: AsilPOS deposunda `server/sync/kurulum-kodu.ts`
 */
export async function POST(request: NextRequest) {
  await connection();
  const ip = clientIp(request.headers);
  if (!ipLimit.hit(ip)) return Response.json({ ok: false, error: "Çok fazla deneme; biraz sonra yeniden deneyin" }, { status: 429, headers: NO_STORE });
  const json = (await request.json().catch(() => null)) as unknown;
  const body = json && typeof json === "object" && !Array.isArray(json) ? (json as Record<string, unknown>) : null;
  const kod = typeof body?.kod === "string" ? body.kod : "";
  if (!KOD_RE.test(kod)) return Response.json({ ok: false, error: "Kurulum kodu anlaşılamadı" }, { status: 400, headers: NO_STORE });
  // Yeni kasanın isteğe bağlı alanları (kimlik, surum, acikAnahtar; docs/ASILPOS.md › Kasa açılışı); bozuksa yok sayılır
  try {
    const res = await redeemInstallCode(kod, getDb(), new Date(), kodKasaBilgisi(body));
    if (res.status === 200) ipLimit.undo(ip);
    return Response.json(res.body, { status: res.status, headers: NO_STORE });
  } catch (e) {
    // Panel taşınıyor: kod tüketilmedi, kasa sonra yeniden dener (yalnız 404 ve 410'da koddan vazgeçer)
    const yanit = tasiniyorYaniti(e, { ok: false, error: tasiniyorMetin.tr.ileti });
    if (!yanit) throw e;
    return yanit;
  }
}
