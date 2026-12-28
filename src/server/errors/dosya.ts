import "server-only";

import { unstable_rethrow } from "next/navigation";

import type { Dil } from "@/lib/dil";
import { requestErrorEntry } from "@/lib/error-log";
import { dosyaCumlesi, type DosyaTuru } from "@/lib/uyari/cumle";
import { digestOku, sunucuHatasi, uyariDigesti, yeniKayitNo } from "@/lib/uyari/siniflandir";
import { girisDili, istekDili } from "@/server/dil";

import { reportError } from "./store";

/**
 * İndirme ucunun beklenmeyen hatası (P-401, docs/UYARILAR.md): 500 ve düz metin; hangi dosya, neden, kayıt numarası. Aynı
 * numara sunucu günlüğünde ve hata kaydındadır (docs/HATA-KAYDI.md; adresin sorgusu kayda girmez). Kapalı veritabanının hatası
 * kendi kodunu taşır: kaydın kapısı ona bakar, metindeki numara da onunkidir. Kayıt beklenmez.
 */
export function dosyaHatasi(e: unknown, tur: DosyaTuru, request: { nextUrl: { pathname: string }; method: string }, dil: Dil): Response {
  const hata = sunucuHatasi(e);
  const yol = request.nextUrl.pathname;
  const kaydi = requestErrorEntry(e, { path: yol, method: request.method }, { routePath: yol, routeType: "route" });
  const kapali = hata.kapali ? digestOku(kaydi?.digest) : null;
  const kayit = kapali?.kayit ?? yeniKayitNo();
  const digest = kapali ? kaydi!.digest! : uyariDigesti("P-401", kayit);
  console.error(`[dosya] ${yol} hazırlanamadı (${digest})`, e);
  if (kaydi) void reportError({ ...kaydi, digest });
  return new Response(dosyaCumlesi(tur, hata, kayit, dil), { status: 500, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
}

/** Kişinin dili; o da veritabanından okunur, okunamazsa bu cihazda giriş sayfasında seçilen */
const okunabilenDil = (): Promise<Dil> => istekDili().catch(() => girisDili());

/**
 * İndirme ucunun sarmalayıcısı: dosya hazırlanmaya başlamadan da (oturum, şube ve dil okunurken) düşen istek boş bir 500 değil,
 * `dosyaHatasi`nın yanıtını verir. Ucun kendi yakaladığı ve döndürdüğü yanıta dokunmaz; Next'in kesmeleri geçer
 */
export function dosyaUcu<R extends Parameters<typeof dosyaHatasi>[2]>(tur: DosyaTuru, handler: (request: R) => Promise<Response>): (request: R) => Promise<Response> {
  return async (request) => {
    try {
      return await handler(request);
    } catch (e) {
      unstable_rethrow(e);
      return dosyaHatasi(e, tur, request, await okunabilenDil());
    }
  };
}
