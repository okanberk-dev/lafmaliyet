import { KartReddi } from "@/lib/assistant/ask";
import { onizlemeMetin } from "@/lib/assistant/onizleme-metin";
import { OP_META } from "@/lib/assistant/op-contract";
import type { OpCard } from "@/lib/assistant/ops";
import { type OpName, TEK_BASINA } from "@/lib/assistant/op-specs";
import { ALL_BRANCHES } from "@/lib/branches";
import type { Dil } from "@/lib/dil";

import type { Plan } from "./types";

/*
 * Sesten gelen kart isteğinin ek denetimleri (docs/ASISTAN-SES.md › Sesle iş yapma). Ses kanalı hiçbir izni genişletmez, yalnız daraltır:
 *
 * - Maaş, ücret ve vardiya işinin kartı sesle açılmaz; kişiye bağlı tutar taşıyan başka kart da (maaşın nakit tahmini gibi).
 *   Tek kartta ve çok adımlı planın her adımında aynı denetim.
 * - Panelin şube görünümü sesle değişmez: görüşme tek şubeye bağlıdır, şube değişince açık kart ve birinci onay düşer.
 * - Deneme modunda kayıt yalnız deneme şubesine ya da işletme geneline yazılır; işletme geneli en az bir kez sorulur.
 *
 * Kanalı istemci söyler, kanıt değildir: bu denetim yetki değil, tutarın konuşmaya çıkmasını önleyen kilittir.
 */

export interface SesKanali {
  kanal?: "ses";
  /** Deneme modunun şubesi: başka şubenin kaydına kart açılmaz */
  yalnizSube?: string;
}

/**
 * Deneme modunda işin dokunduğu kaydın şubesi nereden okunur. Yeni iş satırsız eklenemez (derleme düşer):
 *
 * - `branch`: planın kendi şubesi (kartın yazdığı şube)
 * - `kayitSubesi`: planın şubesi kaydınkini söylemez (fatura, ödenen hatırlatıcı, şube değiştiren kart); önizleme `kayitSubesi`ni,
 *   şubeyi değiştiren kart `oburSube`yi de verir. Vermezse kart açılmaz
 * - `ortak`: kaydın şubesi yok, bütün işletmenin (menü, hammadde, tedarikçi hesabı, ayın ayarı)
 */
export const DENEME_SUBESI: Readonly<Record<OpName, "branch" | "kayitSubesi" | "ortak">> = {
  urun_tukendi_yap: "ortak",
  urun_satisa_ac: "ortak",
  urun_kapali_tut: "ortak",
  urun_fiyati_degistir: "ortak",
  urun_ac: "branch",
  zam_uyarisini_kapat: "ortak",
  recete_degisikligi_oner: "ortak",
  hatirlatici_ekle: "branch",
  hatirlatici_ertele: "branch",
  sabit_giderden_hatirlatici: "branch",
  hatirlatici_duzenle: "branch",
  hatirlatici_kapat: "branch",
  hatirlatici_odendi: "kayitSubesi",
  fatura_vadesi_ertele: "kayitSubesi",
  fatura_vadesi_ayarla: "kayitSubesi",
  faturasiz_alim_ertele: "ortak",
  faturasiz_alim_vadesi: "ortak",
  faturasiz_alim_bekle: "ortak",
  fatura_kontrol_edildi: "kayitSubesi",
  aday_fatura_ayri_alim: "ortak",
  fatura_kategorisi: "kayitSubesi",
  fatura_okut: "kayitSubesi",
  fatura_odendi: "kayitSubesi",
  tedarikci_odemesi_ekle: "ortak",
  tedarikci_borcu_ekle: "branch",
  faturasiz_alim_odendi: "ortak",
  kasa_satiri_ayri_tut: "branch",
  kasadan_alim_gidere_yaz: "branch",
  kasadan_alim_listeden_cikar: "branch",
  kasadan_cikan_ekle: "branch",
  harcama_ekle: "branch",
  kasa_epostasini_yeniden_gonder: "branch",
  sabit_gider_kaydet: "branch",
  sabit_gider_bitir: "branch",
  yatirim_kaydi: "branch",
  gelir_gider_hucresi: "ortak",
  hakedis_ay_kaydi: "ortak",
  nakit_bakiye: "ortak",
  nakit_tahmin_kalemi: "kayitSubesi",
  ay_notu: "branch",
  aylik_ayar_degistir: "ortak",
  faturanin_geldigi_sube: "kayitSubesi",
  bulgu_yaz: "ortak",
  bulgu_cozuldu: "ortak",
  hammadde_tahmini: "ortak",
  hammadde_bilgisi_duzenle: "ortak",
  hammadde_fiyati_degistir: "ortak",
  hammadde_aktiflik: "ortak",
  hammadde_ac: "ortak",
  parasut_urun_bagla: "ortak",
  parasut_hammadde_degil: "ortak",
  fiyat_onerisini_onayla: "ortak",
  fiyat_onerisini_reddet: "ortak",
  fiyat_kararini_geri_al: "ortak",
  zayi_ikram_ekle: "branch",
  mal_girisi_ekle: "branch",
  sayim_miktari: "branch",
  kritik_stok_esigi: "branch",
  alim_yok_isaretle: "ortak",
  kontrol_maddesi_yanitla: "branch",
  kontrol_listesi_ac: "branch",
  kontrol_listesi_duzenle: "kayitSubesi",
  kontrol_listesi_etkinlik: "branch",
  kontrol_maddesi_kaydet: "branch",
  kontrol_maddesi_tasi: "branch",
  kontrol_maddesi_geri_ekle: "branch",
  karaoke_sayaci_baslat: "branch",
  karaoke_uzat: "branch",
  karaoke_bitir: "branch",
  hatirlaticim_kaydet: "branch",
  hatirlaticim_tamamla: "branch",
  hatirlaticim_ertele: "branch",
  vardiya_hucre_yaz: "branch",
  vardiya_hafta_yaz: "branch",
  vardiya_hafta_kopyala: "branch",
  vardiya_gun_bosalt: "branch",
  personel_ise_giris: "branch",
  personel_bitis_ayi: "branch",
  personel_ucret_degistir: "branch",
  sube_gorunumu: "ortak",
  site_satislarini_yenile: "ortak",
};

/** Önizlemeden önce: ücret işi ve görüşmenin bağlı olduğu şube görünümü */
export function sesIsDenetimi(name: OpName, ctx: SesKanali, dil: Dil): void {
  if (ctx.kanal === "ses" && TEK_BASINA.has(name)) throw new KartReddi(onizlemeMetin(dil).red.sesGorunum);
  if (ctx.kanal === "ses" && OP_META[name].moneyPersonal) throw new KartReddi(onizlemeMetin(dil).red.sesUcret);
}

type SesPlani = Pick<Plan<unknown, unknown>, "branch" | "kayitSubesi" | "oburSube"> & { card: Pick<OpCard, "lines" | "money"> };

/** Önizlemeden sonra: kişiye bağlı satır ve deneme şubesi */
export function sesKartDenetimi(name: OpName, plan: SesPlani, ctx: SesKanali, dil: Dil): void {
  const { red } = onizlemeMetin(dil);
  const { card, branch, kayitSubesi, oburSube } = plan;
  if (ctx.kanal === "ses" && (card.lines.some((l) => l.personal) || card.money?.some((m) => m.personal))) throw new KartReddi(red.sesUcret);
  const { yalnizSube } = ctx;
  if (yalnizSube === undefined) return;
  // yönetici-kapsamı: kapali deneme şubesi yalnız sesli kanalda; o kanal sınırlı yöneticiye kapalı (islem.ts)
  const baska = [branch, kayitSubesi, oburSube].some((x) => x !== null && x !== undefined && x !== ALL_BRANCHES && x !== yalnizSube);
  if (baska || (DENEME_SUBESI[name] === "kayitSubesi" && kayitSubesi === undefined)) throw new KartReddi(red.denemeSubesi);
}

/**
 * Deneme modunda yalnız deneme şubesine yazdığı belli olmayan iş kendiliğinden yapılmaz; dönen, kartta yazan neden. Kişinin kendi
 * hatırlatıcısı hiçbir şubenin kaydı değildir: sorulmaz. Kaydın şubesi belliyse (Tuzla'nın faturası) kart "bütün şubeler" demez
 */
export function denemeNedeni(name: OpName, { branch, kayitSubesi }: Pick<SesPlani, "branch" | "kayitSubesi">, ctx: SesKanali): "butunSubeler" | "deneme" | null {
  if (ctx.yalnizSube === undefined || branch === ctx.yalnizSube || name === "hatirlaticim_kaydet") return null;
  return DENEME_SUBESI[name] === "kayitSubesi" && kayitSubesi === ctx.yalnizSube ? "deneme" : "butunSubeler";
}
