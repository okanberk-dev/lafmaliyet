// Parola kurtarma kodlarının indirilen, kopyalanan ve yazdırılan metni (Yönetim konsolu › Yöneticiler › Parola kurtarma
// kodları; src/app/yonetim/(konsol)/yoneticiler/parola-kartlari.tsx). Saf: istemcide çalışır, kod sunucuya geri gitmez.

import type { Dil } from "./dil";
import { parolaKodlariMetin } from "./konsol-hesap-metin";

/** Bir kez gösterilen kodların indirilen ve yazdırılan metni, okuyanın dilinde (kod sunucuya geri gitmez) */
export function parolaKodlariMetni(codes: readonly string[], email: string, dil: Dil = "tr"): string {
  const m = parolaKodlariMetin(dil);
  return [m.baslik, m.hesap(email), "", m.kullanim, m.not, "", ...codes, ""].join("\n");
}
