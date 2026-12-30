/**
 * Bekleyen okutmaların sonuç cümleleri (docs/MAGAZA-STOK.md › Bekleyen barkod): ürün kaydının ve içe aktarmanın ekranında,
 * şubenin dilinde. Beklenen adet, stok ve maliyet geçmez (kör sayım). Söylenecek yoksa boş liste.
 *
 * Saf: veritabanına ve Next'e bağlı değil.
 */

import type { SubeDili } from "../sube-tipi";
import type { BelgeTuru, EslesmeSonucu } from "./stok-belgesi";

const KAPALI_TR: Record<BelgeTuru, string> = { sayim: "sayımında", mal_kabul: "mal kabulünde", cikis: "stok çıkışında", transfer: "depo transferinde" };
const KAPALI_EN: Record<BelgeTuru, string> = { sayim: "count", mal_kabul: "goods receipt", cikis: "stock removal", transfer: "stock transfer" };

/** `yer`: ürünün sayfasında tek ürün "bu ürün"dür; içe aktarmanın sonucunda ürün adı geçmez, sayısı yazılır */
export function eslesmeMetinleri(e: EslesmeSonucu | null | undefined, dil: SubeDili, yer: "urun" | "aktarma"): string[] {
  if (!e) return [];
  const en = dil === "en";
  const s = (n: number) => n.toLocaleString(en ? "en-GB" : "tr-TR");
  const cogul = (n: number, ad: string) => `${s(n)} ${ad}${n === 1 ? "" : "s"}`;
  const buUrun = yer === "urun" && e.urun === 1;
  const out: string[] = [];
  if (e.okutma)
    out.push(
      en
        ? `${cogul(e.okutma, "waiting scan")} in ${cogul(e.belge, "document")} matched to ${buUrun ? "this product" : cogul(e.urun, "product")}.`
        : `Bekleyen ${s(e.okutma)} okutma ${s(e.belge)} belgede ${buUrun ? "bu ürüne" : `${s(e.urun)} ürüne`} eşleşti.`,
    );
  if (e.bekleyen)
    out.push(
      en
        ? `${cogul(e.bekleyen, "scan")} matched earlier lost ${e.bekleyen === 1 ? "its" : "their"} product and went back to waiting. If the old barcode or stock code is still in use, put it back on the product.`
        : `Daha önce eşleşmiş ${s(e.bekleyen)} okutma ürününü yitirdi ve yeniden beklemeye döndü. Ürünün eski barkodu ya da stok kodu hâlâ kullanılıyorsa geri yazın.`,
    );
  for (const x of e.kapali)
    out.push(
      en
        ? `${x.barkod} was scanned in ${KAPALI_EN[x.tur]} #${x.belgeId}, but that document is closed, so it didn't go into stock.`
        : `${x.barkod} kodu #${x.belgeId} ${KAPALI_TR[x.tur]} okutulmuştu ama belge kapandığı için stoğa girmedi.`,
    );
  if (e.kapaliFazla) out.push(en ? `${cogul(e.kapaliFazla, "more code")} in closed documents didn't go into stock.` : `Kapanmış belgelerde kalan ${s(e.kapaliFazla)} kod daha stoğa girmedi.`);
  if (e.toplanir) out.push(en ? "Units left in an approved count can be added to stock with “Add up counts” in the counts list." : "Onaylanmış sayımda kalan adetler, sayım listesindeki “Sayımları topla” ile stoğa alınabilir.");
  for (const kod of e.adetsiz ?? [])
    out.push(
      en
        ? `Scans of ${kod} are still waiting: the product isn't sold by the piece (metre, kilo), so they can't be matched. Undo them, or correct the unit if it's wrong.`
        : `${kod} kodunun okutmaları bekliyor: ürün adetle satılmadığı için (metre, kilo) eşleşmez. Okutmayı geri alın; satış birimi yanlışsa düzeltin.`,
    );
  if (e.adetsizFazla) out.push(en ? `${cogul(e.adetsizFazla, "more code")} ${e.adetsizFazla === 1 ? "is" : "are"} waiting for the same reason.` : `Aynı nedenle ${s(e.adetsizFazla)} kod daha bekliyor.`);
  return out;
}
