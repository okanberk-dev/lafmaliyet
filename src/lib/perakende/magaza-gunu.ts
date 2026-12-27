/**
 * Bugün'ün mağaza kartı (KP-56; docs/BUGUN.md › Mağaza şubesinde): mağazanın süren işleri. Süren sayım ve taslak mal kabul
 * sayanın (`stok.say`) kendi işidir; onay bekleyen sayım ve tamamlanmayı bekleyen stok çıkışı yalnız yetkilinin
 * (`stok.onay`): personel çıkışı tamamlayamaz, sayımı onaylayamaz. Az kalan ürünler de yalnız yetkilinin satırıdır, kasanın son
 * özetinin anıyla. Yalnız sayı ve bağlantı: para, beklenen, fark ve adet yok
 * (kör sayım; kart yabancı para birimli mağazada da çizilir, src/lib/ekran-para.ts › "/panel/bugun"). Metinler şubenin
 * dilinde (mağaza ekranlarının kuralı); Bugün'ün geri kalanı Türkçe.
 *
 * Saf: veritabanına ve Next'e bağlı değil. Veri src/server/perakende/stok-belgesi.ts › magazaGunu.
 */

import { katalog } from "../dil/katalog";
import { MAGAZA_AZ_KALAN_YOLU, MAGAZA_MAL_KABUL_YOLU, MAGAZA_SAYIM_YOLU, MAGAZA_STOK_CIKISI_YOLU } from "./magaza-ekranlari";

/** Mağazanın süren işleri (veri katmanının yanıtı) */
export interface MagazaGunu {
  /** Süren sayım (sayılıyor): sayan herkesin işi. Şubede aynı anda tek açık sayım olur */
  sayim: { id: number; bolum: boolean; /** Bölüm sayımı: deponun seçilen bölümleri */ depoBolumu?: true; acilis: boolean } | null;
  /** Taslak mal kabuller: sayısı ve tekse kimliği (bağlantı doğrudan belgeye) */
  malKabul: { sayi: number; id: number | null };
  /** Onay bekleyen sayım (incelemede: kasa farkı hesapladı). Yalnız yetkilide; sayanın yanıtında null */
  onay: { id: number } | null;
  /** Tamamlanmayı bekleyen stok çıkışları (taslak). Yalnız yetkilide; sayanın yanıtında null */
  cikis: { sayi: number; id: number | null } | null;
  /** Az kalan ürünler: sayısı (Stok özeti'nin az kalan süzgecinin) ve kasanın özetinin anı (ISO). Yalnız yetkilide ve varsa */
  azKalan?: { sayi: number; an: string };
}

export type MagazaGunuSatirKey = "sayim" | "onay" | "mal-kabul" | "cikis" | "az-kalan" | "bos";

export interface MagazaGunuSatiri {
  key: MagazaGunuSatirKey;
  metin: string;
  href: string;
  /** "is": kişinin süren işi; "onay": yetkilinin bekleyeni; "bilgi": iş yok */
  ton: "is" | "onay" | "bilgi";
}

export interface MagazaGunuMetinleri {
  baslik: string;
  /** Kartın başlığındaki düğme (Sayımlar ekranı) */
  sayimDugmesi: string;
  sayim: (o: { bolum: boolean; depoBolumu?: true; acilis: boolean }) => string;
  onay: string;
  malKabul: (n: number) => string;
  cikis: (n: number) => string;
  /** `an`: kasanın özetinin anı, şubenin saatiyle */
  azalan: (n: number, an: string) => string;
  bos: string;
  /** Yetkilinin bekleyen satırındaki noktanın ekran okuyucu etiketi (ActivityItem `dotLabel`) */
  onemli: string;
}

const sayiTr = (n: number) => n.toLocaleString("tr-TR");
const sayiEn = (n: number) => n.toLocaleString("en-GB");

export const MAGAZA_GUNU_METINLERI = katalog<MagazaGunuMetinleri>("mağaza günü", {
  tr: {
    baslik: "Bugün mağazada",
    sayimDugmesi: "Sayım",
    sayim: (o) => (o.acilis ? "Açılış sayımı sürüyor" : o.depoBolumu ? "Bölüm sayımı sürüyor" : o.bolum ? "Kategori sayımı sürüyor" : "Sayım sürüyor"),
    onay: "Sayım onayınızı bekliyor",
    malKabul: (n) => `${sayiTr(n)} mal kabul taslakta`,
    cikis: (n) => `${sayiTr(n)} stok çıkışı tamamlanmayı bekliyor`,
    azalan: (n, an) => `${sayiTr(n)} ürün az kaldı (kasanın ${an} özetine göre)`,
    bos: "Süren sayım ya da taslak belge yok",
    onemli: "Önemli",
  },
  en: {
    baslik: "Today in the store",
    sayimDugmesi: "Stock count",
    sayim: (o) => (o.acilis ? "Opening count in progress" : o.depoBolumu ? "Section count in progress" : o.bolum ? "Category count in progress" : "Count in progress"),
    onay: "A count is waiting for your approval",
    malKabul: (n) => (n === 1 ? "1 goods receipt in draft" : `${sayiEn(n)} goods receipts in draft`),
    cikis: (n) => (n === 1 ? "1 stock removal waiting to be completed" : `${sayiEn(n)} stock removals waiting to be completed`),
    azalan: (n, an) => `${n === 1 ? "1 item is" : `${sayiEn(n)} items are`} running low (as of the till’s summary of ${an})`,
    bos: "No count in progress and no drafts",
    onemli: "Important",
  },
});

export function magazaGunuMetinleri(dil: string | null | undefined): MagazaGunuMetinleri {
  return MAGAZA_GUNU_METINLERI[dil === "en" ? "en" : "tr"];
}

/**
 * Kartın satırları, bu sırayla: onay bekleyen sayım ya da süren sayım (şubede tek açık sayım), taslak mal kabul, tamamlanmayı
 * bekleyen stok çıkışı, az kalan ürünler. Hiçbiri yoksa tek "bos" satırı (Sayımlar'a götürür). Her satır belgeye (tekse) ya da listesine götürür. `anYaz`:
 * özetin anını şubenin saatiyle yazar
 */
export function magazaGunuSatirlari(g: MagazaGunu, dil: string | null | undefined, anYaz: (iso: string) => string = (iso) => iso): MagazaGunuSatiri[] {
  const m = magazaGunuMetinleri(dil);
  const out: MagazaGunuSatiri[] = [];
  if (g.onay) out.push({ key: "onay", metin: m.onay, href: `${MAGAZA_SAYIM_YOLU}/${g.onay.id}`, ton: "onay" });
  else if (g.sayim) out.push({ key: "sayim", metin: m.sayim(g.sayim), href: `${MAGAZA_SAYIM_YOLU}/${g.sayim.id}`, ton: "is" });
  if (g.malKabul.sayi > 0)
    out.push({ key: "mal-kabul", metin: m.malKabul(g.malKabul.sayi), href: g.malKabul.id ? `${MAGAZA_MAL_KABUL_YOLU}/${g.malKabul.id}` : MAGAZA_MAL_KABUL_YOLU, ton: "is" });
  if (g.cikis && g.cikis.sayi > 0)
    out.push({ key: "cikis", metin: m.cikis(g.cikis.sayi), href: g.cikis.id ? `${MAGAZA_STOK_CIKISI_YOLU}/${g.cikis.id}` : MAGAZA_STOK_CIKISI_YOLU, ton: "onay" });
  if (g.azKalan) out.push({ key: "az-kalan", metin: m.azalan(g.azKalan.sayi, anYaz(g.azKalan.an)), href: MAGAZA_AZ_KALAN_YOLU, ton: "is" });
  if (!out.length) out.push({ key: "bos", metin: m.bos, href: MAGAZA_SAYIM_YOLU, ton: "bilgi" });
  return out;
}
