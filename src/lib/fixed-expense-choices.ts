/**
 * Sabit giderin kalem kartında seçilen iki alanı (DP7, 18 Aralık 2026; göç 0143): Genel bakış'ın "Para nereye gitti?" grubu
 * (`fixed_expenses.panel_group`) ve kalemin kira stopajının kendisi olup olmadığı (`fixed_expenses.rent_stopaj_item`;
 * resmi kiradan hesaplanan stopajla çift sayım uyarısı, engine.ts pnlMonth). Boş = seçilmedi: değer kalemin adından (grupta
 * bölümünden de) bulunur, DP7'den önceki tek kural. Göç 0143 iki sütunu boş ekler, doldurmaz: göçten önceki kalemler addan
 * bulunmaya devam eder, rakamlar ve uyarılar aynı kalır. Kart (Giderler › sabit gider penceresi) yeni kalemde ve seçimi
 * olmayan kalemde addan bulunanı önerir, kaydedince gösterdiğini saklar; saklanan seçim ad değişince değişmez. Saf modül
 * (istemci de kullanır); tests/sabit-gider-secimleri.test.ts
 */

import type { FixedSection } from "./calc/types";
import { PANEL_FIXED_GROUPS, PANEL_GROUP_KEYWORDS, type PanelFixedGroup } from "./constants";

/** Türkçe küçük harf, ı→i, aksansız: anahtar kelime aramak için */
function foldKey(s: string): string {
  return s.toLocaleLowerCase("tr-TR").replace(/ı/g, "i").normalize("NFKD").replace(/[̀-ͯ]/g, "");
}

/**
 * "Para nereye gitti?" grubunun addan önerisi: reklam kelimeleri → Reklam; kira bölümünde adı "kira" olan → Kira (ortak
 * gider / aidat Diğer); personel bölümünde muhasebe / müşavir dışındakiler → Personel; geri kalan → Diğer
 */
export function panelGroupGuess(name: string, section: FixedSection): PanelFixedGroup {
  const n = foldKey(name);
  if (PANEL_GROUP_KEYWORDS.reklam.test(n)) return "reklam";
  if (section === "kira") return PANEL_GROUP_KEYWORDS.kira.test(n) && !PANEL_GROUP_KEYWORDS.notKira.test(n) ? "kira" : "diger";
  if (section === "personel") return PANEL_GROUP_KEYWORDS.notPersonel.test(n) ? "diger" : "personel";
  return "diger";
}

/** Sabit gider kaleminin "Para nereye gitti?" grubu (Kira / Personel / Reklam / Diğer): kartta seçilen; seçilmemişse addan */
export function panelGroupOf(fe: { name: string; section: FixedSection; panelGroup?: PanelFixedGroup | null }): PanelFixedGroup {
  return fe.panelGroup ?? panelGroupGuess(fe.name, fe.section);
}

/** Kalemin kira stopajı olduğunun addan önerisi: adında "kira stopaj" geçer ("Kira stopajı", "KİRA STOPAJ FARKI") */
export function rentStopajItemGuess(name: string): boolean {
  return /kira\s*stopaj/.test(name.toLocaleLowerCase("tr-TR"));
}

/**
 * Kalem kira stopajının kendisi mi (resmi kiradan hesaplanan stopaj da sayılıyorsa Gelir-gider ve Genel bakış uyarır; tutar
 * değişmez): kartta seçilen; seçilmemişse addan
 */
export function isRentStopajItem(f: { name: string; rentStopajItem?: boolean | null }): boolean {
  return f.rentStopajItem ?? rentStopajItemGuess(f.name);
}

/** Kartın seçimleri: kayıtlı ya da kartta değiştirilmiş değer; null = seçilmedi */
export interface FixedChoices {
  panelGroup: PanelFixedGroup | null;
  rentStopajItem: boolean | null;
}

/**
 * Kartın gösterdiği değerler: seçim varsa o, yoksa o anki addan (ve bölümden) öneri; öneri ad ve bölüm değiştikçe yenilenir.
 * `groupSuggested` / `stopajSuggested`: değer addan önerildi (kalemde seçim yok, kartta değiştirilmedi)
 */
export function shownFixedChoices(c: FixedChoices & { name: string; section: FixedSection }) {
  return {
    panelGroup: c.panelGroup ?? panelGroupGuess(c.name, c.section),
    groupSuggested: c.panelGroup === null,
    rentStopajItem: c.rentStopajItem ?? rentStopajItemGuess(c.name),
    stopajSuggested: c.rentStopajItem === null,
  };
}

/**
 * Kartta "Kira stopajı kalemi" sorulur mu: yalnız Türkiye'de (stopaj Türkiye'nin vergisi), resmi kirası yazılmamış kira
 * kaleminde ya da kalem kira stopajı sayılıyorsa (addan ya da seçimle; kaldırılabilsin). Sorulmayan alan gönderilmez, kayıt
 * değişmez
 */
export function rentStopajAsked(i: { yabanci: boolean; section: FixedSection; officialRent: boolean; rentStopajItem: boolean }): boolean {
  return !i.yabanci && ((i.section === "kira" && !i.officialRent) || i.rentStopajItem);
}

/** Grubun kısa adı (işlem geçmişi): "Reklam", "Diğer sabit giderler" */
const groupLabel = (g: PanelFixedGroup) => (PANEL_FIXED_GROUPS.find((x) => x.key === g)?.label ?? g).split(" (")[0];

type ChoiceItem = { name: string; section: FixedSection; panelGroup?: PanelFixedGroup | null; rentStopajItem?: boolean | null };

/**
 * İşlem geçmişinin notu: kalemin grubu ya da kira stopajı işareti (addan bulunan dahil) değiştiyse " · Genel bakış grubu:
 * Reklam", " · kira stopajı kalemi" / " · kira stopajı kalemi değil"; değişmediyse boş. `before` null: yeni kalem, addan
 * öneriden ayrıldıysa yazılır
 */
export function fixedChoicesLog(before: ChoiceItem | null, after: ChoiceItem): string {
  const from = before ?? { name: after.name, section: after.section };
  const g = panelGroupOf(after);
  const r = isRentStopajItem(after);
  return `${panelGroupOf(from) !== g ? ` · Genel bakış grubu: ${groupLabel(g)}` : ""}${isRentStopajItem(from) !== r ? (r ? " · kira stopajı kalemi" : " · kira stopajı kalemi değil") : ""}`;
}
