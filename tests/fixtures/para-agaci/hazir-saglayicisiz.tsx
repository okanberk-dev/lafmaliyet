// Sağlayıcı kuralını çiğneyen örnek (tests/para-bicimi.test.ts): kancayı kullanan bileşeni çizer ama sayfanın
// sağlayıcısını (SayfaParasi) kurmaz; Türkiye'de de tutar "—" olurdu
import { HazirDogruBilesen } from "./hazir-dogru-bilesen";

export default function HazirSaglayicisiz() {
  return <HazirDogruBilesen tutar={5260} />;
}
