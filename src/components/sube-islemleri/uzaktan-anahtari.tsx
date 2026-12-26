"use client";

import { useMetin } from "@/components/dil/dil-saglayici";
import { Notice } from "@/components/ui/notice";
import type { AnahtarEksigi, UzaktanDurumu } from "@/lib/asilpos/uzaktan-anahtari";

import { uzaktanAnahtariMetin } from "./metin";

const EKSIK_ADI = { kisa: "kisa", "ortakla-ayni": "ortaklaAyni", "baska-subeyle-ayni": "baskaSubeyleAyni" } as const satisfies Record<Exclude<AnahtarEksigi, "yok">, string>;

/**
 * Mağaza ve yurt dışı şubesinin AsilPOS Uzaktan anahtarı (docs/ASILPOS.md › Şubenin Uzaktan anahtarı): kasa Uzaktan'a
 * şubenin kendi anahtarıyla bağlanır. Kurulum pencerelerinde (`ekran="kurulum"`: konsolun "Bilgisayara kur"u, şube sihirbazı, kasa taşıma)
 * anahtar beklenirken; Şube işlemleri'nde (`ekran="sube"`) beklenirken ve giderken. Kafede ve panel Uzaktan'ı hiç
 * dağıtmıyorken hiçbir şey çizilmez. Yalnız asıl yöneticinin ekranlarında; anahtarın değeri buraya hiç gelmez.
 * Okuyanın dilinde (metin.ts); dil sağlayıcısı olmayan sihirbazda Türkçe
 */
export function UzaktanAnahtariNotu({ uzaktan, ekran }: { uzaktan: UzaktanDurumu | null | undefined; ekran: "kurulum" | "sube" }) {
  const m = useMetin(uzaktanAnahtariMetin);
  if (uzaktan?.durum === "sube") {
    if (ekran === "kurulum") return null;
    return (
      <Notice tone="neutral" size="sm" title={m.gidiyor.baslik} text={m.gidiyor.metin}>
        <p>{m.gidiyor.ayrinti}</p>
      </Notice>
    );
  }
  if (uzaktan?.durum !== "bekliyor") return null;
  const eksik = uzaktan.eksik === "yok" ? null : m.eksik[EKSIK_ADI[uzaktan.eksik]];
  return (
    <Notice tone="warn" size="sm" title={m.bekleniyor} text={ekran === "kurulum" ? m.kurulumda : m.subede} tech={uzaktan.ad ? m.teknik(uzaktan.ad) : undefined}>
      <p>
        {eksik ? `${eksik} ` : ""}
        {m.kural}
        {ekran === "sube" ? ` ${m.ortakDegistiyse}` : ""}
      </p>
    </Notice>
  );
}
