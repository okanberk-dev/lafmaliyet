// Analiz sayfasının saf parçaları (testleri tests/mobil-gider-stok-analiz.test.ts): ürün tablosunun sıralama
// anahtarları ve senaryodaki tutar alanının işaret düğmesi.

import type { Dil } from "@/lib/dil";

import { analizMetin } from "./analiz-metin";

export type SortKey = "name" | "cls" | "qty" | "mix" | "cm" | "totalCm" | "margin" | "price";
export type SortDir = "asc" | "desc";

/** Adresteki Türkçe karşılıklar: ?sirala=toplam-kar-azalan */
export const SORT_SLUG: Record<SortKey, string> = {
  name: "ad",
  cls: "grup",
  qty: "satis",
  mix: "pay",
  cm: "birim-kar",
  totalCm: "toplam-kar",
  margin: "marj",
  price: "fiyat",
};
export const DEFAULT_SORT = "toplam-kar-azalan";

export function parseSort(v: string): { key: SortKey; dir: SortDir } {
  const m = /^(.+)-(artan|azalan)$/.exec(v);
  const key = m ? (Object.keys(SORT_SLUG) as SortKey[]).find((k) => SORT_SLUG[k] === m[1]) : undefined;
  return key && m ? { key, dir: m[2] === "artan" ? "asc" : "desc" } : { key: "totalCm", dir: "desc" };
}

export const sortSlug = (key: SortKey, dir: SortDir) => `${SORT_SLUG[key]}-${dir === "asc" ? "artan" : "azalan"}`;

/**
 * Kart görünümündeki sıralama seçimi: tablo başlıklarının her iki yönü (başlığa iki kez tıklamanın karşılığı).
 * Adresteki her geçerli sıralama burada bir seçenektir; seçim kutusu hiçbir sıralamada boş kalmaz.
 */
export function cardSorts(dil: Dil): { value: string; label: string }[] {
  const soz = analizMetin(dil);
  return [
    { value: sortSlug("totalCm", "desc"), label: soz.toplamBrutKarYuksekten },
    { value: sortSlug("totalCm", "asc"), label: soz.toplamBrutKarDusukten },
    { value: sortSlug("qty", "desc"), label: soz.satisAdediCoktan },
    { value: sortSlug("qty", "asc"), label: soz.satisAdediAzdan },
    { value: sortSlug("mix", "desc"), label: soz.satisPayiYuksekten },
    { value: sortSlug("mix", "asc"), label: soz.satisPayiDusukten },
    { value: sortSlug("cm", "desc"), label: soz.birimKarYuksekten },
    { value: sortSlug("cm", "asc"), label: soz.birimKarDusukten },
    { value: sortSlug("margin", "desc"), label: soz.marjYuksekten },
    { value: sortSlug("margin", "asc"), label: soz.marjDusukten },
    { value: sortSlug("price", "desc"), label: soz.fiyatYuksekten },
    { value: sortSlug("price", "asc"), label: soz.fiyatDusukten },
    { value: sortSlug("cls", "asc"), label: soz.grubaGoreYildizZayif },
    { value: sortSlug("cls", "desc"), label: soz.grubaGoreZayifYildiz },
    { value: sortSlug("name", "asc"), label: soz.adaGoreAZ },
    { value: sortSlug("name", "desc"), label: soz.adaGoreZA },
  ];
}

/**
 * Tutar alanının işaretini çevirir (iPhone'un sayı klavyesinde eksi tuşu yok): "30.000" → "-30.000", "-30.000" →
 * "30.000". Boş ya da sıfır alan "-" olur: ardından yazılan sayı eksi kalır (senaryo okuması "-"yi 0 sayar).
 */
export function flipSign(text: string): string {
  const t = text.trim();
  if (t.startsWith("-") || t.startsWith("−")) return t.slice(1).trim();
  if (t === "" || /^0+(?:[.,]0*)?$/.test(t)) return "-";
  return `-${t}`;
}

/**
 * Yazılan metinde eksi nerede olursa olsun başa alınır: telefonda ± ile "-" yapılıp alana dokunulunca imleç sağa
 * yaslı metnin başına düşebilir, "5000-" yazılır; bu "-5000" okunur. Birden çok eksi tek eksidir.
 */
export function normalizeSign(text: string): string {
  if (!/[-−]/.test(text)) return text;
  return `-${text.replace(/[-−]/g, "").trimStart()}`;
}

/**
 * Alana odaklanınca seçilecek aralık: eksi işareti seçime girmez, yazılan sayı onun yerine geçmez.
 * "-30.000" → [1, 7]; "12" → [0, 2]; "-" → [1, 1] (imleç işaretin arkasında).
 */
export function selectionAfterSign(text: string): [number, number] {
  return [text.startsWith("-") || text.startsWith("−") ? 1 : 0, text.length];
}
