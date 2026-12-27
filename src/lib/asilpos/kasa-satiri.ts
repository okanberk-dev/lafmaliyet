/*
 * AsilPOS Merkez'in kasa satırındaki Türkçe sözler okuyanın dilinde (Yönetim konsolu; sözler: kasa-satiri-metin.ts).
 * Türkçede geldiği gibi yazılır. İngilizcede cümle kalıbından tanınır; kasanın sonradan eklediği, tanınmayan cümlenin
 * yerine genel bir cümle durur: ekrana Türkçe söz çıkmaz
 */

import type { Dil } from "@/lib/dil";
import { geriOku, kalipCevir } from "@/lib/dil/geri-oku";
import { MONTH_NAMES } from "@/lib/takvim";

import { kasaSatiriMetin } from "./kasa-satiri-metin";
import { dayMonthYearTR } from "./switch";

const TR = kasaSatiriMetin.tr;
const EN = kasaSatiriMetin.en;

/** Lisans iletisindeki "12 Aralık 2026" İngilizcede; başka biçimdeyse null */
function gunEN(metin: string): string | null {
  const m = /^(\d{1,2})\s(\p{L}+)\s(\d{4})$/u.exec(metin);
  const ay = MONTH_NAMES.indexOf(m?.[2] ?? "") + 1; // dil-sabit: Merkez'in yazdığı Türkçe ay adı okunur
  return m && ay ? dayMonthYearTR(`${m[3]}-${String(ay).padStart(2, "0")}-${m[1].padStart(2, "0")}`, "en") : null;
}

/** Lisansın kasadaki ve Merkez'deki iletisi; İngilizcede tanınmayan ileti null (ekran genel sözünü yazar) */
export function lisansIletisi(metin: string, dil: Dil): string | null {
  if (dil === "tr") return metin;
  const [tr, en] = [TR.lisans, EN.lisans];
  if (metin === tr.etkin) return en.etkin;
  const bitiyor = geriOku(tr.bitiyor, metin);
  const etkin = geriOku(tr.etkinTarih, metin);
  const tarih = bitiyor || etkin ? gunEN((bitiyor ?? etkin)![0]) : null;
  if (tarih) return bitiyor ? en.bitiyor(tarih, bitiyor[1]) : en.etkinTarih(tarih);
  const deneme = kalipCevir(tr.deneme, en.deneme, metin);
  if (deneme) return deneme;
  for (const n of ["sure", "pasif", "deneme"] as const) {
    if (!metin.startsWith(`${tr.neden[n]}:`)) continue;
    const uyari = geriOku(tr.uyari, metin);
    if (uyari) return en.uyari(en.neden[n], uyari[1]);
    if (metin === tr.cevrimdisi(tr.neden[n])) return en.cevrimdisi(en.neden[n]);
    if (metin === tr.kapali(tr.neden[n])) return en.kapali(en.neden[n]);
  }
  return null;
}

/** Kasadaki güncellemenin durumu (Merkez'in `guncelleme.etiket`i) */
export function guncellemeEtiketi(metin: string, dil: Dil): string {
  if (dil === "tr") return metin;
  const n = (Object.keys(TR.guncelleme) as (keyof typeof TR.guncelleme)[]).find((x) => TR.guncelleme[x] === metin);
  return EN.guncelleme[n ?? "bilinmiyor"];
}

/** Son sürümün bu dükkâna neden gönderilmediği (Merkez'in `kipEngeli`si; Genel durum, Lisans ve güncelleme, Kasaları güncelle) */
export function kipEngeliMetni(metin: string, dil: Dil): string {
  if (dil === "tr") return metin;
  return kalipCevir(TR.engel.panelMenu, EN.engel.panelMenu, metin) ?? kalipCevir(TR.engel.profil, EN.engel.profil, metin) ?? kalipCevir(TR.engel.kip, EN.engel.kip, metin) ?? EN.engel.genel;
}

/** Sürümü sabitleyen: panelden sabitlendiyse panelin adı (kasa ucu Türkçe yazar), kişiyse adı yazıldığı gibi */
export const sabitleyenAdi = (kim: string, dil: Dil): string => (kim === TR.panel ? kasaSatiriMetin(dil).panel : kim);
