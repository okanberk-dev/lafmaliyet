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
    "olur", "evet ekle", "evet isaretle", "evet kaydet",
    "yes", "yes please", "yes do it", "yes go ahead", "yes add it", "yes set it", "yes approve", "yes i approve", "approve", "i approve", "go ahead", "do it",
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

/** Yalnız açan işin kartında onay: "Kapalı tutma: Latte" sorusuna "evet aç" işin tersini söyler */
const AC_SOZU = "evet ac";

const TABLO: ReadonlyMap<string, OnaySozu> = new Map((Object.keys(SOZLER) as OnaySozu[]).flatMap((k) => SOZLER[k].map((s) => [s, k] as const)));

/** "Geri al"ın önünde anlamı değiştirmeyen sözler ("ay yanlış oldu, geri al") */
const GERI_ONU: ReadonlySet<string> = new Set(["ay", "yanlis", "oldu", "pardon", "yok", "hayir", "dur", "sunu", "hemen", "lutfen", "oops", "wait", "no", "sorry", "please"]);
const GERI_EN_UZUN = 6;

/**
 * Sözün onay anlamı; listeyle tam eşleşmiyorsa null. Tam eşleşmenin yalnız iki güvenli istisnası var: vazgeçme sözlerinin art arda
 * gelmesi ("vazgeç boşver") ve kısa sözün sonundaki "geri al". Onay sözleri hep tam eşleşir; soru olarak söylenen "olur?" onay
 * değildir. `acan`: söz, bir şeyi açan işin kartına söylendi
 */
export function onaySozu(soz: string, acan = false): OnaySozu | null {
  const sozcukler = sadeMetin(soz)
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .split(" ");
  const tek = sozcukler.filter((w, i) => w !== sozcukler[i - 1]);
  const anlami = (bas: number, son?: number) => TABLO.get(tek.slice(bas, son).join(" ")) ?? null;
  const tam = anlami(0);
  if (tam === "evet" && tek.join(" ") === "olur" && soz.includes("?")) return null;
  if (tam) return tam;
  if (acan && tek.join(" ") === AC_SOZU) return "evet";
  for (let i = 1; i < tek.length; i++) {
    if (anlami(0, i) === "hayir" && anlami(i) === "hayir") return "hayir";
    if (tek.length <= GERI_EN_UZUN && anlami(i) === "geriAl" && tek.slice(0, i).every((w) => GERI_ONU.has(w))) return "geriAl";
  }
  return null;
}

/** Sözün içinde geri alma isteği geçiyor ("limonatayı geri al"): işletilmez, ama "yapıldı" da denmez. "Geri alma" buraya girmez */
// dil-sabit: söz tanıma
export const geriAlGeciyor = (soz: string): boolean => /(?:^| )(?:geri al|undo)(?: |$)/.test(sadeMetin(soz).replace(/[^\p{L}\p{N}]+/gu, " ").trim());
