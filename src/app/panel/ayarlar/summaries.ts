// Ayarlar · telefonda kapalı bölümlerin başlık altındaki tek satırlık özeti (saf; istemci ve testler kullanır).
// Bölümü açmadan şu anki (kayıtlı) değerler okunur: "KDV %10 / hizmet %20 · POS %2,5 · Kartlı %85,6 · Hedef %30 · Fire %5".

import type { Settings } from "@/lib/calc/types";
import type { Dil } from "@/lib/dil";
import { bicim } from "@/lib/dil/bicim";

import { ayarAlaniMetin } from "./alanlar-metin";
import { MEASURE_FIELDS, PERSONNEL_FIELDS, RATE_FIELDS, shown, type FieldDef, type NumericKey } from "./fields";

const field = (key: NumericKey): FieldDef => [...RATE_FIELDS, ...MEASURE_FIELDS, ...PERSONNEL_FIELDS].find((f) => f.key === key)!;
const value = (s: Settings, key: NumericKey, dil: Dil) => shown(Number(s[key]), field(key), dil);

/** Oranlar: altı oranın kısa adlarıyla kayıtlı değerleri */
export function ratesSummary(s: Settings, dil: Dil = "tr"): string {
  const m = ayarAlaniMetin(dil).ozet;
  return [
    m.kdv(value(s, "kdv", dil), value(s, "kdvHizmet", dil)),
    m.pos(value(s, "komisyon", dil)),
    m.kartli(value(s, "kartOrani", dil)),
    m.hedef(value(s, "hedefMaliyet", dil)),
    m.fire(value(s, "fire", dil)),
  ].join(" · ");
}

/** Reçete ölçüleri: en çok bakılan ölçüler (shot, şurup ve püre pompası); ölçülmemiş (varsayım) değer sayısı. Açık gün şube başına (Şube ayarları) */
export function measuresSummary(s: Settings, dil: Dil = "tr"): string {
  const m = ayarAlaniMetin(dil).ozet;
  const assumptions = MEASURE_FIELDS.filter((f) => f.assumption).length;
  return [
    m.shot(value(s, "shotTek", dil), value(s, "shotCift", dil)),
    m.pompa(value(s, "pompa", dil), value(s, "pompaPure", dil)),
    ...(assumptions ? [m.varsayim(bicim(dil).num(assumptions))] : []),
  ].join(" · ");
}

/** Personel yemek kartı: "330 ₺ × 26 gün = 8.580 ₺ / kişi" */
export function mealCardSummary(s: Settings, dil: Dil = "tr"): string {
  const { num, tl } = bicim(dil);
  return ayarAlaniMetin(dil).ozet.yemekKarti(tl(Number(s.mealCardDaily)), num(Number(s.mealCardDays)), tl(Number(s.mealCardDaily) * Number(s.mealCardDays)));
}

/** Kategoriler: kaç kategori, kaç ürün */
export function categoriesSummary(categories: { count: number }[], dil: Dil = "tr"): string {
  const m = ayarAlaniMetin(dil).ozet;
  if (!categories.length) return m.kategoriYok;
  const { num } = bicim(dil);
  return m.kategoriler(num(categories.length), num(categories.reduce((n, c) => n + c.count, 0)));
}

/**
 * Düzenlenen liste (fatura ve hammadde kategorileri, sayım grupları): kaç aktif, kaç pasif satır. `noun`: "kategori",
 * "grup"; İngilizcede tekil ve çoğul adı birlikte ("category", "categories")
 */
export function listSummary(items: readonly { active: boolean }[], noun: string | readonly [tek: string, cok: string], dil: Dil = "tr"): string {
  const { num } = bicim(dil);
  const passive = items.filter((c) => !c.active).length;
  const active = items.length - passive;
  const ad = typeof noun === "string" ? noun : noun[active === 1 ? 0 : 1];
  return `${num(active)} ${ad}${passive ? ayarAlaniMetin(dil).ozet.pasif(num(passive)) : ""}`;
}

/** İşlem geçmişi: son işlemin günü, saati ve kişisi */
export function logSummary(entries: { dayLabel: string; time: string; userName: string | null }[], dil: Dil = "tr"): string {
  const m = ayarAlaniMetin(dil).ozet;
  const last = entries[0];
  if (!last) return m.islemYok;
  return m.sonIslem(last.dayLabel, last.time, last.userName ?? m.sistem);
}

/** Dolar tutarı: "1,24 $" (Anthropic dolar üzerinden faturalar) */
export function usdText(v: number, dil: Dil = "tr"): string {
  // Fatura okuması (Haiku) bir kuruşun altında kalır: "0,00 $" hiç okunmamış gibi görünmesin
  if (v > 0 && v < 0.005) return ayarAlaniMetin(dil).ozet.birSenttenAz;
  return `${bicim(dil).num(v, 2, 2)} $`;
}

/** Fotoğraftan okuma: "Açık · bu ay 12 okuma · 0,36 $" / "Kapalı" / "Bu ortamda kurulu değil" */
export function photoReadingSummary(o: { configured: boolean; enabled: boolean; monthCalls: number; monthUsd: number }, dil: Dil = "tr"): string {
  const m = ayarAlaniMetin(dil).ozet;
  if (!o.configured) return m.kuruluDegil;
  if (!o.enabled) return m.kapali;
  return m.acikOkuma(bicim(dil).num(o.monthCalls), usdText(o.monthUsd, dil));
}
