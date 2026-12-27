/**
 * Şube açmanın retleri iki dilde (docs/SUBE.md › Şube ekleme): createBranch (src/server/actions/branches.ts) ve sihirbazın kendi
 * denetimi (src/lib/sube-sihirbazi.ts) aynı cümleyi söyler. Türkçesi döner ya da atılır, İngilizcesi kayıt defterinden okunur
 * (docs/DIL.md › Hatalar). Ülke, sektör ve özelliğin retleri sube-tipi-metin.ts'te, ilk personelinkiler
 * asilpos/ilk-personel-metin.ts'te; ortak olanlar (aynı ad, e-posta, POS oranı) sube-ayar-hata-metin.ts ve sube-liste-metin.ts'te
 */

import { hataTablosu } from "./dil/hata-kalip";
import { katalog } from "./dil/katalog";

export const subeAcmaRet = katalog("şube açma retleri", {
  tr: {
    ad: {
      gerekli: "Şube adı gerekli",
      uzun: "Şube adı en çok 60 karakter",
    },
    /** branches.ts branchIdError ve sube-silme.ts SILINENLERDE_CAKISMA("kimlik") */
    kimlik: {
      gerekli: "Şube kimliği gerekli",
      uzun: "Şube kimliği en çok 24 karakter olabilir",
      bicim: "Şube kimliği harfle başlamalı; yalnız küçük harf, rakam ve tire içerebilir",
      ayrilmis: "Bu kimlik ayrılmış; başka bir kimlik seçin",
      var: "Bu kimlikte bir şube zaten var",
      silinenlerde: "Bu kimlik Silinenler'deki bir şubede: önce geri alın ya da kalıcı silin",
    },
    fis: {
      ikisiDe: "Bu şube işletme adı ve fiş başlığı girilmeden açılamaz",
      isletmeGerekli: "Bu şubede işletme adı gerekli",
      baslikGerekli: "Bu şubede fiş başlığı gerekli",
      baslikUzun: "Fiş başlığı en çok 300 karakter",
    },
    ozellikYok: "Özellik tanınmadı",
    sahip: {
      adGerekli: "Franchise sahibinin adını yazın",
      adUzun: "Sahibin adı en çok 120 karakter",
      eposta: "Sahibin e-posta adresi geçersiz",
      yalnizFranchise: "Sahip bilgisi yalnız franchise şubede",
    },
    yalnizFiziksel: {
      profil: "Ülke, iş türü, dil, özellik ve sahiplik yalnız fiziksel şubede",
      eposta: "E-posta ve AsilPOS kurulumu yalnız fiziksel şubede",
      personel: "İlk personel yalnız fiziksel şubede",
    },
    secin: {
      tip: "Şubenin tipini seçin",
      tur: "Tür seçin",
      kasa: "Kasa kaynağı seçin",
      ulke: "Ülke seçin",
      isTuru: "İş türü seçin",
      dil: "Dil seçin",
      sahiplik: "Sahiplik seçin",
    },
  },
  en: {
    ad: {
      gerekli: "Branch name is required",
      uzun: "The branch name can have at most 60 characters",
    },
    kimlik: {
      gerekli: "Branch ID is required",
      uzun: "The branch ID can have at most 24 characters",
      bicim: "The branch ID must start with a letter and can have only lower-case letters, digits and hyphens",
      ayrilmis: "This ID is reserved; choose another ID",
      var: "A branch with this ID already exists",
      silinenlerde: "A branch in Deleted branches has this ID: restore it or delete it for good first",
    },
    fis: {
      ikisiDe: "This branch can’t be opened without a business name and a receipt header",
      isletmeGerekli: "This branch needs a business name",
      baslikGerekli: "This branch needs a receipt header",
      baslikUzun: "The receipt header can have at most 300 characters",
    },
    ozellikYok: "The feature isn’t recognised",
    sahip: {
      adGerekli: "Enter the franchise owner’s name",
      adUzun: "The owner’s name can have at most 120 characters",
      eposta: "The owner’s email address isn’t valid",
      yalnizFranchise: "Only a franchise branch has owner details",
    },
    yalnizFiziksel: {
      profil: "Only a physical branch has a country, business type, language, features and ownership",
      eposta: "Only a physical branch can have an email address and AsilPOS setup",
      personel: "Only a physical branch can have first staff",
    },
    secin: {
      tip: "Choose the branch type",
      tur: "Choose a type",
      kasa: "Choose the till software",
      ulke: "Choose a country",
      isTuru: "Choose a business type",
      dil: "Choose a language",
      sahiplik: "Choose the ownership",
    },
  },
});
hataTablosu(subeAcmaRet);
