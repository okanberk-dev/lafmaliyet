/** Mağazanın Kaçak raporuna girmeyenlerin notu: ekranda (./magaza.tsx) ve dışa aktarılan dosyada (src/app/api/export/rapor) aynı. Saf */

import type { OrtakBicim } from "@/lib/dil/ortak-bicim";
import type { MagazaKacakRaporu } from "@/lib/perakende/kacak";
import type { kacakMetin } from "@/lib/perakende/kacak-metin";

/** Hiçbiri yoksa null */
export function magazaKacakNotu(r: MagazaKacakRaporu, m: typeof kacakMetin.tr, b: OrtakBicim): { baslik: string; metin: string } | null {
  const g = m.girmeyen;
  const notlar: string[] = [];
  if (r.sayilmayan) notlar.push(g.sayilmayan(b.num(r.sayilmayan)));
  if (r.kasadaYok) notlar.push(g.kasadaYok(b.num(r.kasadaYok)));
  if (r.reddedilen) notlar.push(g.reddedilen(b.num(r.reddedilen)));
  if (r.farkBilinmiyor) notlar.push(g.farkBilinmiyor(b.num(r.farkBilinmiyor)));
  if (r.maliyetsiz.length) notlar.push(g.maliyetsiz(b.num(r.maliyetsiz.length), `${r.maliyetsiz.slice(0, 5).join(", ")}${r.maliyetsiz.length > 5 ? " …" : ""}`));
  if (r.bagsizSatis.satir) {
    notlar.push(g.bagsiz(b.num(r.bagsizSatis.satir), `${r.bagsizSatis.adlar.join(", ")}${r.bagsizAdSayisi > r.bagsizSatis.adlar.length ? " …" : ""}`));
  }
  return notlar.length ? { baslik: g.baslik, metin: notlar.join(" ") } : null;
}
