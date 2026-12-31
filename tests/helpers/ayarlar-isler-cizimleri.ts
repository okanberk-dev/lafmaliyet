/**
 * Ayarlar › Günlük işler, Hata kaydı, Yedek, Veritabanı ve İşlem geçmişi'nin parçaları uydurma verilerle, tek tek çizilmiş ve
 * dokunulmuş (tests/dil-ayarlar-isler.test.ts). Veri okuyan işlevler, eylemler ve bildirim balonu taklit; saat sabit.
 */

import { createRequire } from "node:module";

import { createElement, useState, type ComponentProps, type FunctionComponent } from "react";

import type { ErrorRow } from "../../src/lib/error-log";
import type { ActivityRow, EskiKayit, LogEntry } from "../../src/lib/islem-gecmisi";
import type { JobHealth, JobRunLite, JobState } from "../../src/lib/job-health";
import type { Dil } from "../../src/lib/dil";
import type { DbQuotaState } from "../../src/lib/db-quota";
import type { LastBackup } from "../../src/lib/backup/format";
import { aramaSonucu, type HataAramasi } from "../../src/lib/uyari/hata-satiri";

import { sahteOrtam } from "./kanca-sahnesi";
import { dildeCiz } from "./kullanici-cizimleri";
import { coz } from "./sunucu-cizimi";
import { adi, bildirimTaklidi, eylemTaklidi, gonderilen, koy, RET, SIMDI, TAMAM, type Dokunus, type Olay, type Parca } from "./sube-cizimleri";

const require = createRequire(import.meta.url);
const NOW = Date.parse(SIMDI);
const DK = 60_000;
const SAAT = 60 * DK;
const GUN = 24 * SAAT;
const YOL = "/panel/ayarlar";
const iso = (ms: number) => new Date(ms).toISOString();

// ---------------------------------------------------------------- Sunucunun yerine sahteler

type Isler = { production: boolean; cronSecret: boolean; runs: JobRunLite[]; health: Record<"parasut" | "gunluk", JobHealth>; alerts: never[] };
type Hatalar = { open: ErrorRow[]; openCount: number; resolvedCount: number; csp: ErrorRow[]; since: string | null };
type Kota = { usage: { bytes: number; quotaMb: number; pct: number } | null; state: DbQuotaState | null };
/** Kartların okuduğu veri: çizimden önce konur; null: okunamadı */
let isler: Isler | null = null;
let hatalar: Hatalar | null = null;
let arananSatirlar: ErrorRow[] | null = null;
let kota: Kota = { usage: null, state: null };

const okunur = <T>(v: T | null): T => {
  if (v === null) throw new Error("okunamadı");
  return v;
};

/** Açıkken geçiş başlar, eylem çağrılmaz: "Yükleniyor…" hâli okunur */
let bekletilsin = false;

/**
 * useActionTransition'ın sonucu React'inkiyle aynı olan sahtesi: kanca sahnesi geçişin başında yazılan durumu (`failed` = hayır)
 * en son uygular, React sırasıyla. Atılan hata gerçek işlevle bildirilir
 */
function gecisTaklidi(): void {
  const gercek = require("../../src/components/ui/action-error") as typeof import("../../src/components/ui/action-error");
  const useActionTransition: typeof gercek.useActionTransition = () => {
    const [bekliyor, setBekliyor] = useState(false);
    const calistir = async (fn: () => unknown, secenek?: Parameters<ReturnType<typeof gercek.useActionTransition>[1]>[1]) => {
      setBekliyor(true);
      if (bekletilsin) return;
      try {
        await fn();
      } catch (e) {
        gercek.toastUnreachable(e, secenek);
      }
      setBekliyor(false);
    };
    return [bekliyor, (fn, secenek) => void calistir(fn, secenek)];
  };
  koy("../../src/components/ui/action-error", { ...gercek, useActionTransition });
}

/** Bileşen modüllerinden önce çağrılır */
export function islerTaklitleri(): void {
  koy("server-only", {});
  koy("../../src/server/jobs/alerts", { loadJobsOverview: async () => okunur(isler) });
  koy("../../src/server/errors/store", {
    loadErrorLog: async () => okunur(hatalar),
    // Gerçek arama (src/lib/uyari/hata-satiri.ts), satırlar uydurma; satır yoksa okunamadı
    searchErrorLog: async (a: HataAramasi) => aramaSonucu(okunur(arananSatirlar), a),
  });
  koy("../../src/server/db-quota/state", { loadDbUsage: async () => okunur(kota.usage), readDbQuotaState: async () => okunur(kota.state) });
  eylemTaklidi("../../src/server/actions/backup", ["prepareBackupDownload", "prepareStoredBackupDownload"]);
  eylemTaklidi("../../src/server/actions/error-log", ["resolveErrorEntry", "resolveAllErrorEntries"]);
  eylemTaklidi("../../src/server/actions/islem-gecmisi", ["eskiIslemKayitlari"]);
  bildirimTaklidi();
  gecisTaklidi();
  // İndirilen dosya: adı ve satırları `gonderilen`de
  const csv = require("../../src/lib/csv") as Record<string, unknown>;
  koy("../../src/lib/csv", { ...csv, downloadCsv: (ad: string, satirlar: string[][]) => void gonderilen.push({ ad: "downloadCsv", arg: [ad, satirlar] }) });
}

// ---------------------------------------------------------------- Uydurma veri: günlük işler

/** İşin kayda yazdığı Türkçe iletiler (olduğu gibi gösterilir) */
export const IS_ILETILERI = {
  hata: "Sabah e-postası: 502 Bad Gateway · Menü eşitlemesi: zaman aşımı",
  atlandi: "Başka bir eşitleme sürüyordu",
  not: "Stok defteri: North açılış sayımı kesinleşti",
  kontrol: "Kontrol listesi e-postası: person1@ornek.com gönderilemedi",
} as const;

let sira = 0;
const calisma = (job: JobRunLite["job"], x: Partial<JobRunLite> = {}): JobRunLite => ({ id: ++sira, job, status: "ok", startedAt: iso(NOW - 2 * SAAT), finishedAt: iso(NOW - 2 * SAAT + 12_000), steps: null, message: null, ...x });
const saglik = (state: JobState, run: JobRunLite | null, last: JobRunLite | null = run, day = "2026-11-25"): JobHealth => ({ state, day, run, last, lastOk: null });
const genel = (gunluk: JobHealth, parasut: JobHealth = saglik("ok", calisma("parasut", { finishedAt: iso(NOW - 2 * SAAT + 95_000), steps: { sync: "ok" } })), x: Partial<Isler> = {}): Isler => ({
  production: true, cronSecret: true, runs: [], health: { gunluk, parasut }, alerts: [], ...x,
});

export async function islerDurumlari(): Promise<Record<string, Isler | null>> {
  const { STEP_LABELS } = await import("../../src/lib/job-health");
  const enCok = Math.max(...Object.values(STEP_LABELS).map((x) => Object.keys(x).length));
  const adimlar = Array.from({ length: enCok }, (_, i) => Object.fromEntries(Object.entries(STEP_LABELS).flatMap(([k, v]) => (Object.keys(v)[i] ? [[k, Object.keys(v)[i]]] : []))));
  const kontrol = (x: Partial<JobRunLite>) => ({ runs: [calisma("kontrol", x)] });
  const tamam = saglik("ok", calisma("gunluk"));
  return {
    okunamadı: null,
    yerelde: genel(tamam, undefined, { production: false }),
    "anahtar yok": genel(tamam, undefined, { cronSecret: false }),
    "ikisi de çalıştı": genel(tamam),
    "dünkü çalışma": genel(saglik("ok", calisma("gunluk", { startedAt: iso(NOW - GUN), finishedAt: iso(NOW - GUN + 60_000) }), undefined, "2026-11-24")),
    çalışmadı: genel(saglik("late", null, calisma("gunluk", { startedAt: iso(NOW - 3 * GUN), finishedAt: iso(NOW - 3 * GUN) }))),
    "Paraşüt çalışmadı": genel(tamam, saglik("late", null)),
    "Paraşüt hatası": genel(tamam, saglik("failed", calisma("parasut", { status: "error", message: "Paraşüt 401", steps: { sync: "error" } }))),
    hata: genel(saglik("failed", calisma("gunluk", { status: "error", message: IS_ILETILERI.hata, steps: { digest: "error", menu: "error" } }))),
    "yarıda kesildi": genel(saglik("stuck", calisma("gunluk", { status: "running", finishedAt: null, startedAt: iso(NOW - 20 * DK) }))),
    kısmen: genel(saglik("partial", calisma("gunluk", { status: "partial", message: IS_ILETILERI.hata, finishedAt: iso(NOW - 2 * SAAT + 125_000) }))),
    sürüyor: genel(saglik("running", calisma("gunluk", { status: "running", finishedAt: null, startedAt: iso(NOW - DK) }))),
    atlandı: genel(saglik("skipped", calisma("gunluk", { status: "skipped", message: IS_ILETILERI.atlandi }))),
    "notlu tamam": genel(saglik("ok", calisma("gunluk", { message: IS_ILETILERI.not, steps: { stokDefteri: "frozen" } }))),
    "ilk gün": genel(saglik("waiting", null)),
    ...Object.fromEntries(adimlar.map((steps, i) => [`adımlar ${i}`, genel(saglik("ok", calisma("gunluk", { steps })))])),
    "bilinmeyen adım kodu": genel(saglik("ok", calisma("gunluk", { steps: Object.fromEntries(Object.keys(STEP_LABELS).map((k) => [k, "x9"])) }))),
    ...Object.fromEntries((["ok", "skipped", "partial", "error"] as const).map((status) => [`kontrol, ${status}`, genel(tamam, undefined, kontrol({ status, steps: { checklist: "sent", karaokeMail: "none" }, message: status === "ok" ? null : IS_ILETILERI.kontrol }))])),
    "kontrol, sürüyor": genel(tamam, undefined, kontrol({ status: "running", finishedAt: null, startedAt: iso(NOW - DK) })),
  };
}

// ---------------------------------------------------------------- Uydurma veri: hata kaydı

let hataNo = 0;
const hata = (x: Partial<ErrorRow> = {}): ErrorRow => ({
  id: ++hataNo, source: "server", level: "error", name: "TypeError", message: "Cannot read properties of undefined", path: "/panel/faturalar", detail: "page /panel/faturalar", digests: ["ab12"], stack: "TypeError: x\n at y", count: 1,
  firstSeen: new Date(NOW - 3 * GUN), lastSeen: new Date(NOW - 10 * DK), resolvedAt: null, overflow: false, ...x,
});
const csp = (x: Partial<ErrorRow> = {}): ErrorRow => hata({ source: "csp", level: "warning", name: "img-src", message: "img-src https://ornek.com", detail: "Report-Only", digests: [], stack: null, ...x });
const kayit = (open: ErrorRow[], x: Partial<Hatalar> = {}): Hatalar => ({ open, openCount: open.length, resolvedCount: 0, csp: open.filter((r) => r.source === "csp"), since: iso(NOW - 2 * GUN), ...x });

/** Hata satırlarının teknik metinleri kayıttaki gibi kalır; panelin kendi yazdığı "sınır doldu" ve "Yer" sözleri çevrilir */
async function hataDurumlari(): Promise<Record<string, Hatalar | null>> {
  const { CLIENT_KINDS, overflowMessage } = await import("../../src/lib/error-log");
  const sinir = (source: ErrorRow["source"]) => hata({ source, name: null, path: null, detail: null, digests: [], stack: null, count: 41, overflow: true, firstSeen: new Date(NOW - 60 * DK), level: source === "csp" ? "warning" : "error", message: overflowMessage(source, "2026-11-25") });
  const eski = iso(NOW - 40 * GUN);
  const zorunlu = "zorunlu: ";
  return {
    okunamadı: null,
    boş: kayit([]),
    "boş, temiz yedi gün": kayit([], { since: eski }),
    "boş, kayıt başlangıcı yok": kayit([], { since: null, resolvedCount: 4 }),
    "her kaynaktan": kayit([
      hata({ count: 1250 }),
      hata({ source: "action", lastSeen: new Date(NOW - GUN), path: null, digests: [], stack: null, detail: null, name: null, message: "short" }),
      hata({ source: "client", lastSeen: new Date(NOW - 9 * GUN), message: "x".repeat(130), digests: ["ab12", "cd34"] }),
      ...Object.values(CLIENT_KINDS).map((k) => hata({ source: "client", detail: `${k} · Chrome · Android` })),
      csp(),
      csp({ level: "error", detail: "Engellendi · kaynak /panel/kasa", count: 3 }),
    ], { openCount: 260, resolvedCount: 12 }),
    "sınır doldu": kayit((["server", "action", "client", "csp"] as const).map(sinir)),
    "yalnız eski hata": kayit([hata({ lastSeen: new Date(NOW - 5 * GUN) })], { since: eski }),
    "yalnız uyarı": kayit([csp({ count: 7 }), csp({ message: "script-src inline", count: 2 })], { since: eski }),
    "uyarı ve sınır": kayit([csp({ count: 7 }), sinir("csp")], { since: eski }),
    "çözülmüş ihlal": kayit([], { since: eski, csp: [csp({ resolvedAt: new Date(NOW - GUN), lastSeen: new Date(NOW - 2 * GUN) })] }),
    "çözülmüş sınır": kayit([], { since: eski, csp: [{ ...sinir("csp"), resolvedAt: new Date(NOW) }] }),
    [`${zorunlu}temiz`]: kayit([]),
    [`${zorunlu}ihlal`]: kayit([csp({ level: "error", count: 5 })]),
    [`${zorunlu}ihlal ve sınır`]: kayit([csp({ level: "error", count: 5 }), sinir("csp")]),
    [`${zorunlu}sınır`]: kayit([sinir("csp")]),
  };
}

/** Kod araması: adresteki `?kod=` → kart; satırların biri çözülmüş, birinin numarası beşten eski */
async function aramaDurumlari(): Promise<Record<string, { kod: string; satirlar: ErrorRow[] | null }>> {
  const satirlar = [
    hata({ source: "action", path: "/panel/kasa", digests: ["P-900.483920", "P-900.114207"], count: 7 }),
    hata({ digests: ["2801426190"], resolvedAt: new Date(NOW - GUN), lastSeen: new Date(NOW - 2 * GUN) }),
    hata({ digests: ["kota-2871234567"], path: "/panel/urunler/latte" }),
    hata({ source: "client", digests: ["P-901.550011"] }),
  ];
  return {
    kod: { kod: "p 900", satirlar },
    numara: { kod: "2871234567", satirlar },
    "satırdan düşmüş numara": { kod: "P-900.999999", satirlar },
    "satır yok": { kod: "P-110", satirlar },
    "yalnız numara, satır yok": { kod: "999999", satirlar },
    "kasanın kodu": { kod: "K-301", satirlar },
    "tanınmayan kod": { kod: "P-999", satirlar },
    anlaşılmayan: { kod: "till <b>closed</b>", satirlar },
    okunamadı: { kod: "P-900", satirlar: null },
  };
}

// ---------------------------------------------------------------- Uydurma veri: veritabanı ve yedek

const MB = 1024 * 1024;
const doluluk = (mb: number, quotaMb = 512): NonNullable<Kota["usage"]> => ({ bytes: mb * MB, quotaMb, pct: (mb / quotaMb) * 100 });
const olcum = (checkedAt: string | null): DbQuotaState => ({ level: 0, since: null, mailed: true, bytes: 0, quotaMb: 512, checkedAt });
const KOTA_DURUMLARI: Record<string, Kota> = {
  okunamadı: { usage: null, state: null },
  "az dolu": { usage: doluluk(3.4), state: olcum(null) },
  "ölçülmüş": { usage: doluluk(120), state: olcum("2026-11-25T05:12:00.000Z") },
  yetmiş: { usage: doluluk(361), state: olcum("2026-11-25T05:12:00.000Z") },
  doksan: { usage: doluluk(470.5), state: null },
  "büyük kota": { usage: doluluk(1500, 1536), state: olcum(null) },
};

const sonYedek = (x: Partial<LastBackup> = {}): LastBackup => ({ at: "2026-11-12T06:15:00.000Z", by: "Person One", bytes: 1.24 * MB, rows: 4312, tables: 41, documents: false, docCount: 0, dataBytes: 1.24 * MB, ...x });
export const SON_YEDEKLER: Record<string, LastBackup | null> = {
  yok: null,
  yeni: sonYedek(),
  "belgeli, büyük": sonYedek({ documents: true, docCount: 1204, bytes: 13.5 * MB }),
  eski: sonYedek({ at: "2026-10-12T06:15:00.000Z", by: "" }),
  küçük: sonYedek({ bytes: 800 * 1024, documents: true, docCount: 1 }),
};
const OTO_ADI = (gun: string) => `laffogato-yedek-oto-${gun}-0812-1a2b3c4d.json.gz`;
const OTO = (at: string, bytes = 1.24 * MB) => ({ at, bytes });
const durum = (x: object = {}) => ({ lastAttemptAt: null, lastError: null, lastOk: null, ...x });
export const OTO_DURUMLARI = {
  "depo yok": { available: false, state: durum(), items: [] },
  "alınamadı": { available: true, state: durum({ lastAttemptAt: "2026-11-25T05:12:00.000Z", lastError: "ECONNRESET" }), items: [OTO("2026-11-24T05:12:00.000Z")] },
  "alınamadı, süre": { available: true, state: durum({ lastAttemptAt: "2026-11-25T05:12:00.000Z", lastError: "süre yetmedi" }), items: [] },
  "alınamadı, yarım": { available: true, state: durum({ lastAttemptAt: "2026-11-25T05:12:00.000Z", lastError: "yedek tamamlanmadı" }), items: [] },
  "hiç yok": { available: true, state: durum(), items: [] },
  gecikti: { available: true, state: durum(), items: [OTO("2026-11-19T05:12:00.000Z")] },
  çalışıyor: { available: true, state: durum(), items: [OTO("2026-11-25T05:12:00.000Z")] },
};

// ---------------------------------------------------------------- Uydurma veri: işlem geçmişi

export const HESAPLAR = [
  { id: 1, name: "Person One", email: "person1@ornek.com" },
  { id: 2, name: "Person Two", email: "person2@ornek.com" },
  { id: 3, name: "Person Two", email: "person3@ornek.com" },
];
const SUBELER = [{ id: "north", name: "North", active: true }, { id: "south", name: "South", active: true }];
/** Kayıttaki Türkçe işlem ve ayrıntılar: çevrilmez */
export const ISLEMLER: ActivityRow[] = (
  [
    ["Satış fiyatı değişti", "Latte · 120 → 130", 1, null, "north", 5 * DK],
    ["Hammadde silindi", "Süt", 1, "asistan", null, 20 * DK],
    ["Kullanıcı eklendi", null, 2, "asistan-sesli", null, 30 * DK],
    ["Fatura kategorisi değişti", "A-12", 1, "asistan-yazili", "south", GUN],
    ["Ayarlar kaydedildi", "KDV oranı", 1, "asistan:plan:3f2a9c1b:2/3", null, GUN + SAAT],
    ["Sistem · Kapalı aydaki fatura korundu", "ACME · A-13", null, null, null, 9 * GUN],
  ] as const
).map(([action, detail, userId, via, branchId, once], i) => ({ id: 100 - i, at: new Date(NOW - once), userName: userId ? HESAPLAR[userId - 1].name : "Sistem", userId, via, action, detail, branchId }));

async function kayitlar(dil: Dil, scope = "tumu"): Promise<EskiKayit[]> {
  const { dayLabeler, logBranchLabeler, logEntryOf } = await import("../../src/lib/islem-gecmisi");
  const { ALL_BRANCHES } = await import("../../src/lib/branches");
  const accountById = new Map(HESAPLAR.map((h) => [h.id, h]));
  const ctx = { accounts: HESAPLAR, accountById, dayLabel: dayLabeler(new Date(NOW), dil), branch: logBranchLabeler(SUBELER, scope === "tumu" ? ALL_BRANCHES : scope, dil), dil };
  return ISLEMLER.map((l) => ({ ...logEntryOf(l, ctx), subeAdi: SUBELER.find((b) => b.id === l.branchId)?.name ?? (dil === "en" ? "Whole business" : "İşletme geneli") }));
}
/** Aynı kayıtlar iki dilde: kartın satırları (sayfa kurar) */
export const kartKayitlari = kayitlar;

// ---------------------------------------------------------------- Kartların durumları

export async function islerParcalari(): Promise<Record<string, Parca>> {
  const { ResolveAllErrorsButton, ResolveErrorButton } = await import("../../src/app/panel/ayarlar/errors-client");
  const { BackupDownload, StoredBackupList } = await import("../../src/app/panel/ayarlar/backup-client");
  const { groupByDay, kindOf, LogDays } = await import("../../src/app/panel/ayarlar/activity-days");
  const { OlderActivity } = await import("../../src/app/panel/ayarlar/older-activity");
  const { storedBackupLabel } = await import("../../src/lib/backup/auto");
  const { sizeText } = await import("../../src/lib/backup/format");
  const satirlar: Record<Dil, Record<string, LogEntry[]>> = { tr: {}, en: {} };
  for (const dil of ["tr", "en"] as const) satirlar[dil] = { tumu: await kayitlar(dil), sube: await kayitlar(dil, "north") };

  const out: Record<string, Parca> = {};
  const ekle = <P extends object>(ad: string, bilesen: FunctionComponent<P>, props: P | ((dil: Dil) => P)) => {
    out[ad] = { bilesen: bilesen as FunctionComponent<never>, props: typeof props === "function" ? (props as (dil: Dil) => P) : () => props };
  };
  ekle("satırı çöz", ResolveErrorButton, { id: 7 });
  for (const count of [1, 1250]) ekle(`hepsini çöz, ${count}`, ResolveAllErrorsButton, { count });
  ekle("yedek indir, belgesiz", BackupDownload, { uploads: { count: 0, bytes: 0 }, last: null });
  ekle("yedek indir, belgeli", BackupDownload, { uploads: { count: 3, bytes: 1.5 * MB }, last: { dataBytes: 1.2 * MB } });
  ekle("yedek indir, tek belge", BackupDownload, { uploads: { count: 1, bytes: 300 * 1024 }, last: null });
  ekle("yedek indir, çok büyük", BackupDownload, { uploads: { count: 1204, bytes: 12.4 * MB }, last: { dataBytes: 1.2 * MB } });
  ekle("otomatik yedekler", StoredBackupList, (dil): ComponentProps<typeof StoredBackupList> => ({
    items: ["2026-11-25", "2026-11-24", "2026-10-04"].map((gun) => ({ name: OTO_ADI(gun), label: storedBackupLabel({ at: `${gun}T05:12:00.000Z` }, dil), size: sizeText(1.24 * MB, dil) })),
  }));
  for (const scope of ["tumu", "sube"] as const)
    ekle(`işlem günleri, ${scope}`, LogDays, (dil): ComponentProps<typeof LogDays> => ({ days: groupByDay(satirlar[dil][scope].map((l) => ({ ...l, meta: kindOf(l.action) }))) }));
  ekle("daha eski, açılış", OlderActivity, { initial: { ara: "", tur: "" } });
  ekle("daha eski, süzgeçli", OlderActivity, { initial: { ara: "latte", tur: "urun" } });
  return out;
}

/** Sunucu kartları: ad → dilde çizimi */
export async function sunucuKartlari(): Promise<Record<string, (dil: Dil) => Promise<string>>> {
  const { JobsCard } = await import("../../src/app/panel/ayarlar/jobs-card");
  const { ErrorLogCard } = await import("../../src/app/panel/ayarlar/errors-card");
  const { DatabaseCard } = await import("../../src/app/panel/ayarlar/database-card");
  const ciz = async (dil: Dil, kart: unknown) => dildeCiz(dil, (await coz(createElement(kart as FunctionComponent<{ dil: Dil }>, { dil }))) as never, { yol: YOL });
  const out: Record<string, (dil: Dil) => Promise<string>> = {};
  for (const [ad, v] of Object.entries(await islerDurumlari())) out[`işler, ${ad}`] = (dil) => ((isler = v), ciz(dil, JobsCard));
  for (const [ad, v] of Object.entries(await hataDurumlari()))
    out[`hatalar, ${ad}`] = async (dil) => {
      hatalar = v;
      const eski = process.env.CSP_ENFORCE;
      if (ad.startsWith("zorunlu")) process.env.CSP_ENFORCE = "1";
      else delete process.env.CSP_ENFORCE;
      try {
        return await ciz(dil, ErrorLogCard);
      } finally {
        if (eski === undefined) delete process.env.CSP_ENFORCE;
        else process.env.CSP_ENFORCE = eski;
      }
    };
  const AramaKarti = ErrorLogCard as unknown as FunctionComponent<{ dil: Dil; arama: Promise<{ kod: string }> }>;
  for (const [ad, v] of Object.entries(await aramaDurumlari()))
    out[`hatalar, arama: ${ad}`] = async (dil) => {
      hatalar = kayit([hata()], { openCount: 60, resolvedCount: 3 });
      arananSatirlar = v.satirlar;
      return dildeCiz(dil, (await coz(createElement(AramaKarti, { dil, arama: Promise.resolve({ kod: v.kod }) }))) as never, { yol: YOL });
    };
  for (const [ad, v] of Object.entries(KOTA_DURUMLARI)) out[`veritabanı, ${ad}`] = (dil) => ((kota = v), ciz(dil, DatabaseCard));
  return out;
}

// ---------------------------------------------------------------- Dokunuşlar

/** Parola penceresinden kalan hata (`parolayla`), olay adına göre */
export const pencereHatalari: Record<string, string | null> = {};

/** İndirme bağlantısının dokunduğu tarayıcı: adres ve dosya adı `gonderilen`de */
async function tarayiciyla(yap: () => Promise<void> | void): Promise<void> {
  const ortam = sahteOrtam({
    // Sayfanın yenilenmesi kurulmaz: sahne tarayıcı kaldırıldıktan sonra kapanır
    window: { setTimeout: () => null, clearTimeout: () => {} },
    document: {
      body: { nodeType: 1, tagName: "BODY", append: () => {} },
      createElement: () => ({ href: "", download: "", click(this: { href: string; download: string }) { gonderilen.push({ ad: "indir", arg: [this.href, this.download] }); }, remove() {} }),
    },
  });
  try {
    await yap();
  } finally {
    ortam.kaldir();
  }
}

/** Formun "Ara"sı dışındaki `n`'inci düğmeye basar */
const bas = (d: Dokunus, n: number) => (d.s.bul((e) => adi(e) === "Button" && e.props.type !== "submit").at(n)!.props.onClick as () => void)();
const secim = (d: Dokunus, n: number, value: string) => void (d.s.bul((e) => adi(e) === "Select")[n].props.onChange as (e: object) => void)({ target: { value } });
const gunSec = (d: Dokunus, n: number, value: string) => void (d.s.bul((e) => adi(e) === "Input")[n].props.onChange as (e: object) => void)({ target: { value } });
const ara = (d: Dokunus, v: string) => void (d.s.tek((e) => adi(e) === "SearchField").props.onChange as (v: string) => void)(v);
const gonder = (d: Dokunus) => void (d.s.tek((e) => e.type === "form").props.onSubmit as (e: object) => void)({ preventDefault() {} });

export async function islerOlaylari(dil: Dil): Promise<Record<string, Olay>> {
  const liste = await kayitlar(dil);
  const { eskiKisiSecenekleri } = await import("../../src/lib/islem-gecmisi");
  const sonuc = (x: object = {}) => TAMAM({ aralik: { bas: "2026-11-01", bit: "2026-11-25" }, kayitlar: liste, sonraki: null, kisiler: eskiKisiSecenekleri(HESAPLAR, dil), ...x });
  const parola = (ad: string, ac: (d: Dokunus) => void) => async (d: Dokunus) => tarayiciyla(async () => {
    ac(d);
    pencereHatalari[ad] = await d.parolayla();
  });
  const eski = "daha eski, açılış";
  const yuklu = (yap: (d: Dokunus) => void | Promise<void>) => async (d: Dokunus) => {
    await d.s.bekle();
    await yap(d);
  };
  const out: Record<string, Olay> = {
    "satır çözüldü": ["satırı çöz", (d) => d.bas(0), TAMAM({ resolved: 1 })],
    "satır çözüldü, ret": ["satırı çöz", (d) => d.bas(0), RET],
    "hepsi çözüldü": ["hepsini çöz, 1250", (d) => d.bas(0), TAMAM({ resolved: 1250 })],
    "biri çözüldü": ["hepsini çöz, 1", (d) => d.bas(0), TAMAM({ resolved: 1 })],
    "açık satır yok": ["hepsini çöz, 1", (d) => d.bas(0), TAMAM({ resolved: 0 })],
    "hepsi çözüldü, ret": ["hepsini çöz, 1", (d) => d.bas(0), RET],
    "daha eski, dolu": [eski, yuklu(() => {}), sonuc()],
    "daha eski, süzgeçle açılır": ["daha eski, süzgeçli", yuklu(() => {}), sonuc({ kayitlar: liste.slice(0, 1) })],
    "daha eski, daha var": [eski, yuklu((d) => bas(d, 1)), sonuc({ sonraki: "2026-11-20T10:00:00.000000Z~5" })],
    "daha eski, yükleniyor": [eski, yuklu((d) => {
      bekletilsin = true;
      bas(d, 1);
      bekletilsin = false;
    }), sonuc({ sonraki: "2026-11-20T10:00:00.000000Z~5" })],
    "daha eski, boş": [eski, yuklu(() => {}), sonuc({ kayitlar: [] })],
    "daha eski, ret": [eski, yuklu(() => {}), RET],
    "daha eski, yeniden dene": [eski, yuklu((d) => bas(d, 0)), RET],
    "daha eski, CSV": [eski, yuklu((d) => bas(d, 0)), sonuc()],
    "daha eski, özel aralık": [eski, yuklu(async (d) => (secim(d, 0, "ozel"), await d.s.bekle(), gunSec(d, 0, "2026-10-03"), await d.s.bekle(), gunSec(d, 1, ""))), sonuc()],
    "daha eski, tür ve kişi": [eski, yuklu(async (d) => (secim(d, 1, "fatura"), await d.s.bekle(), secim(d, 2, "hesap:2"))), sonuc()],
    "daha eski, arama": [eski, yuklu(async (d) => (ara(d, "latte"), gonder(d), await d.s.bekle(), ara(d, ""))), sonuc()],
  };
  const belge = (d: Dokunus) => void (d.s.tek((e) => adi(e) === "Checkbox").props.onChange as (e: object) => void)({ target: { checked: true } });
  const INDI = TAMAM({ url: "/api/yedek?t=x", fileName: "laffogato-yedek-2026-11-25-0930.json.gz" });
  const parolali: Record<string, [string, (d: Dokunus) => void, Olay[2]]> = {
    "yedek indi": ["yedek indir, belgesiz", (d) => d.bas(0), INDI],
    "yedek, belgeyle": ["yedek indir, belgeli", (d) => (d.bas(0), belge(d)), INDI],
    "yedek, tek belgeyle": ["yedek indir, tek belge", (d) => (d.bas(0), belge(d)), INDI],
    "yedek, belge sığmaz": ["yedek indir, çok büyük", (d) => (d.bas(0), belge(d)), INDI],
    "yedek, ret": ["yedek indir, belgesiz", (d) => d.bas(0), RET],
    "otomatik yedek indi": ["otomatik yedekler", (d) => d.bas(1), TAMAM({ url: "/api/yedek/kayitli?t=x", fileName: OTO_ADI("2026-11-24") })],
    "otomatik yedek, ret": ["otomatik yedekler", (d) => d.bas(0), RET],
  };
  for (const [ad, [parca, ac, yanit]] of Object.entries(parolali)) out[ad] = [parca, parola(ad, ac), yanit];
  return out;
}

// ---------------------------------------------------------------- Sayfanın çağırdığı saf işlevler

/** Sayfanın kendi çizdiği yerlerin sözleri (Yedek kartı, işlem geçmişi) ve süzgecin retleri, her durumuyla */
export async function islerMetinleri(dil: Dil): Promise<Record<string, unknown>> {
  const { autoBackupStatus, storedBackupLabel } = await import("../../src/lib/backup/auto");
  const { backupCardSummary, documentsTooBigText, lastBackupText, sizeText } = await import("../../src/lib/backup/format");
  const { quotaPctText } = await import("../../src/lib/db-quota");
  const gecmis = await import("../../src/lib/islem-gecmisi");
  const now = new Date(NOW);
  const out: Record<string, unknown> = {};
  for (const [ad, last] of Object.entries(SON_YEDEKLER)) out[`yedek, ${ad}`] = [backupCardSummary(last, now, dil), last ? lastBackupText(last, dil) : null];
  for (const [ad, i] of Object.entries(OTO_DURUMLARI)) out[`otomatik yedek, ${ad}`] = autoBackupStatus({ ...i, now }, dil);
  out["yedek satırı"] = storedBackupLabel({ at: "2026-11-23T05:12:00.000Z" }, dil);
  out.boyut = [0, 900, 12 * 1024, 1.24 * MB, 4 * MB].map((n) => sizeText(n, dil));
  out["belgeli yedek"] = documentsTooBigText(4.6 * MB, dil);
  out.yüzde = [0, 70.9, 104].map((n) => quotaPctText(n, dil));
  const gun = gecmis.dayLabeler(now, dil);
  out.gün = [NOW, NOW - GUN, NOW - 2 * GUN, NOW - 400 * GUN].map((ms) => gun(new Date(ms)));
  out.kayıt = await kayitlar(dil);
  out["kayıt, şubede"] = (await kayitlar(dil, "north")).map((k) => k.branch);
  out.kişiler = gecmis.eskiKisiSecenekleri(HESAPLAR, dil);
  out["aralık retleri"] = ([[null, null], ["2026-02-30", "2026-03-01"], ["2026-11-05", "2026-11-01"], ["2025-01-01", "2026-11-01"]] as const).map(([bas, bit]) => gecmis.eskiAralikGunleri("ozel", "2026-11-25", bas, bit, dil));
  return out;
}
