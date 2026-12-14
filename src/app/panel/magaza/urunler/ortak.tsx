import "server-only";

import { ScanSearch, Tags } from "lucide-react";

import type { Bicim } from "@/components/magaza/urun-parcalari";
import { EmptyState } from "@/components/ui/misc";
import type { BranchRow } from "@/lib/branches";
import { saatDilimiOf } from "@/lib/perakende/urun-ekrani";
import { urunMetinleri } from "@/lib/perakende/urun-metin";
import { ulkeOf, type SubeDili } from "@/lib/sube-tipi";
import type { CurrentUser } from "@/server/auth/dal";
import type { KatalogKisisi } from "@/server/perakende/katalog";

import { magazaKapisi, type MagazaKapaliNeden } from "../sayim/kapi";

/**
 * Ürünler ve Ürün bul sayfalarının ortak kapısı (KP-23): mağaza ekranlarının kapısı (magazaKapisi: tek perakende şubesi, stok
 * açık; kafede, "Tümü"de, stoğu kapalı mağazada ve şubesiz kişide (KP-56) mağaza tablolarına hiç gidilmez, tek cümlelik boş
 * durum). Ürünler
 * `katalog.yonet` ister (personel kendi ana ekranına yönlenir), Ürün bul `stok.say` (yönetici, müdür, personel). Ekran
 * şubenin dilinde, fiyat şubenin para biriminde ve kesrinde, an şubenin saat diliminde
 */
export type UrunKapisi =
  | { acik: true; me: CurrentUser; kisi: KatalogKisisi; sube: BranchRow; b: Bicim; kesir: number; okuyucu: boolean; vergi: VergiSecenekleri | null }
  | { acik: false; me: CurrentUser; dil: SubeDili; neden: MagazaKapaliNeden };

export interface VergiSecenekleri {
  kodlar: string[];
  /** "B %16, C %0, A muaf" (şubenin dilinde) */
  aciklama: string;
  varsayilan: string;
}

export async function urunKapisi(yetenek: "katalog.yonet" | "stok.say"): Promise<UrunKapisi> {
  const k = await magazaKapisi(yetenek);
  if (!k.acik) return k;
  const ulke = ulkeOf(k.sube.country);
  const v = ulke.vergi;
  const vergi = v
    ? {
        kodlar: v.kodlar.map((x) => x.kod),
        aciklama: v.kodlar.map((x) => (x.muaf ? `${x.kod} ${k.dil === "en" ? "exempt" : "muaf"}` : k.dil === "en" ? `${x.kod} ${x.oran}%` : `${x.kod} %${x.oran}`)).join(", "),
        varsayilan: v.varsayilan,
      }
    : null;
  return {
    acik: true,
    me: k.me,
    kisi: { id: k.me.id, name: k.me.name, role: k.me.role, branchId: k.me.branchId ?? null },
    sube: k.sube,
    b: { dil: k.dil, yerel: k.yerel, currency: k.sube.currency ?? ulke.paraBirimi, saatDilimi: saatDilimiOf(k.sube.country) },
    kesir: ulke.kesir,
    okuyucu: k.okuyucu,
    vergi,
  };
}

/** Kapalı kapının tek cümlesi (şubenin dilinde) */
export function UrunKapali({ dil, neden, bul }: { dil: SubeDili; neden: MagazaKapaliNeden; bul?: boolean }) {
  const m = urunMetinleri(dil);
  const metin = neden === "tumu" ? m.tumuSecili : neden === "kafe" ? m.kafeSubesi : neden === "subesiz" ? m.subesiz : m.stokKapali;
  return <EmptyState icon={bul ? <ScanSearch size={22} aria-hidden="true" /> : <Tags size={22} aria-hidden="true" />} title={bul ? m.urunBul : m.baslik} description={metin} />;
}
