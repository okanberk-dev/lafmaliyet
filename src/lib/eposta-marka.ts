// E-postanın markası (docs/BILDIRIMLER.md › E-postanın markası). İki kural: şubeyi anlatan e-posta (gün sonu, kasa raporu,
// fotoğraf, Pavo, şubenin sabah ve haftalık özeti, kurulum) ANLATTIĞI şubenin markasıyla, alıcı kim olursa olsun; kişiye
// giden e-posta (davet, parola, vardiya, kontrol listesi, yeni cihaz) KİŞİNİN kilitli olduğu şubenin markasıyla. Birden çok
// şubenin raporunu alan kişiye her rapor ayrı e-postadır: her biri kendi şubesinin markasını taşır. Şube mağaza ya da yurt
// dışıysa (`kimlikZorunlu`) L'Affogato'nun adı, logosu ve gönderen adı yok; yerinde panelin kendi adı. Kafeler, şubesiz hesap
// ve işletme geneli e-posta L'Affogato markalı (bugünkü gibi, bayt bayt). Dil markadan ayrıdır: aynı marka alıcının dilinde
// (docs/BILDIRIMLER.md › Alıcının dili). Saf (tests/eposta-marka.test.ts).

import type { Dil } from "./dil";
import { markaMetin } from "./marka-metin";
import { kimlikZorunlu } from "./sube-tipi";

/** `laffogato`: kafelerin markası (varsayılan); `asil`: panelin kendi adı (mağaza ve yurt dışı şubesi) */
export type EpostaMarkasi = "laffogato" | "asil";

/** Şubenin e-posta markası. Şube yoksa (yönetici, şubesiz personel) kafelerin markası */
export function epostaMarkasi(sube: { country?: string | null; businessType?: string | null } | null | undefined): EpostaMarkasi {
  return sube && kimlikZorunlu(sube) ? "asil" : "laffogato";
}

/** Kütükten, bir şubenin markası: kişinin kilitli olduğu ya da e-postanın anlattığı (şubesiz ya da kütükte olmayan: kafelerin markası) */
export function epostaMarkasiOf(branches: readonly { id: string; country?: string | null; businessType?: string | null }[], branchId: string | null | undefined): EpostaMarkasi {
  return epostaMarkasi(branchId ? branches.find((b) => b.id === branchId) : null);
}

/**
 * Birden çok şubeyi kapsayabilen e-postanın markası (sabah özetinin alıcı grubu): yalnız kapsamdaki şubelerin HEPSİ mağaza
 * ya da yurt dışıysa "asil". Kapsam boşsa (işletme geneli) ya da içinde bir kafe varsa kafelerin markası
 */
export function kapsaminMarkasi(branches: Parameters<typeof epostaMarkasiOf>[0], branchIds: readonly string[]): EpostaMarkasi {
  return branchIds.length > 0 && branchIds.every((id) => epostaMarkasiOf(branches, id) === "asil") ? "asil" : "laffogato";
}

/**
 * Hesabın markası, kütükten: panelin kabuğu, davet ve parola sayfaları, kurtarma kodları dosyası. E-postanınkiyle aynı kural
 * (src/server/notify/hesap-markasi.ts › hesapMarkasi, hesabın kimliğiyle okur): kişi kilitli olduğu şubenin, şubelerle sınırlı
 * yönetici şubelerinin hepsinin markasıyla. Yönetici ve şubesiz personel hangi şubeyi seçerse seçsin kafelerin markasını görür
 */
export function hesapMarkasiOf(branches: Parameters<typeof epostaMarkasiOf>[0], kisi: { branchId?: string | null; subeKapsami?: readonly string[] | null }): EpostaMarkasi {
  return kisi.subeKapsami ? kapsaminMarkasi(branches, kisi.subeKapsami) : epostaMarkasiOf(branches, kisi.branchId);
}

/**
 * Modelin İngilizce istemlerinde işletme: `tanim` işletmenin kim olduğu, `tur` metnin içindeki adı ("the café's own list").
 * Mağazada ve yurt dışı şubesinde kafe de mağaza da olabilir: ikisini de söyler, ad ve şehir yazmaz. İstem yalnız markaya göre
 * değişir (sabit önek önbelleğe yazılır); şubenin adı konmaz
 */
export const ISTEMDE_ISLETME: Record<EpostaMarkasi, { tanim: string; tur: string }> = {
  laffogato: { tanim: "L'Affogato, a café in Istanbul", tur: "café" },
  asil: { tanim: "a shop or café", tur: "business" },
};

/** Metnin başındaki işletme satırı ("L'Affogato · 21.12.2026") */
export const MARKA_ADI: Record<EpostaMarkasi, string> = { laffogato: "L'Affogato", asil: "Asil yönetim paneli" };
/** Aynı ad belgenin dilinde (aylık PDF, vardiya planı); kafelerin markası iki dilde aynı */
export const markaAdi = (marka: EpostaMarkasi, dil: Dil): string => (marka === "asil" ? markaMetin(dil).panelAdi : MARKA_ADI[marka]);
/** Panelin adının gövdesi: "… yönetim paneline davet edildiniz" (ek çağıranda) */
export const MARKA_YONETIM_PANELI: Record<EpostaMarkasi, string> = { laffogato: "L'Affogato yönetim panel", asil: "Asil yönetim panel" };
/** Konuda kısa adı: "… paneline davetlisiniz" (ek çağıranda) */
export const MARKA_PANELI: Record<EpostaMarkasi, string> = { laffogato: "L'Affogato panel", asil: "Asil yönetim panel" };
/** İkisi alıcının dilinde: Türkçede adın gövdesi (ek cümlede), İngilizcede adın kendisi ("the Asil admin panel") */
export const yonetimPaneliAdi = (marka: EpostaMarkasi, dil: Dil): string => (dil === "en" ? (marka === "asil" ? markaMetin.en.panelAdi : "L’Affogato admin panel") : MARKA_YONETIM_PANELI[marka]);
export const panelAdi = (marka: EpostaMarkasi, dil: Dil): string => (dil === "en" ? (marka === "asil" ? markaMetin.en.panelAdi : "L’Affogato panel") : MARKA_PANELI[marka]);

/** Gönderen adı (ASCII: adı olduğu gibi e-posta başlığına girer) */
const GONDEREN_ADI = "Asil Panel";

/**
 * Gönderen, alıcının markasıyla: `asil`'de yalnız görünen ad değişir ("Asil Panel <bildirim@…>"), adres aynı kalır
 * (doğrulanmış alan adı tektir). Adres ayıklanamazsa gönderen olduğu gibi: yanlış gönderen e-postayı düşürürdü
 */
export function markaliGonderen(from: string, marka: EpostaMarkasi): string {
  if (marka === "laffogato") return from;
  const adres = /<\s*([^<>\s]+@[^<>\s]+)\s*>\s*$/.exec(from)?.[1] ?? (/^[^<>\s]+@[^<>\s]+$/.test(from.trim()) ? from.trim() : null);
  return adres ? `${GONDEREN_ADI} <${adres}>` : from;
}
