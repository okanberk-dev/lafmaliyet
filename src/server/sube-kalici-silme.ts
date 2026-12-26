import "server-only";

import { eq, inArray, sql, type SQL } from "drizzle-orm";

import { haberGunlukOneki } from "@/lib/az-kalan-haberi";
import { accountNs } from "@/lib/parasut/accounts";
import { RELEASED_DAYS } from "@/lib/photo-rules";
import { FATURA_ENGELI, KAPALI_AY_ENGELI } from "@/lib/sube-silme";
import { schema as s, type DB } from "@/server/db";
import { KALEM_ONEKI } from "@/server/notify/dile-gore";
import { kapsamliYonetici } from "@/server/notify/reachable";
import { staffDocKeys } from "@/server/staff-docs";
import { releasePhoto } from "@/server/storage/photos";
import { subeninIstekleri } from "@/server/staff-requests/branch";
import { releaseHeld } from "@/server/staff-requests/core";
import { BAGSIZ_SUBE_TABLOLARI, parasutHesabiniBirak, subeDurumunuSil, subeDurumuSayisi } from "@/server/sube-durumu";
import { subeninElleHucreleri, subeninKapaliAylari } from "@/server/sube-kapali-ay";

/*
 * Silinenler'deki şubeyi kalıcı silme (docs/SUBE.md › Kalıcı silme; eylemler src/server/actions/branches.ts purgePreview,
 * purgeBranch). Şubeye bağlı her (tablo, sütun) burada bir kez sınıflanır:
 *
 * - sil: şubenin kendi verisi; satırlar silinir. Kısıtlı (restrict / no action) çocuklar ebeveynlerinden önce: dizinin sırası
 *   silme sırasıdır (ör. stok belgesinin satırları belgeden, katalog geçmişi üründen önce).
 * - bosalt: kayıt kalır, şube bağı boşalır (tedarikçinin varsayılan şubesi, bildirim alıcısının şube listesi, personel
 *   hesabının şubesi; işlem geçmişi ve gönderim günlüğünde veritabanı kendisi boşaltır).
 * - engel: başka şubeye ya da işletme geneline dokunan kayıt ya da veritabanının silinmesine izin vermediği kayıt (sürekli stok
 *   defteri); varsa kalıcı silme yapılmaz ve ne yapılacağı söylenir. Kapanmış ayda para kaydı da engel (kaliciSilmeEngelleri).
 *
 * integration_state'in şube anahtarlı kayıtları (Paraşüt oturumu, kasa kaydı …) ayrı listede: src/server/sube-durumu.ts.
 *
 * Kapsam tests/sube-kalici-silme-db.test.ts'te pg_catalog'a karşı kilitli: şubeye yabancı anahtar veren ya da şube sütunu
 * taşıyan her tablo ve silinen tablolara yabancı anahtar veren her bağ burada olmalı (yeni tablo bir karar ister); silinen
 * tablolardan dışarı giden bağların hedefi de gerekçeli (DISARIYA_BAGLAR).
 */

export type KaliciSilmeIslemi = "sil" | "bosalt" | "engel";

/** Engel: sayısı sıfırdan büyükse kalıcı silme durur; metin ne yapılacağını söyler */
interface Engel {
  say: (id: string) => SQL;
  metin: (n: number) => string;
}

export interface KaliciSilmeKurali {
  /** Bağı taşıyan tablo ve sütun(lar); bileşik anahtar virgülle ("month,branch_id") */
  tablo: string;
  sutun: string;
  /** Bağın hedefi: "branches" ya da silinen bir tablo (çocuk bağı) */
  hedef: string;
  islem: KaliciSilmeIslemi;
  /** Bağ yabancı anahtar ya da şube sütunu değil, metnin içinde (`fixed:12`, `p:bodrum:34`): pg_catalog'dan türetilemez */
  metin?: true;
  /** Neden bu sınıf (belge ve inceleme için; ekrana çıkmaz) */
  neden: string;
  /** Etkilenecek satır sayısı (önizleme); yoksa sayılmaz */
  say?: (id: string) => SQL;
  /** Uygulanan yazım (silme ya da boşaltma); yoksa iş yok (veritabanı yapar ya da başka kural siler) */
  uygula?: (id: string) => SQL;
  /** Boşaltılan tablonun yine de silinen satırları (ör. asistanın onay bekleyen işlemi); boşaltmadan önce */
  silinen?: { say: (id: string) => SQL; uygula: (id: string) => SQL };
  /** Bu bağdaki engel (engel sınıfında zorunlu; sil ve bosalt sınıfında ek engel olabilir: ör. müdür hesabı) */
  engel?: Engel;
}

const t = (ad: string) => sql.identifier(ad);

/** Şubenin kendi satırları: `tablo.sutun = şube` */
function subeSil(tablo: string, neden: string, sutun = "branch_id", engel?: Engel): KaliciSilmeKurali {
  return {
    tablo,
    sutun,
    hedef: "branches",
    islem: "sil",
    neden,
    say: (id) => sql`select count(*)::int as n from ${t(tablo)} where ${t(sutun)} = ${id}`,
    uygula: (id) => sql`delete from ${t(tablo)} where ${t(sutun)} = ${id}`,
    engel,
  };
}

/** Şube sütunu olmayan çocuk: ebeveyni şubenin satırıysa silinir */
function ebeveynSil(tablo: string, sutun: string, hedef: string, neden: string, ebeveynSutun = "id"): KaliciSilmeKurali {
  const kosul = (id: string) => sql`${t(sutun)} in (select ${t(ebeveynSutun)} from ${t(hedef)} where branch_id = ${id})`;
  return {
    tablo,
    sutun,
    hedef,
    islem: "sil",
    neden,
    say: (id) => sql`select count(*)::int as n from ${t(tablo)} where ${kosul(id)}`,
    uygula: (id) => sql`delete from ${t(tablo)} where ${kosul(id)}`,
  };
}

/**
 * Kendi şube sütunu olan çocuğun ebeveyn bağı: aynı şubenin satırını tablonun kendi kuralı siler; başka şubenin satırı bu
 * şubenin kaydına bağlıysa engel
 */
function caprazEngel(tablo: string, sutun: string, hedef: string, metin: (n: number) => string, cocukSube: SQL = sql`c.branch_id`): KaliciSilmeKurali {
  return {
    tablo,
    sutun,
    hedef,
    islem: "engel",
    neden: "başka şubenin satırı bu şubenin kaydına bağlıysa durur; aynı şubeninkini tablonun kendi kuralı siler",
    engel: {
      say: (id) =>
        sql`select count(*)::int as n from ${t(tablo)} c where c.${t(sutun)} in (select id from ${t(hedef)} where branch_id = ${id}) and ${cocukSube} is distinct from ${id}`,
      metin,
    },
  };
}

/** Şubenin kendi satırı olduğu hâlde silinemeyen tablo (veritabanı silmeyi reddeder): satırı varsa engel */
function defterEngeli(tablo: string, metin: (n: number) => string): KaliciSilmeKurali {
  return {
    tablo,
    sutun: "branch_id",
    hedef: "branches",
    islem: "engel",
    neden: "yalnız eklenir: veritabanı tetikleyicisi silmeyi ve değiştirmeyi reddeder",
    engel: { say: (id) => sql`select count(*)::int as n from ${t(tablo)} where branch_id = ${id}`, metin },
  };
}

/** Veritabanının ON DELETE SET NULL'u: kayıt kalır, bağ boşalır (sayı yalnız bilgi) */
function veritabaniBosaltir(tablo: string, sutun: string, hedef: string, neden: string, say?: (id: string) => SQL): KaliciSilmeKurali {
  return { tablo, sutun, hedef, islem: "bosalt", neden, say };
}

/**
 * Azalan ürün haberinin şube için gitmiş numaraları (`azkalan:<şube>:…`; bir dili yarım kalmış gönderimin kalem işareti de).
 * Numaralar kayıtla (`az_kalan:<şube>`) birlikte baştan başlar: kalsalardı aynı kimlikle açılan şubenin ilk haberleri gitmezdi
 */
const gitmisAzHaberi = (id: string) => sql`starts_with(regexp_replace(key, ${`^${KALEM_ONEKI}[0-9-]+:[0-9]+:`}, ''), ${haberGunlukOneki({ subeId: id })})`;

/**
 * Kalıcı silmenin kuralları; dizinin sırası uygulama sırasıdır (kısıtlı çocuk ebeveynden önce, şube satırı en sonda ayrıca).
 * Yeni şube tablosu ya da silinen tabloya yeni bağ: buraya bir satır ve tests/sube-kalici-silme-db.test.ts geçer
 */
export const KALICI_SILME_KURALLARI: readonly KaliciSilmeKurali[] = [
  // --- Engeller: başka şubeye ya da işletme geneline dokunan kayıtlar
  {
    tablo: "invoices",
    sutun: "branch_id",
    hedef: "branches",
    islem: "engel",
    neden: "fatura tedarikçinin carisine ve işletmenin vergi kayıtlarına bağlı: şubesi değiştirilir, silinmez",
    engel: {
      say: (id) => sql`select count(*)::int as n from invoices where branch_id = ${id}`,
      metin: FATURA_ENGELI.sube,
    },
  },
  {
    tablo: "invoices",
    sutun: "parasut_account",
    hedef: "branches",
    islem: "engel",
    neden: "Paraşüt hesabının şubesi: faturanın kaynağı, silinmez",
    engel: {
      say: (id) => sql`select count(*)::int as n from invoices where parasut_account = ${id} and branch_id is distinct from ${id}`,
      metin: FATURA_ENGELI.parasut,
    },
  },
  {
    tablo: "supplier_entries",
    sutun: "cash_out_id",
    hedef: "cash_outs",
    islem: "engel",
    neden: "kasadan ödenen cari kaydı tedarikçinin bakiyesini değiştirir (işletme geneli)",
    engel: {
      say: (id) => sql`select count(*)::int as n from supplier_entries where cash_out_id in (select id from cash_outs where branch_id = ${id})`,
      metin: (n) => `Bu şubenin kasasından ödenmiş ${n} tedarikçi kaydı var (Cari): ödemeyi kasadan çıkandan ayırın ya da silin`,
    },
  },
  {
    tablo: "branch_settings",
    sutun: "same_as",
    hedef: "branches",
    islem: "engel",
    neden: "başka şube bu şubenin ayarını kullanıyor",
    engel: {
      say: (id) => sql`select count(*)::int as n from branch_settings where same_as = ${id} and branch_id <> ${id}`,
      metin: (n) => `${n} ayar başka şubede bu şubenin ayarına bağlı ("… ile aynı"): o şubede ayrı ayara geçin`,
    },
  },
  // Sürekli stok defteri değişmez ve silinmez (docs/STOK-DEFTERI.md; veritabanı tetikleyicileri dönemi, hareketi, açılış ekini
  // ve yeniden mührü silmeyi reddeder): defteri olan şube kalıcı silinmez. Tetikleyiciyi aşmak sahibin kararı ister
  // (MANTIKSIZLAR.md)
  defterEngeli("stock_ledger_periods", (n) => `Bu şubenin stok defterinde ${n} dönem var: stok defteri değişmez ve silinmez, şube Silinenler'de kalır`),
  defterEngeli("stock_ledger_moves", (n) => `Bu şubenin stok defterinde ${n} hareket var: stok defteri değişmez ve silinmez`),
  defterEngeli("stock_ledger_opening_additions", (n) => `Bu şubenin stok defterinde ${n} açılış eki var: stok defteri değişmez ve silinmez`),
  defterEngeli("stock_ledger_reseals", (n) => `Bu şubenin stok defterinde ${n} yeniden mühür kaydı var: stok defteri değişmez ve silinmez`),
  caprazEngel("checklist_runs", "template_id", "checklist_templates", (n) => `Başka şube bu şubenin kontrol listesi şablonuyla ${n} liste açmış: o listeler önce silinmeli`),
  caprazEngel("perakende_urun_gecmisi", "urun_id", "perakende_urunler", (n) => `Başka şubenin ${n} ürün geçmişi satırı bu şubenin kataloğuna bağlı`),
  // Satırın katalog bağı kendi şubesinin ürününedir (src/server/perakende/gun-satiri.ts): başka şubenin satırı beklenmez
  caprazEngel("pos_daily_sales", "perakende_urun_id", "perakende_urunler", (n) => `Başka şubenin ${n} satış satırı bu şubenin kataloğuna bağlı`),
  caprazEngel(
    "magaza_stok_belge_satirlari",
    "urun_id",
    "perakende_urunler",
    (n) => `Başka şubenin stok belgesinde bu şubenin kataloğundan ${n} satır var`,
    sql`(select b.branch_id from magaza_stok_belgeleri b where b.id = c.belge_id)`,
  ),
  caprazEngel(
    "magaza_stok_okutmalari",
    "urun_id",
    "perakende_urunler",
    (n) => `Başka şubenin stok belgesinde bu şubenin kataloğundan ${n} okutma var`,
    sql`(select b.branch_id from magaza_stok_belgeleri b where b.id = c.belge_id)`,
  ),
  // Belgenin yeri ve transferin hedefi kendi şubesinin deposudur (veri katmanı denetler): başka şubenin belgesi beklenmez
  caprazEngel("magaza_stok_belgeleri", "depo_id", "magaza_depolari", (n) => `Başka şubenin ${n} stok belgesi bu şubenin deposuna bağlı`),
  caprazEngel("magaza_stok_belgeleri", "hedef_depo_id", "magaza_depolari", (n) => `Başka şubenin ${n} stok belgesi bu şubenin deposuna bağlı`),
  // Bölüm, onu kullanan belge, okutma ve bölüm hareketi aynı şubenindir (veri katmanı denetler)
  caprazEngel("magaza_depo_bolumleri", "depo_id", "magaza_depolari", (n) => `Başka şubenin ${n} bölümü bu şubenin deposuna bağlı`),
  caprazEngel("magaza_stok_belgeleri", "bolum_id", "magaza_depo_bolumleri", (n) => `Başka şubenin ${n} stok belgesi bu şubenin bölümüne bağlı`),
  caprazEngel(
    "magaza_stok_okutmalari",
    "bolum_id",
    "magaza_depo_bolumleri",
    (n) => `Başka şubenin stok belgesinde bu şubenin bölümünden ${n} okutma var`,
    sql`(select b.branch_id from magaza_stok_belgeleri b where b.id = c.belge_id)`,
  ),
  caprazEngel("magaza_stok_bolum_hareketleri", "bolum_id", "magaza_depo_bolumleri", (n) => `Başka şubenin ${n} bölüm hareketi bu şubenin bölümüne bağlı`),
  caprazEngel("magaza_stok_bolum_hareketleri", "urun_id", "perakende_urunler", (n) => `Başka şubenin ${n} bölüm hareketi bu şubenin kataloğuna bağlı`),
  caprazEngel("magaza_stok_bolum_hareketleri", "belge_id", "magaza_stok_belgeleri", (n) => `Başka şubenin ${n} bölüm hareketi bu şubenin stok belgesine bağlı`),
  // Ürünün yazılan yeri: ürün, depo ve belge aynı şubenindir (veri katmanı denetler)
  caprazEngel("magaza_stok_raf_kayitlari", "urun_id", "perakende_urunler", (n) => `Başka şubenin ${n} yer kaydı bu şubenin kataloğuna bağlı`),
  caprazEngel("magaza_stok_raf_kayitlari", "depo_id", "magaza_depolari", (n) => `Başka şubenin ${n} yer kaydı bu şubenin deposuna bağlı`),
  caprazEngel("magaza_stok_raf_kayitlari", "belge_id", "magaza_stok_belgeleri", (n) => `Başka şubenin ${n} yer kaydı bu şubenin stok belgesine bağlı`),
  caprazEngel(
    "perakende_ice_aktarma_urunleri",
    "urun_id",
    "perakende_urunler",
    (n) => `Başka şubenin ürün içe aktarmasında bu şubenin kataloğundan ${n} satır var`,
    sql`(select a.branch_id from perakende_ice_aktarmalar a where a.id = c.aktarma_id)`,
  ),

  // --- Şube sütunu olmayan çocuklar (ebeveynleri şubenin satırı): kısıtlı olanlar ebeveynden önce
  ebeveynSil("checklist_answers", "run_id", "checklist_runs", "kontrol listesinin cevapları (cascade)"),
  ebeveynSil("checklist_items", "template_id", "checklist_templates", "şablonun maddeleri (cascade)"),
  ebeveynSil("cash_report_photos", "report_id", "cash_reports", "kasa raporunun fotoğraf bağları (cascade)"),
  ebeveynSil("cash_report_revisions", "report_id", "cash_reports", "kasa raporunun düzeltmeleri (cascade)"),
  ebeveynSil("fixed_expense_versions", "fixed_expense_id", "fixed_expenses", "sabit giderin sürümleri (cascade)"),
  ebeveynSil("staff_advances", "staff_id", "staff", "personelin avansları (cascade)"),
  ebeveynSil("staff_documents", "staff_id", "staff", "personelin belgeleri (cascade)"),
  ebeveynSil("staff_versions", "staff_id", "staff", "personelin sürümleri (cascade)"),
  ebeveynSil("magaza_stok_belge_satirlari", "belge_id", "magaza_stok_belgeleri", "stok belgesinin satırları (restrict: önce)"),
  ebeveynSil("magaza_stok_cihazlari", "belge_id", "magaza_stok_belgeleri", "stok belgesinin cihazları (restrict: önce)"),
  ebeveynSil("magaza_stok_okutmalari", "belge_id", "magaza_stok_belgeleri", "stok belgesinin okutmaları (restrict: önce)"),
  ebeveynSil("perakende_ice_aktarma_urunleri", "aktarma_id", "perakende_ice_aktarmalar", "içe aktarmanın ürün satırları (restrict: önce)"),

  // --- Şubenin kendi tabloları; çocuklar ebeveynden önce
  subeSil("perakende_urun_gecmisi", "katalog ürününün geçmişi (üründen önce)"),
  subeSil("perakende_ice_aktarmalar", "katalog içe aktarmaları"),
  subeSil("magaza_stok_bolum_hareketleri", "depo bölümlerinin hareketleri (belgeden ve bölümden önce)"),
  subeSil("magaza_stok_raf_kayitlari", "ürünlerin yazılan yerleri (belgeden, depodan ve üründen önce)"),
  subeSil("magaza_stok_belgeleri", "mağaza stok belgeleri"),
  subeSil("magaza_depo_bolumleri", "depoların bölümleri (stok belgelerinden sonra, depodan önce)"),
  subeSil("magaza_depolari", "mağazanın iç depoları (stok belgelerinden sonra)"),
  subeSil("magaza_stok_ozetleri", "mağaza stok özetleri"),
  subeSil("pos_daily_sales", "kasanın günlük ürün satışları (katalogdan önce: bağı boşaltılmaya çalışılmasın)"),
  subeSil("perakende_urunler", "perakende kataloğu"),
  subeSil("checklist_runs", "kontrol listesi kayıtları (şablondan önce)"),
  subeSil("checklist_templates", "şubenin kontrol listesi şablonları"),
  subeSil("sales_lines", "eski kasanın satış listesi (aydan önce)"),
  subeSil("months", "ay satırları"),
  subeSil("asilpos_day_ends", "AsilPOS gün sonları (kasa raporundan önce)"),
  subeSil("cash_reports", "kasa raporları"),
  subeSil("expense_entries", "şubenin harcamaları (kasadan çıkandan önce)", "branch_id", {
    // Borç tedarikçinin carisinde (işletme geneli) kalır: gideri silinirse borç hiçbir ayın giderinde görünmezdi
    say: (id) => sql`select count(*)::int as n from expense_entries where branch_id = ${id} and supplier_entry_id is not null`,
    metin: (n) => `Bu şubenin ${n} harcaması Tedarikçiler'deki borca bağlı: borcun gider şubesini değiştirin ya da borcu silin`,
  }),
  subeSil("cash_outs", "kasadan çıkanlar"),
  subeSil("cash_counts", "kasa sayımları"),
  // Sabit giderden önce: hücre kalemi gidince "Silinmiş gider" diye işletme geneli sayılır, "Tümü"ye geri girerdi (engine.ts)
  {
    tablo: "pnl_entries",
    sutun: "row_key",
    hedef: "fixed_expenses",
    islem: "sil",
    metin: true,
    neden: "şubenin sabit giderine elle yazılmış Gelir-gider hücreleri (kaleme adıyla bağlı: fixed:, stopaj:)",
    say: (id) => sql`select count(*)::int as n from pnl_entries where ${subeninElleHucreleri(id)}`,
    uygula: (id) => sql`delete from pnl_entries where ${subeninElleHucreleri(id)}`,
  },
  subeSil("fixed_expenses", "şubenin sabit giderleri"),
  subeSil("investments", "şubenin yatırımları"),
  subeSil("modpos_cash_sheets", "eski kasanın kasa föyleri"),
  subeSil("modpos_import_days", "eski kasanın içe aktarma günleri"),
  subeSil("modpos_imports", "eski kasanın içe aktarmaları"),
  subeSil("pos_day_reports", "kasanın gün raporları"),
  subeSil("pos_day_revisions", "kasanın gün düzeltmeleri"),
  subeSil("pos_marks", "kasanın fiyat işaretleri"),
  subeSil("reminders", "şubenin ödemeleri (hatırlatıcılar)"),
  subeSil("shifts", "vardiyalar"),
  subeSil("special_days", "şubenin özel günleri"),
  subeSil("staff", "şubenin personel kartları"),
  subeSil("stock_count_zero_fills", "sayımın sıfır dolguları"),
  subeSil("stock_counts", "stok sayımları"),
  subeSil("stock_entries", "stok girişleri", "branch_id", {
    // İptal edilmiş transferin iki ucu da stoğa sayılmaz (iptal geri alınmaz): engel değil, satırı şubeyle silinir
    say: (id) => sql`select count(*)::int as n from stock_entries where branch_id = ${id} and kind = 'transfer' and voided_at is null`,
    metin: (n) => `Bu şubenin ${n} şubeler arası transfer satırı var: transferin öbür ucu başka şubede, önce transferi geri alın`,
  }),
  subeSil("stock_extras", "sayımın ek kalemleri"),
  subeSil("stock_invoice_accepts", "faturanın stoğa kabulü (şubenin)"),
  subeSil("stock_thresholds", "stok eşikleri"),
  subeSil("waste_entries", "zayi ve ikram"),
  subeSil("setting_versions", "şubenin ayar sürümleri (POS oranı)"),
  subeSil("branch_settings", "şube ayarları (cascade)"),
  subeSil("asilpos_installs", "kasa kurulum bağlantıları (cascade)"),
  subeSil("pos_platform_keys", "platform anahtarları (cascade)"),
  subeSil("pos_platform_state", "platform durumu (cascade)"),
  subeSil("pos_stale", "kasanın bayat fiyat işaretleri (cascade)"),
  subeSil("sale_item_branch_prices", "menünün şube fiyatları (cascade)"),
  subeSil("sale_item_branches", "menünün şube bağları (cascade)"),
  // Yöneticinin şube kapsamı (docs/ROLLER.md › Şubelerle sınırlı yönetici): şube kümeden çıkar, yöneticinin oturumu kapanır.
  // Küme boşalsa da "bütün şubeler" olmaz (bayrak kalır, oturum açılmaz: notification_recipients'ın emsali). Bu şubeden
  // başka silinmemiş şubesi olmayan etkin yönetici engel: önce başka şube eklenir ya da erişimi kapatılır
  {
    tablo: "user_branch_scopes",
    sutun: "branch_id",
    hedef: "branches",
    islem: "sil",
    neden: "yöneticinin şube kapsamından bu şube çıkar; kapsam boş kalırsa 'bütün şubeler' olmaz (bayrak kalır, oturum açılmaz)",
    say: (id) => sql`select count(*)::int as n from user_branch_scopes where branch_id = ${id}`,
    uygula: (id) =>
      sql`with d as (delete from user_branch_scopes where branch_id = ${id} returning user_id) update users set session_version = session_version + 1 where id in (select user_id from d)`,
    engel: {
      // Asıl yöneticide kalmış kapsam satırı sayılmaz: o her zaman bütün şubeleri görür (kapsamliYonetici)
      say: (id) => sql`select count(*)::int as n from users where users.active and ${kapsamliYonetici()}
        and exists (select 1 from user_branch_scopes s where s.user_id = users.id and s.branch_id = ${id})
        and not exists (select 1 from user_branch_scopes s join branches b on b.id = s.branch_id
                        where s.user_id = users.id and s.branch_id <> ${id} and b.deleted_at is null)`,
      metin: (n) => `${n} etkin yönetici yalnız bu şubeyle sınırlı: Şubenin yöneticileri bölümünden başka şube ekleyin ya da erişimini kapatın`,
    },
  },
  // Yabancı anahtarsız: şube kimliği "account" ve "kapsam" sütununda
  ...BAGSIZ_SUBE_TABLOLARI.map((b) => subeSil(b.tablo, b.neden, b.sutun)),
  {
    tablo: "sales_lines",
    sutun: "month,branch_id",
    hedef: "months",
    islem: "sil",
    neden: "bileşik anahtar şubeyi de taşır: yalnız aynı şubenin satırı, tablonun kendi kuralı siler",
  },

  // --- Boşaltılanlar
  {
    tablo: "suppliers",
    sutun: "default_branch_id",
    hedef: "branches",
    islem: "bosalt",
    neden: "tedarikçi işletmenin: varsayılan şubesi boşalır (yeni fatura şubesiz gelir)",
    say: (id) => sql`select count(*)::int as n from suppliers where default_branch_id = ${id}`,
    uygula: (id) => sql`update suppliers set default_branch_id = null where default_branch_id = ${id}`,
  },
  {
    tablo: "users",
    sutun: "branch_id",
    hedef: "branches",
    islem: "bosalt",
    neden: "personel hesabı silinmez: şubesiz ve pasif olur, oturumu düşer; yöneticinin şubesi boşalır, oturumu sürer; müdür hesabı engel (şubesiz müdür olmaz)",
    say: (id) => sql`select count(*)::int as n from users where branch_id = ${id} and role <> 'manager'`,
    uygula: (id) =>
      sql`update users set branch_id = null, active = case when role = 'staff' then false else active end, session_version = case when role = 'staff' then session_version + 1 else session_version end where branch_id = ${id} and role <> 'manager'`,
    engel: {
      say: (id) => sql`select count(*)::int as n from users where branch_id = ${id} and role = 'manager'`,
      metin: (n) => `${n} müdür hesabı bu şubeye bağlı: Kullanıcılar'da başka şubeye bağlayın ya da rolünü değiştirin`,
    },
  },
  {
    tablo: "notification_recipients",
    sutun: "branch_ids",
    hedef: "branches",
    islem: "bosalt",
    neden: "alıcının şube listesinden çıkar; liste boşalırsa alıcı pasif olur (boş liste bütün şubeler demek: kapsam genişlemez)",
    say: (id) => sql`select count(*)::int as n from notification_recipients where ${id} = any(branch_ids)`,
    uygula: (id) =>
      sql`update notification_recipients set branch_ids = array_remove(branch_ids, ${id}), active = active and cardinality(array_remove(branch_ids, ${id})) > 0 where ${id} = any(branch_ids)`,
  },
  {
    tablo: "assistant_ops",
    sutun: "branch",
    hedef: "branches",
    islem: "bosalt",
    neden: "asistanın yaptığı işler geçmişte kalır, şubesi boşalır (geri alma kopyası da: şubesiz geri alma başka şubeye yazardı); onay bekleyen işlem silinir",
    silinen: {
      say: (id) => sql`select count(*)::int as n from assistant_ops where branch = ${id} and status = 'pending'`,
      uygula: (id) => sql`delete from assistant_ops where branch = ${id} and status = 'pending'`,
    },
    say: (id) => sql`select count(*)::int as n from assistant_ops where branch = ${id} and status <> 'pending'`,
    uygula: (id) => sql`update assistant_ops set branch = null, undo = null where branch = ${id}`,
  },
  veritabaniBosaltir("activity_log", "branch_id", "branches", "işlem geçmişi kalır, şubesi boşalır (ON DELETE SET NULL)", (id) => sql`select count(*)::int as n from activity_log where branch_id = ${id}`),
  {
    ...veritabaniBosaltir("notification_log", "branch_id", "branches", "gönderim günlüğü kalır, şubesi boşalır (ON DELETE SET NULL); azalan ürün haberinin gitmiş numaraları silinir", (id) => sql`select count(*)::int as n from notification_log where branch_id = ${id} and not ${gitmisAzHaberi(id)}`),
    silinen: {
      say: (id) => sql`select count(*)::int as n from notification_log where ${gitmisAzHaberi(id)}`,
      uygula: (id) => sql`delete from notification_log where ${gitmisAzHaberi(id)}`,
    },
  },
  {
    tablo: "parasut_product_links",
    sutun: "product_key",
    hedef: "branches",
    islem: "sil",
    metin: true,
    neden: "şubenin Paraşüt hesabının ürün eşlemeleri (p:<hesap>:…): aynı kimlikle başka firma bağlanırsa yanlış hammaddeye gider",
    say: (id) => sql`select count(*)::int as n from parasut_product_links where starts_with(product_key, ${`p:${accountNs(id)}`})`,
    uygula: (id) => sql`delete from parasut_product_links where starts_with(product_key, ${`p:${accountNs(id)}`})`,
  },
  caprazEngel("expense_entries", "cash_out_id", "cash_outs", (n) => `Başka şubenin ya da işletme genelinin ${n} harcaması bu şubenin kasadan çıkanına bağlı: harcamayı kasadan çıkandan ayırın`),
  caprazEngel("asilpos_day_ends", "report_id", "cash_reports", (n) => `Başka şubenin ${n} AsilPOS gün sonu bu şubenin kasa raporuna bağlı`),
];

/**
 * Silinen tablolardan DIŞARI giden yabancı anahtarların hedefleri (kalan kayıtlar), gerekçesiyle: satır silinince hedefin
 * rakamı ya da durumu değişiyorsa kural ayrıca engel taşır. Yeni hedef bir karar ister
 * (tests/sube-kalici-silme-db.test.ts)
 */
export const DISARIYA_BAGLAR: Readonly<Record<string, string>> = {
  expense_categories: "işletmenin gider kategorileri: harcama silinir, kategori kalır",
  ingredients: "işletmenin hammaddeleri: şubenin sayımı, girişi ve zayisi silinir, hammadde ve alış fiyatı kalır",
  invoices: "başka şubenin ya da işletme genelinin faturası: şubenin mal girişindeki bağı ve stoğa kabulü silinir, fatura değişmez",
  photos: "rapor, harcama, kasadan çıkan ve kontrol listesi bağı silinir; başka bağı kalmayan fotoğraf bırakılır (FOTOGRAF_BAGLARI: 7 gün sonra sabah işi dosyasıyla siler), başka şubenin ya da işletme genelinin kaydına bağlı olan kalır",
  products: "işletmenin ürünleri: şubenin satış satırı, zayisi ve fiyat önerisi silinir, ürün kalır",
  sale_items: "işletmenin menüsü: şubenin bağı ve fiyatı silinir, kalem kalır",
  supplier_entries: "borca bağlı harcama silinirse borcun gideri hiçbir ayda görünmez: expense_entries kuralında engel",
  users: "kaydı yazan hesap kalır",
};

/**
 * Fotoğrafa yabancı anahtarla bağ veren her (tablo, photo_id) ve satırın şubenin kaydı olup olmadığı (`subenin`: satır
 * takma adı `b` üzerinde koşul; null: şubenin kaydı olmaz, kalıcı silme silmez). Yabancı anahtar olmayan iki bağ ayrıca:
 * bekleyen isteğin tuttuğu fotoğraf (`tutulan`) ve AsilPOS gün sonunun rapor bekleyen fotoğrafı (`gunSonuBekleyen`,
 * asilpos_day_ends.pending_photos). Kalıcı silmede şubenin kayıtlarına (gün sonunun bekleyen fotoğrafları dahil) bağlı
 * fotoğraflar toplanır; satırlar silindikten sonra hiçbir bağı kalmayan fotoğraf bırakılır (releasePhoto: bağı kalkar,
 * 7 gün sonra sabah işi dosyasıyla siler; işlemin içinde depoya gidilmez). Başka şubenin ya da işletme genelinin kaydına
 * da bağlı fotoğraf kalır. `ai_calls` bağ değil (okumanın günlüğü, fotoğraf silinince boşalır). Fotoğrafa yeni yabancı
 * anahtar buraya bir satır ister (tests/sube-kalici-silme-db.test.ts); yabancı anahtar olmayan yeni bağ `tutulan` ile
 * `gunSonuBekleyen`'in yanına
 */
export const FOTOGRAF_BAGLARI: readonly { tablo: string; subenin: ((id: string) => SQL) | null }[] = [
  { tablo: "cash_report_photos", subenin: (id) => sql`b.report_id in (select id from cash_reports where branch_id = ${id})` },
  { tablo: "cash_outs", subenin: (id) => sql`b.branch_id = ${id}` },
  { tablo: "expense_entries", subenin: (id) => sql`b.branch_id = ${id}` },
  { tablo: "checklist_answers", subenin: (id) => sql`b.run_id in (select id from checklist_runs where branch_id = ${id})` },
  // Tedarikçi kaydı işletmenin (şube sütunu yok): kalıcı silme silmez, fotoğrafı onunla kalır
  { tablo: "supplier_entries", subenin: null },
];

/** Fotoğrafın yabancı anahtar olmayan bağı: bekleyen isteğin tuttuğu fotoğraf (holdPhoto) */
const tutulan = sql`exists (select 1 from staff_requests r where r.status = 'pending' and r.photo_ids @> array[p.id]::integer[])`;

/**
 * Fotoğrafın yabancı anahtar olmayan öbür bağı: AsilPOS gün sonunun rapor bekleyen fotoğrafı (asilpos_day_ends.pending_photos;
 * src/server/asilpos/foto.ts keepPhoto ile süreli bağlar, rapor yazılınca rapora geçer). `haric`: önizlemede silinecek
 * şubenin satırı bağ sayılmaz
 */
const gunSonuBekleyen = (haric: string | null) =>
  sql`exists (select 1 from asilpos_day_ends g where g.pending_photos @> jsonb_build_array(p.id)${haric === null ? sql`` : sql` and g.branch_id <> ${haric}`})`;

/** Şubenin kayıtlarına bağlı fotoğraflar (satırlar silinmeden önce; gün sonunun rapor bekleyen fotoğrafları dahil) */
async function subeninFotograflari(db: Okuyucu, id: string): Promise<number[]> {
  const parcalar = FOTOGRAF_BAGLARI.flatMap((b) => (b.subenin ? [sql`select b.photo_id as id from ${t(b.tablo)} b where b.photo_id is not null and ${b.subenin(id)}`] : []));
  parcalar.push(sql`select (e.x)::int as id from asilpos_day_ends g cross join lateral jsonb_array_elements_text(g.pending_photos) as e(x) where g.branch_id = ${id}`);
  const rows = (await db.execute(sql`${sql.join(parcalar, sql` union `)} order by id`)) as unknown as { id: number }[];
  return rows.map((r) => Number(r.id));
}

/**
 * Bırakılacak fotoğraflar: şubenin kayıtlarına bağlı olup şubenin kaydı olmayan hiçbir satıra bağlı olmayanlar (önizleme;
 * satırlar henüz yerinde) ya da `silindi` ise hiçbir bağı kalmayanlar (uygulama; satırlar silindikten sonra)
 */
async function birakilacakFotograflar(db: Okuyucu, id: string, adaylar: readonly number[], silindi: boolean): Promise<number[]> {
  if (!adaylar.length) return [];
  const bagli = FOTOGRAF_BAGLARI.map((b) => {
    // Şubenin satırı önizlemede bağ sayılmaz (silinecek); şube sütunu boş satır (işletme geneli) bağdır
    const yabanci = !silindi && b.subenin ? sql` and (${b.subenin(id)}) is not true` : sql``;
    return sql`exists (select 1 from ${t(b.tablo)} b where b.photo_id = p.id${yabanci})`;
  });
  const rows = (await db.execute(
    sql`select p.id from photos p where p.id in (${sql.join(
      adaylar.map((x) => sql`${x}`),
      sql`, `,
    )}) and not (${sql.join([...bagli, tutulan, gunSonuBekleyen(silindi ? null : id)], sql` or `)}) order by p.id`,
  )) as unknown as { id: number }[];
  return rows.map((r) => Number(r.id));
}

/** İşlem geçmişinde bırakılan fotoğraflar (boşaltılanlar listesinde; önizlemede ayrı alan: `birakilacakFoto`) */
const FOTO_TABLOSU = "photos";

/**
 * Kalıcı silmenin önizlemesi: engeller (varsa silme yapılmaz), silinecek ve boşaltılacak satırlar tablo tablo; bırakılacak
 * fotoğraf sayısı ayrı (`birakilacakFoto`: şube bağı boşalan kayıt değil, 7 gün sonra dosyasıyla silinir; pencere ayrı yazar)
 */
export interface KaliciSilmeOnizleme {
  engeller: { metin: string; sayi: number }[];
  silinecek: { tablo: string; sayi: number }[];
  bosaltilacak: { tablo: string; sayi: number }[];
  birakilacakFoto: number;
}

type Okuyucu = Pick<DB, "execute">;
type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
/** Önizlemede ve işlem geçmişinde şubenin durum kayıtları (src/server/sube-durumu.ts) */
const DURUM_TABLOSU = "integration_state";

const sayi = async (db: Okuyucu, q: SQL) => Number(((await db.execute(q)) as unknown as { n: number }[])[0]?.n ?? 0);

/**
 * Engeller: şubenin kaydı olan kapanmış aylar (Silinenler'deyken kapanan ay da: ay açılmadan kaydı silinmez) ve sıfırdan
 * büyük sayılı her engelin metni. Kapalı aylar çağırandan, silmede dönem kilidi altında (closedMonthsLocked)
 */
export async function kaliciSilmeEngelleri(db: Okuyucu, id: string, kapaliAylar: readonly string[]): Promise<{ metin: string; sayi: number }[]> {
  const out: { metin: string; sayi: number }[] = [];
  const aylar = await subeninKapaliAylari(db, id, kapaliAylar);
  if (aylar.length) out.push({ metin: KAPALI_AY_ENGELI(aylar, "kalici-silme"), sayi: aylar.length });
  for (const k of KALICI_SILME_KURALLARI) {
    if (!k.engel) continue;
    const n = await sayi(db, k.engel.say(id));
    if (n > 0) out.push({ metin: k.engel.metin(n), sayi: n });
  }
  return out;
}

/** Tablo başına toplam (aynı tablonun birden çok kuralı toplanır), sıfırlar düşer, çoktan aza */
function topla(rows: { tablo: string; sayi: number }[]) {
  const m = new Map<string, number>();
  for (const r of rows) if (r.sayi > 0) m.set(r.tablo, (m.get(r.tablo) ?? 0) + r.sayi);
  return [...m].map(([tablo, n]) => ({ tablo, sayi: n })).sort((a, b) => b.sayi - a.sayi || a.tablo.localeCompare(b.tablo));
}

/** Şubesi sütunda değil konuda ve yükte duran istekler (src/server/staff-requests/branch.ts): kural dizisinde değil, burada */
const ISTEK_TABLOSU = "staff_requests";

export async function kaliciSilmeOnizleme(db: DB | Tx, id: string, kapaliAylar: readonly string[]): Promise<KaliciSilmeOnizleme> {
  const sil: { tablo: string; sayi: number }[] = [];
  const bos: { tablo: string; sayi: number }[] = [];
  for (const k of KALICI_SILME_KURALLARI) {
    if (k.silinen) sil.push({ tablo: k.tablo, sayi: await sayi(db, k.silinen.say(id)) });
    if (!k.say || k.islem === "engel") continue;
    (k.islem === "sil" ? sil : bos).push({ tablo: k.tablo, sayi: await sayi(db, k.say(id)) });
  }
  sil.push({ tablo: DURUM_TABLOSU, sayi: await subeDurumuSayisi(db, id) });
  sil.push({ tablo: ISTEK_TABLOSU, sayi: (await subeninIstekleri(db, id)).length });
  const birakilacakFoto = (await birakilacakFotograflar(db, id, await subeninFotograflari(db, id), false)).length;
  return { engeller: await kaliciSilmeEngelleri(db, id, kapaliAylar), silinecek: topla(sil), bosaltilacak: topla(bos), birakilacakFoto };
}

/**
 * Kuralları sırayla uygular (çağıran işlemin içinde, şube satırı kilitliyken ve engeller sıfırken), en sonda şube satırını
 * siler. Kaydı olmayan şubenin hemen silinmesi de buradan geçer (deleteBranch): sayılmayan satırları (ayar sürümü, bildirim
 * alıcısının listesi, kasa durumu) aynı kimlikle açılan şube devralmasın. Dönen: tablo başına silinen ve boşaltılan satır
 * sayısı (işlem geçmişine yazılır; bırakılan fotoğraflar boşaltılanlarda `photos`); `belgeler`: silinen kişilerin belge dosyaları, çağıran işlemden sonra depodan siler
 * (dropStaffDocFiles)
 */
export async function kaliciSilmeUygula(tx: Tx, id: string): Promise<{ silinen: { tablo: string; sayi: number }[]; bosaltilan: { tablo: string; sayi: number }[]; belgeler: string[] }> {
  const sil: { tablo: string; sayi: number }[] = [];
  const bos: { tablo: string; sayi: number }[] = [];
  const calistir = async (q: SQL) => Number(((await tx.execute(q)) as unknown as { count?: number }).count ?? 0);
  // Durum kayıtlarının sayısı hesap bırakılmadan önce (bırakma Paraşüt anahtarlarını siler)
  const durum = await subeDurumuSayisi(tx, id);
  // Önce: şubenin Paraşüt eşitlemesi sürüyorsa burada durur
  await parasutHesabiniBirak(tx, id);
  // İsteğin şubesi kasa raporundan, zayiden ve kasadan çıkandan da okunur: onlar silinmeden
  const istekler = await subeninIstekleri(tx, id);
  await releaseHeld(tx, istekler.filter((x) => x.bekleyen).flatMap((x) => x.photoIds));
  if (istekler.length) await tx.delete(s.staffRequests).where(inArray(s.staffRequests.id, istekler.map((x) => x.id)));
  sil.push({ tablo: ISTEK_TABLOSU, sayi: istekler.length });
  const belgeler = await staffDocKeys(tx, (await tx.select({ id: s.staff.id }).from(s.staff).where(eq(s.staff.branchId, id))).map((x) => x.id));
  // Şubenin kayıtlarına bağlı fotoğraflar bağlar silinmeden önce toplanır, silmeden sonra bağı kalmayanlar bırakılır
  const fotograflar = await subeninFotograflari(tx, id);
  for (const k of KALICI_SILME_KURALLARI) {
    if (k.silinen) sil.push({ tablo: k.tablo, sayi: await calistir(k.silinen.uygula(id)) });
    if (k.uygula) (k.islem === "sil" ? sil : bos).push({ tablo: k.tablo, sayi: await calistir(k.uygula(id)) });
  }
  const birakilan = await birakilacakFotograflar(tx, id, fotograflar, true);
  for (const p of birakilan) await releasePhoto(p, RELEASED_DAYS, tx);
  bos.push({ tablo: FOTO_TABLOSU, sayi: birakilan.length });
  // En sonda: işletme geneli kayıtların satırı (satış kapsamı, yok sayılan faturalar) öbür şubelerin yazımını bekletmesin
  await subeDurumunuSil(tx, id);
  sil.push({ tablo: DURUM_TABLOSU, sayi: durum });
  await tx.execute(sql`delete from branches where id = ${id}`);
  return { silinen: topla(sil), bosaltilan: topla(bos), belgeler };
}
