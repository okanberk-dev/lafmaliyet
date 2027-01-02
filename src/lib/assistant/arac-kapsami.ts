/*
 * Asistan aracının şube kapsamı ve sınırlı yöneticinin tek kapısı (T37; docs/ROLLER.md › Şubelerle sınırlı yönetici), saf.
 * Yazılı asistanın, Claude bağlantısının ve sesli kanalın her aracı `kapsam` taşır (tip zorunlu tutar;
 * tests/asistan-arac-kapsami.test.ts). İşlem kartınınki elle yazılmaz: kartın çağırdığı eylemin KAPSAMLI_EYLEMLER'deki
 * sınıfından gelir, kaydı olmayan eylem `kapali`. `kapsam` hiçbir modele gitmez.
 *
 * Kafesi olan sınırlı yöneticiye yalnız yazılı asistan açıktır (SINIRLI_KANALLAR); Claude bağlantısı ve ses onu baştan reddeder.
 * `aracAcik` tek kuraldır: yazılı asistanda hem araç listesi kurulurken hem araç çalıştırılırken sorulur (src/server/ai/arac-kapisi.ts);
 * öbür iki kanal ona açılırken aynı kapıdan geçecek.
 */

import type { BranchRow } from "@/lib/branches";
import { isTuruOf, VARSAYILAN_PARA_BIRIMI } from "@/lib/sube-tipi";
import { KAPSAMLI_EYLEMLER, kapsamliMi, yuzeyAcik, type KapsamKisisi, type YuzeySinifi } from "@/lib/yonetici-kapsami";

import { OP_META } from "./op-contract";
import type { OpName } from "./op-specs";

/** Asistanın kanalı: panelin penceresi, sesli asistan, Claude bağlantısı */
export type AsistanKanali = "yazili" | "ses" | "mcp";

/** Kanal şubelerle sınırlı yöneticiye açık mı: tek aç / kapa yeri. Kapatmak için `false` yeter; uç, pencere, alt menü, okuyucular ve kart düğmeleri buna bakar */
export const SINIRLI_KANALLAR: Readonly<Record<AsistanKanali, boolean>> = { yazili: true, ses: false, mcp: false };

/**
 * Kanal bu kişiye açık mı. Bütün şubeleri gören yönetici ve müdürde hep açık (onların kapısı rolleridir). Sınırlı yöneticide kanal
 * açık VE kişinin şubelerinde ana para biriminde, açık en az bir kafe olmalı: istem, ekran adları ve tutarlar kafeye göre yazıldı,
 * yalnız mağazası ya da yalnız online kanalı olan kişiye ayrı adımla açılacak. `subeler`: şube kütüğü (kişinin şubeleri yeter)
 */
export function asistanKanaliAcik(kanal: AsistanKanali, kisi: KapsamKisisi, subeler: readonly Pick<BranchRow, "id" | "active" | "kind" | "businessType" | "currency">[]): boolean {
  if (!kapsamliMi(kisi)) return true;
  const kafe = (b: (typeof subeler)[number]) => b.active && b.kind === "fiziksel" && isTuruOf(b.businessType) === "kafe" && (b.currency ?? VARSAYILAN_PARA_BIRIMI) === VARSAYILAN_PARA_BIRIMI;
  return SINIRLI_KANALLAR[kanal] && subeler.some((b) => kisi.subeKapsami!.includes(b.id) && kafe(b));
}

/** Aracın sınıfı: yüzeylerinkiyle aynı (yonetici-kapsami.ts); `kapali` sınırlı yöneticiye hiç açılmaz */
export type AracKapsami = YuzeySinifi | "kapali";

/** Bütün sınıflar, dardan genişe: birden çok kartlı araç en darını alır */
export const ARAC_KAPSAMLARI = ["kapali", "isletme", "sube", "kendi", "genel"] as const satisfies readonly AracKapsami[];

/** Kapının okuduğu araç tanımı (AssistantTool, ToolDef ve SesAraci taşır) */
export interface KapsamliArac {
  name: string;
  kapsam: AracKapsami;
}

/** Kartın çağırdığı eylemin sınıfı (`dosya.ts:işlev`, op-contract.ts › OP_META.action); kaydı yoksa kapalı */
export function eylemKapsami(action: string): AracKapsami {
  const anahtar = `src/server/actions/${action.replace(":", "#")}`;
  return Object.hasOwn(KAPSAMLI_EYLEMLER, anahtar) ? KAPSAMLI_EYLEMLER[anahtar] : "kapali";
}

/** İşlem aracının kapsamı: kartlarının (tek kart ya da grup) en darı; kartı olmayan ya da tanınmayan kartlı araç kapalı */
export function kartlarinKapsami(kartlar: readonly OpName[]): AracKapsami {
  const siniflar = kartlar.map((k): AracKapsami => (Object.hasOwn(OP_META, k) ? eylemKapsami(OP_META[k].action) : "kapali"));
  return ARAC_KAPSAMLARI.find((s) => siniflar.includes(s)) ?? "kapali";
}

/**
 * İlk sürümde şubelerle sınırlı yöneticiye açılacak araçlar. İşletme geneli araçlar (cari, katalog, Paraşüt, komisyon), hatırlatıcı,
 * fatura, kasadan alım, personel ve Tükendi kartları, çok adımlı plan, hafıza ve rehberler bütün Türk lirası şubeleri onunsa da
 * yok. Yeni araç kendiliğinden girmez
 */
export const SINIRLI_ARACLAR: ReadonlySet<string> = new Set([
  // Onay kartları
  "zayi_ikram_ekle",
  "sayim_miktari",
  "mal_girisi_ekle",
  "vardiya_hucre_yaz",
  "vardiya_hafta_yaz",
  "vardiya_hafta_kopyala",
  "vardiya_gun_bosalt",
  "kasadan_cikan_ekle",
  "harcama_ekle",
  // Okumalar (yazılı asistan ve Claude bağlantısı)
  "ay_ozeti",
  "odemeler",
  "kasa_raporlari",
  "zayi_ikram",
  "karaoke_ozeti",
  "gun_sonu",
  "gunluk_satislar",
  "asilpos_durumu",
  "menu_durumu",
  "vardiya",
  "bugun_ozeti",
  "bekleyen_isler",
  "stok_tahmini",
  "stok_durumu",
  "stok_donemi",
  "stok_hareketleri",
  "kasadan_cikanlar",
  "gunluk_ciro_kiyas",
  // Yalnız sesli kanalın okumaları
  "gelir_gider",
  "faturalar",
  "kacak_kayip",
  "hammadde_stok",
  "zayi",
  "onaylar_bekleyen",
  "hatirlaticilar",
  "ozel_gunler",
  "neden_dustu",
]);

/**
 * Araç bu kişiye açık mı. Bütün şubeleri gören yönetici ve müdürde kapsam sorulmaz (onların listesini rol kurar); sınırlı
 * yöneticide aracın sınıfı ona açık (yuzeyAcik) VE araç ilk sürümün listesinde olmalı. Kişi okunamadıysa kapalı
 */
export function aracAcik(arac: KapsamliArac, kisi: KapsamKisisi | null | undefined): boolean {
  if (!kisi) return false;
  if (!kapsamliMi(kisi)) return true;
  return arac.kapsam !== "kapali" && yuzeyAcik(kisi, arac.kapsam) && SINIRLI_ARACLAR.has(arac.name);
}
