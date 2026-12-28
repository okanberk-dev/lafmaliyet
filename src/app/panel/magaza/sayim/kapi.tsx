import "server-only";

import { Store } from "lucide-react";

import { EmptyState } from "@/components/ui/misc";
import { hasFeature } from "@/lib/branch-features";
import type { BranchRow } from "@/lib/branches";
import { magazaYereli } from "@/lib/dil";
import { okuyucuEtkin } from "@/lib/barkod/etkin";
import { icDepoMetinleri } from "@/lib/perakende/ic-depo-metin";
import { magazadaSubesiz } from "@/lib/perakende/magaza-yetkileri";
import type { FisTuru } from "@/lib/perakende/mal-kabul";
import { fisMetinleri } from "@/lib/perakende/mal-kabul-metin";
import { sayimMetinleri } from "@/lib/perakende/sayim-metin";
import { saatDilimiOf } from "@/lib/perakende/urun-ekrani";
import { isTuruOf, type SubeDili } from "@/lib/sube-tipi";
import type { Capability } from "@/lib/roles";
import { requireCan, type CurrentUser } from "@/server/auth/dal";
import { selectedBranchRow } from "@/server/branch-scope";
import { magazaDili } from "@/server/dil";
import { magazaKisisiOf } from "@/server/perakende/kisi";

/**
 * Mağaza sayımı, mal kabul, stok çıkışı, Ürünler ve Ürün bul sayfalarının kapısı (KP-48a, KP-49, KP-23): `stok.say` (Ürünler'de
 * `katalog.yonet`, dosyadan açılış sayımında `stok.onay`, KP-48c; requireCan; proxy personeli ve müdürü yalnız kendi şubesine
 * kilitler), tek perakende şubesi seçili ve stok açık. "Tümü"de, kafe şubesinde ve stoğu kapalı mağazada mağaza tablolarına
 * hiç gidilmez: tek cümlelik boş durum çizilir. Şubesiz kişi (yönetici değil, hesabında şube yok; KP-56,
 * src/lib/perakende/magaza-yetkileri.ts › magazadaSubesiz) seçili şubeye bakılmadan `subesiz` boş durumunu alır: veri katmanı
 * onu zaten reddederdi, hata sayfası yerine ne yapacağını söyleyen cümle. Ekran kişinin seçtiği dilde konuşur; seçmemişse şubenin
 * dilinde (docs/DIL.md)
 */
export type MagazaKapaliNeden = "tumu" | "kafe" | "stok_kapali" | "subesiz" | "depo_kapali";

export type MagazaKapisi =
  | { acik: true; me: CurrentUser; sube: BranchRow; dil: SubeDili; yerel: string; saatDilimi: string; okuyucu: boolean }
  | { acik: false; me: CurrentUser; dil: SubeDili; neden: MagazaKapaliNeden };

export async function magazaKapisi(yetenek: Extract<Capability, "stok.say" | "stok.onay" | "katalog.yonet"> = "stok.say"): Promise<MagazaKapisi> {
  const me = await requireCan(yetenek, "sube");
  const sube = await selectedBranchRow();
  const dil = await magazaDili(sube);
  if (magazadaSubesiz(me)) return { acik: false, me, dil, neden: "subesiz" };
  if (!sube) return { acik: false, me, dil, neden: "tumu" };
  if (isTuruOf(sube.businessType) !== "perakende") return { acik: false, me, dil, neden: "kafe" };
  if (!hasFeature(sube, "stok")) return { acik: false, me, dil, neden: "stok_kapali" };
  return { acik: true, me, sube, dil, yerel: magazaYereli(dil, sube), saatDilimi: saatDilimiOf(sube.country), okuyucu: okuyucuEtkin(sube) };
}

/**
 * Depo ekranlarının (Depolar, Depo transferi) ek kapısı: mağaza kapısı açıkken şubede İç depolar özelliği de açık olmalı;
 * kapalıysa `depo_kapali` boş durumu (cümle şubenin dilinde). Mağaza kapısının argümanı değişmez (tests/magaza-yetkileri.test.ts)
 */
export function depoKapisi(k: MagazaKapisi): MagazaKapisi {
  if (k.acik && !hasFeature(k.sube, "icdepo")) return { acik: false, me: k.me, dil: k.dil, neden: "depo_kapali" };
  return k;
}

/** Kapalı kapının tek cümlesi (şubenin dilinde); mal kabul, stok çıkışı (KP-49), depo transferi ve Depolar kendi adıyla */
export function MagazaKapali({ dil, neden, tur, baslik: ad }: { dil: SubeDili; neden: MagazaKapaliNeden; tur?: FisTuru; baslik?: string }) {
  const m = sayimMetinleri(dil);
  const f = tur ? fisMetinleri(dil).tur[tur] : null;
  const baslik = ad ?? f?.baslik ?? m.baslik;
  const depo = neden === "depo_kapali" ? icDepoMetinleri(dil).hata.kapali : null;
  const metin = depo ?? (neden === "tumu" ? (f?.tumuSecili ?? m.tumuSecili) : neden === "kafe" ? (f?.kafeSubesi ?? m.kafeSubesi) : neden === "subesiz" ? m.subesiz : m.stokKapali);
  return <EmptyState icon={<Store size={22} aria-hidden="true" />} title={baslik} description={metin} />;
}

/** Veri katmanının kişisi */
export const stokKisisiOf = magazaKisisiOf;
