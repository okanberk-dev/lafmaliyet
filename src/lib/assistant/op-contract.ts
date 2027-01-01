/*
 * Asistan 2'nin işlem sözleşmesi, saf yarısı (docs/planlar/asistan-2.md §4.1, AS1-1). Her işlemin üst bilgisi TEK yerde:
 * risk sınıfı, şube kapsamı, kimin açabileceği, hangi sunucu eylemini çağırdığı (iş kuralı orada; asistan yalnız onu
 * çağırır), geri almanın kartta mı ekranda mı olduğu ve kartın para etkisi gösterip göstermediği. Girdi şeması ve
 * açıklama op-specs.ts'te kalır (modelin gördüğü tek yer); önizleme ve uygulama yarıları src/server/assistant-ops/'ta.
 *
 * Katalog testi (tests/asistan-sozlesme.test.ts) bu tabloyu üç yerle eşler: docs/ASISTAN-ISLEMLER.md § 2'deki "var"
 * satırları ve Eylem sütunu, uygulayıcının geri alması (APPLIERS) ve src/server/actions taraması (yeni eylem ya bir
 * sözleşmeye, ya rehbere ya da harice yazılır; yazılmazsa test düşer).
 */

import { PARA_BILINMIYOR } from "@/lib/format";
// dil-sabit: kartın dili Türkçeyse (typedAmount)
import { parseNumberTR } from "@/lib/calc/expr";
import type { Dil } from "@/lib/dil";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { kurus } from "@/lib/money";
import { ANA_PARA_BIRIMI } from "@/lib/sube-tipi";

import type { OpName } from "./op-specs";

/**
 * Risk (tasarım § 4.7): `yuksek` para hareketi ya da ücret yazımı (çift onay: kart tutarı yeniden yazdırır, AS1-5), `orta` maliyet, fiyat ve
 * plan gibi hesabı değiştiren yazım, `dusuk` işaret ve hatırlatma. Silme, şifre isteyen iş, anahtar ve kişi hesabı
 * sözleşmeye hiç girmez (hariç).
 */
export type OpRisk = "dusuk" | "orta" | "yuksek";

/** Yazımın kapsamı: `sube` şubeye özgü (panelde "Tümü" seçiliyken asistan şubeyi sorar), `isletme` işletme geneli, `menu` bütün şubelerin ortak menüsü */
export type OpScope = "sube" | "isletme" | "menu";

/** Asistanın işlem kartını açabilen roller (personel hiçbir kartı açamaz) */
export type OpRole = "admin" | "manager";

export interface OpMeta {
  risk: OpRisk;
  scope: OpScope;
  /**
   * Kartı kimler açıp onaylayabilir (AS1-6): yönetici her işlemde; müdür yalnız `MANAGER` listesindekilerde, yalnız kendi şubesinde
   * ve rolünün ekranda zaten yaptığı işte (asıl eylem kendi yetki denetimini yine çalıştırır). Personel hiçbirinde
   */
  roles: readonly OpRole[];
  /** Çağrılan sunucu eylemi, docs/ASISTAN-ISLEMLER.md § 2'deki gibi `dosya.ts:işlev` (src/server/actions altında) */
  action: `${string}.ts:${string}`;
  /** Geri alma: `kart` sonuç kartının Geri al'ı (1 saat), `ekran` yalnız ilgili ekrandan */
  undo: "kart" | "ekran";
  /** Kart para etkisini gösterir mi (tutar ya da fiyat değişikliği; vardiyada part-time ücretinin farkı, AS1-2) */
  money: boolean;
  /**
   * Para etkisi kişiye bağlı (vardiyada part-time ücreti; docs/CLAUDE-BAGLANTISI.md: kişi başına maaş modele gitmez): tutar
   * yalnız kartta, modele giden kart özetinde tutarsız tek satır
   */
  moneyPersonal?: true;
}

const ADMIN = ["admin"] as const;
/**
 * Müdüre de açık işlemler (AS1-6, docs/ASISTAN-ISLEMLER.md § 1.19): rolünün ekranda yaptığı, şubeye özgü ve tutar
 * yazmayan işler (vardiya planı `vardiya.yaz`, zayi ve ikram ile stok sayımı `kayit.yaz`). Kart yalnız kendi şubesinde
 * açılır ve onaylanır; part-time ücretinin farkı müdürün kartına hiç hesaplanmaz (Maaşlar ona kapalı)
 */
const MANAGER = ["admin", "manager"] as const;

export const OP_META: { readonly [N in OpName]: OpMeta } = {
  urun_tukendi_yap: { risk: "dusuk", scope: "menu", roles: ADMIN, action: "menu-status.ts:setSoldOut", undo: "kart", money: false },
  urun_satisa_ac: { risk: "dusuk", scope: "menu", roles: ADMIN, action: "menu-status.ts:setSoldOut", undo: "kart", money: false },
  parasut_urun_bagla: { risk: "orta", scope: "isletme", roles: ADMIN, action: "parasut.ts:saveProductLink", undo: "kart", money: false },
  hatirlatici_ekle: { risk: "dusuk", scope: "sube", roles: ADMIN, action: "reminders.ts:saveReminder", undo: "kart", money: false },
  hatirlatici_odendi: { risk: "orta", scope: "isletme", roles: ADMIN, action: "reminders.ts:markReminderDone", undo: "kart", money: true },
  fatura_odendi: { risk: "yuksek", scope: "isletme", roles: ADMIN, action: "invoices.ts:setInvoicePayment", undo: "kart", money: true },
  tedarikci_odemesi_ekle: { risk: "yuksek", scope: "isletme", roles: ADMIN, action: "cari.ts:saveSupplierPayment", undo: "ekran", money: true },
  hammadde_fiyati_degistir: { risk: "orta", scope: "isletme", roles: ADMIN, action: "ingredients.ts:updateIngredientPrice", undo: "kart", money: true },
  urun_fiyati_degistir: { risk: "orta", scope: "menu", roles: ADMIN, action: "products.ts:updateProductPrice", undo: "kart", money: true },
  kasadan_cikan_ekle: { risk: "orta", scope: "sube", roles: ADMIN, action: "cash-outs.ts:saveCashOut", undo: "ekran", money: true },
  harcama_ekle: { risk: "orta", scope: "sube", roles: ADMIN, action: "expenses.ts:saveExpenseEntry", undo: "ekran", money: true },
  zayi_ikram_ekle: { risk: "dusuk", scope: "sube", roles: MANAGER, action: "waste.ts:addWasteEntry", undo: "ekran", money: false },
  // Sürekli stok (ST1-7): faturasız malın girişi; tutarsız (son alış fiyatıyla), tek malzeme; iptal yalnız ekrandan
  mal_girisi_ekle: { risk: "orta", scope: "sube", roles: ADMIN, action: "stok-girisi.ts:addStockEntries", undo: "ekran", money: false },
  vardiya_hucre_yaz: { risk: "orta", scope: "sube", roles: MANAGER, action: "vardiya.ts:saveShiftWeekAction", undo: "kart", money: true, moneyPersonal: true },
  // Toplu vardiya (AS1-2): tek kart, tam fark, tek Geri al; part-time ücretinin farkı kartta
  vardiya_hafta_yaz: { risk: "orta", scope: "sube", roles: MANAGER, action: "vardiya.ts:saveShiftWeekAction", undo: "kart", money: true, moneyPersonal: true },
  vardiya_hafta_kopyala: { risk: "orta", scope: "sube", roles: MANAGER, action: "vardiya.ts:saveShiftWeekAction", undo: "kart", money: true, moneyPersonal: true },
  vardiya_gun_bosalt: { risk: "orta", scope: "sube", roles: MANAGER, action: "vardiya.ts:saveShiftWeekAction", undo: "kart", money: true, moneyPersonal: true },
  // Personel (AS1-5): kişi başına maaş tutarı yalnız kartta (moneyPersonal). Ücret yazan iki kart yüksek risk (çift onay);
  // işe giriş yeni kayıt açar, geri alması (silme) yalnız ekrandan. Bitiş ayı tutar yazmaz, kartla geri alınır
  personel_ise_giris: { risk: "yuksek", scope: "sube", roles: ADMIN, action: "costs.ts:hireStaff", undo: "ekran", money: true, moneyPersonal: true },
  personel_bitis_ayi: { risk: "orta", scope: "sube", roles: ADMIN, action: "costs.ts:endStaff", undo: "kart", money: true, moneyPersonal: true },
  personel_ucret_degistir: { risk: "yuksek", scope: "sube", roles: ADMIN, action: "costs.ts:setStaffPay", undo: "kart", money: true, moneyPersonal: true },
  // Reçete satırı (AS1-5): reçete değişmez, öneri Onaylar'a düşer (proposeRecipeChanges); Geri al öneriyi geri çeker
  recete_degisikligi_oner: { risk: "orta", scope: "menu", roles: ADMIN, action: "recipe-requests.ts:proposeRecipeChanges", undo: "kart", money: true },
  // AS1-6: sayımın tek satırı (miktar; tutar yok, mal girişi gibi). Geri al eski miktarla aynı eylem; ilk sayım kartla geri alınmaz
  sayim_miktari: { risk: "orta", scope: "sube", roles: MANAGER, action: "stock.ts:saveStockCounts", undo: "kart", money: false },
  // AS1-6: ay bazlı genel ayar (işletme geneli); para etkisi ayın net kârı, motorun Gelir-gider hesabıyla. Geri al eski sürümleri yazar
  aylik_ayar_degistir: { risk: "orta", scope: "isletme", roles: ADMIN, action: "settings.ts:saveSettings", undo: "kart", money: true },
  // T24: var olan hatırlatıcı, fatura ve faturası beklenen kasadan alım. Hiçbiri yüksek risk değil (para çıkışı yazmaz);
  // gidere yazma yeni kayıt açar ve geri alması silmek olurdu: yalnız ekrandan
  hatirlatici_duzenle: { risk: "orta", scope: "sube", roles: ADMIN, action: "reminders.ts:saveReminder", undo: "kart", money: true },
  hatirlatici_ertele: { risk: "dusuk", scope: "sube", roles: ADMIN, action: "reminders.ts:postponeReminder", undo: "kart", money: false },
  hatirlatici_kapat: { risk: "orta", scope: "sube", roles: ADMIN, action: "reminders.ts:setReminderActive", undo: "kart", money: true },
  sabit_giderden_hatirlatici: { risk: "dusuk", scope: "sube", roles: ADMIN, action: "reminders.ts:addFixedExpenseReminder", undo: "kart", money: false },
  fatura_vadesi_ertele: { risk: "dusuk", scope: "isletme", roles: ADMIN, action: "reminders.ts:postponeInvoice", undo: "kart", money: false },
  fatura_vadesi_ayarla: { risk: "dusuk", scope: "isletme", roles: ADMIN, action: "reminders.ts:setInvoiceDueDate", undo: "kart", money: false },
  fatura_kategorisi: { risk: "orta", scope: "isletme", roles: ADMIN, action: "invoices.ts:setInvoiceCategory", undo: "kart", money: false },
  fatura_kontrol_edildi: { risk: "dusuk", scope: "isletme", roles: ADMIN, action: "invoices.ts:confirmInvoices", undo: "kart", money: false },
  kasadan_alim_gidere_yaz: { risk: "orta", scope: "sube", roles: ADMIN, action: "cash-out-invoices.ts:writeCashOutInvoiceExpense", undo: "ekran", money: true },
  kasadan_alim_listeden_cikar: { risk: "dusuk", scope: "sube", roles: ADMIN, action: "cash-out-invoices.ts:dismissCashOutInvoices", undo: "kart", money: false },
  // T24 2. bölüm: tedarikçinin hesabı. Borç ve ödeme kaydı yüksek risk; geri almaları silmek olurdu: yalnız ekrandan.
  // Uyarının ertelenmesinin erken geri alması yok (panelde de)
  tedarikci_borcu_ekle: { risk: "yuksek", scope: "isletme", roles: ADMIN, action: "cari.ts:saveSupplierDebt", undo: "ekran", money: true },
  faturasiz_alim_odendi: { risk: "yuksek", scope: "isletme", roles: ADMIN, action: "cari.ts:payDebt", undo: "ekran", money: true },
  faturasiz_alim_ertele: { risk: "dusuk", scope: "isletme", roles: ADMIN, action: "cari.ts:postponeSupplierDebt", undo: "kart", money: false },
  faturasiz_alim_vadesi: { risk: "dusuk", scope: "isletme", roles: ADMIN, action: "cari.ts:setSupplierDebtDueDate", undo: "kart", money: false },
  faturasiz_alim_bekle: { risk: "dusuk", scope: "isletme", roles: ADMIN, action: "cari.ts:snoozeDebt", undo: "ekran", money: false },
  aday_fatura_ayri_alim: { risk: "dusuk", scope: "isletme", roles: ADMIN, action: "cari.ts:dismissLinkCandidate", undo: "kart", money: false },
  kasa_satiri_ayri_tut: { risk: "dusuk", scope: "sube", roles: ADMIN, action: "cari.ts:dismissCashOut", undo: "kart", money: false },
  // T25: ürün, hammadde, fiyat önerisi. Hiçbiri para hareketi yazmaz; yeni ürün ve hammaddenin geri alması silmek olurdu
  urun_kapali_tut: { risk: "orta", scope: "menu", roles: ADMIN, action: "menu-status.ts:holdSoldOut", undo: "kart", money: false },
  zam_uyarisini_kapat: { risk: "dusuk", scope: "menu", roles: ADMIN, action: "products.ts:acknowledgePriceAlert", undo: "kart", money: false },
  urun_ac: { risk: "orta", scope: "menu", roles: ADMIN, action: "products.ts:createProduct", undo: "ekran", money: false },
  hammadde_tahmini: { risk: "dusuk", scope: "isletme", roles: ADMIN, action: "ingredients.ts:setIngredientEstimate", undo: "kart", money: false },
  hammadde_aktiflik: { risk: "orta", scope: "isletme", roles: ADMIN, action: "ingredients.ts:setIngredientActive", undo: "kart", money: false },
  hammadde_bilgisi_duzenle: { risk: "orta", scope: "isletme", roles: ADMIN, action: "ingredients.ts:saveIngredient", undo: "kart", money: false },
  hammadde_ac: { risk: "orta", scope: "isletme", roles: ADMIN, action: "ingredients.ts:saveIngredient", undo: "ekran", money: false },
  fiyat_onerisini_onayla: { risk: "orta", scope: "isletme", roles: ADMIN, action: "price-holds.ts:approvePriceHold", undo: "kart", money: false },
  fiyat_onerisini_reddet: { risk: "orta", scope: "isletme", roles: ADMIN, action: "price-holds.ts:rejectPriceHold", undo: "kart", money: false },
  fiyat_kararini_geri_al: { risk: "orta", scope: "isletme", roles: ADMIN, action: "price-holds.ts:undoPriceHold", undo: "ekran", money: false },
  fatura_okut: { risk: "dusuk", scope: "isletme", roles: ADMIN, action: "invoice-readings.ts:readHoldInvoice", undo: "ekran", money: false },
  parasut_hammadde_degil: { risk: "dusuk", scope: "isletme", roles: ADMIN, action: "parasut.ts:ignoreProduct", undo: "kart", money: false },
  // T25 2. bölüm: nakit planı, ay kayıtları, sabit gider, yatırım, kasa e-postası. Hiçbiri para çıkışı yazmaz. Boş yere ilk kez
  // yazılan kayıtta (bakiye, hücre, not, hakediş, yeni gider, yeni yatırım) geri alma silmek olurdu: o kartta yalnız ekrandan
  nakit_bakiye: { risk: "orta", scope: "isletme", roles: ADMIN, action: "cash-plan.ts:saveCashBalance", undo: "kart", money: false },
  nakit_tahmin_kalemi: { risk: "dusuk", scope: "isletme", roles: ADMIN, action: "cash-plan.ts:saveCashPlanExcluded", undo: "kart", money: false },
  hakedis_ay_kaydi: { risk: "orta", scope: "isletme", roles: ADMIN, action: "commission.ts:saveChannelMonth", undo: "kart", money: false },
  gelir_gider_hucresi: { risk: "orta", scope: "isletme", roles: ADMIN, action: "pnl.ts:setPnlCell", undo: "kart", money: true },
  ay_notu: { risk: "dusuk", scope: "sube", roles: ADMIN, action: "pnl.ts:setMonthNote", undo: "kart", money: false },
  sabit_gider_kaydet: { risk: "orta", scope: "sube", roles: ADMIN, action: "costs.ts:saveFixedExpense", undo: "kart", money: true },
  sabit_gider_bitir: { risk: "orta", scope: "sube", roles: ADMIN, action: "costs.ts:endFixedExpense", undo: "kart", money: false },
  yatirim_kaydi: { risk: "orta", scope: "sube", roles: ADMIN, action: "costs.ts:saveInvestment", undo: "kart", money: false },
  kasa_epostasini_yeniden_gonder: { risk: "orta", scope: "sube", roles: ADMIN, action: "cash-report.ts:resendCashReportEmail", undo: "ekran", money: false },
  // T25 3. bölüm: kritik eşik, faturanın şubesi, "Alım yok (0)", bulgular. İlk kez yazılan eşiğin geri alması ekrandan
  kritik_stok_esigi: { risk: "dusuk", scope: "sube", roles: ADMIN, action: "stock-estimate.ts:saveStockThreshold", undo: "kart", money: false },
  faturanin_geldigi_sube: { risk: "orta", scope: "isletme", roles: ADMIN, action: "invoices.ts:setInvoiceBranch", undo: "kart", money: false },
  alim_yok_isaretle: { risk: "orta", scope: "isletme", roles: ADMIN, action: "consistency.ts:setNoPurchase", undo: "kart", money: false },
  bulgu_yaz: { risk: "dusuk", scope: "isletme", roles: ADMIN, action: "consistency.ts:saveFinding", undo: "kart", money: false },
  bulgu_cozuldu: { risk: "dusuk", scope: "isletme", roles: ADMIN, action: "consistency.ts:setFindingResolved", undo: "kart", money: false },
  // T25, § 2.8: kontrol listeleri, karaoke sayacı, kişisel hatırlatıcı. Müdür ekranda yaptığını yapar; liste düzenlemek yöneticinin.
  // Yeni maddenin ve ilk yanıtı sorun olan maddenin geri alması ekrandan
  kontrol_maddesi_yanitla: { risk: "orta", scope: "sube", roles: MANAGER, action: "checklists.ts:answerChecklistItem", undo: "kart", money: false },
  kontrol_listesi_ac: { risk: "orta", scope: "sube", roles: ADMIN, action: "checklists.ts:createChecklistTemplate", undo: "kart", money: false },
  kontrol_listesi_duzenle: { risk: "orta", scope: "sube", roles: ADMIN, action: "checklists.ts:updateChecklistTemplate", undo: "kart", money: false },
  kontrol_listesi_etkinlik: { risk: "orta", scope: "sube", roles: ADMIN, action: "checklists.ts:setChecklistTemplateActive", undo: "kart", money: false },
  kontrol_maddesi_kaydet: { risk: "orta", scope: "sube", roles: ADMIN, action: "checklists.ts:saveChecklistItem", undo: "kart", money: false },
  kontrol_maddesi_tasi: { risk: "dusuk", scope: "sube", roles: ADMIN, action: "checklists.ts:moveChecklistItem", undo: "kart", money: false },
  kontrol_maddesi_geri_ekle: { risk: "dusuk", scope: "sube", roles: ADMIN, action: "checklists.ts:setChecklistItemActive", undo: "ekran", money: false },
  karaoke_sayaci_baslat: { risk: "dusuk", scope: "sube", roles: MANAGER, action: "karaoke.ts:startKaraokeTimer", undo: "kart", money: false },
  karaoke_uzat: { risk: "orta", scope: "sube", roles: MANAGER, action: "karaoke.ts:extendKaraokeSession", undo: "ekran", money: false },
  karaoke_bitir: { risk: "dusuk", scope: "sube", roles: MANAGER, action: "karaoke.ts:endKaraokeSession", undo: "kart", money: false },
  hatirlaticim_kaydet: { risk: "dusuk", scope: "sube", roles: MANAGER, action: "user-reminders.ts:saveUserReminder", undo: "kart", money: false },
  hatirlaticim_tamamla: { risk: "dusuk", scope: "sube", roles: MANAGER, action: "user-reminders.ts:completeUserReminder", undo: "kart", money: false },
  hatirlaticim_ertele: { risk: "dusuk", scope: "sube", roles: MANAGER, action: "user-reminders.ts:postponeUserReminder", undo: "kart", money: false },
  // § 2.9: panelin şube görünümü (veri yazmaz) ve siteden yeniden okuma (yerine yazılan ayın eski değeri saklanmaz: geri alınmaz)
  sube_gorunumu: { risk: "dusuk", scope: "isletme", roles: ADMIN, action: "branches.ts:chooseBranchScope", undo: "kart", money: false },
  site_satislarini_yenile: { risk: "orta", scope: "isletme", roles: ADMIN, action: "site-sales.ts:refreshSiteSales", undo: "ekran", money: false },
};

/** Rol bu işlemin kartını açıp onaylayabilir mi (sözleşmenin `roles`'u; personel ve tanınmayan rol hiçbirinde) */
export const opAllowed = (name: OpName, role: string): boolean => (OP_META[name].roles as readonly string[]).includes(role);

/**
 * Kişiye bağlı para etkisinin modele giden tek satırı (tutarsız): vardiyada part-time ücreti (AS1-2, metni değişmez),
 * personel kartlarında maaş (AS1-5)
 */
export function personalMoneyNote(name: OpName): string {
  // dil-sabit: model okur
  return name.startsWith("personel_") ? "Bordro maliyeti farkı kartta gösterildi (tutar yalnız kartta)" : "Part-time ücret farkı kartta gösterildi (tutar yalnız kartta)";
}

/**
 * Yüksek riskli kartın çift onayı (docs/planlar/asistan-2.md § 4.7): kullanıcı Onayla'dan sonra tutarı yeniden yazar. Yazılan
 * metin Türkçe ya da İngilizce sayı ("12.500", "12500", "12.500,50", "12500.5", "₺", "TL" olabilir); kuruşu kuruşuna aynı
 * olmalı. Yüzde, boş ve okunamayan metin tutmaz. Tarayıcı ve sunucu aynı işlevle denetler. `dil`: kartın dili (kartDili;
 * okuyanın dili değil): İngilizce kartta tutar "1,250.50" yazılıdır ve öyle okunur, iki türlü okunan yazım ("1.250") tutmaz
 */
export function typedAmountMatches(typed: unknown, amount: number, dil: Dil = "tr"): boolean {
  if (typeof typed !== "string" || typed.includes("%") || typed.length > 40 || !Number.isFinite(amount)) return false;
  const v = dil === "en" ? ortakBicim(dil).tutarOku(typed) : parseNumberTR(typed);
  return typeof v === "number" && kurus(v) === kurus(amount);
}

/** Para etkisinin bir satırı: ne, ne kadar (₺; artı artış, eksi azalış), hangi ay (YYYY-AA, varsa) */
export interface OpMoney {
  label: string;
  delta: number;
  month?: string | null;
  /**
   * Tutarın para birimi (ISO kodu; PN10): yalnız ana para birimi olmayan şubenin kartında yazılır (Nairobi'nin kasadan
   * çıkanı "KES"). Yoksa Türk lirası: Türkiye kartının satırı ve yazısı değişmez
   */
  birim?: string;
  /**
   * Kişiye bağlı tutar (maaş hatırlatıcısı): yalnız kartta, modele giden özette değeri yazılmaz. Aracın bütün kartları öyleyse
   * `OpMeta.moneyPersonal`; bu, yalnız kaydı kişiye bağlı olan kartın satırıdır (OpCardLine.personal'ın para etkisindeki eşi)
   */
  personal?: true;
}

/** "+1.250,00 ₺" / "−80,00 ₺": işaret her zaman yazılır (sıfır işaretsiz) */
export function signedTL(delta: number): string {
  const r = kurus(delta);
  const abs = Math.abs(r).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return r > 0 ? `+${abs} ₺` : r < 0 ? `−${abs} ₺` : `${abs} ₺`;
}

/**
 * Para etkisi satırının tutarı, satırın para biriminde (PN10). Birim yoksa `signedTL`'in kendisi (Türkiye kartı bayt
 * bayt aynı); varsa işaret ve şubenin biçimi: "−2.500 KES" (kesirsiz para biriminde ondalık yok). Tanınmayan birimde
 * tutar yazılmaz ("—"). `dil`: kartın dili ("+1,250.00 ₺")
 */
export function signedPara(delta: number, birim?: string, dil: Dil = "tr"): string {
  if (birim === undefined && dil === "tr") return signedTL(delta);
  const p = ortakBicim(dil).paraBicimi(birim ?? ANA_PARA_BIRIMI);
  if (!p.bilinen) return PARA_BILINMIYOR;
  const r = kurus(delta);
  const abs = p.tl(Math.abs(r), p.kesir);
  if (abs === p.tl(0, p.kesir)) return abs;
  return r > 0 ? `+${abs}` : `−${abs}`;
}

/** Kartın Para etkisi bölümünün geçerli satırları (tarayıcıdan geri yüklenen bozuk kartta boş; birimi metin değilse satır düşer) */
export function moneyLines(v: unknown): OpMoney[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter(
      (m): m is OpMoney =>
        !!m &&
        typeof m === "object" &&
        typeof (m as OpMoney).label === "string" &&
        Number.isFinite((m as OpMoney).delta) &&
        ((m as OpMoney).birim === undefined || typeof (m as OpMoney).birim === "string"),
    )
    .slice(0, 8);
}
