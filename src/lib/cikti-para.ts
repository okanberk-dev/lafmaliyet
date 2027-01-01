/**
 * Ekran dışı çıktıların para birimi boyutu (P6; plan: AsilPOS deposunun docs/09-KENYA-PERAKENDE.md §5.1; docs/SUBE.md ›
 * Tümü ve para birimi › Ekran dışı çıktılar). Ekranların karşılığı src/lib/ekran-para.ts'tedir (P3): bu kayıt e-postalar,
 * Claude bağlantısının (MCP) ve panel asistanının araçları, asistanın işlem kartları, indirilen dosyalar ve cihaz
 * bildirimleri içindir. Panel bugün her tutarı Türk lirasıyla yazar; para birimi Türk lirası olmayan bir şube (Nairobi,
 * KES) açıldığında bu çıktılar biçimleyiciye kademeli geçecek (P8: gün sonu e-postası, zil ve asistanın tutar metinleri;
 * P10: raporlar). Geçiş sürerken hiçbir çıktı o şubenin tutarını "₺" ile yazmasın diye her çıktı üç sınıftan birindedir:
 *
 *   parasiz  Tutar taşımaz (vardiya, kontrol listesi, panel rehberi, arama, tahmini stok). Her şubede açık.
 *   para     Tutar taşır ve henüz biçimleyiciye geçmedi. Yabancı para birimli şubenin KAPSAMINDA (şube seçili ya da araç o
 *            şubeyi adıyla soruyor) AÇIKÇA KAPALI: tutar yerine tek, kararlı metin döner (`paraKapaliMetni`; MCP ve asistan
 *            aracında `{ kapsam, kapali }` yanıtı, işlem kartında aracın sonucu, dosyada ekranda bağlantı yerine metin ve
 *            uçta 409, e-postada gönderilmez ve bildirim günlüğüne yazılır).
 *   hazir    Biçimleyiciye geçti; yabancı şubede açık: kasa raporu e-postası ve deneme e-postası (P8a), gün sonu e-postası
 *            ve asistanın bugun_ozeti, bekleyen_isler, gun_sonu araçları (P8); hazır ekranların okuma araçları ay_ozeti,
 *            kasa_raporlari, gunluk_satislar, asilpos_durumu ve sesli asistanın gelir_gider, kacak_kayip (kafede yalnız
 *            miktar; mağazada tutar da, şubenin parasıyla: PN13), zayi, hatirlaticilar araçları (PN08); sabah ve haftalık özet (PN09: yabancı şubenin ayrı
 *            e-postası, şubenin parasıyla).
 *            Çıktıyı biçimleyiciye geçiren iş (P8, P10) onu buraya taşır: kapı tek yerdedir (`yabanciKapsamKapali`),
 *            çağıranların hiçbiri değişmez.
 *
 * "Tümü" ve işletme geneli çıktı (sabah ve haftalık özet, "Tümü" dosyası) yalnız ana para birimindeki şubeleri toplar ve
 * listeler (P4: toplamaSubeleri, paraBranchWhere); yabancı şubenin tutarı orada hiç görünmez, kapı "Tümü"de hiçbir şeyi
 * kapatmaz.
 * Para DIŞI bilgi (personel, vardiya, kontrol listesi, denetim kaydı) "Tümü"de yabancı şubeyi göstermeye devam eder.
 *
 * Kayıtta olmayan çıktı yoktur: Claude bağlantısının ve asistanın her aracı, her işlem kartı, belge döndüren her uç ve
 * e-posta ya da bildirim gönderen her dosya buradadır (tests/cikti-para.test.ts tarar; yeni araç ya da uç kayda girmeden
 * eklenemez). Saf: veritabanına ve Next'e bağlı değil.
 */

import { type BranchRow, type BranchScope, anaParaSubesi, tumuMu } from "./branches";
import { CIKTI_ADI_EN, ciktiHata } from "./cikti-hata-metin";
import type { Dil } from "./dil";

export type CiktiParaSinifi = "parasiz" | "para" | "hazir";

/** Çıktının türü: kapalı metnin fiili ("verilmiyor" ya da işlem kartında "hazırlanamıyor") */
export type CiktiTuru = "eposta" | "arac" | "islem" | "dosya" | "bildirim";

export interface CiktiParaKaydi {
  /** Kapalı metindeki ad, cümle içi yazımla ("ay özeti", "kasadan çıkan kartı") */
  ad: string;
  tur: CiktiTuru;
  sinif: CiktiParaSinifi;
  /**
   * Çıktının şube kapsamı yoktur (işletme geneli: haftalık özet, Paraşüt'ün bekleyen ürünleri) ya da yalnız ana para
   * birimindeki şubeleri toplar. Kapı yabancı şube kapsamında yine kapatır (o kapsamda işletme geneli Türk lirası verisi
   * şubenin görünümüne girmez; P4 sharedShownFor)
   */
  isletmeGeneli?: true;
  /** Kayıt neden bu sınıfta ve hangi iş açacak (belge ve inceleme için; kapalı metne girmez) */
  not?: string;
}

const para = (ad: string, tur: CiktiTuru, not?: string, isletmeGeneli?: true): CiktiParaKaydi => ({ ad, tur, sinif: "para", ...(not ? { not } : {}), ...(isletmeGeneli ? { isletmeGeneli } : {}) });
const parasiz = (ad: string, tur: CiktiTuru, not?: string): CiktiParaKaydi => ({ ad, tur, sinif: "parasiz", ...(not ? { not } : {}) });
const hazir = (ad: string, tur: CiktiTuru, not?: string): CiktiParaKaydi => ({ ad, tur, sinif: "hazir", ...(not ? { not } : {}) });

/**
 * Ekran dışı çıktıların kaydı. Anahtar: `eposta:<ad>`, `arac:<araç adı>` (Claude bağlantısı ve panel asistanı aynı aracı
 * paylaşır; sesli asistan da), `islem:<işlem adı>` (asistanın onay kartı), `dosya:<uç yolu>`, `bildirim:<dosya>` (cihaz
 * bildirimi ve sistem e-postası gönderen dosyalar)
 */
export const CIKTI_PARA_SINIFI = {
  // ---- E-postalar
  "eposta:sabah-ozeti": hazir("sabah özeti", "eposta", "PN09. Türk lirası grupları ana para birimindeki kasalarla (değişmez); yabancı şubeye bağlı alıcı o şubenin ayrı e-postasını şubenin parasıyla alır, yalnız o para biriminde açık ekranların bölümleriyle (ozet-para.ts)"),
  "eposta:haftalik-ozet": hazir("haftalık özet", "eposta", "PN09. İşletme geneli özet yalnız ana para birimi (toplamaSubeleri; değişmez); her yabancı kasa için yöneticilere ayrı özet, şubenin parasıyla ve açık ekranların kaynaklarıyla (kasa, kontrol)"),
  "eposta:kasa-raporu": hazir("kasa raporu e-postası", "eposta", "P8a. Raporun şubesinin para biriminde (emailReport › subeninParasi; KES tam şilin)"),
  "eposta:gun-sonu": hazir("gün sonu e-postası", "eposta", "P8. Gün sonu, personelin gün sonu, banka POS ve fotoğraf e-postası şubenin para biriminde (subeParasi). P12: yabancı şubenin günü kabul edilir (GUN_KABUL_PARA_BIRIMLERI), e-posta gider; Pavo ve yazarkasa gelmediyse boşluk diye yazılmaz"),
  "eposta:deneme": parasiz("deneme e-postası", "eposta", "Örnek satır; şubenin verisi yok"),

  // ---- Claude bağlantısının araçları (asistan da kullanır: src/server/mcp/tools.ts)
  "arac:ay_ozeti": hazir("ay özeti", "arac", "PN08. Yabancı şubede Genel bakış ve Gelir-gider'in rakamları (yabanci-ay.ts): KDV hariç ciro ülkenin oranıyla, kayıtlı giderlerle kâr; Türkiye'nin cevabı değişmez"),
  "arac:urun_karliligi": para("ürün kârlılığı", "arac"),
  "arac:zam_etkisi": para("zam etkisi", "arac"),
  "arac:tedarikci_ozeti": para("tedarikçi özeti", "arac"),
  "arac:odemeler": para("ödemeler listesi", "arac"),
  "arac:kasa_raporlari": hazir("kasa raporları", "arac", "PN08. Hesap satırları kapsamın para biriminde (cashReportSummary › para)"),
  "arac:ara": parasiz("arama", "arac", "Ad, tür ve bağlantı; tutar yok"),
  "arac:zayi_ikram": hazir("zayi ve ikram özeti", "arac", "AsilPOS satırının menü değeri ve kasanın ödenmez tutarı şubenin para biriminde; yabancı şubede malzeme maliyeti yok (Zayi & ikram ekranı gibi)"),
  "arac:karaoke_ozeti": para("karaoke özeti", "arac", "Karaoke Türkiye'nin ekranıdır: rezervasyon tutarları Türk lirası"),
  "arac:hammadde_fiyat_gecmisi": para("hammadde fiyat geçmişi", "arac", "Hammaddenin fiyatı ortak ve Türk lirası"),

  // ---- Panel asistanının öteki okuma araçları
  "arac:panel_rehberi": parasiz("panel rehberi", "arac", "Belgelerden metin; rakam yok"),
  "arac:parasut_bekleyenler": para("Paraşüt'te bekleyen ürünler", "arac", "Son birim fiyat; Paraşüt faturaları Türk lirasıdır", true),
  "arac:gun_sonu": hazir("gün sonu özeti", "arac", "P8. Satır başına şubenin para biriminde (diffWord, pavoView); kaynak metninde Türk lirası bugünkü gibi, öbür para birimi kodla"),
  "arac:gunluk_satislar": hazir("günlük satışlar", "arac", "PN08. Satışlar ekranının satırları, KDV dahil; kaynak metni öbür para birimini kodla söyler"),
  "arac:asilpos_durumu": hazir("AsilPOS durumu", "arac", "PN08. Son günlerin Z toplamları şubenin kasasının; kaynak metni öbür para birimini kodla söyler"),
  "arac:menu_durumu": parasiz("menü durumu", "arac", "Tükendi ve kasaya işlenecek fiyat sayısı; tutar yok"),
  "arac:vardiya": parasiz("vardiya", "arac", "Para dışı: Tümü'de bütün şubeler"),
  "arac:bugun_ozeti": hazir("Bugün özeti", "arac", "P8. Bugün ekranıyla aynı: okumanın kapsamının para biriminde, kapalı ekrana giden satır düşer (acikIsler)"),
  "arac:bekleyen_isler": hazir("bekleyen işler", "arac", "P8. Zilin satırları: satırın şubesinin para biriminde, kapalı ekrana giden satır düşer"),
  "arac:stok_tahmini": parasiz("tahmini stok", "arac", "Miktar ve gün; tutar yok. Tümü'de soru ana para birimindeki kasalarla (tahmin ekranı gibi)"),
  "arac:stok_durumu": para("stok durumu", "arac", "Defterin değeri; kapı yalnız yöneticinin görünümünde (müdür ve personel ad ve durum görür, tutar yok). Mağazanın yanıtı az kalan ürünün adı ve adedi, tutarsız"),
  "arac:stok_donemi": para("stok dönemi", "arac", "Dönemin değeri ve mal girişleri"),
  "arac:stok_hareketleri": para("stok hareketleri", "arac", "Mal girişinin tutarı; kapı yalnız yöneticinin görünümünde (müdür ve personelin listesinde tutar yok)"),
  "arac:kasadan_cikanlar": hazir("kasadan çıkanlar", "arac", "Kasa ekranının satırları, şubenin para biriminde; faturası gelmeyenler yalnız Türk lirası şubesinde"),
  "arac:komisyon_kanallari": para("komisyon ve hakediş", "arac", "Komisyon & hakediş Türkiye'nin ekranıdır: faturalar ve hakediş Türk lirası"),
  "arac:gunluk_ciro_kiyas": hazir("günlük ciro ve kıyas", "arac", "Genel bakış'ın günlük cirosu, şubenin para biriminde; Tümü ana para birimindeki kasalar"),
  "arac:bugunun_icgoruleri": hazir("içgörüler", "arac", "Genel bakış'ın İçgörüler kartı; notlar şubenin para biriminde yazılır"),
  "arac:islem_rehberi": parasiz("işlem rehberi", "arac"),

  // ---- Sesli asistanın kendi araçları (src/server/asistan-ses/ek-araclar.ts)
  "arac:gelir_gider": hazir("gelir-gider özeti", "arac", "PN08. Yabancı şubede ay ay KDV hariç ciro, kayıtlı giderler ve kâr; mal maliyeti yok (ek-okuyucular › aylar)"),
  "arac:faturalar": para("faturalar", "arac", "Faturalar Türk lirasıdır", true),
  "arac:receteler": para("reçeteler", "arac", "Maliyet ve fiyat"),
  "arac:kacak_kayip": hazir(
    "kaçak ve kayıp raporu",
    "arac",
    "PN08. Yabancı kafede yalnız miktarlar: kalemin tutarı hammaddenin Türk lirası fiyatıyla olduğu için verilmez (tutarsiz). Mağazada (PN13) ürünlerin adet farkı ve tutar ürünün alış maliyetiyle, şubenin para biriminde (alt birimden ana birime), yalnız yöneticiye; kişi adı yok (sayımı yapan ve onaylayan okunmaz)",
  ),
  "arac:hammadde_stok": parasiz("hammadde stoğu", "arac", "Miktar; tutar yok"),
  "arac:zayi": hazir("zayi ve ikram", "arac", "PN08. Bu kanalda yalnız kayıt sayısı ve miktar; tutar yok"),
  "arac:onaylar_bekleyen": parasiz("bekleyen onaylar", "arac", "Tür, sayı ve gün; tutar yok"),
  "arac:hatirlaticilar": hazir("ödeme hatırlatıcıları", "arac", "PN08. Yabancı şubede yalnız şubenin kendi hatırlatıcıları (işletme geneli Türk lirası olanlar okunmaz)"),
  "arac:ozel_gunler": parasiz("özel günler", "arac"),
  "arac:neden_dustu": para("ciro düşüşü açıklaması", "arac"),
  "arac:fiyat_onerisi": para("fiyat önerisi", "arac", "Türkiye'nin menüsü ve fiyatı"),

  // ---- Asistanın işlem kartları (src/server/assistant-ops/preview.ts)
  "islem:urun_tukendi_yap": parasiz("Tükendi kartı", "islem"),
  "islem:urun_satisa_ac": parasiz("satışa açma kartı", "islem"),
  "islem:parasut_urun_bagla": para("Paraşüt ürünü bağlama kartı", "islem", "Birim fiyat ve hammadde fiyatı", true),
  "islem:hatirlatici_ekle": para("hatırlatıcı kartı", "islem", "Ödemeler ekranı yabancı şubede kapalı; yazım da reddeder (saveReminder › paraAcikOlmali)"),
  "islem:hatirlatici_odendi": para("ödendi kartı", "islem", "Ödemeler ekranı yabancı şubede kapalı; Türkiye kapsamından adıyla seçilen yabancı şube hatırlatıcısı da (hatırlatıcının şubesiyle kapı)"),
  "islem:fatura_odendi": para("fatura ödendi kartı", "islem", "Fatura işletme geneli ya da Türk lirası şubesinin (P3)", true),
  "islem:tedarikci_odemesi_ekle": para("tedarikçi ödemesi kartı", "islem", undefined, true),
  "islem:hammadde_fiyati_degistir": para("hammadde fiyatı kartı", "islem", "Hammadde fiyatı işletme geneli (Türk lirası)", true),
  "islem:urun_fiyati_degistir": para("ürün fiyatı kartı", "islem", "Menü ve fiyat Türkiye'nin; kasaları ana para birimindeki kasalar"),
  "islem:kasadan_cikan_ekle": hazir(
    "kasadan çıkan kartı",
    "islem",
    "PN10. Kasa raporu hazır ekran: kart şubenin para biriminde; kesirsiz para biriminde küsurat, seçimin para biriminden başka şube ve fiş fotoğrafı reddedilir (yazım da şubenin para birimiyle: saveCashOut › kayitParasi)",
  ),
  "islem:harcama_ekle": hazir(
    "harcama kartı",
    "islem",
    "PN10. Aylık harcamalar hazır ekran: kart şubenin para biriminde; yabancı şubede işletme geneli (Türk lirası) kayıt, başka para birimli şube, küsurat ve fiş fotoğrafı reddedilir (yazım da: saveExpenseEntry › ayniParaKaydi)",
  ),
  "islem:zayi_ikram_ekle": para("zayi ve ikram kartı", "islem", "Maliyet tutarı; ürün ve hammadde kataloğu Türkiye'nin (Türk lirası reçete maliyeti)"),
  "islem:mal_girisi_ekle": para("mal girişi kartı", "islem", "Tutar ve birim fiyat; Mal girişi ekranı yabancı şubede kapalı"),
  "islem:vardiya_hucre_yaz": parasiz("vardiya kartı", "islem"),
  "islem:vardiya_hafta_yaz": parasiz("haftalık vardiya kartı", "islem"),
  "islem:vardiya_hafta_kopyala": parasiz("vardiya kopyalama kartı", "islem"),
  "islem:vardiya_gun_bosalt": parasiz("vardiya boşaltma kartı", "islem"),
  "islem:personel_ise_giris": para("işe giriş kartı", "islem", "Maaşlar ekranı yabancı şubede kapalı; yazım da reddeder (hireStaff › paraAcikOlmali)"),
  "islem:personel_bitis_ayi": para("işten çıkış kartı", "islem", "Bordro maliyeti; Maaşlar ekranı yabancı şubede kapalı (endStaff › paraAcikOlmali)"),
  "islem:personel_ucret_degistir": para("ücret kartı", "islem", "Maaşlar ekranı yabancı şubede kapalı; yazım da reddeder (setStaffPay › paraAcikOlmali)"),
  "islem:recete_degisikligi_oner": para("reçete önerisi kartı", "islem", "Birim maliyet ve kâr: ürün ve hammadde kataloğu Türkiye'nin (Türk lirası reçete maliyeti)"),
  "islem:sayim_miktari": para("sayım kartı", "islem", "Tutar yok ama Stok sayımı ekranı yabancı şubede kapalı; yazım da reddeder (saveStockCounts › ekranAcikOlmali)"),
  "islem:hatirlatici_duzenle": para("hatırlatıcı düzenleme kartı", "islem", "Ödemeler ekranı yabancı şubede kapalı; Türkiye kapsamından adıyla seçilen yabancı şube hatırlatıcısı da (hatırlatıcının şubesiyle kapı)"),
  "islem:hatirlatici_ertele": para("hatırlatıcı erteleme kartı", "islem", "Tutar gösterir; hatırlatıcının şubesiyle kapı (postponeReminder para birimine bakmaz)"),
  "islem:hatirlatici_kapat": para("hatırlatıcı kapatma kartı", "islem", "Tutar gösterir; hatırlatıcının şubesiyle kapı (setReminderActive para birimine bakmaz)"),
  "islem:sabit_giderden_hatirlatici": para("sabit gider hatırlatıcısı kartı", "islem", "Ödemeler ekranı yabancı şubede kapalı; giderin şubesiyle kapı (yazım da reddeder: addFixedExpenseReminder)"),
  "islem:fatura_vadesi_ertele": para("fatura vadesi kartı", "islem", "Fatura Türk lirasıdır", true),
  "islem:fatura_vadesi_ayarla": para("fatura vadesi kartı", "islem", "Fatura Türk lirasıdır", true),
  "islem:fatura_kategorisi": para("fatura kategorisi kartı", "islem", "Fatura Türk lirasıdır", true),
  "islem:fatura_kontrol_edildi": para("fatura kontrol kartı", "islem", "Fatura Türk lirasıdır", true),
  "islem:kasadan_alim_gidere_yaz": para("kasadan alımı gidere yazma kartı", "islem", "Faturası beklenen alım yalnız Türk lirası şubesinde izlenir; satırın şubesiyle kapı (yazım da reddeder)"),
  "islem:kasadan_alim_listeden_cikar": para("kasadan alımı listeden çıkarma kartı", "islem", "Faturası beklenen alım yalnız Türk lirası şubesinde izlenir; satırın şubesiyle kapı"),
  "islem:tedarikci_borcu_ekle": para("tedarikçi borcu kartı", "islem", undefined, true),
  "islem:faturasiz_alim_odendi": para("faturasız alım ödendi kartı", "islem", undefined, true),
  "islem:faturasiz_alim_ertele": para("faturasız alım vadesi kartı", "islem", undefined, true),
  "islem:faturasiz_alim_vadesi": para("faturasız alım vadesi kartı", "islem", undefined, true),
  "islem:faturasiz_alim_bekle": para("gelmeyen fatura uyarısı kartı", "islem", undefined, true),
  "islem:aday_fatura_ayri_alim": para("aday fatura kartı", "islem", undefined, true),
  "islem:kasa_satiri_ayri_tut": para("kasa satırını ayrı tutma kartı", "islem", "Tedarikçi hesabı yalnız Türk lirası; satırın şubesiyle kapı"),
  "islem:urun_kapali_tut": parasiz("ürünü kapalı tutma kartı", "islem"),
  "islem:zam_uyarisini_kapat": para("zam uyarısı kartı", "islem", "Fiyat ve maliyet: ürün kataloğu Türkiye'nin (Türk lirası)"),
  "islem:urun_ac": para("yeni ürün kartı", "islem", "Menü ve fiyat Türkiye'nin"),
  "islem:hammadde_tahmini": para("hammadde kartı", "islem", "Hammadde kataloğu işletme geneli (Türk lirası)", true),
  "islem:hammadde_aktiflik": para("hammadde kartı", "islem", "Hammadde kataloğu işletme geneli (Türk lirası)", true),
  "islem:hammadde_bilgisi_duzenle": para("hammadde kartı", "islem", "Hammadde kataloğu işletme geneli (Türk lirası)", true),
  "islem:hammadde_ac": para("yeni hammadde kartı", "islem", "Hammadde kataloğu işletme geneli (Türk lirası)", true),
  "islem:fiyat_onerisini_onayla": para("fiyat önerisi kartı", "islem", "Hammadde fiyatı işletme geneli (Türk lirası)", true),
  "islem:fiyat_onerisini_reddet": para("fiyat önerisi kartı", "islem", "Hammadde fiyatı işletme geneli (Türk lirası)", true),
  "islem:fiyat_kararini_geri_al": para("fiyat önerisi kartı", "islem", "Hammadde fiyatı işletme geneli (Türk lirası)", true),
  "islem:fatura_okut": para("fatura okuma kartı", "islem", "Hammadde fiyatı işletme geneli (Türk lirası)", true),
  "islem:parasut_hammadde_degil": para("Paraşüt ürünü kartı", "islem", "Fatura Türk lirasıdır", true),
  "islem:nakit_bakiye": para("nakit planı kartı", "islem", "Bakiye firmanın planınındır (Türk lirası)", true),
  "islem:nakit_tahmin_kalemi": para("nakit planı kartı", "islem", "Tahmin ayarı firmanın planınındır (Türk lirası)", true),
  "islem:hakedis_ay_kaydi": para("hakediş kartı", "islem", "Komisyon kanalları işletme geneli (Türk lirası)", true),
  "islem:gelir_gider_hucresi": para("Gelir-gider kartı", "islem", "Elle yazılan satırlar işletme geneli (Türk lirası)", true),
  "islem:ay_notu": parasiz("ay notu kartı", "islem"),
  "islem:sabit_gider_kaydet": para("sabit gider kartı", "islem", "Kalemin şubesiyle kapı; yabancı şubenin kalemi ekrandan"),
  "islem:sabit_gider_bitir": para("sabit gider kartı", "islem", "Kalemin şubesiyle kapı; yabancı şubenin kalemi ekrandan"),
  "islem:yatirim_kaydi": para("yatırım kartı", "islem", "Yatırımın şubesiyle kapı; yabancı şubenin kaydı ekrandan"),
  "islem:kasa_epostasini_yeniden_gonder": parasiz("kasa raporu e-postası kartı", "islem"),
  "islem:kritik_stok_esigi": parasiz("kritik eşik kartı", "islem"),
  "islem:faturanin_geldigi_sube": para("faturanın şubesi kartı", "islem", "Fatura Türk lirasıdır", true),
  "islem:alim_yok_isaretle": para("alım yok kartı", "islem", "Tutarlılık firmanın raporudur (Türk lirası)", true),
  "islem:bulgu_yaz": para("bulgu kartı", "islem", "Tutarlılık firmanın raporudur (Türk lirası)", true),
  "islem:bulgu_cozuldu": para("bulgu kartı", "islem", "Tutarlılık firmanın raporudur (Türk lirası)", true),
  "islem:kontrol_maddesi_yanitla": parasiz("kontrol maddesi kartı", "islem"),
  "islem:kontrol_listesi_ac": parasiz("kontrol listesi kartı", "islem"),
  "islem:kontrol_listesi_duzenle": parasiz("kontrol listesi kartı", "islem"),
  "islem:kontrol_listesi_etkinlik": parasiz("kontrol listesi kartı", "islem"),
  "islem:kontrol_maddesi_kaydet": parasiz("liste maddesi kartı", "islem"),
  "islem:kontrol_maddesi_tasi": parasiz("liste maddesi kartı", "islem"),
  "islem:kontrol_maddesi_geri_ekle": parasiz("liste maddesi kartı", "islem"),
  "islem:karaoke_sayaci_baslat": para("karaoke kartı", "islem", "Karaoke ekranı karaokenin şubesinin para kapısıyla (P3); kart da öyle"),
  "islem:karaoke_uzat": para("karaoke kartı", "islem", "Karaoke ekranı karaokenin şubesinin para kapısıyla (P3); kart da öyle"),
  "islem:karaoke_bitir": para("karaoke kartı", "islem", "Karaoke ekranı karaokenin şubesinin para kapısıyla (P3); kart da öyle"),
  "islem:hatirlaticim_kaydet": parasiz("kişisel hatırlatıcı kartı", "islem"),
  "islem:hatirlaticim_tamamla": parasiz("kişisel hatırlatıcı kartı", "islem"),
  "islem:hatirlaticim_ertele": parasiz("kişisel hatırlatıcı kartı", "islem"),
  "islem:sube_gorunumu": parasiz("şube görünümü kartı", "islem"),
  "islem:site_satislarini_yenile": parasiz("site satışları kartı", "islem"),
  "islem:aylik_ayar_degistir": para("ay bazlı ayar kartı", "islem", "Ayın net kârı (Türk lirası, Tümü); ayarlar işletme geneli", true),

  // ---- Belge döndüren uçlar (src/app/api)
  "dosya:/api/export": hazir(
    "dışa aktarım dosyası",
    "dosya",
    "PN10. Yabancı şubenin dosyası ayrı kitap (src/app/api/export/yabanci-kitap.ts): yalnız hazır ekranların sekmeleri, şubenin para biriminde; Türkiye'nin kitabı değişmez",
  ),
  "dosya:/api/export/rapor": hazir("rapor dosyası", "dosya", "Raporlar ekranlarının dışa aktarılan dosyası; uç raporun ekran kaydına bakar (paraKapaliHatasi): yabancı şubede yalnız o para biriminde açık rapor, şubenin parasıyla"),
  "dosya:/api/muhasebe/paket": para("muhasebe paketi", "dosya", "Perakende şubede ekranda zaten gizli (KP-10); uç da reddeder. PN10'da da kapalı (Türkiye muhasebesinin paketi)"),
  "dosya:/api/muhasebe/yabanci-aylik": hazir("aylık muhasebe dosyası", "dosya", "PN11 (KP-50). Yalnız para birimi Türk lirası olmayan tek şubenin, kendi para biriminde; Türk lirası şubesi ve Tümü uçta reddedilir"),
  "dosya:/api/magaza/etiket": hazir("raf ve ürün etiketi", "dosya", "KP-52. Yalnız perakende şubesinin; fiyat şubenin para biriminde ve kesriyle (src/lib/perakende/urun-metin.ts fiyatMetni)"),
  "dosya:/api/faturalar/[id]/belge": parasiz("faturanın belgesi", "dosya", "Faturanın kendi PDF'i ya da fotoğrafı; panel tutar yazmaz"),
  "dosya:/api/foto/[id]": parasiz("fotoğraf", "dosya"),
  "dosya:/api/kontrol/pdf": parasiz("kontrol listesi PDF'i", "dosya"),
  "dosya:/api/personel/belge/[id]": parasiz("personel belgesi", "dosya"),
  "dosya:/api/vardiya/pdf": parasiz("vardiya PDF'i", "dosya"),
  "dosya:/api/yedek": parasiz("yedek", "dosya", "Ham veritabanı yedeği: tutar biçimlenmez, para birimi satırın şubesinde"),
  "dosya:/api/yedek/kayitli": parasiz("kayıtlı yedek", "dosya", "Ham veritabanı yedeği"),

  // ---- E-posta ve cihaz bildirimi gönderen öteki dosyalar
  "bildirim:src/server/actions/cash-report.ts": hazir("kasa raporu deneme e-postası", "bildirim", "P8a. Kartın şubesinin para biriminde (sendCashTestEmail › subeninParasi)"),
  "bildirim:src/server/actions/invites.ts": parasiz("davet e-postası", "bildirim"),
  "bildirim:src/server/actions/push.ts": parasiz("deneme bildirimi", "bildirim"),
  "bildirim:src/server/asilpos/acilis.ts": parasiz("AsilPOS açılış e-postası", "bildirim"),
  "bildirim:src/server/asilpos/kurulum.ts": parasiz("AsilPOS kurulum e-postası", "bildirim"),
  "bildirim:src/server/auth/kilit-uyarisi.ts": parasiz("hesap kilidi e-postası", "bildirim", "Hesabın kilitlendiği yer ve saat; tutar yok"),
  "bildirim:src/server/auth/new-device.ts": parasiz("yeni cihaz e-postası", "bildirim"),
  "bildirim:src/server/auth/parola-kurtarma.ts": parasiz("parola kurtarma kodu kullanıldı e-postası", "bildirim", "Parolanın değiştiği saat ve kalan kod sayısı; tutar yok"),
  "bildirim:src/server/jobs/alerts.ts": parasiz("günlük işlerin uyarısı", "bildirim"),
  "bildirim:src/server/karaoke/no-show-push.ts": parasiz("karaoke misafiri gelmedi bildirimi", "bildirim", "Gün, saat, kişi sayısı ve işaretleyen; misafirin adı ve tutar yok"),
  "bildirim:src/server/karaoke/reminders.ts": para("karaoke hatırlatması", "bildirim", "Yalnız karaoke özelliği olan şubede (Tuzla); perakende tipte karaoke yok (KP-10)"),
  "bildirim:src/server/karaoke/staff-mail.ts": parasiz("karaoke personel e-postası", "bildirim"),
  "bildirim:src/server/karaoke/sync.ts": parasiz("karaoke bildirimi", "bildirim"),
  "bildirim:src/server/mcp/notify.ts": parasiz("Claude bağlantısı bildirimi", "bildirim"),
  "bildirim:src/server/notify/checklist-alerts.ts": parasiz("kontrol listesi uyarısı", "bildirim"),
  "bildirim:src/server/notify/count-push.ts": parasiz("sayım hatırlatması", "bildirim"),
  "bildirim:src/server/notify/magaza-belge-push.ts": parasiz("mağaza belgesi onay bildirimi", "bildirim", "Mağazanın adı ve belge; tutar, beklenen, fark ve adet yok"),
  "bildirim:src/server/notify/reminder-push.ts": parasiz("kişisel hatırlatıcı özeti", "bildirim"),
  "bildirim:src/server/site-orders/sync.ts": parasiz("sipariş bildirimi", "bildirim", "Masa ve adet; tutar yok"),
  "bildirim:src/server/staff-requests/push.ts": parasiz("onay isteği bildirimi", "bildirim", "Yöneticiye isteğin başlığı, personele isteğinin sonucu (zilin başlığı, sabit gövde); tutar, ret notu ve neden yazılmaz"),
  "bildirim:src/server/stok-defteri-gunluk.ts": parasiz("stok defteri bildirimi", "bildirim", "Biten ve azalan malzeme; tutar yok"),
  "bildirim:src/server/vardiya/notify.ts": parasiz("vardiya bildirimi", "bildirim"),
} as const satisfies Record<string, CiktiParaKaydi>;

export type CiktiAdi = keyof typeof CIKTI_PARA_SINIFI;

/** Biçimleyiciye geçmiş çıktılar (yabancı şubenin para biriminde verilenler): kasa raporu, deneme ve gün sonu e-postası, asistanın ve sesli asistanın hazır ekranlara karşılık gelen okuma araçları */
export const CIKTI_HAZIR: readonly CiktiAdi[] = (Object.keys(CIKTI_PARA_SINIFI) as CiktiAdi[]).filter((k) => (CIKTI_PARA_SINIFI[k] as CiktiParaKaydi).sinif === "hazir");

const FIIL: Record<CiktiTuru, string> = { eposta: "verilmiyor", arac: "verilmiyor", islem: "hazırlanamıyor", dosya: "verilmiyor", bildirim: "verilmiyor" };

/**
 * Kapalı çıktının tek metni: "Nairobi başka para birimiyle (KES) çalışıyor; ay özeti henüz bu para biriminde verilmiyor."
 * Tutar, "₺" ve "TL" yazmaz (tests/cikti-para.test.ts). `dil`: metni ekranda ya da indirme ucunda okuyanın dili; asistan ve
 * Claude bağlantısı vermez (Türkçe)
 */
export function paraKapaliMetni(cikti: CiktiAdi, sube: Pick<BranchRow, "name" | "currency">, dil: Dil = "tr"): string {
  const k: CiktiParaKaydi = CIKTI_PARA_SINIFI[cikti];
  const [ad, fiil] = dil === "en" ? [CIKTI_ADI_EN[cikti] ?? "this output", "isn’t available"] : [k.ad, FIIL[k.tur]];
  return ciktiHata(dil).kapali(sube.name, sube.currency ?? null, ad, fiil);
}

/**
 * TEK OKUMA NOKTASI: çıktı bu kapsamda kapalı mı. `kapsam` seçili kapsam ya da çıktının okuduğu şube (araç şubeyi adıyla
 * sorduysa o şubenin kimliği). Kapalıysa kullanıcıya dönük metin, değilse null. "Tümü", online kanal, ana para birimli
 * şube (Tuzla, Marina) ve kütükte olmayan kimlik null verir (asıl doğrulamayı çıktının kendisi yapar); yabancı para
 * birimli şubede yalnız "parasiz" ve "hazir" çıktı açık. P8 ve P10 bir çıktıyı açarken yalnız kaydını "hazir" yapar
 */
export function yabanciKapsamKapali(cikti: CiktiAdi, kapsam: BranchScope | null | undefined, branches: readonly Pick<BranchRow, "id" | "name" | "currency">[], dil: Dil = "tr"): string | null {
  if (!kapsam || tumuMu(kapsam)) return null;
  const sube = branches.find((b) => b.id === kapsam);
  if (!sube || anaParaSubesi(sube)) return null;
  const k: CiktiParaKaydi = CIKTI_PARA_SINIFI[cikti];
  return k.sinif === "para" ? paraKapaliMetni(cikti, sube, dil) : null;
}

/** Kapalı çıktının MCP ve asistan yanıtı: kapsam ve metin, hiçbir tutar yok (model `kapali`yı kullanıcıya aktarır) */
export function kapaliYanit(kapsam: string, metin: string): { kapsam: string; kapali: string } {
  return { kapsam, kapali: metin };
}
