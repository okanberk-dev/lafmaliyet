/** Hafızanın kişiye söylenecek retleri (docs/ASISTAN-ISLEMLER.md § 1.21): asistan bu metni soranın dilinde alır ve iletir */

import { cogul } from "@/lib/dil/cogul";
import { katalog } from "@/lib/dil/katalog";

export const hafizaMetin = katalog("asistanın hafızası: retler", {
  tr: {
    gizli: "Hafızaya parola, PIN, kapı ya da kasa kodu, anahtar, kart ya da hesap numarası, IBAN, kimlik numarası, telefon ve e-posta yazılmaz. Hiçbir şey kaydedilmedi.",
    dolu: (n: number) => `Hafıza dolu (en çok ${n} kayıt). Hiçbir şey kaydedilmedi; önce Ayarlar › Asistan bölümünden bir kaydı silin.`,
    bos: "Hatırlanacak bir şey yok. Hiçbir şey kaydedilmedi.",
  },
  en: {
    gizli: "Passwords, PINs, door or till codes, keys, card or account numbers, IBANs, identity numbers, phone numbers and email addresses are never saved to memory. Nothing was saved.",
    dolu: (n) => `Memory is full (${cogul(n, "entry", "entries")} at most). Nothing was saved; first delete an entry under Settings › Assistant.`,
    bos: "There is nothing to remember. Nothing was saved.",
  },
});
