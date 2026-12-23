"use client";

import { useState } from "react";

import type { Dil } from "@/lib/dil";

/**
 * Açık formdaki sayıların yazıldığı dil (docs/DIL.md › Sayılar). Dil form açıkken değişince kutulardaki yazım bir kez
 * çevrilir: Türkçe "1.250" İngilizcede "1250" olur, 1,25 diye okunmaz. Çevirme çizim sırasındadır; taslağı yazan etki
 * eski yazımı yeni dilin işaretiyle görmez.
 *
 * `cevir` formun sayı tutan bütün durumlarını yazar. Dönen değer true iken formun öbür eşitlemeleri (sunucudan gelen yeni
 * değer) bu geçişte atlanır: sonraki çizimde çevrilmiş yazımla çalışırlar
 */
export function useYazimDili(dil: Dil, cevir: (yazildigi: Dil) => void): boolean {
  const [yazildigi, setYazildigi] = useState(dil);
  if (yazildigi === dil) return false;
  setYazildigi(dil);
  cevir(yazildigi);
  return true;
}
