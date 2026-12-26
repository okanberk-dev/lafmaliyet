/**
 * Site bağlantısının hata cümlelerinin İngilizcesi (docs/DIL.md › Hata iletileri). Cümleleri kuran işlevler Türkçedir
 * (src/lib/site-menu/push.ts, schema.ts, src/lib/site-orders/schema.ts, src/server/site-sales/sync.ts, site-orders/sync.ts)
 * ve kayıtta (`lastError`) Türkçesi durur; okuyanın diline burada, gösterilirken çevrilir. Türkçe yarı o işlevlerin
 * çıktısıyla aynıdır; ayrılırsa tests/dil-site-hatasi.test.ts kırmızı olur.
 */

import { cozHata } from "@/lib/dil/hata";
import type { Dil } from "@/lib/dil";
import { katalog } from "@/lib/dil/katalog";

export const siteHataMetin = katalog("site hatası", {
  tr: {
    // Okuma (menü, sipariş, satış)
    kurulmamis: "Site bağlantısı kurulmamış (KARAOKE_SYNC_SECRET)",
    sekizSaniye: "Site 8 saniyede yanıt vermedi",
    ulasilamadi: "Siteye ulaşılamadı",
    imza: "Site isteği reddetti (imza): iki projedeki KARAOKE_SYNC_SECRET aynı mı, sunucu saatleri doğru mu?",
    veritabani: "Sitede KARAOKE_SYNC_SECRET tanımlı değil ya da sitenin veritabanı okunamadı",
    menuUcuYok: "Sitede panel menü ucu yok (laffogato.net güncel değil)",
    satisUcuYok: "Sitede panel satış ucu yok (laffogato.net güncel değil)",
    siparisUcuYok: "Sitede panel sipariş ucu yok (laffogato.net güncel değil)",
    gecersizDonem: "Site dönemi kabul etmedi (geçersiz dönem)",
    cokSiparis: "Dönemde çok sipariş var; site ay ay değil gün gün sorulmalı",
    yanitVermedi: (durum: string) => `Site yanıt vermedi (HTTP ${durum})`,
    satisYanitiOkunamadi: "Sitenin satış yanıtı okunamadı",
    satisSurumYok: "Sitenin satış yanıtı okunamadı (sürüm yok)",
    satisSurumu: (surum: string) => `Sitenin satış yanıtı tanınmayan sürümde (${surum}); panel güncel değil`,
    satisYeriOkunamadi: (yer: string) => `Sitenin satış yanıtı okunamadı (${yer})`,
    satisSubesiz: "Site şubeye göre satış vermedi (laffogato.net güncel değil)",
    satisBaskaDonem: (gelenBas: string, gelenSon: string, bas: string, son: string) => `Site başka bir dönemin satışını gönderdi (${gelenBas} – ${gelenSon}; sorulan ${bas} – ${son})`,
    siparisYanitiOkunamadi: "Sitenin sipariş yanıtı okunamadı",
    siparisSurumYok: "Sitenin sipariş yanıtı okunamadı (sürüm yok)",
    siparisSurumu: (surum: string) => `Sitenin sipariş listesi tanınmayan sürümde (${surum}); panel güncel değil`,
    siparisListesiOkunamadi: (yer: string) => `Sitenin sipariş listesi okunamadı (${yer})`,
    menuYanitiOkunamadi: "Sitenin menü yanıtı okunamadı",
    menuSurumYok: "Sitenin menü yanıtı okunamadı (sürüm yok)",
    menuSurumu: (surum: string) => `Sitenin menü listesi tanınmayan sürümde (${surum}); panel güncel değil`,
    menuListesiOkunamadi: (yer: string) => `Sitenin menü listesi okunamadı (${yer})`,
    menudeIkiKez: (kimlik: string) => `Sitenin menü listesinde ${kimlik} iki kez geçiyor`,
    bicim: "biçim",
    bilinmeyen: "Bilinmeyen hata",
    // Yazım (fiyat, menü durumu): `sonuc` panelde ne olmadığı
    fiyatDegismedi: "fiyat değişmedi",
    degisikliklerKaydedilmedi: "değişiklikler kaydedilmedi",
    listesiz:
      "Bu ürün ana şubenin (web) menüsünde değil, yalnız öbür şubenin müşteri menüsünde: satışta / tükendi o şubenin kasasından değişir. Müşteri menüsünden çıkarmak için Satıldığı şubeler kartını kullanın; değişiklikler kaydedilmedi.",
    kopuk: "Bu ürünün site bağlantısı kopuk: kalemin sitede L fiyatı yok. Önce bağlantıyı kaldır ya da ürünü kalemin M (tek) fiyatına bağla.",
    kapaliYazim: (sonuc: string) =>
      `Site bağlantısı kurulmamış (KARAOKE_SYNC_SECRET); siteye bağlı ürünün fiyatı ve menü durumu değiştirilemez, ${sonuc}. Bağlantıyı kaldır ya da anahtarı ekle.`,
    agYazim: (sonuc: string) => `Siteye ulaşılamadı; ${sonuc}. Tekrar dene.`,
    gecYazim: (sonuc: string) => `Siteye ulaşılamadı; değişiklik sitede yapılmış olabilir, panelde ${sonuc}. Site menüsünde kontrol et; panel siteyi hemen yeniden okuyor.`,
    kalemYok: "Bu ürünün bağlı olduğu kalem sitede yok; bağlantıyı kaldır ya da yeniden bağla.",
    tekBoy: (sonuc: string) => `Bu ürünün site bağlantısı kopuk: kalemin sitede L fiyatı yok; ${sonuc}. Bağlantıyı kaldır ya da ürünü kalemin M (tek) fiyatına bağla.`,
    kabulEtmedi: (alan: string, sonuc: string) => `Site değeri kabul etmedi (${alan}); ${sonuc}.`,
    imzaYazim: (sonuc: string) => `Site isteği reddetti (imza: iki projedeki KARAOKE_SYNC_SECRET aynı mı, sunucu saatleri doğru mu?); ${sonuc}.`,
    buyukIstek: (sonuc: string) => `Site isteği çok büyük buldu; ${sonuc}.`,
    kapaliUc: (sonuc: string) => `Sitede bağlantı kapalı ya da veritabanı okunamadı; ${sonuc}. Tekrar dene.`,
    httpYazim: (durum: string, sonuc: string) => `Siteye ulaşılamadı (HTTP ${durum}); ${sonuc}. Tekrar dene.`,
    sitedenRed: (sitenin: string, sonuc: string) => `Site kabul etmedi: ${sitenin}; ${sonuc}.`,
    alanM: "M fiyatı 0'dan büyük, kuruşu tam ve sitenin üst sınırının altında olmalı",
    alanL: "L fiyatı kuruşu tam ve sitenin üst sınırının altında olmalı",
    alanDurum: "menü durumu",
    alanKullanici: "kullanıcı adı",
    alanKimlik: "kalem kimliği",
    alanBos: "gönderilecek değişiklik yok",
    alanGovde: "istek gövdesi",
    alanBeklenen: "beklenen değer",
    alanGecersiz: "geçersiz alan",
    // Durum sitede bu arada değişmiş (409)
    degistiFiyatli: (fiyat: string, sonuc: string, sonra: string) => `Bu ürün sitede bu arada değişti (sitede şimdi ${fiyat}); ${sonuc}. ${sonra}`,
    degisti: (sonuc: string, sonra: string) => `Bu ürün sitede bu arada değişti; ${sonuc}. ${sonra}`,
    sitedeListesiz: (sonuc: string, sonra: string) =>
      `Bu ürün sitede ana şubenin (web) menüsünde değil, yalnız öbür şubenin müşteri menüsünde (sitede bu arada değişti); ${sonuc}. ${sonra} Satışta / tükendi o şubenin kasasından değişir; müşteri menüsü Satıldığı şubeler kartından.`,
    sitedeArsivde: (sonuc: string, sonra: string) =>
      `Bu ürün sitede menüden kaldırılmış (Kaldırılanlar'da); ${sonuc}. ${sonra} Yeniden satmak için önce laffogato.net'in panelinde Menü › Kaldırılanlar › Menüye geri koy.`,
    sitedeKapali: (sonuc: string, sonra: string) => `Bu ürün sitede menüden kaldırılmış (sitede bu arada değişti); ${sonuc}. ${sonra}`,
    degerYuklendi: "Sitenin güncel değeri panele yüklendi: bakıp yeniden dene.",
    degerOkunuyor: "Panel siteyi yeniden okuyor: birazdan bakıp yeniden dene.",
    durumYuklendi: "Sitenin güncel durumu panele yüklendi: sayfayı yenileyip bakın.",
    durumOkunuyor: "Panel siteyi yeniden okuyor: birazdan sayfayı yenileyip bakın.",
    // Okuma hatası + panelde ne olmadığı ("Siteye ulaşılamadı; ürün Tükendi yapılmadı."): öteki kalıplar tutmazsa
    okumaVeSonuc: (hata: string, sonuc: string) => `${hata}; ${sonuc}.`,
  },
  en: {
    kurulmamis: "The site connection isn’t set up (KARAOKE_SYNC_SECRET)",
    sekizSaniye: "The website didn’t answer within 8 seconds",
    ulasilamadi: "The website couldn’t be reached",
    imza: "The website refused the request (signature): is KARAOKE_SYNC_SECRET the same in both projects, are the server clocks right?",
    veritabani: "KARAOKE_SYNC_SECRET isn’t set on the site, or the site’s database couldn’t be read",
    menuUcuYok: "The site has no panel menu endpoint (laffogato.net isn’t up to date)",
    satisUcuYok: "The site has no panel sales endpoint (laffogato.net isn’t up to date)",
    siparisUcuYok: "The site has no panel orders endpoint (laffogato.net isn’t up to date)",
    gecersizDonem: "The site didn’t accept the period (invalid period)",
    cokSiparis: "Too many orders in the period; ask the site day by day, not month by month",
    yanitVermedi: (durum) => `The site didn’t answer (HTTP ${durum})`,
    satisYanitiOkunamadi: "The site’s sales response couldn’t be read",
    satisSurumYok: "The site’s sales response couldn’t be read (no version)",
    satisSurumu: (surum) => `The site’s sales response is in an unknown version (${surum}); the panel isn’t up to date`,
    satisYeriOkunamadi: (yer) => `The site’s sales response couldn’t be read (${yer})`,
    satisSubesiz: "The site didn’t give the sales by branch (laffogato.net isn’t up to date)",
    satisBaskaDonem: (gelenBas, gelenSon, bas, son) => `The site sent the sales of another period (${gelenBas} – ${gelenSon}; asked for ${bas} – ${son})`,
    siparisYanitiOkunamadi: "The site’s orders response couldn’t be read",
    siparisSurumYok: "The site’s orders response couldn’t be read (no version)",
    siparisSurumu: (surum) => `The site’s order list is in an unknown version (${surum}); the panel isn’t up to date`,
    siparisListesiOkunamadi: (yer) => `The site’s order list couldn’t be read (${yer})`,
    menuYanitiOkunamadi: "The site’s menu response couldn’t be read",
    menuSurumYok: "The site’s menu response couldn’t be read (no version)",
    menuSurumu: (surum) => `The site’s menu list is in an unknown version (${surum}); the panel isn’t up to date`,
    menuListesiOkunamadi: (yer) => `The site’s menu list couldn’t be read (${yer})`,
    menudeIkiKez: (kimlik) => `The site’s menu list has the same item twice (${kimlik})`,
    bicim: "format",
    bilinmeyen: "Unknown error",
    fiyatDegismedi: "the price wasn’t changed",
    degisikliklerKaydedilmedi: "the changes weren’t saved",
    listesiz:
      "This product isn’t on the main branch’s (web) menu, only on the other branch’s customer menu: on sale / sold out is changed from that branch’s till. To take it off the customer menu use the Branches where it’s sold card; the changes weren’t saved.",
    kopuk: "This product’s site link is broken: the item has no L price on the site. First remove the link, or link the product to the item’s M (single) price.",
    kapaliYazim: (sonuc) =>
      `The site connection isn’t set up (KARAOKE_SYNC_SECRET); the price and menu status of a product linked to the site can’t be changed, ${sonuc}. Remove the link or add the key.`,
    agYazim: (sonuc) => `Couldn’t reach the site; ${sonuc}. Try again.`,
    gecYazim: (sonuc) => `Couldn’t reach the site; the change may have been made on the site, in the panel ${sonuc}. Check on the Website menu page; the panel is reading the site again now.`,
    kalemYok: "The item this product is linked to isn’t on the site; remove the link or link it again.",
    tekBoy: (sonuc) => `This product’s site link is broken: the item has no L price on the site; ${sonuc}. Remove the link, or link the product to the item’s M (single) price.`,
    kabulEtmedi: (alan, sonuc) => `The site didn’t accept the value (${alan}); ${sonuc}.`,
    imzaYazim: (sonuc) => `The site refused the request (signature: is KARAOKE_SYNC_SECRET the same in both projects, are the server clocks right?); ${sonuc}.`,
    buyukIstek: (sonuc) => `The site found the request too large; ${sonuc}.`,
    kapaliUc: (sonuc) => `The connection is off on the site, or its database couldn’t be read; ${sonuc}. Try again.`,
    httpYazim: (durum, sonuc) => `Couldn’t reach the site (HTTP ${durum}); ${sonuc}. Try again.`,
    sitedenRed: (sitenin, sonuc) => `The site didn’t accept it: ${sitenin}; ${sonuc}.`,
    alanM: "the M price must be above 0, have at most 2 decimals and be below the site’s upper limit",
    alanL: "the L price must have at most 2 decimals and be below the site’s upper limit",
    alanDurum: "menu status",
    alanKullanici: "user name",
    alanKimlik: "item ID",
    alanBos: "no change to send",
    alanGovde: "request body",
    alanBeklenen: "expected value",
    alanGecersiz: "invalid field",
    degistiFiyatli: (fiyat, sonuc, sonra) => `This product has changed on the site in the meantime (now ${fiyat} on the site); ${sonuc}. ${sonra}`,
    degisti: (sonuc, sonra) => `This product has changed on the site in the meantime; ${sonuc}. ${sonra}`,
    sitedeListesiz: (sonuc, sonra) =>
      `This product isn’t on the main branch’s (web) menu on the site, only on the other branch’s customer menu (changed on the site in the meantime); ${sonuc}. ${sonra} On sale / sold out is changed from that branch’s till; the customer menu from the Branches where it’s sold card.`,
    sitedeArsivde: (sonuc, sonra) =>
      `This product has been taken off the menu on the site (it’s among the removed items); ${sonuc}. ${sonra} To sell it again, first put it back on the menu from the removed items in laffogato.net’s own panel.`,
    sitedeKapali: (sonuc, sonra) => `This product has been taken off the menu on the site (changed on the site in the meantime); ${sonuc}. ${sonra}`,
    degerYuklendi: "The site’s current value is loaded into the panel: check it and try again.",
    degerOkunuyor: "The panel is reading the site again: check in a moment and try again.",
    durumYuklendi: "The site’s current status is loaded into the panel: refresh the page and check.",
    durumOkunuyor: "The panel is reading the site again: refresh the page in a moment and check.",
    okumaVeSonuc: (hata, sonuc) => `${hata}; ${sonuc}.`,
  },
});

type Yazi = string | ((...x: string[]) => string);
const kacis = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Türkçe cümlelerin kalıbı ve İngilizcesi: düz metin bire bir, değer taşıyan cümle yerlerinden okunur (yazılış sırasıyla) */
const DUZ = new Map<string, string>();
const KALIP: { bul: RegExp; yaz: (...x: string[]) => string }[] = [];
for (const [ad, tr] of Object.entries(siteHataMetin.tr) as [string, Yazi][]) {
  const en = (siteHataMetin.en as Record<string, Yazi>)[ad];
  if (typeof tr === "string") DUZ.set(tr, en as string);
  else {
    const yerler = Array.from({ length: tr.length }, (_, i) => `\u0001${i}\u0001`);
    // İşlev değerleri sırasıyla yazar (kabulEtmedi(alan, sonuc) → "(alan); sonuc"): i. yakalama i. değerdir
    KALIP.push({ bul: new RegExp(`^${kacis(tr(...yerler)).replace(/\u0001\d+\u0001/g, "(.+)")}$`, "s"), yaz: en as (...x: string[]) => string });
  }
}

/** "1.250,5 ₺" → "1,250.5 ₺" */
const tutar = (s: string) => (/^[\d.,]+\s₺$/.test(s) ? s.replace(/[.,]/g, (c) => (c === "." ? "," : ".")) : s);

/**
 * Site bağlantısının Türkçe hata cümlesi okuyanın dilinde. Türkçede olduğu gibi; tanınmayan cümle (sitenin kendi yazdığı
 * neden) çevrilmeden döner
 */
export function siteHatasi(metin: string, dil: Dil): string {
  if (dil !== "en") return metin;
  const duz = DUZ.get(metin) ?? cozHata(metin, dil);
  if (duz !== metin) return duz;
  for (const { bul, yaz } of KALIP) {
    const x = bul.exec(metin);
    if (x) return yaz(...x.slice(1).map((d) => tutar(siteHatasi(d, dil))));
  }
  return metin;
}

/** Satış çekmesinin saklanan hatası en çok bu kadar karakterdir: son ayın cümlesi yarım kalabilir */
const KAYIT_SINIRI = 300;

/** Çekilemeyen ayların saklanan hatası, Türkçe: "2026-12: hata · 2026-11: hata" (site-sales/sync.ts) */
export const siteSatisHataKaydi = (dusen: readonly { month: string; error: string }[]): string | null =>
  dusen.length
    ? dusen
        .map((r) => `${r.month}: ${r.error}`)
        .join(" · ")
        .slice(0, KAYIT_SINIRI)
    : null;

/** Yarım kalan cümle tek bir sabit cümlenin başıysa onun İngilizcesi; değilse "…" */
function yarimHatasi(bas: string): string {
  const tam = bas ? [...DUZ].filter(([tr]) => tr.startsWith(bas)) : [];
  return tam.length === 1 ? tam[0][1] : "…";
}

/** Satış çekmesinin saklanan hatası okuyanın dilinde: ay ay; sınırda yarım kalan son cümle de */
export function siteSatisHatasi(metin: string | null, dil: Dil): string | null {
  if (metin === null || dil !== "en") return metin;
  const parcalar = metin.split(" · ");
  return parcalar
    .map((p, i) => {
      const [, ay = "", hata] = /^(\d{4}-\d{2}: )?([\s\S]*)$/.exec(p)!;
      const kesik = metin.length >= KAYIT_SINIRI && i === parcalar.length - 1;
      // Sınır iki ayın arasına da düşebilir: ayracın kalanı cümlenin değil
      const cumle = kesik ? hata.replace(/\s*·?\s*$/, "") : hata;
      const v = siteHatasi(cumle, dil);
      return ay + (kesik && v === cumle ? yarimHatasi(cumle) : v);
    })
    .join(" · ");
}
