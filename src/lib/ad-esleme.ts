import { asilposAyarHata } from "./asilpos/ayar-hata-metin";
import type { BranchRow } from "./branches";
import { anaParaSubesi } from "./branches";
import { VARSAYILAN_DIL, type Dil } from "./dil";

/**
 * Ad eşlemesinin şube ayrımı (P7; AsilPOS deposunun docs/09-KENYA-PERAKENDE.md §5.1; docs/SUBE.md › Ad eşlemesi ve
 * yabancı şube). Panelin ürünleri (`products`) Türkiye'nin menüsüdür: Türk lirası fiyatı, Türkiye reçetesi ve maliyeti.
 * POS adı hafızası (`pos_mappings`) tektir ve şubesizdir. Para birimi ana para birimi olmayan şubenin (Kenya, KES) satış
 * satırı hiçbir yoldan bu ürünlere bağlanmaz: ne ad hafızasıyla (gün alımı, "adı hatırla"nın yeniden bağlaması, öneriler,
 * Kasada var, ikram ve stok defterinin okuma anı bağı), ne satış kalemi ya da sitenin kalemiyle (kalemler de Türkiye
 * ürünlerine çıkar), ne elle (sunucu eylemi reddeder). Kimliksiz satır ürünsüz kalır; perakende kimliği taşıyan mağaza
 * satırı (KP-20b) yalnız kendi şubesinin perakende kataloğuna bağlanır (src/lib/asilpos/day.ts perakendePosLine). Kasanın
 * kendi hizmet işareti (karaoke gibi) ürün bağı değildir, korunur. Hafızadaki "eski ürün" işareti (`pos_mappings.legacy`) de
 * yabancı şubenin satırında okunmaz: satır eşleşmemiş kalır.
 *
 * Türk lirası şubesinin (Tuzla, Marina; para birimi boş olan da) davranışı aynıdır. Yabancı para birimli şube yokken hiçbir
 * sorguya koşul eklenmez (src/server/asilpos/ad-esleme.ts yabanciHaric).
 */

/** Şubenin satış satırı panelin (Türkiye) ürünlerine bağlanabilir mi: para birimi ana para birimi (boşsa da) ise evet */
export function urunBaglanir(sube: { currency?: string | null } | null | undefined): boolean {
  return !sube || anaParaSubesi({ currency: sube.currency ?? undefined });
}

/**
 * Yabancı para birimli şubenin satırını elle bağlayan eylemin ret metni (ekranı P3'te kapalı; bu sunucu kapısı; yalnız
 * yabancı şubenin satırında görünür, yabanciSatirReddi). Mağaza satırı kasanın perakende kimliğiyle şubenin kataloğuna
 * bağlanır (KP-20b), panelin Türkiye ürününe elle bağlanmaz:
 * "Nairobi başka para birimiyle (KES) çalışıyor; satışları paneldeki ürünlere bağlanmaz, kasanın gönderdiği kimlikle şubenin kataloğuna bağlanır."
 */
export function yabanciSatirMetni(sube: Pick<BranchRow, "name"> & { currency?: string | null }, dil: Dil = VARSAYILAN_DIL): string {
  return asilposAyarHata(dil).esleme.yabanciSube(sube.name, sube.currency ?? null);
}
