/**
 * Bugün'ün mağaza kartı (KP-56; docs/BUGUN.md › Mağaza şubesinde): mağazanın süren işleri. Süren sayım ve taslak mal kabul
 * sayanın (`stok.say`) kendi işidir; onay bekleyen sayım ve tamamlanmayı bekleyen stok çıkışı yalnız yetkilinin
 * (`stok.onay`): personel çıkışı tamamlayamaz, sayımı onaylayamaz. Az kalan ve Mağaza'da eksiye düşen ürünler de yalnız yetkilinin satırıdır, kasanın son
 * özetinin anıyla. Yalnız sayı ve bağlantı: para, beklenen, fark ve adet yok
 * (kör sayım; kart yabancı para birimli mağazada da çizilir, src/lib/ekran-para.ts › "/panel/bugun"). Metinler şubenin
 * dilinde (mağaza ekranlarının kuralı); Bugün'ün geri kalanı Türkçe.
 *
 * Saf: veritabanına ve Next'e bağlı değil. Veri src/server/perakende/stok-belgesi.ts › magazaGunu.
 */

import { katalog } from "../dil/katalog";
import { bekleyenCumlesi, bekleyenYolu, ilkHarfiKucuk } from "./bekleyen-belge";
import type { MagazaEksi } from "./magaza-eksi";
import { MAGAZA_AZ_KALAN_YOLU, MAGAZA_EKSI_YOLU, MAGAZA_MAL_KABUL_YOLU, MAGAZA_SAYIM_YOLU, MAGAZA_STOK_CIKISI_YOLU } from "./magaza-ekranlari";

/** Mağazanın süren işleri (veri katmanının yanıtı) */
export interface MagazaGunu {
  /** Süren sayım (sayılıyor): sayan herkesin işi. Her yerin (Mağaza, depo) ayrı sayımı olabilir: en son açılan, birden çoksa `sayi` */
  sayim: { id: number; bolum: boolean; /** Bölüm sayımı: deponun seçilen bölümleri */ depoBolumu?: true; acilis: boolean; sayi?: number } | null;
  /** Taslak mal kabuller: sayısı ve tekse kimliği (bağlantı doğrudan belgeye) */
  malKabul: { sayi: number; id: number | null };
  /** Onay bekleyen sayım (incelemede: kasa farkı hesapladı). Yalnız yetkilide; sayanın yanıtında null. Birden çoksa `sayi` */
  onay: { id: number; sayi?: number } | null;
  /** Tamamlanmayı bekleyen stok çıkışları (taslak). Yalnız yetkilide; sayanın yanıtında null */
  cikis: { sayi: number; id: number | null } | null;
  /** Az kalan ürünler: sayısı (Stok özeti'nin az kalan süzgecinin) ve kasanın özetinin anı (ISO). Yalnız yetkilide ve varsa */
  azKalan?: { sayi: number; an: string };
  /** Mağaza'da eksiye düşen ürünler ve iç depoda adedi olanları, kasanın özetinin anıyla (./magaza-eksi.ts). Yalnız yetkilide ve varsa */
  eksi?: MagazaEksi & { an: string };
}

export type MagazaGunuSatirKey = "sayim" | "onay" | "mal-kabul" | "cikis" | "eksi" | "az-kalan" | "bos";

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
  sayim: (o: { bolum: boolean; depoBolumu?: true; acilis: boolean; sayi?: number }) => string;
  onay: (n: number) => string;
  malKabul: (n: number) => string;
  cikis: (n: number) => string;
  /** `an`: kasanın özetinin anı, şubenin saatiyle */
  azalan: (n: number, an: string) => string;
  /** Mağaza'da eksiye düşen `n` ürün, `depoda` tanesi iç depoda; `bekleyen`: kasayı bekleyen belgeler (`cumle` ./bekleyen-belge.ts'ten, `duzelen`: onlarla düzelecek, `depoyaGelen`: malı onlarla iç depoya girecek ürün). Üçünün de dışında kalan ürünün malı hiçbir yerde görünmüyor: mal kabulü ya da sayımı istenir */
  eksi: (n: number, depoda: number, an: string, bekleyen?: { cumle: string; duzelen: number; depoyaGelen?: number }) => string;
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
    sayim: (o) => (o.sayi ? `${sayiTr(o.sayi)} sayım sürüyor` : o.acilis ? "Açılış sayımı sürüyor" : o.depoBolumu ? "Bölüm sayımı sürüyor" : o.bolum ? "Kategori sayımı sürüyor" : "Sayım sürüyor"),
    onay: (n) => (n > 1 ? `${sayiTr(n)} sayım onayınızı bekliyor` : "Sayım onayınızı bekliyor"),
    malKabul: (n) => `${sayiTr(n)} mal kabul taslakta`,
    cikis: (n) => `${sayiTr(n)} stok çıkışı tamamlanmayı bekliyor`,
    azalan: (n, an) => `${sayiTr(n)} ürün az kaldı (kasanın ${an} özetine göre)`,
    eksi: (n, depoda, an, bekleyen) => {
      const { duzelen = 0, depoyaGelen = 0 } = bekleyen ?? {};
      const hangisi = bekleyen ? `ondan sonra da eksi kalan ${sayiTr(depoda)} ürün ` : depoda < n ? `${sayiTr(depoda)} ürün ` : n > 1 ? "hepsi " : "";
      const caresiz = n - duzelen - depoda - depoyaGelen;
      const kime = depoda || depoyaGelen ? `kalan ${sayiTr(caresiz)} ürün için ` : bekleyen ? `ondan sonra da eksi kalan ${sayiTr(caresiz)} ürün için ` : "";
      return [
        `Mağaza'da ${sayiTr(n)} ürün eksiye düştü (kasanın ${an} özetine göre)`,
        ...(bekleyen ? [bekleyen.cumle] : []),
        ...(depoda ? [`${hangisi}iç depoda var: depo transferiyle taşıyın`] : []),
        ...(depoyaGelen ? [`kasa uygulayınca ${depoyaGelen === n ? "" : `iç depoya girecek ${sayiTr(depoyaGelen)} ürünü `}depo transferiyle taşıyın`] : []),
        ...(caresiz > 0 ? [`${kime}mal kabulü tamamlayın ya da sayın`] : []),
      ].join("; ");
    },
    bos: "Süren sayım ya da taslak belge yok",
    onemli: "Önemli",
  },
  en: {
    baslik: "Today in the store",
    sayimDugmesi: "Stock count",
    sayim: (o) => (o.sayi ? `${sayiEn(o.sayi)} counts in progress` : o.acilis ? "Opening count in progress" : o.depoBolumu ? "Section count in progress" : o.bolum ? "Category count in progress" : "Count in progress"),
    onay: (n) => (n > 1 ? `${sayiEn(n)} counts are waiting for your approval` : "A count is waiting for your approval"),
    malKabul: (n) => (n === 1 ? "1 goods receipt in draft" : `${sayiEn(n)} goods receipts in draft`),
    cikis: (n) => (n === 1 ? "1 stock removal waiting to be completed" : `${sayiEn(n)} stock removals waiting to be completed`),
    azalan: (n, an) => `${n === 1 ? "1 item is" : `${sayiEn(n)} items are`} running low (as of the till’s summary of ${an})`,
    eksi: (n, depoda, an, bekleyen) => {
      const { duzelen = 0, depoyaGelen = 0 } = bekleyen ?? {};
      const kalir = (x: number) => (x === 1 ? "1 item stays below zero after that" : `${sayiEn(x)} items stay below zero after that`);
      const hangisi = bekleyen
        ? `${kalir(depoda)} and ${depoda === 1 ? "is" : "are"}`
        : depoda === n
          ? n === 1
            ? "it is"
            : "all of them are"
          : `${sayiEn(depoda)} of them ${depoda === 1 ? "is" : "are"}`;
      const caresiz = n - duzelen - depoda - depoyaGelen;
      const kime = depoda || depoyaGelen ? `for the other ${caresiz === 1 ? "one" : sayiEn(caresiz)}, ` : bekleyen ? `${kalir(caresiz)}: ` : "";
      return [
        `${n === 1 ? "1 item is" : `${sayiEn(n)} items are`} below zero on the Shop floor (as of the till’s summary of ${an})`,
        ...(bekleyen ? [bekleyen.cumle] : []),
        ...(depoda ? [`${hangisi} in the stockroom: move ${depoda === 1 ? "it" : "them"} with a stock transfer`] : []),
        ...(depoyaGelen
          ? [`after that, ${depoyaGelen === n ? "" : `${depoyaGelen === 1 ? "1 item" : `${sayiEn(depoyaGelen)} items`} will be in the stockroom: `}move ${depoyaGelen === 1 ? "it" : "them"} with a stock transfer`]
          : []),
        ...(caresiz > 0 ? [`${kime}complete the goods receipt or count ${caresiz === 1 ? "it" : "them"}`] : []),
      ].join("; ");
    },
    bos: "No count in progress and no drafts",
    onemli: "Important",
  },
});

export function magazaGunuMetinleri(dil: string | null | undefined): MagazaGunuMetinleri {
  return MAGAZA_GUNU_METINLERI[dil === "en" ? "en" : "tr"];
}

/**
 * Kartın satırları, bu sırayla: onay bekleyen sayım, süren sayım, taslak mal kabul, tamamlanmayı
 * bekleyen stok çıkışı, Mağaza'da eksiye düşen ürünler, az kalan ürünler. Hiçbiri yoksa tek "bos" satırı (Sayımlar'a götürür). Her satır belgeye (tekse) ya da listesine götürür;
 * eksiye düşenlerin hepsini düzeltecek belgeler kasayı bekliyorsa o belgelere. `anYaz`: özetin anını şubenin saatiyle yazar
 */
export function magazaGunuSatirlari(g: MagazaGunu, dil: string | null | undefined, anYaz: (iso: string) => string = (iso) => iso): MagazaGunuSatiri[] {
  const m = magazaGunuMetinleri(dil);
  const out: MagazaGunuSatiri[] = [];
  if (g.onay) out.push({ key: "onay", metin: m.onay(g.onay.sayi ?? 1), href: g.onay.sayi ? MAGAZA_SAYIM_YOLU : `${MAGAZA_SAYIM_YOLU}/${g.onay.id}`, ton: "onay" });
  if (g.sayim) out.push({ key: "sayim", metin: m.sayim(g.sayim), href: g.sayim.sayi ? MAGAZA_SAYIM_YOLU : `${MAGAZA_SAYIM_YOLU}/${g.sayim.id}`, ton: "is" });
  if (g.malKabul.sayi > 0)
    out.push({ key: "mal-kabul", metin: m.malKabul(g.malKabul.sayi), href: g.malKabul.id ? `${MAGAZA_MAL_KABUL_YOLU}/${g.malKabul.id}` : MAGAZA_MAL_KABUL_YOLU, ton: "is" });
  if (g.cikis && g.cikis.sayi > 0)
    out.push({ key: "cikis", metin: m.cikis(g.cikis.sayi), href: g.cikis.id ? `${MAGAZA_STOK_CIKISI_YOLU}/${g.cikis.id}` : MAGAZA_STOK_CIKISI_YOLU, ton: "onay" });
  if (g.eksi) {
    const { urun, depoda, an, bekleyen } = g.eksi;
    out.push({
      key: "eksi",
      metin: m.eksi(urun, depoda, anYaz(an), bekleyen && { ...bekleyen, cumle: ilkHarfiKucuk(bekleyenCumlesi(bekleyen.belgeler, dil)) }),
      href: bekleyen?.duzelen === urun ? bekleyenYolu(bekleyen.belgeler) : MAGAZA_EKSI_YOLU,
      ton: "onay",
    });
  }
  if (g.azKalan) out.push({ key: "az-kalan", metin: m.azalan(g.azKalan.sayi, anYaz(g.azKalan.an)), href: MAGAZA_AZ_KALAN_YOLU, ton: "is" });
  if (!out.length) out.push({ key: "bos", metin: m.bos, href: MAGAZA_SAYIM_YOLU, ton: "bilgi" });
  return out;
}
