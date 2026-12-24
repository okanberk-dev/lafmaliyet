import { cloneElement, isValidElement, type ReactNode } from "react";

import type { BranchRow } from "@/lib/branches";
import type { Dil } from "@/lib/dil";
import { hasModpos } from "@/lib/modpos/kapsam";
import { isYeriMetni } from "@/lib/sube-tipi";

import type { FaqItem } from "../faq-build";
import { forKasa } from "../kasa-metni";
import { STAFF_FAQ_EKRANI, staffHelpFor } from "./content";
import { mudurIsleri, yardimDilde } from "./dilde";
import { MAGAZA_CEVABI_EN, MAGAZA_MUDUR_ISI_EN } from "./ingilizce";
import type { MudurIsi } from "./mudur";
import { B, StaffPath } from "./parcalar";

/**
 * Mağazada kasa raporunun soruları ve müdürün kartı (docs/MAGAZA-STOK.md › Mağazanın Yardım'ı): kafe için yazılmış cevap
 * mağazanın sözcüğüyle ("Mağaza kapalıydı"; isYeriMetni). Kafenin işini de sayan cevabın mağaza metni burada ayrı yazılır;
 * kafenin kendi metni (content.tsx, mudur.tsx) değişmez. Mağazada karşılığı olmayan soru `null`: çıkmaz.
 * tests/yardim-magaza.test.ts çıkan her metinde kafe sözcüğü arar
 */

const MAGAZA_CEVABI: Readonly<Record<string, ReactNode>> = {
  "kasa-kapali": (
    <>
      <StaffPath href="/panel/kasa" /> ekranında dünün raporu yokken formun üstünde &quot;Dün mağaza kapalı mıydı?&quot; ve <B>Mağaza kapalıydı</B> çıkar. Yönetici
      onaylayınca dünün eksik rapor ve liste uyarıları kalkar. O gün panelde bir kayıt varsa (rapor, kasadan çıkan, açılan liste; AsilPOS kullanılıyorsa
      AsilPOS&apos;taki satış) bildirim açılmaz: mağaza açıktıysa raporu girin. Bildirdiğiniz günlerin durumu (onay bekliyor, onaylandı, reddedildi) ve
      yöneticinin notu Kasa raporu&apos;nun altında, <B>Kapalı gün bildirimlerim</B>&apos;de (son 30 gün).
    </>
  ),
  // Mağazanın fiyatı Ürünler ekranından kasaya kendiliğinden gider (yardim-metin.ts › toplu-fiyat); elle işaretlenen liste yok
  "kasa-fiyatlar": null,
  isteklerim: (
    <>
      Zildeki <B>İsteklerim</B> başlığı isteklerinizin sonucunu söyler (onaylandı, reddedildi, kapandı); dokununca ilgili ekran açılır.{" "}
      <StaffPath href="/panel/kasa" /> ekranının altındaki İsteklerim son 7 günün kasa isteklerini gösterir. Telefonunuzda bildirimleri açtıysanız isteğiniz
      onaylanınca ya da reddedilince telefonunuza da bildirim düşer; yöneticinin notu bildirimde yazmaz, panelde okursunuz.
    </>
  ),
};

const MAGAZA_MUDUR_ISI: Readonly<Record<string, ReactNode>> = {
  "/panel/onaylar": (
    <>
      Personelin kasa isteklerini (düzeltme, silme, geç rapor, kasadan çıkan, fotoğraf kaldırma, mağaza kapalıydı) onaylar ya da reddedersiniz. Yalnız kendi
      şubenizinkiler gelir.
    </>
  ),
};

/** "kafe" sözcüğü şubenin iş türünün sözcüğüyle; İngilizcesinde "store" (bu dosya yalnız mağazanın) */
const sozcuk = (metin: string, isTuru: string | null | undefined, dil: Dil) =>
  dil === "en" ? metin.replace(/\bcafé/g, "store").replace(/\bCafé/g, "Store") : isYeriMetni(metin, isTuru);

/** Aynısı biçimli metnin içinde */
function isYeriyle(n: ReactNode, isTuru: string | null | undefined, dil: Dil): ReactNode {
  if (typeof n === "string") return sozcuk(n, isTuru, dil);
  if (Array.isArray(n)) return n.map((x) => isYeriyle(x, isTuru, dil));
  if (!isValidElement<{ children?: ReactNode }>(n) || n.props.children === undefined) return n;
  const ic = n.props.children;
  return cloneElement(n, undefined, ...(Array.isArray(ic) ? ic : [ic]).map((x) => isYeriyle(x, isTuru, dil)));
}

/** Mağazanın kasa raporu soruları (`acik`: kasa ekranı bu mağazada açık mı ve anlatımı bu ülkeye uyuyor mu) */
export function magazaKasaSorulari(sube: BranchRow, acik: (href: string) => boolean, dil: Dil = "tr"): { title: string; items: FaqItem[] }[] {
  const modpos = hasModpos(sube);
  const kasa = { modpos, names: modpos ? [sube.name] : [] };
  const cevap = (f: FaqItem) => (f.id in MAGAZA_CEVABI ? (dil === "en" ? MAGAZA_CEVABI_EN : MAGAZA_CEVABI)[f.id] : isYeriyle(forKasa(f.a, kasa), sube.businessType, dil));
  return yardimDilde(staffHelpFor((href) => href.startsWith("/panel/kasa") && acik(href)), dil)
    .groups.map((g) => ({
      ...g,
      items: g.items
        .filter((f) => STAFF_FAQ_EKRANI[f.id] && MAGAZA_CEVABI[f.id] !== null)
        .map((f) => ({ ...f, q: sozcuk(f.q, sube.businessType, dil), a: cevap(f) })),
    }))
    .filter((g) => g.items.length > 0);
}

/** Müdürün ek kartının satırları, mağazanın sözcüğüyle */
export function magazaMudurIsleri(sube: BranchRow, dil: Dil = "tr"): MudurIsi[] {
  const ayri = dil === "en" ? MAGAZA_MUDUR_ISI_EN : MAGAZA_MUDUR_ISI;
  return mudurIsleri(dil).map((m) => ({ ...m, title: sozcuk(m.title, sube.businessType, dil), body: ayri[m.href] ?? isYeriyle(m.body, sube.businessType, dil) }));
}
