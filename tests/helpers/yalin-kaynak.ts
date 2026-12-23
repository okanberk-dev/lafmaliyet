/**
 * `turkceKaynak`, dile göre yazan işlevlerin adı da eski sabite geri çevrilmiş (`okcText(dil)` → `OKC_TEXT`): çevrilen
 * ekranın eski testleri bununla okur. Savlar "hangi değer nereye gider"i sınar, dili dil testleri sınar (docs/DIL.md ›
 * Testler).
 */

import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import { turkceKaynak } from "./turkce-kaynak";

const KOK = join(__dirname, "..", "..");
const sabitAdi = (ad: string) => ad.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toUpperCase();

/** İçe alınan işlevin Türkçe sabiti aynı dosyada dışa açıksa adı: "okcText" → "OKC_TEXT" */
function sabitler(src: string, dosya: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const [, adlar, yol] of src.matchAll(/^import (?:type )?\{([^}]*)\} from "([@.][^"]+)";/gm)) {
    if (/metin$/.test(yol)) continue;
    const tam = yol.startsWith("@/") ? join(KOK, "src", yol.slice(2)) : resolve(dirname(join(KOK, dosya)), yol);
    const modul = [".ts", ".tsx"].map((u) => tam + u).find((f) => existsSync(f));
    if (!modul) continue;
    const metin = readFileSync(modul, "utf8");
    for (const ad of adlar.split(",").map((x) => x.trim().replace(/^type /, "")))
      if (/^[a-z]/.test(ad) && new RegExp(`export const ${sabitAdi(ad)}\\b`).test(metin)) out.set(ad, sabitAdi(ad));
  }
  return out;
}

export function yalinKaynak(dosya: string): string {
  let out = turkceKaynak(dosya);
  if (!/\.tsx?$/.test(dosya)) return out;
  for (const [ad, sabit] of sabitler(out, dosya)) out = out.replace(new RegExp(`\\b${ad}\\(\\)`, "g"), sabit);
  // Satır sonunda düşmesin diye açık yazılan boşluk
  return out.replaceAll('{" "}', " ");
}
