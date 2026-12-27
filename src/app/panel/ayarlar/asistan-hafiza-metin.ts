/** Ayarlar › Asistan kartındaki hafıza listesi (docs/DIL.md; docs/ASISTAN-ISLEMLER.md § 1.21). Retler src/lib/assistant/hafiza-metin.ts'te */

import { cogul } from "@/lib/dil/cogul";
import { katalog } from "@/lib/dil/katalog";

export const hafizaKartMetin = katalog("asistan hafızası", {
  tr: {
    baslik: "Asistanın hafızası",
    aciklama:
      "Panel asistanına yazarken “Hatırla: raporlar kısa olsun” gibi açıkça hatırlamasını istediğiniz şeyler burada durur ve sonraki yanıtlarında kullanılır. Yalnız sizin hesabınız için geçerlidir. Parola, kart, kimlik numarası ve telefon gibi bilgiler kaydedilmez; sesli asistan hafızayı kullanmaz.",
    sayi: (n: number, enCok: number) => `${n} / ${enCok} kayıt`,
    bos: "Hafıza boş. Kaydetmek için panel asistanına “Hatırla: …” diye yazın.",
    okunamadi: "Hafıza şu an okunamadı. Sayfayı biraz sonra yenileyin.",
    sil: "Sil",
    silEtiketi: (ad: string) => `Hafızadan sil: ${ad}`,
    hepsiniSil: "Hepsini sil",
    silOnay: (ad: string) => `“${ad}” hafızadan silinsin mi?`,
    silOnayMetni: "Yeni sohbet başlatınca asistan bunu kullanmaz; açık sohbet içinde yazılanı hatırlar. Silinen kayıt geri gelmez.",
    hepsiOnay: "Hafızadaki bütün kayıtlar silinsin mi?",
    hepsiOnayMetni: "Yalnız sizin kayıtlarınız silinir. Silinen kayıtlar geri gelmez.",
    silindi: "Hafızadan silindi",
    zatenYok: "Bu kayıt zaten silinmiş",
    hepsiSilindi: "Hafıza boşaltıldı",
  },
  en: {
    baslik: "What the assistant remembers",
    aciklama:
      "Short preferences you clearly asked the panel assistant to keep, such as “Remember: short reports”, are listed here and used in its later answers. They apply to your account only. Passwords, card and identity numbers, phone numbers and the like are never saved; the voice assistant doesn’t use this list.",
    sayi: (n, enCok) => `${n} of ${cogul(enCok, "entry", "entries")}`,
    bos: "Nothing is saved yet. To save a preference, write “Remember: …” to the panel assistant.",
    okunamadi: "The saved preferences couldn’t be read. Refresh the page in a little while.",
    sil: "Delete",
    silEtiketi: (ad) => `Delete from memory: ${ad}`,
    hepsiniSil: "Delete all",
    silOnay: (ad) => `Delete “${ad}” from the assistant’s memory?`,
    silOnayMetni: "The assistant won’t use this once you start a new chat; the chat you have open still remembers what was written in it. A deleted entry can’t be brought back.",
    hepsiOnay: "Delete everything the assistant remembers?",
    hepsiOnayMetni: "Only your own entries are deleted. Deleted entries can’t be brought back.",
    silindi: "Deleted from memory",
    zatenYok: "This entry was already deleted",
    hepsiSilindi: "Memory cleared",
  },
});
