"use client";

import { audioState, play, unlockAudio } from "@/components/panel/live/sounds";
import type { KameraKesinSonuc, KameraSonucu } from "@/lib/barkod/kamera";
import { KAMERA_ARAMA_EN_UZUN_MS } from "@/lib/barkod/kamera-anahtar";
import { barkodMetinleri } from "@/lib/barkod/metin";
import type { IslemSonucu, Okutma, OkutmaHatasi } from "@/lib/barkod/okutma";
import { yanitCoz, type OkutDonusu, type OkutmaYaniti } from "@/lib/barkod/yanit";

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

/**
 * Ekranın katalogdan tanıdığı kod okunamadı sayılmaz: sağlama hanesi tutmayan barkod kataloğa öyle girilmiş olabilir, stok
 * kodu da barkoda benzeyebilir. `taniyor` sesten önce sorulur; tanınan kod okunduğu gibi okutma olur
 */
export function taninanOkutma(sonuc: IslemSonucu, taniyor?: (kod: string) => boolean): IslemSonucu {
  if (sonuc.tur !== "okunamadi" || !taniyor?.(sonuc.hata.kod)) return sonuc;
  const { kod, bicim, kaynak, zaman } = sonuc.hata;
  return { tur: "okundu", okutma: { kod, bicim: bicim ?? "diger", kaynak, zaman } };
}

/** Ekran hazır olmadan okunanlar, geldikleri sırayla; ekran hazırsa null */
export type Bekletilen = { current: IslemSonucu[] | null };

/** Ekranın okutmaya dönüşü: yanıt ya da yanıtın sözü (ürünü sunucuda arayan ekran) */
export type KameraOkutDonusu = OkutDonusu | Promise<OkutDonusu>;

function sozMu(d: KameraOkutDonusu): d is Promise<OkutDonusu> {
  return typeof (d as { then?: unknown } | null | undefined)?.then === "function";
}

/** Ekranın yanıtının sesi: kabulde başarı; uyarıda (yazıldı ama katalogda yok) ve retde pes ton */
const yanitinSesi = (y: OkutmaYaniti): GeriBildirimTuru => (y.tur === "kabul" ? "basari" : "hata");

/**
 * Elle, okuyucuyla ve dize biçiminde gelen okutmanın sonucunu bildirir: önce ekran okutmayı alır, sonra yanıtının sesi çalar
 * (yanit.ts). Yanıt vermeyen ekranda okunan kod bip, okunamayan pes ton; ekran söz döndürürse (ürünü sunucuda arayan) ses söz
 * sonuçlanınca çalar, reddedilen söz hatadır; KAMERA_ARAMA_EN_UZUN_MS'yi aşan aramada pes ton çalar, geç gelen yanıt ses çıkarmaz. Susturulan okutmada hiçbir şey. `almaz`: ekran şu an okutma yazmıyor (sayılan
 * bölüm seçilmedi); pes ton beklemeden çalar, onOkut nedenini ekrana yazar. `bekletilen`: ekran daha hazır değilse sonuç bildirilmez, ekranın sırasına girer
 * (kanca ve kutu aynı sırayı paylaşır); ekran sonra verir
 */
export function sonucuBildir(
  islem: IslemSonucu,
  s: { onOkut: (okutma: Okutma) => KameraOkutDonusu; onHata?: (hata: OkutmaHatasi) => KameraOkutDonusu; taniyor?: (kod: string) => boolean; almaz?: () => boolean; bekletilen?: Bekletilen; ses?: boolean; titresim?: boolean },
): void {
  if (s.bekletilen?.current) return void s.bekletilen.current.push(islem);
  const sonuc = taninanOkutma(islem, s.taniyor);
  if (sonuc.tur === "susturuldu") return;
  const okundu = sonuc.tur === "okundu";
  const almaz = okundu && !!s.almaz?.();
  if (almaz) okutmaGeriBildirimi("hata", s);
  const d = okundu ? s.onOkut(sonuc.okutma) : s.onHata?.(sonuc.hata);
  if (almaz) return;
  if (!sozMu(d)) {
    okutmaGeriBildirimi(d || okundu ? yanitinSesi(yanitCoz(d)) : "hata", s);
    return;
  }
  // Ses, okutmanın tuşu sürerken açılır: yanıt gelince artık kullanıcı hareketi sayılmaz
  if (s.ses !== false) sesiHazirla();
  let caldi = false;
  const cal = (tur: GeriBildirimTuru) => {
    if (caldi) return;
    caldi = true;
    clearTimeout(sure);
    okutmaGeriBildirimi(tur, s);
  };
  const sure = setTimeout(() => cal("hata"), KAMERA_ARAMA_EN_UZUN_MS);
  d.then(
    (y) => cal(y || okundu ? yanitinSesi(yanitCoz(y)) : "hata"),
    () => cal("hata"),
  );
}

/**
 * Kameranın bildirim seçenekleri: ekran, okunamayan, ses, titreşim ve arama hatasının dili. `onOkut`un ikinci argümanı
 * okutmanın sinyali: pencere aramadan vazgeçince (KAMERA_ARAMA_EN_UZUN_MS doldu ya da pencere kapandı) iptal edilir; ürünü
 * sunucuda arayan ekran geç gelen yanıtla sayfayı değiştirmeden önce ona bakar
 */
export interface KameraBildirimi {
  onOkut: (okutma: Okutma, sinyal: AbortSignal) => KameraOkutDonusu;
  onHata?: (hata: OkutmaHatasi) => void;
  /** Okunamayan kodu ekran katalogdan tanıyor mu (`taninanOkutma`) */
  taniyor?: (kod: string) => boolean;
  ses?: boolean;
  titresim?: boolean;
  /** Arama hatası cümlesinin dili (şubenin dili; tanınmayan Türkçe) */
  dil?: string | null;
}

/** Ekranın yanıtının sesi ve pencerenin kesin sonucu */
function yanitiBildir(y: OkutmaYaniti, okutma: Okutma, s: KameraBildirimi): KameraKesinSonuc {
  okutmaGeriBildirimi(yanitinSesi(y), s);
  if (y.tur === "kabul") return { tur: "okundu", okutma, ...(y.ad !== undefined ? { ad: y.ad } : {}), ...(y.ayrinti !== undefined ? { ayrinti: y.ayrinti } : {}) };
  if (y.tur === "uyari") return { tur: "uyari", kod: okutma.kod, metin: y.metin, ...(y.ad !== undefined ? { ad: y.ad } : {}) };
  return { tur: "reddedildi", kod: okutma.kod, metin: y.metin, ...(y.eylemler ? { eylemler: y.eylemler } : {}) };
}

/**
 * Kameranın okutmasının sonucunu bildirir (KP-47b). Okutma kutusunun yolu gibi önce ekran okutmayı alır, sonra ses çalar;
 * ekranın yanıtı (yanit.ts) sesi seçer. Farkı, yanıtın pencereye de dönmesi ve aramanın süresi. Kabulde başarı bipi; uyarıda (yazıldı ama katalogda yok) ve
 * retde (sayımda metreyle satılan ürün, okutmaya kapanmış belge, bulunamayan ürün) okunamadının sesi ve titreşimi, pencere
 * ekranın cümlesini gösterir (ekranın uyarısı tam ekran pencerenin arkasında kalır). Ekran söz döndürürse (ürünü sunucuda
 * arayan Ürün bul, Ürünler) sonuç `bekliyor` olur, ses söz sonuçlanınca çalar; reddedilen söz ve KAMERA_ARAMA_EN_UZUN_MS'yi
 * aşan arama arama hatasıdır, geç gelen yanıt yok sayılır. Süre dolunca ya da pencere vazgeçince (`vazgec`: pencere
 * kapandı; ses çalmaz, sonuç susturuldu) okutmanın sinyali iptal edilir: ekran geç gelen yanıtla sayfayı değiştirmez
 */
export function kameraSonucunuBildir(islem: IslemSonucu, s: KameraBildirimi): KameraSonucu {
  const sonuc = taninanOkutma(islem, s.taniyor);
  if (sonuc.tur !== "okundu") {
    // Okunmayan ya da susturulan okutmada ekran çağrılmaz
    sonucuBildir(sonuc, { ...s, bekletilen: undefined, onOkut: () => {} });
    return sonuc;
  }
  const { okutma } = sonuc;
  const iptal = new AbortController();
  const d = s.onOkut(okutma, iptal.signal);
  if (!sozMu(d)) return yanitiBildir(yanitCoz(d), okutma, s);
  const aramaHatasi = (): OkutmaYaniti => ({ tur: "ret", metin: barkodMetinleri(s.dil).kameraAramaHatasi });
  let vazgec = () => {};
  const kesin = new Promise<KameraKesinSonuc>((coz) => {
    let bitti = false;
    const bitir = (y: OkutmaYaniti | null) => {
      if (bitti) return;
      bitti = true;
      clearTimeout(sure);
      if (y === null) {
        iptal.abort();
        coz({ tur: "susturuldu", kod: okutma.kod });
        return;
      }
      coz(yanitiBildir(y, okutma, s));
    };
    const sure = setTimeout(() => {
      iptal.abort();
      bitir(aramaHatasi());
    }, KAMERA_ARAMA_EN_UZUN_MS);
    vazgec = () => bitir(null);
    d.then(
      (y) => bitir(yanitCoz(y)),
      () => bitir(aramaHatasi()),
    );
  });
  return { tur: "bekliyor", kod: okutma.kod, sonuc: kesin, vazgec: () => vazgec() };
}
