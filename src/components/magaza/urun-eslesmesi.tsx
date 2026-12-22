"use client";

import { useEffect, useState } from "react";

import { eslesmeMetinleri } from "@/lib/perakende/eslesme-metin";
import type { EslesmeSonucu } from "@/lib/perakende/stok-belgesi";
import type { SubeDili } from "@/lib/sube-tipi";

/*
 * Ürün kaydının ve arşivden almanın bekleyen okutma sonucu (docs/MAGAZA-STOK.md › Bekleyen barkod). Kayıttan sonra form yeniden kurulur (yeni
 * ürün kendi sayfasına geçer, düzenleme ürünün yeni sürümüyle çizilir): sonuç sekmenin oturum deposuna bırakılır, ürünün
 * sayfası onu bir kez okur. Söylenecek yoksa hiçbir şey çizilmez
 */

const anahtarOf = (id: number) => `asilpos.urun.eslesme:${id}`;
const OLAY = "asilpos:urun-eslesmesi";

/** Kaydın sonucu (yoksa önceki kaydınki silinir); ürünün açık sayfasına da haber verilir */
export function eslesmeyiBirak(id: number, e: EslesmeSonucu | undefined): void {
  try {
    if (e) sessionStorage.setItem(anahtarOf(id), JSON.stringify(e));
    else sessionStorage.removeItem(anahtarOf(id));
  } catch {
    // depo yok: kayıt yapıldı, yalnız sonuç cümlesi görünmez
  }
  window.dispatchEvent(new CustomEvent(OLAY, { detail: id }));
}

function al(id: number): EslesmeSonucu | null {
  try {
    const ham = sessionStorage.getItem(anahtarOf(id));
    if (!ham) return null;
    sessionStorage.removeItem(anahtarOf(id));
    return JSON.parse(ham) as EslesmeSonucu;
  } catch {
    return null;
  }
}

export function UrunEslesmesi({ id, dil }: { id: number; dil: SubeDili }) {
  const [sonuc, setSonuc] = useState<EslesmeSonucu | null>(null);
  useEffect(() => {
    const t = setTimeout(() => setSonuc((x) => al(id) ?? x), 0);
    const kaydedildi = (e: Event) => {
      if ((e as CustomEvent<number>).detail === id) setSonuc(al(id));
    };
    window.addEventListener(OLAY, kaydedildi);
    return () => {
      clearTimeout(t);
      window.removeEventListener(OLAY, kaydedildi);
    };
  }, [id]);
  const cumleler = eslesmeMetinleri(sonuc, dil, "urun");
  if (!cumleler.length) return null;
  return (
    <div role="status" className="flex flex-col gap-1 rounded-card bg-good-soft px-4 py-3 text-sm text-ink [overflow-wrap:anywhere]" data-eslesme="">
      {cumleler.map((x) => (
        <span key={x}>{x}</span>
      ))}
    </div>
  );
}
