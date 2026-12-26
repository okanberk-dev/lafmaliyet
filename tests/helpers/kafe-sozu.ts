/**
 * Kafeye özgü sözler, iki dilde (docs/DIL.md › Mağazanın sözü): perakende şubenin ekranında, dosyasında ve notunda hiçbiri
 * geçmez. "İkram / comp" yok: mağazanın kasa raporunda da var. "Malzeme" yalnız maliyetiyle: "Nakit malzeme alımı" harcama
 * kategorisinin adıdır
 */
export const KAFE_SOZU =
  /caf[eé]|kafe|karaoke|barista|coffee|kahve|garson|table call|recipe|reçete|ingredient|hammadde|malzeme maliyet|espresso|(?<!\p{L})(milk|süt|ice|buz|bar|dining|salon|waste|zayi)(?!\p{L})/giu;

/**
 * Çizilen sayfada okunan her söz: metin, yer tutucu, `aria-label`, `title`, `value`. Sınıf, adres ve kimlik gibi okunmayan
 * öznitelikler, betik ve stil gövdeleri atılır. Mağazanın ekranında `KAFE_SOZU` burada aranır
 */
export const okunanSozler = (html: string): string =>
  html
    .replace(/<(script|style)[\s\S]*?<\/\1>/g, " ")
    .replace(/ (class|id|href|d|for|name|form|data-[\w-]+|aria-(controls|labelledby|describedby)|list|src|srcSet)="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<[a-z][\w-]*>|<\/[\w-]+>/g, " ")
    .replace(/\s+/g, " ");

/** Sayfadaki kafe sözleri, çevresiyle (hata iletisinde nerede olduğu görünsün); mağazada boş liste */
export function kafeSozleri(html: string): string[] {
  const soz = okunanSozler(html);
  return [...new Set([...soz.matchAll(KAFE_SOZU)].map((m) => soz.slice(Math.max(0, m.index - 40), m.index + 60).trim()))];
}
