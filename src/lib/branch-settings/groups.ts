/*
 * Şube başına ayar grupları (docs/SUBE.md › Şube başına ayarlar). Saf: sunucu (src/server/branch-settings.ts), ekranlar
 * ve testler aynı kütüğü okur.
 *
 * Her grup şube başına bir satırdır (branch_settings). "Diğer şubeyle aynı" sunulan grupta (`linkable`) şube kendi
 * değerini tutmaz, bağlandığı şubenin değerini kullanır; değer tek yerden düzenlenir. Seçenek kapatılınca o anki değer
 * şubeye kopyalanır (gizli alanlar kopyalanmaz, yeniden girilir). Bağ tek adımlıdır: hedef şube başka şubeye bağlı
 * olamaz.
 *
 * Geçiş: veri göçü yok. Satırı olmayan şube eski genel kayıttan okur, ama yalnız kaydın sahibi şube (`legacy`):
 * kasa raporu alıcıları Tuzla'nın (varsayılan şube), çalışanların kısa e-postası AsilPOS'un şubesinin (Marina). Öbür
 * şubeler "aynı" sunulan grupta örtük olarak varsayılan şubeye bağlı başlar, bugünkü davranış hiçbir şey yapmadan
 * sürer. Kayıt yoksa ortam değişkeni (CASH_REPORT_RECIPIENTS) ya da grubun varsayılanı.
 */

import { DEFAULT_BRANCH_ID, DEFAULT_BRANCHES } from "@/lib/branches";
import { CASH_EVENING_HOUR, defaultCashRecipients } from "@/lib/cash-report";
import type { ChannelKey } from "@/lib/commission/channels";
import { effectiveSettings, parseCommissionSettings, type ChannelSettings } from "@/lib/commission/report";
import { DEFAULT_SETTINGS, readAsilposSwitchDay } from "@/lib/constants";
import type { Dil } from "@/lib/dil";
import { menuKaynagiOku, type MenuKaynagi } from "@/lib/menu/pos-menu";
import { LEGACY_POS_BRANCH_ID } from "@/lib/pos/tills";
import { GECIS_GUNU_AYARI, SUBE_AYAR_GRUBU } from "@/lib/asilpos/eski-adlar";
import { magazaAzEsigiGecerli } from "@/lib/perakende/az-kalan";
import { clockSuffixTR } from "@/lib/reminders";
import { ulkeOf, VARSAYILAN_ULKE } from "@/lib/sube-tipi";
import { invoiceToStockOn, readInvoiceToStock, type InvoiceToStockChange } from "@/lib/stok-defteri/kabul";
import { STOCK_LEDGER_KIP_LABEL, STOCK_LEDGER_KIPS, type StockLedgerKip } from "@/lib/stok-defteri/mal-girisi";
import { PRESET_KEYS, PRESET_LABELS, presetText, shiftPresetsError, validPresetMinutes, type SavedShiftPreset } from "@/lib/vardiya";

import { CIHAZ_EN, subeAyariMetin } from "./metin";

type Env = Record<string, string | undefined>;

/** Eski genel kaydın sahibi: varsayılan şube (Tuzla) ya da AsilPOS'un şubesi (Marina) */
export type LegacyOwner = "default" | "asilpos";

export interface BranchSettingGroup<T extends Record<string, unknown> = Record<string, unknown>> {
  id: string;
  /** Kart başlığı ("Kasa raporu alıcıları") */
  label: string;
  /** Kartın altındaki tek cümle */
  description: string;
  /** "Diğer şubeyle aynı" sunulur mu (liste doğası gereği şubenin olan grupta hayır) */
  linkable: boolean;
  /**
   * Satırı olmayan şubenin varsayılan şubeye örtük bağı yalnız bu şubelerde; verilmezse her şubede. Verilen grupta
   * listede olmayan şube satırı yokken kendi (boş) ayarındadır
   */
  implicitLinkFor?: readonly string[];
  /** Eski genel kaydın sahibi şube: satırı yokken yalnız o şube eski kayıttan okur */
  legacy: LegacyOwner;
  /** Eski genel kaydın anahtarı (integration_state); yoksa null */
  legacyKey: string | null;
  /**
   * Eski genel kaydın settings tablosundaki alanları (alan → settings anahtarı; ör. geçiş günü `asilposGecisGunu`):
   * satırı yokken sahibi şube bunları da okur
   */
  legacySettings?: Readonly<Record<string, string>>;
  /**
   * Ad değişikliği (AsilPOS, plan A1): `id`'den önce okunan yeni grup adları. Satırlar ve kilit `id` (eski ad) ile
   * yazılır; yeni adlı satır varsa (temizlik PR'ı A3 taşıdıktan sonra) o okunur
   */
  readIds?: readonly string[];
  /** Ad değişikliği: `legacySettings` alanlarının yeni settings anahtarları, eskisinden önce okunur (yazılan eski anahtar) */
  legacySettingsNew?: Readonly<Record<string, string>>;
  /** Şifreli tutulan alanlar: istemciye yalnız "kayıtlı mı" gider, "aynı" kapatılınca kopyalanmaz, yedeğe girmez */
  secretFields: readonly string[];
  /** Kayıttan (satır ya da eski kayıt; eksik ya da bozuk alan varsayılana düşer) grubun değeri; `raw` boşsa varsayılan */
  read(raw: Record<string, unknown>, env: Env): T;
  /** Kısa özet ("2 alıcı · e-posta açık") */
  summary(v: T): string;
}

const strings = (v: unknown): string[] | null => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : null);

/** Kasa raporu e-postasının alıcıları, açık / kapalı ve WhatsApp numarası */
export interface CashReportSetting extends Record<string, unknown> {
  recipients: string[];
  emailEnabled: boolean;
  /** "WhatsApp ile gönder" bu numaranın sohbetini açar; boşsa sohbet seçici (grup da seçilir) */
  whatsapp: string | null;
}

/** AsilPOS gün sonunun çalışanlara giden kısa e-postası */
export interface CashStaffSetting extends Record<string, unknown> {
  staffRecipients: string[];
  /** Çalışan e-postasında tutarlar (ciro, ödeme türleri) görünsün mü; kapalıyken yalnız "gün sonu alındı", fiş sayısı */
  staffAmounts: boolean;
}

export const CASH_REPORT_GROUP: BranchSettingGroup<CashReportSetting> = {
  id: "kasa.rapor",
  label: "Kasa raporu alıcıları",
  description: "Personel raporu gönderince bu adreslere e-posta gider; WhatsApp numarası da burada.",
  linkable: true,
  // Gizlilik: alıcı listesi girilmemiş yeni şubenin raporu Tuzla'nın alıcılarına gitmez (e-posta gönderilmez). Örtük
  // "Tuzla ile aynı" yalnız geçişte var olan şubelerde (Marina) sürer, bugünkü tek liste bozulmasın
  implicitLinkFor: DEFAULT_BRANCHES.filter((b) => b.kind === "fiziksel").map((b) => b.id),
  legacy: "default",
  legacyKey: "cash.settings",
  secretFields: [],
  read: (raw, env) => ({
    recipients: strings(raw.recipients) ?? defaultCashRecipients(env),
    emailEnabled: typeof raw.emailEnabled === "boolean" ? raw.emailEnabled : true,
    whatsapp: typeof raw.whatsapp === "string" && raw.whatsapp ? raw.whatsapp : null,
  }),
  summary: (v) => (!v.emailEnabled ? "e-posta kapalı" : v.recipients.length ? `${v.recipients.length} alıcı` : "alıcı yok"),
};

export const CASH_STAFF_GROUP: BranchSettingGroup<CashStaffSetting> = {
  id: "kasa.calisan",
  label: "Çalışanların gün sonu e-postası",
  description: "AsilPOS gün sonu alınınca şubenin çalışanlarına kısa özet gider; rapor ayrıntısı gitmez.",
  // Çalışan listesi şubenin kendisinin: Tuzla'nın çalışanları Marina'nın gün sonunu almaz
  linkable: false,
  legacy: "asilpos",
  legacyKey: "cash.settings",
  secretFields: [],
  read: (raw) => ({
    staffRecipients: strings(raw.staffRecipients) ?? [],
    staffAmounts: raw.staffAmounts === true,
  }),
  summary: (v) => (v.staffRecipients.length ? `${v.staffRecipients.length} çalışan${v.staffAmounts ? " · tutarlarla" : ""}` : "kimse yok"),
};

/**
 * Paraşüt hesabı (docs/PARASUT.md › Şube başına Paraşüt hesabı). Satır yalnız bağı tutar: "aynı" açıkken şube
 * bağlandığı şubenin hesabını kullanır (tek bağlantı, tek eşitleme). Hesabın kendi ayarları (client_id, şifreli
 * client_secret, firma, başlangıç) ve oturumu Paraşüt ekranında, integration_state'te hesap adıyla durur
 * (src/server/parasut/config.ts). "Aynı" kapatılınca **kopyalanmaz**: aynı firma iki hesaptan iki kez eşitlenirse
 * faturalar çiftlenir; şube boş, yeni bir hesapla başlar ve "Paraşüt hesabını bağla" ister (bilinçli istisna)
 */
export const PARASUT_GROUP: BranchSettingGroup<Record<string, never>> = {
  id: "parasut",
  label: "Paraşüt hesabı",
  description: "Faturaların geldiği Paraşüt firması. Şubeler aynı firmadaysa tek bağlantı, tek eşitleme.",
  linkable: true,
  legacy: "default",
  legacyKey: "parasut.settings",
  secretFields: [],
  read: () => ({}),
  summary: () => "",
};

/** Komisyon ve yemek kartı kanallarının ayarı: kanal başına ödeme süresi (docs/KOMISYON.md) */
export interface CommissionSetting extends Record<string, unknown> {
  /** Kaydedilmiş süreler (eksik kanal varsayılan 30 gün; effectiveSettings) */
  channels: Partial<Record<ChannelKey, ChannelSettings>>;
}

/**
 * Komisyon ve yemek kartı kanalları (docs/KOMISYON.md › Şube). Sözleşme şube başına olabilir: Marina'nın Multinet'i
 * başka ödeme süresiyle çalışabilir. Sahibin varsayılanı "aynı": öbür şubeler örtük olarak Tuzla'ya bağlı başlar, eski
 * kayıt (integration_state › komisyon.ayar) Tuzla'nındır. Hakedişin takibinin başladığı gün (komisyon.since) ve
 * hakediş işaretleri işletme geneli kalır: faturalar ve banka işletmenindir
 */
export const COMMISSION_GROUP: BranchSettingGroup<CommissionSetting> = {
  id: "komisyon",
  label: "Komisyon ve yemek kartı kanalları",
  description: "Kanalların ödeme süresi: hakedişin, ayın son faturasından sonra kaç gün içinde gelmesi gerektiği.",
  linkable: true,
  legacy: "default",
  legacyKey: "komisyon.ayar",
  secretFields: [],
  read: (raw) => ({ channels: parseCommissionSettings(raw) }),
  summary: (v) => {
    const days = [...new Set(Object.values(effectiveSettings(v.channels)).map((c) => c.payDays))].sort((a, b) => a - b);
    return days.length === 1 ? `ödeme süresi ${days[0]} gün` : `ödeme süreleri ${days[0]}–${days[days.length - 1]} gün`;
  },
};

/** AsilPOS'un kasası olan şubenin ayarı: geçiş günü ve (isteğe bağlı) panelde saklanan anahtar */
export interface AsilposSetting extends Record<string, unknown> {
  /** AsilPOS'a geçiş günü (YYYY-MM-DD); boşsa kasa ModPOS sayılır (docs/ASILPOS.md › Geçiş günü) */
  switchDay: string | null;
  /** AsilPOS'un imza anahtarı (şifreli; yalnız sunucuda açılır). Yoksa ortamdaki ASILPOS_SYNC_SECRET */
  secret?: string;
}

/**
 * AsilPOS bağlantısı ve geçiş günü (docs/ASILPOS.md › Şubeler; çok şube, 27 Kasım 2026): her AsilPOS kasasının kendi
 * geçiş günü ve imza anahtarı. "Diğer şubeyle aynı" sunulmaz: geçiş günü şubenin kendi kasasının günüdür, anahtar da
 * şubeyi tanıtır (iki şubenin anahtarı aynı olamaz).
 * Eski kayıt (settings › GECIS_GUNU_AYARI) Marina'nın (geçildiği gün AsilPOS'un şubesi); anahtar yoksa ortamınki. Grubun
 * adı ve eski kaydın anahtarı eski adla yazılır (satırlar, kilit; src/lib/asilpos/eski-adlar.ts), yeni adlar önce okunur
 */
export const ASILPOS_GROUP: BranchSettingGroup<AsilposSetting> = {
  id: SUBE_AYAR_GRUBU,
  readIds: ["pos.asilpos"],
  label: "AsilPOS bağlantısı ve geçiş günü",
  description: "Şubenin AsilPOS kasasının geçiş günü ve imza anahtarı (her kasanın kendi anahtarı; panel şubeyi anahtardan tanır).",
  linkable: false,
  legacy: "asilpos",
  legacyKey: null,
  legacySettings: { switchDay: GECIS_GUNU_AYARI },
  legacySettingsNew: { switchDay: "asilposGecisGunu" },
  secretFields: ["secret"],
  read: (raw) => ({
    switchDay: readAsilposSwitchDay(raw.switchDay),
    ...(typeof raw.secret === "string" && raw.secret.trim() ? { secret: raw.secret.trim() } : {}),
  }),
  summary: (v) => (v.switchDay ? `geçiş günü ${v.switchDay.split("-").reverse().join(".")}` : "geçiş günü yok"),
};

/** ModPOS kasa föyünün şubeye göre ayarı */
export interface ModposSetting extends Record<string, unknown> {
  /** Ay rakamına yedek (docs/arsiv/MODPOS-API.md › Ay rakamına yedek): raporsuz günün cirosu föyden */
  monthFallback: boolean;
}

/**
 * ModPOS ay rakamına yedeği (geçmiş; docs/arsiv/MODPOS-API.md › Ay rakamına yedek): saklanan föyler eski ayların cirosuna
 * girsin mi. Canlı bağlantı ve ekrandaki anahtar kaldırıldı (docs/planlar/modpos-kaldirma.md › C1), değer okunur. Eski kayıt (settings › modposAyYedegi) Tuzla'nın, öbür şubeler örtük olarak "aynı" başlar
 * (bugünkü tek anahtar bütün föylere uygulanıyordu)
 */
export const MODPOS_GROUP: BranchSettingGroup<ModposSetting> = {
  id: "modpos",
  label: "Eski kasa ay yedeği",
  description: "Kasa raporu olmayan günün cirosu kapanmış eski kasa kaydından aya girsin mi.",
  linkable: true,
  legacy: "default",
  legacyKey: null,
  legacySettings: { monthFallback: "modposAyYedegi" },
  secretFields: [],
  read: (raw) => ({ monthFallback: raw.monthFallback === true }),
  summary: (v) => (v.monthFallback ? "ay yedeği açık" : "ay yedeği kapalı"),
};

/** Kasa raporunun beklendiği saatin sınırları (Türkiye saati; 05:00'ten önce gün döner) */
export const EVENING_HOUR_MIN = 12;
export const EVENING_HOUR_MAX = 23;

/** Şubenin çalışma takvimi */
export interface CalendarSetting extends Record<string, unknown> {
  /** Ayda kaç gün açık: başabaş ve günlük giderler (motorun acikGun'u) */
  openDays: number;
  /** Kasa raporunun beklendiği saat: bundan sonra zil ve Bugün bugünün raporunu sorar */
  eveningHour: number;
}

const intIn = (v: unknown, min: number, max: number): number | null => (typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : null);

/**
 * Çalışma takvimi (docs/SUBE.md › Şube başına ayarlar): ayda açık gün ve kasa raporunun beklendiği saat. Eski kayıt
 * (settings › acikGun) Tuzla'nın; öbür şubeler örtük olarak "aynı" başlar. Saat bugün sabitti (20:00)
 */
export const CALENDAR_GROUP: BranchSettingGroup<CalendarSetting> = {
  id: "isletme.takvim",
  label: "Çalışma takvimi",
  description: "Ayda kaç gün açık (başabaş ve günlük giderler) ve kasa raporunun hangi saatten sonra beklendiği.",
  linkable: true,
  legacy: "default",
  legacyKey: null,
  legacySettings: { openDays: "acikGun" },
  secretFields: [],
  read: (raw) => ({
    openDays: intIn(raw.openDays, 1, 31) ?? DEFAULT_SETTINGS.acikGun,
    eveningHour: intIn(raw.eveningHour, EVENING_HOUR_MIN, EVENING_HOUR_MAX) ?? CASH_EVENING_HOUR,
  }),
  summary: (v) => `ayda ${v.openDays} gün · rapor ${clockSuffixTR(`${String(v.eveningHour).padStart(2, "0")}:00`, "abl")} sonra`,
};

/**
 * Banka POS'unun (yazarkasa) türü. `tokenkablo`: Tuzla'nın Beko'su (kablolu Token yazarkasa; AsilPOS'un sağlayıcı adıyla
 * aynı kimlik, TUT-1 PR-8): ayrı mali Z basar, banka gün sonunu AsilPOS'a vermez
 */
export const TILL_DEVICES = [
  { id: "pavo", label: "Pavo" },
  { id: "tokenx", label: "TokenX" },
  { id: "tokenkablo", label: "Beko (Token kablolu)" },
  { id: "diger", label: "Başka bir cihaz" },
] as const;

export type TillDevice = (typeof TILL_DEVICES)[number]["id"];

/** Şubenin banka POS'u ve yazarkasası */
export interface TillDeviceSetting extends Record<string, unknown> {
  /** Cihazın türü; boşsa bilinmiyor (AsilPOS'lu şubede AsilPOS'un gönderdiği) */
  device: TillDevice | null;
  /** Yazarkasanın sicil (seri) numarası: e-postada ve Kasa'da hangi cihazın Z'si olduğu */
  registerNo: string | null;
  /** Banka POS'unun bankası */
  bank: string | null;
}

const text = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

/**
 * Banka POS ve yazarkasa (docs/SUBE.md › Şube başına ayarlar): cihaz şubenin kendisinin, "aynı" sunulmaz. Eski kayıt
 * yok: boşken her şey bugünkü gibi (AsilPOS'lu şubede cihaz AsilPOS'un gönderdiğinden, yoksa Pavo)
 */
export const TILL_DEVICE_GROUP: BranchSettingGroup<TillDeviceSetting> = {
  id: "kasa.cihaz",
  label: "Banka POS ve yazarkasa",
  description: "Şubenin banka POS'u (Pavo, TokenX, Beko…), yazarkasanın sicil numarası ve bankası.",
  linkable: false,
  legacy: "default",
  legacyKey: null,
  secretFields: [],
  read: (raw) => ({
    device: TILL_DEVICES.some((d) => d.id === raw.device) ? (raw.device as TillDevice) : null,
    registerNo: text(raw.registerNo, 40),
    bank: text(raw.bank, 60),
  }),
  summary: (v) => [v.device ? tillDeviceLabel(v.device) : "cihaz belirtilmedi", v.registerNo ? `sicil ${v.registerNo}` : null].filter(Boolean).join(" · "),
};

/** Türkiye'nin yazarkasaları (ÖKC): Pavo, TokenX, Beko. Ülkesi TR olmayan şubede seçilmez (KP-10) */
export const TURKIYE_TILL_DEVICES: readonly TillDevice[] = ["pavo", "tokenx", "tokenkablo"];

/**
 * Şubede Türkiye'nin cihazları (Pavo banka gün sonu, ÖKC yazarkasa) beklenir mi: ülkesi TR (profili okunmamış şube dahil).
 * Kartın cihaz listesi (tillDevicesFor) ve AsilPOS gün sonunun cihaz boşlukları, fotoğraf isteği ve e-postanın cihaz
 * bölümü (P12; src/lib/asilpos/gun-sonu.ts AutoDevice.turkiyeCihazi) aynı ayrımı kullanır
 */
export function turkiyeCihaziOf(country: string | null | undefined): boolean {
  return ulkeOf(country).kod === VARSAYILAN_ULKE;
}

/**
 * Şubenin "Banka POS ve yazarkasa" kartında seçilebilen cihazlar (KP-10): Türkiye şubesinde (ve profili okunmamış
 * şubede) bugünkü liste, aynı dizi; ülkesi TR olmayan şubede yalnız "Başka bir cihaz" (Türkiye'nin yazarkasaları yok)
 */
export function tillDevicesFor(country: string | null | undefined): readonly (typeof TILL_DEVICES)[number][] {
  if (turkiyeCihaziOf(country)) return TILL_DEVICES;
  return TILL_DEVICES.filter((d) => !TURKIYE_TILL_DEVICES.includes(d.id));
}

/**
 * Cihazın şubede kaydedilip kaydedilemeyeceği; olursa null. Ülkesi TR olmayan şubede Türkiye'nin yazarkasası yeni
 * seçilemez; kayıtlı değer (`current`) aynen yeniden kaydedilebilir (sicil ya da banka değişirken kayıt düşmesin)
 */
export function tillDeviceError(device: TillDevice | null, country: string | null | undefined, current: TillDevice | null, dil: Dil = "tr"): string | null {
  if (!device || device === current || tillDevicesFor(country).some((d) => d.id === device)) return null;
  return subeAyariMetin(dil).cihazTurkiye(tillDeviceLabel(device, dil));
}

/** Cihazın adı ("Pavo"); çevrilen ad yalnız gösterilir */
export function tillDeviceLabel(device: TillDevice, dil: Dil = "tr"): string {
  if (dil === "en" && CIHAZ_EN[device]) return CIHAZ_EN[device];
  return TILL_DEVICES.find((d) => d.id === device)?.label ?? device;
}

/**
 * Gün sonu fişinin sahibi, ilgi ekiyle ("Pavo'nun", "TokenX'in", "banka POS'unun"): akşam hatırlatmasının metni. Cihaz
 * belirtilmediyse bugünkü metin (AsilPOS'lu şubenin cihazı Pavo)
 */
export function tillDeviceGenitive(device: TillDevice | null): string {
  if (device === "tokenx") return "TokenX'in";
  if (device === "tokenkablo") return "Beko'nun";
  if (device === "diger") return "banka POS'unun";
  return "Pavo'nun";
}

/**
 * Akşam hatırlatmasının cihazı (src/server/bell/kasa.ts tillEvenings): şubenin seçtiği; seçilmediyse Türkiye şubesinde
 * null (bugünkü metin, "Pavo'nun"), ülkesi TR olmayan şubede "diger" ("banka POS'unun"). Pavo, TokenX ve Beko Türkiye'nin
 * cihazları; o şubenin "Banka POS" kartında seçenek değil (KP-10, tillDevicesFor)
 */
export function tillDeviceFor(device: TillDevice | null, country: string | null | undefined): TillDevice | null {
  return device ?? (ulkeOf(country).kod === VARSAYILAN_ULKE ? null : "diger");
}

/** Şubenin kör sayım ayarı */
export interface BlindCountSetting extends Record<string, unknown> {
  /**
   * Kör sayım açık mı; null: hiç seçilmedi, varsayılan geçer (kasası ModPOS olan şubede açık, AsilPOS'un şubesinde
   * kapalı: orada sayım zaten AsilPOS'ta kördür). Kural src/lib/kor-sayim.ts blindCountOn
   */
  enabled: boolean | null;
}

/**
 * Kör sayım (docs/KASA-RAPORU.md › Kör sayım; Dalga 2, 25 Kasım 2026): personel önce çekmecedeki nakdi sayıp kilitler,
 * olması gereken ve kasa farkı ancak sonra görünür. Ayar şubenin kendisinin, "aynı" sunulmaz. Eski kayıt yok: seçilmemişken
 * varsayılan (ModPOS'taki şubede açık)
 */
export const BLIND_COUNT_GROUP: BranchSettingGroup<BlindCountSetting> = {
  id: "kasa.kor",
  label: "Kör sayım",
  description: "Personel önce çekmecedeki nakdi sayıp kilitler; olması gereken ve kasa farkı sonra görünür.",
  linkable: false,
  legacy: "default",
  legacyKey: null,
  secretFields: [],
  read: (raw) => ({ enabled: typeof raw.enabled === "boolean" ? raw.enabled : null }),
  summary: (v) => (v.enabled === null ? "varsayılan" : v.enabled ? "açık" : "kapalı"),
};

/** Şubenin sürekli stok ayarı: faturayla stok girişi, günden itibaren (tarihli) */
export interface StockLedgerSetting extends Record<string, unknown> {
  /**
   * Faturayla stok girişi değişiklikleri, gün sırasıyla ("şu günden itibaren aç / kapa"). Hiç değişiklik yoksa AÇIK: şubenin
   * eşlenmiş fatura kalemleri kendi gününde stoğa girer (kural src/lib/stok-defteri/kabul.ts)
   */
  invoiceToStock: InvoiceToStockChange[];
  /**
   * Şubenin stok kipi (ST1-4c, tasarım §9.1): faturalı ya da faturasız; yalnız uyarıların dilini değiştirir. null: seçilmedi,
   * şubenin fatura bağlantısından (src/lib/stok-defteri/mal-girisi.ts › effectiveKip)
   */
  kip: StockLedgerKip | null;
}

/**
 * Sürekli stok (docs/STOK-DEFTERI.md › Faturayla stok girişi; ST1-5a): şube sahibi (yönetici) faturanın stoğa otomatik
 * girmesini açıp kapatır. Kapalı günün faturası "Bekleyen girişler"de "Stoğa ekle bekliyor" durur. Ayar TARİHLİ: değişince
 * önceki girişler kalır, defterin geçmişi zıplamaz. Şubenin kendisinin, "aynı" sunulmaz; kart yalnız şubenin fatura
 * bağlantısı varsa görünür. Aynı gruba sonraki sürümler (mal girişi kipi, ST1-4) eklenir
 */
export const STOCK_LEDGER_GROUP: BranchSettingGroup<StockLedgerSetting> = {
  id: "stok.defter",
  label: "Faturayla stok girişi",
  description: "Faturanın hammaddeye bağlı kalemleri stoğa kendiliğinden girsin mi; kapatırsanız siz “Stoğa ekle” dersiniz.",
  linkable: false,
  legacy: "default",
  legacyKey: null,
  secretFields: [],
  read: (raw) => ({ invoiceToStock: readInvoiceToStock(raw.invoiceToStock), kip: (STOCK_LEDGER_KIPS as readonly unknown[]).includes(raw.kip) ? (raw.kip as StockLedgerKip) : null }),
  summary: (v) => `${v.invoiceToStock.length ? (v.invoiceToStock.at(-1)!.on ? "açık" : "kapalı") : "açık (varsayılan)"}${v.kip ? ` · ${STOCK_LEDGER_KIP_LABEL[v.kip].toLocaleLowerCase("tr")}` : ""}`,
};

/** Ayarın o günkü durumu (kısayol; kural kabul.ts) */
export const stockLedgerInvoiceOn = (v: Pick<StockLedgerSetting, "invoiceToStock">, day: string) => invoiceToStockOn(v.invoiceToStock, day);

/** Şubenin hazır vardiyaları (sabahçı / akşamcı) */
export interface ShiftPresetSetting extends Record<string, unknown> {
  /**
   * Kaydedilmiş saatler (sıra sabahçı, akşamcı; boş liste: şubede hazır vardiya yok); null: hiç seçilmedi, bugünkü sabit
   * saatler geçer (src/lib/vardiya.ts SHIFT_PRESETS: Tuzla ve Marina'nınki, öbür şubede yok). Çözüm shiftPresetsOf
   */
  presets: SavedShiftPreset[] | null;
}

/** Kayıttaki liste: tanınan anahtar ve geçerli saatler (bozuk öğe atlanır, anahtar başına bir); dizi değilse null */
function readShiftPresets(v: unknown): SavedShiftPreset[] | null {
  if (!Array.isArray(v)) return null;
  const out: SavedShiftPreset[] = [];
  for (const key of PRESET_KEYS) {
    const p = v.find((x): x is Record<string, unknown> => !!x && typeof x === "object" && (x as Record<string, unknown>).key === key);
    if (p && validPresetMinutes(p.startMin, p.endMin)) out.push({ key, startMin: p.startMin as number, endMin: p.endMin as number });
  }
  // Aynı saatli ikinci vardiya okunmaz (ad saatlerden türer; yazım bunu zaten reddeder)
  return shiftPresetsError(out) ? out.slice(0, 1) : out;
}

/**
 * Hazır vardiyalar (docs/VARDIYA.md › Hazır vardiyalar; 26 Kasım 2026): Vardiya ekranındaki S (sabahçı) ve A
 * (akşamcı) düğmelerinin, "s" / "a" kısaltmasının, yazarak doldurmanın ve PDF'in saatleri. Saatler şubenin açılışına
 * bağlıdır: "aynı" sunulmaz (Tuzla ile Marina'nın saatleri bugün de ayrı; örtük "aynı" Marina'nın saatlerini
 * değiştirirdi). Eski kayıt yok: seçilmemişken bugünkü sabit saatler (SHIFT_PRESETS)
 */
export const SHIFT_PRESET_GROUP: BranchSettingGroup<ShiftPresetSetting> = {
  id: "vardiya.hazir",
  label: "Hazır vardiyalar",
  description: "Vardiya ekranında S (sabahçı) ve A (akşamcı) düğmelerinin yazdığı saatler.",
  linkable: false,
  legacy: "default",
  legacyKey: null,
  secretFields: [],
  read: (raw) => ({ presets: readShiftPresets(raw.presets) }),
  summary: (v) =>
    v.presets === null ? "varsayılan saatler" : v.presets.length ? v.presets.map((p) => `${PRESET_LABELS[p.key]} ${presetText(p)}`).join(" · ") : "hazır vardiya yok",
};

/** Şubenin menü kaynağı (kip): kasa ürünü ve fiyatı nereden alır */
export interface PosMenuSetting extends Record<string, unknown> {
  kaynak: MenuKaynagi;
}

/**
 * Menünün kaynağı (docs/ASILPOS.md › Kasanın menü ucu; tasarım docs/planlar/kasa-menu-panelden.md §5.1): `site`
 * (varsayılan; kasa bugünkü gibi çalışır), `karma`, `panel`. "Diğer şubeyle aynı" sunulmaz: bir şubenin kipi öbürünü
 * izlemez. Eski kayıt yok: satırı olmayan şube `site`. **Bugün yalnız okunur:** hiçbir ekran ve eylem yazmaz (Şube
 * ayarları › AsilPOS'ta bir satır); yazım tek işlevdedir (src/server/asilpos/menu.ts › writeMenuKaynagi: kip ve şubenin
 * menü işareti aynı işlemde) ve geçiş ekranıyla (P3, P6) bağlanacak
 */
export const POS_MENU_GROUP: BranchSettingGroup<PosMenuSetting> = {
  id: "pos.menu",
  label: "Menünün kaynağı",
  description: "Kasanın ürünleri ve fiyatları nereden aldığı.",
  linkable: false,
  legacy: "default",
  legacyKey: null,
  secretFields: [],
  read: (raw) => ({ kaynak: menuKaynagiOku(raw.kaynak) }),
  summary: (v) => v.kaynak,
};

/**
 * Şubenin kasadaki kimliği (TUT-1 PR-4; docs/ASILPOS.md › Kimlik): fişte, kasanın başlığında ve bildiriminde görünen işletme
 * adı, adres, telefon, fiş üstü ve fiş altı. Kasanın bağlantı sorusunun yanıtında `kimlik` olarak gider (yalnız dolu
 * alanlar) ve kasanın yerel ayarının üstüne biner. Alan adları kasa sözleşmesinin adlarıdır
 */
export interface BranchIdentitySetting extends Record<string, unknown> {
  isletme: string | null;
  adres: string | null;
  telefon: string | null;
  fisUst: string | null;
  fisAlt: string | null;
}

/** Alanların en çok uzunluğu: kasanın Yönetim › Ayarlar sınırları (kasa `server/sync/panel-kimlik.ts` ALANLAR) */
export const BRANCH_IDENTITY_MAX: Readonly<Record<keyof BranchIdentitySetting, number>> = { isletme: 60, adres: 200, telefon: 30, fisUst: 300, fisAlt: 300 };
/** Satır sonu kalan alanlar (fiş üstü ve altı); öbürlerinde satır sonu da düşer */
export const BRANCH_IDENTITY_MULTILINE: readonly (keyof BranchIdentitySetting)[] = ["fisUst", "fisAlt"];
export const BRANCH_IDENTITY_FIELDS = Object.keys(BRANCH_IDENTITY_MAX) as (keyof BranchIdentitySetting)[];

/**
 * Kimlik alanının temiz hâli (kasanın okuyucusuyla aynı kural): metin değilse ya da boşsa null; denetim karakterleri düşer
 * (fiş üstü ve altında satır sonu kalır, Windows satır sonu tek satır sonuna iner), baştaki ve sondaki boşluk kırpılır,
 * uzunluk sınıra kesilir
 */
export function identityText(field: keyof BranchIdentitySetting, v: unknown): string | null {
  if (typeof v !== "string") return null;
  const multi = BRANCH_IDENTITY_MULTILINE.includes(field);
  const clean = (multi ? v.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, "") : v.replace(/[\u0000-\u001f\u007f]/g, "")).trim().slice(0, BRANCH_IDENTITY_MAX[field]).trim();
  return clean || null;
}

/**
 * İşletme adı ve fiş (TUT-1 PR-4): şubenin kendisinin, "aynı" sunulmaz (adres ve telefon şubeye özgü; Tuzla ve Marina aynı
 * biçimde, ayrı değerle). Eski kayıt yok: boşken hiçbir alan kasaya gitmez, kasa kendi ayarını kullanır (bugünkü davranış)
 */
export const BRANCH_IDENTITY_GROUP: BranchSettingGroup<BranchIdentitySetting> = {
  id: "sube.kimlik",
  label: "İşletme adı ve fiş",
  description: "AsilPOS kasasının fişinde ve başlığında görünen işletme adı, adres, telefon, fiş üstü ve fiş altı.",
  linkable: false,
  legacy: "default",
  legacyKey: null,
  secretFields: [],
  read: (raw) => ({
    isletme: identityText("isletme", raw.isletme),
    adres: identityText("adres", raw.adres),
    telefon: identityText("telefon", raw.telefon),
    fisUst: identityText("fisUst", raw.fisUst),
    fisAlt: identityText("fisAlt", raw.fisAlt),
  }),
  summary: (v) => {
    const dolu = BRANCH_IDENTITY_FIELDS.filter((k) => v[k] !== null).length;
    return dolu ? `${v.isletme ?? "ad kasada"} · ${dolu} alan` : "kasanın kendi ayarı";
  },
};

/** Mağazanın varsayılan KDV'si */
export interface StoreVatSetting extends Record<string, unknown> {
  /**
   * Kendi oranı seçilmemiş ürünlerin KDV kodu: ülkenin tablosundan (src/lib/perakende/vergi.ts; Türkiye "20", "10", "1",
   * "0"; Kenya "B", "C", "A"). null: seçilmedi (Türkiye'de ürün kasaya gitmez, Kenya'da B). Tabloda olmayan kayıt
   * kullanılmaz (subeKdvVarsayilani)
   */
  varsayilan: string | null;
}

/** Saklanan kodun biçimi (src/lib/perakende/katalog.ts VERGI_KODU_BICIMI ile aynı; ülkenin tablosu okunurken denetlenir) */
const STORE_VAT_CODE = /^[A-Z0-9]{1,4}$/;

/**
 * Mağazanın KDV'si (sahibin kararı, 14 Aralık 2026; docs/PERAKENDE-KATALOG.md §7.1): mağaza şubesi (iş türü perakende)
 * varsayılan oranını ülkesinin tablosundan seçer; ürün kendi oranını seçebilir. Yalnız mağaza yazar ve okur (yazım
 * src/server/perakende/katalog.ts magazaKdvYaz: mağaza kapısı, şube kilidi, işlem geçmişi ve menü işareti tek işlemde);
 * kafeye kart da okuma da yok. Şubenin kendisinin, "aynı" sunulmaz. Eski kayıt yok
 */
export const STORE_VAT_GROUP: BranchSettingGroup<StoreVatSetting> = {
  id: "magaza.kdv",
  label: "Mağazanın KDV'si",
  description: "Kendi oranı seçilmemiş ürünlerin kasaya giden KDV oranı; yalnız mağaza şubesinde.",
  linkable: false,
  legacy: "default",
  legacyKey: null,
  secretFields: [],
  read: (raw) => ({ varsayilan: typeof raw.varsayilan === "string" && STORE_VAT_CODE.test(raw.varsayilan) ? raw.varsayilan : null }),
  summary: (v) => (v.varsayilan ? `varsayılan ${v.varsayilan}` : "seçilmedi"),
};

/** Mağazanın varsayılan az kalan eşiği */
export interface StoreLowStockSetting extends Record<string, unknown> {
  /** Kendi eşiği yazılmamış ürünlerin eşiği (1 ile 999 arası tam sayı); null: seçilmedi, panelin varsayılanı (3) geçer */
  varsayilan: number | null;
}

/**
 * Mağazanın varsayılan az kalan eşiği (docs/MAGAZA-STOK.md › Az kalan eşiği): kendi eşiği yazılmamış ürün bununla az kalan
 * sayılır. Stok özeti ekranında yazılır (src/server/perakende/az-kalan.ts); yalnız mağaza yazar ve okur, kafeye kart da
 * okuma da yok. Seçilen eşik kasaya menü kaleminin `azEsigi` alanıyla gider: yazım menü işaretini oynatır. Şubenin kendisinin, "aynı" sunulmaz. Eski kayıt yok
 */
export const STORE_LOW_STOCK_GROUP: BranchSettingGroup<StoreLowStockSetting> = {
  id: "magaza.az-kalan",
  label: "Mağazanın az kalan eşiği",
  description: "Kendi eşiği yazılmamış ürünler stokta bu kadar ya da daha az kalınca az kalan sayılır; yalnız mağaza şubesinde.",
  linkable: false,
  legacy: "default",
  legacyKey: null,
  secretFields: [],
  read: (raw) => ({ varsayilan: magazaAzEsigiGecerli(raw.varsayilan) ? raw.varsayilan : null }),
  summary: (v) => (v.varsayilan !== null ? `varsayılan ${v.varsayilan}` : "seçilmedi"),
};

/** Haftalık özetin tabanları, şubenin parasıyla (tam sayı); null: girilmedi, bugünkü sayı geçer */
export interface OzetTabaniSetting extends Record<string, unknown> {
  /** Tutarlı maddenin (kasa eksiği) tabanı; girilmemişse WEEKLY_MIN_TL (100) */
  madde: number | null;
  /** Stok farkı maddesinin tabanı; girilmemişse WEEKLY_STOCK_MIN_TL (500) */
  stok: number | null;
}

/** Tabanın sınırları: tam sayı, şubenin parasıyla. Para birimine göre sınır yok (para birimi sabiti yazılmaz) */
export const OZET_TABANI_MIN = 1;
export const OZET_TABANI_MAX = 1_000_000_000;

/** Kayıttaki taban: sınırlar içinde tam sayı; değilse null (girilmemiş sayılır) */
function readOzetTabani(v: unknown): number | null {
  return typeof v === "number" && Number.isInteger(v) && v >= OZET_TABANI_MIN && v <= OZET_TABANI_MAX ? v : null;
}

/**
 * Kartta yazılan taban: boş → null (bugünkü sayı), değilse sınırlar içinde tam sayı ("1.000" ve "1000" aynı). Yalnız rakam
 * ve binlik nokta okunur: genel okuyucu (parseNumberTR) "1,000"ı 1, "500%"ü 5 okurdu; yanlış yazım sessizce başka tabana
 * dönmez, hata verir. Binlik işareti yazanın dilininkidir (İngilizcede virgül), değer aynı. Sunucu aynı sınırı ayrıca denetler
 * (saveOzetTabani)
 */
export function ozetTabaniGirdisi(text: string, dil: Dil = "tr"): { value: number | null } | { error: string } {
  const soz = subeAyariMetin(dil).taban;
  const t = text.replace(/[\s\u00a0\u202f]/g, "");
  if (!t) return { value: null };
  const m = (dil === "en" ? /^(-?)(\d{1,3}(?:,\d{3})+|\d+)$/ : /^(-?)(\d{1,3}(?:\.\d{3})+|\d+)$/).exec(t);
  if (!m) return { error: soz.tamSayi };
  const v = Number(m[2].replace(/[.,]/g, "")) * (m[1] ? -1 : 1);
  if (v < OZET_TABANI_MIN) return { error: soz.enAz(OZET_TABANI_MIN) };
  if (v > OZET_TABANI_MAX) return { error: soz.cokBuyuk };
  return { value: v };
}

/**
 * Haftalık özetin tabanı (PN09-taban; docs/HAFTALIK-OZET.md › Başka para birimli şube): para birimi Türk lirası olmayan
 * şubenin ayrı haftalık özetinde bundan az tutarlı madde yer almaz. Değer şubenin parasıyladır, çevrilmez; ülke ya da
 * para birimi tablosunda taban yok (sahip yabancı para birimi için sayı vermedi, para dönüşümü yasak). Kart ve yazım
 * yalnız yabancı para birimli şubede (src/lib/ozet-para.ts ozetTabaniKartiAcik): Türk lirası özeti işletme genelidir,
 * tabanı bugünkü sayılar. Şubenin kendisinin, "aynı" sunulmaz (iki şubenin parası ayrı olabilir). Eski kayıt yok:
 * girilmemişken bugünkü sayılar (100 ve 500, şubenin parasıyla), özet bugünkü gibi
 */
export const OZET_TABANI_GROUP: BranchSettingGroup<OzetTabaniSetting> = {
  id: "ozet.taban",
  label: "Haftalık özetin tabanı",
  description: "Haftalık özete bundan az tutarlı madde girmez; tutar şubenin parasıyla, çevrilmez.",
  linkable: false,
  legacy: "default",
  legacyKey: null,
  secretFields: [],
  read: (raw) => ({ madde: readOzetTabani(raw.madde), stok: readOzetTabani(raw.stok) }),
  summary: (v) => [v.madde !== null ? `madde ${v.madde}` : null, v.stok !== null ? `stok farkı ${v.stok}` : null].filter(Boolean).join(" · ") || "varsayılan",
};

/** Şube başına tutulan gruplar (sıra Şube ayarları ekranının sırası) */
export const BRANCH_SETTING_GROUPS = [
  CASH_REPORT_GROUP,
  CASH_STAFF_GROUP,
  PARASUT_GROUP,
  COMMISSION_GROUP,
  ASILPOS_GROUP,
  MODPOS_GROUP,
  CALENDAR_GROUP,
  TILL_DEVICE_GROUP,
  BLIND_COUNT_GROUP,
  SHIFT_PRESET_GROUP,
  POS_MENU_GROUP,
  STOCK_LEDGER_GROUP,
  BRANCH_IDENTITY_GROUP,
  STORE_VAT_GROUP,
  STORE_LOW_STOCK_GROUP,
  OZET_TABANI_GROUP,
] as const;

export type BranchSettingGroupId = (typeof BRANCH_SETTING_GROUPS)[number]["id"];

export function branchSettingGroup(id: string): BranchSettingGroup | null {
  return (BRANCH_SETTING_GROUPS as readonly BranchSettingGroup[]).find((g) => g.id === id || g.readIds?.includes(id)) ?? null;
}

/**
 * Henüz bütün şubelerde ortak olan ama şubeye göre değişebilecek ayarlar. Şube ayarları ekranı bunları "şimdilik ortak"
 * diye adıyla söyler: sahip hangisinin şubeye göre değişmediğini bilir. Uyarı sesi saatleri tarayıcıda ve bildirim
 * işçisinde (public/sw.js) sabit, kontrol listesi hatırlatmaları tek bir dilim takvimiyle gider. Hazır vardiya saatleri
 * 26 Kasım 2026'dan beri şube başına (SHIFT_PRESET_GROUP)
 */
export const SHARED_FOR_NOW: readonly { id: string; label: string }[] = [
  { id: "uyari.saatleri", label: "Uyarı sesi saatleri (09:00–01:00)" },
  { id: "kontrol.saatleri", label: "Kontrol listesi hatırlatma saatleri" },
];

/**
 * Eski genel kaydın sahibi şubenin kimliği. Tarihsel bir gerçek: eski kayıt şube başına ayarlara geçildiği gün AsilPOS'un
 * şubesinindi (Marina, `LEGACY_POS_BRANCH_ID`). Bu yüzden kütükteki AsilPOS kasalarına bağlanmaz; kasa kaynağı sonradan
 * değişse de eski kaydı okuyan şube değişmez
 */
export function legacyOwnerId(group: Pick<BranchSettingGroup, "legacy">): string {
  return group.legacy === "asilpos" ? LEGACY_POS_BRANCH_ID : DEFAULT_BRANCH_ID;
}

/** Grubun okunan adları, öncelik sırasıyla: yeni adlar (`readIds`), sonra yazılan ad (`id`) */
export function groupReadIds(group: Pick<BranchSettingGroup, "id" | "readIds">): string[] {
  return [...(group.readIds ?? []), group.id];
}

/** Değerin şifresiz alanları (satırın `value`'su; gizli alanlar `secrets`'ta) */
export function plainFields<T extends Record<string, unknown>>(group: Pick<BranchSettingGroup, "secretFields">, value: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    if (k === "__proto__" || k === "constructor" || k === "prototype" || group.secretFields.includes(k)) continue;
    out[k] = v;
  }
  return out;
}
