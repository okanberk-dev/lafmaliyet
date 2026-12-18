// Ayarlar · telefonda kapalı bölümlerin başlık altındaki tek satırlık özeti (saf; istemci ve testler kullanır).
// Bölümü açmadan şu anki (kayıtlı) değerler okunur: "KDV %10 / hizmet %20 · POS %2,5 · Kartlı %85,6 · Hedef %30 · Fire %5".

import type { Settings } from "@/lib/calc/types";
import { num, tl } from "@/lib/format";

import { MEASURE_FIELDS, PERSONNEL_FIELDS, RATE_FIELDS, shown, type FieldDef, type NumericKey } from "./fields";

const field = (key: NumericKey): FieldDef => [...RATE_FIELDS, ...MEASURE_FIELDS, ...PERSONNEL_FIELDS].find((f) => f.key === key)!;
/** Bölünmez boşluk: dar ekranda "püre 30" bir satırda, "ml" alt satırda kalmasın */
const NBSP = "\u00a0";
const value = (s: Settings, key: NumericKey) => shown(Number(s[key]), field(key));

/** Oranlar: altı oranın kısa adlarıyla kayıtlı değerleri */
export function ratesSummary(s: Settings): string {
  return [
    `KDV ${value(s, "kdv")} / hizmet ${value(s, "kdvHizmet")}`,
    `POS ${value(s, "komisyon")}`,
    `Kartlı ${value(s, "kartOrani")}`,
    `Hedef ${value(s, "hedefMaliyet")}`,
    `Fire ${value(s, "fire")}`,
  ].join(" · ");
}

/** Reçete ölçüleri: en çok bakılan ölçüler (shot, şurup ve püre pompası); ölçülmemiş (varsayım) değer sayısı. Açık gün şube başına (Şube ayarları) */
export function measuresSummary(s: Settings): string {
  const assumptions = MEASURE_FIELDS.filter((f) => f.assumption).length;
  return [
    `Shot ${value(s, "shotTek")} / ${value(s, "shotCift")} gr`,
    `Pompa${NBSP}${value(s, "pompa")}${NBSP}ml · püre${NBSP}${value(s, "pompaPure")}${NBSP}ml`,
    ...(assumptions ? [`${num(assumptions)} varsayım`] : []),
  ].join(" · ");
}

/** Personel yemek kartı: "330 ₺ × 26 gün = 8.580 ₺ / kişi" */
export function mealCardSummary(s: Settings): string {
  return `${tl(Number(s.mealCardDaily))} × ${num(Number(s.mealCardDays))} gün = ${tl(Number(s.mealCardDaily) * Number(s.mealCardDays))} / kişi`;
}

/** Kategoriler: kaç kategori, kaç ürün */
export function categoriesSummary(categories: { count: number }[]): string {
  if (!categories.length) return "Kategori yok";
  const products = categories.reduce((n, c) => n + c.count, 0);
  return `${num(categories.length)} kategori · ${num(products)} ürün`;
}

/** Düzenlenen liste (fatura ve hammadde kategorileri, sayım grupları): kaç aktif, kaç pasif satır; `noun`: "kategori", "grup" */
export function listSummary(items: readonly { active: boolean }[], noun: string): string {
  const passive = items.filter((c) => !c.active).length;
  return `${num(items.length - passive)} ${noun}${passive ? ` · ${num(passive)} pasif` : ""}`;
}

/** İşlem geçmişi: son işlemin günü, saati ve kişisi */
export function logSummary(entries: { dayLabel: string; time: string; userName: string | null }[]): string {
  const last = entries[0];
  if (!last) return "Henüz işlem yok";
  return `Son işlem: ${last.dayLabel} ${last.time} · ${last.userName ?? "Sistem"}`;
}

/** Dolar tutarı: "1,24 $" (Anthropic dolar üzerinden faturalar) */
export function usdText(v: number): string {
  // Fatura okuması (Haiku) bir kuruşun altında kalır: "0,00 $" hiç okunmamış gibi görünmesin
  if (v > 0 && v < 0.005) return "0,01 $'dan az";
  return `${num(v, 2, 2)} $`;
}

/** Fotoğraftan okuma: "Açık · bu ay 12 okuma · 0,36 $" / "Kapalı" / "Bu ortamda kurulu değil" */
export function photoReadingSummary(o: { configured: boolean; enabled: boolean; monthCalls: number; monthUsd: number }): string {
  if (!o.configured) return "Bu ortamda kurulu değil";
  if (!o.enabled) return "Kapalı";
  return `Açık · bu ay ${num(o.monthCalls)} okuma · ${usdText(o.monthUsd)}`;
}
