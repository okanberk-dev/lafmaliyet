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
  /** Adların üstünde: kesinse, değilse (`n` kasanın sayısı) */
  adlar: string;
  adlarBelirsiz: (n: number | null) => string;
  /** Kasanın sayıp panelin adını bilmediği ürünler */
  adsiz: (n: number) => string;
  /** Adların dayandığı bildirim; ardından anı yazılır */
  bildirim: string;
  /** Uzun ad listesinin düğmesi */
  goster: (n: number) => string;
  neden: Record<KasayaGitmemeNedeni, string>;
  /** Adımların başlığı: panelde düzeltilecek ürün varsa iş vardır, yoksa kasa kendisi halleder */
  adimlar: (duzeltilecek: boolean) => string;
  adim: { duzelt: string; gelir: string; acele: string; islenir: string };
  sayimlar: string;
  /** Listenin satırında tek cümle */
  listede: (v: KasadaYok) => string;
  /** Kasanın sırada beklettiği sayımda: önce işlenmesi gereken belgeler */
  oncekiler: string;
}

const tr = (n: number) => n.toLocaleString("tr-TR");
const en = (n: number) => n.toLocaleString("en-GB");
const urun = (n: number) => `${en(n)} ${n === 1 ? "product" : "products"}`;

/** "Bowl, Mug ve 2 ürün daha": en çok iki ad; adlar kesin değilse boş */
function kisaAdlar(v: KasadaYok, kalan: (n: number) => string): string {
  if (!v.kesin || !v.urunler.length) return "";
  const adlar = v.urunler.slice(0, 2).map((u) => u.ad).join(", ");
  const n = (v.sayi ?? v.urunler.length) - Math.min(2, v.urunler.length);
  return ` (${adlar}${n > 0 ? kalan(n) : ""})`;
}

const nedenliVar = (v: KasadaYok) => v.urunler.some((u) => u.neden);

const TR: KasadaYokMetinleri = {
  bekliyor: (n) => (n ? `Kasa bekliyor: ${tr(n)} ürün kasada yok` : "Kasa bekliyor: kasada olmayan ürün var"),
  tamamlarken: (n) => `${tr(n)} ürün kasada görünmüyor: tamamlarsanız belge, ${n === 1 ? "bu ürün" : "bu ürünler"} kasaya inene kadar bekler`,
  tamamlarkenNot: "Tamamlayabilirsiniz, okuttuklarınız kaybolmaz.",
  adlar: "Kasada olmayan ürünler",
  adlarBelirsiz: (n) => `Kasanın son stok bildiriminde olmayan ürünler${n ? ` (${tr(n)} tanesi kasada hâlâ yok)` : ""}`,
  adsiz: (n) => `ve ${tr(n)} ürün daha: kasa adını bildirmedi`,
  bildirim: "Kasanın son stok bildirimi:",
  goster: (n) => `${tr(n)} ürünü göster`,
  neden: { arsivde: "arşivde", satis_disi: "satışta değil", fiyat_sifir: "fiyatı yok", vergi_kodu: "KDV oranı geçersiz", kdv_yok: "KDV oranı seçilmemiş" },
  adimlar: (duzeltilecek) => (duzeltilecek ? "Ne yapmalı?" : "Ne olacak?"),
  adim: {
    duzelt: "Yanında nedeni yazan ürün kasaya gitmez: önce Ürünler ekranında düzeltin. Kasada hiç satılmayacaksa belgeyi geri çekin, o ürün olmadan yenisini açın.",
    gelir: "Ürünler kasaya kendiliğinden gelir, gün kapalıyken de: kasa bilgisayarının açık ve internete bağlı olması yeter. Genellikle 20 dakika içinde.",
    acele: `Acele varsa kasada ${KASA_MENUYU_YENILE}'ye basın (İngilizce kasada Admin › Products › Refresh products); hemen gelir.`,
    islenir: "Ürünler gelince belge kendiliğinden işlenir, yeniden okutmak gerekmez.",
  },
  sayimlar: "Bu belge beklerken sayımlar da uygulanmaz.",
  listede: (v) =>
    `${TR.bekliyor(v.sayi)}${kisaAdlar(v, (n) => ` ve ${tr(n)} ürün daha`)}. ${nedenliVar(v) ? "Önce ürünü panelde düzeltin: nedeni belgede yazar" : "Ürünler kendiliğinden gelir, belge kendiliğinden işlenir"}`,
  oncekiler: "Beklenen belge:",
};

const EN: KasadaYokMetinleri = {
  bekliyor: (n) => (n ? `The till is waiting: ${urun(n)} ${n === 1 ? "is" : "are"} not on the till` : "The till is waiting: some products are not on the till"),
  tamamlarken: (n) => `${urun(n)} ${n === 1 ? "doesn't" : "don't"} seem to be on the till: if you complete now, the document waits until the till has ${n === 1 ? "it" : "them"}`,
  tamamlarkenNot: "You can still complete, your scans are kept.",
  adlar: "Not on the till",
  adlarBelirsiz: (n) => `Not in the till's last stock report${n ? ` (${en(n)} of them ${n === 1 ? "is" : "are"} still not on the till)` : ""}`,
  adsiz: (n) => `and ${en(n)} more ${n === 1 ? "product" : "products"} the till didn't name`,
  bildirim: "The till's last stock report:",
  goster: (n) => `Show ${urun(n)}`,
  neden: { arsivde: "archived", satis_disi: "not on sale", fiyat_sifir: "no price", vergi_kodu: "invalid VAT rate", kdv_yok: "no VAT rate chosen" },
  adimlar: (duzeltilecek) => (duzeltilecek ? "What to do" : "What happens next"),
  adim: {
    duzelt: "A product with a reason next to it is not sent to the till: correct it on the Products screen first. If the till will never sell it, withdraw the document and open a new one without it.",
    gelir: "The products reach the till by themselves, even while the day is closed: the till computer only has to be on and online. Usually within 20 minutes.",
    acele: "If you are in a hurry, tap Admin › Products › Refresh products on the till; they arrive at once.",
    islenir: "Once the products are there, the document is applied by itself, no need to scan again.",
  },
  sayimlar: "While this document waits, counts are not applied either.",
  listede: (v) =>
    `${EN.bekliyor(v.sayi)}${kisaAdlar(v, (n) => ` and ${en(n)} more ${n === 1 ? "product" : "products"}`)}. ${nedenliVar(v) ? "Correct the product in the panel first: the document shows why" : "The products reach the till by themselves and the document is then applied by itself"}`,
  oncekiler: "Waiting for:",
};

export const kasadaYokMetin = katalog<KasadaYokMetinleri>("kasada olmayan ürün", { tr: TR, en: EN });

export const kasadaYokMetinleri = (dil: string | null | undefined): KasadaYokMetinleri => (dil === "en" ? kasadaYokMetin.en : kasadaYokMetin.tr);
