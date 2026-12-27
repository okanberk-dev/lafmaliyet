/**
 * Yönetim konsolunun sihirbazlarının adı ve bir satırlık açıklaması iki dilde: Genel durum › Sihirbazlar'ın listesi
 * (konsol-durum.ts `konsolSihirbazlari`) ve sihirbazların kendi sayfaları (başlık, sekme adı) aynı adı buradan okur.
 * Anahtar sihirbazın kimliği (KONSOL_SIHIRBAZLARI `id`)
 */

import { katalog } from "@/lib/dil/katalog";

export const konsolSihirbazAdlari = katalog("konsol sihirbazlarının adları", {
  tr: {
    "yeni-sube": { baslik: "Yeni şube", aciklama: "Adım adım: tip, ülke, kimlik, özellikler, sahiplik, kasa ve ilk personel." },
    "hizli-ekle": { baslik: "Hızlı ekle", aciklama: "Tek formda şube açın; ayrıntıları sonra Şube işlemleri'nde düzenleyin." },
    "kasa-tasi": { baslik: "Kasayı yeni bilgisayara taşı", aciklama: "Eski kasayı durdurun, yeni bilgisayara kurulum bağlantısı gönderin." },
    "yonetici-ekle": { baslik: "Yönetici ekle", aciklama: "Yeni hesap açın ya da var olan bir hesaba yöneticilik verin." },
    "sube-kapat": { baslik: "Şubeyi kapat", aciklama: "Kasaya, siteye ve hesaplara etkisini görün, adını yazıp kapatın." },
    "kasa-guncelle": { baslik: "Kasaları güncelle", aciklama: "Kasaları seçin, sürümlerini görün, güncellemeyi gönderin." },
    "asilpos-gecis": { baslik: "Şubeyi AsilPOS'a geçir", aciklama: "Kontrol listesiyle güvenli sırada: kasa, deneme günü, kasa programı, geçiş günü." },
  },
  en: {
    "yeni-sube": { baslik: "New branch", aciklama: "Step by step: type, country, identity, features, ownership, till and first staff." },
    "hizli-ekle": { baslik: "Quick add", aciklama: "Open a branch with one form; edit the details later on the branch’s page." },
    "kasa-tasi": { baslik: "Move a till to a new computer", aciklama: "Stop the old till and send a setup link to the new computer." },
    "yonetici-ekle": { baslik: "Add an admin", aciklama: "Open a new account or make an existing account an admin." },
    "sube-kapat": { baslik: "Close a branch", aciklama: "See what it does to the till, the website and accounts, then type the name to close it." },
    "kasa-guncelle": { baslik: "Update a till", aciklama: "Choose the tills, see their versions and send the update." },
    "asilpos-gecis": { baslik: "Switch to AsilPOS", aciklama: "A checklist in a safe order: till, trial day, till software, switch-over day." },
  },
});
