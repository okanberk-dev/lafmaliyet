// Hazır ekran kuralını çiğneyen ortak yardımcı örneği (tests/para-bicimi.test.ts): biçim parametresinin varsayılanı Türk
// lirası. Çağıran argümanı unutursa Kenya şubesinde "₺" yazılır, TypeScript uyarmaz
import type { ParaBicimi } from "@/lib/format";
import { ANA_PARA_BICIMI } from "@/server/para";

export function ozet(v: number, para: ParaBicimi = ANA_PARA_BICIMI): string {
  return `Toplam ${para.money(v)}`;
}

/** Doğrusu: biçim zorunlu parametre (varsayılansız) */
export function ozetDogru(v: number, para: ParaBicimi): string {
  return `Toplam ${para.money(v)}`;
}
