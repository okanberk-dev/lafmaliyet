/*
 * Asistan aracının şubelerle sınırlı yöneticideki tek kapısı (T37; docs/ROLLER.md › Şubelerle sınırlı yönetici). Araç listesi kurulurken
 * (acikAraclar) ve araç çalıştırılırken (aracReddi, aracCalistir) aynı kural sorulur: aracAcik. Kişi araç bağlamından değil isteğin
 * tutucusundan okunur (oturum yazar): bağlam yanlış kurulsa da kapı atlanmaz.
 *
 * - Kapalı araç iki dilde kısa bir cümleyle reddedilir; girdisine hiç bakılmaz. Cümlede şube adı, tutar, kayıt sayısı yoktur.
 * - Onun olmayan şubenin adı ile var olmayan ad aynı cümleyi alır.
 * - Tutucu kurulmuş ama oturum henüz okunmamışsa kişi bilinmiyordur: araç kapalı (sıra hatası sınırlı yöneticiye kapı açmasın).
 * - Çıktı onun için daraltılır (src/lib/assistant/sinirli-cikti.ts): bir kişinin ücreti ve onu veren toplamlar gitmez.
 *
 * Bütün şubeleri gören yöneticide ve müdürde kapı hiçbir şey yapmaz: araç olduğu gibi çalışır. "server-only" değildir (testler ve
 * tool-adapter.ts yükler); istemciye giremez (tutucu).
 */

import { aracAcik, type KapsamliArac } from "@/lib/assistant/arac-kapsami";
import { sinirMetin } from "@/lib/assistant/sinir-metin";
import { acikAdresler, sinirliCikti } from "@/lib/assistant/sinirli-cikti";
import type { Dil } from "@/lib/dil";
import { IsletmeGeneliRet, SubeYokHatasi, ToolInputError } from "@/lib/mcp/answers/common";
import { KAPSAM_METINLERI, kapsamImzasi } from "@/lib/yonetici-kapsami";

import { istekTutucusu } from "../auth/istek-tutucusu";
import { kapsamliKisiOf } from "../kapsam-kosulu";

/** Kapının bağlamdan okudukları: yanıtın dili ve adres başı (kişi değil) */
interface KapiBaglami {
  base?: string;
  dil?: Dil;
}

/** Tutucusu kurulmuş istekte oturum okunmadan araç sorulmaz: kimin sorduğu bilinmiyor. Tutucusuz iş (betik, saf test) kapısız */
function kisiBilinmiyor(): boolean {
  const t = istekTutucusu();
  return t !== null && !t.kisi && !t.okundu;
}

const dilOf = (ctx: KapiBaglami): Dil => ctx.dil ?? istekTutucusu()?.kisi?.locale ?? "tr";

/** Kişiye açık araçlar; bütün şubeleri gören yöneticide ve müdürde listenin kendisi (aynı nesne) */
export function acikAraclar<T extends KapsamliArac>(araclar: readonly T[]): readonly T[] {
  if (kisiBilinmiyor()) return [];
  const kisi = kapsamliKisiOf();
  return kisi ? araclar.filter((a) => aracAcik(a, kisi)) : araclar;
}

/** Araç kişiye kapalıysa ret cümlesi, açıksa null. `arac` null: listede olmayan ad (sınırlı yöneticiye araç adları sayılmaz) */
export function aracReddi(arac: KapsamliArac | null, ctx: KapiBaglami): string | null {
  const m = sinirMetin(dilOf(ctx));
  if (kisiBilinmiyor()) return m.kapali;
  const kisi = kapsamliKisiOf();
  if (!kisi || (arac && aracAcik(arac, kisi))) return null;
  return arac?.kapsam === "isletme" ? m.isletme : m.kapali;
}

/**
 * Tarayıcının gönderdiği geçmiş bu kişinin bugünkü kapsamında mı yazıldı (`imza`: kapsamImzasi). Kapsamı değişen kişinin eski
 * sohbetindeki rakam modele gitmez; imzasız geçmiş sınırlı yöneticide de, kişi bilinmiyorken de düşer
 */
export function gecmisKapsamda(imza: string | undefined): boolean {
  if (kisiBilinmiyor()) return false;
  const kisi = kapsamliKisiOf();
  return !kisi || imza === kapsamImzasi(kisi);
}

/** Aracı kapıdan geçirerek çalıştırır; ret ToolInputError'dır (metni soranın dilinde) */
export async function aracCalistir<A, C extends KapiBaglami>(arac: KapsamliArac & { run: (args: A, ctx: C) => Promise<Record<string, unknown>> }, args: A, ctx: C): Promise<Record<string, unknown>> {
  const ret = aracReddi(arac, ctx);
  if (ret) throw new ToolInputError(ret);
  const kisi = kapsamliKisiOf();
  if (!kisi) return arac.run(args, ctx);
  const dil = dilOf(ctx);
  let out: Record<string, unknown>;
  try {
    out = await arac.run(args, ctx);
  } catch (e) {
    if (e instanceof SubeYokHatasi) throw new ToolInputError(KAPSAM_METINLERI(dil).SECIM);
    if (e instanceof IsletmeGeneliRet) throw new ToolInputError(sinirMetin(dil).isletme);
    throw e;
  }
  const dar = sinirliCikti(arac.name, out);
  if (!dar) throw new ToolInputError(sinirMetin(dil).kapali);
  return acikAdresler(dar, kisi, ctx.base) as Record<string, unknown>;
}
