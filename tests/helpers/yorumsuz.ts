/**
 * React'in ön çizime koyduğu yorum işaretlerini ("<!-- -->", "<!--$-->") atar; çıktı yalnız testlerin metin
 * karşılaştırmasında kullanılır. Düzenli ifadeyle değil konumla: kapanmamış yorumun gerisi de atılır
 */
export function yorumsuz(html: string): string {
  let cikti = "";
  let i = 0;
  for (;;) {
    const bas = html.indexOf("<!--", i);
    if (bas < 0) return cikti + html.slice(i);
    cikti += html.slice(i, bas);
    const son = html.indexOf("-->", bas + 4);
    if (son < 0) return cikti;
    i = son + 3;
  }
}
