// Veritabanı işinin isteğin ömrüne eklenmesi (src/server/db/canli-tut.ts): sorgu başladığı anda isteğin waitUntil'ine
// verilir (önce Vercel'in bağlamı, yoksa Next'inki), kayıt sorgu sonuçlanıp boştaki bağlantının kapanışı geçene kadar
// sürer, işlevin son anına 1 sn kala biter; bağlam yoksa hiçbir şey yapılmaz. Veritabanı istemez; gerçek postgres.js'le
// boştaki bağlantıların kapandığı: veritabani-baglanti-db.test.ts › "işlevin ömrü".
// Çalıştırma: npx tsx --test tests/veritabani-canli-tut.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";

import { BOSTA_KAPANIS_MS, bekleyecek, canliTut } from "../src/server/db/canli-tut";

const read = (f: string) => readFileSync(join(process.cwd(), f), "utf8");

const VERCEL = Symbol.for("@vercel/request-context");
const NEXT = Symbol.for("@next/request-context");
const g = globalThis as unknown as Record<symbol, unknown>;

afterEach(() => {
  delete g[VERCEL];
  delete g[NEXT];
});

/** Söz `ms` içinde sonuçlandı mı ("bitti") yoksa hâlâ bekliyor mu */
async function durum(p: Promise<unknown>, ms: number): Promise<"bitti" | "bekliyor"> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([p.then(() => "bitti" as const), new Promise<"bekliyor">((resolve) => (timer = setTimeout(() => resolve("bekliyor"), ms)))]);
  } finally {
    clearTimeout(timer);
  }
}

/** Sahte istek bağlamı: waitUntil'e verilenleri ve çağrıldığı `this`'i toplar */
function sahteBaglam(deadline?: unknown) {
  const kayitlar: { bu: unknown; p: unknown }[] = [];
  const ctx = {
    deadline,
    waitUntil(p: Promise<unknown>) {
      kayitlar.push({ bu: this, p });
    },
  };
  return { ctx, kayitlar, soz: (i: number) => kayitlar[i].p as Promise<unknown> };
}

/** Elle sonuçlanan sorgu */
function sorgu() {
  let coz!: () => void;
  const p = new Promise<void>((resolve) => (coz = resolve));
  return { p, coz };
}

test("bağlam yoksa, get() fırlatırsa ya da bağlamda waitUntil yoksa kayıt yok: false, hata yok", () => {
  assert.equal(canliTut(Promise.resolve()), false);
  g[VERCEL] = {
    get: () => {
      throw new Error("bağlam dışı");
    },
  };
  assert.equal(canliTut(Promise.resolve()), false);
  g[VERCEL] = { get: () => ({ deadline: Date.now() + 5_000 }) };
  g[NEXT] = { get: () => undefined };
  assert.equal(canliTut(Promise.resolve()), false);
  g[NEXT] = {};
  assert.equal(canliTut(Promise.resolve()), false);
});

test("Vercel'in bağlamı: waitUntil bağlamın yöntemi olarak bir kez, eşzamanlı çağrılır; sorgu bekledikçe kayıt sürer; bilgi satırı bir kez", async () => {
  // Son an yakın: kayıt sorgu bekledikçe son ana 1 sn kalana kadar sürer, test kısa kalır
  const b = sahteBaglam(Date.now() + 1_500);
  g[VERCEL] = { get: () => b.ctx };
  const bilgiler: string[] = [];
  const asil = console.info;
  console.info = (...a: unknown[]) => void bilgiler.push(a.map(String).join(" "));
  const q = sorgu();
  try {
    assert.equal(canliTut(q.p), true);
    assert.equal(b.kayitlar.length, 1, "eşzamanlı, bir kez");
    assert.equal(b.kayitlar[0].bu, b.ctx, "this bağlamın kendisi");
    assert.ok(b.kayitlar[0].p instanceof Promise);
    assert.equal(canliTut(Promise.resolve()), true);
    assert.equal(b.kayitlar.length, 2);
  } finally {
    console.info = asil;
  }
  assert.equal(bilgiler.filter((l) => /^\[db\] sorgular işlevin ömrüne ekleniyor \(vercel, son an biliniyor\)$/.test(l)).length, 1, bilgiler.join("\n"));
  assert.equal(bilgiler.length, 1, "ikinci kayıtta satır yok");
  assert.equal(await durum(b.soz(0), 50), "bekliyor", "sorgu bekliyor: kayıt sürüyor");
  q.coz();
  await Promise.all([b.soz(0), b.soz(1)]);
});

test("son an: sorgu sonuçlanınca kayıt 5,5 sn değil, işlevin son anına 1 sn kala biter", async () => {
  const b = sahteBaglam(Date.now() + 1_300);
  g[VERCEL] = { get: () => b.ctx };
  const q = sorgu();
  assert.equal(canliTut(q.p), true);
  const t0 = performance.now();
  q.coz();
  await b.soz(0);
  const ms = performance.now() - t0;
  assert.ok(ms >= 80 && ms <= 2_500, `${Math.round(ms)} ms`);
});

test("Next'in bağlamı yedektir: yalnız o varsa ona eklenir; ikisi de varsa yalnız Vercel'inkine", async () => {
  const n = sahteBaglam(Date.now() + 1_200);
  g[NEXT] = { get: () => n.ctx };
  assert.equal(canliTut(Promise.resolve()), true);
  assert.equal(n.kayitlar.length, 1);
  assert.equal(n.kayitlar[0].bu, n.ctx);
  await n.soz(0);

  const v = sahteBaglam(Date.now() + 1_200);
  const n2 = sahteBaglam(Date.now() + 1_200);
  g[VERCEL] = { get: () => v.ctx };
  g[NEXT] = { get: () => n2.ctx };
  assert.equal(canliTut(Promise.resolve()), true);
  assert.equal(v.kayitlar.length, 1, "Vercel'inki");
  assert.equal(n2.kayitlar.length, 0, "Next'inki çağrılmaz");
  await v.soz(0);
});

test("bekleyecek: sonuçlanınca bostaMs sonra; sonuçlanmazsa ustMs'de; reddedilen girdi yakalanır", async () => {
  let t0 = performance.now();
  await bekleyecek(Promise.resolve(), { bostaMs: 60, ustMs: 10_000 });
  let ms = performance.now() - t0;
  assert.ok(ms >= 50 && ms <= 1_000, `bostaMs: ${Math.round(ms)} ms`);

  t0 = performance.now();
  await bekleyecek(new Promise(() => {}), { bostaMs: 5_000, ustMs: 80 });
  ms = performance.now() - t0;
  assert.ok(ms >= 70 && ms <= 1_000, `ustMs: ${Math.round(ms)} ms`);

  const gorulen: unknown[] = [];
  const dinle = (e: unknown) => void gorulen.push(e);
  process.on("unhandledRejection", dinle);
  try {
    await bekleyecek(Promise.reject(new Error("sorgu düştü")), { bostaMs: 10, ustMs: 1_000 });
    await new Promise((resolve) => setTimeout(resolve, 20));
  } finally {
    process.off("unhandledRejection", dinle);
  }
  assert.deepEqual(gorulen, [], "yakalanmamış ret yok");
});

test("akla yatmayan son an (başka birim) yok sayılır: kayıt boştaki bağlantının kapanışını bekler", async () => {
  // 1_700_000 ms epoch'un başı: alınsaydı bekleme 100 ms'de biterdi
  const b = sahteBaglam(1_700_000);
  g[VERCEL] = { get: () => b.ctx };
  assert.equal(canliTut(Promise.resolve()), true);
  assert.equal(await durum(b.soz(0), 1_000), "bekliyor");
  await b.soz(0); // dosya çıkmadan biter (zamanlayıcı unref değil)
});

test("Vercel son anı ISO metni olarak verse de okunur: kayıt son ana 1 sn kala biter", async () => {
  const b = sahteBaglam(new Date(Date.now() + 1_300).toISOString());
  g[VERCEL] = { get: () => b.ctx };
  const q = sorgu();
  assert.equal(canliTut(q.p), true);
  const t0 = performance.now();
  q.coz();
  await b.soz(0);
  const ms = performance.now() - t0;
  assert.ok(ms >= 80 && ms <= 2_500, `${Math.round(ms)} ms`);
});

test("kayıt sorgunun sonucunu bellekte tutmaz: bekleme sürerken satırlar toplanabilir (bütün tabloyu okuyan dışa aktarım)", async () => {
  setFlagsFromString("--expose-gc");
  const gc = runInNewContext("gc") as () => void;
  // Son an 2,5 sn sonra: sorgu sonuçlanınca kayıt ~1,5 sn daha sürer, denetim o arada yapılır
  const b = sahteBaglam(Date.now() + 2_500);
  g[VERCEL] = { get: () => b.ctx };
  let ref!: WeakRef<object>;
  (() => {
    const satirlar = { veri: new Array(200_000).fill(1) };
    ref = new WeakRef(satirlar);
    assert.equal(canliTut(Promise.resolve(satirlar)), true);
  })();
  await new Promise((r) => setTimeout(r, 50));
  gc();
  await new Promise((r) => setImmediate(r));
  gc();
  assert.equal(await durum(b.soz(0), 0), "bekliyor", "kayıt hâlâ sürüyor");
  assert.equal(ref.deref(), undefined, "sonuç satırları kaydın zamanlayıcısına takılı kalmadı");
  await b.soz(0);
});

test("bekleme payı havuzun idle_timeout'una bağlı (index.ts)", () => {
  const idle = /idle_timeout: (\d+),/.exec(read("src/server/db/index.ts"));
  assert.ok(idle, "idle_timeout bulunamadı");
  assert.equal(BOSTA_KAPANIS_MS, Number(idle[1]) * 1000 + 500);
});

test("canli-tut.ts next'ten bir şey almaz, after kullanmaz; sebebi yazılı", () => {
  const src = read("src/server/db/canli-tut.ts");
  assert.doesNotMatch(src, /from "next|server-only|\bafter\(/);
  assert.match(src, /'after'/);
  assert.match(src, /isRequestApiAllowedInCurrentPhase/);
});
