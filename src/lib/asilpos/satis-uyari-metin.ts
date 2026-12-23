import { katalog } from "../dil/katalog";

/** AsilPOS'tan gelen ayın uyarıları (sales.ts asilposMonthWarnings): Satışlar'ın bandı ve Genel bakış'ın ay işleri */
export const satisUyariMetin = katalog("satış uyarıları", {
  tr: {
    gunSonuGelmedi: (n: number, gunler: string) =>
      `${n} günün AsilPOS gün sonu gelmedi, kasa raporu var: ${gunler}. Bu günlerin satışı hesapta yok; AsilPOS'ta Kasa › Geçmiş günler › o günün Z raporu › Gönder'e basın.`,
    listeSayilmiyor: (satir: number, ay: string) => `Bu aya yüklenmiş eski kasa ürün listesi (${satir} satır) sayılmıyor: ${ay} AsilPOS'tan geliyor (veri silinmedi, durur).`,
    listeAyinTamami: (ay: string) => `${ay} listesi ayın tamamını kapsıyor`,
    listeGuneKadar: (ay: string, gun: string) => `${ay} listesi ${gun} gününe kadar`,
    ikiKezSaymamak: (liste: string, gunler: string) => `${liste}: AsilPOS'un ${gunler} günleri aynı satışları iki kez saymamak için sayılmıyor.`,
    hicbirKaynakta: (gunler: string, listeSonu: string, gecis: string) =>
      `${gunler} satışı hiçbir kaynakta yok: eski kasa ürün listesi ${listeSonu} gününe kadar, AsilPOS ${gecis} itibaren.`,
    eskiKasaYuklenmedi: (gunler: string, gecis: string) => `${gunler} eski kasa satışı yüklenmedi: AsilPOS ${gecis} itibaren sayılıyor.`,
    indirimdenSonra: (net: string, liste: string, indirim: string) => `indirimden sonraki toplamı (${net}: liste ${liste} − indirim ${indirim})`,
    toplam: (liste: string) => `toplamı (${liste})`,
    listeZdenFazla: (toplam: string, gunler: string, z: string, oran: string) =>
      `Eski kasa ürün listesinin ${toplam} ${gunler} kasa raporlarının Z toplamından (${z}) ${oran} fazla: liste sonraki günlerin satışını da içeriyor olabilir, o günler AsilPOS'tan da sayılır.`,
    satirlarZyiTutmuyor: (gun: string, satirlar: string, z: string, fark: string, fazla: boolean) =>
      `${gun}: AsilPOS'un ürün satırlarının toplamı (${satirlar}) Z'den (${z}) ${fark} ${fazla ? "fazla" : "az"}. Satır eksik gelmiş olabilir: AsilPOS'ta Kasa › Geçmiş günler › o günün Z raporu › Gönder'e basın.`,
  },
  en: {
    gunSonuGelmedi: (n, gunler) =>
      `The AsilPOS end of day for ${n} ${n === 1 ? "day" : "days"} hasn’t arrived, although there is a cash report: ${gunler}. Sales on ${n === 1 ? "that day" : "those days"} aren’t counted; in AsilPOS open Till › Past days › the day’s Z report and tap Send.`,
    listeSayilmiyor: (satir, ay) => `The old till’s product list uploaded for this month (${satir} ${satir === 1 ? "line" : "lines"}) isn’t counted: sales for ${ay} come from AsilPOS (the data is kept).`,
    listeAyinTamami: (ay) => `The ${ay} list covers the whole month`,
    listeGuneKadar: (ay, gun) => `The ${ay} list runs up to ${gun}`,
    ikiKezSaymamak: (liste, gunler) => `${liste}: AsilPOS sales for ${gunler} aren’t counted, so that the same sales don’t count twice.`,
    hicbirKaynakta: (gunler, listeSonu, gecis) => `Sales for ${gunler} aren’t in any source: the old till’s product list runs up to ${listeSonu}, AsilPOS starts on ${gecis}.`,
    eskiKasaYuklenmedi: (gunler, gecis) => `Old till sales for ${gunler} weren’t uploaded: AsilPOS counts from ${gecis}.`,
    indirimdenSonra: (net, liste, indirim) => `total after discounts (${net}: list ${liste} − discounts ${indirim})`,
    toplam: (liste) => `total (${liste})`,
    listeZdenFazla: (toplam, gunler, z, oran) =>
      `The old till product list’s ${toplam} is ${oran} higher than the Z total of the cash reports for ${gunler} (${z}): the list may include later days’ sales, and those days are counted from AsilPOS too.`,
    satirlarZyiTutmuyor: (gun, satirlar, z, fark, fazla) =>
      `${gun}: AsilPOS product lines total ${satirlar}, which is ${fark} ${fazla ? "more" : "less"} than the Z (${z}). Lines may be missing: in AsilPOS open Till › Past days › that day’s Z report and tap Send.`,
  },
});
