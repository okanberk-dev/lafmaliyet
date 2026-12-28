/** Mağazanın Kaçak raporunun özeti ve notları (alış maliyeti olmayanlar, rapora girmeyenler): ekranda (./magaza.tsx) ve dışa aktarılan dosyada (src/app/api/export/rapor) aynı. Saf */

import type { OrtakBicim } from "@/lib/dil/ortak-bicim";
import type { MagazaKacakRaporu } from "@/lib/perakende/kacak";
import type { kacakMetin } from "@/lib/perakende/kacak-metin";
import { degerBilinmez, yonTopla, type DegerYonu } from "@/lib/perakende/maliyet-tutari";

/** Özetin bir satırı: değer alt birimde; hiçbir ürünün alış maliyeti yoksa null (0 değil), yerine `adetMetni` yazılır */
export interface KacakOzetSatiri {
  deger: number | null;
  adet: number;
  adetMetni: string;
  alt: string;
}

/** Eksik, fazla ve net: bilinen değer, yanında değere girmeyen ürün ve adet. Net adet işaretlidir (fazla − eksik) */
export function magazaKacakOzeti(r: MagazaKacakRaporu, m: typeof kacakMetin.tr, b: OrtakBicim): Record<"kacak" | "fazla" | "net", KacakOzetSatiri> {
  const yon = (y: DegerYonu, deger: number, not?: string): KacakOzetSatiri => {
    const adetMetni = m.adet(b.num(y.adet));
    if (degerBilinmez(y)) return { deger: null, adet: y.adet, adetMetni, alt: m.degerYok(b.num(y.urun)) };
    const ek = y.maliyetsizUrun ? m.degerEksik(b.num(y.maliyetsizUrun), b.num(y.maliyetsizAdet)) : not;
    return { deger, adet: y.adet, adetMetni, alt: [m.yonAlt(b.num(y.urun), y.urun ? b.num(y.adet) : null), ek].filter(Boolean).join(". ") };
  };
  const ikisi = yonTopla(r.eksikYon, r.fazlaYon);
  const netAdet = r.fazlaYon.adet - r.eksikYon.adet;
  const urun = b.num(r.satirlar.length);
  return {
    kacak: yon(r.eksikYon, r.kacakToplam ? -r.kacakToplam : 0),
    fazla: yon(r.fazlaYon, r.fazlaToplam, m.fazlaAlt),
    net: {
      deger: degerBilinmez(ikisi) ? null : r.net,
      adet: netAdet,
      adetMetni: `${netAdet > 0 ? "+" : ""}${m.adet(b.num(netAdet))}`,
      alt: degerBilinmez(ikisi) ? m.netYok(urun) : ikisi.maliyetsizUrun ? m.netEksik(urun, b.num(ikisi.maliyetsizUrun), b.num(ikisi.maliyetsizAdet)) : m.netAlt(urun),
    },
  };
}

/** Kesilen listede gösterilmeyen ürün sayısı ve tam tablonun adı; liste kesilmediyse null */
export function magazaKacakGizlenen(r: MagazaKacakRaporu, m: typeof kacakMetin.tr, b: OrtakBicim): Record<"kacak" | "fazla", string | null> {
  const tablo = m.hepsi(b.num(r.satirlar.length));
  const soz = (urun: number, gosterilen: number) => (urun > gosterilen ? m.gizlenen(b.num(urun - gosterilen), tablo) : null);
  return { kacak: soz(r.eksikYon.urun, r.kacaklar.length), fazla: soz(r.fazlaYon.urun, r.fazlalar.length) };
}

/**
 * Raporun üstündeki notlar, her biri kendi başlığıyla; söylenecek bir şey yoksa boş. Alış maliyeti girilmemiş ürün rapordadır
 * (adediyle, değersiz), o yüzden "Rapora girmeyenler"den ayrı not
 */
export function magazaKacakNotlari(r: MagazaKacakRaporu, m: typeof kacakMetin.tr, b: OrtakBicim): { baslik: string; metin: string }[] {
  const g = m.girmeyen;
  const notlar: string[] = [];
  if (r.sayilmayan) notlar.push(g.sayilmayan(b.num(r.sayilmayan)));
  if (r.kasadaYok) notlar.push(g.kasadaYok(b.num(r.kasadaYok)));
  if (r.reddedilen) notlar.push(g.reddedilen(b.num(r.reddedilen)));
  if (r.farkBilinmiyor) notlar.push(g.farkBilinmiyor(b.num(r.farkBilinmiyor)));
  if (r.bagsizSatis.satir) {
    notlar.push(g.bagsiz(b.num(r.bagsizSatis.satir), `${r.bagsizSatis.adlar.join(", ")}${r.bagsizAdSayisi > r.bagsizSatis.adlar.length ? " …" : ""}`));
  }
  const adetOf = (y: DegerYonu) => (y.maliyetsizAdet ? b.num(y.maliyetsizAdet) : null);
  const adlar = `${r.maliyetsiz.slice(0, 5).join(", ")}${r.maliyetsiz.length > 5 ? " …" : ""}`;
  return [
    ...(r.maliyetsiz.length ? [{ baslik: m.maliyetsiz.baslik, metin: m.maliyetsiz.metin(b.num(r.maliyetsiz.length), adetOf(r.eksikYon), adetOf(r.fazlaYon), adlar) }] : []),
    ...(notlar.length ? [{ baslik: g.baslik, metin: notlar.join(" ") }] : []),
  ];
}
