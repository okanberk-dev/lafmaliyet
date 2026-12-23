import { katalog } from "./dil/katalog";

/** Para biriminin kuralları (src/lib/para.ts) */
export const paraMetin = katalog("para", {
  tr: { kesirsizTutar: "Bu şubenin para biriminde küsurat yok: tutarı tam yazın" },
  en: { kesirsizTutar: "This branch’s currency has no decimals: enter a whole amount" },
});
