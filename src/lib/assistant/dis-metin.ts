/*
 * Araçların hangisi "dış metin" döndürür (saf; docs/ASISTAN-ISLEMLER.md § 1.3a). Dış metin, yöneticinin yazmadığı sözdür:
 * fatura ve tedarikçi satırı, Paraşüt, site ve AsilPOS'tan gelen ad, personelin yazdığı ad ya da açıklama. O yanıtta ya da
 * sohbetin geçmişinde okunduysa hiçbir iş kendiliğinden yapılmaz: metnin içindeki söz kişinin isteğinin yerine geçemesin.
 * Yalnız sayı, gün, şube adı, yöneticinin kendi kataloğu ve panelin sabit metni dönen araç dış metin okumaz.
 *
 * Yeni araç satırsız eklenemez: derleme düşer (anahtarlar aracMetin'in). Kararsızsanız `true` yazın.
 */

import type { aracMetin } from "@/components/panel/assistant/arac-metin";

import { isOpGrup, isOpName, PLAN_TOOL } from "./op-specs";

type AracAnahtari = keyof typeof aracMetin.tr;

export const DIS_METIN: { readonly [N in AracAnahtari]: boolean } = {
  // Okuma araçları
  ay_ozeti: true,
  urun_karliligi: false, // yöneticinin kataloğu
  zam_etkisi: false, // yöneticinin kataloğu
  tedarikci_ozeti: true,
  odemeler: true,
  kasa_raporlari: false, // sayılar ve şube adı
  ara: true,
  zayi_ikram: true,
  karaoke_ozeti: false, // yalnız sayılar
  hammadde_fiyat_gecmisi: false, // yöneticinin kataloğu; fatura satırı yok
  panel_rehberi: false, // panelin sabit metni
  parasut_bekleyenler: true,
  gun_sonu: true,
  gunluk_satislar: true,
  asilpos_durumu: true,
  menu_durumu: false, // yöneticinin menüsü: ürün adı, satışta mı, fiyat
  vardiya: false, // yöneticinin yazdığı ad ve saatler; not yok
  bugun_ozeti: true,
  bekleyen_isler: true,
  stok_tahmini: true,
  stok_durumu: true,
  stok_donemi: false, // durumlar ve günler
  stok_hareketleri: true,
  kasadan_cikanlar: true,
  komisyon_kanallari: false, // sayılar ve sabit kanal adı
  gunluk_ciro_kiyas: false, // sayılar ve şube adı
  bugunun_icgoruleri: true,
  islem_rehberi: false, // panelin sabit metni
  hafiza_ekle: false, // kişinin kendi hafızası
  // İşlem araçları: kartın kendisi kirlenmez, sonucunda dönen adaylar ve adlar sonraki turu kirletir
  urun_tukendi_yap: false,
  urun_satisa_ac: false,
  parasut_urun_bagla: true,
  hatirlatici_ekle: false,
  hatirlatici_odendi: false,
  fatura_odendi: true,
  tedarikci_odemesi_ekle: true,
  hammadde_fiyati_degistir: false,
  urun_fiyati_degistir: false,
  kasadan_cikan_ekle: true,
  harcama_ekle: true,
  zayi_ikram_ekle: false,
  mal_girisi_ekle: true,
  vardiya_hucre_yaz: false,
  vardiya_hafta_yaz: false,
  vardiya_hafta_kopyala: false,
  vardiya_gun_bosalt: false,
  personel_ise_giris: false,
  personel_bitis_ayi: false,
  personel_ucret_degistir: false,
  recete_degisikligi_oner: false,
  sayim_miktari: false,
  aylik_ayar_degistir: false,
  hatirlatici_duzenle: false,
  hatirlatici_islemi: false,
  hatirlatici_ertele: false,
  hatirlatici_kapat: false,
  sabit_giderden_hatirlatici: false,
  fatura_islemi: true,
  fatura_vadesi_ertele: true,
  fatura_vadesi_ayarla: true,
  fatura_kategorisi: true,
  fatura_kontrol_edildi: true,
  kasa_satiri_islemi: true,
  kasadan_alim_gidere_yaz: true,
  kasadan_alim_listeden_cikar: true,
  tedarikci_borcu_ekle: true,
  faturasiz_alim_islemi: true,
  faturasiz_alim_odendi: true,
  faturasiz_alim_ertele: true,
  faturasiz_alim_vadesi: true,
  faturasiz_alim_bekle: true,
  aday_fatura_ayri_alim: true,
  kasa_satiri_ayri_tut: true,
  urun_islemi: false,
  hammadde_islemi: false,
  fiyat_onerisi_islemi: true,
  urun_kapali_tut: false,
  zam_uyarisini_kapat: false,
  urun_ac: false,
  hammadde_tahmini: false,
  hammadde_aktiflik: false,
  hammadde_bilgisi_duzenle: false,
  hammadde_ac: false,
  fiyat_onerisini_onayla: true,
  fiyat_onerisini_reddet: true,
  fiyat_kararini_geri_al: true,
  nakit_plani_islemi: false,
  ay_islemi: false,
  giderler_islemi: false,
  nakit_bakiye: false,
  nakit_tahmin_kalemi: false,
  hakedis_ay_kaydi: false,
  gelir_gider_hucresi: false,
  ay_notu: false,
  sabit_gider_kaydet: false,
  sabit_gider_bitir: false,
  yatirim_kaydi: false,
  kasa_epostasini_yeniden_gonder: false,
  kritik_stok_esigi: false,
  faturanin_geldigi_sube: true,
  alim_yok_isaretle: false,
  bulgu_islemi: true, // bulguyu başka bir yönetici yazmış olabilir
  bulgu_yaz: true,
  bulgu_cozuldu: true,
  // Listeyi ve maddeyi yönetici yazar; personelin yanıtı ve notu araca dönmez (gunluk-onizleme.ts › yalnizKart)
  kontrol_listesi_islemi: false,
  kontrol_maddesi_yanitla: false,
  kontrol_listesi_ac: false,
  kontrol_listesi_duzenle: false,
  kontrol_listesi_etkinlik: false,
  kontrol_maddesi_kaydet: false,
  kontrol_maddesi_tasi: false,
  kontrol_maddesi_geri_ekle: false,
  karaoke_islemi: false, // yalnız saat ve süre; misafirin adı dönmez
  karaoke_sayaci_baslat: false,
  karaoke_uzat: false,
  karaoke_bitir: false,
  hatirlaticim_islemi: false, // kişinin kendi kaydı
  hatirlaticim_kaydet: false,
  hatirlaticim_tamamla: false,
  hatirlaticim_ertele: false,
  sube_gorunumu: false,
  site_satislarini_yenile: false,
  fatura_okut: true,
  parasut_hammadde_degil: true,
  cok_adimli_plan: true,
};

/** Araç çalıştıysa sonrası dış metinli mi; tabloda olmayan araç dış metin sayılır */
export const disMetinOkur = (name: string): boolean => (Object.hasOwn(DIS_METIN, name) ? DIS_METIN[name as AracAnahtari] : true);

/**
 * Dış metin döndüren OKUMA aracı mı: aynı turda çağrıldıysa o turun kartı da kirlidir. İşlem aracının döndürdüğü metin ise
 * yalnız sonraki turu kirletir (kart, sonucu modele dönmeden hazırlanmıştır)
 */
export const disMetinOkuyanVeri = (name: string): boolean => disMetinOkur(name) && !isOpName(name) && !isOpGrup(name) && name !== PLAN_TOOL;
