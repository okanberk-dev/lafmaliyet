/**
 * Şube açma sihirbazının saf mantığının sözleri iki dilde (src/lib/sube-sihirbazi.ts): adımların adı, tip kartları ve para
 * birimleri. Ekranın öbür sözleri src/components/sube-sihirbazi/sihirbaz-metin.ts'te, hatalar sube-acma-metin.ts'te
 */

import { katalog } from "./dil/katalog";

export const sihirbazOrtakMetin = katalog("şube sihirbazı ortak", {
  tr: {
    adim: {
      tip: "Tip",
      ulke: "Ülke ve dil",
      kimlik: "Kimlik",
      ozellik: "Özellikler",
      sahiplik: "Sahiplik",
      kasa: "Kasa ve personel",
      ozet: "Gözden geçir",
    },
    perakende: "Perakende",
    tip: {
      kafe: {
        ad: "Kafe",
        aciklama: "Masada servis, adisyon, bar ve mutfak; bugünkü şubeler gibi.",
        oneCikanlar: ["Masa ve adisyon", "Mutfak ve bar ekranı", "Yemek kartı ve platformlar", "Garson çağır"],
      },
      ev_yasam: {
        ad: "Ev ve yaşam",
        aciklama: "Ev tekstili, mutfak ve dekorasyon ürünleri satan mağaza.",
        oneCikanlar: ["Barkodla satış", "Renk ve ebat", "Stok ve sayım", "İade"],
      },
      market: {
        ad: "Market",
        aciklama: "Gıda ve günlük ihtiyaç satan market.",
        oneCikanlar: ["Barkodla satış", "Tartılı ürün", "Son kullanma tarihi", "Stok ve sayım"],
      },
      giyim: {
        ad: "Giyim",
        aciklama: "Giyim ve ayakkabı satan mağaza.",
        oneCikanlar: ["Renk ve beden", "Deneme kabini", "İade ve değişim", "Stok ve sayım"],
      },
    },
    para: { TRY: "Türk lirası (TRY)", KES: "Kenya şilini (KES)" },
  },
  en: {
    adim: {
      tip: "Type",
      ulke: "Country and language",
      kimlik: "Identity",
      ozellik: "Features",
      sahiplik: "Owner",
      kasa: "Till and staff",
      ozet: "Review",
    },
    perakende: "Retail",
    tip: {
      kafe: {
        ad: "Café",
        aciklama: "Table service, bills, bar and kitchen; like today’s branches.",
        oneCikanlar: ["Tables and bills", "Kitchen and bar screen", "Meal cards and delivery platforms", "Table calls"],
      },
      ev_yasam: {
        ad: "Home and living",
        aciklama: "A shop that sells home textiles, kitchenware and home décor.",
        oneCikanlar: ["Barcode sales", "Colours and sizes", "Stock and stock counts", "Returns"],
      },
      market: {
        ad: "Grocery",
        aciklama: "A shop that sells food and everyday goods.",
        oneCikanlar: ["Barcode sales", "Products sold by weight", "Use-by dates", "Stock and stock counts"],
      },
      giyim: {
        ad: "Fashion",
        aciklama: "A shop that sells clothes and shoes.",
        oneCikanlar: ["Colours and sizes", "Fitting room", "Returns and exchanges", "Stock and stock counts"],
      },
    },
    para: { TRY: "Turkish lira (TRY)", KES: "Kenyan shilling (KES)" },
  },
});
