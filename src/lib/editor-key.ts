/**
 * Düzenleme penceresinin React anahtarı (Giderler › Sabit giderler ve Tek seferlik yatırımlar): pencerelerin alanları
 * açılışta kalemden bir kez kurulur (`useState(row.name)`). Anahtar kalemin kimliğidir: pencere kalemden kaleme
 * doğrudan geçerse yeniden kurulur ve öncekinin adı, tutarı ve notu kalmaz. Yeni kalem "new"; kapalıyken boş.
 *
 * Not: bugünkü akışta pencere kalemden kaleme geçmeden önce kapanır (durdur, sil, geri al, kapat hepsi önce
 * `editing`'i boşaltır), yani anahtar tek başına 2 Aralık 2026'da canlıda görülen karışıklığın nedenini kapatmaz; o
 * karışıklığın kökü gerçek tarayıcıda yeniden üretilemedi. Cache Components'ın gizlediği sayfadaki açık pencere için
 * sayfa gizlenirken pencereler kapatılır, alan kimlikleri de pencereye özeldir (`useId`).
 */
export function editorKey(editing: { id: number } | "new" | null): string {
  if (editing === null) return "";
  return editing === "new" ? "new" : `kalem:${editing.id}`;
}
