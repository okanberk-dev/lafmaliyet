// Var olan kasalara giden bağlantılar (GET /api/panel/pos/baglanti; docs/ASILPOS.md › Şube kurulumu › Anahtar
// değişimi). Saf (tests/asilpos-kurulum.test.ts); node:crypto kullandığı için yalnız sunucuda (kurulum.ts tarayıcıda da).

import { createHash } from "node:crypto";

import { kurulumBaglantilari } from "./kurulum";
import { PANEL_GENELI, type UzaktanKapsami } from "./uzaktan-anahtari";

/**
 * Kurulumdakinin aynısı, lafmaliyet'inki hariç (kasa zaten onunla soruyor). `surum`: değerlerin kısa özeti; kasa yalnız
 * değişince saklar, uyguladığını sorguda söyler. Hiçbiri tanımlı değilse boş. `site`: şubede site bağı açık mı
 * (src/lib/branch-features.ts siteBagli); verilmezse açık sayılır: Tuzla ve Marina'nın yanıtı ve anahtar sınamasının
 * sürümü (Uzaktan ve site birlikte) 0102'den önceki gibi. Site bağı olmayan şubenin yanıtında site çifti yok, özeti ayrı.
 *
 * `sube`: soran kasanın şubesi (kütükte yoksa null). Mağaza ve yurt dışı şubesi Uzaktan'a
 * kendi anahtarıyla bağlanır; o yoksa yanıt boş ve `surum` "" (uzaktan-anahtari.ts uzaktanCifti). Verilmezse panelin kafelere
 * dağıttığı ortak değerler: yalnız anahtar sınamasının sürümü için, kasanın yanıtında HER ZAMAN verilir
 */
export function dagitilanBaglantilar(
  env: Record<string, string | undefined> = process.env,
  o: { site?: boolean; sube?: UzaktanKapsami } = {},
): { surum: string; baglanti: Record<string, string> } {
  const all = kurulumBaglantilari({ panelUrl: "https://ladmin.invalid", syncSecret: null, site: o.site ?? true, sube: o.sube === undefined ? PANEL_GENELI : o.sube, env });
  delete all.LAFMALIYET_URL;
  const baglanti = Object.fromEntries(Object.entries(all).sort(([a], [b]) => a.localeCompare(b)));
  const surum = Object.keys(baglanti).length ? createHash("sha256").update(JSON.stringify(baglanti)).digest("hex").slice(0, 16) : "";
  return { surum, baglanti };
}

/**
 * Kasanın bağlantı raporu (src/server/asilpos/anahtar-uyumu.ts noteBaglantiRaporu): `guncel` anahtar sınamasının sürümü
 * (Uzaktan ve site birlikte), `sube` şubenin yanıtının özeti. Site bağı olmayan şubede ikisi ayrıdır: kasa kendi özetini
 * uyguladıysa güncel değerleri uygulamış sayılır (sitenin anahtarını kullanmaz), yoksa uyguladığı olduğu gibi yazılır
 */
export function baglantiRaporu(o: { uygulanan: string; sube: string; guncel: string }): { uygulanan: string; guncel: string } {
  const uygulanan = o.sube !== o.guncel && o.sube !== "" && o.uygulanan === o.sube ? o.guncel : o.uygulanan;
  return { uygulanan, guncel: o.guncel };
}
