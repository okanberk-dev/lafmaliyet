/** Hafızanın kişiye söylenecek retleri (docs/ASISTAN-ISLEMLER.md § 1.21): asistan bu metni soranın dilinde alır ve iletir */

import { cogul } from "@/lib/dil/cogul";
import { katalog } from "@/lib/dil/katalog";

export const hafizaMetin = katalog("asistanın hafızası: retler", {
  tr: {
    gizli: "Hafızaya parola, PIN, kod numarası, anahtar, kart ya da hesap numarası, IBAN, kimlik numarası, güvenlik sorusunun yanıtı, telefon ve e-posta yazılmaz. Hiçbir şey kaydedilmedi. Yazdığınız bir tutar ya da miktarsa para birimiyle ya da binlik ayraçla yazın (“45.000 TL”, “1.000 gram”); cümlede “kod” ya da “kart” geçiyorsa sayıyı ya da o sözü çıkarın.",
    dolu: (n: number) => `Hafıza dolu (en çok ${n} kayıt). Hiçbir şey kaydedilmedi; önce Ayarlar › Asistan bölümünden bir kaydı silin.`,
    bos: "Hiçbir şey kaydedilmedi. Kaydetmem için “Hatırla: …” diye başlayan tek satırlık tam bir cümle yazın; birden çok satır ve “vazgeçtim”, “boş ver”, “iptal” ya da “kaydetme” diye biten söz kaydedilmez. Bu söz tercihinizin parçasıysa cümleyi başka sözle bitirin.",
    uzun: (n: number) => `Bu söz hafıza için uzun (en çok ${n} karakter). Hiçbir şey kaydedilmedi; “Hatırla: …” diye daha kısa bir cümle yazın.`,
  },
  en: {
    gizli: "Passwords, PINs, code numbers, keys, card or account numbers, IBANs, identity numbers, security answers, phone numbers and email addresses are never saved to memory. Nothing was saved. If this is an amount or a quantity, write it with its currency or a thousands separator (“45,000 TL”, “1,000 g”); if the sentence has the word “code” or “card”, leave out the number or that word.",
    dolu: (n) => `Memory is full (${cogul(n, "entry", "entries")} at most). Nothing was saved; first delete an entry under Settings › Assistant.`,
    bos: "Nothing was saved. To save something, write one line that starts with “Remember: …” and holds a full sentence; several lines, or a line that ends in “never mind”, “forget it”, “cancel” or “don’t save it”, aren’t saved. If those words are part of your preference, end the sentence differently.",
    uzun: (n) => `That is too long for memory (${cogul(n, "character", "characters")} at most). Nothing was saved; write a shorter sentence as “Remember: …”.`,
  },
});
