/**
 * Kayıtlı stok kodlarının sonundaki noktayı temizleme planı (docs/PERAKENDE-KATALOG.md §10.17). İçe aktarma kayıtlı kodu
 * kendiliğinden değiştirmez; bu plan yalnız scripts/stok-kodu-noktasi.ts'ten, sahibin onayıyla uygulanır.
 *
 * Saf: DOM'a, sunucuya ve veritabanına bağlı değil.
 */

import { barkodDenkleri } from "../gs1";
import { noktasizStokKodu } from "./katalog";

export interface KodUrunu {
  id: number;
  rev: number;
  ad: string;
  barkod: string | null;
  sku: string | null;
  arsivde: boolean;
}

export interface KodDuzeltmesi {
  id: number;
  rev: number;
  ad: string;
  barkod: string | null;
  eski: string;
  yeni: string;
}

/**
 * ayni_kod: başka ürünün stok kodu da sondaki nokta sayılmadan aynı; barkod: noktasız kod başka ürünün barkodu ya da ona denk
 * biçim (12 ve 13 hane; `barkodDenkleri`): temizlenirse o barkodun okutması bu ürünü bulurdu
 */
export type KodCakismaNedeni = "ayni_kod" | "barkod";

export interface KodCakismasi extends KodDuzeltmesi {
  neden: KodCakismaNedeni;
  digerleri: { id: number; ad: string; sku: string | null; barkod: string | null; arsivde: boolean }[];
}

export interface KodDuzeltmePlani {
  /** Bakılan ürün (arşivdekiler dahil) */
  urun: number;
  duzeltilecek: KodDuzeltmesi[];
  /** Elle karar isteyen ürünler: kodlarına dokunulmaz */
  cakisan: KodCakismasi[];
  /** Kodu nokta ile biten arşivdeki ürün: dokunulmaz (arşivden dönerse içe aktarma ve okutma yine bulur) */
  arsivdeNoktali: number;
}

/**
 * Şubenin bütün ürünlerinden (arşivdekiler dahil) plan. Çakışmada iki taraf da olduğu gibi kalır: hangisinin doğru ürün
 * olduğunu yalnız sahibi bilir. Arşivdeki ürünün kodu değişmez ama yolu kapatır (kod şubede arşivle birlikte tekildir)
 */
export function kodDuzeltmePlani(urunler: readonly KodUrunu[]): KodDuzeltmePlani {
  const kodla = new Map<string, KodUrunu[]>();
  const barkodla = new Map<string, KodUrunu>();
  for (const u of urunler) {
    if (u.barkod) barkodla.set(u.barkod, u);
    if (!u.sku) continue;
    const k = noktasizStokKodu(u.sku);
    const liste = kodla.get(k);
    if (liste) liste.push(u);
    else kodla.set(k, [u]);
  }
  const plan: KodDuzeltmePlani = { urun: urunler.length, duzeltilecek: [], cakisan: [], arsivdeNoktali: 0 };
  for (const u of [...urunler].sort((a, b) => a.id - b.id)) {
    if (!u.sku) continue;
    const yeni = noktasizStokKodu(u.sku);
    if (yeni === u.sku) continue;
    if (u.arsivde) {
      plan.arsivdeNoktali++;
      continue;
    }
    const satir: KodDuzeltmesi = { id: u.id, rev: u.rev, ad: u.ad, barkod: u.barkod, eski: u.sku, yeni };
    const kisa = (x: KodUrunu) => ({ id: x.id, ad: x.ad, sku: x.sku, barkod: x.barkod, arsivde: x.arsivde });
    const ayni = kodla.get(yeni)!.filter((x) => x.id !== u.id);
    const barkodlu = barkodDenkleri(yeni).flatMap((b) => barkodla.get(b) ?? []).filter((x) => x.id !== u.id);
    if (ayni.length) plan.cakisan.push({ ...satir, neden: "ayni_kod", digerleri: ayni.map(kisa) });
    else if (barkodlu.length) plan.cakisan.push({ ...satir, neden: "barkod", digerleri: barkodlu.map(kisa) });
    else plan.duzeltilecek.push(satir);
  }
  return plan;
}

/** Planın kararlı özü (sunucu sha256'sını alır): kuru çalışmada görülen ile uygulanan aynı olsun */
export function kodDuzeltmeOzu(plan: KodDuzeltmePlani): string {
  return JSON.stringify([plan.duzeltilecek.map((x) => [x.id, x.rev, x.eski, x.yeni]), plan.cakisan.map((x) => [x.id, x.rev, x.eski, x.neden])]);
}

/** Geri alma listesinin satırı */
export interface KodGeriSatiri {
  id: number;
  eski: string;
  yeni: string;
}

/** Geri alma listesi dosyadan okunur: biçimi tutmuyorsa null (yarım listeyle yazılmaz) */
export function geriListesiOku(v: unknown): { sube: string; satirlar: KodGeriSatiri[] } | null {
  const o = v as { sube?: unknown; satirlar?: unknown } | null;
  if (!o || typeof o.sube !== "string" || !Array.isArray(o.satirlar)) return null;
  const satirlar: KodGeriSatiri[] = [];
  for (const x of o.satirlar as Partial<KodGeriSatiri>[]) {
    if (!x || !Number.isInteger(x.id) || typeof x.eski !== "string" || typeof x.yeni !== "string" || noktasizStokKodu(x.eski) !== x.yeni || x.eski === x.yeni) return null;
    satirlar.push({ id: x.id!, eski: x.eski, yeni: x.yeni });
  }
  return new Set(satirlar.map((x) => x.id)).size === satirlar.length ? { sube: o.sube, satirlar } : null;
}
