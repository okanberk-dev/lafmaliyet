import { DilKoku } from "@/components/dil/dil-koku";
import { kabukMetin } from "@/components/panel/kabuk-metin";
import { assistantEnabled } from "@/lib/assistant/protocol";
import { loadAsistanSesAyari } from "@/server/asistan-ses/ayar";
import { sesliSekmeKarari } from "@/server/asistan-ses/gorunum";
import { kullanici } from "@/server/asistan-ses/kisi";
import { getCurrentUser } from "@/server/auth/dal";
import { kapsamImzasi, kapsamliMi } from "@/lib/yonetici-kapsami";
import { branchScope } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { istekDili } from "@/server/dil";
import { seciliParaDurumu } from "@/server/para";

import { PanelAssistant } from "./panel-assistant";

/**
 * Panel asistanının kapısı (sunucuda, panel düzeninde bir kez; docs/ASISTAN.md): düğme yöneticiye ve müdüre çizilir,
 * personelin sayfasına hiç girmez (uç da 403 döner). ASISTAN_KAPALI=1 ise kimseye çizilmez. Müdürün asistanı (AS1-6,
 * docs/ASISTAN-ISLEMLER.md § 1.19) kendi şubesinde, kendi araçlarıyla: fiş fotoğrafı ve sesli sekme yok (sesli sekmesi
 * ayrı adım; docs/ASISTAN-SES.md › Ekran). Anahtar yoksa ya da
 * Ayarlar › Fotoğraftan okuma kapalıysa düğme yine görünür, pencere nedenini söyler (durum açılınca sorulur).
 *
 * Ekranın şubesi (`branch`): kabuk bu çizimde kenar çubuğunun seçicisiyle aynı seçimi okur; asistan her soruda onu
 * gönderir, araçlar açık ekranın şubesiyle okur (src/server/ai/assistant/service.ts). Seçici değişince kabuk yeniden
 * çizilir (chooseBranchScope › refresh), değer güncellenir. Ekranın para birimi (`para`, sayfaların sağlayıcısıyla aynı
 * okuma: seciliParaDurumu; okunamadıysa null) de verilir: eklenmiş fiş çipi başka para birimli ekrana geçince kalkar.
 *
 * Sesli asistan sekmesi (`sesli`; docs/ASISTAN-SES.md › Ekran): oturum ucunun kurallarıyla aynı karar
 * (src/server/asistan-ses/gorunum.ts); izin yoksa null ve sekme hiç çizilmez, ElevenLabs kodu istemciye gitmez.
 *
 * Düğmenin adı (`dugmeAdi`) kabuğun dilinde, alt menünün sekmesiyle aynı metin; pencerenin içi de kişinin panel dilinde (`DilKoku`, docs/DIL.md).
 */
export async function PanelAssistantGate() {
  if (!assistantEnabled()) return null;
  const user = await getCurrentUser();
  // yönetici-kapsamı: kapali panel asistanı şubelerle sınırlı yöneticiye kapalı (K12): rol kapısından sonra kapsamliMi
  if (!user || (user.role !== "admin" && user.role !== "manager")) return null;
  if (kapsamliMi(user)) return null;
  const { scope } = await branchScope();
  const { birim } = await seciliParaDurumu(scope);
  const dugmeAdi = kabukMetin(await istekDili()).asistan;
  // Sohbet kişinin kapsamına bağlı (history.ts › gecmisSahibi): kapsam değişince pencere yeniden kurulur. Öbür hesaplarda yok
  const kapsam = kapsamImzasi(user);
  if (user.role === "manager")
    return (
      <DilKoku>
        <PanelAssistant key={kapsam} userId={user.id} kapsam={kapsam} branch={scope} para={birim} rol="manager" dugmeAdi={dugmeAdi} />
      </DilKoku>
    );
  const sesli = await sesliSekmeKarari({ env: process.env, ayar: loadAsistanSesAyari, kullanici, subeler: () => listBranches() }, user.id);
  return (
    <DilKoku>
      <PanelAssistant key={kapsam} userId={user.id} kapsam={kapsam} branch={scope} para={birim} sesli={sesli} dugmeAdi={dugmeAdi} />
    </DilKoku>
  );
}
