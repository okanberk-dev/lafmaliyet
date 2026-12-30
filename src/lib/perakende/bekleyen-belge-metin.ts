import { katalog } from "../dil/katalog";
import type { BekleyenBelge } from "./bekleyen-belge";

/** Kasanın uygulamasını bekleyen belgelerin sözleri (cümleyi kuran ./bekleyen-belge.ts) */
export interface BekleyenBelgeMetinleri {
  /** Türün biten belgeleri: "Transfer #12 tamamlandı"; `nolar` null: numara yerine sayı */
  biten: (tur: BekleyenBelge["tur"], nolar: string | null, n: number) => string;
  /** `biten` parçalarından cümle; `n` belge sayısı */
  uygulama: (parcalar: string, n: number) => string;
  hesapta: (nolar: string) => string;
  /** Bağlantının adı */
  ac: (n: number) => string;
}

export const bekleyenBelgeMetin = katalog<BekleyenBelgeMetinleri>("kasayı bekleyen belge", {
  tr: {
    biten: (tur, nolar, n) => {
      const ad = { transfer: "Transfer", mal_kabul: "Mal kabul", sayim: "Sayım" }[tur];
      return `${nolar ? `${ad} ${nolar}` : `${n} ${ad.toLocaleLowerCase("tr")}`} ${tur === "sayim" ? "onaylandı" : "tamamlandı"}`;
    },
    uygulama: (parcalar) => `${parcalar}, kasanın uygulaması bekleniyor`,
    hesapta: (nolar) => `Sayım ${nolar} bitirildi: kasa farkı hesaplayınca onay ister`,
    ac: (n) => (n === 1 ? "Bekleyen belgeyi aç" : "Bekleyen belgeleri aç"),
  },
  en: {
    biten: (tur, nolar, n) => {
      const ad = { transfer: ["Stock transfer", "Stock transfers"], mal_kabul: ["Goods receipt", "Goods receipts"], sayim: ["Count", "Counts"] }[tur][n === 1 ? 0 : 1];
      return `${nolar ? `${ad} ${nolar}` : `${n} ${ad.toLowerCase()}`} ${n === 1 ? "is" : "are"} ${tur === "sayim" ? "approved" : "complete"}`;
    },
    uygulama: (parcalar, n) => `${parcalar}, waiting for the till to apply ${n === 1 ? "it" : "them"}`,
    hesapta: (nolar) => `Count ${nolar} is finished: it needs approval once the till works out the difference`,
    ac: (n) => (n === 1 ? "Open the waiting document" : "Open the waiting documents"),
  },
});
