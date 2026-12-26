import type { Dil } from "../../src/lib/dil";
import { turkceKalanlar } from "../../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../../src/lib/dil/turkce-ascii";

/**
 * Kafeye özgü sözler, iki dilde (docs/DIL.md › Mağazanın sözü): perakende şubenin ekranında, dosyasında ve notunda hiçbiri
 * geçmez. "İkram / comp" yok: mağazanın kasa raporunda da var. "Malzeme" yalnız maliyetiyle: "Nakit malzeme alımı" harcama
 * kategorisinin adıdır
 */
export const KAFE_SOZU =
  /caf[eé]|kafe|karaoke|barista|coffee|kahve|garson|table call|recipe|reçete|ingredient|hammadde|malzeme maliyet|espresso|(?<!\p{L})(milk|süt|ice|buz|bar|dining|salon|waste|zayi)(?!\p{L})/giu;

/** Etiketin kişinin gördüğü ya da ekran okuyucunun okuduğu öznitelikleri; seçeneğin gönderdiği `value` okunmaz */
function etiketSozu(etiket: string): string {
  const degersiz = /^<(option|button|li|input type="(hidden|radio|checkbox)")/.test(etiket);
  return [...etiket.matchAll(/ (placeholder|aria-label|aria-description|aria-valuetext|title|alt|label|value)="([^"]*)"/g)].flatMap(([, ad, deger]) => (degersiz && ad === "value" ? [] : [deger])).join(" ");
}

/**
 * Çizilen sayfada okunan her söz: metin, yer tutucu, `aria-label`, `title`, `alt` ve yazı kutusunun değeri. Sınıf, adres, kimlik
 * gibi okunmayan öznitelikler, yorumlar, betik ve stil gövdeleri, metindeki adresler atılır. Mağazanın ekranında `KAFE_SOZU`
 * burada aranır. Baştan sona tarar (yalnız React'in sunucu çıktısını okur; süzgeç değildir)
 */
export function okunanSozler(html: string): string {
  /** `son`dan sonrası; bulunmazsa metnin sonu */
  const ardi = (son: string, i: number) => {
    const j = html.indexOf(son, i);
    return j < 0 ? html.length : j + son.length;
  };
  let out = "";
  let i = 0;
  while (i < html.length) {
    if (html[i] !== "<") {
      const j = html.indexOf("<", i);
      out += html.slice(i, j < 0 ? html.length : j);
      i = j < 0 ? html.length : j;
    } else if (html.startsWith("<!--", i)) i = ardi("-->", i);
    else {
      const son = ardi(">", i);
      const etiket = html.slice(i, son);
      out += ` ${etiketSozu(etiket)} `;
      const govdeli = /^<(script|style)\b/.exec(etiket);
      i = govdeli ? ardi(`</${govdeli[1]}`, son) : son;
    }
  }
  return out.replace(/https?:\/\/\S+/g, " ").replace(/\s+/g, " ");
}

/** Sayfadaki kafe sözleri, çevresiyle (hata iletisinde nerede olduğu görünsün); mağazada boş liste */
export function kafeSozleri(html: string): string[] {
  const soz = okunanSozler(html);
  return [...new Set([...soz.matchAll(KAFE_SOZU)].map((m) => soz.slice(Math.max(0, m.index - 40), m.index + 60).trim()))];
}

/**
 * Mağaza sayfasının söz kusurları: İngilizcede kalan Türkçe sözler, iki dilde kafe sözleri; boş liste beklenir. `adlar`: testin
 * kendi kişi ve kayıt adları (veridir, çevrilmez)
 */
export function magazaKusurlari(html: string, dil: Dil, adlar: readonly string[] = []): string[] {
  const temiz = adlar.reduce((h, ad) => h.replaceAll(ad, "X"), html);
  const soz = okunanSozler(temiz);
  const kalan = dil === "en" ? turkceKalanlar(soz, TURKCE_ASCII).map((t) => `Türkçe "${t}": ${soz.slice(Math.max(0, soz.indexOf(t) - 60), soz.indexOf(t) + 60)}`) : [];
  return [...kalan, ...kafeSozleri(temiz)];
}
