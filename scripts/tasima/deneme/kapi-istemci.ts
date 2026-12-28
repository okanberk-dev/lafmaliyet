// Kapının provasında panelin kendisi gibi bağlanan istemci (deneme.mjs `kapi` bölümü başlatır): panelin değişmemiş createDb'si, tam doğrulama.
// `veri.deneme.test` adı bu süreçte Traefik'in adresine çözülür. Yazdığı her satır bir JSON'dur; adres ve parola yazılmaz.

import dns from "node:dns";
import net from "node:net";
import { createInterface } from "node:readline";
import tls from "node:tls";

import { sql } from "drizzle-orm";

import { createDb } from "../../../src/server/db/index";

const { ADRES, TRAEFIK, YANLIS_AD, SUPER_PAROLA } = process.env as Record<string, string>;
const aslinda = dns.lookup;
// @ts-expect-error -- yalnız uydurma adlar için, tek imza yeter
dns.lookup = (ad: string, sec: { all?: boolean }, bitti: (e: Error | null, a: unknown, b?: number) => void) => {
  if (!ad.endsWith(".deneme.test")) return aslinda(ad, sec, bitti as never);
  if (sec.all) bitti(null, [{ address: TRAEFIK, family: 4 }]);
  else bitti(null, TRAEFIK, 4);
};

const yaz = (ad: string, tamam: boolean, ayrinti = "") => console.log(JSON.stringify({ ad, tamam, ayrinti }));
const hata = (e: unknown) => {
  const x = e as { code?: string; message?: string; cause?: { code?: string; message?: string } };
  return `${x.cause?.code ?? x.code ?? ""} ${x.cause?.message ?? x.message ?? e}`.slice(0, 200);
};
async function dene(ad: string, is: () => Promise<boolean | string>) {
  try {
    const r = await is();
    yaz(ad, r === true, String(r));
  } catch (e) {
    yaz(ad, false, hata(e));
  }
}

/** Kitaplığı aşan istemci: TLS'i kurar, verilen ilk paketi gönderir; yanıtın ilk harfini (hatayı kapı verdiyse "kapıdan <kod>"), kapandıysa "kapandı"yı verir */
function ilkPaket(paket: Buffer | null, sure = 15_000): Promise<{ yanit: string; ms: number }> {
  const t = Date.now();
  return new Promise((r) => {
    const bitir = (yanit: string) => (s.destroy(), r({ yanit, ms: Date.now() - t }));
    const s = net.connect(443, TRAEFIK);
    setTimeout(() => bitir("yanıt yok"), sure).unref();
    s.on("error", () => bitir("kapandı"));
    s.write(Buffer.from([0, 0, 0, 8, 4, 210, 22, 47]));
    s.once("data", (d) => {
      if (d.toString() !== "S") return bitir(`TLS yok: ${d[0]}`);
      const c = tls.connect({ socket: s, servername: "veri.deneme.test" }, () => paket && c.write(paket));
      c.on("error", () => bitir("kapandı"));
      c.on("close", () => bitir("kapandı"));
      c.once("data", (x) => bitir(x.toString().includes("(kapı)") ? `kapıdan ${/\0C(\w{5})\0/.exec(x.toString())?.[1]}` : String.fromCharCode(x[0])));
    });
  });
}
const baslangic = (...ciftler: string[]) => {
  const govde = Buffer.concat([Buffer.from([0, 3, 0, 0]), Buffer.from(`${ciftler.map((x) => `${x}\0`).join("")}\0`)]);
  const uzunluk = Buffer.alloc(4);
  uzunluk.writeInt32BE(govde.length + 4);
  return Buffer.concat([uzunluk, govde]);
};

/** Yanıtsız kapanan bağlantıyı postgres.js sonsuza dek yeniden dener: beklemenin sınırı burada */
const enCok = (ms: number, sorgu: PromiseLike<unknown>) => Promise.race([
  Promise.resolve(sorgu).then(() => "girdi", (e: { code?: string }) => String(e.code)),
  new Promise<string>((r) => setTimeout(() => r("yanıt yok"), ms)),
]);

/** Veritabanı kapalıyken panel beklemeden, nedeni belli bir hata alır */
async function kapaliyken() {
  const db = createDb(ADRES, 3);
  for (const ad of ["ilk istek", "ikinci istek"]) {
    const t = Date.now();
    const r = await enCok(20_000, db.$client`select 1`);
    yaz(`veritabanı kapalı, ${ad}: ${r}, ${Date.now() - t} ms`, r === "57P03" && Date.now() - t < 3000);
  }
}

/** Aynı anda `n` bağlantı, her birinde bir saniyelik sorgu */
async function kalabalik(n: number): Promise<boolean | string> {
  const cok = createDb(ADRES, n);
  const r = await Promise.allSettled(Array.from({ length: n }, () => cok.execute(sql`select pg_sleep(1)`)));
  await cok.$client.end({ timeout: 2 });
  const dusen = r.filter((x) => x.status === "rejected");
  return dusen.length === 0 || `${dusen.length} düştü: ${hata(dusen[0].reason)}`;
}

/** Dört adresten birden koşar (deneme.mjs): toplam, veritabanına giden sınırı aşar */
const coklu = () => dene("45 bağlantı", () => kalabalik(45));

/** Saldırı sürerken panel: her seferinde yeni bağlantı, en yavaşı yazılır */
async function kusatma() {
  let enYavas = 0;
  await dene("panel", async () => {
    for (let i = 0; i < 8; i += 1) {
      const d = createDb(ADRES, 1);
      const t = Date.now();
      const r = await enCok(12_000, d.$client`select 1`);
      void d.$client.end({ timeout: 1 });
      if (r !== "girdi") return `${i + 1}. deneme: ${r}, ${Date.now() - t} ms`;
      enYavas = Math.max(enYavas, Date.now() - t);
      await new Promise((r) => setTimeout(r, 500));
    }
    return enYavas < 3000 || `${enYavas} ms`;
  });
}

async function islevler() {
  const db = createDb(ADRES, 5);
  await dene("sorgu ve işlem", async () => {
    await db.execute(sql`create table if not exists kapi_dene (a int, b text)`);
    await db.transaction(async (t) => void (await t.execute(sql`insert into kapi_dene select g, 'ğüş ' || g from generate_series(1, 1000) g`)));
    const [x] = await db.execute<{ n: number }>(sql`select count(*)::int as n from kapi_dene`);
    return x.n >= 1000;
  });
  await dene("8 MB'lık yanıt", async () => {
    const [x] = await db.execute<{ m: string }>(sql`select string_agg(md5(g::text), '') as m from generate_series(1, 250000) g`);
    return x.m.length === 8_000_000;
  });
  await dene("panelin iptal isteği geçiyor", async () => {
    const s = db.$client`select pg_sleep(30)`;
    setTimeout(() => s.cancel(), 1500);
    const t = Date.now();
    const kod = await s.then(() => "bitti", (e: { code: string }) => e.code);
    return (kod === "57014" && Date.now() - t < 6000) || `${kod} ${Date.now() - t}`;
  });
  await dene("90 bağlantı aynı anda", async () => {
    const cok = createDb(ADRES, 90);
    const r = await Promise.all(Array.from({ length: 90 }, () => cok.execute<{ p: number }>(sql`select pg_backend_pid() as p, pg_sleep(1.5)`)));
    await cok.$client.end();
    return new Set(r.map(([x]) => x.p)).size === 90;
  });
  // Tek adresin sınırı 100: fazlası kapıda kapanır, kitaplık çoğunu yeniden dener, kalanı hata alır. Hiçbiri asılı kalmaz
  await dene("tek adresin sınırından çok bağlantı (130): hepsi sonuçlanır, sonra kapı yine açık", async () => {
    const r = await Promise.race([kalabalik(130), new Promise<null>((b) => setTimeout(() => b(null), 30_000))]);
    return r !== null && (await db.execute<{ a: number }>(sql`select 1 as a`))[0].a === 1;
  });
  await Promise.all([
    dene("75 sn süren sorgu", async () => (await db.execute<{ a: string }>(sql`select 'x' as a, pg_sleep(75)`))[0].a === "x"),
    dene("içinde 75 sn boş durulan işlem", () => db.transaction(async (t) => {
      await t.execute(sql`select 1`);
      await new Promise((r) => setTimeout(r, 75_000));
      return (await t.execute<{ a: number }>(sql`select 7 as a`))[0].a === 7;
    })),
  ]);
  await db.$client.end();
}

async function guvenlik() {
  const dogruKimlik = ["user", "panel", "database", "panel"];
  // Traefik yeni kapıyı birkaç saniyede görür. Önce olumlu yanıt: yoksa aşağıdaki "dönüyor"lar hiçbir şey kanıtlamazdı
  await dene("kapı Traefik'te açıldı", async () => {
    for (const t = Date.now(); Date.now() - t < 60_000; await new Promise((r) => setTimeout(r, 300))) if ((await ilkPaket(baslangic(...dogruKimlik))).yanit === "R") return true;
    return "60 sn'de açılmadı";
  });
  await dene("doğru ilk paket veritabanına ulaşıyor", async () => {
    const { yanit, ms } = await ilkPaket(baslangic(...dogruKimlik, "client_encoding", "UTF8", "application_name", "postgres.js"));
    return (yanit === "R" && ms < 2000) || `${yanit} ${ms} ms`;
  });
  await dene("panel kendi parolasıyla hemen giriyor", async () => {
    const d = createDb(ADRES, 1);
    const t = Date.now();
    await d.$client`select 1`;
    await d.$client.end();
    return Date.now() - t < 3000 || `${Date.now() - t} ms`;
  });
  const nedenli = "kapıdan 28000";
  for (const [ad, paket, beklenen] of [
    ["süper kullanıcı adı", baslangic("user", "tasima", "database", "panel"), nedenli], ["bakım rolü", baslangic("user", "bakim", "database", "panel"), nedenli], ["başka veritabanı", baslangic("user", "panel", "database", "postgres"), nedenli],
    ["ikinci kez yazılmış kullanıcı", baslangic(...dogruKimlik, "user", "tasima"), "kapandı"], ["ikinci kez yazılmış veritabanı", baslangic(...dogruKimlik, "database", "postgres"), "kapandı"],
    ["öne konmuş başka alan", baslangic("application_name", "x", "user", "tasima", "database", "panel"), nedenli], ["çöp", Buffer.from("GET / HTTP/1.1\r\nHost: veri.deneme.test\r\n\r\n"), "kapandı"], ["boş uzunluk", Buffer.alloc(8), "kapandı"],
  ] as const) {
    await dene(`kapıdan dönüyor: ${ad}`, async () => {
      const { yanit } = await ilkPaket(paket);
      return yanit === beklenen || yanit;
    });
  }
  await dene("yanlış yazılmış veritabanı adı: panel nedenini hemen öğreniyor", async () => {
    const d = createDb(ADRES.replace("/panel?", "/baska?"), 1);
    const t = Date.now();
    const r = await enCok(12_000, d.$client`select 1`);
    void d.$client.end({ timeout: 1 });
    return (r === "28000" && Date.now() - t < 3000) || `${r} ${Date.now() - t} ms`;
  });
  await dene("bunlardan sonra da doğru paket ulaşıyor", async () => (await ilkPaket(baslangic(...dogruKimlik))).yanit === "R");
  await dene("ilk paketi göndermeyen bağlantı 10 saniyede kapanıyor", async () => {
    const { yanit, ms } = await ilkPaket(null, 20_000);
    return (yanit === "kapandı" && ms > 8000 && ms < 13_000) || `${yanit} ${ms} ms`;
  });
  await dene("süper kullanıcı doğru parolayla da giremiyor", async () => {
    const u = new URL(ADRES);
    u.username = "tasima";
    u.password = SUPER_PAROLA;
    const d = createDb(String(u), 1);
    const r = await enCok(12_000, d.$client`select 1`);
    void d.$client.end({ timeout: 1 });
    return r !== "girdi" || r;
  });
  await dene("başka adla gelen: sertifika tutmaz, bağlanmaz", async () => {
    const d = createDb(ADRES.replace("veri.deneme.test", YANLIS_AD), 1);
    const r = await enCok(12_000, d.$client`select 1`);
    void d.$client.end({ timeout: 1 });
    return r !== "girdi" || r;
  });
  await dene("şifresiz bağlantı: yanıt yok", async () => {
    const d = createDb(`${ADRES.replace("verify-full", "disable")}`, 1);
    const r = await enCok(12_000, d.$client`select 1`);
    void d.$client.end({ timeout: 1 });
    return r !== "girdi" || r;
  });
}

/** Kesinti ölçümü: dakikada yüzlerce küçük yazma; "dur" yazılınca en uzun kesintiyi ve kaybolan onayı söyler */
async function kesinti() {
  const db = createDb(ADRES, 3);
  await db.execute(sql`create table if not exists kapi_kesinti (n int primary key)`);
  let dur = false;
  createInterface({ input: process.stdin }).on("line", () => (dur = true));
  const onaylanan: number[] = [];
  let [n, son, enUzun, dusen] = [0, Date.now(), 0, 0];
  yaz("hazır", true);
  while (!dur) {
    n += 1;
    try {
      await db.execute(sql`insert into kapi_kesinti values (${n})`);
      onaylanan.push(n);
      enUzun = Math.max(enUzun, Date.now() - son);
      son = Date.now();
    } catch {
      dusen += 1;
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  const yazili = new Set((await db.execute<{ n: number }>(sql`select n from kapi_kesinti`)).map((x) => x.n));
  yaz("kesinti", onaylanan.every((x) => yazili.has(x)), JSON.stringify({ enUzunMs: enUzun, dusen, onaylanan: onaylanan.length }));
  await db.execute(sql`truncate kapi_kesinti`);
  await db.$client.end({ timeout: 2 }); // Süresiz end(), kesinti görmüş havuzda dönmeyebiliyor
}

const isler: Record<string, () => Promise<void>> = { islevler, guvenlik, kesinti, kapaliyken, coklu, kusatma };
void isler[process.argv[2]]().then(() => process.exit(0));
