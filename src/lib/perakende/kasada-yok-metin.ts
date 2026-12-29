import { KASA_MENUYU_YENILE } from "@/lib/asilpos/kasa-yollari";

import { katalog } from "../dil/katalog";
import type { KasadaYok, KasayaGitmemeNedeni } from "./kasada-yok";

/**
 * Ürünü kasada olmayan belgenin metinleri, kişinin dilinde (docs/MAGAZA-STOK.md › Ürünü kasaya inmemiş belge): belge ekranı,
 * liste ve Tamamla penceresi. Kasanın düğme adları kasadakinin aynısıdır; Türkçe metin İngilizcesini de söyler, mağazanın
 * kasası İngilizce olabilir.
 *
 * Saf: DOM'a ve Next'e bağlı değil.
 */

interface KasadaYokMetinleri {
  /** Bekleyen belgenin başlığı; kasa sayı bildirmediyse null */
  bekliyor: (n: number | null) => string;
  /** Tamamla penceresinde: engel değil, uyarı */
  tamamlarken: (n: number) => string;
  tamamlarkenNot: string;
  /** Adların üstünde: kesinse, değilse (`n` kasanın sayısı), kasa hiç stok bildirmediyse, Tamamla penceresinde */
  adlar: string;
  adlarBelirsiz: (n: number | null) => string;
  adlarGitmeyen: string;
  adlarTamamla: string;
  /** Kasanın sayıp panelin adını bilmediği ürünler */
  adsiz: (n: number) => string;
  /** Adların dayandığı bildirim; ardından anı yazılır */
  bildirim: string;
  /** Uzun ad listesinin düğmesi; `daha`: panelde düzeltilecekler üstünde açık yazılı */
  goster: (n: number, daha: boolean) => string;
  neden: Record<KasayaGitmemeNedeni, string>;
  /** Adımların başlığı: panelde düzeltilecek ürün varsa iş vardır, yoksa kasa kendisi halleder */
  adimlar: (duzeltilecek: boolean) => string;
  adim: {
    /** Belgede, düzeltebilene (yönetici, müdür); düzeltemeyen personele; Tamamla penceresinde ikisi */
    duzelt: Record<"belge" | "tamamla", (yetkili: boolean) => string>;
    /** `obur`: düzeltilecek ürün de var */
    gelir: (obur: boolean) => string;
    acele: string;
    islenir: string;
  };
  sayimlar: string;
  /** Listenin satırında tek cümle */
  listede: (v: KasadaYok) => string;
  /** Kasanın sırada beklettiği sayımda: önce işlenmesi gereken belgeler */
  oncekiler: string;
}

const tr = (n: number) => n.toLocaleString("tr-TR");
const en = (n: number) => n.toLocaleString("en-GB");
const urun = (n: number) => `${en(n)} ${n === 1 ? "product" : "products"}`;

const GITMEZ = "Yanında nedeni yazan ürün kasaya gitmez:";
const DUZELTILSIN = `${GITMEZ} müdüre haber verin, ürün panelde düzeltilsin.`;
const NOT_SENT = "A product with a reason next to it is not sent to the till:";
const HAVE_CORRECTED = `${NOT_SENT} tell the manager, it has to be corrected in the panel.`;

/** "Bowl, Mug ve 2 ürün daha": en çok iki ad; adlar kesin değilse boş */
function kisaAdlar(v: KasadaYok, kalan: (n: number) => string): string {
  if (!v.kesin || !v.urunler.length) return "";
  const adlar = v.urunler.slice(0, 2).map((u) => u.ad).join(", ");
  const n = (v.sayi ?? v.urunler.length) - Math.min(2, v.urunler.length);
  return ` (${adlar}${n > 0 ? kalan(n) : ""})`;
}

/** Listedeki satırın ikinci cümlesi. Adlar kesin değilken nedenli ürün varsa eksik olan, kendiliğinden gelecek öbür ürün olabilir */
const sonrasi = (v: KasadaYok, m: { duzelt: string; belirsiz: string; gelir: string }) => (!v.urunler.some((u) => u.neden) ? m.gelir : v.kesin ? m.duzelt : m.belirsiz);

const TR: KasadaYokMetinleri = {
  bekliyor: (n) => (n ? `Kasa bekliyor: ${tr(n)} ürün kasada yok` : "Kasa bekliyor: kasada olmayan ürün var"),
  tamamlarken: (n) => `${tr(n)} ürün kasada görünmüyor: tamamlarsanız belge, ${n === 1 ? "bu ürün" : "bu ürünler"} kasaya inene kadar bekler`,
  tamamlarkenNot: "Tamamlayabilirsiniz, okuttuklarınız kaybolmaz.",
  adlar: "Kasada olmayan ürünler",
  adlarBelirsiz: (n) => `Kasanın son stok bildiriminde olmayan ürünler${n ? ` (${tr(n)} tanesi kasada hâlâ yok)` : ""}`,
  adlarGitmeyen: "Kasaya gönderilmeyen ürünler",
  adlarTamamla: "Kasada görünmeyen ürünler",
  adsiz: (n) => `ve ${tr(n)} ürün daha: kasa adını bildirmedi`,
  bildirim: "Kasanın son stok bildirimi:",
  goster: (n, daha) => `${tr(n)} ürünü ${daha ? "daha " : ""}göster`,
  neden: { arsivde: "arşivde", satis_disi: "satışta değil", fiyat_sifir: "fiyatı yok", vergi_kodu: "KDV oranı geçersiz", kdv_yok: "KDV oranı seçilmemiş" },
  adimlar: (duzeltilecek) => (duzeltilecek ? "Ne yapmalı?" : "Ne olacak?"),
  adim: {
    duzelt: {
      belge: (yetkili) => (yetkili ? `${GITMEZ} önce Ürünler ekranında düzeltin. Kasada hiç satılmayacaksa belgeyi geri çekin, o ürün olmadan yenisini açın.` : DUZELTILSIN),
      tamamla: (yetkili) => `${yetkili ? `${GITMEZ} önce Ürünler ekranında düzeltin.` : DUZELTILSIN} Kasada hiç satılmayacaksa okutmasını bu belgeden geri alın.`,
    },
    gelir: (obur) => `${obur ? "Öbür ürünler" : "Ürünler"} kasaya kendiliğinden gelir, gün kapalıyken de: kasa bilgisayarının açık ve internete bağlı olması yeter. Genellikle 20 dakika içinde.`,
    acele: `Acele varsa kasada ${KASA_MENUYU_YENILE}'ye basın (İngilizce kasada Admin › Products › Refresh products); hemen gelir.`,
    islenir: "Ürünler gelince belge kendiliğinden işlenir, yeniden okutmak gerekmez.",
  },
  sayimlar: "Bu belge beklerken sayımlar da uygulanmaz.",
  listede: (v) =>
    `${TR.bekliyor(v.sayi)}${kisaAdlar(v, (n) => ` ve ${tr(n)} ürün daha`)}. ${sonrasi(v, { duzelt: "Önce ürünün panelde düzeltilmesi gerekir: nedeni belgede yazar", belirsiz: "Ne olacağı belgede yazar", gelir: "Ürünler kendiliğinden gelir, belge kendiliğinden işlenir" })}`,
  oncekiler: "Beklenen belge:",
};

const EN: KasadaYokMetinleri = {
  bekliyor: (n) => (n ? `The till is waiting: ${urun(n)} ${n === 1 ? "is" : "are"} not on the till` : "The till is waiting: some products are not on the till"),
  tamamlarken: (n) => `${urun(n)} ${n === 1 ? "doesn't" : "don't"} seem to be on the till: if you complete now, the document waits until the till has ${n === 1 ? "it" : "them"}`,
  tamamlarkenNot: "You can still complete, your scans are kept.",
  adlar: "Not on the till",
  adlarBelirsiz: (n) => `Not in the till's last stock report${n ? ` (${en(n)} of them ${n === 1 ? "is" : "are"} still not on the till)` : ""}`,
  adlarGitmeyen: "Not sent to the till",
  adlarTamamla: "Not seen on the till",
  adsiz: (n) => `and ${en(n)} more ${n === 1 ? "product" : "products"} the till didn't name`,
  bildirim: "The till's last stock report:",
  goster: (n, daha) => (daha ? `Show ${en(n)} more ${n === 1 ? "product" : "products"}` : `Show ${urun(n)}`),
  neden: { arsivde: "archived", satis_disi: "not on sale", fiyat_sifir: "no price", vergi_kodu: "invalid VAT rate", kdv_yok: "no VAT rate chosen" },
  adimlar: (duzeltilecek) => (duzeltilecek ? "What to do" : "What happens next"),
  adim: {
    duzelt: {
      belge: (yetkili) => (yetkili ? `${NOT_SENT} correct it on the Products screen first. If the till will never sell it, withdraw the document and open a new one without it.` : HAVE_CORRECTED),
      tamamla: (yetkili) => `${yetkili ? `${NOT_SENT} correct it on the Products screen first.` : HAVE_CORRECTED} If the till will never sell it, undo its scans in this document.`,
    },
    gelir: (obur) => `The ${obur ? "other " : ""}products reach the till by themselves, even while the day is closed: the till computer only has to be on and online. Usually within 20 minutes.`,
    acele: "If you are in a hurry, tap Admin › Products › Refresh products on the till; they arrive at once.",
    islenir: "Once the products are there, the document is applied by itself, no need to scan again.",
  },
  sayimlar: "While this document waits, counts are not applied either.",
  listede: (v) =>
    `${EN.bekliyor(v.sayi)}${kisaAdlar(v, (n) => ` and ${en(n)} more ${n === 1 ? "product" : "products"}`)}. ${sonrasi(v, { duzelt: "The product has to be corrected in the panel first: the document shows why", belirsiz: "The document shows what happens next", gelir: "The products reach the till by themselves and the document is then applied by itself" })}`,
  oncekiler: "Waiting for:",
};

export const kasadaYokMetin = katalog<KasadaYokMetinleri>("kasada olmayan ürün", { tr: TR, en: EN });

export const kasadaYokMetinleri = (dil: string | null | undefined): KasadaYokMetinleri => (dil === "en" ? kasadaYokMetin.en : kasadaYokMetin.tr);
