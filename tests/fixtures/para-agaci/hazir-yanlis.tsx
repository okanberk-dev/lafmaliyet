// Hazır ekran kuralını çiğneyen örnek (tests/para-bicimi.test.ts): sayfa temiz, ağacındaki bileşen tl'yi doğrudan alır ve
// elle "₺" yazar
import { seciliPara } from "@/server/para";

import { HazirYanlisBilesen } from "./hazir-yanlis-bilesen";

export default async function HazirYanlis() {
  const { money } = await seciliPara();
  return (
    <div>
      {money(1)}
      <HazirYanlisBilesen tutar={5260} />
    </div>
  );
}
