/** Bildirim alıcısı listelerinin uyarı sözleri */

import { katalog } from "@/lib/dil/katalog";

export const aliciMetin = katalog("alici", {
  tr: {
    kasaRaporuAlicilari: "kasa raporu alıcıları",
    sabahEPostasininBildirim: "sabah e-postasının bildirim adresleri",
    personelHesabi: "personel hesabı",
    mudurHesabi: "müdür hesabı",
    pasifHesap: "pasif hesap",
    subelerleSinirliYonetici: "şubelerle sınırlı yönetici",
    personelHesabininAdresiE: "Personel hesabının adresi · e-posta gitmez",
    mudurHesabininAdresiE: "Müdür hesabının adresi · e-posta gitmez",
    pasifBirHesabinAdresi: "Pasif bir hesabın adresi · e-posta gitmez",
    subelerleSinirliYoneticininAdresi: "Şubelerle sınırlı yöneticinin adresi · seçili şubelerin hepsi onun değil, e-posta gitmez",
    kasaEPostasindaKaraoke: "kasa e-postasında karaoke ön ödemesi var",
    sabahEPostasindaOdemeler: "sabah e-postasında ödemeler, fatura tutarları ve maliyet rakamları var",
    mudurKasaRaporunuPanelde: "Müdür kasa raporunu panelde görür; yöneticinin adresini girin.",
    birPersonelHesabininAdresi: (email: string | number, x: string | number) => `${email} bir personel hesabının adresi; ${x}. Yöneticinin adresini girin.`,
    birMudurHesabininAdresi: (email: string | number, x: string | number, mANAGERNOTE: string | number) => `${email} bir müdür hesabının adresi; ${x}. ${mANAGERNOTE}`,
    subelerleSinirliBirYoneticinin: (email: string | number) => `${email} şubelerle sınırlı bir yöneticinin adresi; ona yalnız kendi şubelerinin e-postası gider. Yalnız onun şubelerini seçin.`,
    pasifBirHesabinAdresi2: (email: string | number) => `${email} pasif bir hesabın adresi; pasif hesaba e-posta gitmez. Hesabı Kullanıcılar'dan silerseniz adres alıcı olabilir.`,
    buListeyeEklenemiyorGerekirse: (email: string | number) => `${email} bu listeye eklenemiyor. Gerekirse asıl yöneticiye başvurun.`,
    alicilarin: "Alıcıların",
    etkinAdreslerin: "Etkin bildirim adreslerinin",
    ve: (x: string | number, x2: string | number) => `${x} ve ${x2}`,
    ve2: " ve ",
    hicbiriBuEPostayi: (subject: string | number, dropped: string | number) => `${subject} hiçbiri bu e-postayı alamıyor: ${dropped}.`,
    hepsiPersonelMudurYa: (subject: string | number, dropped: string | number) => `${subject} hepsi personel, müdür ya da pasif hesaba ait: ${dropped}.`,
    /** Kullanıcılar: hesap kaydedilince ya da silinince adresinin bildirim listelerindeki durumu */
    hesapNotu: {
      gitmez: {
        staff: (kim: string, listeler: string) => `${kim} ${listeler} arasında; personel hesabına bu e-posta gitmez. Gerekmiyorsa listeden kaldırın.`,
        manager: (kim: string, listeler: string) => `${kim} ${listeler} arasında; müdür hesabına bu e-posta gitmez. Gerekmiyorsa listeden kaldırın.`,
        kapsamli: (kim: string, listeler: string) => `${kim} ${listeler} arasında; şubelerle sınırlı yöneticiye bu e-posta gitmez. Gerekmiyorsa listeden kaldırın.`,
        inactive: (kim: string, listeler: string) => `${kim} ${listeler} arasında; pasif hesaba bu e-posta gitmez. Gerekmiyorsa listeden kaldırın.`,
      },
      eskiAdres: {
        rename: (ad: string, eposta: string, listeler: string) =>
          `${ad} hesabının eski adresi ${eposta} ${listeler} arasında; adres artık hiçbir hesaba ait değil, bu adrese e-posta gider. Gerekmiyorsa listeden kaldırın.`,
        delete: (ad: string, eposta: string, listeler: string) =>
          `${ad} (${eposta}) ${listeler} arasında; hesap silindiği için adres hiçbir hesaba ait değil, bu adrese e-posta gider. Gerekmiyorsa listeden kaldırın.`,
      },
      kapandi: {
        rename: (ad: string, eposta: string) =>
          `${ad} hesabının eski adresi ${eposta} sabah e-postasının bildirim adresleri arasında kapatıldı: adres onun şubelerinden fazlasının e-postasına yazılıydı. Gerekiyorsa listeden yeniden açın.`,
        delete: (ad: string, eposta: string) =>
          `${ad} (${eposta}) sabah e-postasının bildirim adresleri arasında kapatıldı: adres onun şubelerinden fazlasının e-postasına yazılıydı. Gerekiyorsa listeden yeniden açın.`,
      },
    },
  },
  en: {
    kasaRaporuAlicilari: "cash report recipients",
    sabahEPostasininBildirim: "morning email recipients",
    personelHesabi: "staff account",
    mudurHesabi: "branch manager account",
    pasifHesap: "inactive account",
    subelerleSinirliYonetici: "admin limited to some branches",
    personelHesabininAdresiE: "Address of a staff account · no email is sent",
    mudurHesabininAdresiE: "Address of a branch manager account · no email is sent",
    pasifBirHesabinAdresi: "Address of an inactive account · no email is sent",
    subelerleSinirliYoneticininAdresi: "Address of an admin limited to some branches · not all selected branches are theirs, so no email is sent",
    kasaEPostasindaKaraoke: "the cash email includes karaoke deposits",
    sabahEPostasindaOdemeler: "the morning email includes payments, bill amounts and cost figures",
    mudurKasaRaporunuPanelde: "A branch manager sees the cash report in the panel; enter an admin’s address.",
    birPersonelHesabininAdresi: (email, x) => `${email} is the address of a staff account; ${x}. Enter an admin’s address.`,
    birMudurHesabininAdresi: (email, x, mANAGERNOTE) => `${email} is the address of a branch manager account; ${x}. ${mANAGERNOTE}`,
    subelerleSinirliBirYoneticinin: (email) => `${email} is the address of an admin limited to some branches; they only get emails for their own branches. Select only their branches.`,
    pasifBirHesabinAdresi2: (email) => `${email} is the address of an inactive account; no email is sent to it. If you delete the account under Users, the address can be a recipient.`,
    buListeyeEklenemiyorGerekirse: (email) => `${email} can’t be added to this list. If needed, ask the primary admin.`,
    alicilarin: "Recipients",
    etkinAdreslerin: "Active notification addresses",
    ve: (x, x2) => `${x} and ${x2}`,
    ve2: " and ",
    hicbiriBuEPostayi: (subject, dropped) => `${subject}: none of them can receive this email: ${dropped}.`,
    hepsiPersonelMudurYa: (subject, dropped) => `${subject}: all belong to staff, branch manager or inactive accounts: ${dropped}.`,
    hesapNotu: {
      gitmez: {
        staff: (kim, listeler) => `${kim} is on the list of ${listeler}; this email isn’t sent to a staff account. Remove the address from the list if it isn’t needed.`,
        manager: (kim, listeler) => `${kim} is on the list of ${listeler}; this email isn’t sent to a branch manager account. Remove the address from the list if it isn’t needed.`,
        kapsamli: (kim, listeler) => `${kim} is on the list of ${listeler}; this email isn’t sent to an admin limited to some branches. Remove the address from the list if it isn’t needed.`,
        inactive: (kim, listeler) => `${kim} is on the list of ${listeler}; this email isn’t sent to an inactive account. Remove the address from the list if it isn’t needed.`,
      },
      eskiAdres: {
        rename: (ad, eposta, listeler) =>
          `${ad}’s old address ${eposta} is on the list of ${listeler}; it no longer belongs to any account, so emails are sent to it. Remove it from the list if it isn’t needed.`,
        delete: (ad, eposta, listeler) =>
          `${ad} (${eposta}) is on the list of ${listeler}; the account was deleted, so the address belongs to no account and emails are sent to it. Remove it from the list if it isn’t needed.`,
      },
      kapandi: {
        rename: (ad, eposta) =>
          `${ad}’s old address ${eposta} was turned off in the list of morning email recipients: it was receiving emails about more than their branches. Turn it on again in the list if needed.`,
        delete: (ad, eposta) =>
          `${ad} (${eposta}) was turned off in the list of morning email recipients: the address was receiving emails about more than their branches. Turn it on again in the list if needed.`,
      },
    },
  },
});
