import type { Dil } from "@/lib/dil";

import { ESKI_URUN_ADI, OTOMATIK_YAZAR } from "./eski-adlar";
import { asilposKasaMetin } from "./kasa-metin";
import { otomatikNotMetin } from "./otomatik-not-metin";

/*
 * AsilPOS'un otomatik raporunun notu okuyanın dilinde (docs/DIL.md › Saklanan metin). Not kayda Türkçe yazılır
 * (src/lib/asilpos/gun-sonu.ts autoNote); yalnız sistemin sabit cümleleri çevrilir, kasada yazılan neden ve kapanış notu
 * olduğu gibi kalır. Elle yazılmış not (otomatik cümleyle başlamayan) değişmez. Test: tests/dil-otomatik-not.test.ts.
 */

const kacir = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Ürünün eski adıyla yazılmış notlar da tanınır (src/lib/asilpos/kor-kasa.ts ile aynı kural) */
const kalip = (s: string) => kacir(s).replaceAll("AsilPOS", `(?:AsilPOS|${kacir(ESKI_URUN_ADI)})`);

/** Saklanan metinde Türkçe yazılmış tutar İngilizce ayraçlarla: "1.250,50 ₺" → "1,250.50 ₺" */
export const tutarEN = (s: string) => s.replace(/\d[\d.,]*/g, (n) => n.replace(/[.,]/g, (c) => (c === "." ? "," : ".")));

const TR = otomatikNotMetin.tr;
const TR_KASA = asilposKasaMetin.tr;
const YAZILDI = new RegExp(`^${kalip(TR.yazildi)}`);
const DEVIRDEN = new RegExp(`^${kalip(TR.acilisDevirden("\u0001", true)).replace("\u0001 az", "([^;]+?) (az|fazla)")}`);
const BEKLENENDEN = new RegExp(`^${kalip(TR.acilisBeklenenden("\u0001", true, "\u0002")).replace("\u0001 az", "([^;]+?) (az|fazla)").replace("\u0002", "([^)]+?)")}(${kacir(TR.acilisNedeni)})?`);
const MOBIL = new RegExp(kalip(TR_KASA.prefill.mobilParaYazilmadiAsilpos("\u0001", "\u0002")).replace("\u0001", "([^)]+?)").replace("\u0002", "([^)]+?)"));

/** Raporu gönderen AsilPOS'un kendisi mi (ürünün eski adıyla yazılmış kayıtlar da); kişi adı ya da boşsa hayır */
export const sistemYazari = (ad: string | null | undefined): boolean => ad === TR.yazar || ad === OTOMATIK_YAZAR;

/**
 * Raporu gönderenin ya da sayanın adı okuyanın dilinde: yalnız sistemin kendi adı ("AsilPOS (otomatik)") çevrilir, kişi adı
 * yazıldığı gibi kalır
 */
export function yazarDilinde(ad: string, dil: Dil): string {
  return dil !== "tr" && sistemYazari(ad) ? otomatikNotMetin(dil).yazar : ad;
}

export function otomatikNotDilinde(not: string, dil: Dil): string {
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
  // Etiketler ve cümleler birer kez: kişinin yazdığı metnin içinde geçen aynı söz ikinci kez çevrilmez
  for (const k of ["neden", "acilisNotu", "duzeltme", "kapanisNotu"] as const) kalan = kalan.replace(new RegExp(kalip(TR[k])), () => m[k]);
  kalan = kalan
    .replace(new RegExp(kalip(TR_KASA.iadeler.asilposOncekiGunIadeleri)), () => kasa.iadeler.asilposOncekiGunIadeleri)
    .replace(MOBIL, (_, toplam: string, diger: string) => kasa.prefill.mobilParaYazilmadiAsilpos(tutarEN(toplam), tutarEN(diger)));
  return [...bas, kalan].filter(Boolean).join(" ");
}
