// Yeni veritabanının kapısı (scripts/predeploy-tasima.ts; docs/planlar/coolify-tasima.md), betiğin kendisiyle ve gerçek
// Postgres'te: canlı derleme yeni veritabanına yalnız taşıma eksiksiz bittiyse çıkar, eskisine dokunmaz; ret hiçbir şey
// yazmaz. Panel orada canlıdaki gibi sıradan bir roldür (superuser değil, veritabanının sahibi).
//
// TASIMA_KAPI_TEST_DATABASE_URL verilmezse atlanır (veritabanı oluşturabilen bir kullanıcı; rol da açabiliyorsa panel kendi
// uydurma rolüyle bağlanır, açamıyorsa verilen kullanıcıyla). `npm run test:db` koşar.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, mock, test } from "node:test";

import postgres from "postgres";

import { readJournal } from "../scripts/migration-check";
import { GecisReddi, SALT_OKUNUR_SATIRI, yeniVeritabaniKapisi } from "../scripts/predeploy-tasima";
import { runRestore } from "../scripts/restore";
import { muhurle, panelAnahtari } from "../src/lib/muhurlu-kutu";
import { publicTables, writeBackupFile } from "../src/server/backup/core";
import { readBackupFile } from "../src/server/backup/restore";

const SUNUCU = process.env.TASIMA_KAPI_TEST_DATABASE_URL;
const ON = `lm_tasima_kapi_${process.pid}`;
const PANEL_ROLU = `${ON}_panel`;
const PAROLA = randomBytes(18).toString("base64url");
const GIZLI = randomBytes(32).toString("base64url");
const CANLI = { VERCEL_ENV: "production", VERCEL_GIT_COMMIT_REF: "main", VERCEL_GIT_COMMIT_SHA: "0123456789abcdef0123456789abcdef01234567" };

/** Taşıma görevinin `kur` adımının açtığı iki tablo (scripts/tasima/gorev.mjs ile aynı) */
const kurSql = (rol: string) => `
  create schema if not exists tasima authorization ${rol};
  create table tasima.kayit (kosu text primary key, kip text not null, basladi timestamptz not null default now(), bitti timestamptz,
    eski_surum text, tablo integer, satir bigint, sayac integer, ozet text, sonuc text);
  create table tasima.kullanim (no smallint primary key default 1 check (no = 1), basladi timestamptz not null default now(), surum text);
  alter table tasima.kayit owner to ${rol};
  alter table tasima.kullanim owner to ${rol};`;

describe("yeni veritabanının kapısı", { skip: !SUNUCU && "TASIMA_KAPI_TEST_DATABASE_URL tanımlı değil" }, () => {
  let yonetici: postgres.Sql;
  let kur: string;
  let rolAcildi = false;
  const acilanlar: string[] = [];
  const istemciler: postgres.Sql[] = [];
  /** Bütün derlemelerin çıktısı: sonunda gizli aranır */
  const ciktilar: string[] = [];
  let eski: { url: string; sql: postgres.Sql };

  async function veritabani(ad: string): Promise<{ url: string; sql: postgres.Sql }> {
    const db = `${ON}_${ad}`;
    await yonetici.unsafe(`CREATE DATABASE ${db}${rolAcildi ? ` OWNER ${PANEL_ROLU}` : ""}`);
    acilanlar.push(db);
    const u = new URL(SUNUCU!);
    u.pathname = `/${db}`;
    const sql = postgres(u.href, { max: 2, onnotice: () => {} });
    istemciler.push(sql);
    if (rolAcildi) {
      u.username = PANEL_ROLU;
      u.password = PAROLA;
    }
    return { url: u.href, sql };
  }

  /** Betiği ayrı süreçte koşar; eski adres hep verilidir, yenisi `yeni` verilirse canlıdaki gibi mühürlü gider */
  function derle(yeni: string | null, ek: Record<string, string> = CANLI) {
    const env: Record<string, string | undefined> = {
      PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: "production", AUTH_SECRET: GIZLI, DATABASE_URL: eski.url, DATABASE_URL_UNPOOLED: eski.url,
      ...(yeni ? { PANEL_DATABASE_URL_SIFRELI: muhurle(panelAnahtari(GIZLI).acik, "yeni-adres", yeni) } : {}), ...ek,
    };
    const r = spawnSync(process.execPath, ["--import", "tsx", "scripts/predeploy.ts"], { cwd: process.cwd(), encoding: "utf8", env: env as NodeJS.ProcessEnv, timeout: 240_000 });
    const cikti = `${r.stdout}${r.stderr}`;
    ciktilar.push(cikti);
    return { kod: r.status, cikti };
  }

  /** Veritabanının izi: şemalar, tablolar, göç sayısı ve işaretler */
  async function izi(sql: postgres.Sql): Promise<string> {
    const tablolar = await sql<{ ad: string }[]>`select schemaname || '.' || relname as ad from pg_stat_user_tables order by 1`;
    const satirlar: Record<string, number> = {};
    for (const { ad } of tablolar) {
      const [{ n }] = await sql.unsafe<{ n: number }[]>(`select count(*)::int as n from ${ad.split(".").map((p) => `"${p}"`).join(".")}`);
      satirlar[ad] = n;
    }
    const semalar = await sql<{ ad: string }[]>`select nspname as ad from pg_namespace where nspname !~ '^pg_' order by 1`;
    return JSON.stringify([semalar.map((s) => s.ad), satirlar]);
  }

  const kosu = (sql: postgres.Sql, k: { kosu: string; kip: string; sonuc?: string | null; bitti?: boolean; satir?: number }) =>
    sql`insert into tasima.kayit (kosu, kip, sonuc, bitti, satir) values (${k.kosu}, ${k.kip}, ${k.sonuc ?? null}, ${k.bitti === false ? null : new Date()}, ${k.satir ?? 12})`;
  /** Eskisini görevin yaptığı gibi dondurur ya da çözer; yeni oturumlar etkilenir */
  const dondur = (acik: boolean) => yonetici.unsafe(`ALTER DATABASE ${ON}_eski ${acik ? "SET default_transaction_read_only = on" : "RESET default_transaction_read_only"}`);
  /** Kapının baktığı iki adres: eskisi canlıdaki gibi ortamdan gelir */
  const kapi = (url: string, ek: Record<string, string | undefined> = {}) => yeniVeritabaniKapisi(url, { ...CANLI, DATABASE_URL_UNPOOLED: eski.url, ...ek });

  before(async () => {
    yonetici = postgres(SUNUCU!, { max: 1, onnotice: () => {} });
    const [ben] = await yonetici<{ ad: string; acar: boolean }[]>`select quote_ident(rolname) as ad, rolsuper or rolcreaterole as acar from pg_roles where rolname = current_user`;
    if (ben.acar) {
      await yonetici.unsafe(`CREATE ROLE ${PANEL_ROLU} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD '${PAROLA}'`);
      rolAcildi = true;
    }
    kur = kurSql(ben.acar ? PANEL_ROLU : ben.ad);
    eski = await veritabani("eski");
  });

  after(async () => {
    for (const c of istemciler) await c.end();
    for (const db of acilanlar) await yonetici.unsafe(`DROP DATABASE IF EXISTS ${db} WITH (FORCE)`);
    if (rolAcildi) await yonetici.unsafe(`DROP ROLE IF EXISTS ${PANEL_ROLU}`);
    await yonetici?.end();
  });

  test("yeni adres yokken derleme bugünkü gibi eski veritabanına çıkar", async () => {
    const r = derle(null);
    assert.equal(r.kod, 0, r.cikti);
    assert.match(r.cikti, /^Veritabanı: eski$/m);
    const [{ n }] = await eski.sql<{ n: number }[]>`select count(*)::int as n from drizzle.__drizzle_migrations`;
    assert.equal(n, readJournal().length);
    const [{ var: sema }] = await eski.sql<{ var: boolean }[]>`select to_regnamespace('tasima') is not null as var`;
    assert.equal(sema, false, "eski veritabanında taşıma şeması açılmaz");
  });

  test("bitmemiş taşımaya yayın yapılmaz: ret hiçbir şey yazmaz, eski veritabanına dönülmez", async () => {
    const bos = await veritabani("bos");
    const eskiIzi = await izi(eski.sql);
    const bosIzi = await izi(bos.sql);
    const r = derle(bos.url);
    assert.equal(r.kod, 1, r.cikti);
    assert.match(r.cikti, /Yeni veritabanı hazır değil: taşıma görevi orada hiç çalışmamış/);
    assert.match(r.cikti, /yayındaki sürüm değişmedi/);
    assert.equal(await izi(bos.sql), bosIzi);

    const yarim = await veritabani("yarim");
    await yarim.sql.unsafe(kur);
    // Kurulmuş, denenmiş, yarım kalmış, düşmüş, geri alınmış: hiçbiri bitmiş taşıma değil
    const adimlar = [
      null,
      { kosu: "deneme-1", kip: "prova", sonuc: "tamam" },
      { kosu: "gercek-1", kip: "son", sonuc: null, bitti: false },
      { kosu: "gercek-2", kip: "son", sonuc: "tamam", bitti: false },
      { kosu: "gercek-3", kip: "son", sonuc: "hata: bağlantı koptu" },
      { kosu: "gercek-4", kip: "son", sonuc: "geri alındı" },
    ];
    for (const a of adimlar) {
      if (a) await kosu(yarim.sql, a);
      await assert.rejects(kapi(yarim.url), (e) => e instanceof GecisReddi && /bitmiş bir taşıma yok/.test(e.message), a?.kosu ?? "yalnız kurulmuş");
    }
    const yarimIzi = await izi(yarim.sql);
    const y = derle(yarim.url);
    assert.equal(y.kod, 1, y.cikti);
    assert.match(y.cikti, /bitmiş bir taşıma yok/);
    assert.equal(await izi(yarim.sql), yarimIzi);
    assert.equal(await izi(eski.sql), eskiIzi, "eski veritabanı değişmedi");
  });

  test("bitmiş taşıma: ilk canlı derleme geçer ve kullanımı bir kez işaretler, sonrakiler sürer; yerel derleme ilk geçişi yapamaz", async () => {
    const yeni = await veritabani("yeni");
    // Kopyanın yerine: aynı göçler ve ilk yönetici, izleme kayıtları olmadan
    const kopya = derle(null, { ...CANLI, DATABASE_URL: yeni.url, DATABASE_URL_UNPOOLED: yeni.url, ADMIN_EMAIL: "sahip@ornek.test", ADMIN_PASSWORD: PAROLA });
    assert.equal(kopya.kod, 0, kopya.cikti);
    await yeni.sql`delete from integration_state where key in ('jobs.watchSince', 'errors.since')`;
    await yeni.sql.unsafe(kur);
    await kosu(yeni.sql, { kosu: "gercek-1", kip: "son", sonuc: "tamam" });
    await dondur(true);
    const eskiIzi = await izi(eski.sql);
    const isaretler = () => yeni.sql<{ surum: string | null }[]>`select surum from tasima.kullanim`;

    const yerel = derle(yeni.url, {});
    assert.equal(yerel.kod, 1, yerel.cikti);
    assert.match(yerel.cikti, /ilk geçiş yalnız canlı derlemeyle/);
    assert.deepEqual([...(await isaretler())], []);

    const ilk = derle(yeni.url);
    assert.equal(ilk.kod, 0, ilk.cikti);
    assert.match(ilk.cikti, /^Veritabanı: yeni$/m);
    assert.match(ilk.cikti, /✓ Panel bu yayınla yeni veritabanına geçiyor/);
    assert.deepEqual((await isaretler()).map((x) => x.surum), [CANLI.VERCEL_GIT_COMMIT_SHA]);
    const [{ n }] = await yeni.sql<{ n: number }[]>`select count(*)::int as n from drizzle.__drizzle_migrations`;
    assert.equal(n, readJournal().length);
    // Geçiş derlemesinin kendisi veriye dokunmaz: görevin "geri" adımı ancak hiçbir şey değişmediyse döner, derlemenin kalanı da düşebilir
    const izlemeKayitlari = async () => (await yeni.sql`select 1 from integration_state where key in ('jobs.watchSince', 'errors.since')`).length;
    assert.doesNotMatch(ilk.cikti, /izlenmesi bu yayından başlıyor/);
    assert.equal(await izlemeKayitlari(), 0);

    const ikinci = derle(yeni.url, { ...CANLI, VERCEL_GIT_COMMIT_SHA: "ffffffffffffffffffffffffffffffffffffffff" });
    assert.equal(ikinci.kod, 0, ikinci.cikti);
    assert.doesNotMatch(ikinci.cikti, /geçiyor/);
    assert.match(ikinci.cikti, /izlenmesi bu yayından başlıyor/);
    assert.equal(await izlemeKayitlari(), 2);
    assert.deepEqual((await isaretler()).map((x) => x.surum), [CANLI.VERCEL_GIT_COMMIT_SHA]);
    assert.equal(await izi(eski.sql), eskiIzi, "eski veritabanı değişmedi");
    await dondur(false);
  });

  test("boş bir kopyaya ya da eskisi yeniden yazmaya açılmışken geçilmez: işaret konmaz", async () => {
    const s = await veritabani("supheli");
    await s.sql.unsafe(kur);
    const reddeder = async (kalip: RegExp, ek?: Record<string, string | undefined>) => {
      await assert.rejects(kapi(s.url, ek), (e) => e instanceof GecisReddi && kalip.test(e.message), String(kalip));
      assert.equal((await s.sql`select 1 from tasima.kullanim`).length, 0);
    };
    await dondur(true);
    // Boş ya da başka bir veritabanından kopyalanmış: bitiş işareti var, panel yok
    await kosu(s.sql, { kosu: "bos-1", kip: "son", sonuc: "tamam", satir: 0 });
    await reddeder(/kopya boş/);
    await s.sql`update tasima.kayit set satir = 50`;
    await reddeder(/kopya boş/);
    await s.sql`create table public.users (id int)`;
    await s.sql.unsafe(`alter table public.users owner to ${rolAcildi ? PANEL_ROLU : "current_user"}`);
    await reddeder(/kopya boş/);
    await s.sql`insert into public.users values (1)`;

    // Dolu kopya; eskisi o arada açılmış, adresi yok ya da kapalı
    await dondur(false);
    await reddeder(/salt okunur değil/);
    await reddeder(/görülemedi: DATABASE_URL_UNPOOLED/, { DATABASE_URL_UNPOOLED: "" });
    const kapaliAdres = new URL(eski.url);
    kapaliAdres.port = "1";
    const gunluk = mock.method(console, "error", () => {});
    try {
      await reddeder(/bağlanılamadı.*TASIMA_ESKI_KAPALI=evet/, { DATABASE_URL_UNPOOLED: kapaliAdres.href });
      // Günlükte nedenin sınıfı ve kodu var, sürücünün iletisi (sunucu adı, kapı) yok
      assert.deepEqual(gunluk.mock.calls.map((c) => c.arguments), [["Eski veritabanına bağlanılamadı:", "adres: sunucu adı bulunamadı ya da orada yanıt veren yok; kod ECONNREFUSED"]]);
    } finally {
      gunluk.mock.restore();
    }
    const d = derle(s.url);
    assert.equal(d.kod, 1, d.cikti);
    assert.match(d.cikti, /salt okunur değil.*Derleme durdu/);

    await dondur(true);
    assert.equal(await kapi(s.url), "basladi");
    // Geçtikten sonra eskisine bakılmaz: bir gün kapatılacak
    await dondur(false);
    assert.equal(await kapi(s.url, { DATABASE_URL_UNPOOLED: "" }), "suruyor");
    await s.sql`delete from tasima.kullanim`;
    assert.equal(await kapi(s.url, { DATABASE_URL_UNPOOLED: kapaliAdres.href, TASIMA_ESKI_KAPALI: "evet" }), "basladi");
  });

  test("görevin geri dönüşüyle yarış: kilidi görev aldıysa derleme bekler, işaret geri alınınca reddedilir", async () => {
    const yaris = await veritabani("yaris");
    await yaris.sql.unsafe(kur);
    await kosu(yaris.sql, { kosu: "gercek-1", kip: "son", sonuc: "tamam" });
    await yaris.sql.unsafe(`create table public.users as select 1 as id; alter table public.users owner to ${rolAcildi ? PANEL_ROLU : "current_user"}`);
    await dondur(true);
    let bekleyen: Promise<unknown> | undefined;
    await yaris.sql.begin(async (tx) => {
      await tx.unsafe("lock table tasima.kullanim in share row exclusive mode");
      bekleyen = kapi(yaris.url).then(() => "geçti", (e: Error) => e);
      // Derleme gerçekten kilidi bekliyor
      for (let i = 0; ; i++) {
        const [{ n }] = await yonetici<{ n: number }[]>`select count(*)::int as n from pg_stat_activity where datname = ${`${ON}_yaris`} and wait_event_type = 'Lock'`;
        if (n) break;
        assert.ok(i < 100, "derleme kilidi beklemedi");
        await new Promise((r) => setTimeout(r, 100));
      }
      await tx`update tasima.kayit set sonuc = 'geri alındı' where kip = 'son'`;
    });
    const sonuc = await bekleyen;
    assert.ok(sonuc instanceof GecisReddi, String(sonuc));
    assert.equal((await yaris.sql`select 1 from tasima.kullanim`).length, 0);
    // Öteki sıra: derleme önce davrandıysa görev kilidi alınca işareti görür
    await yaris.sql`update tasima.kayit set sonuc = 'tamam' where kip = 'son'`;
    assert.equal(await kapi(yaris.url), "basladi");
    assert.equal(await kapi(yaris.url), "suruyor");
    await dondur(false);
  });

  test("panelin yedeği taşıma şemasını taşımaz; yeni veritabanına yüklenen yedek paneli orada bırakır", async () => {
    const [{ db: kaynakAdi }] = await yonetici<{ db: string }[]>`select datname as db from pg_database where datname = ${`${ON}_yeni`}`;
    const kaynak = istemciler[acilanlar.indexOf(kaynakAdi)];
    assert.equal((await publicTables(kaynak)).some((t) => /tasima|kullanim|kayit$/.test(t)), false);
    const dosya = join(mkdtempSync(join(tmpdir(), "lm-tasima-")), "yedek.json.gz");
    await writeBackupFile(kaynak, dosya, { documents: true, createdBy: "Test", app: "test" });
    assert.equal(JSON.stringify((await readBackupFile(dosya)).header).includes("tasima"), false);

    const sessiz = { log: () => {}, ask: null };
    // Boş yeni veritabanı: işaretsiz derleme reddedilirdi, yedek yükleyen işaretler
    const bos = await veritabani("yedekten");
    await runRestore([dosya], sessiz, { env: {}, url: bos.url, yer: "yeni" });
    assert.deepEqual([...(await bos.sql<{ surum: string }[]>`select surum from tasima.kullanim`)].map((x) => x.surum), ["yedekten"]);
    assert.equal(await yeniVeritabaniKapisi(bos.url, CANLI), "suruyor");
    // Dolu yeni veritabanı: --sil taşımanın kayıtlarına dokunmaz, işaret bir kalır
    const once = await kaynak`select kosu, sonuc from tasima.kayit`;
    const yeniUrl = new URL(bos.url);
    yeniUrl.pathname = `/${kaynakAdi}`;
    await runRestore([dosya, "--sil"], sessiz, { env: {}, url: yeniUrl.href, yer: "yeni" });
    assert.deepEqual([...(await kaynak`select kosu, sonuc from tasima.kayit`)], [...once]);
    assert.deepEqual([...(await kaynak<{ surum: string }[]>`select surum from tasima.kullanim`)].map((x) => x.surum), [CANLI.VERCEL_GIT_COMMIT_SHA]);
    // Eski ya da yerel veritabanına yükleme taşımayla ilgilenmez
    const yerel = await veritabani("yerel");
    await runRestore([dosya], sessiz, { env: {}, url: yerel.url });
    assert.equal((await yerel.sql<{ var: boolean }[]>`select to_regnamespace('tasima') is not null as var`)[0].var, false);
  });

  test("eski veritabanı salt okunurken ona yayın yapılamaz: derleme nedenini düz yazıyla söyler", async () => {
    const eskiIzi = await izi(eski.sql);
    await dondur(true);
    const r = derle(null);
    assert.equal(r.kod, 1, r.cikti);
    assert.ok(r.cikti.includes(`✗ ${SALT_OKUNUR_SATIRI}`), r.cikti);
    await dondur(false);
    assert.equal(await izi(eski.sql), eskiIzi);
    const a = derle(null);
    assert.equal(a.kod, 0, a.cikti);
  });

  test("hiçbir derlemenin çıktısında adres, kullanıcı, veritabanı adı, parola ya da gizli yok; yanlış parolada ve kapalı sunucuda da", async () => {
    const yanlis = new URL(eski.url);
    yanlis.password = "yanlis-parola-uydurma";
    const reddedilen = derle(yanlis.href);
    assert.equal(reddedilen.kod, 1);
    const kapali = new URL(eski.url);
    kapali.port = "1";
    kapali.hostname = "127.0.0.1";
    assert.equal(derle(kapali.href).kod, 1);
    const yok = new URL(eski.url);
    yok.pathname = `/${ON}_yok`;
    assert.equal(derle(yok.href).kod, 1);
    assert.ok(ciktilar.length >= 9, String(ciktilar.length));
    const aranan = [PAROLA, "yanlis-parola-uydurma", GIZLI, PANEL_ROLU, `${ON}_`, "postgres://", "v1."];
    // Yalnız sayı yazılır: düşen test de gizliyi göstermez
    assert.deepEqual(aranan.map((g) => ciktilar.filter((c) => c.includes(g)).length), aranan.map(() => 0));
  });
});
