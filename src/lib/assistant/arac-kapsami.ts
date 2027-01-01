/*
 * Asistan aracının şube kapsamı ve sınırlı yöneticinin tek kapısı (T37; docs/ROLLER.md › Şubelerle sınırlı yönetici), saf.
 * Yazılı asistanın, Claude bağlantısının ve sesli kanalın her aracı `kapsam` taşır (tip zorunlu tutar;
 * tests/asistan-arac-kapsami.test.ts). İşlem kartınınki elle yazılmaz: kartın çağırdığı eylemin KAPSAMLI_EYLEMLER'deki
 * sınıfından gelir, kaydı olmayan eylem `kapali`. `kapsam` hiçbir modele gitmez.
 *
 * Asistan şubelerle sınırlı yöneticiye bugün KAPALIDIR (uçlar onu baştan reddeder). `aracAcik` tek kuraldır: yazılı asistanda hem
 * araç listesi kurulurken hem araç çalıştırılırken sorulur (src/server/ai/arac-kapisi.ts); Claude bağlantısı ve sesli kanal ona
 * açılırken aynı kapıdan geçecek.
 */

import { KAPSAMLI_EYLEMLER, kapsamliMi, yuzeyAcik, type KapsamKisisi, type YuzeySinifi } from "@/lib/yonetici-kapsami";

import { OP_META } from "./op-contract";
import type { OpName } from "./op-specs";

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
