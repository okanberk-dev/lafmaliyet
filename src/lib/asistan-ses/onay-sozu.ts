import { sadeMetin } from "./istemci-araclari";

/*
 * Sesli onay sözleri (saf; docs/ASISTAN-SES.md › Sesle iş yapma). Söz TAM eşleşir: "evet ama dört yüz olsun" onay değildir, kart
 * yeniden sorar. "Tamam" ve "ok" listede yok: duyduğunu söylemek için de kullanılır. Aynı sözcüğün yinelenmesi ("evet… evet")
 * tek sözdür ve tek onay sayılır.
 */

export type OnaySozu = "evet" | "kesin" | "hayir" | "geriAl";

// dil-sabit: söz tanıma (sadeMetin'den geçmiş hâlleri: küçük harf, şapkasız, noktalamasız)
const SOZLER: Readonly<Record<OnaySozu, readonly string[]>> = {
  evet: [
    "evet", "evet yap", "evet yaz", "evet lutfen", "evet onayla", "evet onayliyorum", "onayla", "onayliyorum", "yap", "yapabilirsin",
    "yes", "yes please", "yes do it", "yes go ahead", "yes approve", "yes i approve", "approve", "i approve", "go ahead", "do it",
  ],
  kesin: [
    "kesin", "kesin yap", "evet kesin", "evet kesin yap", "kesinlikle", "evet kesinlikle", "eminim", "evet eminim",
    "i m sure", "i am sure", "yes i m sure", "yes i am sure", "definitely", "yes definitely", "confirm", "i confirm", "yes confirm",
  ],
  hayir: [
    "hayir", "hayir yapma", "yapma", "vazgec", "vazgectim", "hayir vazgec", "hayir vazgectim", "iptal", "iptal et", "bos ver", "bosver", "istemiyorum", "hayir istemiyorum", "dur",
    "no", "no don t", "don t", "don t do it", "cancel", "cancel it", "cancel that", "never mind", "no never mind", "stop",
  ],
  geriAl: ["geri al", "bunu geri al", "onu geri al", "islemi geri al", "son islemi geri al", "undo", "undo it", "undo that", "undo this"],
};

const TABLO: ReadonlyMap<string, OnaySozu> = new Map((Object.keys(SOZLER) as OnaySozu[]).flatMap((k) => SOZLER[k].map((s) => [s, k] as const)));

/** Sözün onay anlamı; listeyle tam eşleşmiyorsa null */
export function onaySozu(soz: string): OnaySozu | null {
  const sozcukler = sadeMetin(soz)
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .split(" ");
  return TABLO.get(sozcukler.filter((w, i) => w !== sozcukler[i - 1]).join(" ")) ?? null;
}
