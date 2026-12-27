/**
 * Ayarlar'da düzenlenen sıralı listelerin (fatura kategorileri, hammadde kategorileri, sayım grupları) kural metinleri iki
 * dilde: adın sorunu, yerleşik satırın nedeni, kategorinin gelir-giderdeki yeri ve kaydın retleri. Ekranın kendi metinleri
 * src/app/panel/ayarlar/liste-metin.ts'te; işlem geçmişinin satırı Türkçe kalır (src/server/actions/ingredient-lists.ts,
 * invoice-categories.ts)
 */

import { cogul } from "./dil/cogul";
import { hatalariKaydet } from "./dil/hata";
import { katalog } from "./dil/katalog";

export const ayarListesiMetin = katalog("ayar listeleri", {
  tr: {
    /** Adın sorunu: `ad` "Kategori adı", `adda` "Kategori adında" */
    ad: {
      kategori: { ad: "Kategori adı", adda: "Kategori adında" },
      grup: { ad: "Grup adı", adda: "Grup adında" },
      gerekli: (ad: string) => `${ad} gerekli`,
      uzun: (ad: string, sinir: number) => `${ad} en çok ${sinir} karakter olabilir`,
      harfle: (ad: string) => `${ad} harf ya da rakamla başlamalı`,
      isaret: (adda: string) => `${adda} * ? ~ < > = " kullanılamaz`,
      /** `baslik`: grupsuz kalemlerin sayımdaki başlığı (NO_COUNT_GROUP) */
      grupsuz: (baslik: string) => `“${baslik}” sayımda grubu boş kalemlerin başlığı; başka bir ad yazın`,
      suzgec: (ad: string) => `“${ad}” adı süzgeçte kullanılıyor; daha açık bir ad yazın`,
      satirda: "Ad gerekli",
    },
    /** Kodun özel davrandığı hammadde satırları */
    yerlesik: {
      ambalaj: "Ambalaj fireden ayrı tutulur ve reçetede ambalaj sayılır",
      surup: "Reçetede şurup pompasıyla ölçülür",
      pure: "Reçetede püre pompasıyla ölçülür",
      belirsiz: "Kategorisi belli olmayan malzeme buraya yazılır",
      ambalajGrubu: "Alış KDV'si ambalaj oranıyla önerilir",
      belirsizGrup: "Grubu belli olmayan malzemeye bu grup önerilir",
    },
    /** Fatura kategorisinin gelir-giderdeki yeri */
    rol: { mal: "Mal alışı", gider: "Gider", komisyon: "Komisyon", kafe_disi: "Kafe dışı", ortak_hesabi: "Ortak hesabı" },
    ikiKez: {
      kategori: (ad: string) => `“${ad}” iki kez yazılmış; her kategorinin adı farklı olmalı`,
      grup: (ad: string) => `“${ad}” iki kez yazılmış; her grubun adı farklı olmalı`,
    },
    bayat: {
      kategori: "Kategori listesi siz düzenlerken değişti. Güncel liste yükleniyor, yazdıklarınız duruyor; kontrol edip yeniden kaydedin",
      grup: "Sayım grubu listesi siz düzenlerken değişti. Güncel liste yükleniyor, yazdıklarınız duruyor; kontrol edip yeniden kaydedin",
      sayfa: "Liste siz düzenlerken değişti; sayfayı yenileyip yeniden deneyin",
      kategoriSayfasi: "Kategori listesi siz düzenlerken değişti; sayfayı yenileyip yeniden deneyin",
    },
    yok: { kategori: "Kategori bulunamadı; sayfayı yenileyin", grup: "Sayım grubu bulunamadı; sayfayı yenileyin" },
    ilkAdi: {
      kategori: (ad: string, sahibi: string) => `“${ad}”, “${sahibi}” kategorisinin ilk adı; başka bir ad yazın`,
      grup: (ad: string, sahibi: string) => `“${ad}”, “${sahibi}” grubunun ilk adı; başka bir ad yazın`,
    },
    eskiKayit: {
      kategori: (ad: string) => `“${ad}” adıyla kayıtlı hammaddeler var; başka bir ad yazın`,
      grup: (ad: string) => `“${ad}” adıyla kayıtlı hammadde ya da eski sayım var; başka bir ad yazın`,
      fatura: (ad: string) => `“${ad}” adıyla kayıtlı eski faturalar var; başka bir ad yazın`,
      silinenFatura: (ad: string) => `“${ad}” kategorisinden silinmiş, geri alınabilir Paraşüt faturaları var; başka bir ad yazın`,
    },
    kullaniliyor: {
      kategori: (ad: string, n: number) => `“${ad}” kategorisinde ${n} hammadde var; silmek yerine pasif yapın`,
      grup: (ad: string, n: number) => `“${ad}” grubunda ${n} hammadde var; silmek yerine pasif yapın`,
      donem: (ad: string) => `“${ad}” grubu geçmiş stok dönemlerinde duruyor; silmek yerine pasif yapın`,
      fatura: (ad: string, neler: string) => `“${ad}” kategorisinde ${neler} var; silmek yerine pasif yapın (geçmiş aylar korunur)`,
    },
    kullanan: {
      fatura: (n: number) => `${n} fatura`,
      harcama: "bağlı bir Aylık harcamalar kategorisi",
      kural: (n: number) => `${n} Paraşüt kuralı`,
    },
    pasifOlmaz: (ad: string, neden: string) => `“${ad}” pasife alınamaz. ${neden}`,
    pasifOlmazFatura: (ad: string) => `“${ad}” pasife alınamaz: yeni faturalar buraya yazılır`,
    silinemez: (ad: string, neden: string, pasifOlur: boolean) => `“${ad}” silinemez. ${neden}${pasifOlur ? "; kullanmıyorsanız pasif yapın" : ""}`,
    silinemezFatura: (ad: string, pasifOlur: boolean) => `“${ad}” yerleşik bir kategori, silinemez${pasifOlur ? "; kullanmıyorsanız pasif yapın" : ""}`,
    yerSecin: "Kategorinin gelir-giderdeki yerini seçin",
    giderSayiliyor: (ad: string, gider: string) => `“${ad}” adıyla kayıtlı eski faturalar gider sayılıyor; yerini “${gider}” seçin`,
  },
  en: {
    ad: {
      kategori: { ad: "Category name", adda: "the category name" },
      grup: { ad: "Group name", adda: "the group name" },
      gerekli: (ad) => `${ad} is required`,
      uzun: (ad, sinir) => `${ad} can be at most ${cogul(sinir, "character", "characters")}`,
      harfle: (ad) => `${ad} must start with a letter or a number`,
      isaret: (adda) => `You can’t use * ? ~ < > = " in ${adda}`,
      grupsuz: (baslik) => `“${baslik}” is kept for items with no group in the stock count; enter a different name`,
      suzgec: (ad) => `The name “${ad}” is used by a filter; enter a clearer name`,
      satirda: "Name is required",
    },
    yerlesik: {
      ambalaj: "Packaging is kept apart from wastage and counts as packaging in recipes",
      surup: "Measured with the syrup pump in recipes",
      pure: "Measured with the purée pump in recipes",
      belirsiz: "Ingredients with no known category go here",
      ambalajGrubu: "Its purchase VAT is suggested at the packaging rate",
      belirsizGrup: "This group is suggested for ingredients with no known group",
    },
    rol: { mal: "Goods purchase", gider: "Expense", komisyon: "Commission", kafe_disi: "Outside the café", ortak_hesabi: "Partner account" },
    ikiKez: {
      kategori: (ad) => `“${ad}” is written twice; every category needs a different name`,
      grup: (ad) => `“${ad}” is written twice; every group needs a different name`,
    },
    bayat: {
      kategori: "The category list changed while you were editing. The current list is loading and what you entered is still here; check it and save again",
      grup: "The count group list changed while you were editing. The current list is loading and what you entered is still here; check it and save again",
      sayfa: "The list changed while you were editing; refresh the page and try again",
      kategoriSayfasi: "The category list changed while you were editing; refresh the page and try again",
    },
    yok: { kategori: "Category not found; refresh the page", grup: "Count group not found; refresh the page" },
    ilkAdi: {
      kategori: (ad, sahibi) => `“${ad}” is the original name of the category “${sahibi}”; enter a different name`,
      grup: (ad, sahibi) => `“${ad}” is the original name of the group “${sahibi}”; enter a different name`,
    },
    eskiKayit: {
      kategori: (ad) => `There are ingredients saved under the name “${ad}”; enter a different name`,
      grup: (ad) => `There is an ingredient or an old count saved under the name “${ad}”; enter a different name`,
      fatura: (ad) => `There are old invoices saved under the name “${ad}”; enter a different name`,
      silinenFatura: (ad) => `There are deleted Paraşüt invoices from the category “${ad}” that can still be restored; enter a different name`,
    },
    kullaniliyor: {
      kategori: (ad, n) => `The category “${ad}” has ${cogul(n, "ingredient", "ingredients")}; make it inactive instead of deleting it`,
      grup: (ad, n) => `The group “${ad}” has ${cogul(n, "ingredient", "ingredients")}; make it inactive instead of deleting it`,
      donem: (ad) => `The group “${ad}” is in past stock periods; make it inactive instead of deleting it`,
      fatura: (ad, neler) => `The category “${ad}” is used by ${neler}; make it inactive instead of deleting it (past months stay as they are)`,
    },
    kullanan: {
      fatura: (n) => cogul(n, "invoice", "invoices"),
      harcama: "a linked Monthly spending category",
      kural: (n) => cogul(n, "Paraşüt rule", "Paraşüt rules"),
    },
    pasifOlmaz: (ad, neden) => `“${ad}” can’t be made inactive. ${neden}`,
    pasifOlmazFatura: (ad) => `“${ad}” can’t be made inactive: new invoices are saved here`,
    silinemez: (ad, neden, pasifOlur) => `“${ad}” can’t be deleted. ${neden}${pasifOlur ? "; make it inactive if you don’t use it" : ""}`,
    silinemezFatura: (ad, pasifOlur) => `“${ad}” is a built-in category and can’t be deleted${pasifOlur ? "; make it inactive if you don’t use it" : ""}`,
    yerSecin: "Choose the category’s place in Income & expenses",
    giderSayiliyor: (ad, gider) => `Old invoices saved under the name “${ad}” count as expenses; choose “${gider}” as its place`,
  },
});
hatalariKaydet(ayarListesiMetin);
