import { cloneElement, isValidElement, type ReactNode } from "react";

import type { BranchRow } from "@/lib/branches";
import { hasModpos } from "@/lib/modpos/kapsam";
import { isYeriMetni } from "@/lib/sube-tipi";

import type { FaqItem } from "../faq-build";
import { forKasa } from "../kasa-metni";
import { STAFF_FAQ_EKRANI, staffHelpFor, StaffPath } from "./content";
import { MANAGER_HELP, type MudurIsi } from "./mudur";

/**
 * Mağazada kasa raporunun soruları ve müdürün kartı (docs/MAGAZA-STOK.md › Mağazanın Yardım'ı): kafe için yazılmış cevap
 * mağazanın sözcüğüyle ("Mağaza kapalıydı"; isYeriMetni). Kafenin işini de sayan cevabın mağaza metni burada ayrı yazılır;
 * kafenin kendi metni (content.tsx, mudur.tsx) değişmez. Mağazada karşılığı olmayan soru `null`: çıkmaz.
 * tests/yardim-magaza.test.ts çıkan her metinde kafe sözcüğü arar
 */

function B({ children }: { children: ReactNode }) {
  return <strong className="font-semibold text-ink">{children}</strong>;
}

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

/** Metnin içindeki "kafe" sözcüğü şubenin iş türünün sözcüğüyle */
function isYeriyle(n: ReactNode, isTuru: string | null | undefined): ReactNode {
  if (typeof n === "string") return isYeriMetni(n, isTuru);
  if (Array.isArray(n)) return n.map((x) => isYeriyle(x, isTuru));
  if (!isValidElement<{ children?: ReactNode }>(n) || n.props.children === undefined) return n;
  const ic = n.props.children;
  return cloneElement(n, undefined, ...(Array.isArray(ic) ? ic : [ic]).map((x) => isYeriyle(x, isTuru)));
}

/** Mağazanın kasa raporu soruları (`acik`: kasa ekranı bu mağazada açık mı ve anlatımı bu ülkeye uyuyor mu) */
export function magazaKasaSorulari(sube: BranchRow, acik: (href: string) => boolean): { title: string; items: FaqItem[] }[] {
  const modpos = hasModpos(sube);
  const kasa = { modpos, names: modpos ? [sube.name] : [] };
  const cevap = (f: FaqItem) => (f.id in MAGAZA_CEVABI ? MAGAZA_CEVABI[f.id] : isYeriyle(forKasa(f.a, kasa), sube.businessType));
  return staffHelpFor((href) => href.startsWith("/panel/kasa") && acik(href))
    .groups.map((g) => ({
      ...g,
      items: g.items
        .filter((f) => STAFF_FAQ_EKRANI[f.id] && MAGAZA_CEVABI[f.id] !== null)
        .map((f) => ({ ...f, q: isYeriMetni(f.q, sube.businessType), a: cevap(f) })),
    }))
    .filter((g) => g.items.length > 0);
}

/** Müdürün ek kartının satırları, mağazanın sözcüğüyle */
export function magazaMudurIsleri(sube: BranchRow): MudurIsi[] {
  return MANAGER_HELP.map((m) => ({ ...m, title: isYeriMetni(m.title, sube.businessType), body: MAGAZA_MUDUR_ISI[m.href] ?? isYeriyle(m.body, sube.businessType) }));
}
