// Hazır ekran örneği (tests/para-bicimi.test.ts): tutarı yalnız para biçimi araçlarıyla yazar; sayı ve yüzde serbest.
// Ortak yardımcıya biçimi açıkça verir; istemci bileşeni sayfanın sağlayıcısının (SayfaParasi) içinde
import { SayfaParasi } from "@/components/panel/para-sayfasi";
import { num, paraBicimi, pct } from "@/lib/format";
import { seciliPara, subeParasi } from "@/server/para";

import { HazirDogruBilesen } from "./hazir-dogru-bilesen";
import { ozetDogru } from "./hazir-sabit-yardimci";

export default async function HazirDogru() {
  const para = await seciliPara();
  const { money, simge } = para;
  const sube = subeParasi({ currency: "KES" });
  return (
    <SayfaParasi>
      <span>{money(5260)}</span>
      <span>{simge}</span>
      <span>{ozetDogru(5260, para)}</span>
      <span>{paraBicimi(para.birim).tl2(1)}</span>
      <span>{sube.money(1)}</span>
      <span>{num(3)}</span>
      <span>{pct(0.25)}</span>
      <HazirDogruBilesen tutar={5260} />
    </SayfaParasi>
  );
}
