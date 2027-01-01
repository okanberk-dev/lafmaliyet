/**
 * Ayarlar'ın Asistan, Fotoğraftan okuma, Muhasebe paketi, fatura ve hammadde listeleri, site bağlantısı sınaması ve Asistan
 * görüşmeleri sayfası uydurma verilerle, her durumuyla çizilmiş ve dokunulmuş (tests/dil-ayarlar-liste.test.ts). Veri okuyan
 * işlevler, eylemler ve bildirim balonu taklit; saat sabit.
 */

import { createRequire } from "node:module";

import { createElement, Fragment, type ComponentProps, type Context, type FunctionComponent, type ReactElement, type ReactNode } from "react";

import type { IngredientListItem, IngredientPlaceCount } from "../../src/app/panel/ayarlar/ingredient-list-rows";
import type { InvoiceCategoryItem } from "../../src/app/panel/ayarlar/invoice-category-rows";
import { DilSaglayici } from "../../src/components/dil/dil-saglayici";
import { anaAdminEmail } from "../../src/lib/asilpos/kurulum";
import { describeStanding, STANDING_DAY_CHOICES, STANDING_MAX_DAYS, STANDING_MAX_RECORDS, STANDING_TOOLS, standingBugunText, standingCloseText, standingNeedsBranch, standingRunText, type IzinDuragi, type StandingDurum, type StandingRun, type StandingRunStatus } from "../../src/lib/assistant/kalici-izin";
import { izinMetin } from "../../src/lib/assistant/kalici-izin-metin";
import { OP_META } from "../../src/lib/assistant/op-contract";
import { weekdayShort, weekdaysText } from "../../src/lib/checklists";
import { ortakBicim } from "../../src/lib/dil/ortak-bicim";
import type { Dil } from "../../src/lib/dil";
import type { IngredientListKind } from "../../src/lib/ingredient-lists";
import type { StandingView } from "../../src/server/kalici-izin-kayit";

import { sahne } from "./kanca-sahnesi";
import { dildeCiz } from "./kullanici-cizimleri";
import { adi, bildirimTaklidi, eylemTaklidi, koy, RET, TAMAM, type Dokunus, type Olay, type Parca } from "./sube-cizimleri";
import { coz } from "./sunucu-cizimi";

const YOL = "/panel/ayarlar";
type El = ReactElement<Record<string, unknown>>;

/** Kişilerin yazdığı adlar: iki dilde yazıldığı gibi kalır */
export const YAZILAN = {
  sube: "Kadıköy Şubesi",
  kisi: "Ayşe Örnek",
  kategori: "Kırtasiye gideri",
  harcama: "Büro giderleri",
  raf: "ESKİ RAF",
  raf2: "ÖN TEZGÂH",
  tur: "Baharat çeşitleri",
  soru: "Dünkü ciro ne kadar?",
  arac: "ay_ozeti",
  asistanAdi: "Görüşme Yardımcısı",
  urun: "Özel Matcha",
} as const;

// ---------------------------------------------------------------- Sunucunun yerine sahteler

let istekDil: Dil = "tr";
/** Kartın okuduğu veri: çizimden önce konur */
interface Veri {
  asistan?: { ayar: object; ay: object | null; satirlar: object[] | null; ortam: Record<string, boolean>; kurulum?: object; ses?: object | null };
  foto?: { ayar: object; kullanim: object; kalem: object; kurulu: boolean; depo: { driver: string } | null; sayim: object | null };
  secili?: object | null;
  kisi?: { subeKapsami: string[] } | null;
  liste?: object[];
  gorusme?: object | null;
  kategoriler?: readonly object[];
  gruplar?: readonly object[];
  defter?: string[];
  faturaKategorileri?: readonly object[];
  /** Kalıcı izinler: yalnız asıl yöneticide okunur (`izinler` null: liste okunamadı) */
  izin?: { izinler: ((dil: Dil) => StandingView[]) | null; durak?: IzinDuragi };
  /** `db.select()` sorgularının yanıtları, sırayla */
  sorgular?: object[][];
}
let veri: Veri = {};
export const okumalar: string[] = [];

const sube = (id: string, name: string, x: object = {}) => ({ id, name, kind: "fiziksel", posSource: "asilpos", active: true, country: "TR", currency: "TRY", businessType: "kafe", deletedAt: null, ...x });
const SUBELER = [sube("north", "North"), sube("south", YAZILAN.sube), sube("closed", "Closed one", { active: false })];

/** Zincirli sorgu taklidi: `from`, `where`, `groupBy`… ne çağrılırsa çağrılsın sıradaki yanıt */
function sahteDb() {
  let i = 0;
  const zincir = (satirlar: object[]): unknown =>
    new Proxy(() => {}, { get: (_, k) => (k === "then" ? (tamam: (v: unknown) => void) => tamam(satirlar) : () => zincir(satirlar)) });
  return { select: () => zincir(veri.sorgular?.[i++] ?? []) };
}

/** Sayfa ve bileşen modüllerinden önce çağrılır */
export function ayarListeTaklitleri(): void {
  const require = createRequire(import.meta.url);
  koy("server-only", {});
  bildirimTaklidi();
  eylemTaklidi("../../src/server/actions/asistan-ses", ["updateAsistanSes", "asistanKurulumunuOnizle", "asistanKurulumunuUygula"]);
  eylemTaklidi("../../src/server/actions/asistan-hafiza", ["hafizaKaydiniSil", "hafizayiTemizle"]);
  eylemTaklidi("../../src/server/actions/asistan-izinleri", ["kaliciIzinVer", "kaliciIzniKapat", "kaliciIzinKartiniAc"]);
  eylemTaklidi("../../src/server/actions/photos", ["updateInsightSummary", "updateInvoiceLineAi", "updatePhotoReading"]);
  eylemTaklidi("../../src/server/actions/site-links", ["testSiteLinks"]);
  eylemTaklidi("../../src/server/actions/ingredient-lists", ["saveIngredientList", "deleteIngredientListItem"]);
  eylemTaklidi("../../src/server/actions/invoice-categories", ["saveInvoiceCategories", "deleteInvoiceCategory"]);
  const oku =
    <T>(ad: string, f: () => T) =>
    async () => (okumalar.push(ad), f());
  const yoksaHata = <T>(v: T | null | undefined): T => {
    if (v === null || v === undefined) throw new Error("okunamadı");
    return v;
  };
  koy("../../src/server/dil", { istekDili: async () => istekDil, sayfaBasligi: async (baslik: (dil: Dil) => string) => ({ title: baslik(istekDil) }) });
  // Kalıcı izinler yalnız asıl yöneticinin kartında: `veri.izin` varsa oturum onundur
  koy("../../src/server/auth/dal", { requireAdmin: oku("oturum", () => ({ id: 1, name: "Person One", role: "admin", email: veri.izin ? anaAdminEmail() : "person@ornek.com" })), requireUser: oku("oturum", () => ({ id: 1, name: "Person One", role: "admin" })) });
  koy("../../src/server/db", { getDb: sahteDb, schema: new Proxy({}, { get: () => new Proxy({}, { get: (_, k) => ({ sutun: String(k) }) }) }) });
  koy("../../src/server/branches", { listBranches: oku("şubeler", () => SUBELER) });
  koy("../../src/server/branch-scope", { selectedBranchRow: oku("seçili şube", () => veri.secili ?? null) });
  koy("../../src/server/kapsam-kosulu", { kapsamliKisiOf: () => veri.kisi ?? null });
  // Kapı kendi testlerinde (docs/SUBE.md); burada başlık ve içerik olduğu gibi
  koy("../../src/components/panel/tip-kapisi", {
    EkranBasligi: ({ children }: { children: ReactNode }) => children,
    EkranKapisi: ({ children }: { children: ReactNode }) => children,
  });
  koy("../../src/server/asistan-ses/ayar", { loadAsistanSesAyari: oku("asistan ayarı", () => veri.asistan!.ayar) });
  koy("../../src/server/asistan-ses/bayrak", { ...require("../../src/server/asistan-ses/bayrak"), asistanSesOrtamDurumu: () => veri.asistan!.ortam });
  // Okunamayan kurulum kaydı bölümü gizler (kartın gerisi olduğu gibi); gerçek durum tests/asistan-ses-kurulum-db.test.ts'te
  koy("../../src/server/asistan-ses/kurulum-sunucu", { kurulumKarti: oku("kurulum", () => yoksaHata(veri.asistan!.kurulum)) });
  koy("../../src/server/asistan-ses/kayit", {
    SAKLAMA_GUN: 90,
    ayMaliyeti: oku("ay maliyeti", () => yoksaHata(veri.asistan!.ay)),
    ayKirilimSatirlari: oku("kırılım", () => yoksaHata(veri.asistan!.satirlar)),
    sesAyToplami: oku("ses harcaması", () => yoksaHata(veri.asistan!.ses === undefined ? SES_AYI : veri.asistan!.ses)),
    gorusmeListesi: oku("görüşmeler", () => veri.liste ?? []),
    gorusme: oku("görüşme", () => veri.gorusme ?? null),
  });
  koy("../../src/server/asistan-acik", { izinDuragi: oku("izinlerin durağı", () => veri.izin!.durak ?? null) });
  koy("../../src/server/kalici-izin-kayit", {
    listStanding: oku("kalıcı izinler", () => yoksaHata(veri.izin!.izinler)),
    standingViews: async (satirlar: (dil: Dil) => StandingView[], _kisi: number, dil: Dil) => satirlar(dil),
    izinUrunleri: oku("izin ürünleri", () => IZIN_URUNLERI),
    izinSubeleri: (subeler: { active: boolean }[]) => subeler.filter((b) => b.active),
  });
  koy("../../src/server/ai/claude", {
    aiConfigured: () => veri.foto!.kurulu,
    aiUsageSummary: oku("kullanım", () => veri.foto!.kullanim),
    invoiceLineAiStatus: oku("kalem", () => veri.foto!.kalem),
    loadAiSettings: oku("okuma ayarı", () => veri.foto!.ayar),
  });
  koy("../../src/server/storage/photos", { photoStorage: () => veri.foto!.depo ?? { driver: "yok" }, photoStorageStats: oku("depo", () => yoksaHata(veri.foto!.sayim)) });
  koy("../../src/server/ingredient-lists", { loadIngredientCategories: oku("kategoriler", () => veri.kategoriler), loadCountGroups: oku("gruplar", () => veri.gruplar), ledgerGroups: oku("defter", () => veri.defter ?? []) });
  koy("../../src/server/invoice-categories", { loadInvoiceCategories: oku("fatura kategorileri", () => veri.faturaKategorileri) });
  // Eklenen satırın alanına odak: çizimde belge yok
  (globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame = () => 0;
}

// ---------------------------------------------------------------- Uydurma veri

const satir = (key: string, x: object = {}) => ({ key, name: key, active: true, ...x });
const KATEGORILER = [
  satir("Kahve"),
  satir("Süt", { name: "Milk products" }),
  satir("Şurup"),
  satir("Püre", { active: false }),
  satir("Ambalaj"),
  satir(YAZILAN.tur),
  satir("Diğer"),
];
const GRUPLAR = [satir("AMBALAJ & SARF"), satir(YAZILAN.raf2, { name: "FRONT COUNTER" }), satir("BACK ROOM", { active: false }), satir("OLD SHELF"), satir("EMPTY SHELF"), satir("DİĞER GIDA ÜRÜNLERİ")];
const YERLER: IngredientPlaceCount[] = [
  { category: "Kahve", group: "AMBALAJ & SARF", n: 1 },
  { category: "Kahve", group: YAZILAN.raf2, n: 9 },
  { category: "Kahve", group: "BACK ROOM", n: 2 },
  { category: "Kahve", group: "DİĞER GIDA ÜRÜNLERİ", n: 1 },
  { category: "Süt", group: YAZILAN.raf2, n: 1 },
  { category: "Şurup", group: null, n: 3 },
];

const faturaKalemi = (key: string, role: string, x: Partial<InvoiceCategoryItem> = {}): InvoiceCategoryItem =>
  ({ key, name: key, role, active: true, invoices: 0, rules: 0, expenseName: null, builtIn: false, alwaysActive: false, ...x }) as InvoiceCategoryItem;
const FATURA_KATEGORILERI: InvoiceCategoryItem[] = [
  faturaKalemi("Hammadde & İçecek", "mal", { name: "Ingredients", invoices: 1250, builtIn: true, alwaysActive: true }),
  faturaKalemi("Reklam & Tabela", "gider", { invoices: 1, rules: 1, expenseName: YAZILAN.harcama, builtIn: true }),
  faturaKalemi("Komisyon", "komisyon", { rules: 12, builtIn: true, alwaysActive: true }),
  faturaKalemi("Karaoke box", "kafe_disi", { builtIn: true, active: false }),
  faturaKalemi("Partner account", "ortak_hesabi", { invoices: 3 }),
  faturaKalemi(YAZILAN.kategori, "gider"),
];

const ORTAM_YOK = { apiAnahtari: false, ajanKimligi: false, webhookGizlisi: false, aracGizlisi: false, oturumAnahtari: false };
const ORTAM_VAR = { apiAnahtari: true, ajanKimligi: true, webhookGizlisi: true, aracGizlisi: true, oturumAnahtari: true };
const AYAR = { enabled: false, deneme: true, denemeSubesi: null, roller: ["admin"], gunlukSinir: 10, mikrofon: false, binKrediUsd: null, aylikTavanUsd: 100, isletmeAdi: "" };
const SES_AYI = { usd: 1.25, kredi: 0, usdsuzSn: 0, kredisizSn: 0, kayitsiz: 0, kopruUsd: 0.1 };
const kirilim = (gun: string, kisi: string | null, kanal: string | null, gorusme: number, kredi: number, x: object = {}) => ({ gun, kisi, kanal, gorusme, kredi, usd: 0, usdsuz: gorusme, ...x });
const KIRILIM = [kirilim("2026-11-24", "Person One", "sesli", 1, 1), kirilim("2026-11-24", YAZILAN.kisi, "yazili", 9, 3449), kirilim("2026-11-02", null, null, 2, 1250.4)];

const FOTO_AYAR = { enabled: true, dailyCap: 40, invoiceLineAi: true, insightSummary: false, photoModels: { cheap: "claude-haiku-5-5", strong: "claude-opus-5-5" } };
const MB = 1024 * 1024;
const FOTO = {
  ayar: FOTO_AYAR,
  kullanim: { monthCalls: 1250, monthUsd: 12.4, today: 3 },
  kalem: { usedToday: 3, cap: 80, monthCalls: 1200, monthUsd: 0.002 },
  kurulu: true,
  depo: { driver: "blob" },
  sayim: { count: 1250, bytes: 1.5 * MB },
};

const an = (gun: string, saat: string) => new Date(`2026-11-${gun}T${saat}:00+03:00`);
const gorusme = (id: number, x: object = {}) => ({
  id, createdAt: an("24", "18:05"), baslangic: an("24", "18:00"), userName: "Person One", rol: "admin", kanal: "sesli", sureSn: 192, aracSayisi: 3, kredi: 1250.6, durum: "done", hata: null, dokum: [], ...x,
});
const GORUSMELER = [
  gorusme(1),
  gorusme(2, { userName: YAZILAN.kisi, rol: "manager", kanal: "yazili", sureSn: 42, aracSayisi: 0, kredi: null, durum: null }),
  gorusme(3, { userName: null, rol: null, kanal: null, sureSn: null, baslangic: null, durum: "processing" }),
  gorusme(4, { durum: "failed", rol: "accountant", sureSn: 60 }),
  gorusme(5, { hata: "agent timeout", rol: "staff" }),
];
const DOKUM = [
  { rol: "kullanici", metin: YAZILAN.soru },
  { rol: "asistan", metin: null, araclar: [YAZILAN.arac, "gun_sonu"] },
  { rol: "asistan", metin: "12,400 ₺" },
];

// ---------------------------------------------------------------- Sunucuda çizilen kartlar ve sayfa

/** Sesli asistanın kurulum bölümü: son kurulumun kaydı ve kodun imzasıyla karşılaştırması (ElevenLabs'e sorulmaz) */
const KURULUM = {
  durum: "guncellemeVar",
  kisi: YAZILAN.kisi,
  kullanilan: { llm: "claude-opus-5-5", yedek: "claude-sonnet-5-5", tts: "eleven_v4_turbo", dinleme: "scribe_v3_live", saklamaGun: 90 },
  uygulanamayan: ["saklama"],
  gizliDegisti: false,
  engel: null,
  yetkili: true,
};
const KURULUM_ONIZLEME = {
  durum: "fark",
  parmakIzi: "0".repeat(64),
  ajanAdi: YAZILAN.asistanAdi,
  ucretArtar: true,
  degisiklikler: [
    { kod: "ad", eski: YAZILAN.asistanAdi, yeni: "Panel Assistant" },
    { kod: "istem" },
    { kod: "llm", eski: "claude-haiku-4-5", yeni: "claude-opus-5-5" },
    { kod: "aracGuncelle", adet: 1 },
    { kod: "aracYeni", adet: 3 },
    { kod: "aracSokulecek", adet: 2, adlar: [YAZILAN.arac, "orders"] },
    { kod: "sozcukler", adet: 1 },
    { kod: "saklama", eski: -1, yeni: 90 },
  ],
  uygulanamayanlar: [{ grup: "yedek", neden: "hesaptaYok", istenen: "claude-sonnet-5-5" }],
  notlar: ["webhookYok"],
};
const KURULUM_TAMAM = { durum: "tamam", uygulanamayanlar: [{ grup: "sira", neden: "kabulEdilmedi" }], notlar: [], kullanilan: { ...KURULUM.kullanilan, yedek: null, saklamaGun: -1 } };
const asistan = (ayar: object, x: Partial<NonNullable<Veri["asistan"]>> = {}): Veri => ({ asistan: { ayar: { ...AYAR, ...ayar }, ay: { gorusme: 12, kredi: 3450, usd: 0, usdsuz: 12 }, satirlar: KIRILIM, ortam: ORTAM_VAR, ...x } });
const foto = (x: Partial<typeof FOTO> | object = {}): Veri => ({ foto: { ...FOTO, ...x } as NonNullable<Veri["foto"]> });
const LISTELER: Veri = { kategoriler: KATEGORILER, gruplar: GRUPLAR, defter: ["OLD SHELF"], sorgular: [[...YERLER, { category: "Sarf", group: YAZILAN.raf, n: 1 }, { category: "ŞURUP", group: "=x", n: 1 }]] };

/** Asistanın hafızası: kişinin yazdığı ad ve değer olduğu gibi */
const HAFIZA = [
  { id: 41, key: "default branch", value: YAZILAN.sube },
  { id: 42, key: "report length", value: "short" },
];

const IZIN_URUNLERI = [
  { kalem: "latte", urun: "Latte" },
  { kalem: "matcha", urun: YAZILAN.urun },
];
const izinSatiri = (x: Partial<StandingView>): StandingView => ({ id: 1, owner: "Person One", mine: true, label: "", text: "", konu: null, branch: null, days: "", maxRecords: 1, money: null, expires: "", active: true, closed: null, lastRun: null, ...x });
/** Kayıt katmanının okuyanın dilinde kurduğu satırlar (standingViews): sonucun her durumu, başkasının izni ve kapananlar */
const IZINLER = (dil: Dil): StandingView[] => {
  const m = izinMetin(dil);
  const gun = ortakBicim(dil).tarih;
  const vardiya = { label: m.is.vardiya_hafta_kopyala, text: describeStanding("vardiya_hafta_kopyala", { hedef: "gelecek_hafta" }, dil), konu: YAZILAN.sube, branch: YAZILAN.sube, days: weekdaysText([7], dil), maxRecords: 20, money: "500 ₺", expires: gun("2027-03-01") };
  const urun = (tool: "urun_tukendi_yap" | "urun_satisa_ac") => ({ label: m.is[tool], text: describeStanding(tool, IZIN_URUNLERI[1], dil), konu: YAZILAN.urun, days: weekdaysText([1, 2, 3, 4, 5], dil), expires: gun("2027-01-15") });
  const kosu = (status: StandingRunStatus, neden?: StandingRun["neden"], card = false) => ({ status, when: ortakBicim(dil).tarihSaat("2026-12-07T05:04:00Z"), text: standingRunText({ status, neden } as StandingRun, dil), card });
  /** Kartın bugünkü durumu çalıştırmanınkinden sonra değişmiş satır */
  const sonra = (tool: string, durum: StandingDurum) => ({ ...kosu("kart", undefined, true), status: durum, text: standingBugunText({ status: "kart" } as StandingRun, { durum, mesaj: null }, { tool, acik: true }, dil) });
  return [
    izinSatiri({ id: 8, ...vardiya, lastRun: sonra("vardiya_hafta_kopyala", "geriAlindi") }),
    izinSatiri({ id: 7, ...vardiya, lastRun: sonra("vardiya_hafta_kopyala", "vazgecildi") }),
    izinSatiri({ id: 6, ...urun("urun_satisa_ac"), lastRun: sonra("urun_satisa_ac", "onaylandi") }),
    izinSatiri({ id: 5, ...vardiya, lastRun: kosu("yapildi", undefined, true) }),
    izinSatiri({ id: 4, ...vardiya, konu: "North", branch: "North", lastRun: kosu("kart", { kod: "para", deger: 1250.5, sinir: 500 }, true) }),
    izinSatiri({ id: 3, ...urun("urun_satisa_ac"), mine: false, owner: YAZILAN.kisi, lastRun: kosu("degisiklik-yok", { kod: "degisiklikYok" }) }),
    izinSatiri({ id: 2, ...urun("urun_tukendi_yap") }),
    // Oturumu değişmiş, sabah işinin henüz kapatmadığı izin: kapanış nedeni şimdiden, günü yok
    izinSatiri({ id: 9, ...vardiya, closed: { neden: standingCloseText("oturum", dil), gun: null } }),
    izinSatiri({ id: 1, ...urun("urun_tukendi_yap"), active: false, closed: { neden: standingCloseText("sure", dil), gun: gun("2026-12-01") }, lastRun: kosu("kapandi", { kod: "kapandi", kapanis: "sure" }) }),
    izinSatiri({ id: 0, ...urun("urun_tukendi_yap"), active: false, closed: { neden: standingCloseText("kullanici", dil), gun: gun("2026-11-30") }, lastRun: kosu("yapildi") }),
  ];
};

type Kart = "asistan" | "foto" | "paket" | "hammadde" | "fatura";
const KARTLAR: Record<string, [Kart, Veri]> = {
  "asistan, kapalı, okunamadı": ["asistan", asistan({}, { ay: null, satirlar: null, ortam: ORTAM_YOK })],
  "asistan, deneme": ["asistan", asistan({ enabled: true, denemeSubesi: "north", mikrofon: true, isletmeAdi: "Example Ltd" })],
  "asistan, deneme, yazılan ad": ["asistan", asistan({ enabled: true, denemeSubesi: "south" }, { ortam: { ...ORTAM_VAR, ajanKimligi: false } })],
  "asistan, deneme şubesiz": ["asistan", asistan({ enabled: true })],
  "asistan, açık, uzak": ["asistan", asistan({ enabled: true, deneme: false, roller: ["admin", "manager"], binKrediUsd: 0.22 })],
  "asistan, bir görüşme": ["asistan", asistan({ enabled: true, deneme: false, binKrediUsd: 0.0001, gunlukSinir: 1 }, { ay: { gorusme: 1, kredi: 1, usd: 0, usdsuz: 1 }, satirlar: [KIRILIM[0]] })],
  "asistan, eşiğe yakın": ["asistan", asistan({ enabled: true, deneme: false, binKrediUsd: 18.0555 })],
  "asistan, eşik aşıldı": ["asistan", asistan({ enabled: true, deneme: false, binKrediUsd: 1000 })],
  "asistan, hizmetin bildirdiği": ["asistan", asistan({ enabled: true, deneme: false }, { ay: { gorusme: 12, kredi: 3450, usd: 1.236, usdsuz: 0 }, satirlar: KIRILIM.map((k) => ({ ...k, usd: 0.4, usdsuz: 0 })) })],
  "asistan, görüşmesiz ay": ["asistan", asistan({ enabled: true }, { ay: { gorusme: 0, kredi: 0, usd: 0, usdsuz: 0 }, satirlar: [] })],
  "asistan, kurulumlu": ["asistan", asistan({ enabled: true }, { kurulum: { ...KURULUM, zaman: "2026-10-05T09:00:00.000Z" } })],
  "asistan, hafızalı": ["asistan", { ...asistan({ enabled: true }), sorgular: [HAFIZA] }],
  "asistan, izinli": ["asistan", { ...asistan({ enabled: true }), izin: { izinler: IZINLER } }],
  "asistan, izinler okunamadı": ["asistan", { ...asistan({ enabled: true }), izin: { izinler: null } }],
  "asistan, izinsiz, kapalı": ["asistan", { ...asistan({}), izin: { izinler: () => [], durak: "anahtar" } }],
  "foto, açık": ["foto", foto()],
  "foto, bir okuma": ["foto", foto({ kullanim: { monthCalls: 1, monthUsd: 0.001, today: 1 }, kalem: { usedToday: 1, cap: 80, monthCalls: 1, monthUsd: 0 }, depo: { driver: "fs" }, sayim: { count: 1, bytes: 512 } })],
  "foto, kapalı, depo dolu": ["foto", foto({ ayar: { ...FOTO_AYAR, enabled: false, insightSummary: true }, sayim: { count: 90_000, bytes: 900 * MB } })],
  "foto, kurulu değil": ["foto", foto({ kurulu: false, depo: null, sayim: null })],
  "foto, depo sayılamadı": ["foto", foto({ sayim: null })],
  "paket, bütün şubeler": ["paket", {}],
  "paket, şube seçili": ["paket", { secili: SUBELER[1] }],
  "paket, yurt dışı şubesi": ["paket", { secili: sube("abroad", "Abroad", { country: "KE", currency: "KES" }) }],
  "paket, sınırlı yönetici": ["paket", { kisi: { subeKapsami: ["north", "south"] } }],
  "paket, sınırlı yönetici, şube seçili": ["paket", { kisi: { subeKapsami: ["north", "south"] }, secili: SUBELER[0] }],
  "paket, tek şubeli yönetici": ["paket", { kisi: { subeKapsami: ["north"] }, secili: SUBELER[0] }],
  "hammadde listeleri": ["hammadde", LISTELER],
  "hammadde listeleri, notsuz": ["hammadde", { ...LISTELER, defter: [], sorgular: [YERLER.slice(0, 1)] }],
  "hammadde listeleri, yalnız eklenemeyen": ["hammadde", { ...LISTELER, sorgular: [[{ category: "ŞURUP", group: "back room", n: 1 }]] }],
  "fatura kategorileri": [
    "fatura",
    {
      faturaKategorileri: FATURA_KATEGORILERI.map(({ key, name, role, active }) => ({ key, name, role, active })),
      sorgular: [
        [{ key: "Hammadde & İçecek", n: 1250 }, { key: "Reklam & Tabela", n: 1 }],
        [{ key: "Reklam & Tabela", name: YAZILAN.harcama }],
        [{ key: "Komisyon", n: 12 }, { key: "Reklam & Tabela", n: 1 }],
      ],
    },
  ],
};

async function kart(ad: Kart): Promise<FunctionComponent<{ dil?: Dil }>> {
  switch (ad) {
    case "asistan":
      return (await import("../../src/app/panel/ayarlar/asistan-card")).AsistanCard as never;
    case "foto":
      return (await import("../../src/app/panel/ayarlar/photo-card")).PhotoReadingCard as never;
    case "paket":
      return (await import("../../src/app/panel/ayarlar/package-card")).PackageCard as never;
    case "hammadde":
      return (await import("../../src/app/panel/ayarlar/ingredient-lists-card")).IngredientListCards as never;
    case "fatura":
      return (await import("../../src/app/panel/ayarlar/invoice-categories-card")).InvoiceCategoriesCard as never;
  }
}

/** Kart adı → dilde çizimi */
export function ayarKartlari(): Record<string, (dil: Dil) => Promise<string>> {
  return Object.fromEntries(
    Object.entries(KARTLAR).map(([ad, [hangi, v]]) => [
      ad,
      async (dil: Dil) => {
        istekDil = dil;
        veri = v;
        okumalar.length = 0;
        return dildeCiz(dil, createElement(Fragment, null, (await coz(createElement(await kart(hangi), { dil }))) as ReactNode), { yol: YOL });
      },
    ]),
  );
}

const SAYFALAR: Record<string, [Veri, Record<string, string | string[]>]> = {
  boş: [{ liste: [] }, {}],
  liste: [{ liste: GORUSMELER }, {}],
  "tek görüşme": [{ liste: GORUSMELER.slice(0, 1) }, { g: "abc" }],
  "seçili, dökümlü": [{ liste: GORUSMELER, gorusme: gorusme(2, { userName: YAZILAN.kisi, rol: "manager", kanal: "yazili", sureSn: 42, dokum: DOKUM }) }, { g: "2" }],
  "seçili, dökümsüz": [{ liste: GORUSMELER, gorusme: gorusme(3, { userName: null, rol: "staff", kanal: null, sureSn: null, baslangic: null }) }, { g: ["3"] }],
  "seçili, hatalı": [{ liste: GORUSMELER, gorusme: gorusme(4, { rol: "accountant", hata: "agent timeout", sureSn: 60 }) }, { g: "4" }],
  "seçili, eski rol": [{ liste: GORUSMELER, gorusme: gorusme(4, { rol: "admin", dokum: DOKUM.slice(1, 2) }) }, { g: "4" }],
};

type SayfaModulu = { default: (p: object) => ReactElement; metadata?: { title: string }; generateMetadata?: () => Promise<{ title: string }> };
const sayfaModulu = async () => (await import("../../src/app/panel/ayarlar/asistan-gorusmeleri/page")) as unknown as SayfaModulu;

/** Asistan görüşmeleri sayfası: ad → dilde çizimi, sekme başlığı ve okuma sırası */
export function gorusmeSayfalari(): Record<string, (dil: Dil) => Promise<{ html: string; baslik: string; okumalar: string[] }>> {
  return Object.fromEntries(
    Object.entries(SAYFALAR).map(([ad, [v, adres]]) => [
      ad,
      async (dil: Dil) => {
        istekDil = dil;
        veri = v;
        okumalar.length = 0;
        const m = await sayfaModulu();
        const agac = createElement(Fragment, null, (await coz(m.default({ searchParams: Promise.resolve(adres) }))) as ReactNode);
        // Dış kökün dili Türkçe: sayfa kendi kökünü (DilKoku) kurmalı
        return { html: dildeCiz("tr", agac, { yol: `${YOL}/asistan-gorusmeleri` }), baslik: (m.metadata ?? (await m.generateMetadata!())).title, okumalar: [...okumalar] };
      },
    ]),
  );
}

/** İstekten önce çizilen kabuk: Suspense'lerin yerine iskeletleri */
export async function gorusmeKabugu(): Promise<string> {
  const SUSPENSE = Symbol.for("react.suspense");
  const kabuk = (node: ReactNode): ReactNode => {
    if (Array.isArray(node)) return node.map((n, i) => createElement(Fragment, { key: i }, kabuk(n as ReactNode)));
    if (!node || typeof node !== "object" || !("props" in node)) return node;
    const el = node as ReactElement<{ children?: ReactNode; fallback?: ReactNode }>;
    if ((el.type as unknown) === SUSPENSE) return el.props.fallback;
    return el.props.children === undefined ? el : createElement(el.type, { ...el.props, key: el.key }, kabuk(el.props.children));
  };
  return dildeCiz("tr", kabuk((await sayfaModulu()).default({ searchParams: Promise.resolve({}) })), { yol: `${YOL}/asistan-gorusmeleri` });
}

// ---------------------------------------------------------------- Tarayıcıda çizilen parçalar

/** Bileşenin dil bağlamı (dil-saglayici.tsx dışarı vermez) */
export function dilBaglami(dil: Dil): Map<Context<unknown>, unknown> {
  const el = sahne(DilSaglayici, { dil, children: null } as ComponentProps<typeof DilSaglayici>).agac as El;
  return new Map([[el.type as unknown as Context<unknown>, el.props.value]]);
}

/** Listenin ortak düzenleyicisi (list-editor.tsx) kendi listesinin verdiği prop'larla: satırlara doğrudan dokunulur */
async function duzenleyici<P extends object>(Sahip: FunctionComponent<P>, props: P | ((dil: Dil) => P)): Promise<Parca> {
  const { ListEditor } = await import("../../src/app/panel/ayarlar/list-editor");
  const verilen = (dil: Dil) => (typeof props === "function" ? (props as (dil: Dil) => P)(dil) : props);
  return { bilesen: ListEditor as unknown as FunctionComponent<never>, props: (dil) => (sahne(Sahip as unknown as (p: P) => ReactNode, verilen(dil), { baglam: dilBaglami(dil) }).agac as El).props };
}

const AYLAR = [
  { month: "2026-10", title: "October 2026" },
  { month: "2026-09", title: "September 2026" },
];

export async function ayarParcalari(): Promise<Record<string, Parca>> {
  const { AsistanSettingsForm } = await import("../../src/app/panel/ayarlar/asistan-settings");
  const { AsistanHafizasi } = await import("../../src/app/panel/ayarlar/asistan-hafiza");
  const { AsistanKurulum } = await import("../../src/app/panel/ayarlar/asistan-kurulum");
  const { AsistanIzinleri, YeniIzin } = await import("../../src/app/panel/ayarlar/asistan-izinleri");
  const { PhotoReadingForm, InvoiceLineAiToggle, InsightSummaryToggle } = await import("../../src/app/panel/ayarlar/photo-settings");
  const { PackageDownload } = await import("../../src/app/panel/ayarlar/package-download");
  const { SiteLinksTest } = await import("../../src/app/panel/ayarlar/site-links-test");
  const { IngredientListEditor } = await import("../../src/app/panel/ayarlar/ingredient-lists-editor");
  const { InvoiceCategoriesEditor } = await import("../../src/app/panel/ayarlar/invoice-categories-editor");
  const { ingredientListItems, ingredientListNote } = await import("../../src/app/panel/ayarlar/ingredient-list-rows");

  const out: Record<string, Parca> = {};
  const koyParca = <P extends object>(ad: string, bilesen: FunctionComponent<P>, props: P) => {
    out[ad] = { bilesen: bilesen as FunctionComponent<never>, props: () => props };
  };
  const subeler = SUBELER.map(({ id, name }) => ({ id, name }));
  const form = (x: object = {}) => ({ initial: { ...AYAR, ...x }, subeler, tavan: { enAz: 1, enCok: 1000, degisir: true } }) as unknown as ComponentProps<typeof AsistanSettingsForm>;
  koyParca("asistan formu", AsistanSettingsForm, form());
  koyParca("asistan formu, açık", AsistanSettingsForm, form({ enabled: true, deneme: false, roller: ["admin", "manager"], binKrediUsd: 1250.5, gunlukSinir: 25, mikrofon: true, isletmeAdi: "Example Ltd" }));
  koyParca("asistan formu, küçük oran", AsistanSettingsForm, form({ binKrediUsd: 0.2215, denemeSubesi: "north" }));
  koyParca("hafıza", AsistanHafizasi, { enCok: 20, satirlar: HAFIZA });
  koyParca("hafıza, okunamadı", AsistanHafizasi, { enCok: 20, satirlar: null });
  const kurulum = (x: object = {}) => ({ ...KURULUM, tarih: "5 October 2026", ...x }) as unknown as ComponentProps<typeof AsistanKurulum>;
  koyParca("kurulum, güncelleme var", AsistanKurulum, kurulum());
  koyParca("kurulum, güncel", AsistanKurulum, kurulum({ durum: "guncel", uygulanamayan: [] }));
  koyParca("kurulum, ilk", AsistanKurulum, kurulum({ durum: "kurulmadi", tarih: null, kisi: "", kullanilan: null, uygulanamayan: [] }));
  for (const engel of ["onizleme", "apiAnahtari", "ajanKimligi", "aracGizlisi", "kok"]) koyParca(`kurulum, engel: ${engel}`, AsistanKurulum, kurulum({ engel }));
  koyParca("kurulum, gizli değer değişti", AsistanKurulum, kurulum({ gizliDegisti: true }));
  koyParca("kurulum, asıl yönetici değil", AsistanKurulum, kurulum({ yetkili: false }));
  const izin = (subeler = [{ id: "north", name: "North" }, { id: "south", name: YAZILAN.sube }], urunler = IZIN_URUNLERI) => (dil: Dil) => ({
    isler: STANDING_TOOLS.map((tool) => ({ tool, sube: standingNeedsBranch(tool), para: OP_META[tool].money })),
    subeler, urunler, gunler: weekdayShort(dil), sureler: STANDING_DAY_CHOICES, enCokKayit: STANDING_MAX_RECORDS, enCokIzin: 3, enCokGun: STANDING_MAX_DAYS, simge: "₺",
  });
  const izinParca = (ad: string, izinler: ((dil: Dil) => StandingView[]) | null, durak: IzinDuragi | null = null) => {
    out[ad] = { bilesen: AsistanIzinleri as unknown as FunctionComponent<never>, props: (dil) => ({ izinler: izinler?.(dil) ?? null, durak, secenekler: izin()(dil) }) };
  };
  izinParca("izinler", (dil) => IZINLER(dil).filter((r) => r.id !== 2));
  izinParca("izinler, dolu", IZINLER);
  izinParca("izinler, boş", () => []);
  for (const durak of ["sunucu", "genel", "anahtar", "deneme"] as const) izinParca(`izinler, durak: ${durak}`, IZINLER, durak);
  izinParca("izinler, okunamadı", null);
  const izinFormu = (ad: string, secenekler: ReturnType<typeof izin>) => {
    out[ad] = { bilesen: YeniIzin as unknown as FunctionComponent<never>, props: (dil) => ({ secenekler: secenekler(dil), onDone: () => {} }) };
  };
  izinFormu("izin formu", izin());
  izinFormu("izin formu, tek şube", izin([{ id: "north", name: "North" }]));
  izinFormu("izin formu, seçeneksiz", izin([], []));
  koyParca("okuma formu", PhotoReadingForm, { enabled: true, dailyCap: 40 });
  koyParca("okuma formu, kapalı", PhotoReadingForm, { enabled: false, dailyCap: 0 });
  koyParca("kalem önerisi", InvoiceLineAiToggle, { enabled: false });
  koyParca("kalem önerisi, kullanılamaz", InvoiceLineAiToggle, { enabled: true, disabled: true });
  koyParca("içgörü özeti", InsightSummaryToggle, { enabled: true });
  koyParca("paket indirme", PackageDownload, { months: AYLAR });
  koyParca("paket indirme, şubeli", PackageDownload, { months: AYLAR, branch: { id: "south", name: YAZILAN.sube } });
  koyParca("paket indirme, aysız", PackageDownload, { months: [], branch: { id: "north", name: "North" }, butunAdi: null });
  koyParca("bağlantı sınama", SiteLinksTest, {});

  const kalemler = (kind: IngredientListKind, dil: Dil): IngredientListItem[] =>
    ingredientListItems(kind, kind === "kategori" ? KATEGORILER : GRUPLAR, YERLER, (key) => (kind === "kategori" ? GRUPLAR : KATEGORILER).find((c) => c.key === key)?.name ?? key, new Set(["OLD SHELF"]), dil);
  for (const kind of ["kategori", "sayim-grubu"] as const) {
    const props = (dil: Dil) => ({ kind, items: kalemler(kind, dil), note: ingredientListNote(kind, KATEGORILER, [], dil) });
    out[kind] = await duzenleyici(IngredientListEditor, props);
    out[`${kind}, bir satır`] = await duzenleyici(IngredientListEditor, (dil: Dil) => ({ ...props(dil), items: kalemler(kind, dil).slice(0, 1) }));
  }
  out["fatura kategorileri"] = await duzenleyici(InvoiceCategoriesEditor, { categories: FATURA_KATEGORILERI });
  return out;
}

// ---------------------------------------------------------------- Dokunuşlar

const turu = (ad: string) => (e: El) => adi(e) === ad;
/** Sıralı listenin satırındaki `n`'inci simge düğmesi (yukarı, aşağı, sil) */
const simge = (d: Dokunus, satirNo: number, n: 0 | 1 | 2) => {
  const el = d.s.bul(turu("IconButton"))[satirNo * 3 + n];
  if (!el.props.disabled) (el.props.onClick as () => void)();
};
const anahtar = (d: Dokunus, satirNo: number, deger: boolean) => (d.s.bul(turu("Switch"))[satirNo].props.onChange as (v: boolean) => void)(deger);
const sonAlan = (d: Dokunus, onek: string, deger: string) => {
  const el = d.s.bul((e) => adi(e) === "Input" && String(e.props.id).startsWith(`${onek}-yeni-`)).at(-1)!;
  (el.props.onChange as (e: object) => void)({ target: { value: deger } });
};
const rol = (d: Dokunus, n: number, on: boolean) => (d.s.bul(turu("Checkbox"))[n].props.onChange as (e: object) => void)({ target: { checked: on } });

const izinSatirina = (d: Dokunus, n: number, ne: "onKart" | "onKapat") => (d.s.bul(turu("IzinSatiri"))[n].props[ne] as () => void)();
const formuGonder = (d: Dokunus) => (d.s.tek((e) => e.type === "form").props.onSubmit as (e: object) => void)({ preventDefault: () => {} });

const LISTE_ONEKI = { kategori: "hammadde-kat", "sayim-grubu": "sayim-grubu", "fatura kategorileri": "fatura-kat" } as const;
/** Bağlantının hatası eylemden sınayanın dilinde gelir (tests/dil-ayarlar-liste-db.test.ts); buradaki sahte metin dilsiz */
const SITE_SONUCU = (hatalar: Record<string, string | null>) => TAMAM(["karaoke", "menu", "orders", "sales"].map((key) => ({ key, ok: !hatalar[key], error: hatalar[key] ?? null })));
const kaydedilen = (x: object) => TAMAM({ ...AYAR, ...x });

/** Ad → [parça, dokunuşlar, eylemin yanıtı] */
export function ayarOlaylari(): Record<string, Olay> {
  const out: Record<string, Olay> = {
    "asistanı aç": ["asistan formu", (d) => d.cevir(0, true), kaydedilen({ enabled: true, gunlukSinir: 1 })],
    "asistanı kapat": ["asistan formu, açık", (d) => d.cevir(0, false), kaydedilen({ enabled: false, deneme: false, gunlukSinir: 1 })],
    "asistanı aç, ret": ["asistan formu", (d) => d.cevir(0, true), RET],
    "asistan, deneme kapalı": ["asistan formu", (d) => d.cevir(1, false)],
    "asistan, deneme şubesi seçildi": ["asistan formu", (d) => d.yaz("asistan-deneme-sube", "south")],
    "asistan kaydet": ["asistan formu, açık", (d) => (d.yaz("asistan-sinir", "40"), d.yaz("asistan-isletme", " Example "), d.cevir(2, false), rol(d, 1, false), d.bas(0)), kaydedilen({ enabled: true, deneme: false, gunlukSinir: 40 })],
    "asistan, dokunulmadan kaydet": ["asistan formu, açık", (d) => d.bas(0), kaydedilen({ enabled: true, deneme: false, gunlukSinir: 25 })],
    "asistan, küçük oranla kaydet": ["asistan formu, küçük oran", (d) => d.bas(0), kaydedilen({ enabled: true })],
    "asistan, oransız kaydet": ["asistan formu, küçük oran", (d) => (d.yaz("asistan-kur", " "), d.bas(0)), kaydedilen({})],
    "asistan, sınır boş": ["asistan formu", (d) => (d.yaz("asistan-sinir", ""), d.bas(0))],
    "asistan, sınır çok": ["asistan formu", (d) => (d.yaz("asistan-sinir", "101"), d.bas(0))],
    "asistan, oran sıfır": ["asistan formu", (d) => (d.yaz("asistan-kur", "0"), d.bas(0))],
    "asistan, oran sayı değil": ["asistan formu", (d) => (d.yaz("asistan-kur", "abc"), d.bas(0))],
    "asistan, rol yok": ["asistan formu, açık", (d) => (rol(d, 0, false), rol(d, 1, false), d.bas(0))],
    "hafıza, silme sorusu": ["hafıza", (d) => d.bas(1)],
    "hafıza, sil": ["hafıza", (d) => (d.bas(1), d.onayla()), TAMAM({ deleted: 1 })],
    "hafıza, zaten silinmiş": ["hafıza", (d) => (d.bas(0), d.onayla()), TAMAM({ deleted: 0 })],
    "hafıza, sil, ret": ["hafıza", (d) => (d.bas(0), d.onayla()), RET],
    "hafıza, hepsini silme sorusu": ["hafıza", (d) => d.bas(2)],
    "hafıza, hepsini sil": ["hafıza", (d) => (d.bas(2), d.onayla()), TAMAM({ deleted: 2 })],
    "kurulum, önizleme": ["kurulum, güncelleme var", (d) => d.bas(0), TAMAM(KURULUM_ONIZLEME)],
    "kurulum, fark yok": ["kurulum, güncelleme var", (d) => d.bas(0), TAMAM({ ...KURULUM_TAMAM, durum: "guncel", uygulanamayanlar: [] })],
    "kurulum, başka ajan": ["kurulum, ilk", (d) => d.bas(0), TAMAM({ durum: "durdu", neden: "yabanciAjan", yazim: "yok" })],
    "kurulum, başka adres": ["kurulum, ilk", (d) => d.bas(0), TAMAM({ durum: "durdu", neden: "yabanciAjan", yazim: "yok", ek: { eskiAdres: "https://old.example.test", yeniAdres: "https://panel.example.test" } })],
    "kurulum, paylaşılan araç": ["kurulum, ilk", (d) => d.bas(0), TAMAM({ durum: "durdu", neden: "aracPaylasim", yazim: "yok", ek: { arac: YAZILAN.arac } })],
    "kurulum, yanıt gelmedi": ["kurulum, güncelleme var", (d) => d.bas(0), TAMAM({ durum: "durdu", neden: "baglanti", yazim: "belirsiz" })],
    "kurulum, hizmetin reti": ["kurulum, güncelleme var", (d) => d.bas(0), TAMAM({ durum: "durdu", neden: "reddedildi", yazim: "kismen", uyari: { kod: "P-900", kayit: "483920" } })],
    "kurulum, bakarken ret": ["kurulum, güncelleme var", (d) => d.bas(0), RET],
    "kurulum, engelliyken basılmaz": ["kurulum, engel: onizleme", (d) => d.bas(0)],
    "izin kapatma sorusu": ["izinler", (d) => izinSatirina(d, 0, "onKapat")],
    "izin kapat": ["izinler", (d) => (izinSatirina(d, 0, "onKapat"), d.onayla()), TAMAM({ closed: true })],
    "izin zaten kapalı": ["izinler", (d) => (izinSatirina(d, 1, "onKapat"), d.onayla()), TAMAM({ closed: false })],
    "izin kapat, ret": ["izinler", (d) => (izinSatirina(d, 0, "onKapat"), d.onayla()), RET],
    "izin kartı, ret": ["izinler", (d) => izinSatirina(d, 0, "onKart"), RET],
    "izin formunu aç": ["izinler, boş", (d) => d.bas(0)],
    "vardiya izni ver": ["izin formu", (d) => (d.yaz("izin-hafta", "bu_hafta"), d.yaz("izin-sube", "south"), rol(d, 6, true), rol(d, 0, true), d.yaz("izin-kayit", " 12 "), d.yaz("izin-para", "500"), d.yaz("izin-sure", "90"), formuGonder(d)), TAMAM({ id: 7 })],
    "tek şubede izin ver": ["izin formu, tek şube", (d) => (rol(d, 2, true), rol(d, 3, true), rol(d, 2, false), formuGonder(d)), TAMAM({ id: 8 })],
    "ürün izni ver": ["izin formu", (d) => (d.yaz("izin-is", "urun_satisa_ac"), d.yaz("izin-urun", "matcha"), rol(d, 4, true), formuGonder(d)), TAMAM({ id: 9 })],
    "izin ver, ret": ["izin formu", (d) => (d.yaz("izin-is", "urun_tukendi_yap"), formuGonder(d)), RET],
    "okumayı kapat": ["okuma formu", (d) => d.cevir(0, false), TAMAM({ enabled: false, dailyCap: 40 })],
    "okumayı aç": ["okuma formu, kapalı", (d) => d.cevir(0, true), TAMAM({ enabled: true, dailyCap: 1 })],
    "okumayı kapat, ret": ["okuma formu", (d) => d.cevir(0, false), RET],
    "okuma sınırı": ["okuma formu", (d) => (d.yaz("foto-cap", "50"), d.bas(0)), TAMAM({ enabled: true, dailyCap: 50 })],
    "okuma sınırı çok": ["okuma formu", (d) => (d.yaz("foto-cap", "501"), d.bas(0))],
    "kalem önerisini aç": ["kalem önerisi", (d) => d.cevir(0, true), TAMAM(true)],
    "kalem önerisini aç, ret": ["kalem önerisi", (d) => d.cevir(0, true), RET],
    "içgörü özetini kapat": ["içgörü özeti", (d) => d.cevir(0, false), TAMAM(false)],
    "içgörü özetini kapat, ret": ["içgörü özeti", (d) => d.cevir(0, false), RET],
    "paket, başka ay": ["paket indirme, şubeli", (d) => d.yaz("muhasebe-paket-ay", "2026-09")],
    "bağlantılar çalışıyor": ["bağlantı sınama", (d) => d.bas(0), SITE_SONUCU({})],
    "bir bağlantı hatalı": ["bağlantı sınama", (d) => d.bas(0), SITE_SONUCU({ menu: "Failed A" })],
    "dört bağlantı hatalı": ["bağlantı sınama", (d) => d.bas(0), SITE_SONUCU({ karaoke: "Failed A", menu: "Failed B", orders: "Failed (HTTP 404)", sales: "Failed C" })],
    "bağlantı sınama, ret": ["bağlantı sınama", (d) => d.bas(0), RET],
  };
  for (const [parca, onek] of Object.entries(LISTE_ONEKI)) {
    const ilk = { kategori: "Kahve", "sayim-grubu": "BACK ROOM", "fatura kategorileri": "Reklam & Tabela" }[parca]!;
    const silinen = { kategori: 5, "sayim-grubu": 4, "fatura kategorileri": 5 }[parca]!;
    const alan = (d: Dokunus, ad: string) => d.yaz(`${onek}-${ilk}`, ad);
    Object.assign(out, {
      [`${parca}: ad değişti`]: [parca, (d) => alan(d, "New name")],
      [`${parca}: kaydet`]: [parca, (d) => (alan(d, "New name"), d.bas(1)), TAMAM([])],
      [`${parca}: kaydet, ret`]: [parca, (d) => (alan(d, "New name"), d.bas(1)), RET],
      [`${parca}: ad boş`]: [parca, (d) => (alan(d, " "), d.bas(1))],
      [`${parca}: ad uzun`]: [parca, (d) => (alan(d, "x".repeat(61)), d.bas(1))],
      [`${parca}: ad işaretle başlıyor`]: [parca, (d) => (alan(d, "-name"), d.bas(1))],
      [`${parca}: adda joker`]: [parca, (d) => (alan(d, "name*"), d.bas(1))],
      [`${parca}: ayrılmış ad`]: [parca, (d) => (alan(d, parca === "sayim-grubu" ? "diğer" : "mal"), d.bas(1)), TAMAM([])],
      [`${parca}: satır ekle`]: [parca, (d) => d.bas(0)],
      [`${parca}: eklenen satırı kaydet`]: [parca, (d) => (d.bas(0), sonAlan(d, onek, "Extra"), d.bas(1)), TAMAM([])],
      [`${parca}: aynı ad`]: [parca, (d) => (d.bas(0), sonAlan(d, onek, "EXTRA "), d.bas(0), sonAlan(d, onek, "extra"), d.bas(1))],
      [`${parca}: yeni satırı sil`]: [parca, (d) => (d.bas(0), simge(d, d.s.bul(turu("Switch")).length - 1, 2))],
      [`${parca}: sıra ve aktiflik`]: [parca, (d) => (simge(d, 1, 0), anahtar(d, 0, false), simge(d, 2, 1))],
      [`${parca}: silme sorusu`]: [parca, (d) => simge(d, silinen, 2)],
      [`${parca}: sil`]: [parca, (d) => (simge(d, silinen, 2), d.onayla()), TAMAM(null)],
      [`${parca}: sil, ret`]: [parca, (d) => (simge(d, silinen, 2), d.onayla()), RET],
    } satisfies Record<string, Olay>);
  }
  return out;
}

// ---------------------------------------------------------------- Saf metinler

/** Kartların saf cümleleri, her durumuyla */
export async function ayarCumleleri(dil: Dil): Promise<Record<string, unknown>> {
  const r = await import("../../src/app/panel/ayarlar/ingredient-list-rows");
  const { builtInReason, ingredientListNameIssue, SEED_COUNT_GROUPS, SEED_INGREDIENT_CATEGORIES } = await import("../../src/lib/ingredient-lists");
  const { categoryNameIssue, INVOICE_CATEGORY_ROLES } = await import("../../src/lib/invoice-categories");
  const { lineUsageText } = await import("../../src/lib/invoice-line-ai");
  const { maliyetKarti } = await import("../../src/server/asistan-ses/maliyet");
  const out: Record<string, unknown> = {};
  const ADLAR = ["", "x".repeat(61), "-a", "a*", "a\nb", "Diğer", "mal", "Tea"];
  const kalem = (key: string, x: Partial<IngredientListItem> = {}): IngredientListItem => ({ key, name: key, active: true, ingredients: 0, places: [], inLedger: false, reason: null, alwaysActive: false, ...x });
  for (const kind of ["kategori", "sayim-grubu"] as const) {
    for (const ad of ADLAR) out[`${kind}, ad ${JSON.stringify(ad.slice(0, 5))}`] = ingredientListNameIssue(kind, ad, dil);
    for (const { key } of kind === "kategori" ? SEED_INGREDIENT_CATEGORIES : SEED_COUNT_GROUPS) {
      const reason = builtInReason(kind, key, dil);
      out[`${kind}, yerleşik ${key}`] = reason;
      if (reason) for (const alwaysActive of [true, false]) out[`${kind}, silinmez ${key} ${alwaysActive}`] = r.ingredientListDeleteBlock(kind, kalem(key, { reason, alwaysActive }), dil);
    }
    out[`${kind}, silinir`] = r.ingredientListDeleteBlock(kind, kalem("Tea"), dil);
    out[`${kind}, kullanılan silinmez`] = r.ingredientListDeleteBlock(kind, kalem("Tea", { ingredients: 1 }), dil);
    out[`${kind}, defterdeki silinmez`] = r.ingredientListDeleteBlock(kind, kalem("Tea", { inLedger: true }), dil);
    for (const n of [0, 1, 12]) for (const places of [[], ["A"], ["A", "B"], ["A", "B", "C"], ["A", "B", "C", "D"]]) out[`${kind}, kullanım ${n} ${places.length}`] = r.ingredientListUsage(kind, kalem("Tea", { ingredients: n, places, inLedger: places.length === 0 && n === 0 }), dil);
    out[`${kind}, kullanım, ilk adı`] = r.ingredientListUsage(kind, kalem("Tea", { name: "Teas", ingredients: 1250 }), dil);
    out[`${kind}, kullanılmıyor`] = r.ingredientListUsage(kind, kalem("Tea"), dil);
  }
  for (const ad of ADLAR) out[`fatura kategorisi, ad ${JSON.stringify(ad.slice(0, 5))}`] = categoryNameIssue(ad, dil);
  const lib = (await import("../../src/lib/invoice-categories")) as { INVOICE_CATEGORY_ROLE_LABEL: Record<string, string>; invoiceCategoryRoleLabel?: (role: string, dil: Dil) => string };
  for (const role of INVOICE_CATEGORY_ROLES) out[`rol, ${role}`] = lib.invoiceCategoryRoleLabel?.(role, dil) ?? lib.INVOICE_CATEGORY_ROLE_LABEL[role];
  for (const [usedToday, monthCalls] of [[0, 0], [1, 1], [3, 1250]]) out[`kalem kullanımı ${monthCalls}`] = lineUsageText({ usedToday, cap: 80, monthCalls }, dil);
  for (const [g, kredi] of [[0, 0], [1, 1], [1250, 3450.4]]) out[`maliyet ${g}`] = maliyetKarti({ gorusme: g, kredi, usd: 0, usdsuz: g }, null, undefined, dil).satir;
  return out;
}
