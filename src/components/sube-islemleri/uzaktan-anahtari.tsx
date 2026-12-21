import { Notice } from "@/components/ui/notice";
import { ANAHTAR_EKSIGI_METNI, UZAKTAN_BEKLENIYOR, type UzaktanDurumu } from "@/lib/asilpos/uzaktan-anahtari";

/**
 * Mağaza ve yurt dışı şubesinin AsilPOS Uzaktan anahtarı (docs/ASILPOS.md › Şubenin Uzaktan anahtarı): kasa Uzaktan'a
 * şubenin kendi anahtarıyla bağlanır. Kurulum pencerelerinde (`ekran="kurulum"`: konsolun "Bilgisayara kur"u, şube sihirbazı, kasa taşıma)
 * anahtar beklenirken; Şube işlemleri'nde (`ekran="sube"`) beklenirken ve giderken. Kafede ve panel Uzaktan'ı hiç
 * dağıtmıyorken hiçbir şey çizilmez. Yalnız asıl yöneticinin ekranlarında; anahtarın değeri buraya hiç gelmez
 */
export function UzaktanAnahtariNotu({ uzaktan, ekran }: { uzaktan: UzaktanDurumu | null | undefined; ekran: "kurulum" | "sube" }) {
  if (uzaktan?.durum === "sube") {
    if (ekran === "kurulum") return null;
    return (
      <Notice tone="neutral" size="sm" title="Kasaya şubenin kendi Uzaktan anahtarı gidiyor" text="Kasada Yönetim › Bağlantı bilgileri › AsilPOS Uzaktan “Şube anahtarı kullanılıyor” demeli.">
        <p>
          Kasa anahtarı en geç 10 dakikada alır, gün kapanınca yazar; kasa programı güncel değilse güncellemeden sonra. Kasa daha önce kafelerin ortak anahtarını aldıysa o kopya, ortak anahtar
          değiştirilince geçersiz olur: önce kasada yukarıdaki yazıyı görün, sonra değiştirin.
        </p>
      </Notice>
    );
  }
  if (uzaktan?.durum !== "bekliyor") return null;
  const eksik = ANAHTAR_EKSIGI_METNI[uzaktan.eksik];
  return (
    <Notice
      tone="warn"
      size="sm"
      title={UZAKTAN_BEKLENIYOR}
      text={
        ekran === "kurulum"
          ? "Kasa yine kurulur, satış ve gün sonu çalışır; uzaktan yönetim ve bulut yedeği anahtar olmadan açılmaz."
          : "Kurulu kasa ortak anahtar değişene dek sürer. Değiştirmeden önce şube anahtarını tanımlayın, yoksa bulut yedeği ve uzaktan yönetim durur."
      }
      tech={
        uzaktan.ad
          ? `${uzaktan.ad}: en az 32 karakter, ortak anahtardan ve öbür şubelerinkinden farklı. Önce panelin ortamına eklenir ve panel yeniden yayınlanır; kasa anahtarı alınca AsilPOS Uzaktan'ın projesine aynı ad ve değerle.` // tech-metni
          : undefined
      }
    >
      <p>
        {eksik ? `${eksik} ` : ""}
        Mağaza ve yurt dışı şubesinin kasasına kafelerin ortak Uzaktan anahtarı gitmez; şubenin kendi anahtarı gider. Anahtarı kasayı kurmadan önce tanımlayın: kurulumla birlikte gider. Kasa
        Uzaktan&apos;sız kurulduysa adres ve şube anahtarı kasada Yönetim › Bağlantı bilgileri › AsilPOS Uzaktan&apos;a yazılır.
        {ekran === "sube" ? " Ortak anahtar değiştirildiyse ve önceki değeri silindiyse bu kasa Uzaktan'a bağlanamıyordur: şube anahtarını şimdi verin. Satış ve gün sonu sürer." : ""}
      </p>
    </Notice>
  );
}
