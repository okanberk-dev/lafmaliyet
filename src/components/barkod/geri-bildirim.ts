"use client";

import { audioState, play, unlockAudio } from "@/components/panel/live/sounds";
import type { KameraSonucu } from "@/lib/barkod/kamera";
import type { IslemSonucu, Okutma, OkutmaHatasi } from "@/lib/barkod/okutma";

/**
 * Okutmanın ses ve titreşim geri bildirimi (KP-47a; docs/BARKOD.md): başarıda kısa tiz bip, okunamayınca pes iki ton.
 * Ses dosyası yok: panelin bütün sesleri gibi src/components/panel/live/sounds.ts'ten (Web Audio) çalar. Titreşim yalnız
 * destekleyen cihazda (navigator.vibrate; Android Chrome). İkisi de kapatılabilir (kancanın ve kutunun seçenekleri).
 */

export type GeriBildirimTuru = "basari" | "hata";

/** Titreşim deseni (ms): başarıda kısa tek, hatada iki uzun */
export const TITRESIM: Readonly<Record<GeriBildirimTuru, number | number[]>> = { basari: 40, hata: [120, 80, 120] };

export function okutmaGeriBildirimi(tur: GeriBildirimTuru, o: { ses?: boolean; titresim?: boolean } = {}): void {
  if (o.ses !== false) {
    const kind = tur === "basari" ? "okut" : "okut_hata";
    try {
      if (audioState() === "ready") play(kind);
      // Ses henüz açılmadıysa okutmanın tuşu kullanıcı hareketidir: açılır, sonra çalar
      else void unlockAudio().then((ok) => ok && play(kind));
    } catch {
      // ses yoksa sessiz
    }
  }
  if (o.titresim !== false) {
    try {
      navigator.vibrate?.(TITRESIM[tur]);
    } catch {
      // titreşim yoksa yok
    }
  }
}

/**
 * Sesi kullanıcının dokunuşunda açar (kamerayla okutma, KP-47b): kameranın okuması kullanıcı hareketi değildir, iPhone
 * Safari sesi ancak bir dokunuşta açar. Kamera düğmesine ve pencereye dokununca çağrılır
 */
export function sesiHazirla(): void {
  try {
    if (audioState() !== "ready") void unlockAudio().catch(() => false);
  } catch {
    // ses yoksa sessiz
  }
}

/** İşleyicinin sonucunu bildirir: okunduysa bip ve onOkut, okunamadıysa pes ton ve onHata; susturulduysa hiçbir şey */
export function sonucuBildir(
  sonuc: IslemSonucu,
  s: { onOkut: (okutma: Okutma) => void; onHata?: (hata: OkutmaHatasi) => void; ses?: boolean; titresim?: boolean },
): void {
  if (sonuc.tur === "susturuldu") return;
  okutmaGeriBildirimi(sonuc.tur === "okundu" ? "basari" : "hata", s);
  if (sonuc.tur === "okundu") s.onOkut(sonuc.okutma);
  else s.onHata?.(sonuc.hata);
}

/**
 * Kameranın okutmasının sonucunu bildirir (KP-47b). Okutma kutusunun yolundan tek farkı sıra: önce ekran okutmayı alır,
 * sonra ses çalar. Ekran reddederse (`onOkut` ret cümlesini döndürür: sayımda metreyle satılan ürün, okutmaya kapanmış
 * belge) başarı bipi yerine okunamadının sesi ve titreşimi; sonuç `reddedildi` olur, pencere cümleyi gösterir (ekranın
 * uyarısı tam ekran pencerenin arkasında kalır)
 */
export function kameraSonucunuBildir(
  sonuc: IslemSonucu,
  s: { onOkut: (okutma: Okutma) => string | null | void; onHata?: (hata: OkutmaHatasi) => void; ses?: boolean; titresim?: boolean },
): KameraSonucu {
  if (sonuc.tur !== "okundu") {
    sonucuBildir(sonuc, s);
    return sonuc;
  }
  const ret = s.onOkut(sonuc.okutma);
  if (typeof ret === "string" && ret) {
    okutmaGeriBildirimi("hata", s);
    return { tur: "reddedildi", kod: sonuc.okutma.kod, metin: ret };
  }
  okutmaGeriBildirimi("basari", s);
  return sonuc;
}
