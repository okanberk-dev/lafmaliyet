/**
 * Sade Vergi bölümünün yıl anahtarlı değerleri (src/lib/vergi/kurallar-2026.ts; yeni yıl yeni dosyayla eklenir). Yılın
 * dosyası yoksa en son bilinen yılın değerleri kullanılır ve sonuç "tahmini"dir: değer uydurulmaz, ekran "2027 değerleri
 * henüz girilmedi (2026 ile hesaplanıyor)" der (bordronun rulesFor emsali). Saf modül; tests/vergi-sade.test.ts.
 */

import { KURALLAR_2026, type VergiDegeri, type VergiKurallari } from "./kurallar-2026";

export const VERGI_KURALLARI: Readonly<Record<number, VergiKurallari>> = { 2026: KURALLAR_2026 };

/** Yılın değerleri; dosyası yoksa en son bilinen (bilinen ilk yıldan önce ilk) yılınki, `tahmini` işaretiyle */
export function vergiKurallari(yil: number): { kurallar: VergiKurallari; tahmini: boolean } {
  const yillar = Object.keys(VERGI_KURALLARI)
    .map(Number)
    .sort((a, b) => a - b);
  const bulunan = VERGI_KURALLARI[yil] ? yil : ([...yillar].reverse().find((y) => y <= yil) ?? yillar[0]);
  return { kurallar: VERGI_KURALLARI[bulunan], tahmini: bulunan !== yil };
}

/** Tahmini yılın notu: "2027 vergi değerleri henüz girilmedi (2026 ile hesaplanıyor)."; yılın dosyası varsa null */
export function tahminiYilNotu(yil: number): string | null {
  const { kurallar, tahmini } = vergiKurallari(yil);
  return tahmini ? `${yil} vergi değerleri henüz girilmedi (${kurallar.yil} ile hesaplanıyor).` : null;
}

/** Doğrulaması "doğrulandı" olmayan değerler (docs/VERGI.md › Kaynak bekliyor): yol ve işaret */
export function kaynakBekleyenler(k: VergiKurallari): { yol: string; dogrulama: VergiDegeri<unknown>["dogrulama"] }[] {
  const out: { yol: string; dogrulama: VergiDegeri<unknown>["dogrulama"] }[] = [];
  const gez = (x: unknown, yol: string) => {
    if (x === null || typeof x !== "object" || Array.isArray(x)) return;
    if ("deger" in x && "dogrulama" in x) {
      const d = (x as VergiDegeri<unknown>).dogrulama;
      if (d !== "doğrulandı") out.push({ yol, dogrulama: d });
      return;
    }
    for (const [k, v] of Object.entries(x)) gez(v, yol ? `${yol}.${k}` : k);
  };
  gez(k, "");
  return out;
}
