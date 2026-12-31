import fontkit from "@pdf-lib/fontkit";
import { beginText, endText, fill, PDFDocument, PDFHexString, PDFName, PrintScaling, popGraphicsState, pushGraphicsState, rectangle, setFillingGrayscaleColor, setFontAndSize, setTextMatrix, showText, type PDFFont, type PDFOperator } from "pdf-lib";

import { a4Mu, etiketinYeri, etiketYerlesimi, mm, sayfaOlcusu, sayfaSayisi, type Cizgi, type Etiket, type EtiketBoyu } from "@/lib/perakende/etiket";
import { yaziEni } from "@/lib/perakende/etiket-yazi";

import { loadFonts } from "../vardiya/pdf";

/**
 * Etiket PDF'i (KP-52; docs/PERAKENDE-KATALOG.md › Etiket): A4 etiket kâğıdı ya da etiket yazıcısının
 * rulosu (her sayfa bir etiket, sayfanın ölçüsü etiketinki). Yerleşim saf kuraldan
 * (src/lib/perakende/etiket.ts etiketYerlesimi); burada yalnız çizilir. Yazı tipi vardiya PDF'inin Türkçe alt kümesi (Inter).
 * Çubuklar vektör, tek renk siyah (yalnız indirim yüzdesi siyah zeminde beyaz). "server-only" yok: tests/magaza-etiket.test.ts doğrudan çizdirir. Dosya saklanmaz.
 *
 * Büyük seçim için sayfa başına tek işlem listesi yazılır ve aynı ürünün kopyaları bir kez hesaplanır: 5.000 etiket birkaç
 * saniyede biter, dosya tek yanıtın sınırının altında kalır (docs/PERAKENDE-KATALOG.md › Etiket › Ölçüm)
 */

export interface EtiketPdfGirdisi {
  baslik: string;
  dil: "tr" | "en";
  boy: EtiketBoyu;
  baslangic: number;
  etiketler: readonly { etiket: Etiket; kopya: number }[];
  an: Date;
}

/** Metnin yazı tipindeki kodu, harf harf saklanır (yazı tipinin yerleşim motoru her etikette yeniden çalışmasın) */
function kodlayici(font: PDFFont): (metin: string) => PDFHexString {
  const kodlar = new Map<string, string>();
  return (metin) => {
    let out = "";
    for (const ch of metin) {
      let kod = kodlar.get(ch);
      if (kod === undefined) kodlar.set(ch, (kod = font.encodeText(ch).asString()));
      out += kod;
    }
    return PDFHexString.of(out);
  };
}

export async function etiketPdf(g: EtiketPdfGirdisi): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const bayt = loadFonts();
  const normal = await doc.embedFont(bayt.regular, { subset: false });
  const kalin = await doc.embedFont(bayt.bold, { subset: false });
  doc.setTitle(g.baslik);
  doc.setCreator("Asil");
  doc.setProducer("Asil");
  doc.setCreationDate(g.an);
  doc.setModificationDate(g.an);
  doc.setLanguage(g.dil === "en" ? "en" : "tr-TR");
  // Yazdırma penceresi sayfayı küçültmeden açılsın: ölçü kayarsa yazı etiketin dışına taşar
  const tercih = doc.catalog.getOrCreateViewerPreferences();
  tercih.setPrintScaling(PrintScaling.None);
  // Ruloda yazdırma penceresi kâğıdı sayfanın ölçüsünden seçsin
  if (!a4Mu(g.boy)) tercih.setPickTrayByPDFSize(true);

  const kodla = { normal: kodlayici(normal), kalin: kodlayici(kalin) };
  const N = PDFName.of("N");
  const K = PDFName.of("K");
  const olcu = sayfaOlcusu(g.boy);
  const W = mm(olcu.en);
  const H = mm(olcu.boy);
  const toplam = g.etiketler.reduce((t, x) => t + x.kopya, 0);
  const sayfalar: PDFOperator[][] = Array.from({ length: sayfaSayisi(toplam, g.boy, g.baslangic) }, () => []);

  let sira = 0;
  for (const { etiket, kopya } of g.etiketler) {
    // Aynı sütundaki kopyaların yerleşimi aynı: çubuklar sütunun soluna göre yazıcı noktasına oturur
    const sutunda = new Map<number, Cizgi[]>();
    for (let i = 0; i < kopya; i++, sira++) {
      const yer = etiketinYeri(sira, g.boy, g.baslangic);
      let cizgiler = sutunda.get(yer.x);
      if (!cizgiler) sutunda.set(yer.x, (cizgiler = etiketYerlesimi(etiket, g.boy, yaziEni, yer.x)));
      const ops = sayfalar[yer.sayfa];
      // Çubuklar tek yolda ve arada yazı olmadan doldurulur
      const cubuklar = cizgiler.filter((c) => c.tur === "cubuk");
      for (const c of cubuklar) ops.push(rectangle(sade(yer.x + c.x), sade(H - yer.y - c.y - c.boy), sade(c.en), sade(c.boy)));
      if (cubuklar.length) ops.push(fill());
      // Eski fiyatın üstündeki çizgi ve yüzdenin zemini: yazılardan önce, yüzde zeminin üstüne beyaz yazar
      const dolgular = cizgiler.filter((c) => c.tur === "cizgi");
      for (const c of dolgular) ops.push(rectangle(sade(yer.x + c.x), sade(H - yer.y - c.y - c.boy), sade(c.en), sade(c.boy)));
      if (dolgular.length) ops.push(fill());
      for (const c of cizgiler) {
        if (c.tur !== "yazi") continue;
        if (c.ters) ops.push(setFillingGrayscaleColor(1));
        ops.push(beginText(), setFontAndSize(c.kalin ? K : N, sade(c.boy)), setTextMatrix(1, 0, 0, 1, sade(yer.x + c.x), sade(H - yer.y - c.y)), showText((c.kalin ? kodla.kalin : kodla.normal)(c.metin)), endText());
        if (c.ters) ops.push(setFillingGrayscaleColor(0));
      }
    }
  }
  for (const ops of sayfalar) {
    const sayfa = doc.addPage([W, H]);
    sayfa.node.setFontDictionary(N, normal.ref);
    sayfa.node.setFontDictionary(K, kalin.ref);
    sayfa.pushOperators(pushGraphicsState(), setFillingGrayscaleColor(0), ...ops.splice(0), popGraphicsState());
  }
  return doc.save({ objectsPerTick: Infinity });
}

/** Sayıyı binde bir puntoya indirir (dosya küçük kalsın) */
const sade = (v: number) => Math.round(v * 1000) / 1000;
