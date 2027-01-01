import { DilKoku } from "@/components/dil/dil-koku";
import { kabukMetin } from "@/components/panel/kabuk-metin";
import { assistantEnabled } from "@/lib/assistant/protocol";
import { istemciSecimi } from "@/lib/branches";
import { kanalAcik } from "@/server/ai/asistan-kanali";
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
 * ayrı adım; docs/ASISTAN-SES.md › Ekran). Şubelerle sınırlı yöneticide (docs/ROLLER.md) yazılı kanal ona açıksa çizilir
 * (asistan-kanali.ts › kanalAcik; uç ve alt menü aynı cevabı alır): metinleri kendi şubeleri için (`rol="sinirli"`), fiş
 * fotoğrafı ve sesli sekme yok, sekmenin kararı da sorulmaz. Anahtar yoksa ya da
 * Ayarlar › Fotoğraftan okuma kapalıysa düğme yine görünür, pencere nedenini söyler (durum açılınca sorulur).
 *
 * Ekranın şubesi (`branch`): kabuk bu çizimde kenar çubuğunun seçicisiyle aynı seçimi okur; asistan her soruda onu
 * gönderir, araçlar açık ekranın şubesiyle okur (src/server/ai/assistant/service.ts). Seçici değişince kabuk yeniden
 * çizilir (chooseBranchScope › refresh), değer güncellenir. Sınırlı yöneticinin "Tümü"sü istemciye küme belirteci değil
 * "hepsi" gider (istemciSecimi). Ekranın para birimi (`para`, sayfaların sağlayıcısıyla aynı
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
  // yönetici-kapsamı: sube rol kapısı; şubelerle sınırlı yöneticide ardından yazılı kanal sorulur (kanalAcik)
  if (!user || (user.role !== "admin" && user.role !== "manager")) return null;
  if (!(await kanalAcik("yazili", user))) return null;
  const { scope } = await branchScope();
  const { birim } = await seciliParaDurumu(scope);
  const dugmeAdi = kabukMetin(await istekDili()).asistan;
  // Sohbet kişinin kapsamına bağlı (history.ts › gecmisSahibi): kapsam değişince pencere yeniden kurulur. Öbür hesaplarda yok
  const kapsam = kapsamImzasi(user);
  const sube = istemciSecimi(scope);
  if (user.role === "manager" || kapsamliMi(user))
    return (
      <DilKoku>
        <PanelAssistant key={kapsam} userId={user.id} kapsam={kapsam} branch={sube} para={birim} rol={user.role === "manager" ? "manager" : "sinirli"} dugmeAdi={dugmeAdi} />
      </DilKoku>
    );
  const sesli = await sesliSekmeKarari({ env: process.env, ayar: loadAsistanSesAyari, kullanici, subeler: () => listBranches() }, user.id);
  return (
    <DilKoku>
      <PanelAssistant key={kapsam} userId={user.id} kapsam={kapsam} branch={sube} para={birim} sesli={sesli} dugmeAdi={dugmeAdi} />
    </DilKoku>
  );
}
