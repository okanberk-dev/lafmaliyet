/**
 * Kasanın ilk personeli iki dilde (docs/ASILPOS.md › Kasa açılışı › İlk personel): rollerin adı ve listenin hataları.
 * kasa-acilis.ts (ILK_PERSONEL_ROLLERI, ilkPersonelHatasi) Türkçesini buradan okur; hata Türkçe döner, İngilizcesi kayıt
 * defterinden okunur (docs/DIL.md › Hatalar). Hiçbir metin PIN'i içermez
 */

import { hataTablosu } from "../dil/hata-kalip";
import { katalog } from "../dil/katalog";

/** Rolün adı; mağazada kasiyerin adı "Barista" değildir (saklanan rol aynı). İngilizcesi kasanın sözleri (Owner, Manager, Cashier) */
export const ilkPersonelRolu = katalog("ilk personelin rolleri", {
  tr: { patron: "Patron", mudur: "Müdür", kasiyer: "Barista", magazaKasiyeri: "Kasiyer" },
  en: { patron: "Owner", mudur: "Manager", kasiyer: "Barista", magazaKasiyeri: "Cashier" },
});

/** Türkçe hatanın başındaki rol adı İngilizcesiyle */
const kim = (ad: string): string => {
  const rol = (Object.keys(ilkPersonelRolu.tr) as (keyof typeof ilkPersonelRolu.tr)[]).find((r) => ilkPersonelRolu.tr[r] === ad);
  return rol ? ilkPersonelRolu.en[rol] : ad;
};

export const ilkPersonelRet = katalog("ilk personel retleri", {
  tr: {
    bos: "En az bir kişinin adını ve PIN'ini yazın",
    rolYok: "Rol tanınmadı",
    ikiKez: (kisi: string) => `${kisi} iki kez yazılmış`,
    adGerekli: (kisi: string) => `${kisi}: ad gerekli`,
    adUzun: (kisi: string) => `${kisi}: ad en çok 40 karakter`,
    pinBicimi: (kisi: string) => `${kisi}: PIN 4-6 rakam olmalı`,
    pinOrnek: (kisi: string) => `${kisi}: Bu PIN kasanın deneme dönemindeki örnek PIN'i, herkes biliyor: başka bir PIN seçin`,
    pinTekrar: (kisi: string) => `${kisi}: Tek rakamın tekrarı olan PIN kolay tahmin edilir: başka bir PIN seçin`,
    pinAyni: "Üç PIN birbirinden farklı olmalı",
  },
  en: {
    bos: "Enter the name and PIN of at least one person",
    rolYok: "The role isn’t recognised",
    ikiKez: (kisi) => `${kim(kisi)} is entered twice`,
    adGerekli: (kisi) => `${kim(kisi)}: enter a name`,
    adUzun: (kisi) => `${kim(kisi)}: the name can have at most 40 characters`,
    pinBicimi: (kisi) => `${kim(kisi)}: the PIN must be 4 to 6 digits`,
    pinOrnek: (kisi) => `${kim(kisi)}: this is the till’s sample PIN from the trial period and everyone knows it. Choose another PIN`,
    pinTekrar: (kisi) => `${kim(kisi)}: a PIN that repeats one digit is easy to guess. Choose another PIN`,
    pinAyni: "The three PINs must all be different",
  },
});
hataTablosu(ilkPersonelRet);
