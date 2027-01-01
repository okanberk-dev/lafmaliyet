import type { Role } from "@/lib/constants";
import { can, type Capability } from "@/lib/roles";

/*
 * Asistanın (ElevenLabs ajanı) okuma araçlarının rol matrisi (docs/ASISTAN-SES.md › Rol matrisi; EL1 planı §5). Saf:
 * testler doğrudan okur. İzin ayrı bir tabloda değil, panelin yetenek tablosundadır (src/lib/roles.ts › can): her araç
 * bir yeteneğe bağlanır, rolün o yeteneği yoksa araç 403. Tabloda olmayan araç yoktur (uç 404 döner).
 *
 * - Kasa rakamları (bugünün dışında): "kasa.rakam" (yönetici, müdür kendi şubesi).
 * - Bugün ekranı ve zil: "rapor.sube" / "onay" (yönetici, müdür kendi şubesi).
 * - Stok, menü, vardiya: "isletme.yonet" (yönetici, müdür kendi şubesi).
 * - Gelir-gider özeti ve arama: "muhasebe.oku" (yalnız yönetici).
 * - Ürün kârlılığı, zam etkisi (maliyet), AsilPOS bağlantısı (Ayarlar kartı): "yonetim" (yalnız yönetici).
 * - Personel (staff): hiçbir yetenek burada personele açık değil; asistan personelde kapalı.
 * - Maaş, kişisel ücret, PIN ve fiyat yazma aracı listede yok (ASLA_VERILMEYEN; testle kilitli). Tek yazma aracı
 *   `fiyat_onerisi` (SES_YAZMA_ARACLARI): yalnız Onaylar'a öneri satırı yazar, fiyatı değiştirmez.
 * - PEL-4'ün okuma araçları (plan §3.4): gelir-gider ve faturalar "muhasebe.oku"; reçete ve kaçak raporu "yonetim"
 *   (Kaçak ve Kayıp önleme ekranları müdüre kapalı; kişi bazında kayıp önleme bu kanalda hiç yok); eldeki stok ve zayi
 *   "isletme.yonet"; bekleyen onaylar, hatırlatıcılar ve özel günler "onay"; "neden düştü" "kasa.rakam".
 * - İlk sürüm dar (plan §3.6; sahibin "ilk sürümde az araç" kararı 4): ödemeler, tedarikçi ayrıntısı ve nakit planı
 *   (odemeler, tedarikci_ozeti, nakit_plani) bu kanalda YOK, Claude Panel asistanında ve ekranda kalır (PANELDE_KALAN; uç
 *   404, ElevenLabs tanımında yok). Nakit planının kalemleri maaş ödemelerini taşır ve izin listesinde değil (PEL-4).
 */

export interface SesAracKurali {
  /** Aracın bağlı olduğu yetenek */
  yetenek: Capability;
  /** Planın §5 satırı (belge ve test için) */
  grup: string;
}

export const SES_OKUMA_ARACLARI = {
  bugun_ozeti: { yetenek: "rapor.sube", grup: "Bugün ve günlük işler" },
  gunluk_satislar: { yetenek: "kasa.rakam", grup: "Günlük satış ve kasa rakamları" },
  gun_sonu: { yetenek: "kasa.rakam", grup: "Günlük satış ve kasa rakamları" },
  kasa_raporlari: { yetenek: "kasa.rakam", grup: "Günlük satış ve kasa rakamları" },
  asilpos_durumu: { yetenek: "yonetim", grup: "Kasa bağlantısı (Ayarlar)" },
  menu_durumu: { yetenek: "isletme.yonet", grup: "Stok, menü, vardiya" },
  vardiya: { yetenek: "isletme.yonet", grup: "Stok, menü, vardiya" },
  stok_tahmini: { yetenek: "isletme.yonet", grup: "Stok, menü, vardiya" },
  bekleyen_isler: { yetenek: "onay", grup: "Bekleyen onaylar ve hatırlatıcılar" },
  ay_ozeti: { yetenek: "muhasebe.oku", grup: "Gelir-gider özeti ve arama" },
  ara: { yetenek: "muhasebe.oku", grup: "Gelir-gider özeti ve arama" },
  urun_karliligi: { yetenek: "yonetim", grup: "Ürün kârlılığı, maliyet, zam etkisi" },
  zam_etkisi: { yetenek: "yonetim", grup: "Ürün kârlılığı, maliyet, zam etkisi" },
  // PEL-4: eksik okuma araçları (plan §3.4; src/server/asistan-ses/ek-araclar.ts)
  gelir_gider: { yetenek: "muhasebe.oku", grup: "Gelir-gider özeti ve arama" },
  faturalar: { yetenek: "muhasebe.oku", grup: "Gelir-gider özeti ve arama" },
  receteler: { yetenek: "yonetim", grup: "Ürün kârlılığı, maliyet, zam etkisi" },
  kacak_kayip: { yetenek: "yonetim", grup: "Ürün kârlılığı, maliyet, zam etkisi" },
  hammadde_stok: { yetenek: "isletme.yonet", grup: "Stok, menü, vardiya" },
  zayi: { yetenek: "isletme.yonet", grup: "Stok, menü, vardiya" },
  onaylar_bekleyen: { yetenek: "onay", grup: "Bekleyen onaylar ve hatırlatıcılar" },
  hatirlaticilar: { yetenek: "onay", grup: "Bekleyen onaylar ve hatırlatıcılar" },
  ozel_gunler: { yetenek: "onay", grup: "Bekleyen onaylar ve hatırlatıcılar" },
  neden_dustu: { yetenek: "kasa.rakam", grup: "Günlük satış ve kasa rakamları" },
} as const satisfies Record<string, SesAracKurali>;

/**
 * Bu kanalın TEK yazma aracı (PEL-4; plan §3.4, §6): `fiyat_onerisi` yalnız Onaylar'a bir öneri satırı yazar
 * (src/server/fiyat-onerileri.ts), ürünün fiyatını DEĞİŞTİRMEZ. Kapı bu listedeki araca yalnız tanımı `yazma: true`
 * taşıyorsa izin verir; listede olmayan araç `yazma` taşıyorsa 404 (testle kilitli). Fiyat yazan araç yok (ASLA_VERILMEYEN)
 */
export const SES_YAZMA_ARACLARI = {
  fiyat_onerisi: { yetenek: "onay", grup: "Fiyat önerisi (Onaylar'a)" },
} as const satisfies Record<string, SesAracKurali>;

export type SesOkumaAracAdi = keyof typeof SES_OKUMA_ARACLARI;
export type SesYazmaAracAdi = keyof typeof SES_YAZMA_ARACLARI;
export type SesAracAdi = SesOkumaAracAdi | SesYazmaAracAdi;

const SES_ARACLARI: Readonly<Record<SesAracAdi, SesAracKurali>> = { ...SES_OKUMA_ARACLARI, ...SES_YAZMA_ARACLARI };

/** Araçların sabit sırası (ElevenLabs tanımı ve uç aynı listeyi kullanır): önce okuma, en sonda tek yazma aracı */
export const SES_ARAC_ADLARI = Object.keys(SES_ARACLARI) as SesAracAdi[];

/**
 * Ajana HİÇBİR ZAMAN verilmeyecek araçlar (plan §3.4): fiyat yazma, maaş ve kişisel ücret, onay kartlı yazma araçları,
 * işlem rehberi. Listede adı geçmesi yeter: testler SES_OKUMA_ARACLARI ile kesişmediğini denetler.
 */
export const ASLA_VERILMEYEN = [
  "urun_fiyati_degistir",
  "hammadde_fiyati_degistir",
  "urun_tukendi_yap",
  "urun_satisa_ac",
  "fatura_odendi",
  "tedarikci_odemesi_ekle",
  "harcama_ekle",
  "vardiya_hucre_yaz",
  "vardiya_hafta_yaz",
  "vardiya_hafta_kopyala",
  "vardiya_gun_bosalt",
  "hatirlatici_ekle",
  "hatirlatici_odendi",
  "zayi_ikram_ekle",
  "kasadan_cikan_ekle",
  "parasut_urun_bagla",
  // Personel ve reçete kartları (AS1-5): onay kartlı yazma, kişiye bağlı ücret
  "personel_ise_giris",
  "personel_bitis_ayi",
  "personel_ucret_degistir",
  "recete_degisikligi_oner",
  // Sayım satırı ve ay bazlı ayar kartları (AS1-6): onay kartlı yazma; ses kanalına yazma aracı eklenmez
  "sayim_miktari",
  "aylik_ayar_degistir",
  // Var olan hatırlatıcı, fatura ve kasadan alım kartları (T24): araç adları ve gruplu araçların işlemleri
  "hatirlatici_duzenle",
  "hatirlatici_islemi",
  "hatirlatici_ertele",
  "hatirlatici_kapat",
  "sabit_giderden_hatirlatici",
  "fatura_islemi",
  "fatura_vadesi_ertele",
  "fatura_vadesi_ayarla",
  "fatura_kategorisi",
  "fatura_kontrol_edildi",
  "kasa_satiri_islemi",
  "kasadan_alim_gidere_yaz",
  "kasadan_alim_listeden_cikar",
  "tedarikci_borcu_ekle",
  "faturasiz_alim_islemi",
  "faturasiz_alim_odendi",
  "faturasiz_alim_ertele",
  "faturasiz_alim_vadesi",
  "faturasiz_alim_bekle",
  "aday_fatura_ayri_alim",
  "kasa_satiri_ayri_tut",
  "urun_islemi",
  "hammadde_islemi",
  "fiyat_onerisi_islemi",
  "urun_kapali_tut",
  "zam_uyarisini_kapat",
  "urun_ac",
  "hammadde_tahmini",
  "hammadde_aktiflik",
  "hammadde_bilgisi_duzenle",
  "hammadde_ac",
  "fiyat_onerisini_onayla",
  "fiyat_onerisini_reddet",
  "fiyat_kararini_geri_al",
  "fatura_okut",
  "parasut_hammadde_degil",
  // Nakit planı, ay kaydı, sabit gider, yatırım ve kasa e-postası kartları (T25 2. bölüm)
  "nakit_plani_islemi",
  "ay_islemi",
  "giderler_islemi",
  "nakit_bakiye",
  "nakit_tahmin_kalemi",
  "hakedis_ay_kaydi",
  "gelir_gider_hucresi",
  "ay_notu",
  "sabit_gider_kaydet",
  "sabit_gider_bitir",
  "yatirim_kaydi",
  "kasa_epostasini_yeniden_gonder",
  // Kritik eşik, faturanın şubesi, "Alım yok (0)" ve bulgu kartları (T25 3. bölüm)
  "bulgu_islemi",
  "kritik_stok_esigi",
  "faturanin_geldigi_sube",
  "alim_yok_isaretle",
  "bulgu_yaz",
  "bulgu_cozuldu",
  // Kontrol listesi, karaoke ve kişisel hatırlatıcı kartları (T25, § 2.8)
  "kontrol_listesi_islemi",
  "karaoke_islemi",
  "hatirlaticim_islemi",
  "kontrol_maddesi_yanitla",
  "kontrol_listesi_ac",
  "kontrol_listesi_duzenle",
  "kontrol_listesi_etkinlik",
  "kontrol_maddesi_kaydet",
  "kontrol_maddesi_tasi",
  "kontrol_maddesi_geri_ekle",
  "karaoke_sayaci_baslat",
  "karaoke_uzat",
  "karaoke_bitir",
  "hatirlaticim_kaydet",
  "hatirlaticim_tamamla",
  "hatirlaticim_ertele",
  "sube_gorunumu",
  "site_satislarini_yenile",
  // Panel asistanının hafızası (docs/ASISTAN-ISLEMLER.md § 1.21): bu kanal hafızaya yazmaz ve hafızayı okumaz
  "hafiza_ekle",
  "islem_rehberi",
  "maas",
  "maaslar",
  "personel_ucret",
] as const;

/**
 * Panel asistanında ve ekranda kalan, bu kanalda OLMAYAN okuma araçları (ilk sürüm dar; plan §3.6): ödeme listesi, nakit
 * planı ve tedarikçi ayrıntısı. Testler SES_OKUMA_ARACLARI ile kesişmediğini ve uçta 404 olduğunu denetler
 */
export const PANELDE_KALAN = ["odemeler", "tedarikci_ozeti", "nakit_plani"] as const;

export function sesAraciMi(ad: string): ad is SesAracAdi {
  return Object.hasOwn(SES_ARACLARI, ad);
}

/** Bu kanalın yazma aracı mı (yalnız fiyat_onerisi) */
export function sesYazmaAraciMi(ad: string): ad is SesYazmaAracAdi {
  return Object.hasOwn(SES_YAZMA_ARACLARI, ad);
}

/** Rol bu aracı kullanabilir mi (tabloda olmayan araç ve rol için hayır) */
export function sesAraciIzinli(rol: Role | null | undefined, ad: string): boolean {
  return sesAraciMi(ad) && can(rol, SES_ARACLARI[ad].yetenek);
}
