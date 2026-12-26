/**
 * Kullanıcı eylemlerinin iletileri (src/server/actions/settings.ts, invites.ts): kişinin dilinde yazılır. Giriş, parola ve
 * hesap iletilerinin ortak olanları src/lib/auth-metin.ts'te, asıl yöneticinin işleri src/lib/yonetici-metin.ts'te
 */

import { hatalariKaydet } from "./dil/hata";
import { katalog } from "./dil/katalog";
import { RETIRED_ROLE_REFUSAL } from "./roles";

export const kullaniciHata = katalog("kullanıcı iletileri", {
  tr: {
    muhasebeciKalkti: RETIRED_ROLE_REFUSAL,
    mudurunSubesi: "Müdürün şubesini seçin: müdür yalnız kendi şubesini yönetir",
    personelinSubesi: "Personelin şubesini seçin: hesabınız yalnız kendi şubelerinizin personelini yönetir",
    subeYok: "Şube bulunamadı ya da pasif (sayfayı yenileyin)",
    buArada: "Bu kullanıcı bu arada değişti; liste yenilendi, pencereyi kapatıp yeniden açın",
    bulunamadi: "Kullanıcı bulunamadı",
    kendiYetkiniz: "Kendi yönetici yetkinizi kaldıramazsınız",
    sonYonetici: "En az bir aktif yönetici kalmalı",
    kendiGirisiniz: "Kendi parolanızı ve e-postanızı Hesabım'dan değiştirin",
    kendiParolaniz: "Kendi parolanızı Hesabım'dan değiştirin",
    kendiPasif: "Kendi hesabınızı pasif yapamazsınız",
    kendiSilme: "Kendi hesabınızı silemezsiniz",
    kendiIkiAdim: "Kendi iki adımlı doğrulamanızı Hesabım'dan (parolanızla) kapatın",
    kendiOturum: "Kendi oturumlarınız için Hesabım'daki parola değişikliğini kullanın",
    davetliAktif: "Davet edilen kullanıcı aktif olmalı",
    pasifeBaglanti: "Pasif kullanıcıya bağlantı oluşturulamaz; önce aktif yapın",
    epostaKapali: "E-posta gönderimi kapalı (RESEND_API_KEY tanımlı değil); bilgileri kopyalayıp iletin",
    parolaSuresi: "Parolanın e-postayla gönderilme süresi (15 dakika) doldu; kopyalayıp iletin ya da yeniden belirleyin",
    parolaDegisti: "Parola artık bu kullanıcının parolası değil; yeniden belirleyin",
    baglantiGecersiz: "Bu bağlantı artık geçerli değil; yeni bağlantı oluşturun",
  },
  en: {
    muhasebeciKalkti: "The Accountant role has been removed: choose Admin, Manager or Staff",
    mudurunSubesi: "Choose the manager’s branch: a manager runs only their own branch",
    personelinSubesi: "Choose the staff member’s branch: your account manages only the staff of your own branches",
    subeYok: "The branch wasn’t found or is inactive (refresh the page)",
    buArada: "This user changed in the meantime; the list has been refreshed, close the window and open it again",
    bulunamadi: "User not found",
    kendiYetkiniz: "You can’t remove your own admin rights",
    sonYonetici: "At least one active admin must remain",
    kendiGirisiniz: "Change your own password and email in My account",
    kendiParolaniz: "Change your own password in My account",
    kendiPasif: "You can’t make your own account inactive",
    kendiSilme: "You can’t delete your own account",
    kendiIkiAdim: "Turn off your own 2-step verification in My account (with your password)",
    kendiOturum: "For your own sessions, use the password change in My account",
    davetliAktif: "An invited user must be active",
    pasifeBaglanti: "A link can’t be created for an inactive user; make them active first",
    epostaKapali: "Email sending is off (RESEND_API_KEY isn’t set); copy the details and send them yourself",
    parolaSuresi: "The time for sending the password by email (15 minutes) is over; copy it and send it yourself, or set a new one",
    parolaDegisti: "This is no longer the user’s password; set a new one",
    baglantiGecersiz: "This link is no longer valid; create a new one",
  },
});
hatalariKaydet(kullaniciHata);
