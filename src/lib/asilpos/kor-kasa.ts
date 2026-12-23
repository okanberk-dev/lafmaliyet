import { staffAsilposEntryClosed } from "./cash-moves";
import { ESKI_URUN_ADI } from "./eski-adlar";
import type { AsilposDay } from "./prefill";
import type { Dil } from "@/lib/dil";
import { asilposKasaMetin } from "./kasa-metin";

/**
 * Kör kasa (Marina; denetim 25 Kasım 2026, bulgu 0; docs/ASILPOS.md › Kör kasa). AsilPOS'ta kasiyer çekmeceyi kör sayar
 * (`kasa.rakam` yetkisi yok): olması gereken nakdi ve farkı görmez, fark bu panelin Kasa raporuna gelir. Panel de
 * personele göstermez: AsilPOS'un şubesinde geçiş gününden itibaren (staffAsilposEntryClosed'ın şube ve gün kuralı)
 * personelin gördüğü raporda açılış, sayılan nakit, teslim ve kasa farkı yoktur (kayıtlı rapor kartı, döküm, Bugün,
 * Son 7 gün, eski AsilPOS günü, RSC yükü). Olması gereken ve ertesi güne devir bunlardan hesaplandığı için onlar da
 * yok. Personel o günün raporunu formdan yazamaz, düzeltme öneremez. WhatsApp metnini sayımsız alır (sahibin isteği, 28
 * Kasım 2026; src/lib/cash-report.ts whatsappText `blind`): personelin dökümünün gösterdiği kadar, açılış, sayılan, teslim,
 * olması gereken, fark ve devir yerine BLIND_TEXT.breakdown; Kasa sayfası da sunucunun eylemi de (cashReportWhatsapp) bunu
 * verir. Yönetici (rakam yetkisi) her şeyi görür, metni de eskisi gibi. Teslim (patrona verilen) kasiyerin AsilPOS'a kendi
 * girdiği kasa hareketidir: "gün içinde çıkan"ın ve AsilPOS'un "harcama + teslim" bilgi satırının parçası olarak
 * personelde kalır; açılış ve sayılan olmadan olması gereken ve fark çıkmaz. Raporun ayrı teslim alanı sıfırdır. Saf:
 * tests/kor-kasa.test.ts, metin tests/whatsapp-kor.test.ts
 */

/** Personelin yükünde sıfırlanan alanlar (sayımın rakamları) */
export const BLIND_FIELDS = ["openingCash", "countedCash", "handedOver", "cashDiff"] as const;

/** Bu kasa günü personele kör mü: şubenin kendi AsilPOS günü (`asilposDay`, şubenin geçiş günüyle), okuyan personel */
export function staffBlindDay(o: { admin: boolean; asilposDay: boolean }): boolean {
  return staffAsilposEntryClosed(o);
}

/**
 * Kasa sayfasının kör kararı, okuma düşse de kapalı (inceleme, 25 Kasım 2026): `asilposDay` null ise günün AsilPOS günü
 * olup olmadığı okunamadı; kasası AsilPOS olan şubede (`till`) personele kör sayılır (geçici bir okuma hatası sayımı açmaz).
 * Yönetici ve kasası ModPOS olan şube değişmez
 */
export function staffBlindView(o: { admin: boolean; till: boolean; asilposDay: boolean | null }): boolean {
  return staffBlindDay({ admin: o.admin, asilposDay: o.asilposDay ?? o.till });
}

/** Personelin gördüğü metinler */
export const blindText = (dil: Dil = "tr") => {
  const m = asilposKasaMetin(dil);
  return {
    /** Kayıtlı raporun büyük satırı (fark yerine) */
    headline: m.korKasa.gunSonuAlindi,
    /** Altındaki satır ("AsilPOS'ta düzeltin" değil: düzeltmeyi istemek farkı ima ederdi) */
    line: m.korKasa.rakamlarAsilposGeldiKasayi,
    /** Elle girilmiş (otomatik olmayan) raporda aynı satır: rakamlar AsilPOS'tan gelmedi */
    manualLine: m.korKasa.raporElleGirildiKasayi,
    /** Raporu girilmiş AsilPOS gününde sayfanın alt başlığı ("kasadaki nakdi sayın ve buraya girin" değil) */
    description: m.korKasa.gunSonuAsilposAlinir,
    /** Dökümün kasa bölümünde açılış, sayılan ve farkın yerine */
    breakdown: m.korKasa.korSayimAcilisSayilan,
    /** Son 7 gün listesinde farkın rozeti yerine */
    badge: m.korKasa.sayimAsilpos,
  } as const;
};
export const BLIND_TEXT = blindText();

/**
 * Otomatik notun sayımı ele veren cümleleri (src/lib/asilpos/gun-sonu.ts autoNote): açılışın önceki devirden farkı ve
 * AsilPOS'un açılışta beklediği (beklenen + fark = açılış). Kapanış notu ve cihaz boşlukları kalır. Ad değişikliğinden
 * (26 Kasım 2026) önce yazılmış notlarda ürünün eski adı geçer (ESKI_URUN_ADI): ikisi de tanınır, yoksa eski
 * raporların notu personele beklenen açılışı gösterirdi
 */
const AD = `(?:AsilPOS|${ESKI_URUN_ADI})`;
const OPENING_SENTENCES = [
  new RegExp(`Açılış önceki raporun devrinden [^;]*; ${AD}'taki açılış yazıldı\\.(?:\\s|$)`, "g"),
  new RegExp(`(?:Neden \\(${AD}\\):|Açılış notu \\(${AD}\\):|Açılış ${AD}'ta beklenenden) .*?\\.(?=\\s(?:Kapanış notu \\(${AD}\\):|Eksik:)|\\s*$)\\s?`, "g"),
];

/** Raporun notu personele: otomatik notun açılış cümleleri çıkar; geriye bir şey kalmazsa null */
export function blindNote(note: string | null): string | null {
  if (note === null) return null;
  const out = OPENING_SENTENCES.reduce((t, re) => t.replace(re, ""), note).trim();
  return out || null;
}

/**
 * Raporun personele giden hâli: sayımın rakamları sıfır, `blind` işaretli (ekran farkı, sayılanı, açılışı, olması
 * gerekeni ve devri hiç çizmez; sıfırlar yalnız tür için). Notun açılış cümleleri çıkar
 */
export function blindReport<T extends { openingCash: number; countedCash: number; handedOver: number; cashDiff: number; note: string | null }>(r: T): T & { blind: true } {
  return { ...r, openingCash: 0, countedCash: 0, handedOver: 0, cashDiff: 0, note: blindNote(r.note), blind: true };
}

/**
 * AsilPOS'un gün sonunun personele giden hâli: açılış, sayılan ve teslim alanları ve kasa eşlemesinin bilgi satırları
 * (AsilPOS'un olması gerekeni) çıkar; Z, ödemeler, kart ekleri ve kasa hareketleri kalır
 */
export function blindAsilposDay(d: AsilposDay): AsilposDay {
  const values = { ...d.prefill.values };
  delete values.openingCash;
  delete values.countedCash;
  delete values.handedOver;
  return { ...d, prefill: { ...d.prefill, values, checks: [], missing: [] } };
}
