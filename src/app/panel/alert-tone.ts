import type { NoticeTone } from "@/components/ui/notice";
import { genelBakisHesapMetin } from "@/lib/genel-bakis-hesap-metin";

/** "N ürünün kârı düşük" başlığı, iki dilde (sayı hariç) */
const KAR_DUSUK = new RegExp(`(${[genelBakisHesapMetin.tr.urununKariDusuk(2), genelBakisHesapMetin.en.urununKariDusuk(1), genelBakisHesapMetin.en.urununKariDusuk(2)].map((t) => t.replace(/^\d+ /, "")).join("|")})$`);

/**
 * Ayın uyarısının (src/lib/calc/insights.ts, zilin "Uyarılar" grubu) görünen önemi: danger → bad, warning → warn,
 * info → neutral. Aynı gerçek her yüzeyde (zil, Genel bakış'ın "Dikkat edilmesi gerekenler" kartı) aynı önemde
 * görünsün diye iki düzeltme; düzey hesabın kendisinde değişmez (görünüm katmanı, docs/planlar/ux-sade.md §4.7):
 * - "N ürünün kârı düşük" süresi olmayan bir öneri: kırmızı değil, turuncu;
 * - "Geçen ayın stok sayımı yok" ay sonu rakamını bozan eksik veri: bilgi değil, turuncu. ("Su ve buz maliyeti …"
 *   uyarısı su fiyatı hesabıyla birlikte 29 Kasım 2026'da kaldırıldı.)
 */
export function alertTone(a: { level: "danger" | "warning" | "info"; title: string; href?: string }): NoticeTone {
  if (KAR_DUSUK.test(a.title)) return "warn";
  if (a.title === genelBakisHesapMetin.tr.gecenAyinStokSayimi || a.title === genelBakisHesapMetin.en.gecenAyinStokSayimi) return "warn";
  return a.level === "danger" ? "bad" : a.level === "warning" ? "warn" : "neutral";
}
