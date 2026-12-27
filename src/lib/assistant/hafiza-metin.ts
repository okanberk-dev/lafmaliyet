/** Hafızanın kişiye söylenecek retleri (docs/ASISTAN-ISLEMLER.md § 1.21): asistan bu metni soranın dilinde alır ve iletir */

import { cogul } from "@/lib/dil/cogul";
import { katalog } from "@/lib/dil/katalog";

export const hafizaMetin = katalog("asistanın hafızası: retler", {
  tr: {
    gizli: "Hafızaya parola, PIN, kod numarası, anahtar, kart ya da hesap numarası, IBAN, kimlik numarası, telefon ve e-posta yazılmaz. Hiçbir şey kaydedilmedi. Yazdığınız bir tutar ya da miktarsa para birimiyle ya da binlik ayraçla yazın (“45.000 TL”, “1.000 gram”).",
    dolu: (n: number) => `Hafıza dolu (en çok ${n} kayıt). Hiçbir şey kaydedilmedi; önce Ayarlar › Asistan bölümünden bir kaydı silin.`,
    bos: "Hatırlanacak söz anlaşılmadı, hiçbir şey kaydedilmedi. İletinize “Hatırla: …” diye başlayın, tek satırda; önceki mesajlar ve alt satırlar kaydedilmez.",
    uzun: (n: number) => `Bu söz hafıza için uzun (en çok ${n} karakter). Hiçbir şey kaydedilmedi; “Hatırla: …” diye daha kısa bir cümle yazın.`,
  },
  en: {
    gizli: "Passwords, PINs, code numbers, keys, card or account numbers, IBANs, identity numbers, phone numbers and email addresses are never saved to memory. Nothing was saved. If this is an amount or a quantity, write it with its currency or a thousands separator (“45,000 TL”, “1,000 g”).",
    dolu: (n) => `Memory is full (${cogul(n, "entry", "entries")} at most). Nothing was saved; first delete an entry under Settings › Assistant.`,
    bos: "It wasn’t clear what to remember, so nothing was saved. Start your message with “Remember: …”, on one line; earlier messages and lines below it aren’t saved.",
    uzun: (n) => `That is too long for memory (${cogul(n, "character", "characters")} at most). Nothing was saved; write a shorter sentence as “Remember: …”.`,
  },
});
