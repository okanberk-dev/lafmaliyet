// Panel veritabanına ulaşamayınca sahibe giden haber (docs/BILDIRIMLER.md › Veritabanı kapanınca haber). Alıcılar veritabanında olduğu için adres
// ortamdan (KESINTI_EPOSTA) okunur; günde en çok bir e-posta gider, kısa kopmada hiç gitmez. Ağ, saat ve veritabanı sahtedir.
// Çalıştırma: npx tsx --test tests/kesinti-haberi.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { before, beforeEach, test } from "node:test";

import { KAPALI_SINIFLARI, type KapaliSinifi } from "../src/lib/veritabani-kapali";

type Modul = typeof import("../src/server/notify/kesinti-haberi");
let m: Modul;
type Io = NonNullable<Parameters<Modul["kesintiHaberi"]>[1]>;
type Ileti = Parameters<Io["gonder"]>[0];

const giden: Ileti[] = [];
let beklenen: number[] = [];
let sinif: KapaliSinifi | null = "kota";
let yanit: Awaited<ReturnType<Io["gonder"]>> = { ok: true, id: "1" };
let simdi = new Date("2026-12-27T10:45:00+03:00");
const io: Io = {
  bekle: async (ms) => void beklenen.push(ms),
  sinif: async () => sinif,
  gonder: async (ileti) => (giden.push(ileti), yanit),
  simdi: () => simdi,
};

before(async () => {
  const require = createRequire(import.meta.url);
  const p = require.resolve("server-only");
  require.cache[p] = { id: p, filename: p, loaded: true, exports: {} } as unknown as NodeJS.Module;
  m = await import("../src/server/notify/kesinti-haberi");
});

beforeEach(() => {
  giden.length = 0;
  beklenen = [];
  sinif = "kota";
  yanit = { ok: true, id: "1" };
  simdi = new Date("2026-12-27T10:45:00+03:00");
  process.env.KESINTI_EPOSTA = " sahip@ornek.test ";
  process.env.APP_URL = "https://panel.ornek.test";
  delete process.env.EMAIL_FROM;
  m.kesintiHaberiniSifirla();
});

test("kapalı veritabanı: ayardaki adrese nedeni, kodu ve ne yapılacağı yazılı tek e-posta gider", async () => {
  assert.equal(await m.kesintiHaberi({}, io), "gitti");
  assert.equal(giden.length, 1);
  const [e] = giden;
  assert.deepEqual(e.to, ["sahip@ornek.test"]);
  assert.equal(e.subject, "Panel veritabanına ulaşamıyor: aylık kullanım hakkı doldu (P-101)");
  assert.equal(e.idempotencyKey, "panel-kesinti-2026-12-27");
  for (const govde of [e.html, e.text]) {
    assert.match(govde, /Kasalar satışı sürdürüyor/);
    assert.match(govde, /planını yükseltin/);
    assert.match(govde, /https:\/\/panel\.ornek\.test\/api\/health/);
  }
});

test("günde en çok bir: aynı gün yeniden sorulmaz, ertesi gün sürüyorsa bir kez daha", async () => {
  await m.kesintiHaberi({}, io);
  beklenen = [];
  assert.equal(await m.kesintiHaberi({}, io), "bugun-gitti");
  assert.deepEqual([giden.length, beklenen.length], [1, 0], "veritabanına da yeniden bakılmaz");
  simdi = new Date("2026-12-28T00:05:00+03:00");
  assert.equal(await m.kesintiHaberi({}, io), "gitti");
  assert.deepEqual(giden.map((e) => e.idempotencyKey), ["panel-kesinti-2026-12-27", "panel-kesinti-2026-12-28"]);
});

test("kısa kopma haber değildir: bekleyip yeniden bakar, veritabanı açıldıysa göndermez", async () => {
  sinif = null;
  assert.equal(await m.kesintiHaberi({}, io), "acildi");
  assert.deepEqual([giden.length, beklenen], [0, [m.YENIDEN_BAKMA_MS]]);
  // Sonra gerçekten kapanırsa aynı gün gider
  sinif = "adres";
  assert.equal(await m.kesintiHaberi({ bekleMs: 5 }, io), "gitti");
  assert.deepEqual(beklenen, [m.YENIDEN_BAKMA_MS, 5]);
  assert.match(giden[0].subject, /\(P-104\)$/);
});

test("aynı anda soran iki kasa tek e-posta gönderir", async () => {
  const r = await Promise.all([m.kesintiHaberi({}, io), m.kesintiHaberi({}, io)]);
  assert.deepEqual(r.sort(), ["gitti", "suruyor"]);
  assert.equal(giden.length, 1);
});

test("gitmeyen ve gidip gitmediği belli olmayan e-posta sonraki soruda aynı anahtarla yeniden denenir", async () => {
  yanit = { ok: false, error: "anahtar geçersiz" };
  assert.equal(await m.kesintiHaberi({}, io), "gitmedi");
  // Ağ da kapalıysa sonuç belirsizdir: gitmiş sayılırsa o gün hiç haber çıkmazdı
  yanit = { ok: false, error: "getaddrinfo ENOTFOUND", uncertain: true };
  assert.equal(await m.kesintiHaberi({}, io), "gitmedi");
  yanit = { ok: true, id: "1" };
  assert.equal(await m.kesintiHaberi({}, io), "gitti");
  assert.equal(await m.kesintiHaberi({}, io), "bugun-gitti");
  assert.equal(giden.length, 3);
  assert.equal(new Set(giden.map((g) => g.idempotencyKey)).size, 1, "ikinci e-posta anahtardan ötürü çıkmaz");
});

test("önceki deneme sessizce gitmiş, nedeni sonra değişmiş: sağlayıcı anahtarı geri çevirir, o gün yeniden sorulmaz", async () => {
  yanit = { ok: false, error: "anahtar başka içerikle kullanıldı", uncertain: true, anahtarKullanildi: true };
  assert.equal(await m.kesintiHaberi({}, io), "gitti");
  assert.equal(await m.kesintiHaberi({}, io), "bugun-gitti");
  assert.equal(giden.length, 1);
});

test("nedeni kendi bağlantısıyla sorar: paylaşılan havuz bekliyor olsa da kapalı adres hemen anlaşılır", async () => {
  const basla = Date.now();
  assert.equal(await m.kendiBaglantisiylaSor("postgres://u:p@127.0.0.1:1/yok"), "adres");
  assert.ok(Date.now() - basla < m.BAKMA_SINIRI_MS / 2, `${Date.now() - basla} ms`);
});

test("bağlantıyı alıp yanıt vermeyen veritabanı sınırda \"yanıt yok\" sayılır; açıksa null, kapalıysa nedeni", async () => {
  const kapali = () => Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" });
  assert.equal(await m.simdikiSinif(() => new Promise(() => {}), 20), "yanit_yok");
  assert.equal(await m.simdikiSinif(async () => [1], 20), null);
  assert.equal(await m.simdikiSinif(() => Promise.reject(kapali()), 20), "adres");
  assert.equal(
    await m.simdikiSinif(() => {
      throw kapali();
    }, 20),
    "adres",
    "eşzamanlı atan",
  );
});

test("adres yoksa ya da adres değilse hiçbir şey sorulmaz ve gönderilmez", async () => {
  for (const v of [undefined, "", "  ", "adres-degil", "a@b"]) {
    if (v === undefined) delete process.env.KESINTI_EPOSTA;
    else process.env.KESINTI_EPOSTA = v;
    assert.equal(await m.kesintiHaberi({}, io), "adres-yok", String(v));
  }
  assert.deepEqual([giden.length, beklenen.length], [0, 0]);
});

test("beklenmeyen hata çağırana fırlamaz (yanıttan sonra çalışır), sonraki soru yeniden dener", async () => {
  const bozuk: Io = { ...io, gonder: async () => { throw new Error("ağ yok"); } };
  assert.equal(await m.kesintiHaberi({}, bozuk), "gitmedi");
  assert.equal(await m.kesintiHaberi({}, io), "gitti");
});

test("her nedenin kodu ve ne yapılacağı var; metinde adres, parola ya da sunucu adı istenmez", () => {
  const konular = KAPALI_SINIFLARI.map((x) => m.kesintiEpostasi(x));
  assert.equal(new Set(konular.map((k) => k.subject)).size, KAPALI_SINIFLARI.length);
  for (const k of konular) {
    assert.match(k.subject, /\(P-10[1-8]\)$/);
    assert.match(k.text, /Ne yapılır: \S/);
    assert.doesNotMatch(k.text + k.html, /undefined|\[object/);
  }
});
