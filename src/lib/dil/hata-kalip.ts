/**
 * Hata kataloğundan üretilen çeviri tablosu (docs/DIL.md › Hatalar): cümle iki dilde yan yana yazılır, tablo elle tutulmaz.
 * Düz metin tam eşleşir; değişkenli metin (işlev) işaretlerle bir kez çağrılıp kalıba çevrilir. Eylem cümleyi Türkçe
 * taşıyabilir (`UserError`, zod iletisi); hangi dilde gösterileceğine gösteren karar verir.
 *
 * Kural: işlevin aldığı her değişken Türkçe metinde de İngilizce metinde de geçer (kalıp değişkeni metinden okur).
 */

import { hataKalibiKaydet, hatalariKaydet } from "./hata";
import type { Katalog } from "./katalog";

type Islev = (...a: unknown[]) => string;

export interface HataGirdisi {
  /** Katalogdaki yolu ("belge.iptalEdilmis.sayim") */
  yol: string;
  tr: string | Islev;
  en: string | Islev;
}

export interface HataTablosu {
  girdiler: readonly HataGirdisi[];
  /** Türkçe cümlenin İngilizcesi; tabloda yoksa null */
  en(metin: string): string | null;
  /** İngilizce cümlenin Türkçesi (cümleyi koda çeviren eşlemeler Türkçesine bakar); tabloda yoksa null */
  tr(metin: string): string | null;
}

/** Değişkenin yerine konan işaretler: özel kullanım alanı, hiçbir metinde geçmez */
const ISARET = (i: number) => String.fromCharCode(0xe100 + i);
const ISARET_DESENI = /[\ue100-\ue10f]/;
const kacis = (s: string) => s.replace(/[.*+?^${}()|[\]\\/-]/g, "\\$&");

interface Kalip {
  desen: RegExp;
  /** Yakalama sırasıyla değişkenin sırası */
  sira: number[];
  /** Kalıpta değeri sabit olan değişkenler (tekil biçim: 1) */
  sabit: ReadonlyMap<number, unknown>;
  /** Binlik ayıracıyla yazılan değişkenler */
  bicimli: ReadonlySet<number>;
  hedef: Islev;
  agirlik: number;
}

function cagir(f: Islev, a: unknown[]): string | null {
  try {
    const v = f(...a);
    return typeof v === "string" ? v : null;
  } catch {
    return null;
  }
}

function kalipKur(kaynak: Islev, hedef: Islev, sabit: ReadonlyMap<number, unknown>): Kalip | null {
  const n = kaynak.length;
  const isaretler = Array.from({ length: n }, (_, i) => (sabit.has(i) ? sabit.get(i) : ISARET(i)));
  const metin = cagir(kaynak, isaretler);
  if (metin === null) return null;
  const bicimli = new Set<number>();
  for (let i = 0; i < n; i++) {
    if (sabit.has(i)) continue;
    const deneme = cagir(kaynak, isaretler.map((x, j) => (j === i ? 1234 : x)));
    if (deneme && /1[.,]234/.test(deneme)) bicimli.add(i);
  }
  const sira: number[] = [];
  let desen = "^";
  let agirlik = 0;
  for (const parca of metin.split(/([\ue100-\ue10f])/)) {
    if (ISARET_DESENI.test(parca)) {
      const i = parca.charCodeAt(0) - 0xe100;
      const once = sira.indexOf(i);
      if (once >= 0) desen += `\\${once + 1}`;
      else {
        sira.push(i);
        desen += "([\\s\\S]+)";
      }
    } else {
      desen += kacis(parca);
      agirlik += parca.length;
    }
  }
  return { desen: new RegExp(`${desen}$`), sira, sabit, bicimli, hedef, agirlik };
}

/** Metinden okunan değişken: biçimli sayı ve yalın tam sayı yeniden sayı olur (çoğul eki ve binlik ayıracı dilin kendisinde) */
function deger(ham: string, bicimli: boolean): unknown {
  if (bicimli && /^\d{1,3}(?:[.,]\d{3})+$/.test(ham)) return Number(ham.replace(/[.,]/g, ""));
  return /^(?:0|[1-9]\d{0,14})$/.test(ham) ? Number(ham) : ham;
}

function kaliplar(girdiler: readonly HataGirdisi[], yon: "tr" | "en"): Kalip[] {
  const out: Kalip[] = [];
  for (const g of girdiler) {
    const kaynak = g[yon];
    const hedef = g[yon === "tr" ? "en" : "tr"];
    if (typeof kaynak !== "function" || typeof hedef !== "function") continue;
    const genel = kalipKur(kaynak, hedef, new Map());
    if (genel) out.push(genel);
    // Tekil biçim (1 product): sayı metinde aynı kalır ama sözcük değişir
    for (let i = 0; i < kaynak.length; i++) {
      const tekil = kalipKur(kaynak, hedef, new Map([[i, 1]]));
      if (tekil && tekil.desen.source !== genel?.desen.source) out.push(tekil);
    }
  }
  return out.sort((a, b) => b.agirlik - a.agirlik);
}

function coz(liste: readonly Kalip[], metin: string): string | null {
  for (const k of liste) {
    const m = k.desen.exec(metin);
    if (!m) continue;
    const a: unknown[] = [];
    for (const [i, v] of k.sabit) a[i] = v;
    k.sira.forEach((i, j) => (a[i] = deger(m[j + 1], k.bicimli.has(i))));
    const v = cagir(k.hedef, a);
    if (v !== null) return v;
  }
  return null;
}

function gez(tr: object, en: object, yol: string, out: HataGirdisi[]): void {
  for (const [a, v] of Object.entries(tr)) {
    const e = (en as Record<string, unknown>)[a];
    const y = yol ? `${yol}.${a}` : a;
    if ((typeof v === "string" && typeof e === "string") || (typeof v === "function" && typeof e === "function")) out.push({ yol: y, tr: v as string, en: e as string });
    else if (v && e && typeof v === "object" && typeof e === "object") gez(v, e, y, out);
  }
}

/** Kataloğun tablosu; cümleleri kayıt defterine de yazar (`cozHata`: eylemin iletisi isteğin dilinde) */
export function hataTablosu(k: Katalog<object>): HataTablosu {
  const girdiler: HataGirdisi[] = [];
  gez(k.tr, k.en, "", girdiler);
  hatalariKaydet(k);
  const tam = { tr: new Map<string, string>(), en: new Map<string, string>() };
  for (const g of girdiler) {
    if (typeof g.tr !== "string" || typeof g.en !== "string") continue;
    if (!tam.tr.has(g.tr)) tam.tr.set(g.tr, g.en);
    if (!tam.en.has(g.en)) tam.en.set(g.en, g.tr);
  }
  // Kalıplar ilk değişkenli cümlede kurulur (ekranların çoğu hiç hata göstermez)
  let trKalip: Kalip[] | null = null;
  let enKalip: Kalip[] | null = null;
  const tablo: HataTablosu = {
    girdiler,
    en: (metin) => tam.tr.get(metin) ?? coz((trKalip ??= kaliplar(girdiler, "tr")), metin),
    tr: (metin) => tam.en.get(metin) ?? coz((enKalip ??= kaliplar(girdiler, "en")), metin),
  };
  hataKalibiKaydet({ en: tablo.en, ingilizceMi: (metin) => tablo.tr(metin) !== null });
  return tablo;
}
