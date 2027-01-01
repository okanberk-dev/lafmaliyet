// Sabah işinde asistanın kalıcı izinleri (src/app/api/cron/gunluk/route.ts; docs/ASISTAN-ISLEMLER.md § 1.24): izin yokken öteki
// adımların sırası ve sonucu izin adımından habersizdir ve hiçbiri onu beklemez; haftaya vardiya yazabilecek izin varken plan
// hatırlatması izin adımından sonra gider; menü eşitlemesinin hatası koşucuya söylenir; izin adımı düşse de öteki adımlar sürer.
// Adımlar sahte: kendi testleri var, burada yalnız sıraları. Çalıştırma: npx tsx --test tests/gunluk-izin-adimi.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { beforeEach, mock, test } from "node:test";

import type { NextRequest } from "next/server";

import { koy } from "./helpers/sube-cizimleri";

const SIFIR = { ran: 0, applied: 0, cards: 0, idle: 0, failed: 0, closed: 0, skipped: 0, errors: 0 };

/** Başlayan ve biten adımlar, sırasıyla */
let olaylar: string[] = [];
let menu: { status: string; error?: string } = { status: "ok" };
let haftaIzni: boolean | Error = false;
let izin: typeof SIFIR | Error = SIFIR;
/** İzin adımı hiç bitmez */
let izinTakili = false;
let izinSecenekleri: { deadline?: number; menuHatasi?: boolean }[] = [];
let kayit: { status: string; steps: Record<string, unknown> } | null = null;

const bekle = (ms = 5) => new Promise((r) => setTimeout(r, ms));
/** Adım: başlar, biraz sonra biter */
const adim =
  <T>(ad: string, sonuc: () => T) =>
  async () => {
    olaylar.push(ad);
    await bekle();
    const r = sonuc();
    olaylar.push(`${ad}.`);
    if (r instanceof Error) throw r;
    return r;
  };

function route() {
  const S = "../../src/server/";
  koy("server-only", {});
  koy(`${S}jobs/cron-auth`, { rejectUnlessCron: async () => null });
  koy(`${S}jobs/runs`, {
    startJobRun: async () => 1,
    finishJobRun: async (_id: number, o: typeof kayit) => void (kayit = o),
    recordJobRun: async () => {},
    parasutSyncedToday: async () => true,
  });
  koy(`${S}db`, { getDb: () => ({}) });
  koy(`${S}db/kapali`, { kesintiSayisi: () => 0, baglantiHatasiMi: () => false });
  koy(`${S}backup/auto`, { runAutoBackup: adim("yedek", () => ({ status: "ok" })) });
  koy(`${S}db-quota/check`, { runQuotaCheck: adim("kota", () => ({ status: "ok", pct: 1, level: 0, notified: null })) });
  koy(`${S}errors/store`, { pruneErrorLog: adim("hatalar", () => 0) });
  koy(`${S}kalici-izin-kayit`, {
    standingWeekDue: async () => {
      if (haftaIzni instanceof Error) throw haftaIzni;
      return haftaIzni;
    },
  });
  koy(`${S}kalici-izin`, {
    runStandingPermissions: async (_an: Date, o: { deadline?: number; menuHatasi?: boolean }) => {
      izinSecenekleri.push(o);
      olaylar.push("izin");
      if (izinTakili) await new Promise(() => {});
      await bekle(40);
      olaylar.push("izin.");
      if (izin instanceof Error) throw izin;
      return izin;
    },
  });
  koy(`${S}karaoke/history`, { dailyKaraoke: adim("karaoke", () => ({ status: "ok" })) });
  koy(`${S}asilpos/anahtar-uyumu`, { sinaAnahtarlar: adim("anahtar", () => null) });
  koy(`${S}asistan-ses/kayit`, { asistanKayitlariniTemizle: adim("asistan", () => ({ gorusme: 0, oturum: 0 })) });
  koy(`${S}asistan-ses/telaffuz-sunucu`, { asistanTelaffuzGuncelle: adim("telaffuz", () => ({ durum: "kapali" })) });
  koy(`${S}asilpos/gun-sonu`, { catchUpAsilposDayEnds: adim("gun-sonu", () => ({ status: "ok", days: [] })) });
  koy(`${S}mcp/store`, { pruneMcp: adim("mcp", () => null) });
  koy(`${S}mutabakat/store`, { purgeExpiredStatements: adim("mutabakat", () => 0) });
  koy(`${S}notify/count-push`, { pushMonthEndCount: adim("sayim", () => ({ status: "skip" })) });
  koy(`${S}notify/digest`, { runReminderDigest: adim("e-posta", () => ({ status: "sent" })) });
  koy(`${S}notify/gunde-bir`, { birakilanlariTemizle: async () => {} });
  koy(`${S}notify/kesinti-haberi`, { kesintiHaberi: async () => "gitmedi" });
  koy(`${S}notify/reminder-push`, { pushReminderSummaries: adim("hatirlatici", () => ({ users: 0, sent: 0, failed: 0 })) });
  koy(`${S}parasut/accounts`, { configuredParasutAccounts: async () => [] });
  koy(`${S}parasut/sync`, { syncParasutAccounts: async () => ({ ok: true }) });
  koy(`${S}site-menu/sync`, { syncSiteMenu: adim("menu", () => menu) });
  koy(`${S}site-sales/sync`, { syncSiteSales: adim("satis", () => ({ status: "ok" })) });
  koy(`${S}staff-requests/core`, { expireStaffRequests: adim("istekler", () => ({ expired: 0 })) });
  koy(`${S}storage/photos`, { cleanupPhotos: adim("fotograf", () => ({ deleted: 0, failed: 0, off: false })) });
  koy(`${S}stok-defteri-gunluk`, { runLedgerDailyStep: adim("stok", () => ({ branches: [] })) });
  koy(`${S}vardiya/notify`, { pushPlanReminders: adim("plan", () => ({ status: "sent", tried: 1, sent: 1, failed: 0 })) });
  koy(`${S}weekly/send`, { runWeeklyStep: adim("haftalik", () => ({ status: "skipped", weekday: 1 })) });
  return createRequire(import.meta.url)("../src/app/api/cron/gunluk/route") as typeof import("../src/app/api/cron/gunluk/route");
}
const { GET } = route();

const calistir = async () => {
  const r = await GET({} as NextRequest);
  return { kod: r.status, govde: (await r.json()) as Record<string, unknown> };
};
const baslayan = () => olaylar.filter((o) => !o.endsWith(".") && o !== "izin");
const sira = (...adlar: string[]) => {
  const yer = adlar.map((a) => olaylar.indexOf(a));
  assert.ok(yer.every((y) => y >= 0), `${adlar.join(", ")}: ${olaylar.join(" ")}`);
  assert.deepEqual([...yer].sort((a, b) => a - b), yer, olaylar.join(" "));
};

beforeEach(() => {
  olaylar = [];
  menu = { status: "ok" };
  haftaIzni = false;
  izin = SIFIR;
  izinTakili = false;
  izinSecenekleri = [];
  kayit = null;
});

/** İzin özelliğinden önceki sabah işinin başlama sırası (o günkü route.ts bu sahtelerle koşulup yazıldı); plan hatırlatması ayrı:
 *  önce haftaya yazabilecek izin var mı diye sorar */
const ONCEKI_SIRA = ["yedek", "kota", "stok", "e-posta", "hatirlatici", "karaoke", "menu", "satis", "fotograf", "mcp", "sayim", "haftalik", "istekler", "gun-sonu", "mutabakat", "hatalar", "anahtar", "telaffuz", "asistan"];
const ONCEKI_ADIMLAR = ["sync", "digest", "reminders", "karaoke", "menu", "sales", "photos", "backup", "vardiya"];

test("izin yokken: öteki adımların sırası ve sonucu aynı, günlüğe izin adımı yazılmaz, hiçbir adım izni beklemez", async () => {
  const { kod, govde } = await calistir();
  assert.equal(kod, 200);
  assert.deepEqual(baslayan().filter((a) => a !== "plan"), ONCEKI_SIRA);
  assert.equal(olaylar.filter((o) => o === "plan").length, 1);
  // Hatırlatma izin adımı sürerken başlar ve biter
  sira("plan", "plan.", "izin.");
  assert.equal(kayit?.status, "ok");
  assert.deepEqual(Object.keys(kayit!.steps).sort(), [...ONCEKI_ADIMLAR].sort(), "izin adımı yazılmaz");
  assert.deepEqual(govde.asistanIzni, SIFIR);
});

test("haftaya vardiya yazabilecek izin varken plan hatırlatması izin adımından sonra gider; öteki adımlar beklemez", async () => {
  haftaIzni = true;
  izin = { ...SIFIR, ran: 1, applied: 1 };
  const { kod } = await calistir();
  assert.equal(kod, 200);
  sira("menu", "menu.", "izin", "izin.", "plan", "plan.");
  assert.deepEqual(baslayan().filter((a) => a !== "plan"), ONCEKI_SIRA);
  for (const a of ONCEKI_SIRA) sira(`${a}.`, "izin.");
  assert.deepEqual([...Object.keys(kayit!.steps)].sort(), [...ONCEKI_ADIMLAR, "asistanIzni"].sort());
});

test("menü eşitlemesi hata verdiyse koşucu bilir; eşitlendiyse ya da kapalıysa söylenmez", async () => {
  for (const [status, beklenen] of [["ok", false], ["off", false], ["error", true]] as const) {
    menu = { status };
    izinSecenekleri = [];
    await calistir();
    assert.deepEqual(izinSecenekleri.map((o) => o.menuHatasi), [beklenen], status);
  }
});

test("izin adımı düşerse ya da izinler okunamazsa öteki adımlar ve hatırlatma sürer", async () => {
  haftaIzni = true;
  izin = new Error("bağlantı koptu");
  const { kod, govde } = await calistir();
  assert.equal(kod, 200);
  sira("izin.", "plan", "plan.");
  assert.deepEqual(govde.asistanIzni, { error: "bağlantı koptu" });
  olaylar = [];
  haftaIzni = new Error("okunamadı");
  izin = SIFIR;
  await calistir();
  sira("plan", "plan.", "izin.");
});

test("izin adımı takılırsa hatırlatma yine gider: kendi 5 saniyesi kalınca (50. sn) beklemez, iş 55. saniyede biter", async () => {
  haftaIzni = true;
  izinTakili = true;
  const adimlar = setImmediate;
  mock.timers.enable({ apis: ["Date", "setTimeout"], now: new Date("2026-12-25T05:00:00Z") });
  try {
    const bas = Date.now();
    let bitti: number | null = null;
    let plan: number | null = null;
    const is = calistir().finally(() => (bitti = Date.now() - bas));
    for (let i = 0; i < 240 && bitti === null; i++) {
      await new Promise((r) => adimlar(r));
      if (plan === null && olaylar.includes("plan.")) plan = Date.now() - bas;
      mock.timers.tick(250);
    }
    const { kod, govde } = await is;
    assert.equal(kod, 200);
    assert.ok(plan !== null && plan >= 49_000 && plan <= 51_000, `hatırlatma ${plan} ms`);
    assert.equal(kayit?.steps.vardiya, "sent", JSON.stringify(kayit));
    assert.deepEqual(govde.asistanIzni, { error: "süre doldu" });
    assert.ok(bitti !== null && bitti <= 56_000, `iş ${bitti} ms`);
  } finally {
    mock.timers.reset();
  }
});
