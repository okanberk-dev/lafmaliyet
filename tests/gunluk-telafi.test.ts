// Veritabanı kısa ya da uzun kapanınca sabah işleri (docs/BILDIRIMLER.md › Sabah işi yarım kaldıysa): hesapların okunması düşse de
// öteki adımlar çalışır, düşen adım aynı koşuda bir kez daha denenir; o gün yapılamayan sabah işi gün içinde kendiliğinden yeniden
// çalışır (kuralı burada, veritabanındaki tarafı tests/gunluk-telafi-db.test.ts'te). Uçların bağımlılıkları sahtedir.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { before, beforeEach, test } from "node:test";

import { KESINTI_ADIMI, KESINTI_KODU, telafiDurumu, telafiZamani } from "../src/lib/gunluk-telafi";
import { stepTexts, type JobRunLite } from "../src/lib/job-health";
import { baglantiSinifi } from "../src/server/db/kapali";
import { birDaha } from "../src/server/jobs/bir-daha";

/** Kapalı veritabanının hatası (Neon'un kotası) ve sıradan sorgu hatası */
const kapali = () => Object.assign(new Error("Failed query: select 1\nparams: "), { cause: Object.assign(new Error("Your account or project has exceeded the compute time quota."), { code: "XX000" }) });
const siradan = () => Object.assign(new Error("Failed query: select 1\nparams: "), { cause: Object.assign(new Error("canceling statement due to statement timeout"), { code: "57014", routine: "ProcessInterrupts" }) });

// ---------------------------------------------------------------- Bir kez daha deneme

test("bir kez daha: yalnız bağlantı hatasında, süre kaldıysa, en çok bir kez; `hepsi` ile her hatada", async () => {
  const dene = async (hatalar: Error[], o: { sonAn?: number; hepsi?: boolean } = {}) => {
    let n = 0;
    const r = await birDaha(async () => {
      const e = hatalar[n++];
      if (e) throw e;
      return "tamam";
    }, { sonAn: o.sonAn ?? Date.now() + 5_000, ara: 5, hepsi: o.hepsi }).catch((e: Error) => e);
    return { n, r };
  };
  const ikinci = kapali();
  assert.deepEqual(await dene([]), { n: 1, r: "tamam" });
  assert.deepEqual(await dene([kapali()]), { n: 2, r: "tamam" });
  assert.deepEqual(await dene([kapali(), ikinci]), { n: 2, r: ikinci }, "ikinci hata çağırana");
  const s = siradan();
  assert.deepEqual(await dene([s]), { n: 1, r: s }, "sıradan hata yeniden denenmez (iş ortasında kalmış olabilir)");
  assert.deepEqual(await dene([siradan()], { hepsi: true }), { n: 2, r: "tamam" });
  const gec = kapali();
  assert.deepEqual(await dene([gec], { sonAn: Date.now() + 1 }), { n: 1, r: gec }, "süre kalmadı");
});

// ---------------------------------------------------------------- Gün içinde telafi: kural

const GUN = "2026-12-28";
const an = (saat: string) => new Date(`${GUN}T${saat}:00+03:00`);
const kosu = (o: Partial<JobRunLite>): JobRunLite => ({ id: 1, job: "gunluk", status: "ok", startedAt: an("08:12").toISOString(), finishedAt: an("08:13").toISOString(), steps: {}, message: null, ...o });

test("telafinin saati: pencere ve bekleme bitince (09:30) başlar, 21:00'de biter", () => {
  assert.deepEqual(["09:29", "09:30", "14:00", "20:59", "21:00", "23:50", "02:00"].map((x) => telafiZamani(an(x))), [false, true, true, true, false, false, false]);
});

test("telafi gerekir mi: çalışmadıysa, yarıda kaldıysa ya da veritabanı kesintisinde adımı düştüyse", () => {
  const durum = (runs: JobRunLite[]) => telafiDurumu(runs, an("11:00"));
  assert.equal(durum([]), "gerek", "hiç çalışmadı");
  assert.equal(durum([kosu({ startedAt: "2026-12-27T05:10:00Z" })]), "gerek", "dünkü çalışma bugünü örtmez");
  assert.equal(durum([kosu({ job: "parasut" }), kosu({ job: "kontrol" })]), "gerek", "öteki işler sayılmaz");
  assert.equal(durum([kosu({ status: "running", finishedAt: null, steps: null })]), "gerek", "yarıda kaldı");
  assert.equal(durum([kosu({ status: "running", finishedAt: null, steps: null, startedAt: an("10:58").toISOString() })]), "bekle", "sürüyor");
  assert.equal(durum([kosu({})]), "tamam");
  // Kesintide düşen adım; kesintisiz hata (Resend, Paraşüt) bugünkü gibi yalnız uyarıdır
  const kesildi = { sync: "error", [KESINTI_ADIMI]: KESINTI_KODU };
  assert.equal(durum([kosu({ status: "partial", steps: kesildi })]), "gerek");
  assert.equal(durum([kosu({ status: "error", steps: { digest: "error", [KESINTI_ADIMI]: KESINTI_KODU } })]), "gerek");
  assert.equal(durum([kosu({ status: "partial", steps: { sync: "error" } })]), "tamam");
  assert.equal(durum([kosu({ status: "error", steps: { digest: "error" } })]), "tamam");
  // Telafi koşusu düzelttiyse biter
  assert.equal(durum([kosu({ status: "partial", steps: kesildi }), kosu({ id: 2, startedAt: an("10:00").toISOString() })]), "tamam");
  assert.deepEqual(stepTexts({ [KESINTI_ADIMI]: KESINTI_KODU }), [], "işaret Ayarlar › Günlük işler'de satır açmaz");
});

test("telafiyi zaten gelen istekler başlatır, yanıttan sonra; şubelerle sınırlı yöneticinin isteği başlatmaz", () => {
  const oku = (yol: string) => readFileSync(`src/app/api/${yol}/route.ts`, "utf8");
  assert.match(oku("canli"), /if \(!kapsamli && claimGunlukTelafi\(\)\) after\(\(\) => gunlukTelafi\(\)\);/);
  // Kasanın sorusunda imza denetiminden sonra
  assert.match(oku("panel/pos/baglanti"), /if \(!check\.ok[^\n]*return[\s\S]*if \(claimGunlukTelafi\(\)\) after\(\(\) => gunlukTelafi\(\)\);/);
  // Veritabanı kapalıyken kasanın sorusu sahibe haberi başlatır (taşınırken değil: salt okunur veritabanının hatası kesinti sınıfında değildir)
  assert.match(oku("panel/pos/baglanti"), /if \(baglantiSinifi\(e\) !== null\) after\(\(\) => kesintiHaberi\(\)\);\s+return tasiniyorYaniti\(e\) \?\? /);
  assert.equal(baglantiSinifi(Object.assign(new Error("cannot execute INSERT in a read-only transaction"), { code: "25006" })), null);
  assert.match(oku("cron/kontrol"), /if \(denied\) return denied;[\s\S]*if \(claimGunlukTelafi\(\)\) after\(\(\) => gunlukTelafi\(\)\);/);
});

// ---------------------------------------------------------------- Uçlar

type Cagri = { ad: string; arg?: unknown };
const cagrilar: Cagri[] = [];
const sayisi = (ad: string) => cagrilar.filter((c) => c.ad === ad).length;
let hesaplar: (() => Promise<{ id: string }[]>)[] = [];
let dustu: Record<string, Error[]> = {};
/** Hiç sonuçlanmayan adımlar (veritabanı yanıt vermiyor) */
let asili: string[] = [];
let kayitAcildi = true;
/** Kaydın açılmasının sürdüğü (ms) */
let kayitSuresi = 0;
/** Kayıt açılırken veritabanı katmanından geçen hata */
let kayitHatasi: (() => Error) | null = null;
let sonuc: { id: number | null; outcome: { status: string; steps: Record<string, string>; message: string | null } } | null = null;
let GUNLUK: (r: unknown) => Promise<Response>;
let PARASUT: (r: unknown) => Promise<Response>;
let kapaliIsaretle: (e: unknown) => void;

const iste = () => ({ headers: new Headers({ authorization: "Bearer deneme-anahtari" }) });
/** Adım: sıradaki hatası varsa (veritabanı katmanından geçerek) düşer */
const adim =
  <T,>(ad: string, r: T) =>
  async (arg?: unknown): Promise<T> => {
    cagrilar.push({ ad, arg });
    if (asili.includes(ad)) return new Promise<never>(() => {});
    const e = dustu[ad]?.shift();
    if (e) {
      kapaliIsaretle(e);
      throw e;
    }
    return r;
  };

before(async () => {
  process.env.CRON_SECRET = "deneme-anahtari";
  const require = createRequire(import.meta.url);
  const stub = (id: string, exports: unknown) => {
    const p = require.resolve(id);
    require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
  };
  stub("server-only", {});
  stub("next/server", { ...(require("next/server") as object), connection: async () => {}, after: () => {} });
  ({ kapaliIsaretle } = await import("../src/server/db/kapali"));
  const zaman = await import("../src/server/jobs/bir-daha");
  stub("../src/server/jobs/bir-daha", { ...zaman, birDaha: (is: () => Promise<unknown>, o: Parameters<typeof birDaha>[1]) => birDaha(is, { ...o, ara: 5 }) });
  stub("../src/server/db", { getDb: () => ({}) });
  stub("../src/server/jobs/runs", {
    startJobRun: async () => {
      if (kayitSuresi) await new Promise((r) => setTimeout(r, kayitSuresi));
      if (kayitAcildi) return 7;
      if (kayitHatasi) kapaliIsaretle(kayitHatasi());
      return null;
    },
    finishJobRun: async (id: number | null, outcome: never) => void (id === null ? null : (sonuc = { id, outcome })),
    recordJobRun: async (_job: string, _at: Date, outcome: never) => void (sonuc = { id: null, outcome }),
    parasutSyncedToday: async () => false,
  });
  stub("../src/server/jobs/alerts", { sendWatchdogAlert: adim("bekci", "none"), isProductionRuntime: () => true });
  stub("../src/server/parasut/accounts", {
    configuredParasutAccounts: async () => {
      cagrilar.push({ ad: "hesaplar" });
      return (hesaplar.shift() ?? (async () => [{ id: "tuzla" }]))();
    },
  });
  stub("../src/server/parasut/sync", { syncParasutAccounts: adim("esitleme", { ok: true, summary: "2 fatura" }) });
  stub("../src/server/notify/digest", { runReminderDigest: adim("ozet", { status: "sent", count: 1 }) });
  stub("../src/server/notify/kesinti-haberi", { kesintiHaberi: adim("kesintiHaberi", "gitti") });
  stub("../src/server/notify/reminder-push", { pushReminderSummaries: adim("hatirlatici", { users: 1, sent: 1, failed: 0 }) });
  stub("../src/server/karaoke/history", { dailyKaraoke: adim("karaoke", { status: "ok" }) });
  stub("../src/server/site-menu/sync", { syncSiteMenu: adim("menu", { status: "ok" }) });
  stub("../src/server/site-sales/sync", { syncSiteSales: adim("satis", { status: "ok" }) });
  stub("../src/server/storage/photos", { cleanupPhotos: adim("foto", { deleted: 0, failed: 0, off: false }) });
  stub("../src/server/mcp/store", { pruneMcp: adim("mcp", undefined) });
  stub("../src/server/mutabakat/store", { purgeExpiredStatements: adim("mutabakat", 0) });
  stub("../src/server/errors/store", { pruneErrorLog: adim("hatalar", 0), reportError: () => {} });
  stub("../src/server/asistan-ses/kayit", { asistanKayitlariniTemizle: adim("asistan", { gorusme: 0, oturum: 0 }) });
  stub("../src/server/asistan-ses/telaffuz-sunucu", { asistanTelaffuzGuncelle: adim("telaffuz", { durum: "ayni" }) });
  stub("../src/server/asilpos/anahtar-uyumu", { sinaAnahtarlar: adim("anahtar", null) });
  stub("../src/server/notify/count-push", { pushMonthEndCount: adim("sayim", { status: "skip", sent: 0, failed: 0 }) });
  stub("../src/server/weekly/send", { runWeeklyStep: adim("haftalik", { status: "skip", weekday: 1 }) });
  stub("../src/server/staff-requests/core", { expireStaffRequests: adim("istekler", { expired: 0 }) });
  stub("../src/server/asilpos/gun-sonu", { catchUpAsilposDayEnds: adim("gunSonu", { status: "ok", days: [], left: [] }) });
  stub("../src/server/vardiya/notify", { pushPlanReminders: adim("vardiya", { status: "skip", tried: 0, sent: 0, failed: 0 }) });
  stub("../src/server/backup/auto", { runAutoBackup: adim("yedek", { status: "skip" }) });
  stub("../src/server/db-quota/check", { runQuotaCheck: adim("kota", { status: "ok", pct: 10, level: 0, notified: null, mail: "none" }) });
  stub("../src/server/stok-defteri-gunluk", { runLedgerDailyStep: adim("defter", { branches: [] }) });
  stub("../src/server/kalici-izin-kayit", { standingWeekDue: async () => false });
  stub("../src/server/kalici-izin", { runStandingPermissions: adim("izin", { ran: 0, applied: 0, cards: 0, idle: 0, failed: 0, closed: 0, skipped: 0, errors: 0 }) });
  GUNLUK = (await import("../src/app/api/cron/gunluk/route")).GET as unknown as typeof GUNLUK;
  PARASUT = (await import("../src/app/api/cron/parasut/route")).GET as unknown as typeof PARASUT;
});

beforeEach(() => {
  cagrilar.length = 0;
  hesaplar = [];
  dustu = {};
  asili = [];
  kayitAcildi = true;
  kayitHatasi = null;
  sonuc = null;
});

const duser = (e: () => Error) => async () => {
  const hata = e();
  kapaliIsaretle(hata);
  throw hata;
};
const ADIMLAR = ["ozet", "hatirlatici", "karaoke", "menu", "satis", "foto", "mcp", "mutabakat", "hatalar", "asistan", "telaffuz", "anahtar", "sayim", "haftalik", "istekler", "gunSonu", "vardiya", "yedek", "kota", "defter", "izin"];
const hepsiBirer = () => assert.deepEqual(ADIMLAR.filter((a) => sayisi(a) !== 1), [], "her adım tam bir kez");

test("sabah işi, olağan gün: her adım bir kez, işaret yok", async () => {
  const r = await GUNLUK(iste());
  assert.equal(r.status, 200);
  hepsiBirer();
  assert.deepEqual([sayisi("hesaplar"), sayisi("esitleme")], [1, 1]);
  assert.equal((cagrilar.find((c) => c.ad === "esitleme")!.arg as string), "cron");
  assert.deepEqual([sonuc!.id, sonuc!.outcome.status], [7, "ok"]);
  assert.deepEqual(sonuc!.outcome.steps, { digest: "sent", sync: "ok", reminders: "ok", karaoke: "ok", menu: "ok", sales: "ok", photos: "none" });
});

test("sabah işi: başlarken veritabanı kapalıysa sahibe haber başlar; başka nedenle açılamayan kayıtta ve olağan günde başlamaz", async () => {
  kayitAcildi = false;
  kayitHatasi = kapali;
  await GUNLUK(iste());
  assert.equal(sayisi("kesintiHaberi"), 1);
  const { bekleMs, sonAn } = cagrilar.find((c) => c.ad === "kesintiHaberi")!.arg as { bekleMs: number; sonAn: number };
  assert.ok(bekleMs > 14_000 && bekleMs + 10_000 <= sonAn - Date.now(), "beklemeden sonra göndermeye süre kalır");
  // Bağlantıyı alıp yanıt vermeyen veritabanında kaydın açılması uzun sürer: geçen süre beklemeden düşülür
  cagrilar.length = 0;
  kayitSuresi = 300;
  await GUNLUK(iste());
  const kisa = (cagrilar.find((c) => c.ad === "kesintiHaberi")!.arg as { bekleMs: number }).bekleMs;
  // Sayaç saatten birkaç milisaniye önce dolabilir: sınır 300 ms'nin az altında
  assert.ok(kisa <= 14_750, `geçen süre düşülür: ${kisa}`);
  kayitSuresi = 0;
  cagrilar.length = 0;
  await GUNLUK(iste());
  hepsiBirer();
  for (const hata of [siradan, null]) {
    cagrilar.length = 0;
    kayitHatasi = hata;
    await GUNLUK(iste());
    assert.equal(sayisi("kesintiHaberi"), 0);
  }
});

test("sabah işi: hesaplar bir kez okunamazsa aynı koşuda yeniden denenir, hiçbir adım atlanmaz", async () => {
  hesaplar = [duser(siradan)];
  assert.equal((await GUNLUK(iste())).status, 200);
  hepsiBirer();
  assert.deepEqual([sayisi("hesaplar"), sayisi("esitleme")], [2, 1]);
  assert.equal(sonuc!.outcome.status, "ok");
});

test("sabah işi: hesaplar iki kez de okunamazsa yalnız eşitleme düşer; öteki adımlar bir kez çalışır, kesinti işaretlenir", async () => {
  hesaplar = [duser(kapali), duser(kapali)];
  assert.equal((await GUNLUK(iste())).status, 200, "sabah e-postası gitti");
  hepsiBirer();
  assert.deepEqual([sayisi("hesaplar"), sayisi("esitleme")], [2, 0]);
  assert.equal(sonuc!.outcome.status, "partial");
  assert.equal(sonuc!.outcome.steps.sync, "error");
  assert.equal(sonuc!.outcome.steps[KESINTI_ADIMI], KESINTI_KODU);
  assert.deepEqual((cagrilar.find((c) => c.ad === "ozet")!.arg as string), "cron");
});

test("sabah işi: bağlantısı kopan adım bir kez daha denenir; düzelirse iz kalmaz, düzelmezse işaretlenir; başka hata yinelenmez", async () => {
  dustu = { ozet: [kapali()], gunSonu: [kapali()], vardiya: [kapali()] };
  await GUNLUK(iste());
  assert.deepEqual([sayisi("ozet"), sayisi("gunSonu"), sayisi("vardiya")], [2, 2, 2]);
  assert.equal(sonuc!.outcome.status, "ok");
  assert.equal(sonuc!.outcome.steps[KESINTI_ADIMI], undefined, "düzelen kesintide telafi gerekmez");
  cagrilar.length = 0;
  dustu = { gunSonu: [kapali(), kapali()] };
  await GUNLUK(iste());
  assert.deepEqual([sonuc!.outcome.status, sonuc!.outcome.steps.gunSonu, sonuc!.outcome.steps[KESINTI_ADIMI]], ["partial", "error", KESINTI_KODU]);
  cagrilar.length = 0;
  dustu = { gunSonu: [siradan()] };
  await GUNLUK(iste());
  assert.equal(sayisi("gunSonu"), 1);
  assert.deepEqual([sonuc!.outcome.status, sonuc!.outcome.steps[KESINTI_ADIMI]], ["partial", undefined]);
});

test("sabah işi: süresi dolan iş adımı da işaretlenir (yanıt vermeyen veritabanı bağlantı hatası saymaz); iş adımı olmayan temizlik işaretlemez", async () => {
  asili = ["istekler"];
  await GUNLUK(iste());
  assert.deepEqual([sonuc!.outcome.status, sonuc!.outcome.steps.requests, sonuc!.outcome.steps[KESINTI_ADIMI]], ["partial", "error", KESINTI_KODU]);
  assert.match(sonuc!.outcome.message ?? "", /süre doldu/);
  // Eski kayıtların temizliği iş adımı değildir: yarına kalır, Paraşüt'ün kendi hatası da yeniden çalıştırmaz
  asili = ["mcp"];
  dustu = { esitleme: [new Error("Paraşüt yanıt vermedi"), new Error("Paraşüt yanıt vermedi")] };
  await GUNLUK(iste());
  assert.deepEqual([sonuc!.outcome.status, sonuc!.outcome.steps.sync, sonuc!.outcome.steps[KESINTI_ADIMI]], ["partial", "error", undefined]);
});

test("sabah işi: asistanın kalıcı izinleri menü eşitlemesinden sonra, bir kez; kesintide düşerse yinelenmez, telafi işaretlenir, öteki adımlar etkilenmez", async () => {
  await GUNLUK(iste());
  const sira = cagrilar.map((c) => c.ad);
  assert.ok(sira.indexOf("izin") > sira.indexOf("menu"), "önce menü");
  cagrilar.length = 0;
  dustu = { izin: [kapali()] };
  await GUNLUK(iste());
  hepsiBirer();
  assert.deepEqual([sonuc!.outcome.status, sonuc!.outcome.steps.asistanIzni, sonuc!.outcome.steps[KESINTI_ADIMI]], ["partial", "error", KESINTI_KODU]);
});

test("sabah işi: kaydı açılamadıysa (veritabanı başta kapalıydı) sonuç sonunda tek satır yazılır", async () => {
  kayitAcildi = false;
  await GUNLUK(iste());
  assert.deepEqual([sonuc?.id, sonuc?.outcome.status], [null, "ok"]);
});

test("Paraşüt işi: hesaplar bir kez okunamazsa yeniden denenir; iki kez okunamazsa 500 ve kayıt hatayla biter, bekçi bir kez", async () => {
  hesaplar = [duser(kapali)];
  assert.equal((await PARASUT(iste())).status, 200);
  assert.deepEqual([sayisi("bekci"), sayisi("hesaplar"), sayisi("esitleme"), sonuc!.outcome.status], [1, 2, 1, "ok"]);
  cagrilar.length = 0;
  sonuc = null;
  hesaplar = [duser(kapali), duser(kapali)];
  await assert.rejects(PARASUT(iste()), /Failed query/);
  assert.deepEqual([sayisi("bekci"), sayisi("hesaplar"), sayisi("esitleme")], [1, 2, 0]);
  assert.deepEqual([sonuc!.id, sonuc!.outcome.status], [7, "error"]);
  // Ayarı tamam hesap yok: bugünkü gibi atlanır
  hesaplar = [async () => []];
  assert.deepEqual(await (await PARASUT(iste())).json(), { status: "skipped", reason: "Paraşüt bağlantısı tanımlı değil" });
});
