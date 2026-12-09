// Hazır ekran örneği (tests/para-bicimi.test.ts): tutarı yalnız para biçimi araçlarıyla yazar; sayı ve yüzde serbest
import { num, pct } from "@/lib/format";
import { seciliPara } from "@/server/para";

import { HazirDogruBilesen } from "./hazir-dogru-bilesen";

export default async function HazirDogru() {
  const { money, simge } = await seciliPara();
  return (
    <div>
      <span>{money(5260)}</span>
      <span>{simge}</span>
      <span>{num(3)}</span>
      <span>{pct(0.25)}</span>
      <HazirDogruBilesen tutar={5260} />
    </div>
  );
}
