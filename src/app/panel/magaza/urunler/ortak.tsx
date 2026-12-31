import "server-only";

import { ScanSearch, Tags } from "lucide-react";

import type { Bicim } from "@/components/magaza/urun-parcalari";
import { EmptyState } from "@/components/ui/misc";
import type { BranchRow } from "@/lib/branches";
import { saatDilimiOf } from "@/lib/perakende/urun-ekrani";
import { urunMetinleri } from "@/lib/perakende/urun-metin";
import { ulkeOf, type SubeDili } from "@/lib/sube-tipi";
import type { CurrentUser } from "@/server/auth/dal";
import { magazaKdvGorunumu, magazaKdvOku, type KatalogKisisi } from "@/server/perakende/katalog";
import { magazaKisisiOf } from "@/server/perakende/kisi";

import { magazaKapisi, type MagazaKapaliNeden } from "../sayim/kapi";

/**
 * Ürünler ve Ürün bul sayfalarının ortak kapısı (KP-23): mağaza ekranlarının kapısı (magazaKapisi: tek perakende şubesi, stok
 * açık; kafede, "Tümü"de, stoğu kapalı mağazada ve şubesiz kişide (KP-56) mağaza tablolarına hiç gidilmez, tek cümlelik boş
 * durum). Ürünler
 * `katalog.yonet` ister (personel kendi ana ekranına yönlenir), Ürün bul `stok.say` (yönetici, müdür, personel). Ekran
 * şubenin dilinde, fiyat şubenin para biriminde ve kesrinde, an şubenin saat diliminde. KDV seçenekleri ülkenin tablosundan
 * ve mağazanın seçiminden (sahibin kararı, 14 Aralık 2026; src/lib/perakende/vergi.ts): kapı açıldıktan sonra tek okuma
 */
export type UrunKapisi =
  | { acik: true; me: CurrentUser; kisi: KatalogKisisi; sube: BranchRow; b: Bicim; kesir: number; okuyucu: boolean; vergi: VergiSecenekleri }
  | { acik: false; me: CurrentUser; dil: SubeDili; neden: MagazaKapaliNeden };

/** Ekranın KDV görünümü (src/lib/perakende/vergi.ts KdvGorunumu) ve oranı olmadığı için kasaya gitmeyen ürün sayısı */
export type VergiSecenekleri = ReturnType<typeof magazaKdvGorunumu>;

export async function urunKapisi(yetenek: "katalog.yonet" | "stok.say"): Promise<UrunKapisi> {
  const k = await magazaKapisi(yetenek);
  if (!k.acik) return k;
  const ulke = ulkeOf(k.sube.country);
  const kisi = magazaKisisiOf(k.me);
  const vergi = magazaKdvGorunumu(await magazaKdvOku(kisi, k.sube.id, undefined, [yetenek]), k.dil);
  return {
    acik: true,
    me: k.me,
    kisi,
    sube: k.sube,
    b: { dil: k.dil, yerel: k.yerel, currency: k.sube.currency ?? ulke.paraBirimi, saatDilimi: saatDilimiOf(k.sube.country) },
    kesir: ulke.kesir,
    okuyucu: k.okuyucu,
    vergi,
  };
}

/** Kapalı kapının tek cümlesi (şubenin dilinde) */
export function UrunKapali({ dil, neden, bul, baslik }: { dil: SubeDili; neden: MagazaKapaliNeden; bul?: boolean; baslik?: string }) {
  const m = urunMetinleri(dil);
  const metin = neden === "tumu" ? m.tumuSecili : neden === "kafe" ? m.kafeSubesi : neden === "subesiz" ? m.subesiz : m.stokKapali;
  return <EmptyState icon={bul ? <ScanSearch size={22} aria-hidden="true" /> : <Tags size={22} aria-hidden="true" />} title={baslik ?? (bul ? m.urunBul : m.baslik)} description={metin} />;
}
