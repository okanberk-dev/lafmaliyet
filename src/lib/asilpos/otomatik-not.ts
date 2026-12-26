import type { Dil } from "@/lib/dil";

import { acilisDuzeltmesiDilinde, DUZELTME_KALIBI, type MetinYeri } from "./acilis-duzeltmesi";
import { ESKI_URUN_ADI, OTOMATIK_YAZAR } from "./eski-adlar";
import { gunSonuMetin } from "./gun-sonu-metin";
import { asilposKasaMetin } from "./kasa-metin";
import { KASA_BANKA_GUN_SONU } from "./kasa-yollari";
import { otomatikNotMetin } from "./otomatik-not-metin";

/*
 * AsilPOS'un otomatik raporunun notu okuyanın dilinde (docs/DIL.md › Saklanan metin). Not kayda Türkçe yazılır
 * (src/lib/asilpos/gun-sonu.ts autoNote); yalnız sistemin sabit cümleleri çevrilir, kasada yazılan neden ve kapanış notu
 * olduğu gibi kalır; kasanın açılış düzeltmesi hazır cümledir, o da çevrilir (acilis-duzeltmesi.ts); sondaki "Eksik: …" bölümü de (yöneticinin gördüğü tam metin) okuyanın dilindedir. Elle yazılmış not
 * (otomatik cümleyle başlamayan) değişmez. Test: tests/dil-otomatik-not.test.ts.
 */

const kacir = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Kasa yolunun son adımı (" › Gün sonu (banka)"): 2 Aralık 2026'dan önce yazılmış notlarda yok */
const BANKA_ADIMI = kacir(KASA_BANKA_GUN_SONU.slice(KASA_BANKA_GUN_SONU.lastIndexOf(" › ")));
/** Ürünün eski adıyla yazılmış notlar da tanınır (src/lib/asilpos/kor-kasa.ts ile aynı kural) */
const kalip = (s: string) => kacir(s).replaceAll("AsilPOS", `(?:AsilPOS|${kacir(ESKI_URUN_ADI)})`).replaceAll(BANKA_ADIMI, `(?:${BANKA_ADIMI})?`);

/** Saklanan metinde Türkçe yazılmış tutar İngilizce ayraçlarla: "1.250,50 ₺" → "1,250.50 ₺" */
export const tutarEN = (s: string) => s.replace(/\d[\d.,]*/g, (n) => n.replace(/[.,]/g, (c) => (c === "." ? "," : ".")));

const TR = otomatikNotMetin.tr;
const TR_KASA = asilposKasaMetin.tr;
const YAZILDI = new RegExp(`^${kalip(TR.yazildi)}`);
const DEVIRDEN = new RegExp(`^${kalip(TR.acilisDevirden("\u0001", true)).replace("\u0001 az", "([^;]+?) (az|fazla)")}`);
const BEKLENENDEN = new RegExp(`^${kalip(TR.acilisBeklenenden("\u0001", true, "\u0002")).replace("\u0001 az", "([^;]+?) (az|fazla)").replace("\u0002", "([^)]+?)")}(${kacir(TR.acilisNedeni)})?`);
const MOBIL = new RegExp(kalip(TR_KASA.prefill.mobilParaYazilmadiAsilpos("\u0001", "\u0002")).replace("\u0001", "([^)]+?)").replace("\u0002", "([^)]+?)"));

const DUZELTME = new RegExp(`(${kalip(TR.duzeltme)} )(${DUZELTME_KALIBI})(?=\\.(?:\\s|$))`);

/** Raporu gönderen AsilPOS'un kendisi mi (ürünün eski adıyla yazılmış kayıtlar da); kişi adı ya da boşsa hayır */
export const sistemYazari = (ad: string | null | undefined): boolean => ad === TR.yazar || ad === OTOMATIK_YAZAR;

/**
 * Raporu gönderenin ya da sayanın adı okuyanın dilinde: yalnız sistemin kendi adı ("AsilPOS (otomatik)") çevrilir, kişi adı
 * yazıldığı gibi kalır
 */
export function yazarDilinde(ad: string, dil: Dil): string {
  return dil !== "tr" && sistemYazari(ad) ? otomatikNotMetin(dil).yazar : ad;
}

const TR_GUN_SONU = gunSonuMetin.tr;
const EKSIK = kacir(TR_GUN_SONU.not.eksik("\u0001")).split("\u0001")[0];
/** Bölümün başı: notun başında ya da bir cümleden sonra (kapanış notunda geçen "Eksik:" bilinen boşlukla sürmez, çevrilmez) */
const EKSIK_BASI = new RegExp(`(^|\\s)${EKSIK}`, "g");
/** Uzun cümle önce: Beko'nun Z no cümlesi kısa cümleyle başlar */
const BOSLUKLAR = (Object.keys(TR_GUN_SONU.bosluk) as (keyof typeof TR_GUN_SONU.bosluk)[])
  .sort((a, b) => TR_GUN_SONU.bosluk[b].length - TR_GUN_SONU.bosluk[a].length)
  .map((k) => [k, new RegExp(`^${kalip(TR_GUN_SONU.bosluk[k])}`)] as const);
const ALINAMADI = new RegExp(`^${kalip(TR_GUN_SONU.bankaAlinamadi(null, "\u0001")).replace(" \\(\u0001\\)", "(?: \\(([\\s\\S]*?)\\))?")}`);
const HATA_KODU = /^hata ([^\s:]+)(?:: ([\s\S]*))?$/;

/** Notun sonundaki eksik bölümü ("Eksik: boşluk · boşluk."): yalnız sistemin bildiği boşluklar; cihazın iletisi yazıldığı gibi */
function eksiklerDilinde(not: string, dil: Dil): string {
  const m = gunSonuMetin(dil);
  for (const bas of not.matchAll(EKSIK_BASI)) {
    let kalan = not.slice(bas.index + bas[0].length);
    const eksikler: string[] = [];
    for (;;) {
      const sabit = BOSLUKLAR.find(([, re]) => re.test(kalan));
      const banka = sabit ? null : ALINAMADI.exec(kalan);
      if (sabit) {
        eksikler.push(m.bosluk[sabit[0]]);
        kalan = kalan.replace(sabit[1], "");
      } else if (banka) {
        const kod = HATA_KODU.exec(banka[1] ?? "");
        eksikler.push(m.bankaAlinamadi(kod?.[1] ?? null, kod ? (kod[2] ?? null) : (banka[1] ?? null)));
        kalan = kalan.slice(banka[0].length);
      } else break;
      if (!kalan.startsWith(" · ")) break;
      kalan = kalan.slice(3);
    }
    if (eksikler.length && kalan.startsWith(".")) return not.slice(0, bas.index) + bas[1] + m.not.eksik(eksikler.join(" · ")) + kalan.slice(1);
  }
  return not;
}

/** `yer: "gonderi"` WhatsApp ve e-posta içindir: orada kasanın düzeltme cümlesi geldiği gibi kalır */
export function otomatikNotDilinde(not: string, dil: Dil, yer: MetinYeri = "ekran"): string {
  if (dil === "tr" || !YAZILDI.test(not)) return not;
  const m = otomatikNotMetin(dil);
  const kasa = asilposKasaMetin(dil);
  let kalan = not.replace(YAZILDI, "").trimStart();
  const bas = [m.yazildi];
  kalan = kalan
    .replace(DEVIRDEN, (_, tutar: string, yon: string) => {
      bas.push(m.acilisDevirden(tutarEN(tutar), yon === "az"));
      return "";
    })
    .trimStart()
    .replace(BEKLENENDEN, (_, tutar: string, yon: string, beklenen: string, neden?: string) => m.acilisBeklenenden(tutarEN(tutar), yon === "az", tutarEN(beklenen)) + (neden ? m.acilisNedeni : ""));
  if (yer === "ekran") kalan = kalan.replace(DUZELTME, (_, etiket: string, cumle: string) => etiket + acilisDuzeltmesiDilinde(cumle, dil));
  // Etiketler ve cümleler birer kez: kişinin yazdığı metnin içinde geçen aynı söz ikinci kez çevrilmez
  for (const k of ["neden", "acilisNotu", "duzeltme", "kapanisNotu"] as const) kalan = kalan.replace(new RegExp(kalip(TR[k])), () => m[k]);
  kalan = kalan
    .replace(new RegExp(kalip(TR_KASA.iadeler.asilposOncekiGunIadeleri)), () => kasa.iadeler.asilposOncekiGunIadeleri)
    .replace(MOBIL, (_, toplam: string, diger: string) => kasa.prefill.mobilParaYazilmadiAsilpos(tutarEN(toplam), tutarEN(diger)));
  return [...bas, eksiklerDilinde(kalan, dil)].filter(Boolean).join(" ");
}
