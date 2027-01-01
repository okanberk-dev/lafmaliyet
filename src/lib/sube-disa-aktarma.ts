/**
 * Şubenin kayıtlarının dışa aktarması (docs/SUBE.md › Şube işlemleri › Dışa aktarma; uç src/app/yonetim/sube-kayitlari/route.ts,
 * okuyucu src/server/sube-disa-aktarma.ts). Silmeden önce ekranın ilk adımı: şubenin bütün kayıtları tek JSON dosyasında.
 * Saf: tablo listesi, çıkarılan sütunlar ve dosya adı burada; tests/sube-disa-aktarma.test.ts doğrudan çalıştırır, kapsamı
 * tests/sube-disa-aktarma-db.test.ts veritabanının yabancı anahtarlarına karşı denetler.
 *
 * Dosya: `{ surum: 1, olusturuldu, sube, tablolar: { <tablo>: [satırlar] }, satirSayilari, durum, tamam }`. Satırlar
 * veritabanının sütun adlarıyla (snake_case). Sırlar dosyaya girmez (`CIKARILAN_SUTUNLAR` ve `GIZLI_SUTUN_DESENI`): kasa anahtarı (şube ayarının şifreli
 * alanları), platform anahtarları, kurulum kodunun özeti ve mühürlü kopyası, parola özeti, iki adımlı doğrulamanın sırrı ve
 * kurtarma kodları; fatura belgesinin dosyası da (ikili veri, Paraşüt'te ve panelde durur) girmez.
 */

/** Dosya biçiminin sürümü (alan eklenirse artar) */
export const DISA_AKTARMA_SURUMU = 1;

/**
 * Bir tablonun şubeye ait satırları:
 * - `sutun`: sütunlardan biri şubenin kimliği (birden çoksa VEYA: faturanın şubesi ya da Paraşüt hesabı);
 * - `asistan-isi`: sütunu şubenin kimliği; kişisel hatırlatıcı kartı ve onu taşıyan plan hariç (KISISEL_KART_ONEKI);
 * - `dizi`: dizi sütunu şubenin kimliğini içeriyor (bildirim alıcısının şubeleri);
 * - `cocuk`: yabancı anahtarı listedeki bir ebeveyn tablonun şubeye ait satırına gidiyor (kasa raporunun fotoğrafları…);
 * - `elle-hucre`: Gelir-gider'e elle yazılmış hücre, şubenin sabit giderine adıyla bağlı (sube-kapali-ay.ts subeninElleHucreleri);
 * - `urun-esleme`: Paraşüt ürün anahtarı şubenin hesabının önekini taşıyor (`p:<hesap>:…`, productKeyFor).
 */
export type DisaAktarmaKosulu =
  | { tur: "sutun"; sutunlar: readonly string[] }
  | { tur: "asistan-isi"; sutun: string }
  | { tur: "dizi"; sutun: string }
  | { tur: "cocuk"; sutun: string; ebeveyn: string; ebeveynSutun: string }
  | { tur: "elle-hucre" }
  | { tur: "urun-esleme"; sutun: string };

export interface DisaAktarmaTablosu {
  tablo: string;
  kosul: DisaAktarmaKosulu;
}

/**
 * Kişisel hatırlatıcı kartlarının ad öneki (`hatirlaticim_kaydet` …). Müdürün kartı şubesiyle yazılır ama başlığı ve notu
 * kişinindir: user_reminders gibi şubenin dosyasına girmez
 */
export const KISISEL_KART_ONEKI = "hatirlaticim_";

const sutun = (tablo: string, ...sutunlar: string[]): DisaAktarmaTablosu => ({ tablo, kosul: { tur: "sutun", sutunlar } });
const cocuk = (tablo: string, sutunAdi: string, ebeveyn: string, ebeveynSutun = "id"): DisaAktarmaTablosu => ({ tablo, kosul: { tur: "cocuk", sutun: sutunAdi, ebeveyn, ebeveynSutun } });

/**
 * Dosyanın tabloları, yazılış sırasıyla: önce şube satırının kendisi, sonra şubeye yabancı anahtar ya da şube sütunu taşıyan
 * her tablo, en sonda bunların çocukları (silmede düşen ya da önce silinmesi gereken satırlar). Kullanıcı hesaplarının
 * çocukları (oturum belirteçleri, bildirim abonelikleri) dosyaya girmez: hesap şubeyle silinmez, şubesiz kalır
 */
export const DISA_AKTARMA_TABLOLARI: readonly DisaAktarmaTablosu[] = [
  sutun("branches", "id"),
  // Şubeye yabancı anahtar ya da şube sütunu taşıyan tablolar (ada göre)
  sutun("activity_log", "branch_id"),
  sutun("asilpos_day_ends", "branch_id"),
  sutun("asilpos_installs", "branch_id"),
  { tablo: "assistant_ops", kosul: { tur: "asistan-isi", sutun: "branch" } },
  sutun("assistant_standing", "branch"),
  sutun("branch_settings", "branch_id"),
  sutun("cash_counts", "branch_id"),
  sutun("cash_outs", "branch_id"),
  sutun("cash_reports", "branch_id"),
  sutun("checklist_runs", "branch_id"),
  sutun("checklist_templates", "branch_id"),
  sutun("expense_entries", "branch_id"),
  sutun("fiyat_onerileri", "kapsam"),
  sutun("fixed_expenses", "branch_id"),
  sutun("investments", "branch_id"),
  sutun("invoices", "branch_id", "parasut_account"),
  sutun("magaza_depo_bolumleri", "branch_id"),
  sutun("magaza_depolari", "branch_id"),
  sutun("magaza_stok_belgeleri", "branch_id"),
  sutun("magaza_stok_bolum_hareketleri", "branch_id"),
  sutun("magaza_stok_ozetleri", "branch_id"),
  sutun("magaza_stok_raf_kayitlari", "branch_id"),
  sutun("modpos_cash_sheets", "branch_id"),
  sutun("modpos_import_days", "branch_id"),
  sutun("modpos_imports", "branch_id"),
  sutun("months", "branch_id"),
  sutun("notification_log", "branch_id"),
  { tablo: "notification_recipients", kosul: { tur: "dizi", sutun: "branch_ids" } },
  sutun("parasut_sync_runs", "account"),
  { tablo: "parasut_product_links", kosul: { tur: "urun-esleme", sutun: "product_key" } },
  sutun("perakende_ice_aktarmalar", "branch_id"),
  sutun("perakende_urun_gecmisi", "branch_id"),
  sutun("perakende_urunler", "branch_id"),
  sutun("pos_daily_sales", "branch_id"),
  sutun("pos_day_reports", "branch_id"),
  sutun("pos_day_revisions", "branch_id"),
  sutun("pos_marks", "branch_id"),
  sutun("pos_platform_keys", "branch_id"),
  sutun("pos_platform_state", "branch_id"),
  sutun("pos_stale", "branch_id"),
  sutun("reminders", "branch_id"),
  sutun("sale_item_branch_prices", "branch_id"),
  sutun("sale_item_branches", "branch_id"),
  sutun("sales_lines", "branch_id"),
  sutun("setting_versions", "branch_id"),
  sutun("shifts", "branch_id"),
  sutun("special_days", "branch_id"),
  sutun("staff", "branch_id"),
  sutun("stock_count_zero_fills", "branch_id"),
  sutun("stock_counts", "branch_id"),
  sutun("stock_entries", "branch_id"),
  sutun("stock_extras", "branch_id"),
  sutun("stock_invoice_accepts", "branch_id"),
  sutun("stock_ledger_moves", "branch_id"),
  sutun("stock_ledger_opening_additions", "branch_id"),
  sutun("stock_ledger_periods", "branch_id"),
  sutun("stock_ledger_reseals", "branch_id"),
  sutun("stock_thresholds", "branch_id"),
  sutun("suppliers", "default_branch_id"),
  // Yöneticinin şube kapsamı: bu şubeyle sınırlı yöneticilerin satırları (docs/ROLLER.md › Şubelerle sınırlı yönetici)
  sutun("user_branch_scopes", "branch_id"),
  sutun("users", "branch_id"),
  sutun("waste_entries", "branch_id"),
  // Çocuklar: kasa raporunun fotoğraf ve düzeltme satırları, kontrol listesinin cevapları ve maddeleri, sabit giderin
  // sürümleri ve elle yazılmış hücreleri, faturanın alt satırları, stok belgesinin satırları, içe aktarmanın ürünleri, personelin avans, belge ve
  // sürümleri, kasadan çıkana bağlı cari kaydı
  cocuk("cash_report_photos", "report_id", "cash_reports"),
  cocuk("cash_report_revisions", "report_id", "cash_reports"),
  cocuk("checklist_answers", "run_id", "checklist_runs"),
  cocuk("checklist_items", "template_id", "checklist_templates"),
  cocuk("fixed_expense_versions", "fixed_expense_id", "fixed_expenses"),
  { tablo: "pnl_entries", kosul: { tur: "elle-hucre" } },
  cocuk("ingredient_price_holds", "invoice_id", "invoices"),
  cocuk("invoice_documents", "invoice_id", "invoices"),
  cocuk("invoice_readings", "invoice_id", "invoices"),
  cocuk("parasut_bill_lines", "invoice_id", "invoices"),
  cocuk("supplier_allocations", "invoice_id", "invoices"),
  cocuk("magaza_stok_belge_satirlari", "belge_id", "magaza_stok_belgeleri"),
  cocuk("magaza_stok_cihazlari", "belge_id", "magaza_stok_belgeleri"),
  cocuk("magaza_stok_okutmalari", "belge_id", "magaza_stok_belgeleri"),
  cocuk("perakende_ice_aktarma_urunleri", "aktarma_id", "perakende_ice_aktarmalar"),
  cocuk("staff_advances", "staff_id", "staff"),
  cocuk("staff_documents", "staff_id", "staff"),
  cocuk("staff_versions", "staff_id", "staff"),
  cocuk("supplier_entries", "cash_out_id", "cash_outs"),
];

/**
 * Dosyaya girmeyen sütunlar (tablo → sütunlar): sırlar ve ikili dosya. Değer yerine satırda hiç yer almaz
 */
export const CIKARILAN_SUTUNLAR: Readonly<Record<string, readonly string[]>> = {
  // Kasa anahtarı ve öbür gizli alanlar şifreli olarak burada (src/server/branch-settings.ts › seal)
  branch_settings: ["secrets"],
  // Yemek kartı ve sipariş platformlarının anahtarları (mühürlü)
  pos_platform_keys: ["sealed"],
  // Kurulum kodunun özeti ve mühürlü kopyası
  asilpos_installs: ["token_hash", "token_sealed"],
  // Parola özeti, iki adımlı doğrulamanın sırrı ve kurtarma kodları, parola kurtarma kodları
  users: ["password_hash", "totp_secret", "recovery_codes", "password_recovery_codes"],
  // Fatura belgesinin dosyası (ikili veri; belgenin adı ve türü kalır)
  invoice_documents: ["data"],
};

/**
 * Güvenlik ağı: adı sır gibi olan sütun listede olmasa da dosyaya girmez. `sealed_at` ve `sealed_by` sır değil, stok
 * defterinin mühür anı ve mühürleyendir: yalnız bu iki ad serbest (`token_sealed`, `sealed` mühürlü sırdır)
 */
export const GIZLI_SUTUN_DESENI = /(password|secret|token|totp|recovery|sealed(?!_(?:at|by)$))/i;

/** Sütun dosyaya girer mi */
export function sutunDosyayaGirer(tablo: string, sutunAdi: string): boolean {
  return !(CIKARILAN_SUTUNLAR[tablo] ?? []).includes(sutunAdi) && !GIZLI_SUTUN_DESENI.test(sutunAdi);
}

/** Satırın dosyaya giren hâli: çıkarılan sütunlar yok, öbürleri olduğu gibi */
export function disaAktarmaSatiri(tablo: string, satir: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(satir)) if (sutunDosyayaGirer(tablo, k)) out[k] = v;
  return out;
}

/** İndirilen dosyanın adı: `sube-<kimlik>-<YYYY-MM-DD>.json` (gün `gun`; çağıran yerel günü verir) */
export function disaAktarmaDosyaAdi(id: string, gun: string): string {
  return `sube-${id}-${gun}.json`;
}

/** Bir okumada en çok bu kadar satır (büyük tabloda sayfalı okuma; yanıt akışla yazılır, bellekte toplanmaz) */
export const DISA_AKTARMA_SAYFA = 500;
