/** İngilizce iletinin ortak denetimi (docs/BILDIRIMLER.md › Alıcının dili): Türkçe sözcük, `lang`, düz metin */

import assert from "node:assert/strict";

import { turkceKalanlar } from "../../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../../src/lib/dil/turkce-ascii";

const SOZLUK: ReadonlySet<string> = new Set(TURKCE_ASCII);

/** HTML'in okunan metni: ön izleme satırı dahil; stil ve etiketler yok */
export const htmlMetni = (html: string): string =>
  html
    .replace(/<style[\s\S]*?<\/style>/g, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<br\s*\/?>/g, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&(?:nbsp|zwnj|middot|#847);/g, " ")
    .replace(/&amp;/g, "&");

/** Metinde kalan Türkçe sözcükler; `adlar`: kişinin yazdığı ad ve notlar (çevrilmez), adresler sayılmaz */
export function turkceSozler(metin: string, adlar: readonly string[] = []): string[] {
  let t = metin.replace(/https?:\/\/\S+/g, " ").replace(/\S+@\S+/g, " ");
  for (const a of [...adlar].sort((x, y) => y.length - x.length)) t = t.split(a).join(" ");
  return turkceKalanlar(t, SOZLUK);
}

export interface Ileti {
  subject: string;
  html: string;
  text: string;
}

/** Konu, ön izleme, gövde, düğmeler ve düz metin İngilizce; belgenin dili `en` */
export function ingilizceIleti(ad: string, m: Ileti, adlar: readonly string[] = []): void {
  assert.match(m.html, /<html lang="en"/, `${ad}: lang`);
  assert.deepEqual(turkceSozler(m.subject, adlar), [], `${ad}: konu (${m.subject})`);
  assert.deepEqual(turkceSozler(m.text, adlar), [], `${ad}: düz metin\n${m.text}`);
  assert.deepEqual(turkceSozler(htmlMetni(m.html), adlar), [], `${ad}: HTML`);
}
