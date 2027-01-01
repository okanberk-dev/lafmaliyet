// Veritabanını boşuna uyandırmamak (Neon ücretsiz plan, ayda 100 CU-saat): açık sekmenin yedek kontrolü öndeyken
// (boştaysa seyrek); arka planda yalnız bildirimi gelmeyen zil cihazında 10 dakikada bir (src/lib/live-poll.ts); sağlık
// ucu veritabanını ve işlerin durumunu önbellekten verir;
// hata ekranının "Tekrar dene"si sayfayı sunucudan yeniden ister, bar ekranında kendiliğinden de dener.
// Uyarı motoru, bar ekranının çekmesi, cihaz kartı ve hata ekranı kanca sahnesinde (tests/helpers/canli-sahnesi.ts):
// saat (Date) ve window zamanlayıcıları elle ilerletilir, canlı veri ve bildirim modülü sahte.
// Çalıştırma: npx tsx --test tests/canli-yoklama.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { before, mock, test } from "node:test";

import { Children, type ReactElement, type ReactNode } from "react";

import { currentPrefs, defaultPrefs, parsePrefs, setBranchScope, setShellRole, updatePrefs, type DevicePrefs } from "../src/components/panel/live/prefs";
import type { DeviceTopics, PushSupport } from "../src/components/panel/live/push-client";
import type { AudioState } from "../src/components/panel/live/sounds";
import { AUTO_RETRY, autoRetryPath, takeAutoRetry } from "../src/lib/error-retry";
import { CATCH_UP } from "../src/lib/karaoke/freshness";
import { hiddenTabNote, LIVE_POLL, listensForAlerts, livePollDue, livePollMs, pushCovers, refreshesScreen, type LivePollInput } from "../src/lib/live-poll";
import { awaitingUntil, boardBusy } from "../src/lib/site-orders/follow";
import { createTtlCache } from "../src/lib/ttl-cache";
import type { SiteOrder } from "../src/lib/site-orders/schema";
import { cagrilar, canli, canliKur, canliSifirla, canliVeri, gercek, motorOrtami, yeniPushClient, zamanla } from "./helpers/canli-sahnesi";
import { sahne, sahteOrtam, turAdi, yazi } from "./helpers/kanca-sahnesi";

const read = (f: string) => readFileSync(join(process.cwd(), f), "utf8");
const require = createRequire(import.meta.url);

let AlertCenter: typeof import("../src/components/panel/live/alert-center").AlertCenter;
let DeviceAlerts: typeof import("../src/components/panel/live/device-alerts").DeviceAlerts;
let useOrdersFeed: typeof import("../src/app/panel/siparisler/orders-board").useOrdersFeed;
let OrdersRefreshButton: typeof import("../src/app/panel/siparisler/orders-board").OrdersRefreshButton;
let ErrorView: typeof import("../src/components/panel/error-view").ErrorView;
before(async () => {
  canliKur();
  ({ AlertCenter } = await import("../src/components/panel/live/alert-center"));
  ({ DeviceAlerts } = await import("../src/components/panel/live/device-alerts"));
  ({ useOrdersFeed, OrdersRefreshButton } = await import("../src/app/panel/siparisler/orders-board"));
  ({ ErrorView } = await import("../src/components/panel/error-view"));
});

/** Testlerin saati (Date.now): 21 Kasım 2026 15:00 TR */
const T0 = Date.parse("2026-11-21T12:00:00.000Z");
const KONULAR: DeviceTopics = { karaoke: true, reminders: true, orders: true, checklists: true, approvals: true };

interface Yoklama {
  gizli?: boolean;
  push?: PushSupport;
  publicKey?: string | null;
  topics?: DeviceTopics | null;
  audio?: AudioState;
  prefs?: Partial<DevicePrefs>;
  error?: string | null;
  /** Açık ekran ve kabuğun seçili şubesi */
  yol?: string;
  sube?: string;
}

/**
 * Uyarı motorunu (kabuk) kurar: yedek kontrolün beş saniyelik tıkı elle işletilir. `sorduMu(ms)`: açılıştan ms sonra
 * bir tık; canlı veri istendiyse true
 */
function yoklama(o: Yoklama = {}) {
  const z = zamanla();
  const ortam = sahteOrtam({ ...motorOrtami(z, { visibilityState: o.gizli ? "hidden" : "visible" }), navigator: { serviceWorker: new EventTarget(), userAgent: "Deneme" } });
  mock.timers.enable({ apis: ["Date"], now: T0 });
  canliSifirla({
    now: T0,
    liveNow: T0,
    push: o.push ?? "unsupported",
    topics: o.topics ?? null,
    audio: o.audio ?? "ready",
    data: canliVeri({ push: { publicKey: o.publicKey ?? null }, karaoke: { configured: true, sessions: [], okAt: null, error: o.error ?? null } }),
  });
  Object.assign(canli.prefs, o.prefs);
  if (o.yol) canli.pathname = o.yol;
  const merkez = sahne(AlertCenter, { role: "staff", userId: 1, branchScope: o.sube ?? null });
  const tiklar = z.acik(LIVE_POLL.tickMs);
  assert.equal(tiklar.length, 1, "yedek kontrolün tıkı");
  canli.kayit = [];
  return {
    z,
    ortam,
    sorduMu(ms: number) {
      mock.timers.setTime(T0 + ms);
      const once = cagrilar("refreshLive").length;
      z.isle(tiklar[0]);
      return cagrilar("refreshLive").length > once;
    },
    kapat() {
      merkez.kaldir();
      ortam.kaldir();
      mock.timers.reset();
    },
  };
}
function yoklamada<T>(o: Yoklama, fn: (y: ReturnType<typeof yoklama>) => T): T {
  const y = yoklama(o);
  try {
    return fn(y);
  } finally {
    y.kapat();
  }
}

const base: LivePollInput = { visible: true, ringing: false, pushOn: false, sinceActiveMs: 0, soon: false, failing: false, listening: false };

test("yedek kontrol: arka planda bildirim gelen ya da zili olmayan cihazda hiç (alarm çalarken hariç); bildirim açıkken 30 dk", () => {
  assert.equal(livePollMs({ ...base, visible: false }), null, "zili olmayan cihaz (yöneticinin dizüstü): veritabanı uyusun");
  assert.equal(livePollMs({ ...base, visible: false, pushOn: true }), null);
  assert.equal(livePollMs({ ...base, visible: false, pushOn: true, listening: true }), null, "bildirim yeniliği getirir");
  assert.equal(livePollMs({ ...base, visible: false, ringing: true }), 15_000, "başka cihazda susturulursa burada da sussun");
  assert.equal(livePollMs({ ...base, ringing: true, pushOn: true }), 15_000);
  assert.equal(livePollMs({ ...base, pushOn: true }), 30 * 60_000);
  assert.ok(
    LIVE_POLL.pushMs > 5 * 60_000 && LIVE_POLL.idleMs > 5 * 60_000 && LIVE_POLL.hiddenMs > 5 * 60_000,
    "Neon 5 dk boşta kalınca uyur: seyrek kontrol bundan uzun",
  );
});

test("yedek kontrol: bildirim gelmeyen, zili açık cihazda arka plandaki sekme 10 dakikada bir sorar (bar ekranı; PR #18 hiç sormuyordu)", () => {
  const bar: LivePollInput = { ...base, visible: false, listening: true };
  assert.equal(livePollMs(bar), 600_000, "yeni sipariş / rezervasyon en geç 10 dakikada çalar");
  assert.equal(livePollMs({ ...bar, soon: true }), 600_000, "arka planda sıklaşmaz");
  assert.equal(livePollMs({ ...bar, failing: true }), 600_000, "arka planda sıklaşmaz");
  assert.equal(livePollMs({ ...bar, pushOn: true }), null, "bildirim yeniliği getirir");
  assert.equal(livePollMs({ ...bar, listening: false }), null, "zili olmayan cihaz");
  assert.equal(livePollMs({ ...bar, ringing: true }), 15_000);
  const now = 1_000_000_000;
  assert.equal(livePollDue(bar, now - 9 * 60_000, now), false);
  assert.equal(livePollDue(bar, now - 10 * 60_000, now), true);
  // Uyarı motoru zil cihazını tercihlerden ve sesin açılmasından bilir, zamanlayıcıya verir (arka plandaki sekme)
  yoklamada({ gizli: true }, (y) => {
    assert.equal(y.sorduMu(9 * 60_000), false);
    assert.equal(y.sorduMu(10 * 60_000), true, "zil cihazı arka planda 10 dakikada bir sorar");
  });
  const sessiz: [string, Yoklama][] = [
    ["ses açılmamış", { audio: "locked" }],
    ["ses kapalı", { prefs: { sound: false } }],
    ["iki zil kapalı", { prefs: { orderAlerts: false, karaokeAlarms: false } }],
  ];
  for (const [ne, o] of sessiz) yoklamada({ gizli: true, ...o }, (y) => assert.equal(y.sorduMu(60 * 60_000), false, ne));
});

test("zil cihazı: iki rolün varsayılanı dinler (karaoke alarmları açık, 22 Kasım 2026); ses kapalı, açılmamış ya da iki zil kapalıysa dinlemez", () => {
  assert.equal(listensForAlerts(defaultPrefs("staff"), true), true);
  assert.equal(listensForAlerts(defaultPrefs("staff"), false), false, "ses açılmamış sekme zaten çalamaz");
  assert.equal(listensForAlerts(defaultPrefs("admin"), true), true, "yönetici hesabıyla açık bar ekranı da çalar");
  assert.equal(listensForAlerts({ ...defaultPrefs("staff"), sound: false }, true), false);
  assert.equal(listensForAlerts({ ...defaultPrefs("admin"), karaokeAlarms: false }, true), false, "yöneticide sipariş zili varsayılan kapalı");
  assert.equal(defaultPrefs("admin").karaokeAlarms, true);
  assert.equal(defaultPrefs("staff").karaokeAlarms, true);
  assert.equal(defaultPrefs("admin").orderAlerts, false, "sipariş zili yöneticide yine kapalı");
});

test("cihaz tercihi: seçilen değer korunur; eski (sürümsüz) yönetici kaydındaki karaoke 'kapalı' eski varsayılandır, açılır", () => {
  // Sürümsüz eski kayıt: her tercih değişikliğinde bütün tercihler yazılıyordu (hoparlör seçen bar bilgisayarı da)
  assert.equal(parsePrefs({ sound: true, karaokeAlarms: false, outputId: "a1" }, "admin").karaokeAlarms, true);
  assert.equal(parsePrefs({ sound: true, karaokeAlarms: false, outputId: "a1" }, "admin").outputId, "a1", "öteki seçimler kalır");
  // Personelin eski "kapalı"sı seçimdir (personelde varsayılan zaten açıktı), yöneticinin eski "açık"ı da
  assert.equal(parsePrefs({ karaokeAlarms: false }, "staff").karaokeAlarms, false);
  assert.equal(parsePrefs({ karaokeAlarms: true }, "admin").karaokeAlarms, true);
  // Yeni kayıt (sürüm 2) her rolde olduğu gibi: cihaz kapatabilir
  assert.equal(parsePrefs({ karaokeAlarms: false, v: 2 }, "admin").karaokeAlarms, false);
  assert.equal(parsePrefs({ karaokeAlarms: false, v: 2 }, "staff").karaokeAlarms, false);
  // Kayıt yok ya da bozuk: varsayılan (açık)
  assert.equal(parsePrefs(null, "admin").karaokeAlarms, true);
  assert.equal(parsePrefs({ karaokeAlarms: "hayır" }, "admin").karaokeAlarms, true);
  // Kayıt sürümle yazılır: yöneticinin bu sürümde seçtiği "kapalı" yeniden açılışta (önbellek boşken) da kapalı kalır
  const depo = new Map<string, string>();
  const ortam = sahteOrtam({ window: { localStorage: { getItem: (k: string) => depo.get(k) ?? null, setItem: (k: string, v: string) => void depo.set(k, v) } } });
  try {
    updatePrefs("admin", { karaokeAlarms: false });
    assert.equal(JSON.parse(depo.get("laf:cihaz-uyarilari:admin")!).v, 2);
    setBranchScope("tuzla"); // önbellek boşalır: yönetici tercihi depodan yeniden okunur
    assert.equal(currentPrefs("admin").karaokeAlarms, false);
  } finally {
    ortam.kaldir();
    setBranchScope(null);
  }
});

test("cihaz tercihi: iki rol yan yana okununca her biri aynı nesneyi verir (müdürün sayfasında kabuk manager, kart staff sorar)", () => {
  const mudur = currentPrefs("manager");
  const personel = currentPrefs("staff");
  assert.equal(currentPrefs("manager"), mudur, "yeni nesne React'e değişti der, sayfa durmadan yeniden çizilir");
  assert.equal(currentPrefs("staff"), personel);
});

test("müdürün uyarı kartı kabuğun tercihini yazar: kapattığı ses ve seçtiği hoparlör uyarıya işler", () => {
  const depo = new Map<string, string>();
  const ortam = sahteOrtam({ window: { localStorage: { getItem: (k: string) => depo.get(k) ?? null, setItem: (k: string, v: string) => void depo.set(k, v) } } });
  try {
    // Müdürün sayfaları kişiyi personel düzeyinde çizer (asActor): kart "staff" sorar, uyarıyı kabuk (AlertCenter) çalar
    setShellRole("manager");
    updatePrefs("staff", { sound: false, outputId: "hoparlor-1" });
    assert.equal(currentPrefs("manager").sound, false, "kapattığı ses kabukta da kapalı");
    assert.equal(currentPrefs("manager").outputId, "hoparlor-1");
    assert.equal(currentPrefs("staff"), currentPrefs("manager"), "kart ve kabuk aynı tercihi okur");
    assert.deepEqual([...depo.keys()], ["laf:cihaz-uyarilari:manager"], "personelin bu cihazdaki kaydına yazılmaz");
    // Aynı cihazda personel oturumu: kendi tercihi
    setShellRole("staff");
    assert.equal(currentPrefs("staff").sound, true);
    // Yöneticinin kartı zaten kendi rolüyle sorar; onun kabuğunda "staff" sorusu personelin kaydıdır
    setShellRole("admin");
    updatePrefs("admin", { sound: false });
    assert.equal(currentPrefs("staff").sound, true);
  } finally {
    ortam.kaldir();
    setShellRole(null);
    setBranchScope("tuzla");
    setBranchScope(null);
  }
});

test("müdürün varsayılanı: sipariş zili kabukta bugünkü gibi kapalı, Karaoke ve Siparişler ekranı açık kalır", () => {
  assert.equal(defaultPrefs("manager").orderAlerts, false);
  assert.equal(defaultPrefs("manager").wakeLock, true);
  assert.equal(defaultPrefs("staff").wakeLock, true);
  assert.equal(defaultPrefs("admin").wakeLock, false);
});

test("bildirim yokken kartın arka plan notu: 10 dakika sözü yalnız arka planda soracak cihaza, ötekine öne gelince", () => {
  assert.match(hiddenTabNote(defaultPrefs("staff")), /zili 10 dakikaya kadar gecikebilir; telefonda arka plandaki sekme çalmaz\.$/);
  assert.match(hiddenTabNote(defaultPrefs("admin")), /zili 10 dakikaya kadar gecikebilir/, "karaoke alarmları yöneticide de varsayılan açık");
  // İki zili kapalı cihazda arka plandaki sekme sormaz: rezervasyon zili sekme öne gelince çalar
  assert.equal(hiddenTabNote({ ...defaultPrefs("admin"), karaokeAlarms: false }), "Bildirim yokken arka plandaki sekme yeni rezervasyonu ve siparişi ancak öne gelince duyurur.");
  const cases = [
    defaultPrefs("staff"),
    defaultPrefs("admin"),
    { ...defaultPrefs("staff"), sound: false },
    { ...defaultPrefs("staff"), orderAlerts: false, karaokeAlarms: false },
    { ...defaultPrefs("admin"), orderAlerts: true },
    { ...defaultPrefs("admin"), karaokeAlarms: false },
  ];
  // Söz, arka planda sormanın kuralıyla aynı (ses açıldıktan sonra; ses satırı açılmayı ayrıca anlatır)
  for (const p of cases) assert.equal(/10 dakika/.test(hiddenTabNote(p)), listensForAlerts(p, true), JSON.stringify(p));
  // Kart (Bu cihazda uyarılar): not yalnız karaoke ekranında, bu cihazın tercihine göre. "Bildirimleri aç" satırında not
  // ayrı paragraf, metin dar sütuna sıkışmaz (basis: dar kartta düğme alt satıra iner; telefonda ve 380 px'lik yan
  // sütunda tarayıcıda bakıldı)
  const ortam = sahteOrtam({ navigator: { serviceWorker: new EventTarget(), userAgent: "Deneme" } });
  try {
    canliSifirla({ push: "default", data: canliVeri({ push: { publicKey: "anahtar" } }) });
    const kart = sahne(DeviceAlerts, { role: "staff", karaoke: true });
    const satir = kart.tek((e) => typeof e.props.className === "string" && e.props.className.startsWith("rounded-card bg-surface px-4 py-3"), "Bildirimleri aç satırı");
    const [ust, not, ...fazla] = Children.toArray(satir.props.children as ReactNode) as ReactElement<Record<string, unknown>>[];
    assert.equal(fazla.length, 0);
    assert.match(String(ust.props.className), /\bflex-wrap\b/);
    const metin = (Children.toArray(ust.props.children as ReactNode) as ReactElement<Record<string, unknown>>[]).find((e) => e.type === "p")!;
    assert.match(yazi(metin), /^Sekme kapalı/);
    for (const c of ["min-w-0", "flex-1", "basis-40"]) assert.ok(String(metin.props.className).split(" ").includes(c), c);
    assert.ok(!yazi(ust).includes("dakika"), "not düğmenin satırında değil");
    assert.equal(not.type, "p");
    assert.equal(yazi(not), hiddenTabNote(canli.prefs), "notun altında ayrı paragraf");
    kart.kaldir();
    canli.prefs = { ...canli.prefs, orderAlerts: false, karaokeAlarms: false };
    const iki = sahne(DeviceAlerts, { role: "staff", karaoke: true });
    assert.ok(yazi(iki.agac).includes("ancak öne gelince duyurur"), "iki zili kapalı cihazın notu");
    iki.kaldir();
    const baska = sahne(DeviceAlerts, { role: "staff" });
    assert.ok(!yazi(baska.agac).includes("Bildirim yokken"), "karaoke dışındaki ekranda not yok");
    baska.kaldir();
  } finally {
    ortam.kaldir();
  }
});

test("bildirim açık sayılır: izin, kayıtlı abonelik ve zilin çaldığı konular bu cihazın aboneliğinde açık", () => {
  const dev = { granted: true, topics: { karaoke: true, orders: true }, orderAlerts: true, karaokeAlarms: true };
  assert.equal(pushCovers(dev), true);
  assert.equal(pushCovers({ ...dev, granted: false }), false, "izin yok");
  assert.equal(pushCovers({ ...dev, topics: null }), false, "abonelik kaydedilemedi (gizli pencere, ağ engeli)");
  assert.equal(pushCovers({ ...dev, topics: { karaoke: true, orders: false } }), false, "Sipariş bildirimleri kapalı");
  assert.equal(pushCovers({ ...dev, topics: { karaoke: false, orders: true } }), false, "Karaoke bildirimleri kapalı");
  assert.equal(pushCovers({ ...dev, orderAlerts: false, topics: { karaoke: true, orders: false } }), true, "sipariş zili kapalı cihaz o konuyu beklemez");
});

test("bildirim açık: uyarı motoru yalnız izne değil kayıtlı aboneliğe ve konulara bakar (görünür sekme, ekran kullanılıyor)", () => {
  // Bildirim açık sayılan cihaz 30 dakikada bir sorar; sayılmayan dakikada bir
  const durumlar: [string, Yoklama, boolean][] = [
    ["izin, kayıtlı abonelik ve iki konu açık", { push: "granted", publicKey: "anahtar", topics: KONULAR }, false],
    ["izin var, abonelik kaydedilemedi", { push: "granted", publicKey: "anahtar", topics: null }, true],
    ["izin verilmemiş", { push: "default", publicKey: "anahtar", topics: KONULAR }, true],
    ["sunucunun anahtarı yok", { push: "granted", publicKey: null, topics: KONULAR }, true],
    ["Karaoke bildirimleri kapalı (zil açık)", { push: "granted", publicKey: "anahtar", topics: { ...KONULAR, karaoke: false } }, true],
    ["karaoke zili kapalı cihaz o konuyu beklemez", { push: "granted", publicKey: "anahtar", topics: { ...KONULAR, karaoke: false }, prefs: { karaokeAlarms: false } }, false],
  ];
  for (const [ne, o, sorar] of durumlar) yoklamada(o, (y) => assert.equal(y.sorduMu(60_000), sorar, ne));
});

/** Sipariş ekranının verisi (useOrdersFeed) kanca sahnesinde: siteyi yeniden çektirme (fetch) ve canlı verinin 20 sn'lik döngüsü */
function barEkrani(o: { push?: PushSupport; topics?: DeviceTopics | null; publicKey?: string | null; orders?: Partial<LiveResponseOrders>; prefs?: Partial<DevicePrefs> } = {}) {
  const z = zamanla();
  const ortam = sahteOrtam({ ...motorOrtami(z), navigator: { serviceWorker: new EventTarget(), userAgent: "Deneme" } });
  const g = globalThis as { fetch: typeof fetch };
  const eskiFetch = g.fetch;
  const cekmeler: { url: string; govde: unknown }[] = [];
  g.fetch = (async (url: string, init?: RequestInit) => {
    cekmeler.push({ url, govde: JSON.parse(String(init?.body)) });
    return Response.json({ status: "ok" });
  }) as typeof fetch;
  canliSifirla({ now: T0, liveNow: T0, push: o.push ?? "unsupported", topics: o.topics ?? null, data: canliVeri({ push: { publicKey: o.publicKey ?? null }, orders: siparisler(o.orders) }) });
  Object.assign(canli.prefs, o.prefs);
  function Ekran() {
    useOrdersFeed("staff", T0);
    return null;
  }
  const s = sahne(Ekran, {});
  return {
    z,
    ortam,
    s,
    cekmeler,
    async kapat() {
      await s.bekle();
      s.kaldir();
      ortam.kaldir();
      g.fetch = eskiFetch;
    },
  };
}
type LiveResponseOrders = NonNullable<ReturnType<typeof canliVeri>["orders"]>;
function siparisler(o: Partial<LiveResponseOrders> = {}): LiveResponseOrders {
  return { configured: true, list: [], complete: true, skipped: 0, at: null, pulledAt: null, okAt: null, error: null, pingAt: null, changeAt: null, awaitingUntil: null, calls: [], ...o } as LiveResponseOrders;
}
/** "Yenile" düğmesine basılınca çıkan bildirimler; `yanit` panelin (ya da aradaki sunucunun) yanıtı */
async function yenileBildirimleri(yanit: () => Response): Promise<string[]> {
  const ortam = sahteOrtam({ ...motorOrtami(zamanla()), navigator: { userAgent: "Deneme" } });
  const g = globalThis as { fetch: typeof fetch };
  const eskiFetch = g.fetch;
  g.fetch = (async () => yanit()) as typeof fetch;
  canliSifirla({ now: T0, liveNow: T0, data: canliVeri({ orders: siparisler() }) });
  const s = sahne(OrdersRefreshButton, { role: "staff" as const, configured: true });
  try {
    (s.agac as unknown as { props: { onClick: () => void } }).props.onClick();
    await s.bekle();
    return cagrilar("toast.error").map((a) => String(a[0]));
  } finally {
    s.kaldir();
    ortam.kaldir();
    g.fetch = eskiFetch;
  }
}

test("siparişlerde Yenile: panelden yanıt gelmezse nedeni ve kodu, panel reddederse panelin cümlesi yazar", async () => {
  const kopuk = () => {
    throw new TypeError("Failed to fetch");
  };
  const [ag, ...fazla] = await yenileBildirimleri(kopuk);
  assert.match(ag, /\(P-202\)$/);
  assert.equal(fazla.length, 0, "tek bildirim");
  // Aradaki sunucunun hatası ve ağın giriş sayfası da panelin yanıtı değildir
  for (const y of [() => new Response("Bad Gateway", { status: 502 }), () => new Response("<html>Wi-Fi</html>", { status: 200, headers: { "content-type": "text/html" } })]) assert.deepEqual(await yenileBildirimleri(y), [ag]);
  assert.deepEqual(await yenileBildirimleri(() => Response.json({ error: "Giriş gerekli" }, { status: 401 })), ["Giriş gerekli"]);
  // Panelin kendi hatası ve süre sınırı internete baktırmaz
  const panelden = async (status: number) => (await yenileBildirimleri(() => new Response("<html>hata</html>", { status, headers: { "content-type": "text/html" } })))[0];
  assert.match(await panelden(500), /panelin içinde bir sorun oldu.*\(P-900\)$/);
  assert.match(await panelden(504), /zamanında yanıt vermedi.*\(P-203\)$/);
  // Uyarılar üst üste yığılmaz (tek kimlik); liste yenilenince kalkar
  assert.ok(cagrilar("toast.error").every((a) => (a[1] as { id?: string }).id === "siparis-yenile"));
  assert.deepEqual(await yenileBildirimleri(() => Response.json({ status: "ok" })), []);
  assert.deepEqual(cagrilar("toast.dismiss"), [["siparis-yenile"]]);
});

const masaSiparisi = { orderNo: 41, stage: "paid", fulfillment: "table", scheduledFor: null, paidAt: "2026-11-21T11:55:00.000Z" } as unknown as SiteOrder;

test("bildirim açık: bar ekranının 20 sn'lik döngüsü yalnız siparişe bakar; açık sipariş varken bildirim olsa da döner", async () => {
  const hizli = (b: ReturnType<typeof barEkrani>) => b.z.acik(20_000).length;
  const durumlar: [string, Parameters<typeof barEkrani>[0], number][] = [
    ["sipariş bildirimi gelen cihaz, karaoke konusu kapalı: sormaz", { push: "granted", publicKey: "anahtar", topics: { ...KONULAR, karaoke: false } }, 0],
    ["izin yetmez: abonelik kaydedilemedi", { push: "granted", publicKey: "anahtar", topics: null }, 1],
    ["Sipariş bildirimleri kapalı", { push: "granted", publicKey: "anahtar", topics: { ...KONULAR, orders: false } }, 1],
    ["bildirim yok", {}, 1],
    ["ekranda açık sipariş", { push: "granted", publicKey: "anahtar", topics: KONULAR, orders: { list: [masaSiparisi] } }, 1],
  ];
  for (const [ne, o, beklenen] of durumlar) {
    const b = barEkrani(o);
    try {
      assert.equal(hizli(b), beklenen, ne);
    } finally {
      await b.kapat();
    }
  }
  // Sipariş gelince döngü açılır (bağımlılıklar: açık sipariş ve bildirim), görünmeyen ekranda sormaz
  const b = barEkrani({ push: "granted", publicKey: "anahtar", topics: KONULAR });
  try {
    canli.data = canliVeri({ push: { publicKey: "anahtar" }, orders: siparisler({ list: [masaSiparisi] }) });
    b.s.ciz({});
    const [dongu] = b.z.acik(20_000);
    assert.ok(dongu, "sipariş gelince 20 sn'lik döngü");
    canli.kayit = [];
    b.ortam.document.visibilityState = "hidden";
    b.z.isle(dongu);
    assert.equal(cagrilar("refreshLive").length, 0, "arka plandaki sekmeyi kabuğun yedek kontrolü sorar");
    b.ortam.document.visibilityState = "visible";
    b.z.isle(dongu);
    assert.equal(cagrilar("refreshLive").length, 1);
  } finally {
    await b.kapat();
  }
});

test("bildirim kaydı: abonelik kaydedilince konular cihaza yazılır, kaydedilemeyen ya da kapatılan abonelikte yok", async () => {
  const { subscribeDevice, unsubscribeDevice, useDeviceTopics } = gercek.pushClient;
  const anahtar = "BAAB"; // üç bayt: 4, 0, 1
  const abonelik = {
    endpoint: "https://push.example/abc",
    options: { applicationServerKey: new Uint8Array([4, 0, 1]).buffer },
    toJSON: () => ({ endpoint: "https://push.example/abc", keys: { p256dh: "p", auth: "a" } }),
    unsubscribe: async () => true,
  };
  const kayit = { pushManager: { getSubscription: async () => abonelik, subscribe: async () => abonelik } };
  const ortam = sahteOrtam({
    window: { PushManager: class {}, Notification: { permission: "granted" } },
    navigator: { serviceWorker: Object.assign(new EventTarget(), { register: async () => kayit, ready: Promise.resolve(kayit) }), userAgent: "Mozilla/5.0 (Windows NT 10.0) Chrome/140" },
  });
  const g = globalThis as Record<string, unknown>;
  const eskiBildirim = g.Notification;
  g.Notification = { permission: "granted" };
  let gorulen: DeviceTopics | null | undefined;
  function Konu() {
    gorulen = useDeviceTopics();
    return null;
  }
  const s = sahne(Konu, {});
  try {
    canliSifirla();
    assert.equal(gorulen, null);
    canli.eylem.savePushSubscription = async () => ({ ok: true, data: { karaoke: false, reminders: true, orders: true, checklists: true, approvals: false } });
    const res = await subscribeDevice(anahtar, false);
    assert.equal(res.ok, true);
    assert.deepEqual(cagrilar("savePushSubscription"), [[{ endpoint: "https://push.example/abc", keys: { p256dh: "p", auth: "a" }, label: "Chrome · Windows" }]]);
    assert.deepEqual(gorulen, { karaoke: false, reminders: true, orders: true, checklists: true, approvals: false }, "uyarı motoru ve bar ekranı konuları görür");
    // Sunucu kaydı reddetti: cihaz bildirim açık sanmaz
    canli.eylem.savePushSubscription = async () => ({ ok: false, error: "Kaydedilemedi" });
    assert.deepEqual(await subscribeDevice(anahtar, false), { ok: false, error: "Kaydedilemedi" });
    assert.equal(gorulen, null);
    canli.eylem.savePushSubscription = async () => ({ ok: true, data: KONULAR });
    await subscribeDevice(anahtar, false);
    assert.deepEqual(gorulen, KONULAR);
    // Bu cihazda kapatıldı
    await unsubscribeDevice();
    assert.equal(gorulen, null);
    assert.deepEqual(cagrilar("deletePushSubscription"), [["https://push.example/abc"]]);
  } finally {
    s.kaldir();
    ortam.kaldir();
    g.Notification = eskiBildirim;
  }
});

test("bildirim kaydı: çıkışta silinen ya da süresi dolup yenilenen abonelikte aynı kişinin bu tarayıcıdaki seçimi geri yazılır; başkasınınki ve eski rolünün onay seçimi yazılmaz", async () => {
  const { subscribeDevice, unsubscribeDevice, rememberTopics, useDeviceTopics } = yeniPushClient();
  const anahtar = "BAAB";
  let sira = 0;
  let abonelik: Record<string, unknown> | null = null;
  const abone = async () => {
    const endpoint = `https://push.example/${++sira}`;
    return (abonelik = { endpoint, options: { applicationServerKey: new Uint8Array([4, 0, 1]).buffer }, toJSON: () => ({ endpoint, keys: { p256dh: "p", auth: "a" } }), unsubscribe: async () => ((abonelik = null), true) });
  };
  const kayit = { pushManager: { getSubscription: async () => abonelik, subscribe: abone } };
  const depo = new Map<string, string>();
  const ortam = sahteOrtam({
    window: { PushManager: class {}, Notification: { permission: "granted" }, localStorage: { getItem: (k: string) => depo.get(k) ?? null, setItem: (k: string, v: string) => void depo.set(k, v) } },
    navigator: { serviceWorker: Object.assign(new EventTarget(), { register: async () => kayit, ready: Promise.resolve(kayit) }), userAgent: "Mozilla/5.0 (Windows NT 10.0) Chrome/140" },
  });
  const g = globalThis as Record<string, unknown>;
  const eskiBildirim = g.Notification;
  g.Notification = { permission: "granted" };
  let gorulen: DeviceTopics | null = null;
  const s = sahne(function Konu() {
    gorulen = useDeviceTopics();
    return null;
  }, {});
  // Sunucunun kaydı: adres başına satır, yeni satır başlangıç değerleriyle
  const BASLANGIC: DeviceTopics = { karaoke: true, reminders: true, orders: false, checklists: false, approvals: true };
  const satirlar = new Map<string, DeviceTopics>();
  const giris = (kisi: number, rol: string) => {
    canli.eylem.savePushSubscription = async (i) => {
      const { endpoint } = i as { endpoint: string };
      if (!satirlar.has(endpoint)) satirlar.set(endpoint, BASLANGIC);
      return { ok: true, data: { ...satirlar.get(endpoint)!, kisi, rol } };
    };
  };
  // Karttaki dokunuş: yalnız değişen konu yazılır (device-alerts.tsx changeTopic)
  const secer = (degisen: Partial<DeviceTopics>) => {
    const endpoint = `https://push.example/${sira}`;
    satirlar.set(endpoint, { ...satirlar.get(endpoint)!, ...degisen });
    rememberTopics(degisen);
  };
  try {
    canliSifirla();
    canli.eylem.deletePushSubscription = async (e) => (satirlar.delete(e as string), { ok: true, data: null });
    canli.eylem.setPushTopics = async (e, t) => (satirlar.set(e as string, { ...satirlar.get(e as string)!, ...(t as Partial<DeviceTopics>) }), { ok: true, data: null });
    giris(7, "manager");
    assert.deepEqual(await subscribeDevice(anahtar, false), { ok: true, ...BASLANGIC });
    assert.deepEqual(cagrilar("setPushTopics"), [], "seçim yapmamış kişide geri yazılacak bir şey yok");
    const secim = { ...BASLANGIC, checklists: true, approvals: false };
    secer({ checklists: true });
    secer({ approvals: false });
    // Çıkış ve yeniden giriş: yeni adres, başlangıç değerli satır; seçim geri gelir
    await unsubscribeDevice();
    assert.deepEqual(await subscribeDevice(anahtar, false), { ok: true, ...secim });
    assert.deepEqual([satirlar.get("https://push.example/2"), gorulen], [secim, secim]);
    assert.deepEqual(cagrilar("setPushTopics"), [["https://push.example/2", { checklists: true, approvals: false }]], "yalnız farklı olan yazılır");
    // Olağan açılış: kayıt seçimle aynı, yeniden yazılmaz
    canli.kayit = [];
    await subscribeDevice(anahtar, false);
    assert.deepEqual(cagrilar("setPushTopics"), []);
    // Ortak tablette başkası: başlangıç değerleri
    await unsubscribeDevice();
    giris(8, "staff");
    assert.deepEqual(await subscribeDevice(anahtar, false), { ok: true, ...BASLANGIC });
    // Aynı kişi yönetici olunca: onay seçimi rolün, kontrol listesi kişinin
    await unsubscribeDevice();
    giris(7, "admin");
    assert.deepEqual(await subscribeDevice(anahtar, false), { ok: true, ...BASLANGIC, checklists: true });
    secer({ reminders: false });
    // Yeniden müdür olunca eski müdür kopyası, yöneticiyken yapılan seçimi ezmez
    await unsubscribeDevice();
    giris(7, "manager");
    assert.deepEqual(await subscribeDevice(anahtar, false), { ok: true, ...secim, reminders: false });
    // Bu sürümden önce yapılmış seçim (tarayıcıda izi yok, kayıtta var): ilk açılışta hatırlanır, ilk çıkışta kaybolmaz
    await unsubscribeDevice();
    giris(9, "admin");
    satirlar.set(`https://push.example/${sira + 1}`, { ...BASLANGIC, approvals: false, reminders: false });
    assert.deepEqual(await subscribeDevice(anahtar, false), { ok: true, ...BASLANGIC, approvals: false, reminders: false });
    await unsubscribeDevice();
    assert.deepEqual(await subscribeDevice(anahtar, false), { ok: true, ...BASLANGIC, approvals: false, reminders: false });
    // Geri yazılamazsa cihaz kayıtlı hâlini gösterir, seçim unutulmaz
    await unsubscribeDevice();
    giris(7, "manager");
    const calisan = canli.eylem.setPushTopics;
    canli.eylem.setPushTopics = async () => {
      throw new TypeError("Failed to fetch");
    };
    assert.deepEqual(await subscribeDevice(anahtar, false), { ok: true, ...BASLANGIC });
    canli.eylem.setPushTopics = calisan;
    assert.deepEqual(await subscribeDevice(anahtar, false), { ok: true, ...secim, reminders: false });
  } finally {
    s.kaldir();
    ortam.kaldir();
    g.Notification = eskiBildirim;
  }
});

test("cihaz kartı: kayıtlı seçimler gelmeden satırlara dokunulamaz; alınamazsa kart nedeni ve 'Yeniden dene'yi gösterir", async () => {
  const ortam = sahteOrtam({ navigator: { serviceWorker: new EventTarget(), userAgent: "Deneme" } });
  try {
    canliSifirla({ push: "granted", data: canliVeri({ push: { publicKey: "anahtar" } }) });
    const kayitli = { ...KONULAR, approvals: false };
    let yanit!: (r: unknown) => void;
    canli.eylem.subscribeDevice = () => new Promise((r) => (yanit = r));
    canli.eylem.currentEndpoint = async () => "https://push.example/abc";
    const kart = sahne(DeviceAlerts, { role: "manager", karaoke: true });
    await kart.bekle();
    const KONU = ["Karaoke bildirimleri", "Sipariş bildirimleri", "Onay bildirimleri", "Kontrol listesi bildirimleri", "Sabah hatırlatma özeti"];
    const satirlar = () => kart.bul((e) => turAdi(e) === "ToggleRow" && KONU.includes(String(e.props.label)));
    const uyari = () => kart.bul((e) => turAdi(e) === "Notice");
    const kapali = () => satirlar().map((e) => Boolean(e.props.disabled));
    assert.deepEqual(satirlar().map((e) => e.props.label), KONU);
    assert.deepEqual(kapali(), KONU.map(() => true), "yüklenirken");
    // Dokunuş yine de gelirse varsayılanlar kayda yazılmaz
    (satirlar()[4].props.onChange as (v: boolean) => void)(false);
    await kart.bekle();
    assert.deepEqual(cagrilar("setPushTopics"), []);
    assert.equal(uyari().length, 0, "yüklenirken hata yok");
    // Kayıt düştü: neden ekranda, satırlar kapalı
    yanit({ ok: false, error: "Tarayıcının bildirim servisine ulaşılamadı" });
    await kart.bekle();
    const [not] = uyari();
    assert.equal(not.props.title, "Bu cihazın bildirim seçimleri alınamadı");
    assert.equal(not.props.text, "Tarayıcının bildirim servisine ulaşılamadı");
    assert.deepEqual(kapali(), KONU.map(() => true), "alınamayınca");
    // Yeniden dene: seçimler gelir, satırlar açılır, dokunuş yalnız o konuyu değiştirir
    canli.eylem.subscribeDevice = async () => ({ ok: true, ...kayitli });
    ((not.props.action as { props: { onClick: () => void } }).props.onClick)();
    await kart.bekle();
    assert.equal(uyari().length, 0);
    assert.deepEqual(kapali(), KONU.map(() => false));
    assert.deepEqual(satirlar().map((e) => e.props.checked), [true, true, false, true, true]);
    (satirlar()[4].props.onChange as (v: boolean) => void)(false);
    await kart.bekle();
    // Yalnız dokunulan konu yazılır: önceden açılmış ikinci sekme öbür konuları eski hâline döndürmesin
    assert.deepEqual(cagrilar("setPushTopics"), [["https://push.example/abc", { reminders: false }]]);
    assert.deepEqual(cagrilar("rememberTopics"), [[{ reminders: false }]], "kişinin seçimi bu tarayıcıda hatırlanır");
    kart.kaldir();
  } finally {
    ortam.kaldir();
  }
});

test("cihaz kartı: kaydedilemeyen konu seçimi (ret ya da atılan eylem, E-51) cihaza yazılmaz, anahtar eski hâline döner", async () => {
  const ortam = sahteOrtam({ navigator: { serviceWorker: new EventTarget(), userAgent: "Deneme" } });
  try {
    canliSifirla({ push: "granted", data: canliVeri({ push: { publicKey: "anahtar" } }) });
    canli.eylem.subscribeDevice = async () => ({ ok: true, ...KONULAR });
    canli.eylem.currentEndpoint = async () => "https://push.example/abc";
    const kart = sahne(DeviceAlerts, { role: "staff", karaoke: true });
    await kart.bekle();
    const anahtar = () => kart.tek((e) => turAdi(e) === "ToggleRow" && e.props.label === "Karaoke bildirimleri", "Karaoke bildirimleri").props;
    assert.equal(anahtar().checked, true);
    // Sunucu reddetti: hata gösterilir, anahtar açık kalır, cihazın konuları değişmez
    canli.eylem.setPushTopics = async () => ({ ok: false, error: "Abonelik bulunamadı" });
    (anahtar().onChange as (v: boolean) => void)(false);
    assert.equal(anahtar().checked, false, "seçim hemen görünür");
    await kart.bekle();
    assert.equal(anahtar().checked, true, "kaydedilemedi: eski hâline döner");
    assert.deepEqual(cagrilar("toast.error"), [["Abonelik bulunamadı"]]);
    assert.deepEqual([cagrilar("noteDeviceTopics"), cagrilar("rememberTopics")], [[], []]);
    // Eylem atıldı (yayın sonrası eski sayfa, bağlantı koptu): bildirimi tryAction verir, anahtar yine geri döner
    canli.kayit = [];
    canli.eylem.setPushTopics = async () => {
      throw new TypeError("Failed to fetch");
    };
    (anahtar().onChange as (v: boolean) => void)(false);
    await kart.bekle();
    assert.equal(anahtar().checked, true);
    assert.deepEqual(cagrilar("noteDeviceTopics"), []);
    // Kaydedildi: cihaza yazılır (uyarı motoru ve bar ekranı bildirimin neyi getirdiğini bilir)
    canli.kayit = [];
    canli.eylem.setPushTopics = async () => ({ ok: true, data: {} });
    (anahtar().onChange as (v: boolean) => void)(false);
    await kart.bekle();
    assert.equal(anahtar().checked, false);
    assert.deepEqual(cagrilar("setPushTopics"), [["https://push.example/abc", { karaoke: false }]]);
    assert.deepEqual(cagrilar("noteDeviceTopics"), [[{ ...KONULAR, karaoke: false }]]);
    kart.kaldir();
  } finally {
    ortam.kaldir();
  }
});

test("cihaz kartı: hızlı iki dokunuşta anahtar ve cihazın konuları sunucunun kaydettiğini gösterir", async () => {
  const ortam = sahteOrtam({ navigator: { serviceWorker: new EventTarget(), userAgent: "Deneme" } });
  try {
    canliSifirla({ push: "granted", data: canliVeri({ push: { publicKey: "anahtar" } }) });
    const kayitli = { ...KONULAR, karaoke: false, reminders: true };
    canli.eylem.subscribeDevice = async () => ({ ok: true, ...kayitli });
    canli.eylem.currentEndpoint = async () => "https://push.example/abc";
    const kart = sahne(DeviceAlerts, { role: "staff", karaoke: true });
    await kart.bekle();
    const anahtar = (ad: string) => kart.tek((e) => turAdi(e) === "ToggleRow" && e.props.label === ad, ad).props;
    const dokun = (ad: string, v: boolean) => (anahtar(ad).onChange as (v: boolean) => void)(v);
    // Yanıtlar elle verilir: ikinci dokunuş birincinin yanıtından önce
    let yanitlar: ((r: unknown) => void)[] = [];
    canli.eylem.setPushTopics = () => new Promise((r) => void yanitlar.push(r));
    // İki ayrı anahtar: birincisi yazılamadı, ikincisi yazıldı. Yazılamayan konu cihazın konularına "açık" diye geçmez
    // (uyarı motoru bildirimi güvenilir sanıp yoklamayı 30 dakikaya indirirdi)
    dokun("Karaoke bildirimleri", true);
    dokun("Sabah hatırlatma özeti", false);
    yanitlar[0]({ ok: false, error: "Kaydedilemedi" });
    yanitlar[1]({ ok: true, data: {} });
    await kart.bekle();
    assert.deepEqual([anahtar("Karaoke bildirimleri").checked, anahtar("Sabah hatırlatma özeti").checked], [false, false]);
    assert.deepEqual(cagrilar("noteDeviceTopics"), [[{ ...kayitli, reminders: false }]]);
    // Aynı anahtar iki kez, ikisi de yazılamadı: sunucudaki değere döner, ilk dokunuşunkine değil
    yanitlar = [];
    dokun("Karaoke bildirimleri", true);
    dokun("Karaoke bildirimleri", false);
    for (const y of yanitlar) y({ ok: false, error: "Kaydedilemedi" });
    await kart.bekle();
    assert.equal(anahtar("Karaoke bildirimleri").checked, false);
    yanitlar = [];
    dokun("Sabah hatırlatma özeti", true);
    dokun("Sabah hatırlatma özeti", true);
    for (const y of yanitlar) y({ ok: false, error: "Kaydedilemedi" });
    await kart.bekle();
    assert.equal(anahtar("Sabah hatırlatma özeti").checked, false, "kayıtta kapalı");
    // Üç dokunuşta ilki yazılamadı, sonuncusu yazıldı: anahtar sonuncusunu gösterir
    yanitlar = [];
    for (const v of [true, false, true]) dokun("Karaoke bildirimleri", v);
    yanitlar[0]({ ok: false, error: "Kaydedilemedi" });
    await kart.bekle();
    for (const y of yanitlar.slice(1)) y({ ok: true, data: {} });
    await kart.bekle();
    assert.equal(anahtar("Karaoke bildirimleri").checked, true);
    kart.kaldir();
  } finally {
    ortam.kaldir();
  }
});

test("cihaz kartı: 'Onay bildirimleri' yönetici ve müdürde, 'Kontrol listesi bildirimleri' herkeste ve kapalı başlar; açınca kaydedilir, öbür seçimler korunur", async () => {
  const ortam = sahteOrtam({ navigator: { serviceWorker: new EventTarget(), userAgent: "Deneme" } });
  try {
    for (const [role, onay] of [["admin", true], ["manager", true], ["staff", false]] as const) {
      canliSifirla({ push: "granted", data: canliVeri({ push: { publicKey: "anahtar" } }) });
      // Müdürün cihazında yöneticiyken kapatılmış onay seçimi: anahtarda kapalı görünür, buradan açılır
      const kayitli = { ...KONULAR, checklists: false, approvals: role !== "manager" };
      canli.eylem.subscribeDevice = async () => ({ ok: true, ...kayitli });
      canli.eylem.currentEndpoint = async () => "https://push.example/abc";
      const kart = sahne(DeviceAlerts, { role });
      await kart.bekle();
      const satirlar = () => kart.bul((e) => turAdi(e) === "ToggleRow");
      const satir = (ad: string) => satirlar().find((e) => e.props.label === ad)?.props;
      assert.equal(satir("Onay bildirimleri") !== undefined, onay, role);
      if (onay) assert.equal(satir("Onay bildirimleri")!.checked, role !== "manager", role);
      const liste = satir("Kontrol listesi bildirimleri");
      assert.ok(liste, `${role}: kontrol listesi anahtarı`);
      assert.equal(liste.checked, false, `${role}: kapalı başlar`);
      assert.match(String(liste.description), /10:00, 14:00, 18:00 ve 22:00/);
      (liste.onChange as (v: boolean) => void)(true);
      await kart.bekle();
      assert.equal(satir("Kontrol listesi bildirimleri")!.checked, true, role);
      assert.deepEqual(cagrilar("setPushTopics"), [["https://push.example/abc", { checklists: true }]], role);
      assert.deepEqual(cagrilar("noteDeviceTopics"), [[{ ...kayitli, checklists: true }]], role);
      kart.kaldir();
    }
  } finally {
    ortam.kaldir();
  }
});

test("kontrol listesi bildirimi sekme öndeyken panelde söylenir ve açık listeyi yeniler; zil çalmaz, onay bildiriminin yerine geçmez", () => {
  assert.equal(refreshesScreen("/panel/kontrol", "checklists"), true);
  assert.equal(refreshesScreen("/panel/kontrol/12", "checklists"), true);
  assert.equal(refreshesScreen("/panel/bugun", "checklists"), true);
  for (const [yol, tur] of [["/panel/onaylar", "checklists"], ["/panel/vardiya", "checklists"], ["/panel/kasa", "checklists"], ["/panel/kontrol", "approvals"], ["/panel/kontrol", "shifts"]] as const) assert.equal(refreshesScreen(yol, tur), false, `${yol} ${tur}`);
  yoklamada({ push: "granted", publicKey: "anahtar", topics: KONULAR }, () => {
    const sw = globalThis.navigator.serviceWorker as unknown as EventTarget;
    const gelir = (data: Record<string, unknown>) => sw.dispatchEvent(Object.assign(new Event("message"), { data: { type: "laf:push", ...data }, ports: [] }));
    gelir({ kind: "checklists", title: "Açılış listesi gecikti", body: "Son saat 09:30 geçti", url: "/panel/kontrol?sube=tuzla" });
    const [[baslik, o]] = cagrilar("toast.info") as [string, { id: string; description: string; action?: { onClick: () => void } }][];
    assert.deepEqual([baslik, o.id, o.description], ["Açılış listesi gecikti", "kontrol-/panel/kontrol?sube=tuzla", "Son saat 09:30 geçti"]);
    o.action!.onClick();
    assert.deepEqual(cagrilar("router.push"), [["/panel/kontrol?sube=tuzla"]]);
    assert.deepEqual(cagrilar("play"), [], "zil çalmaz");
  });
  // Kontrol listeleri açıkken: seçili şubenin uyarısında gidilecek yer yok, başka şubenin (ya da birden çok şubenin) uyarısında var
  for (const [sube, url, gor] of [["tuzla", "/panel/kontrol?sube=tuzla", false], ["tuzla", "/panel/kontrol?sube=marina", true], ["tuzla", "/panel/kontrol?sube=hepsi", true], ["hepsi", "/panel/kontrol?sube=hepsi", false], ["hepsi", "/panel/kontrol?sube=tuzla", true], ["tuzla", "/panel/kontrol", false]] as const) {
    yoklamada({ push: "granted", publicKey: "anahtar", topics: KONULAR, yol: "/panel/kontrol", sube }, () => {
      const sw = globalThis.navigator.serviceWorker as unknown as EventTarget;
      sw.dispatchEvent(Object.assign(new Event("message"), { data: { type: "laf:push", kind: "checklists", title: "Açılış listesi gecikti", url }, ports: [] }));
      const [[, o]] = cagrilar("toast.info") as [string, { action?: unknown }][];
      assert.equal(Boolean(o.action), gor, `${sube} seçiliyken ${url}`);
    });
  }
});

test("yedek kontrol: bildirim kapalıyken ekran kullanılıyorsa ya da yakında bir şey varsa dakikada bir, boşta 10 dk", () => {
  assert.equal(livePollMs(base), 60_000);
  assert.equal(livePollMs({ ...base, sinceActiveMs: 9 * 60_000 }), 60_000);
  assert.equal(livePollMs({ ...base, sinceActiveMs: 10 * 60_000 }), 10 * 60_000);
  assert.equal(livePollMs({ ...base, sinceActiveMs: 60 * 60_000, soon: true }), 60_000, "bir saat içinde oturum ya da hatırlatıcı");
  const now = 1_000_000_000;
  assert.equal(livePollDue({ ...base, sinceActiveMs: 11 * 60_000 }, now - 9 * 60_000, now), false);
  assert.equal(livePollDue({ ...base, sinceActiveMs: 11 * 60_000 }, now - 10 * 60_000, now), true);
  assert.equal(livePollDue({ ...base, visible: false }, 0, now), false);
});

test("yedek kontrol: son karaoke çekmesi başarısızken bildirim açık ya da ekran boşta olsa da dakikada bir", () => {
  // Çekme düşünce yeni rezervasyonun bildirimi gitmez; site yalnız canlı uç sorulunca yeniden denenir (iki dakikada bir)
  const failing = { ...base, failing: true };
  assert.equal(livePollMs({ ...failing, pushOn: true }), 60_000, "bildirim açık: 30 dakika beklenmez");
  assert.equal(livePollMs({ ...failing, sinceActiveMs: 60 * 60_000 }), 60_000, "ekran boşta: 10 dakika beklenmez");
  assert.equal(livePollMs({ ...failing, pushOn: true, sinceActiveMs: 60 * 60_000 }), 60_000);
  assert.ok(LIVE_POLL.activeMs < CATCH_UP.errorRetryMs, "sitenin yeniden denenme aralığından sık sorulur: deneme kaçmaz");
  assert.equal(livePollMs({ ...failing, visible: false, pushOn: true }), null, "kimse bakmıyorsa yine sorulmaz");
  assert.equal(livePollMs({ ...failing, ringing: true }), 15_000);
  const now = 1_000_000_000;
  assert.equal(livePollDue({ ...failing, pushOn: true }, now - 60_000, now), true);
  assert.equal(livePollDue({ ...base, pushOn: true }, now - 60_000, now), false);
  // Uyarı motoru durumu canlı yanıttan alır (bar ekranındaki sarı satırla aynı alan): bildirim açık cihaz da dakikada bir
  const bildirimli: Yoklama = { push: "granted", publicKey: "anahtar", topics: KONULAR };
  yoklamada({ ...bildirimli, error: "laffogato.net yanıt vermedi" }, (y) => assert.equal(y.sorduMu(60_000), true));
  yoklamada(bildirimli, (y) => {
    assert.equal(y.sorduMu(60_000), false, "çekme sağlam: bildirim gelir, 30 dakika");
    assert.equal(y.sorduMu(30 * 60_000), true);
  });
});

test("ödeme beklenirken yalnız bar ekranının çekmesi sıklaşır (3 dk, en çok 30 dk); kabuğun yedek kontrolü değişmez", async () => {
  // Senkron planı P2: sitede ödemesi beklenen sipariş varken bar ekranı yoğun sayılır (src/lib/site-orders/follow.ts)
  const now = 1_000_000_000_000;
  const until = awaitingUntil({ awaitingPayment: 1, awaitingSince: new Date(now).toISOString() });
  assert.equal(boardBusy({ open: 0, awaitingUntil: until }, now + 29 * 60_000), true);
  assert.equal(boardBusy({ open: 0, awaitingUntil: until }, now + 30 * 60_000), false, "takip 30 dakikada biter");
  assert.equal(boardBusy({ open: 0, awaitingUntil: null }, now), false, "ödeme beklenmeyen sakin saatte saatlik çekme kalır");
  // Kabuğun yedek kontrolü ve uyarı motoru ödeme takibine bakmaz (veritabanı uyusun): sıklaşan yalnız bar ekranının
  // görünürken yaptığı çekme, o da her seferinde 304'lü canlı veri ister
  assert.doesNotMatch(read("src/lib/live-poll.ts"), /awaiting/);
  assert.doesNotMatch(read("src/components/panel/live/alert-center.tsx"), /awaiting/);
  // Bar ekranı ödeme beklenirken siteyi üç dakikada bir çektirir (son çekme 2,5 dakikadan eskiyse), yalnız görünürken
  const b = barEkrani({ orders: { awaitingUntil: new Date(T0 + 20 * 60_000).toISOString() } });
  try {
    await b.s.bekle();
    assert.deepEqual(b.cekmeler.map((c) => c.govde), [{ maxAgeMs: 60_000 }], "açılışta: son çekme bir dakikadan eskiyse");
    const [cekme] = b.z.acik(3 * 60_000);
    assert.ok(cekme, "yoğun ekran: üç dakikada bir");
    b.ortam.document.visibilityState = "hidden";
    b.z.isle(cekme);
    b.ortam.document.visibilityState = "visible";
    b.z.isle(cekme);
    await b.s.bekle();
    assert.deepEqual(b.cekmeler.map((c) => c.govde), [{ maxAgeMs: 60_000 }, { maxAgeMs: 150_000 }], "arka plandaki sekme siteyi çektirmez");
    assert.equal(b.cekmeler[0].url, "/api/siparisler");
  } finally {
    await b.kapat();
  }
  // Canlı uç: 304 kararı (sürüm ETag'te) bitişi okumadan önce
  const live = read("src/app/api/canli/route.ts");
  assert.ok(live.indexOf("status: 304") < live.indexOf("awaitingUntil(ordersState)"));
});

test("uyarı motoru: zamanlayıcı yalnız vaktin gelip gelmediğine bakar; görünürlük ve son soruluş kurala verilir", () => {
  yoklamada({}, (y) => {
    // Eski sabit aralıklı kontrol yok: canlı veriyi yalnız beş saniyelik tık ister (öteki aralık uyarı planını yeniler)
    const araliklar = y.z.acik().filter((z) => z.tekrar && z.ms !== LIVE_POLL.tickMs);
    for (const a of araliklar) y.z.isle(a);
    assert.equal(cagrilar("refreshLive").length, 0);
    assert.equal(y.sorduMu(55_000), false);
    assert.equal(y.sorduMu(60_000), true, "ekran kullanılıyor, bildirim yok: dakikada bir");
    // Son başarılı yanıt (bildirim, sekmeye dönüş, eylem) da soruluş sayılır: dakika ondan başlar
    canli.checkedAt = T0 + 100_000;
    assert.equal(y.sorduMu(120_000), false);
    assert.equal(y.sorduMu(160_000), true);
    // Görünürlük her tıkta yeniden okunur: arka plandaki zil cihazı 10 dakikada bir
    y.ortam.document.visibilityState = "hidden";
    assert.equal(y.sorduMu(220_000), false);
    y.ortam.document.visibilityState = "visible";
    assert.equal(y.sorduMu(225_000), true);
    // Ekran boşta (10 dakikadır dokunulmadı): 10 dakikada bir; dokununca yeniden dakikada bir
    assert.equal(y.sorduMu(16 * 60_000), true, "boşta: son sorudan 10 dakika sonra");
    assert.equal(y.sorduMu(17 * 60_000), false);
    y.ortam.document.dispatchEvent(new Event("pointerdown"));
    assert.equal(y.sorduMu(17 * 60_000 + 5_000), true);
  });
});

test("süreli önbellek: süresi içinde aynı değer, sonra yok; temizlenebilir", () => {
  const c = createTtlCache<number>(5 * 60_000);
  assert.equal(c.get(0), null);
  c.set(42, 1000);
  assert.equal(c.get(1000 + 5 * 60_000 - 1), 42);
  assert.equal(c.get(1000 + 5 * 60_000), null);
  c.set(7, 2000);
  c.clear();
  assert.equal(c.get(2001), null);
});

test("sağlık ucu: yanıt veren veritabanı 5, işlerin durumu 10 dakika önbellekte; düşük veritabanı her seferinde denenir", async () => {
  // Uç sahte veritabanı ve işlerle çağrılır; saat (Date) elle ilerler: ilk sorgu 1,5 sn (bağlantı ve uyanma), ikincisi 30 ms
  const kok = join(__dirname, "..", "src");
  const koy = (yol: string, exports: unknown) => {
    require.cache[yol] = { id: yol, filename: yol, loaded: true, exports } as unknown as NodeJS.Module;
  };
  const isler = join(kok, "server", "jobs", "alerts.ts");
  assert.equal(require.cache[isler], undefined, "başka test işlerin modülünü yüklememiş");
  let sorgu = 0;
  let dusuk = false;
  koy(join(kok, "server", "db", "index.ts"), {
    getDb: () => ({
      execute: async () => {
        sorgu++;
        if (dusuk) throw new Error("bağlantı kurulamadı");
        mock.timers.tick(sorgu % 2 ? 1500 : 30);
      },
    }),
  });
  koy(require.resolve("next/server"), { ...(require("next/server") as object), connection: async () => {} });
  mock.timers.enable({ apis: ["Date"], now: T0 });
  try {
    const { GET } = await import("../src/app/api/health/route");
    const iste = async (q = "") => {
      const r = await GET({ nextUrl: new URL(`https://ladmin.laffogato.net/api/health${q}`) } as Parameters<typeof GET>[0]);
      return { status: r.status, body: (await r.json()) as Record<string, unknown> };
    };
    assert.deepEqual(await iste(), { status: 200, body: { ok: true, db: "up", yer: "eski", ms: 30, ilkMs: 1500 } }, "ms ısınmış sorgu, ilkMs bağlantı ve uyanma dahil");
    assert.equal(sorgu, 2);
    assert.equal(require.cache[isler], undefined, "düz yoklama işlerin modülünü yüklemez");
    // Önbellekten: veritabanı sorulmaz, ölçümün yaşı söylenir
    mock.timers.tick(2 * 60_000);
    assert.deepEqual(await iste(), { status: 200, body: { ok: true, db: "up", yer: "eski", ms: 30, ilkMs: 1500, cached: true, yasSn: 120 } });
    mock.timers.tick(3 * 60_000 - 1);
    assert.equal((await iste()).body.cached, true, "5 dakikaya bir milisaniye kala önbellekte");
    assert.equal(sorgu, 2);
    mock.timers.tick(1);
    assert.equal((await iste()).body.cached, undefined, "5 dakika doldu: yeniden sorulur");
    assert.equal(sorgu, 4);
    // ?isler=1: işlerin durumu 10 dakika önbellekte (veritabanının önbelleğine bakmaz)
    let yukleme = 0;
    koy(isler, {
      loadJobsOverview: async () => {
        yukleme++;
        return { cronSecret: true, alerts: [], health: { gunluk: { state: "ok" }, parasut: { state: "ok" } } };
      },
    });
    const islerYaniti = { ok: true, db: "up", yer: "eski", ms: 30, isler: { cronSecret: true, gunluk: "ok", parasut: "ok" } };
    assert.deepEqual(await iste("?isler=1"), { status: 200, body: islerYaniti });
    assert.equal(sorgu, 6);
    mock.timers.tick(10 * 60_000 - 1);
    assert.deepEqual(await iste("?isler=1"), { status: 200, body: { ...islerYaniti, cached: true } });
    assert.deepEqual([sorgu, yukleme], [6, 1], "önbellekten: veritabanı ve işler sorulmaz");
    mock.timers.tick(1);
    assert.equal((await iste("?isler=1")).body.cached, undefined);
    assert.deepEqual([sorgu, yukleme], [8, 2]);
    // Veritabanı düştü: 503, önbellek silinir; sonraki her yoklama yeniden dener
    mock.timers.tick(10 * 60_000);
    await iste(); // önbelleği doldurur
    dusuk = true;
    assert.deepEqual(await iste("?isler=1"), { status: 503, body: { ok: false, db: "down", yer: "eski", neden: "baska" } });
    const once = sorgu;
    assert.deepEqual(await iste(), { status: 503, body: { ok: false, db: "down", yer: "eski", neden: "baska" } }, "düşükken önbellekteki 'up' verilmez");
    assert.deepEqual(await iste(), { status: 503, body: { ok: false, db: "down", yer: "eski", neden: "baska" } });
    assert.equal(sorgu, once + 2, "her yoklama veritabanını dener");
    // Hangi veritabanı: yalnız "eski" ya da "yeni", adresin hiçbir parçası yok
    dusuk = false;
    process.env.PANEL_DATABASE_URL = "postgres://panel:uydurma-parola@veri.deneme.test/panel";
    const yeni = await iste();
    assert.equal(yeni.body.yer, "yeni");
    assert.doesNotMatch(JSON.stringify(yeni.body), /uydurma|deneme|panel/);
  } finally {
    delete process.env.PANEL_DATABASE_URL;
    mock.timers.reset();
  }
  // Belgeler sık yoklamayı önermez
  const doc = read("docs/BILDIRIMLER.md");
  assert.match(doc, /\*\*6 saatte bir\*\*/);
  assert.doesNotMatch(doc, /1 saatte bir, e-posta uyarısı/);
});

test("hata ekranı: Tekrar dene sayfayı yeniden ister (retry); bar ekranında 10 sn sonra kendiliğinden, 5 dk'da en çok 3", async () => {
  assert.equal(autoRetryPath("/panel/karaoke"), true);
  assert.equal(autoRetryPath("/panel/karaoke/doluluk"), false, "biri bakıyordur");
  assert.equal(autoRetryPath("/panel/kasa"), false);
  const h: number[] = [];
  assert.equal(takeAutoRetry(h, 0), true);
  assert.equal(takeAutoRetry(h, 10_000), true);
  assert.equal(takeAutoRetry(h, 20_000), true);
  assert.equal(takeAutoRetry(h, 30_000), false, "döngüye girmez");
  assert.equal(takeAutoRetry(h, AUTO_RETRY.windowMs + 1), true, "pencere geçince yeniden");
  assert.equal(AUTO_RETRY.delayMs, 10_000);

  // "Tekrar dene" retry'ı çağırır (reset aynı hatalı çıktıyı yeniden çizerdi); bar ekranında 10 sn sonra kendiliğinden
  const z = zamanla();
  const ortam = sahteOrtam({ window: { ...z.alanlar } });
  try {
    const cagri: string[] = [];
    const retry = () => void cagri.push("retry");
    const reset = () => void cagri.push("reset");
    const hata = Object.assign(new Error("geçici"), { digest: "2871234567" });
    const elle = sahne(ErrorView, { error: hata, retry, reset } as Parameters<typeof ErrorView>[0]);
    assert.equal(z.acik().length, 0, "gözetimli ekranda kendiliğinden denemez");
    (elle.tek((e) => turAdi(e) === "Button", "Tekrar dene").props.onClick as () => void)();
    assert.deepEqual(cagri, ["retry"]);
    assert.match(yazi(elle.agac), /Kod P-900 · kayıt 2871234567/);
    elle.kaldir();
    const bar = sahne(ErrorView, { error: hata, retry, auto: true });
    const [goster, dene] = z.acik();
    assert.equal(dene.ms, AUTO_RETRY.delayMs);
    z.isle(goster);
    assert.match(yazi(bar.agac), /10 saniye sonra kendiliğinden/);
    z.isle(dene);
    assert.deepEqual(cagri, ["retry", "retry"]);
    bar.kaldir();
  } finally {
    ortam.kaldir();
  }
  // Üç sınır da ErrorView'a Next'in retry'ını verir; panel ve uygulama sınırı bar ekranında kendiliğinden de dener
  const css: string[] = [];
  const eskiCss = require.extensions[".css"];
  require.extensions[".css"] = (m) => void css.push(m.id);
  try {
    const sinirlar = {
      "src/app/panel/error.tsx": (await import("../src/app/panel/error")).default,
      "src/app/error.tsx": (await import("../src/app/error")).default,
      "src/app/global-error.tsx": (await import("../src/app/global-error")).default,
    };
    const retry = () => {};
    const hata = new Error("geçici");
    for (const [f, Sinir] of Object.entries(sinirlar)) {
      for (const [yol, auto] of [["/panel/karaoke", true], ["/panel/kasa", false]] as const) {
        canli.pathname = yol;
        const s = sahne(Sinir as (p: { error: unknown; retry: () => void }) => ReactNode, { error: hata, retry });
        const gorunum = s.tek((e) => e.type === ErrorView, f).props;
        assert.equal(gorunum.error, hata, f);
        assert.equal(gorunum.retry, retry, f);
        assert.equal(Boolean(gorunum.auto), f === "src/app/global-error.tsx" ? false : auto, `${f} ${yol}`);
        assert.ok(!("reset" in gorunum), f);
        s.kaldir();
      }
    }
    // Kök düzenin yerine geçen sınır kendi belgesini ve stillerini taşır
    assert.deepEqual(css.map((p) => p.slice(p.lastIndexOf("/src/") + 1)), ["src/app/globals.css"]);
    const kok = sahne(sinirlar["src/app/global-error.tsx"], { error: hata, retry });
    const html = kok.agac as ReactElement<Record<string, unknown>>;
    assert.equal(html.type, "html");
    assert.equal(html.props.lang, "tr");
    kok.kaldir();
  } finally {
    require.extensions[".css"] = eskiCss;
    canli.pathname = "/panel";
  }
  // Sınır dosyaları istemci bileşeni (Next: hata sınırı "use client" ister; derlemede denetlenir, burada kaynakta kalır)
  for (const f of ["src/app/panel/error.tsx", "src/app/error.tsx", "src/app/global-error.tsx"]) assert.match(read(f), /^"use client";/, f);
});
