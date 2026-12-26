/*
 * hammadde_fiyat_gecmisi aracının yanıtı (saf; tests/claude-isletme.test.ts). Hammaddeler ekranının fiyat geçmişi: bir
 * hammaddenin fiyat kayıtları (penceredeki listenin hesabı, src/lib/supplier-prices.ts fiyatGecmisi) ya da son 30 günde
 * fiyatı değişen hammaddeler (satırın rozeti, src/lib/calc/price-impact.ts ingredientChanges). Kaydı kimin girdiği ve
 * notu buraya hiç gelmez.
 */

import { MIN_INGREDIENT_PCT, type IngredientChange } from "../../calc/price-impact";
import type { Dataset } from "../../calc/types";
import { isUnpriced } from "../../count-item";
import { dayTR } from "../../format";
import { bulkUnit, fiyatGecmisi } from "../../supplier-prices";
import { cleanName, foldName, nameMatches, num, panelUrl, pct, pctNum, r2, ToolInputError } from "./common";

type Hammadde = Dataset["ingredients"][number];
type FiyatKaydi = { packagePrice: number; packageSize: number; changedAt: string };

/** Birden çok ad eşleşince sayılan en çok hammadde */
const ESLESEN_LIMITI = 10;
const KAYNAK = "Hammaddeler ekranının fiyat geçmişi: paket fiyatı ÷ paket boyu, KDV hariç; bütün şubelerde aynı. Kaydı kimin girdiği ve notu burada yok: Hammaddeler ekranında.";

/** Birim fiyat: 1 liranın altındaki adet fiyatında kuruşun altı da yazılır (ekrandaki gibi) */
const birimTutar = (v: number) => (Math.abs(v) >= 1 ? r2(v) : Math.round(v * 10_000) / 10_000);

/** Aranan hammadde: adı birebir aynı olan, yoksa adında geçen tek hammadde; birden çoksa adları (soran seçsin) */
export function hammaddeBul(ingredients: readonly Hammadde[], ad: string): { hammadde: Hammadde } | { eslesenler: string[]; toplam: number } {
  const ayni = ingredients.filter((i) => foldName(i.name) === foldName(ad));
  const adaylar = ayni.length ? ayni : ingredients.filter((i) => nameMatches(i.name, ad));
  if (!adaylar.length) throw new ToolInputError("Bu adla hammadde bulunamadı; adı `ara` ile bulun");
  if (adaylar.length === 1) return { hammadde: adaylar[0] };
  return { eslesenler: adaylar.slice(0, ESLESEN_LIMITI).map((i) => cleanName(i.name)), toplam: adaylar.length };
}

export function eslesenHammaddeler(r: { eslesenler: string[]; toplam: number }) {
  const kalan = r.toplam - r.eslesenler.length;
  return { eslesenler: r.eslesenler, uyarilar: [`Bu ad ${num(r.toplam)} hammaddede geçiyor${kalan > 0 ? ` (${num(kalan)} tanesi listede yok)` : ""}: hangisi olduğunu sorun.`] };
}

/** Bir hammaddenin aralıktaki fiyat kayıtları, en yeni önce; `kayitlar` hammaddenin bütün geçmişi, eskiden yeniye */
export function hammaddeGecmisi(h: Hammadde, kayitlar: readonly FiyatKaydi[], args: { baslangic: string; bitis: string; limit: number }, ctx: { base: string }) {
  const { per, scale } = bulkUnit(h.unit);
  const satirlar = fiyatGecmisi(kayitlar.map((k) => ({ at: k.changedAt, price: k.packagePrice, size: k.packageSize }))).map((x) => ({ ...x, gun: dayTR(x.h.at) }));
  const aralikta = satirlar.filter((x) => x.gun >= args.baslangic && x.gun <= args.bitis).reverse();
  const gosterilen = aralikta.slice(0, args.limit);
  const once = satirlar.filter((x) => x.gun < args.baslangic);
  const ozet = (x: (typeof satirlar)[number] | undefined) => (x ? { gun: x.gun, birimFiyat: birimTutar(x.birim * scale) } : null);
  const uyarilar: string[] = [];
  if (aralikta.length > gosterilen.length) uyarilar.push(`Bu aralıkta ${num(aralikta.length - gosterilen.length)} kayıt daha var (en yeni ${num(gosterilen.length)} kayıt listede).`);
  if (once.length) uyarilar.push(`Aralıktan önce ${num(once.length)} kayıt daha var; önceki günler için aralığı değiştirin (en çok 31 gün) ya da Hammaddeler ekranına bakın.`);
  const fiyatli = h.priceSource !== "water" && !isUnpriced(h) && h.packageSize > 0;
  if (h.priceSource === "water") uyarilar.push("Su ve buzun maliyeti sıfır sayılır; fiyatı izlenmez.");
  else if (!fiyatli) uyarilar.push("Bu hammaddenin fiyatı girilmemiş.");
  return {
    hammadde: cleanName(h.name),
    ...(h.active ? {} : { pasif: true }),
    birim: per,
    paraBirimi: "TRY",
    guncelBirimFiyat: fiyatli ? birimTutar((h.packagePrice / h.packageSize) * scale) : null,
    ...(h.isEstimate ? { tahmini: true } : {}),
    aralik: { baslangic: args.baslangic, bitis: args.bitis },
    kayitlar: gosterilen.map((x) => ({
      gun: x.gun,
      birimFiyat: birimTutar(x.birim * scale),
      paket: { fiyat: r2(x.h.price), miktar: x.h.size, birim: h.unit },
      degisimYuzde: pctNum(x.degisim),
    })),
    araliktanOnceki: ozet(once.at(-1)),
    gecmis: { kayitSayisi: satirlar.length, ilk: ozet(satirlar[0]) },
    kaynak: KAYNAK,
    panelAdresi: panelUrl(ctx.base, `/panel/hammaddeler?ara=${encodeURIComponent(h.name)}`),
    ...(uyarilar.length ? { uyarilar } : {}),
  };
}

/** Son 30 günde fiyatı en az %5 değişen hammaddeler; artış önce, büyükten küçüğe (ekranın rozetleri) */
export function degisenHammaddeler(changes: readonly Pick<IngredientChange, "name" | "unit" | "before" | "after" | "pct" | "changedAt">[], args: { gun: number; limit: number }, ctx: { base: string }) {
  const gosterilen = changes.slice(0, args.limit);
  const uyarilar: string[] = [];
  if (changes.length > gosterilen.length) uyarilar.push(`${num(changes.length - gosterilen.length)} hammadde daha var (en çok artan ${num(gosterilen.length)} tanesi listede).`);
  if (!changes.length) uyarilar.push(`Son ${num(args.gun)} günde fiyatı en az ${pct(MIN_INGREDIENT_PCT, 0)} değişen hammadde yok.`);
  return {
    donem: `son ${num(args.gun)} gün`,
    paraBirimi: "TRY",
    degisenSayisi: changes.length,
    degisenler: gosterilen.map((c) => {
      const { per, scale } = bulkUnit(c.unit);
      return { hammadde: cleanName(c.name), birim: per, eskiBirimFiyat: birimTutar(c.before * scale), yeniBirimFiyat: birimTutar(c.after * scale), degisimYuzde: pctNum(c.pct), gun: dayTR(c.changedAt) };
    }),
    kaynak: `${KAYNAK} Değişim, dönemden önceki son fiyata göre; ${pct(MIN_INGREDIENT_PCT, 0)} altındaki değişiklik sayılmaz.`,
    panelAdresi: panelUrl(ctx.base, "/panel/hammaddeler"),
    ...(uyarilar.length ? { uyarilar } : {}),
  };
}
