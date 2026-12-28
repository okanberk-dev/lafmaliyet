/**
 * "Kopyala"nın metni (docs/UYARILAR.md › Kopyala): kodun listedeki sabit başlığı ve izinli birkaç alan. Hep Türkçedir, bilinmeyen
 * satır yazılmaz. Serbest metin alanı YOKTUR: ekrandaki cümlede ad ya da tutar, hatanın iletisinde adres ya da anahtar
 * olabilir. Alanların her biri kendi kalıbından geçer; geçmeyen yazılmaz. Metin tarayıcıda kurulur, istek gitmez.
 */

import { ESKI_INDIR_YOLU } from "../asilpos/eski-adlar";
import type { Role } from "../constants";
import { anGunu, anSaati } from "../dil/an";
import { surumMetin } from "../surum-metin";
import { uyariMetin, type UyariKodu } from "./uyari-metin";

const ROL: Partial<Record<Role, string>> = { admin: "yönetici", manager: "müdür", staff: "personel" };

export interface KopyaAlanlari {
  kod: UyariKodu;
  kayit?: string | null;
  /** Ekranın yolu (sorgusuz); kimlikler `…` olur */
  ekran?: string | null;
  an?: Date | string | null;
  surum?: string | null;
  commit?: string | null;
  sube?: string | null;
  /** Tarayıcının kendini tanıttığı metin (user agent); yalnız işletim sistemi ve tarayıcının adı yazılır */
  tarayici?: string | null;
  rol?: Role | null;
}

/**
 * Adresinde kimlik, belge kodu ya da ad taşıyan sayfalar ve uçlar; `*` gizlenir (tests/uyari-kopya.test.ts src/app'teki
 * `[…]` klasörleriyle karşılaştırır)
 */
export const KIMLIKLI_YOLLAR: readonly string[] = [
  "/api/asistan-ses/arac/*",
  "/api/faturalar/*",
  "/api/fiyat-onerileri/*",
  "/api/foto/*",
  "/api/hammaddeler/*",
  "/api/personel/belge/*",
  "/asilpos/indir/*",
  `${ESKI_INDIR_YOLU}/*`,
  "/panel/kontrol/*",
  "/panel/kontrol/duzenle/*",
  "/panel/magaza/depo-transferi/*",
  "/panel/magaza/depolar/*",
  "/panel/magaza/mal-kabul/*",
  "/panel/magaza/sayim/*",
  "/panel/magaza/stok-cikisi/*",
  "/panel/magaza/urunler/*",
  "/panel/subeler/*",
  "/panel/tedarikciler/*",
  "/panel/urunler/*",
  "/yonetim/sube/*",
];

const GIZLI = "…";
/** Sayfa adı: küçük harf ve tire. Rakam, büyük harf, uzun ya da kaçışlı parça kimliktir */
const SAYFA_ADI = /^[a-z][a-z-]{0,23}$/;

/** Ekranın yolu, kimlikleri gizlenmiş; adres değilse null */
export function ekranYolu(yol: string | null | undefined): string | null {
  if (!yol?.startsWith("/") || yol.startsWith("//")) return null;
  const parcalar = yol.split(/[?#]/)[0].split("/").filter(Boolean).slice(0, 8);
  const kalip = KIMLIKLI_YOLLAR.map((k) => k.split("/").filter(Boolean))
    .filter((k) => k.length <= parcalar.length && k.every((p, i) => p === "*" || p === parcalar[i]))
    .sort((a, b) => b.length - a.length)[0];
  return `/${parcalar.map((p, i) => (kalip?.[i] === "*" || !SAYFA_ADI.test(p) ? GIZLI : p)).join("/")}`;
}

/** "iPhone · Safari"; ikisi de tanınmıyorsa null. `dokunma`: iPad kendini Mac diye tanıtır, dokunmatiğinden ayrılır */
export function cihazAdi(tarayici: string | null | undefined, dokunma = 0): string | null {
  const ua = tarayici ?? "";
  const cihaz = /iPhone/.test(ua)
    ? "iPhone"
    : /iPad/.test(ua) || (/Macintosh/.test(ua) && dokunma > 1)
      ? "iPad"
      : /Android/.test(ua)
        ? "Android"
        : /Windows/.test(ua)
          ? "Windows"
          : /Macintosh/.test(ua)
            ? "Mac"
            : /CrOS|Linux/.test(ua)
              ? "Linux"
              : null;
  const ad = /Edg(?:e|A|iOS)?\//.test(ua)
    ? "Edge"
    : /OPR\/|OPiOS\//.test(ua)
      ? "Opera"
      : /SamsungBrowser/.test(ua)
        ? "Samsung"
        : /Firefox\/|FxiOS\//.test(ua)
          ? "Firefox"
          : /Chrome\/|CriOS\//.test(ua)
            ? "Chrome"
            : /Safari\//.test(ua)
              ? "Safari"
              : null;
  return [cihaz, ad].filter(Boolean).join(" · ") || null;
}

/** Şubenin adı; adres, telefon ya da başka bir şey yazılmışsa hiç yazılmaz */
function subeAdi(ad: string | null | undefined): string | null {
  const s = ad?.trim() ?? "";
  return /^[\p{L}\p{N}][\p{L}\p{N} .&'’()-]{0,39}$/u.test(s) && !/\d[\d .()-]{4,}\d|\w\.\w{2,}/u.test(s) ? s : null;
}

const kaliba = (v: string | null | undefined, kalip: RegExp): string | null => (v && kalip.test(v) ? v : null);

function saat(an: Date | string | null | undefined): string | null {
  // Yazıysa yalnız ISO anı: Date serbest metinden de tarih çıkarır
  if (!an || (typeof an === "string" && !/^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(an)) || Number.isNaN(new Date(an).getTime())) return null;
  const [y, a, g] = anGunu(an).split("-");
  return `${g}.${a}.${y} ${anSaati(an)}`;
}

export function kopyaMetni(a: KopyaAlanlari, dokunma = 0): string {
  const surum = kaliba(a.surum, /^\d{1,4}\.\d{1,4}\.\d{1,4}$/);
  const commit = kaliba(a.commit, /^[0-9a-f]{7}$/);
  const satirlar: [string, string | null][] = [
    ["Kayıt no", kaliba(a.kayit, /^\d{1,12}$/)],
    ["Ekran", ekranYolu(a.ekran)],
    ["Saat", saat(a.an)],
    ["Sürüm", surum && (commit ? `${surum} (${commit})` : surum)],
    ["Şube", subeAdi(a.sube)],
    ["Cihaz", cihazAdi(a.tarayici, dokunma)],
    ["Kişi", (a.rol && Object.hasOwn(ROL, a.rol) && ROL[a.rol]) || null],
  ];
  return [`${surumMetin.tr.panel} uyarısı`, `${a.kod} · ${uyariMetin.tr.kod[a.kod].baslik}`, ...satirlar.flatMap(([ad, v]) => (v ? [`${ad}: ${v}`] : []))].join("\n");
}
