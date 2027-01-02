/*
 * Asistan aracının şubelerle sınırlı yöneticideki tek kapısı (T37; docs/ROLLER.md › Şubelerle sınırlı yönetici). Araç listesi kurulurken
 * (acikAraclar) ve araç çalıştırılırken (aracReddi, aracCalistir) aynı kural sorulur: aracAcik. Kişi araç bağlamından değil isteğin
 * tutucusundan okunur (oturum yazar): bağlam yanlış kurulsa da kapı atlanmaz.
 *
 * - Kapalı araç iki dilde kısa bir cümleyle reddedilir; girdisine hiç bakılmaz. Cümlede şube adı, tutar, kayıt sayısı yoktur.
 * - Onun olmayan şubenin adı ile var olmayan ad aynı cümleyi alır.
 * - Tutucu kurulmuş ama oturum henüz okunmamışsa kişi bilinmiyordur: araç kapalı (sıra hatası sınırlı yöneticiye kapı açmasın).
 *   Aynı istekte açılan YENİ ve boş tutucuda requireRole / getCurrentUser çağrılmadan planOp koşarsa kapı herkese kapalıdır.
 * - Akış sürerken hesap değişebilir: sınırlı yöneticide her araçtan önce oturum baştan okunur, kişi ya da kapsamı aynı değilse araç
 *   çalışmaz ve akış biter (OturumDegisti). Bütün şubeleri gören yöneticide ve müdürde hiçbir sorgu eklenmez.
 * - Onay kartı aynı kuralla: kart açılırken (plan.ts), onaylanırken, geri alınırken ve okunurken (confirm.ts) aracı ve şubesi sorulur
 *   (kartReddi). Hangi kanal açarsa açsın ve hesap kart açıldıktan sonra sınırlansa da.
 * - Çıktı onun için daraltılır (src/lib/assistant/sinirli-cikti.ts): bir kişinin ücreti ve onu veren toplamlar gitmez.
 *
 * Bütün şubeleri gören yöneticide ve müdürde kapı hiçbir şey yapmaz: araç olduğu gibi çalışır. "server-only" değildir (testler ve
 * tool-adapter.ts yükler); istemciye giremez (tutucu).
 */

import { aracAcik, kartlarinKapsami, type KapsamliArac } from "@/lib/assistant/arac-kapsami";
import type { OpName } from "@/lib/assistant/op-specs";
import { sinirMetin } from "@/lib/assistant/sinir-metin";
import { acikAdresler, sinirliCikti } from "@/lib/assistant/sinirli-cikti";
import { ALL_BRANCHES } from "@/lib/branches";
import type { Dil } from "@/lib/dil";
import { IsletmeGeneliRet, SubeYokHatasi, ToolInputError } from "@/lib/mcp/answers/common";
import { KAPSAM_METINLERI, kapsamImzasi, yoneticiSubeyiGorur } from "@/lib/yonetici-kapsami";

import { istekTutucusu } from "../auth/istek-tutucusu";
import { kapsamliKisiOf } from "../kapsam-kosulu";

/** Kapının bağlamdan okudukları: yanıtın dili ve adres başı (kişi değil) */
interface KapiBaglami {
  base?: string;
  dil?: Dil;
}

/** Tutucusu kurulmuş istekte oturum okunmadan araç ve kart sorulmaz: kimin sorduğu bilinmiyor. Tutucusuz iş (betik, saf test) kapısız */
function kisiBilinmiyor(): boolean {
  const t = istekTutucusu();
  return t !== null && !t.kisi && !t.okundu;
}

/** Kartın kapısı sorulur mu: kişi sınırlıysa ya da henüz bilinmiyorsa. Öbür hesaplarda kart kapı için okunmaz */
export const kartKapisiVar = (): boolean => kisiBilinmiyor() || kapsamliKisiOf() !== null;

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
 * Onay kartının kapısı: kartın işi kişiye kapalıysa ya da şubesi onun değilse ret cümlesi, yoksa null. `branch` kartın şubesi
 * (`hepsi` ve boş: işletme geneli, yalnız o da onunsa geçer); verilmezse yalnız iş sorulur. Kart olmayan ad (çok adımlı plan) kapalıdır. Kişi
 * bilinmiyorken her kart kapalı; öbür hesaplarda hep null
 */
export function kartReddi(kart: { tool: string; branch?: string | null }, dil: Dil): string | null {
  if (kisiBilinmiyor()) return sinirMetin(dil).kapali;
  const kisi = kapsamliKisiOf();
  if (!kisi) return null;
  const ret = aracReddi({ name: kart.tool, kapsam: kartlarinKapsami([kart.tool as OpName]) }, { dil });
  if (ret || kart.branch === undefined) return ret;
  // yönetici-kapsamı: sube işletme geneli kart şubesiz sayılır, yalnız o da onunsa geçer (yoneticiSubeyiGorur)
  const sube = kart.branch === ALL_BRANCHES ? null : kart.branch;
  if (yoneticiSubeyiGorur(kisi, sube)) return null;
  return sube === null ? sinirMetin(dil).isletme : KAPSAM_METINLERI(dil).KAYIT;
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

/** Kişi soru sürerken değişti (hesap kapandı, rolü ya da şubeleri değişti): araç çalışmaz, akış oturum hatasıyla biter (loop.ts) */
export class OturumDegisti extends Error {
  constructor() {
    // dil-sabit: yapay zekâ kaydı
    super("Oturum soru sürerken değişti");
    this.name = "OturumDegisti";
  }
}

async function oturumDegisti(): Promise<boolean> {
  const t = istekTutucusu();
  // Bütün şubeleri gören kişiyle başlayan istekte bir okuyucu oturumu yeniden okuyunca sınırlı çıktıysa da (sorgusuz)
  if (!t || (t.kisi && t.okundu)) return t !== null;
  return t.ayniKisi !== undefined && !(await t.ayniKisi());
}

/** Aracı kapıdan geçirerek çalıştırır; ret ToolInputError'dır (metni soranın dilinde) */
export async function aracCalistir<A, C extends KapiBaglami>(arac: KapsamliArac & { run: (args: A, ctx: C) => Promise<Record<string, unknown>> }, args: A, ctx: C): Promise<Record<string, unknown>> {
  const ret = aracReddi(arac, ctx);
  if (ret) throw new ToolInputError(ret);
  if (await oturumDegisti()) throw new OturumDegisti();
  const kisi = kapsamliKisiOf();
  if (!kisi) {
    const out = await arac.run(args, ctx);
    // Araç oturumu yeniden okuyup sınırlı çıktıysa çıktısı daraltılmamıştır: verilmez
    if (kapsamliKisiOf()) throw new OturumDegisti();
    return out;
  }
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
