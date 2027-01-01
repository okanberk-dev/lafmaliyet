/**
 * Yönetici hesaplarının sözleri: asıl yöneticinin işleri, konsolun ret metinleri, iki adımlı doğrulamanın kuralı ve gördüğü
 * şubelerin rozetleri. Türkçeleri src/lib/asil-yonetici.ts, admin-security.ts ve yonetici-kapsami.ts'in sabitleridir
 */

import { hatalariKaydet, hataKaydet } from "./dil/hata";
import { katalog } from "./dil/katalog";

/** Eylemlerin ret metinleri: Türkçesi fırlatılır, İngilizcesini `cozHata` kayıt defterinden bulur */
export const yoneticiHataMetin = katalog("yönetici hesabı retleri", {
  tr: {
    konsoldaYapilir: "Bu iş Yönetim konsolunda yapılır",
    yalnizAsil: (is: string) => `Bu işlemi yalnız asıl yönetici yapar: ${is}`,
    isler: {
      subeAcma: "şube açmak",
      subeSilme: "şube silmek",
      subeKapatma: "şubeyi kapatmak ya da yeniden açmak",
      kasaProgrami: "şubenin kasa programını değiştirmek",
      subeProfili: "şubenin ülkesini, iş türünü, sektörünü, dilini ya da sahipliğini değiştirmek",
      kasaKurma: "kasa kurmak (kurulum bağlantısı göndermek)",
      kasaSerbest: "şubenin kasasını serbest bırakmak",
      ilkPersonel: "şubenin ilk personelini (patron, müdür, barista PIN'leri) ayarlamak",
      kasaAnahtari: "kasa anahtarını değiştirmek ya da silmek",
      gecisGunu: "AsilPOS'a geçiş gününü değiştirmek",
      kasaGuncelleme: "kasalara güncelleme göndermek ya da kasanın sürümünü sabitlemek",
      hesapDuzenleme: "asıl yöneticinin e-postasını, parolasını, rolünü ya da erişimini değiştirmek",
      hesapErisimi: "asıl yöneticinin hesabını açıp kapatmak",
      hesapSilme: "asıl yöneticinin hesabını silmek",
      hesapIkiAdim: "asıl yöneticinin iki adımlı doğrulamasını sıfırlamak",
      hesapKilidi: "asıl yöneticinin hesap kilidini açmak",
      hesapOturumlari: "asıl yöneticinin oturumlarını kapatmak",
      hesapBaglantisi: "asıl yöneticiye giriş ya da parola sıfırlama bağlantısı oluşturmak",
      sayimSilme: "sayım silmek ya da silinen sayımı geri almak",
      asistanIzni: "asistana kalıcı izin vermek ya da izni kapatmak",
      yoneticiAcma: "yönetici hesabı açmak",
      yoneticilikVerme: "bir hesaba yöneticilik vermek",
      yoneticilikAlma: "bir yöneticinin yöneticiliğini almak",
      yoneticiDuzenleme: "bir yöneticinin e-postasını, parolasını ya da erişimini değiştirmek",
      yoneticiErisimi: "bir yönetici hesabını pasif ya da yeniden aktif yapmak",
      yoneticiSilme: "bir yönetici hesabını silmek",
      yoneticiIkiAdim: "bir yöneticinin iki adımlı doğrulamasını sıfırlamak",
      yoneticiKilidi: "bir yöneticinin hesap kilidini açmak",
      yoneticiOturumlari: "bir yöneticinin oturumlarını kapatmak",
      yoneticiBaglantisi: "bir yöneticiye giriş ya da parola sıfırlama bağlantısı oluşturmak",
      // Şubelerle sınırlı yönetici (docs/ROLLER.md; src/lib/yonetici-kapsami.ts): kapsamı yalnız asıl yönetici konsolda yazar
      yoneticiKapsami: "bir yöneticinin şubelerini değiştirmek",
    },
    /** Konsoldaki şube seçiminin retleri (src/lib/yonetici-kapsami.ts › KONSOL_METINLERI) */
    kapsam: {
      ASIL_SINIRLANMAZ: "Asıl yönetici her şubeyi görür; şubeleri sınırlanmaz",
      SON_SUBE: "Bu, yöneticinin tek şubesi: çıkarmak yerine erişimini kapatın",
      SEEN_DEGISTI: "Bu yöneticinin şubeleri siz bakarken değişti; sayfa yenilendi, yeniden deneyin",
      SECIM_YOK: "Yöneticinin göreceği şubeleri seçin",
      YALNIZ_YONETICI: "Yalnız yöneticinin şubeleri değiştirilir",
      /** Pasif yöneticiyi yeniden aktif yapmak: açık şubesi yoksa hesap zaten giriş yapamaz */
      AKTIF_SUBESIZ: "Bu yöneticinin şubelerinin hepsi kapalı ya da silinmiş: önce Yönetim konsolunda açık bir şube ekleyin",
      BOS: "En az bir şube seçin",
      SUBE_YOK: "Seçilen şubelerden biri bulunamadı; sayfayı yenileyin",
      SILINEN: "Silinen şube seçilemez",
      ACIK_YOK: "En az bir açık şube seçin",
      YABANCI_TEK: "Yurt dışı şubesi (Türk lirası dışı para birimi) yalnız tek başına seçilebilir: birden çok şube verilecekse hepsi Türk lirası şubesi olmalı",
    },
  },
  en: {
    konsoldaYapilir: "This is done in the Management console",
    yalnizAsil: (is) => `Only the primary admin can do this: ${is}`,
    isler: {
      subeAcma: "open a branch",
      subeSilme: "delete a branch",
      subeKapatma: "close or reopen a branch",
      kasaProgrami: "change a branch’s till software",
      subeProfili: "change a branch’s country, business type, sector, language or ownership",
      kasaKurma: "set up a till (send a setup link)",
      kasaSerbest: "release a branch’s till",
      ilkPersonel: "set up a branch’s first staff (the PINs of the owner, manager and barista)",
      kasaAnahtari: "change or delete the till key",
      gecisGunu: "change the day a branch moves to AsilPOS",
      kasaGuncelleme: "send updates to tills or keep a till on one version",
      hesapDuzenleme: "change the primary admin’s email, password, role or access",
      hesapErisimi: "turn the primary admin’s account on or off",
      hesapSilme: "delete the primary admin’s account",
      hesapIkiAdim: "reset the primary admin’s 2-step verification",
      hesapKilidi: "unlock the primary admin’s account",
      hesapOturumlari: "sign the primary admin out of their sessions",
      hesapBaglantisi: "create a sign-in or password reset link for the primary admin",
      sayimSilme: "delete a count or bring back a deleted one",
      asistanIzni: "give the assistant a standing permission or turn one off",
      yoneticiAcma: "open an admin account",
      yoneticilikVerme: "make an account an admin",
      yoneticilikAlma: "take away an admin’s role",
      yoneticiDuzenleme: "change an admin’s email, password or access",
      yoneticiErisimi: "make an admin account inactive or active again",
      yoneticiSilme: "delete an admin account",
      yoneticiIkiAdim: "reset an admin’s 2-step verification",
      yoneticiKilidi: "unlock an admin’s account",
      yoneticiOturumlari: "sign an admin out of their sessions",
      yoneticiBaglantisi: "create a sign-in or password reset link for an admin",
      yoneticiKapsami: "change an admin’s branches",
    },
    kapsam: {
      ASIL_SINIRLANMAZ: "The primary admin sees every branch; their branches can’t be limited",
      SON_SUBE: "This is the admin’s only branch: turn off their access instead of removing it",
      SEEN_DEGISTI: "This admin’s branches changed while you were looking; the page has been refreshed, try again",
      SECIM_YOK: "Choose the branches the admin will see",
      YALNIZ_YONETICI: "Only an admin’s branches can be changed",
      AKTIF_SUBESIZ: "All of this admin’s branches are closed or deleted: add an open branch in the Management console first",
      BOS: "Choose at least one branch",
      SUBE_YOK: "One of the chosen branches wasn’t found; refresh the page",
      SILINEN: "A deleted branch can’t be chosen",
      ACIK_YOK: "Choose at least one open branch",
      YABANCI_TEK: "A branch abroad (with a currency other than the Turkish lira) can only be chosen on its own: if you choose more than one branch, all of them must be Turkish lira branches",
    },
  },
});
hatalariKaydet(yoneticiHataMetin);
for (const is of Object.keys(yoneticiHataMetin.tr.isler) as (keyof typeof yoneticiHataMetin.tr.isler)[])
  hataKaydet({ tr: yoneticiHataMetin.tr.yalnizAsil(yoneticiHataMetin.tr.isler[is]), en: yoneticiHataMetin.en.yalnizAsil(yoneticiHataMetin.en.isler[is]) });

/** Ekranda okunan sözler (Kullanıcılar, Yönetim konsolu) */
export const yoneticiMetin = katalog("yönetici hesapları", {
  tr: {
    asilYonetici: "Asıl yönetici",
    konsolda: "Yönetici hesapları Yönetim konsolunda yönetilir",
    roluKapali: "Yönetici rolü burada verilmez: yönetici hesaplarını asıl yönetici Yönetim konsolunda açar ve yönetir.",
    butunSubeler: "Bütün şubeler",
    acikSubesiYok: "Açık şubesi yok",
    /** Asıl yöneticinin satırında şube seçimi yerine */
    herSube: "Asıl yönetici her şubeyi görür; sınırlanmaz.",
    /** Konsol › Yöneticiler'in altındaki satır: adres nereden okunuyor (değeri yazılmaz) */
    adresKaynagi: {
      ortam: "Asıl yönetici adresi Vercel ayarından okunuyor (LADMIN_ANA_ADMIN).",
      varsayilan:
        "Asıl yönetici adresi kodun varsayılanından okunuyor. Asıl yöneticiyi başka bir hesaba devretmeden önce Vercel'de LADMIN_ANA_ADMIN'i bugünkü adrese sabitleyin (docs/DEPLOY.md › Asıl yöneticiyi başka hesaba devretmek).",
    },
    ikiAdim: {
      kural:
        "İki adımlı doğrulama isteğe bağlıdır (Hesabım'dan açılır). Zorunluluk açıksa (ADMIN_2FA_REQUIRED=1) yönetici ve müdür kurmadan paneli kullanamaz; personelde her zaman isteğe bağlıdır.",
      sifirlaZorunlu:
        "Telefonunu kaybeden yönetici ya da müdür için. Girişte parolanın ardından kurulum ekranı açılır: yeni telefonuyla hemen yeniden kurar, kurana kadar paneli kullanamaz.",
      sifirla: "Telefonunu kaybeden kullanıcı için. Girişte yalnızca parola istenir; kişi Hesabım'dan yeniden kurabilir.",
    },
  },
  en: {
    asilYonetici: "Primary admin",
    konsolda: "Admin accounts are managed in the Management console",
    roluKapali: "The Admin role can’t be given here: the primary admin opens and manages admin accounts in the Management console.",
    butunSubeler: "All branches",
    acikSubesiYok: "No open branch",
    herSube: "The primary admin sees every branch and can’t be limited.",
    adresKaynagi: {
      ortam: "The primary admin’s email address is read from the Vercel settings (LADMIN_ANA_ADMIN).",
      varsayilan:
        "The primary admin’s email address is read from the default in the code. Before you hand the primary admin role to another account, set LADMIN_ANA_ADMIN on Vercel to today’s email address (docs/DEPLOY.md).",
    },
    ikiAdim: {
      kural:
        "2-step verification is optional (turned on in My account). If it is made mandatory (ADMIN_2FA_REQUIRED=1), admins and managers can’t use the panel until they set it up; for staff it is always optional.",
      sifirlaZorunlu:
        "For an admin or manager who has lost their phone. When they sign in, the setup screen opens after the password: they set it up again with their new phone, and can’t use the panel until they do.",
      sifirla: "For a user who has lost their phone. When they sign in, only the password is asked for; they can set it up again in My account.",
    },
  },
});
