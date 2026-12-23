/**
 * Stok özeti ekranının ve indirilen listenin süzgeci ve araması (docs/MAGAZA-STOK.md › Süzgeç, arama, sayfa). Yalnız sunucu
 * kullanır; ./stok-ozeti.ts'ten ayrıdır ki aramanın eşanlamlı tablosu (./magaza-arama.ts) istemciye inmesin. Saf.
 */

import { barkodDenkleri } from "../gs1";
import { azKalan } from "./az-kalan";
import { aramaMetni, barkodYaz, urunKoduYaz, type UrunNiteligi } from "./katalog";
import { aramaParcalari, fold, magazaEslesir, similarTokens } from "./magaza-arama";
import { STOK_ARAMA_EN_COK, type StokOzetiSatiri, type StokSuzgeci } from "./stok-ozeti";

/**
 * Süzgeç ve arama: süzgeç durumla (tükenen, eksi) ya da miktar ve ürüne geçen eşikle (az kalan); arama Ürünler listesinin kuralıyla: ad ve
 * nitelik değerleri (harf katlanmış, sözcüklerin her biri; `esanlamli`: dili Türkçe olmayan mağazada eşanlamlılar da,
 * magaza-arama.ts), barkod tam ya da denk biçimi (`barkodDenkleri`: 12 haneli UPC-A 13 haneli kaydı da bulur), stok kodu başı.
 * Bilinmeyen ürün yalnız kimliğiyle ("#123" ya da "123") bulunur
 */
export function stokOzetiSuz(satirlar: readonly StokOzetiSatiri[], p: { suzgec?: StokSuzgeci; arama?: string | null; esanlamli?: boolean }): StokOzetiSatiri[] {
  const suzgec = p.suzgec ?? "tumu";
  const q = aramaMetni((p.arama ?? "").slice(0, STOK_ARAMA_EN_COK));
  const durumda = suzgec === "tumu" ? satirlar : satirlar.filter((x) => (suzgec === "az" ? azKalan(x.miktar, x.azEsigi) : x.durum === suzgec));
  if (!q) return [...durumda];
  const sozcukler = fold(q).split(/\s+/).filter(Boolean);
  const parcalar = p.esanlamli ? aramaParcalari(q) : [];
  const adda = (ad: string, nitelikler: UrunNiteligi[]) => {
    if (!sozcukler.length) return false;
    const katlanmisAd = fold(ad);
    const degerler = fold(nitelikler.map((n) => n.value).join(" "));
    const icerik = `${katlanmisAd} ${degerler}`;
    return sozcukler.every((w) => icerik.includes(w)) || magazaEslesir(parcalar, { icerik, sozcukler: similarTokens(katlanmisAd), nitelikler: similarTokens(degerler) });
  };
  const barkod = barkodYaz(q);
  const barkodlar = new Set(barkod === null ? [] : barkodDenkleri(barkod));
  const kod = urunKoduYaz(q);
  const kimlik = /^#?\d+$/.test(q) ? Number(q.replace("#", "")) : null;
  return durumda.filter(
    (x) => (x.ad !== null && adda(x.ad, x.nitelikler)) || (x.barkod !== null && barkodlar.has(x.barkod)) || (kod !== null && x.sku !== null && x.sku.startsWith(kod)) || (x.ad === null && kimlik === x.id),
  );
}
