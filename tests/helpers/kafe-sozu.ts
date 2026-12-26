/**
 * Kafeye özgü sözler, iki dilde (docs/DIL.md › Mağazanın sözü): perakende şubenin ekranında, dosyasında ve notunda hiçbiri
 * geçmez. "İkram / comp" yok: mağazanın kasa raporunda da var. "Malzeme" yalnız maliyetiyle: "Nakit malzeme alımı" harcama
 * kategorisinin adıdır
 */
export const KAFE_SOZU =
  /caf[eé]|kafe|karaoke|barista|coffee|kahve|garson|table call|recipe|reçete|ingredient|hammadde|malzeme maliyet|espresso|(?<!\p{L})(milk|süt|ice|buz|bar|dining|salon|waste|zayi)(?!\p{L})/giu;
