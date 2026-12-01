/**
 * Düzenleme penceresinin React anahtarı (Giderler › Sabit giderler ve Tek seferlik yatırımlar): pencerelerin alanları
 * açılışta kalemden bir kez kurulur (`useState(row.name)`). Anahtar kalemin kimliğidir: başka kalem açılınca pencere
 * yeniden kurulur ve öncekinin adı, tutarı ve notu kalmaz (2 Aralık 2026, canlıda görüldü). Yeni kalem "new"; kapalıyken boş.
 */
export function editorKey(editing: { id: number } | "new" | null): string {
  if (editing === null) return "";
  return editing === "new" ? "new" : `kalem:${editing.id}`;
}
