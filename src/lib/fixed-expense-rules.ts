/**
 * Sabit giderin Gelir-gider hücresi kuralı (saf; sunucu ve testler kullanır; tests/hesap-uyumu-faz1.test.ts). Bitmiş
 * (bitiş ayı geçmiş) ya da silinmiş sabit giderin ayına YENİ tutar yazılmaz (23 Kasım 2026): bitmiş kalem kapanmış
 * sayılır, sonradan yazılan tutar kalemin bitişini delip giderin iki kez sayılmasına yol açardı (ör. haftalık
 * "Part-time çalışan" Kasım'da biter, Aralık'tan günlük modele geçilir). Var olan elle girişi düzeltmek ve silmek
 * serbesttir; motor eski değerleri saymaya devam eder (engine.ts pnlMonth).
 */

import { bicim } from "./dil/bicim";
import { hataKaydet, ikiDilde, zMetin } from "./dil/hata";
import { gelirGiderKural } from "./gelir-gider-kural-metin";

/** Sabit gider ve stopaj satırının anahtarı: "fixed:12", "stopaj:12" */
const FIXED_KEY = /^(fixed|stopaj):(\d+)$/;

/** Anahtarın sabit gideri (kimliği); başka satırda null */
export function fixedIdOfKey(key: string): number | null {
  const m = FIXED_KEY.exec(key);
  return m ? Number(m[2]) : null;
}

/**
 * Hücreye yazmanın reddi (Türkçe neden; İngilizcesi kayıt defterinde) ya da null. `item`: anahtarın sabit gideri (silinmişse null); `hasEntry`: o ay o
 * satırda kayıtlı elle giriş var; `amount` null ise silme (her zaman serbest)
 */
export function fixedCellRefusal(i: {
  key: string;
  month: string;
  item: { name: string; endMonth: string | null } | null;
  hasEntry: boolean;
  amount: number | null;
}): string | null {
  if (fixedIdOfKey(i.key) === null || i.amount === null || i.hasEntry) return null;
  if (!i.item) return zMetin(gelirGiderKural, (m) => m.kalemSilinmis);
  const { name, endMonth } = i.item;
  if (endMonth && i.month > endMonth) {
    return hataKaydet(ikiDilde((dil) => gelirGiderKural(dil).kalemBitti(name, bicim(dil).monthLabel(endMonth), bicim(dil).monthLabel(i.month))));
  }
  return null;
}

/**
 * Gelir-gider'de geçerlilik aralığının dışındaki (başlamamış ya da bitmiş) ya da silinmiş kalemin boş hücresi (sabit gider
 * ve stopaj satırı; engine.ts pnlValue `outOfRange`) salt okunurdur: ipucu. Önceden yazılmış tutar (overridden) düzenlenir
 * ve silinir
 */
export const FIXED_LOCKED_CELL_TEXT = gelirGiderKural.tr.kilitliHucre;
