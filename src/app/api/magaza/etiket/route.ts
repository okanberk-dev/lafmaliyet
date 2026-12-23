import { connection } from "next/server";

import { etiketIstegiOku } from "@/lib/perakende/etiket";
import { etiketDosyaAdi, etiketMetinleri } from "@/lib/perakende/etiket-metin";
import { saatDilimiOf } from "@/lib/perakende/urun-ekrani";
import { can } from "@/lib/roles";
import { getCurrentUser, kapsamKapisi } from "@/server/auth/dal";
import { kapsamliRota } from "@/server/auth/istek-tutucusu";
import { etiketVerisi } from "@/server/perakende/etiket";
import { etiketPdf } from "@/server/perakende/etiket-pdf";
import { magazaKisisiOf } from "@/server/perakende/kisi";
import { sameOrigin } from "@/server/same-origin";
import { UserError } from "@/server/user-error";

export const maxDuration = 60;

const NO_STORE = { "Cache-Control": "private, no-store" } as const;
const ret = (metin: string, status: number) => Response.json({ metin }, { status, headers: NO_STORE });

/**
 * Raf ve ürün etiketi PDF'i (KP-52; docs/PERAKENDE-KATALOG.md › Etiket): `{ sube, hedef, boy, kopya, baslangic }`. Ürün
 * düzenlemenin yeteneğini (`katalog.yonet`) ister; şube, özellik ve ürünler veri katmanında denetlenir
 * (src/server/perakende/etiket.ts). POST: seçilen binlerce ürün adrese sığmaz. Dosya ve seçim saklanmaz. Ret `{ metin }`
 * (Türkçe; pencere ekranın dilinde yazar)
 */
export const POST = kapsamliRota(async function POST(request: Request) {
  await connection();
  const me = await getCurrentUser();
  // yönetici-kapsamı: sube şube veri katmanının kapısında kişinin şubeleriyle denetlenir
  const kapali = kapsamKapisi(me, "sube");
  if (kapali) return kapali;
  if (!me) return ret("Oturum kapandı: yeniden giriş yapın", 401);
  if (!can(me.role, "katalog.yonet")) return ret("Perakende kataloğunu yalnız yönetici ve müdür açabilir", 403);
  if (!sameOrigin(request)) return ret("Etiket isteği geçersiz", 403);
  const govde = (await request.json().catch(() => null)) as { sube?: unknown } | null;
  const istek = etiketIstegiOku(govde);
  if (!istek || typeof govde?.sube !== "string") return ret("Etiket isteği geçersiz", 400);
  try {
    const { sube, etiketler } = await etiketVerisi(magazaKisisiOf(me), govde.sube, istek);
    const an = new Date();
    const bytes = await etiketPdf({ baslik: `${sube.name} · ${etiketMetinleri(sube.dil).baslik}`, dil: sube.dil, boy: istek.boy, baslangic: istek.baslangic, etiketler, an });
    return new Response(bytes as Uint8Array<ArrayBuffer>, {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${etiketDosyaAdi(sube.dil, an.toLocaleDateString("sv-SE", { timeZone: saatDilimiOf(sube.country) }))}"`, ...NO_STORE },
    });
  } catch (e) {
    if (e instanceof UserError) return ret(e.message, 400);
    console.error("[etiket] PDF", e);
    return ret("PDF hazırlanamadı; biraz sonra yeniden deneyin", 500);
  }
});
