import { KabukEkrani } from "@/components/magaza/kabuk-ekrani";

/**
 * Okutma sayfasının bağlantı yokken açılan hali (docs/MAGAZA-STOK.md › Bağlantı yokken açılış). Telefonda saklanır, bu yüzden kişisiz
 * ve verisizdir: önceden çizilir, belgeyi tarayıcıda telefondaki bilgiden kurar. Panelin düzeninin dışında (o düzen kişinin bilgisini taşır)
 */
export default function OkutmaKabuguPage() {
  return <KabukEkrani />;
}
