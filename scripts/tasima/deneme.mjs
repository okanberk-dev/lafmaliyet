// Veritabanı taşımasının provası: görevi (gorev.mjs) gerçek Postgres sunucularıyla baştan sona dener. Eski sunucu Neon'a benzetilir:
// süper kullanıcı olmayan sahip rol, zorunlu TLS, `neon` uzantısı ve şeması; içinde panelin bütün göçleri, başlangıç verisi, her
// tabloda uydurma satırlar ve sıra dışı nesneler (deneme/nesneler.sql) bulunur. `npm test` ve CI çalıştırmaz.
//
// Çalıştırma (Docker, openssl ve Node 24 ister; gizli ve gerçek adres istemez, internete yalnız imaj indirmek için çıkar):
//   node scripts/tasima/deneme.mjs                          hepsi (dolu bir makinede 45 dakika kadar)
//   node scripts/tasima/deneme.mjs --surum=17 --parca=tam   tek sürüm, tek bölüm
// Bölümler: compose, kapi (eski sunucu istemez), tam, bozma, kopma, kapali, disk, sinirda, olcum. `olcum` yalnız adıyla istenince koşar.
// TASIMA_IMAJ: postgres:18-alpine + nodejs içeren hazır imaj (yoksa kurulur). TASIMA_TRAEFIK: Traefik imajı. Sunucular bölüm bitince durdurulur; kapsayıcı da
// verisi de o anda kendiliğinden gider (--rm), koşular diskte birikmez. compose bölümlerinin kapsayıcıları durmuş kalır, verileri yoktur.
// Diskte 3 GB'tan az yer varsa bölüm başlamaz.

import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, statfsSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { doldur } from "./deneme/doldur.mjs";
import { kabloKur } from "./deneme/kablo.mjs";
import * as gorev from "./gorev.mjs";

const postgres = createRequire(import.meta.url)("postgres");
const BURASI = dirname(fileURLToPath(import.meta.url));
const KOK = join(BURASI, "../..");
const secenek = (ad) => process.argv.find((x) => x.startsWith(`--${ad}=`))?.slice(ad.length + 3).split(",");
const SURUMLER = (secenek("surum") ?? ["16", "17", "18"]).map(Number);
const PARCALAR = secenek("parca") ?? ["compose", "kapi", "tam", "bozma", "kopma", "kapali", "disk", "sinirda"];
const KOSU = `lm-tasima-${new Date().toISOString().slice(5, 19).replace(/[-T:]/g, "")}-${randomBytes(2).toString("hex")}`;
const YER = mkdtempSync(join(process.env.TASIMA_YER ?? tmpdir(), `${KOSU}-`));
/** Bütün koşular aynı ağı kullanır: Docker'ın ağ adresleri sınırlıdır */
const AG = "lm-tasima-deneme";

/** Uydurma gizliler: hiçbir çıktıda görünmemeli. Sınama yalnız sayısını yazar */
const GIZLI = { eskiParola: `uydurma/${randomBytes(9).toString("base64")}+'"?&%ğ`, eskiRol: `sahip_${randomBytes(3).toString("hex")}`, eskiVt: `eskivt_${randomBytes(3).toString("hex")}`, eskiAd: `ep-${randomBytes(3).toString("hex")}-uydurma` };
const ESKI_SUNUCU = `${GIZLI.eskiAd}.deneme.test`;

// Provanın kendi çıktısı da süzülür: hata iletileri komut satırını taşır
const suzgec = gorev.suzgecKur();
suzgec.gizle(GIZLI.eskiParola);
suzgec.ad(GIZLI.eskiRol, GIZLI.eskiVt, GIZLI.eskiAd);
const yaz = (x) => console.log(suzgec.suz(String(x)));

const bekle = (ms) => new Promise((r) => setTimeout(r, ms));
const docker = (is, ...a) => execFileSync("docker", [is, ...(is === "run" ? ["--rm"] : []), ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28 }).trim();
const sonuclar = [];
const kaplar = [];
let bolum = "";
/** `ilk`ten sonra açılanlar durur; bitmiş görevler çoktan gitmiştir, onları bulamayan komutun hatası beklenir */
function kaplariDurdur(ilk = 0) {
  const biten = kaplar.splice(ilk);
  if (biten.length && !process.env.TASIMA_ACIK_KALSIN) spawnSync("docker", ["stop", "-t", "1", ...biten], { stdio: "ignore" });
}
const EN_AZ_GB = 3;
function yerVarMi() {
  const { bavail, bsize } = statfsSync(YER);
  const gb = (bavail * bsize) / 2 ** 30;
  if (gb < EN_AZ_GB) throw new Error(`Diskte ${gb.toFixed(1)} GB yer kaldı, en az ${EN_AZ_GB} GB gerekir: deneme durdu`);
}
function dogru(ad, kosul, ayrinti = "") {
  sonuclar.push({ ad: `${bolum}: ${ad}`, tamam: Boolean(kosul) });
  yaz(`${kosul ? "  ✓" : "  ✗ DÜŞTÜ"} ${ad}${kosul ? "" : `\n      ${String(ayrinti).slice(0, 3000)}`}`);
}

/** postgres kitaplığı, oturumu tam yazarken kapatılınca söz yerine süreci düşüren bir hata atıyor: yalnız o hata yutulur, sayılır */
let kitaplikDustu = 0;
process.on("uncaughtException", (e) => {
  if (e instanceof TypeError && /reading 'write'/.test(e.message) && /postgres.*connection\.js/.test(e.stack)) kitaplikDustu += 1;
  else {
    yaz(e?.stack ?? e);
    process.exit(1);
  }
});

// ------------------------------------------------------------------------------------------------------------- hazırlık

function imaj() {
  if (process.env.TASIMA_IMAJ) return process.env.TASIMA_IMAJ;
  execFileSync("docker", ["build", "-t", "panel-tasima-deneme", "-"], { input: "FROM postgres:18-alpine\nRUN apk add --no-cache nodejs\n", stdio: ["pipe", "ignore", "inherit"] });
  return "panel-tasima-deneme";
}

function sertifikalar() {
  const ossl = (...a) => execFileSync("openssl", a, { cwd: YER, stdio: "ignore" });
  ossl("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-keyout", "ca.key", "-out", "ca.crt", "-subj", "/CN=Uydurma deneme CA");
  ossl("req", "-newkey", "rsa:2048", "-nodes", "-keyout", "eski.key", "-out", "eski.csr", "-subj", `/CN=${ESKI_SUNUCU}`);
  writeFileSync(join(YER, "ek.cnf"), `subjectAltName=DNS:${ESKI_SUNUCU}\n`);
  ossl("x509", "-req", "-in", "eski.csr", "-CA", "ca.crt", "-CAkey", "ca.key", "-CAcreateserial", "-days", "2", "-out", "eski.crt", "-extfile", "ek.cnf");
  // Kapının (Traefik) ve sahte dosya sunucusunun sertifikası
  ossl("req", "-newkey", "rsa:2048", "-nodes", "-keyout", "kapi.key", "-out", "kapi.csr", "-subj", "/CN=veri.deneme.test");
  writeFileSync(join(YER, "kapi.cnf"), "subjectAltName=DNS:veri.deneme.test,DNS:komsu.deneme.test,DNS:raw.githubusercontent.com\n");
  ossl("x509", "-req", "-in", "kapi.csr", "-CA", "ca.crt", "-CAkey", "ca.key", "-CAcreateserial", "-days", "2", "-out", "kapi.crt", "-extfile", "kapi.cnf");
  const oku = (x) => readFileSync(join(YER, x), "utf8");
  return { key: oku("eski.key"), cert: oku("eski.crt") };
}

const ipsi = (kap) => docker("inspect", "-f", `{{(index .NetworkSettings.Networks "${AG}").IPAddress}}`, kap);
/** Sunucunun içinden, süper kullanıcıyla */
function icinden(kap, kullanici, vt, sql, ...ek) {
  return execFileSync("docker", ["exec", "-i", ...(ek.includes("sahip") ? ["-e", `PGPASSWORD=${GIZLI.eskiParola}`] : []), kap, "psql", "-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", ...ek.filter((x) => x !== "sahip"), "-U", kullanici, "-d", vt], { input: sql, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], maxBuffer: 1 << 28 }).trim();
}
async function hazirOlsun(kap, kullanici, vt) {
  for (let i = 0; i < 120; i += 1) {
    try {
      docker("exec", kap, "psql", "-h", "127.0.0.1", "-U", kullanici, "-d", vt, "-Atc", "select 1");
      return;
    } catch {
      await bekle(500);
    }
  }
  throw new Error(`${kap} açılmadı`);
}

/** Neon'a benzeyen eski sunucu; `disk`: bellek yerine diskte tutulsun (ölçüm) */
async function eskiSunucu(surum, tls, { disk = false, ad = "eski" } = {}) {
  const kap = `${KOSU}-${ad}${surum}`;
  const veri = surum >= 18 ? "/var/lib/postgresql" : "/var/lib/postgresql/data";
  const uzanti = "comment = 'Uydurma neon uzantısı'\ndefault_version = '1.0'\nrelocatable = false\nschema = neon\n";
  docker("run", "-d", "--name", kap, "--network", AG, ...(disk ? [] : ["--tmpfs", `${veri}:size=1500m`]), "-e", "POSTGRES_USER=bulut_yonetici", "-e", `POSTGRES_PASSWORD=${randomBytes(12).toString("hex")}`,
    "-e", "POSTGRES_INITDB_ARGS=--locale=C.UTF-8 --encoding=UTF8", "-e", `TLS_KEY=${tls.key}`, "-e", `TLS_CERT=${tls.cert}`, "-e", `UZANTI=${uzanti}`, "--entrypoint", "sh", `postgres:${surum}-alpine`, "-c",
    `mkdir -p /tls && printf %s "$TLS_KEY" > /tls/k && printf %s "$TLS_CERT" > /tls/c && chown -R postgres /tls && chmod 600 /tls/k
     u=$(pg_config --sharedir)/extension; printf %s "$UZANTI" > $u/neon.control; echo "create function neon_ic() returns int language sql as 'select 1';" > $u/neon--1.0.sql
     exec docker-entrypoint.sh postgres -c ssl=on -c ssl_key_file=/tls/k -c ssl_cert_file=/tls/c -c idle_in_transaction_session_timeout=5min -c log_statement=all`);
  kaplar.push(kap);
  await hazirOlsun(kap, "bulut_yonetici", "postgres");
  icinden(kap, "bulut_yonetici", "postgres", `
    create role bulut_ustu createdb createrole bypassrls replication nologin in role pg_read_all_data, pg_write_all_data, pg_monitor;
    create role "${GIZLI.eskiRol}" login password '${GIZLI.eskiParola.replaceAll("'", "''")}' createdb createrole bypassrls replication in role bulut_ustu;
    create role baska_rol nologin;`);
  return kap;
}

/** Eski veritabanı: göçler, başlangıç verisi, uydurma satırlar, sıra dışı nesneler, Neon'un kendi nesneleri, ayarlar */
async function eskiVeri(kap, surum, vt = GIZLI.eskiVt) {
  icinden(kap, "bulut_yonetici", "postgres", `create database "${vt}" owner "${GIZLI.eskiRol}"`);
  const url = dogrudan(kap, vt);
  for (const b of ["migrate", "seed"]) execFileSync("npx", ["tsx", `scripts/${b}.ts`], { cwd: KOK, env: { ...process.env, DATABASE_URL: url, DATABASE_URL_UNPOOLED: "", POSTGRES_URL: "", PANEL_DATABASE_URL: "", PANEL_DATABASE_URL_SIFRELI: "" }, stdio: "ignore" });
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  const kalan = await doldur(sql);
  const [{ bos }] = await sql.unsafe("select coalesce(string_agg(ad, ', '), '') as bos from (select c.relname as ad, (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from public.%I', c.relname), false, true, '')))[1]::text::int as n from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r') x where n = 0");
  await sql.end();
  dogru(`${surum}: panelin bütün tablolarında satır var`, !kalan.length && !bos, `${kalan.join("\n")} ${bos}`);
  icinden(kap, GIZLI.eskiRol, vt, readFileSync(join(BURASI, "deneme/nesneler.sql"), "utf8"), "-h", "127.0.0.1", "-v", `surum=${surum}`, "sahip");
  // Saklanan işlem numarası eski sunucunun kendi sayacından büyük: eskisi de bir zamanlar başka yerden taşınmış olabilir
  icinden(kap, "bulut_yonetici", vt, "set session_replication_role = replica; update stock_ledger_periods set created_txid = pg_snapshot_xmax(pg_current_snapshot())::text::bigint + 1200000 where status = 'muhurlu'");
  icinden(kap, "bulut_yonetici", vt, `
    create schema neon; create extension neon schema neon; create table neon.ic_tablo (a int); insert into neon.ic_tablo values (1);
    create schema neon_auth authorization "${GIZLI.eskiRol}"; create table neon_auth.kullanicilar (id int); insert into neon_auth.kullanicilar values (1), (2);
    create extension pg_stat_statements;
    select 'create database baska_uygulama' where not exists (select 1 from pg_database where datname = 'baska_uygulama') \\gexec
    grant select on public.branches to baska_rol;
    alter database "${vt}" set "panel.ornek" = 'değer ''tek'' "çift" \\ ters';`);
  icinden(kap, GIZLI.eskiRol, vt, `alter database "${vt}" set search_path = "Ek Şema", "$user", public; alter database "${vt}" set timezone = 'GMT';
    alter role current_user in database "${vt}" set datestyle = 'ISO, DMY'; comment on database "${vt}" is 'Panelin ''eski'' veritabanı';`, "-h", "127.0.0.1", "sahip");
}

const dogrudan = (kap, vt = GIZLI.eskiVt) => `postgres://${GIZLI.eskiRol}:${encodeURIComponent(GIZLI.eskiParola)}@${ipsi(kap)}:5432/${vt}?sslmode=disable`;
const eskiSql = (kap, vt, ek) => postgres(dogrudan(kap, vt), { max: 1, onnotice: () => {}, idle_timeout: 2, ...ek });
/** Dondurmayı atlayan biri: ayarı kendi oturumunda açar, bağlantısı açık kalır */
const atlayanAc = async (eski) => {
  const s = eskiSql(eski, undefined, { idle_timeout: 0 });
  await s.unsafe("set default_transaction_read_only = off");
  return s;
};

/** Görevin kendisi, sunucudaki gibi ayrı kapsayıcıda; çıktısı saklanır */
class Is {
  constructor(ad, imajAdi, eskiPort, yeniKablo) {
    Object.assign(this, { ad, imajAdi, eskiPort, yeniKablo, cikti: "", sayi: 0, ortam: {} });
    this.durum = join(YER, ad);
    mkdirSync(this.durum);
  }
  baslat(kip, ek = {}, dockerEk = []) {
    this.sayi += 1;
    const kap = `${KOSU}-${this.ad}-${this.sayi}`;
    const ortam = { KIP: kip, KOSU: `${kip}-${this.sayi}`, DURUM_KLASORU: "/durum", SSL_CERT_FILE: "/ca.crt", SABIR_SN: "60", ...this.ortam, ...ek };
    kaplar.push(kap);
    const s = spawn("docker", ["run", "--rm", "--name", kap, "--network", AG, "--add-host", `${ESKI_SUNUCU}:${this.gecit}`, ...(this.yeniKablo ? ["--add-host", `yeni-kablo.deneme.test:${this.gecit}`] : []), "-v", `${this.durum}:/durum`, "-v", `${join(YER, "ca.crt")}:/ca.crt:ro`,
      "-v", `${join(BURASI, "gorev.mjs")}:/gorev/gorev.mjs:ro`, ...dockerEk, ...Object.entries(ortam).flatMap(([k, v]) => ["-e", `${k}=${v}`]), this.imajAdi, "node", "/gorev/gorev.mjs"]);
    const is = { kap, kosu: ortam.KOSU, cikti: "" };
    const al = (d) => {
      is.cikti += d;
      this.cikti += d;
      if (process.env.AYRINTI) yaz(String(d).trimEnd().replace(/^/gm, "      | "));
    };
    s.stdout.on("data", al);
    s.stderr.on("data", al);
    is.bitti = new Promise((r) => s.on("close", (kod) => {
      is.kod = kod;
      is.son = is.cikti.trim().split("\n").at(-1);
      r(is);
    }));
    is.gor = async (kalip, sn = 120) => {
      for (let i = 0; i < sn * 20; i += 1) {
        if (kalip.test(is.cikti)) return true;
        if (is.kod !== undefined) return false;
        await bekle(50);
      }
      return false;
    };
    return is;
  }
  calistir(kip, ek, dockerEk) {
    return this.baslat(kip, ek, dockerEk).bitti;
  }
}
const deger = (cikti, ad) => new RegExp(`^${ad}=(\\S+)$`, "m").exec(cikti)?.[1];

/** Panelin kendi kodu (deneme/panel-tarafi.ts); ortamda panelin gerçek değişkenleri yoktur, yalnız verilenler */
function panelTarafi(ne, ortam) {
  const { PATH, HOME } = process.env;
  const cikti = execFileSync("npx", ["tsx", "scripts/tasima/deneme/panel-tarafi.ts", ne], { cwd: KOK, env: { PATH, HOME, ...ortam }, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  return JSON.parse(cikti.split("\n").find((x) => x.startsWith("{")));
}
const AUTH_SECRET = randomBytes(24).toString("base64");

/** Yeni sunucu ve onun için hazırlanmış görev: anahtar + kur + yeniden başlatma */
async function yeniOrtam(ad, imajAdi, eskiKablo, { disk = false, boyut = "3g", yeniKablodan = false } = {}) {
  const is = new Is(ad, imajAdi, eskiKablo.port, yeniKablodan);
  is.gecit = docker("network", "inspect", AG, "-f", "{{(index .IPAM.Config 0).Gateway}}");
  is.anahtarSonucu = await is.calistir("anahtar");
  is.acik = deger(is.anahtarSonucu.cikti, "GOREV_ACIK_ANAHTAR");
  is.yeni = `${KOSU}-${ad}-yeni`;
  docker("run", "-d", "--name", is.yeni, "--network", AG, "--memory", "2g", ...(disk ? [] : ["--tmpfs", `/var/lib/postgresql:size=${boyut}`]), "-e", "POSTGRES_USER=panel", "-e", "POSTGRES_DB=panel",
    "-e", `POSTGRES_PASSWORD=${deger(is.anahtarSonucu.cikti, "YENI_VERITABANI_DOGRULAYICI")}`, "-e", "POSTGRES_INITDB_ARGS=--locale-provider=builtin --locale=C.UTF-8", "--entrypoint", "sh", "postgres:18-alpine", "-c",
    // Bellekteki veri kapsayıcıyla birlikte giderdi: sunucu kapsayıcının içinde yeniden başlar, /tmp/dur varken kapalı kalır
    "trap 'exit 0' TERM; while :; do if [ -e /tmp/dur ]; then sleep 0.2; else docker-entrypoint.sh postgres -c log_statement=all & wait $!; fi; done");
  kaplar.push(is.yeni);
  await hazirOlsun(is.yeni, "panel", "panel");
  const eskiAdres = `postgresql://${GIZLI.eskiRol}:${encodeURIComponent(GIZLI.eskiParola)}@${ESKI_SUNUCU}:${eskiKablo.port}/${GIZLI.eskiVt}?sslmode=require&channel_binding=require`;
  // İki satırı panelin derlemesi yazar; mühürlü yeni adresi de panel açar
  const { sonuc } = panelTarafi("satirlar", { AUTH_SECRET, TASIMA_ALICI: is.acik, DATABASE_URL_UNPOOLED: eskiAdres });
  is.panelAcar = (kutu) => {
    const a = panelTarafi("adres", { AUTH_SECRET, PANEL_DATABASE_URL_SIFRELI: kutu ?? "", DATABASE_URL: eskiAdres });
    if (a.hata || a.sonuc.yer !== "yeni") throw new Error(`Panel yeni adresi açamadı: ${a.hata ?? "eskisini seçti"}`);
    return a.sonuc.url;
  };
  let sunucu = is.yeni;
  if (yeniKablodan) {
    is.kablo = await kabloKur({ host: ipsi(is.yeni), port: 5432 });
    sunucu = `yeni-kablo.deneme.test:${is.kablo.port}`;
  }
  is.ortam = { YENI_SUNUCU: sunucu, KAPI: "veri.deneme.test:443", PANEL_ACIK_ANAHTAR: sonuc.acik, ESKI_ADRES_MUHURLU: sonuc.kutu };
  is.kurSonucu = await is.calistir("kur");
  is.bakim = (sql) => icinden(is.yeni, "bakim", "panel", sql);
  is.satirSayisi = () => Number(is.bakim("select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind in ('r', 'p') and n.nspname not in ('pg_catalog', 'information_schema', 'tasima') and n.nspname !~ '^pg_'"));
  is.temizMi = () => is.satirSayisi() === 0 && is.bakim("select count(*) from pg_largeobject_metadata") === "0" && is.bakim("select count(*) from pg_database where datname like 'tasima%'") === "0";
  return is;
}

/** `bicim`: fast (düzgün) ya da immediate (elektrik kesilmiş gibi) */
const durdur = (is, bicim = "fast") => docker("exec", "-u", "postgres", is.yeni, "sh", "-c", `touch /tmp/dur; pg_ctl stop -m ${bicim}`);
/** Panelin kendi rolüyle, hiçbir şeyi (sayacı da) değiştirmeyen bir yazma: "yazdı" ya da SQLSTATE */
const panelYazar = (is) => {
  const r = spawnSync("docker", ["exec", is.yeni, "psql", "-h", "127.0.0.1", "-U", "panel", "-d", "panel", "-XAtq", "-v", "VERBOSITY=sqlstate", "-c", "update public.branches set name = name where false; select 'yazdı'"], { encoding: "utf8" });
  return r.stdout.trim() || /ERROR:\s+(\w{5})/.exec(r.stderr)?.[1] || r.stderr;
};
async function yenidenBaslat(is, bicim) {
  durdur(is, bicim);
  docker("exec", is.yeni, "mv", "/tmp/dur", "/tmp/durdu");
  await hazirOlsun(is.yeni, "bakim", "panel");
}

/** Eski veritabanı şu an yazılabiliyor mu (panelin yeni bağlantısı gözüyle) */
async function eskiYazilir(kap) {
  const s = eskiSql(kap);
  try {
    await s`insert into public."Panel Dışı Tablo" ("değer") values ('sınama')`;
    return true;
  } catch (e) {
    if (e.code === "25006") return false;
    throw e;
  } finally {
    await s.end({ timeout: 1 });
  }
}

/** Sonraki bölüm için: bitmiş ve kullanılmış taşımadan sonra eskisi bilerek donuk kalır, onu görev açmaz */
async function eskiyiCoz(kap) {
  const s = eskiSql(kap);
  await s.unsafe("set default_transaction_read_only = off");
  await s.unsafe(`alter database "${GIZLI.eskiVt}" reset default_transaction_read_only`);
  await s.end();
}

/** Kopya sürerken çalışan panel: kısa işlemlerle ekler, değiştirir, siler. Donunca 25006 alır, sayar */
function yazici(kap) {
  const s = postgres(dogrudan(kap), { max: 3, idle_timeout: 2, onnotice: () => {} });
  const y = { yazilan: 0, donuk: 0, kopan: 0, baska: [], dur: false };
  const dongu = async (no) => {
    for (let i = 0; !y.dur; i += 1) {
      try {
        await s.begin(async (t) => {
          await t.unsafe(`insert into public."Panel Dışı Tablo" ("değer") values ('yazan ${no} ${i}')`);
          await t.unsafe(`update "Ek Şema"."sütunlar" set ucret = ucret + 1 where sira2 = ${(i % 400) + 1}`);
          if (i % 3 === 0) await t.unsafe(`delete from public."Panel Dışı Tablo" where id in (select id from public."Panel Dışı Tablo" where id > 4000 order by id limit 1)`);
        });
        y.yazilan += 1;
      } catch (e) {
        if (e.code === "25006") y.donuk += 1;
        else if (/^(57P01|CONNECTION|ECONN)/.test(e.code ?? "")) y.kopan += 1;
        else y.baska.push(`${e.code} ${e.message}`);
        await bekle(50);
      }
    }
  };
  y.bitti = Promise.all([dongu(1), dongu(2)]).then(() => s.end({ timeout: 2 }));
  y.durdur = () => ((y.dur = true), y.bitti);
  return y;
}

/**
 * Hiçbir çıktıda gizli, adres ya da sunucu adı yok; yeni sunucunun günlüğünde de düz parola yok. `komsu`: görev aynı sunucunun başka
 * veritabanlarına da bağlandı; onlar asıl veritabanını kopyalanmayan komşu diye bilerek adıyla sayar, yalnız o satır denetlenmez
 */
function sizintiDenetle(is, { komsu = false } = {}) {
  const cikti = komsu ? is.cikti.replace(/^.*veritabanı daha var ve kopyalanmaz: .*$/gm, "") : is.cikti;
  const durum = JSON.parse(docker("run", "--name", `${KOSU}-oku-${randomBytes(3).toString("hex")}`, "-v", `${is.durum}:/durum`, "postgres:18-alpine", "sh", "-c", "cat /durum/anahtar.json 2>/dev/null || echo '{}'"));
  const panel = is.panelAdresi ? new URL(is.panelAdresi).password : undefined;
  const gizliler = [GIZLI.eskiParola, encodeURIComponent(GIZLI.eskiParola), GIZLI.eskiRol, GIZLI.eskiVt, GIZLI.eskiAd, "deneme.test", is.yeni, durum.gizli ?? is.gizli, durum.ozel?.slice(6) ?? is.ozel, panel, ipsiYa(is.yeni)].filter(Boolean);
  dogru("görevin hiçbir çıktısında gizli, adres ya da sunucu adı yok", gizliler.filter((x) => cikti.includes(x)).length === 0, `${gizliler.filter((x) => cikti.includes(x)).length} tane göründü (sıra: ${gizliler.map((x, i) => (cikti.includes(x) ? i : "")).join(" ")})`);
  const gunluk = docker("logs", is.yeni) + execFileSync("sh", ["-c", `docker logs ${is.yeni} 2>&1`], { encoding: "utf8", maxBuffer: 1 << 28 });
  dogru("yeni sunucunun günlüğünde (bütün cümleler yazılıyken) düz parola yok", [panel, durum.gizli].filter(Boolean).every((x) => !gunluk.includes(x)) && gunluk.includes("create role"), "parola günlükte ya da günlük boş");
}
const ipsiYa = (kap) => {
  try {
    return ipsi(kap);
  } catch {
    return undefined;
  }
};

// ------------------------------------------------------------------------------------------------------------- bölümler

/** Günün bütün sırası: anahtar, kur, bak, yazılırken prova, yazılırken son, geri, yeniden son, panel kullanınca hiçbiri, kapat */
async function tam(surum, imajAdi, eski, kablo) {
  const is = await yeniOrtam(`tam${surum}`, imajAdi, kablo);
  dogru("anahtar: açık anahtar ve doğrulayıcı", /^acik1\./.test(is.acik) && is.anahtarSonucu.kod === 0, is.anahtarSonucu.cikti);
  dogru("kur: çıkış 0, yeniden başlatma isteniyor", is.kurSonucu.kod === 0 && /YENİDEN BAŞLATMA GEREKLİ.*max_connections/.test(is.kurSonucu.cikti), is.kurSonucu.cikti);
  is.panelAdresi = is.panelAcar(deger(is.kurSonucu.cikti, "PANEL_DATABASE_URL_SIFRELI"));
  suzgec.gizle(new URL(is.panelAdresi).password);
  const u = new URL(is.panelAdresi);
  dogru("kur: panel mühürlü adresini kendi koduyla açıyor", u.host === "veri.deneme.test:443" && u.username === "panel" && u.pathname === "/panel" && u.search === "?sslmode=verify-full" && u.password.length >= 40);
  await yenidenBaslat(is);
  const ikinci = await is.calistir("kur");
  const acilan = is.panelAcar(deger(ikinci.cikti, "PANEL_DATABASE_URL_SIFRELI"));
  dogru("kur yinelenince aynı adres, yeniden başlatma istenmez", ikinci.kod === 0 && acilan === is.panelAdresi && /Yeniden başlatma gerekmiyor/.test(ikinci.cikti), ikinci.cikti);
  const roller = is.bakim("select string_agg(rolname || ':' || rolsuper || ':' || rolcanlogin || ':' || rolcreatedb || ':' || rolcreaterole || ':' || rolbypassrls, ' ' order by rolname) from pg_roles where rolname !~ '^pg_'");
  dogru("roller: panel sıradan, bakım ve görev süper, kurucu girişe kapalı", roller === "bakim:true:true:false:false:false panel:false:true:false:false:false panel_ilk:true:false:true:true:true tasima:true:true:false:false:false", roller);
  const ag = docker("run", "--name", `${KOSU}-ag${surum}`, "--network", AG, "-e", `PGPASSWORD=${"x"}`, "postgres:18-alpine", "sh", "-c", `for r in bakim panel_ilk panel tasima; do psql -h ${is.yeni} -U $r -d panel -c 'select 1' >/dev/null 2>&1 && echo "$r girdi"; done; echo son`);
  dogru("parolasız roller ağdan giremiyor", ag === "son", ag);
  dogru("Coolify'ın sağlık sorusu ve yedeği `panel` ile çalışıyor", docker("exec", is.yeni, "sh", "-c", "psql -U panel -d panel -Atc 'SELECT 1' && pg_dump --format=custom --no-acl --no-owner --username panel panel | wc -c").startsWith("1\n"));

  const saklanan = icinden(eski, "bulut_yonetici", GIZLI.eskiVt, "select max(created_txid) from stock_ledger_periods");
  const bak = await is.calistir("bak");
  dogru("bak: sıralama uyarısı yok, noktalı ayarın değeri yazılmadı", !/UYARI/.test(bak.cikti) && !/değer 'tek'/.test(bak.cikti), bak.cikti);
  dogru("bak: engel görmedi, kanıtın prova olduğunu söylüyor", bak.kod === 0 && /^ENGEL GÖRÜLMEDİ \(\d+ tablo\)\. Bu bir kanıt değildir.*prova/.test(bak.son), bak.cikti);
  for (const [ne, kalip] of [
    ["sürüm", new RegExp(`Sürüm: PostgreSQL ${surum}\\.`)], ["saat dilimi", /TimeZone=GMT/], ["role yazılmış ayar", /DateStyle=ISO, DMY \(bizim rol, bu veritabanı\)/i], ["dışarıdaki şema", /Ek Şema: \d+ tablo.*panelin dışında, kopyalanır/],
    ["neon şemaları", /neon_auth: 1 tablo.*kopyalanmaz/], ["neon tablolarının adı", /neon_auth\.kullanicilar/], ["uzantılar", /citext .*hstore .*pg_trgm/], ["büyük nesneler", /3 büyük nesne/], ["yayın", /1 yayın/], ["özet görünüm", /3 özet görünüm/],
    ["satır güvenliği", /2 satır güvenliği kuralı/], ["göçler", /Uygulanmış göç: 16\d/], ["süper kullanıcı isteyen uzantı", /görev kendisi kurar: pg_stat_statements/], ["yerel", /sağlayıcı: c, sıralama: C(\.UTF-8)?, harf: C\.UTF-8/], ["saklanan işlem numarası", new RegExp(`en yüksek numara ${saklanan} \\(.*stock_ledger_opening_additions\\.created_txid, .*stock_ledger_periods\\.created_txid, .*stock_ledger_reseals\\.created_txid\\)`)],
    ["noktalı ayarın yalnız adı", /panel\.ornek \(değeri yazılmaz\)/], ["başka role verilmiş yetki", /Başka rollere verilmiş yetkiler taşınmaz.*: 1 tablo yetkisi/], ["kopyalanmayan komşu veritabanı", /\d veritabanı daha var ve kopyalanmaz: .*baska_uygulama \(\d/],
  ]) dogru(`bak söylüyor: ${ne}`, kalip.test(bak.cikti), bak.cikti);

  // Panelin derlemesi (canlı kipte) yeni veritabanını açmaya kalkarsa
  const derleme = () => panelTarafi("gecis", { ADRES: `postgres://panel:${u.password}@${ipsi(is.yeni)}:5432/panel?sslmode=disable`, DATABASE_URL_UNPOOLED: dogrudan(eski) });
  dogru("boş yeni veritabanıyla panelin derlemesi durur", /bitmiş bir taşıma yok/.test(derleme().hata));

  // Panel yazarken prova
  const y = yazici(eski);
  const prova = await is.calistir("prova");
  const provaYazilan = y.yazilan;
  dogru(`prova: panel yazarken eksiksiz (bu sırada ${provaYazilan} işlem yazıldı)`, prova.kod === 0 && /^EKSİKSİZ: \d+ tablo, \d+ satır, \d+ sayaç birebir aynı/.test(prova.son) && provaYazilan > 20 && !y.baska.length, `${prova.cikti}\n${y.baska.slice(0, 3)}`);
  yaz(`    ${prova.son}`);
  dogru("prova eskiyi dondurmadı", y.donuk === 0);
  const sayac = () => BigInt(is.bakim("select pg_snapshot_xmax(pg_current_snapshot())"));
  dogru("işlem sayacı satırlarda saklanan en yüksek numaranın ötesinde, ilerleme yazıldı", sayac() > BigInt(saklanan) && BigInt(saklanan) > BigInt(icinden(eski, "bulut_yonetici", GIZLI.eskiVt, "select pg_snapshot_xmax(pg_current_snapshot())")) && /İşlem sayacı ilerletildi/.test(prova.cikti), prova.cikti);
  // Stok dönemini silme denemesi, geri alınır. İkincisi tehlikenin kendisi: numarası tutan işlemde koruma susar
  const sil = (once) => {
    const r = spawnSync("docker", ["exec", is.yeni, "psql", "-U", "bakim", "-d", "panel", "-XAtq", "-v", "VERBOSITY=sqlstate", "-c", `begin; ${once} delete from public.stock_ledger_periods where status <> 'muhurlu'; rollback`], { encoding: "utf8" });
    return /ERROR:\s+(\w{5})/.exec(r.stderr)?.[1] ?? "silindi";
  };
  const [korunan, numarasiTutan] = [sil(""), sil("set local session_replication_role = replica; update public.stock_ledger_periods set created_txid = txid_current(); set local session_replication_role = origin;")];
  dogru(`stok dönemi yeni sunucuda silinemiyor (numarası tutan işlemde olsaydı: ${numarasiTutan})`, korunan === "23514" && numarasiTutan !== "23514", `${korunan} ${numarasiTutan}`);
  dogru("yalnız prova bitmişken panelin derlemesi durur", /bitmiş bir taşıma yok/.test(derleme().hata));
  const ayni = await is.calistir("prova", { KOSU: prova.kosu });
  dogru("aynı KOSU: hiçbir şey yapmaz, çıkış 0", ayni.kod === 0 && /daha önce çalıştı/.test(ayni.cikti) && !/Eski veritabanına bağlanıldı/.test(ayni.cikti), ayni.cikti);

  // Panel yazarken son
  const son = await is.calistir("son");
  dogru("son: eksiksiz, işaret kondu, eski donuk", son.kod === 0 && /^EKSİKSİZ: \d+ tablo, \d+ satır, \d+ sayaç birebir aynı$/.test(son.son) && /Bitiş işareti kondu/.test(son.cikti), son.cikti);
  yaz(`    ${son.son}`);
  await bekle(1500);
  const [yazilan, donuk] = [y.yazilan, y.donuk];
  await bekle(1500);
  dogru("eskisine artık yazılamıyor: yazan panel yalnız 25006 alıyor", y.yazilan === yazilan && y.donuk > donuk && !y.baska.length, `${y.yazilan - yazilan} ${y.donuk - donuk} ${y.baska.slice(0, 3)}`);
  await y.durdur();
  const [okur] = await eskiSql(eski)`select count(*)::int as n from branches`;
  dogru("donuk eski veritabanı okunabiliyor", okur.n > 0);
  // Kopyadan bağımsız ikinci göz: iki veritabanının pg_dump çıktısı (veri dahil) sıralanıp karşılaştırılır
  const [eskiDokum, yeniDokum] = [copyOzeti(is, "-h", ipsi(eski), "-U", GIZLI.eskiRol, GIZLI.eskiVt), copyOzeti(is, "-U", "bakim", "panel")];
  dogru(`bağımsız denetim: iki tarafın pg_dump verisi (${eskiDokum.satir} satır) sıralanınca birebir aynı`, eskiDokum.satir > 10_000 && eskiDokum.ozet === yeniDokum.ozet, JSON.stringify([eskiDokum, yeniDokum]));
  dogru("yeni veritabanında her şey panelin rolünün", is.bakim("select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname !~ '^(pg_|information_schema)' and c.relowner <> 'panel'::regrole and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype = 'e')") === "0");
  dogru("Neon'un nesneleri gelmedi", is.bakim("select count(*) from pg_namespace where nspname ~ '^neon'") === "0");
  const temizDurum = await is.calistir("durum");
  dogru("durum: son'dan beri eskisine yazılmadığını söylüyor", /DONUK.*`son`dan beri hiçbir şey yazılmamış/.test(temizDurum.son), temizDurum.cikti);
  // Dondurmayı atlayan bir yazma (havuzlu adresle bağlanan eski sürüm): sessiz kalmaz, yeri söylenir
  const atlayan = await atlayanAc(eski);
  await atlayan.unsafe(`insert into public."Panel Dışı Tablo" ("değer") values ('dondurmayı atladı')`);
  const kirliDurum = await is.calistir("durum");
  dogru("durum: son'dan sonra eskisine yazılanı tablosuyla söylüyor", /DİKKAT: ama `son`dan sonra ona YAZILMIŞ/.test(kirliDurum.son) && /sonradan yazılmış: tablo .*Panel Dışı Tablo/.test(kirliDurum.cikti), kirliDurum.cikti);
  await atlayan.unsafe(`delete from public."Panel Dışı Tablo" where "değer" = 'dondurmayı atladı'`);
  await atlayan.end();
  const silinmisDurum = await is.calistir("durum");
  dogru("durum: o yazı silinse de alınmış numarası iz bırakır, yalnız o söylenir", /YAZILMIŞ \(1 yerde/.test(silinmisDurum.son) && /sonradan yazılmış: sayaç .*Panel Dışı Tablo/.test(silinmisDurum.cikti), silinmisDurum.cikti);
  dogru("işlem sayacı eskisinin ötesinde", BigInt(is.bakim("select pg_snapshot_xmax(pg_current_snapshot())")) > BigInt(icinden(eski, "bulut_yonetici", GIZLI.eskiVt, "select pg_snapshot_xmax(pg_current_snapshot())")));
  const ayar = docker("exec", is.yeni, "psql", "-h", "127.0.0.1", "-U", "panel", "-d", "panel", "-Atc", `select current_setting('TimeZone') || '|' || current_setting('DateStyle') || '|' || current_setting('search_path') || '|' || current_setting('panel.ornek') || '|' || shobj_description(oid, 'pg_database') from pg_database where datname = 'panel'`);
  dogru("veritabanı ve rol ayarları, açıklama taşındı", ayar === `GMT|ISO, DMY|"Ek Şema", "$user", public|değer 'tek' "çift" \\ ters|Panelin 'eski' veritabanı`, ayar);

  // Bitmiş kopyanın üstüne yazılmaz
  for (const kip of ["prova", "son"]) {
    const r = await is.calistir(kip);
    dogru(`${kip}: bitmiş son varken reddedilir`, r.kod === 1 && /Son kopya zaten bitti/.test(r.son) && !(await eskiYazilir(eski)) && is.satirSayisi() > 100, r.cikti);
  }
  // Geri: işaret kalkar, eskisi açılır; sonra yeniden son
  const geri = await is.calistir("geri");
  dogru("geri: işaret kalktı, eskisine yeniden yazılabiliyor", geri.kod === 0 && /^GERİ ALINDI/.test(geri.son) && (await eskiYazilir(eski)) && is.bakim("select count(*) from tasima.kayit where sonuc = 'tamam' and kip = 'son'") === "0", geri.cikti);
  dogru("geri: panelin rolü yeni veritabanına yazamıyor", panelYazar(is) === "25006");
  dogru("geri iki kez zararsız", (await is.calistir("geri")).kod === 0 && (await eskiYazilir(eski)));
  const kapatErken = await is.calistir("kapat");
  dogru("kapat: panel kullanmadan kapatmaz", kapatErken.kod === 1 && /henüz kullanmıyor/.test(kapatErken.son), kapatErken.cikti);
  // Yeni veritabanındaki kopya elle değiştirilmişse silinmez
  is.bakim("update public.branches set name = name || ' '");
  const degisen = await is.calistir("son");
  dogru("değiştirilmiş kopya silinmez, eskisi dondurulmaz", degisen.kod === 1 && /değiştirilmiş/.test(degisen.son) && (await eskiYazilir(eski)) && is.satirSayisi() > 100, degisen.cikti);
  const son2 = await is.calistir("son", { DEGISEN_KOPYA: "sil" });
  dogru("bilerek istenince yeniden son: eksiksiz", son2.kod === 0 && /^EKSİKSİZ/.test(son2.son), son2.cikti);
  dogru("yeni son'dan sonra panelin rolü yeniden yazabiliyor", panelYazar(is) === "yazdı");

  // Panelin ilk derlemesi: kullanım işareti (yazmadan)
  dogru("bitmiş son varken panelin derlemesi geçer ve işaretler", derleme().sonuc === "basladi" && is.bakim("select count(*) from tasima.kullanim") === "1");
  dogru("panelin ikinci derlemesi de geçer", derleme().sonuc === "suruyor");
  // Geri tam karşılaştırırken panel yazar: ya onaylanmış kayıt görülür ve geri reddedilir ya da panel hiç onay almaz
  const yarisan = is.baslat("geri");
  const yazan = spawnSync("docker", ["exec", is.yeni, "sh", "-c", `for i in $(seq 400); do psql -U bakim -d panel -Atc "select 1 from pg_stat_activity where application_name like 'panel-tasima%' and state = 'active' and query like '%sha256%'" | grep -q 1 && break; done
    psql -h 127.0.0.1 -U panel -d panel -XAtq -c "insert into public.\\"Panel Dışı Tablo\\" (\\"değer\\") values ('geri yarışı') returning 'yazdı'"`], { encoding: "utf8" });
  const onay = /yazdı/.test(yazan.stdout);
  await yarisan.bitti;
  dogru("geri karşılaştırırken panel yazdı: geri reddedildi, panel yazmayı sürdürüyor, eskisi donuk", onay && yarisan.kod === 1 && panelYazar(is) === "yazdı" && !(await eskiYazilir(eski)) && is.bakim("select count(*) from tasima.kullanim") === "1", `${yazan.stdout} ${yazan.stderr}\n${yarisan.cikti}`);
  // Kaydı ve sayacı eski yerine: sonraki adım yazılmamış hâlin dönüşüdür
  is.bakim(`delete from public."Panel Dışı Tablo" where "değer" = 'geri yarışı'; select setval(pg_get_serial_sequence('public."Panel Dışı Tablo"', 'id'), pg_sequence_last_value(pg_get_serial_sequence('public."Panel Dışı Tablo"', 'id')::regclass) - 1)`);
  const geriYazilmamis = await is.calistir("geri");
  dogru("geri: panel yenisini açtı ama hiçbir şey yazmadıysa dönülür", geriYazilmamis.kod === 0 && (await eskiYazilir(eski)) && is.bakim("select count(*) from tasima.kullanim") === "0", geriYazilmamis.cikti);
  dogru("geri alınmışken panelin derlemesi durur, işaret konmaz", /bitmiş bir taşıma yok/.test(derleme().hata) && is.bakim("select count(*) from tasima.kullanim") === "0");
  const son3 = await is.calistir("son");
  dogru("üçüncü son: eksiksiz", son3.kod === 0, son3.cikti);
  await eskiyiCoz(eski);
  dogru("eskisi yeniden yazmaya açılmışsa panelin derlemesi durur, işaret konmaz", /salt okunur değil/.test(derleme().hata) && is.bakim("select count(*) from tasima.kullanim") === "0");
  await eskiSql(eski).unsafe(`alter database "${GIZLI.eskiVt}" set default_transaction_read_only = on`);
  dogru("eskisi yeniden donunca geçer", derleme().sonuc === "basladi");
  const goc = execFileSync("npx", ["tsx", "scripts/migrate.ts"], { cwd: KOK, env: { PATH: process.env.PATH, HOME: process.env.HOME, PANEL_DATABASE_URL: `postgres://panel:${u.password}@${ipsi(is.yeni)}:5432/panel?sslmode=disable` }, encoding: "utf8" });
  dogru("panelin göçleri yeni sunucuda, panelin rolüyle çalışıyor: hepsi zaten uygulanmış", /güncel \(16\d migration\)/.test(goc), goc);
  is.bakim(`insert into public."Panel Dışı Tablo" ("değer") values ('yeni panel yazdı')`);
  const once = is.bakim(`select count(*) from public."Panel Dışı Tablo"`);
  for (const [kip, kalip] of [["prova", /kullanıyor/], ["son", /kullanıyor/], ["kur", /kullanıyor/], ["geri", /bir şeyler değişti/]]) {
    const r = await is.calistir(kip, { DEGISEN_KOPYA: "sil" });
    dogru(`${kip}: panel yenisini kullanırken reddedilir, veri yerinde, eskisi donuk`, r.kod === 1 && kalip.test(r.son) && is.bakim(`select count(*) from public."Panel Dışı Tablo"`) === once && !(await eskiYazilir(eski)), r.cikti);
  }
  const durum = await is.calistir("durum");
  // Yarıda öldürülmüş bir geri panelin yazmasını kapalı bırakır: durum söyler, yinelenen geri reddederken açar
  is.bakim("alter role panel in database panel set default_transaction_read_only = on");
  const kapaliKalan = await is.calistir("durum");
  dogru("durum: panelin yazmasının kapalı kaldığını söylüyor", /panelin oraya yazması KAPALI/.test(kapaliKalan.son) && panelYazar(is) === "25006", kapaliKalan.cikti);
  const yinelenen = await is.calistir("geri");
  dogru("reddedilen geri panelin yazmasını yeniden açar", yinelenen.kod === 1 && panelYazar(is) === "yazdı" && !(await eskiYazilir(eski)), yinelenen.cikti);
  dogru("durum: nerede kalındığını söylüyor", durum.kod === 0 && /panel yeni veritabanını kullanıyor.*DONUK/.test(durum.son), durum.cikti);

  // Kapat
  const oku = (x) => docker("run", "--name", `${KOSU}-oku-${randomBytes(3).toString("hex")}`, "-v", `${is.durum}:/durum`, "postgres:18-alpine", "sh", "-c", x);
  const a = JSON.parse(oku("cat /durum/anahtar.json"));
  Object.assign(is, { gizli: a.gizli, ozel: a.ozel.slice(6) });
  dogru("/durum'daki dosyalar 0600", oku("find /durum -type f ! -perm 600 | wc -l").trim() === "0");
  const kapat = await is.calistir("kapat");
  const kalanDosya = oku("ls /durum | tr '\\n' ' '");
  dogru("kapat: rol ve gizliler silindi", kapat.kod === 0 && /^KAPANDI/.test(kapat.son) && is.bakim("select count(*) from pg_roles where rolname = 'tasima'") === "0" && !/anahtar|panel/.test(kalanDosya), `${kapat.cikti} ${kalanDosya}`);
  for (const kip of ["prova", "son", "kur", "geri", "anahtar"]) {
    const r = await is.calistir(kip);
    dogru(`kapandıktan sonra ${kip} hiçbir şey yapamaz`, r.kod !== 0 && /kapatılmış/.test(r.cikti), r.cikti);
  }
  dogru("kapandıktan sonra durum", /kapatılmış/.test((await is.calistir("durum")).son));
  dogru("panel hâlâ kendi adresiyle giriyor", docker("run", "--name", `${KOSU}-panel${surum}`, "--network", AG, "-e", `PGPASSWORD=${u.password}`, "postgres:18-alpine", "psql", "-h", is.yeni, "-U", "panel", "-d", "panel", "-Atc", "select 'girdi'") === "girdi");
  sizintiDenetle(is);
  await eskiyiCoz(eski);
}

/** Görevin karşılaştırmasından bağımsız: aynı pg_dump (18) iki tarafın da verisini döker, satırlar sıralanıp özetlenir */
function copyOzeti(is, ...baglanti) {
  const cikti = execFileSync("docker", ["exec", "-e", `PGPASSWORD=${GIZLI.eskiParola}`, is.yeni, "bash", "-c", `set -o pipefail; pg_dump --data-only --no-owner --exclude-schema='neon*' --exclude-schema=tasima --exclude-extension='neon*' --restrict-key=x "$@" | grep -v '^--' | LC_ALL=C sort > /tmp/dokum; wc -l < /tmp/dokum; sha256sum < /tmp/dokum`, "-", ...baglanti], { encoding: "utf8" });
  const [satir, ozet] = cikti.split("\n");
  return { satir: Number(satir), ozet };
}

const BOZULACAK = "bozulacak-satir-isareti";
/** Karşılaştırmanın gördükleri: her bozukluk tek tek, sonra yolda gerçekten bozulan bir bayt */
async function bozma(surum, imajAdi, eski, kablo) {
  const is = await yeniOrtam(`bozma${surum}`, imajAdi, kablo, { yeniKablodan: true, disk: true });
  await yenidenBaslat(is);
  await eskiSql(eski).unsafe(`insert into public."Panel Dışı Tablo" ("değer") values ('${BOZULACAK}')`);
  for (const kip of ["prova", "son"]) {
    is.kablo.degistir = [BOZULACAK, "Bozulacak"];
    const r = await is.calistir(kip);
    dogru(`${kip}: yolda değişen tek harf bulundu, kopya silindi, işaret yok`, r.kod === 1 && /^EKSİK: .*Panel Dışı Tablo/.test(r.son) && !is.kablo.degistir && is.temizMi() && is.bakim("select count(*) from tasima.kayit where sonuc = 'eksik'") !== "0", r.cikti);
    dogru(`${kip}: eskisine yazılabiliyor`, await eskiYazilir(eski));
  }
  const prova = await is.calistir("prova");
  dogru("bozulmamış kopya eksiksiz", prova.kod === 0, prova.cikti);
  const cikti = docker("run", "--name", `${KOSU}-bozucu${surum}`, "--network", AG, "-e", `YENI=${is.yeni}`, "-e", `SURUM=${surum}`, "-v", `${is.durum}:/durum:ro`, "-v", `${BURASI}:/gorev:ro`, imajAdi, "node", "/gorev/deneme/bozma.mjs");
  for (const x of cikti.split("\n").map((y) => JSON.parse(y))) dogru(`${x.ad}: ${x.farklar.length ? `${x.farklar.length} fark görüldü` : "fark yok"}`, x.tamam, x.farklar.join("\n"));
  sizintiDenetle(is);
}

/** Bağlantının koptuğu, sunucunun ve görevin kapandığı anlar: yeni veritabanı temiz, eskisi açık kalmalı */
async function kopma(surum, imajAdi, eski, kablo) {
  const is = await yeniOrtam(`kopma${surum}`, imajAdi, kablo);
  await yenidenBaslat(is);
  const sonuc = async (ad, r, { kod = 1, neden = /./ } = {}) => dogru(`${ad}: çıkış ${kod}, işaret yok, kopya silindi, eskisine yazılabiliyor`, r.kod === kod && neden.test(r.son) && is.temizMi() && is.bakim("select count(*) from tasima.kayit where kip = 'son' and sonuc = 'tamam'") === "0" && (await eskiYazilir(eski)), r.cikti);

  let koptu = kablo.sonraKopar(5e6);
  await sonuc("prova sırasında eski bağlantı koptu", await is.calistir("prova"));
  await koptu;

  let b = is.baslat("son");
  dogru("(dondurma görüldü)", await b.gor(/donduruldu/));
  koptu = kablo.sonraKopar(3e6);
  await koptu;
  await sonuc("son sırasında, dondurmadan sonra bağlantı koptu", await b.bitti);
  dogru("dondurmanın çözüldüğü yazıyor", /Dondurma çözüldü/.test(b.cikti), b.cikti);

  b = is.baslat("son");
  await b.gor(/boş ve hazır/);
  await kablo.sonraKopar(1);
  await sonuc("tam dondurulurken bağlantı koptu", await b.bitti);

  b = is.baslat("son");
  await b.gor(/donduruldu/);
  await kablo.sonraKopar(3e6, "kesik");
  await b.gor(/Dondurma çözülemedi/);
  await bekle(8000);
  dogru("eski sunucuya ulaşılamazken görev vazgeçmiyor", b.kod === undefined && !(await eskiYazilir(eski)), b.cikti);
  kablo.kip = "acik";
  await sonuc("eski sunucu bir süre yok oldu", await b.bitti);

  b = is.baslat("son", { SABIR_SN: "12" });
  await b.gor(/donduruldu/);
  await kablo.sonraKopar(3e6, "kesik");
  await b.bitti;
  dogru("eski sunucu geri gelmedi: çıkış 3 ve açıkça donuk kaldığı yazıyor", b.kod === 3 && /^YARIM KALDI/.test(b.son) && /geri/.test(b.cikti) && !(await eskiYazilir(eski)) && is.temizMi(), b.cikti);
  kablo.kip = "acik";
  const durum = await is.calistir("durum");
  dogru("durum donuk kaldığını söylüyor", /DONUK/.test(durum.son), durum.cikti);
  await sonuc("geri ile açıldı", await is.calistir("geri"), { kod: 0, neden: /GERİ ALINDI/ });

  b = is.baslat("son");
  await b.gor(/donduruldu/);
  await bekle(700);
  spawn("docker", ["stop", "-t", "100", b.kap], { stdio: "ignore" }); // Beklenmez: kablo bu süreçte, o durursa görev temizlik yapamazdı
  await sonuc("görev kapsayıcısı durduruldu", await b.bitti);

  // Eskisine ulaşamayan görev dakikalarca dener. O arada başka bir görev dondurup eksiksiz bitirirse eskisi bir daha açılmaz
  b = is.baslat("son", { SABIR_SN: "240" });
  await b.gor(/donduruldu/);
  await kablo.sonraKopar(3e6, "kesik");
  await b.gor(/Dondurma çözülemedi/);
  // İkinci görev kablodan geçmez, eski sunucuya doğrudan ulaşır
  const [gecit, kablosuz] = [is.gecit, { ESKI_ADRES_MUHURLU: gorev.muhurle(is.acik, "eski-adres", `postgresql://${GIZLI.eskiRol}:${encodeURIComponent(GIZLI.eskiParola)}@${ESKI_SUNUCU}:5432/${GIZLI.eskiVt}?sslmode=require`) }];
  is.gecit = ipsi(eski);
  const bekleyen = await is.calistir("son", kablosuz);
  dogru("ilk görev eskisini açmaya uğraşırken ikincisi başlamaz", bekleyen.kod === 1 && /başka bir taşıma görevi/.test(bekleyen.son), bekleyen.cikti);
  // İlkinin kilidi düşer (ağı kesilmiş gibi): ikincisi araya girebilir
  let araya = bekleyen;
  for (let i = 0; i < 6 && araya.kod !== 0; i += 1) {
    is.bakim("select pg_terminate_backend(pid) from pg_locks where locktype = 'advisory'");
    araya = await is.calistir("son", kablosuz);
  }
  is.gecit = gecit;
  kablo.kip = "acik";
  await b.bitti;
  const isaret = is.bakim("select count(*) from tasima.kayit where kip = 'son' and sonuc = 'tamam'");
  dogru(`araya giren görev (çıkış ${araya.kod}): bitmişse ilk görev eskisini açmaz ve kopyaya dokunmaz, bitmemişse eskisi açılır`, araya.kod === 0 ? isaret === "1" && !(await eskiYazilir(eski)) && is.satirSayisi() > 100 && b.kod === 1 && !/KALDIRILAMADI/.test(b.cikti) : isaret === "0" && (await eskiYazilir(eski)), `${b.cikti}\n${araya.cikti}`);
  dogru("(araya gerçekten girildi)", araya.kod === 0, araya.cikti);
  dogru("ikinci görevin kopyası geri ile bırakıldı", (await is.calistir("geri")).kod === 0 && (await eskiYazilir(eski)));

  // Görev temizlik yapamadan öldü
  b = is.baslat("son");
  await b.gor(/donduruldu/);
  await bekle(700);
  docker("kill", b.kap);
  await b.bitti;
  dogru("öldürülen görev eskisini donuk bırakır (beklenen)", !(await eskiYazilir(eski)));
  const ayni = await is.calistir("son", { KOSU: b.kosu });
  dogru("aynı KOSU ile yeniden başlayınca dokunmaz ama uyarır", ayni.kod === 0 && /DİKKAT: O koşu bitmeden kesilmiş/.test(ayni.cikti) && /KIP=geri/.test(ayni.cikti), ayni.cikti);
  dogru("durum yarıda kesileni ve donukluğu söylüyor", /DONUK/.test((await is.calistir("durum")).son));
  const prova = await is.calistir("prova");
  dogru("donuk eskiden prova: eksiksiz ya da açık ret, dondurmaya dokunmaz", !(await eskiYazilir(eski)) && (prova.kod === 0 || is.temizMi()), prova.cikti);
  const devam = await is.calistir("son");
  dogru("öldürülen görevden sonra yeni KOSU ile son: eksiksiz", devam.kod === 0 && /^EKSİKSİZ/.test(devam.son), devam.cikti);
  // İşareti kalkan kopya yerinde durur, bir sonraki koşu üstüne yazar: temizlik burada beklenmez
  const geri = await is.calistir("geri");
  dogru("geri", geri.kod === 0 && (await eskiYazilir(eski)), geri.cikti);

  b = is.baslat("son");
  await b.gor(/donduruldu/);
  await bekle(700);
  durdur(is, "immediate");
  await bekle(4000);
  docker("exec", is.yeni, "mv", "/tmp/dur", "/tmp/durdu");
  await b.bitti;
  await hazirOlsun(is.yeni, "bakim", "panel");
  dogru("yeni sunucu kopyanın ortasında çöktü: çıkış 1, eskisi açıldı, işaret yok", b.kod === 1 && (await eskiYazilir(eski)) && is.bakim("select count(*) from tasima.kayit where kip = 'son' and sonuc = 'tamam'") === "0", b.cikti);

  b = is.baslat("son", { SABIR_SN: "200" });
  await b.gor(/donduruldu/);
  docker("network", "disconnect", "-f", AG, b.kap);
  const t0 = Date.now();
  await bekle(100_000);
  docker("network", "connect", AG, b.kap);
  await b.bitti;
  dogru(`görevin ağı 100 sn yok oldu (paketler kayboldu, bağlantı kapanmadı): ${Math.round((Date.now() - t0) / 1000)} sn sonra bitti, çıkış ${b.kod}`, (b.kod === 1 && (await eskiYazilir(eski))) || (b.kod === 0 && /^EKSİKSİZ/.test(b.son)), b.cikti);
  if (b.kod === 0) await is.calistir("geri");
  // Ağı kesilen görevin yeni sunucudaki oturumu sunucu fark edene kadar kilidi tutar
  for (let i = 0; i < 40 && is.bakim("select count(*) from pg_locks where locktype = 'advisory'") !== "0"; i += 1) await bekle(5000);

  const son = await is.calistir("son");
  dogru("bütün bunlardan sonra son: eksiksiz", son.kod === 0 && /^EKSİKSİZ/.test(son.son), son.cikti);
  await is.calistir("geri");
  sizintiDenetle(is);
}

/** Eski veritabanı kota yüzünden hâlâ kapalı: her bağlantı denemesi onu yeniden uyandırıp kotadan yiyebilir, bu yüzden tek deneme */
async function kapali(surum, imajAdi, eski, kablo) {
  const is = await yeniOrtam(`kapali${surum}`, imajAdi, kablo);
  await yenidenBaslat(is);
  for (const [durum, kipler, kalip] of [["kapali", ["bak", "prova", "son"], /Eski veritabanı kapalı: kullanım kotası dolmuş/], ["kesik", ["prova"], /./]]) {
    for (const kip of kipler) {
      kablo.kip = durum;
      kablo.baglanti = 0;
      const r = await is.calistir(kip);
      dogru(`${durum === "kapali" ? "kotası dolmuş" : "ulaşılamayan"} sunucu, ${kip}: tek bağlantı denemesi, açık söz, hiçbir şey değişmedi`, r.kod === 1 && kalip.test(r.son) && kablo.baglanti === 1 && is.temizMi(), `${kablo.baglanti} deneme\n${r.cikti}`);
    }
  }
  kablo.kip = "acik";
  dogru("açılınca aynı görev çalışıyor", (await is.calistir("prova")).kod === 0);
  dogru("eskisine dokunulmadı", await eskiYazilir(eski));
  sizintiDenetle(is);
}

/** Yeni sunucunun diski: önceden az, sonra kopyanın ortasında dolan */
async function disk(surum, imajAdi, eski, kablo) {
  const is = await yeniOrtam(`disk${surum}`, imajAdi, kablo, { boyut: "1500m" });
  await yenidenBaslat(is);
  const doldurDisk = (mb) => docker("exec", is.yeni, "sh", "-c", `dd if=/dev/zero of=/var/lib/postgresql/dolgu bs=1M ${mb ? `count=${mb}` : ""} 2>/dev/null || true`);
  const bosaltDisk = () => docker("exec", is.yeni, "sh", "-c", ": > /var/lib/postgresql/dolgu");
  doldurDisk(700);
  const az = await is.calistir("son");
  dogru("yer azsa kopya hiç başlamaz, eskisi dondurulmaz", az.kod === 1 && /yer az/.test(az.son) && !/donduruldu/.test(az.cikti) && (await eskiYazilir(eski)), az.cikti);
  bosaltDisk();
  const b = is.baslat("son");
  await b.gor(/donduruldu/);
  doldurDisk();
  await b.bitti;
  dogru("kopyanın ortasında dolan disk: çıkış 1, eskisi açıldı", b.kod === 1 && (await eskiYazilir(eski)), b.cikti);
  bosaltDisk();
  await hazirOlsun(is.yeni, "bakim", "panel");
  dogru("yarım kopya işaretli değil", is.bakim("select count(*) from tasima.kayit where kip = 'son' and sonuc = 'tamam'") === "0");
  const son = await is.calistir("son");
  dogru("yer açılınca son: eksiksiz", son.kod === 0 && /^EKSİKSİZ/.test(son.son), son.cikti);
  await is.calistir("geri");
  sizintiDenetle(is);
}

/** Yanlış ve çakışan kullanımlar */
async function sinirda(surum, imajAdi, eski, kablo) {
  const is = await yeniOrtam(`sinirda${surum}`, imajAdi, kablo);
  const erken = await is.calistir("prova");
  dogru("kur'dan sonra yeniden başlatılmadan da prova çalışır ya da açıkça ister", erken.kod === 0 || /yeniden başlat/i.test(erken.son), erken.cikti);
  await yenidenBaslat(is);

  const birinci = is.baslat("son");
  await birinci.gor(/boş ve hazır/);
  const [ikinci, esKosu] = await Promise.all([is.calistir("prova"), is.calistir("son", { KOSU: birinci.kosu })]);
  await birinci.bitti;
  dogru("iki görev aynı anda: ikincisi reddedilir, birincisi eksiksiz biter", birinci.kod === 0 && ikinci.kod === 1 && /başka bir taşıma görevi/i.test(ikinci.son), `${birinci.cikti}\n${ikinci.cikti}`);
  dogru("aynı KOSU aynı anda ikinci kez: hiçbir şey yapmaz", esKosu.kod === 0 && /hiçbir şey yapılmadı/.test(esKosu.cikti), esKosu.cikti);
  await is.calistir("geri");

  const eksik = await is.calistir("prova", { ESKI_ADRES_MUHURLU: "", KOSU: "eksik-deger" });
  dogru("eksik değer: çıkış 2, adı söylenir", eksik.kod === 2 && /ESKI_ADRES_MUHURLU/.test(eksik.cikti), eksik.cikti);
  dogru("eksik değerle başlayan KOSU harcanmaz", (await is.calistir("bak", { KOSU: "eksik-deger" })).kod === 0);
  dogru("bilinmeyen kip: çıkış 2", (await is.calistir("sil")).kod === 2);
  const yabanci = await is.calistir("son", { ESKI_ADRES_MUHURLU: gorev.muhurle(gorev.anahtarCifti().acik, "eski-adres", "postgresql://a:b@c.deneme.test/d?sslmode=require") });
  dogru("başka anahtara mühürlenmiş adres: çıkış 2", yabanci.kod === 2 && /açılamadı/.test(yabanci.cikti), yabanci.cikti);

  // Sertifikası bu ada ait olmayan sunucuya parola gönderilmez
  const taklit = await is.calistir("bak", { ESKI_ADRES_MUHURLU: gorev.muhurle(is.acik, "eski-adres", `postgresql://x:yanlis-parola@taklit.deneme.test:${kablo.port}/d?sslmode=require`) }, ["--add-host", `taklit.deneme.test:${is.gecit}`]);
  dogru("sertifikası başka ada ait sunucuya bağlanmaz", taklit.kod === 1 && /sertifika|certificate/i.test(taklit.cikti) && !/password|parola/i.test(taklit.son), taklit.cikti);

  // Yeni veritabanında görevin koymadığı bir şey
  const bos = await yeniOrtam(`dolu${surum}`, imajAdi, kablo);
  await yenidenBaslat(bos);
  bos.bakim("create table public.baskasinin (a int); insert into public.baskasinin values (1)");
  const dolu = await bos.calistir("son");
  dogru("yeni veritabanında başkasının tablosu varsa silmez, başlamaz", dolu.kod === 1 && /koymadığı/.test(dolu.son) && bos.bakim("select a from public.baskasinin") === "1" && (await eskiYazilir(eski)), dolu.cikti);

  // Taşınamayacak bir uzantı
  docker("exec", eski, "sh", "-c", `u=$(pg_config --sharedir)/extension; printf "comment = 'x'\\ndefault_version = '1.0'\\n" > $u/yalniz_eskide.control; echo "create function yalniz_eski() returns int language sql as 'select 1';" > $u/yalniz_eskide--1.0.sql`);
  icinden(eski, "bulut_yonetici", GIZLI.eskiVt, "create extension yalniz_eskide schema public");
  const engel = await is.calistir("bak");
  dogru("bak: yeni sunucuda olmayan uzantıyı engel sayar", engel.kod === 1 && /^YAPILMADI: TAŞINAMAZ/.test(engel.son) && /yalniz_eskide/.test(engel.son), engel.cikti);
  const engelSon = await is.calistir("son");
  dogru("son: engel varken başlamaz, eskisi dondurulmaz", engelSon.kod === 1 && /yalniz_eskide/.test(engelSon.son) && (await eskiYazilir(eski)), engelSon.cikti);
  icinden(eski, "bulut_yonetici", GIZLI.eskiVt, "drop extension yalniz_eskide");

  // Saklanan işlem numarası ilerletilemeyecek kadar uzakta
  const donem = (deger) => icinden(eski, "bulut_yonetici", GIZLI.eskiVt, `set session_replication_role = replica; update stock_ledger_periods set created_txid = ${deger} where status = 'muhurlu' returning (select created_txid from stock_ledger_periods where status = 'muhurlu')`);
  const onceki = donem("9000000000000");
  for (const kip of ["bak", "prova", "son"]) {
    const uzak = await is.calistir(kip);
    dogru(`${kip}: saklanan işlem numarası çok uzaktaysa başlamaz, nedeni yazar`, uzak.kod === 1 && /işlem numarası \(9000000000000\)/.test(uzak.son) && (await eskiYazilir(eski)) && is.satirSayisi() > 100, uzak.cikti);
  }
  donem(onceki);

  // Başka sıralamayla kurulmuş eski veritabanı
  const komsuAdres = (vt) => ({ ESKI_ADRES_MUHURLU: gorev.muhurle(is.acik, "eski-adres", `postgresql://${GIZLI.eskiRol}:${encodeURIComponent(GIZLI.eskiParola)}@${ESKI_SUNUCU}:${kablo.port}/${vt}?sslmode=require`) });
  icinden(eski, "bulut_yonetici", "postgres", `create database "komsu_tr" owner "${GIZLI.eskiRol}" template template0 locale_provider icu icu_locale 'tr-TR'`);
  const turkce = await is.calistir("bak", komsuAdres("komsu_tr"));
  dogru("bak: sıralaması C olmayan veritabanında uyarır ve engel sayar", turkce.kod === 1 && /UYARI.*tr-TR/.test(turkce.cikti) && /İki sunucuda farklı: .*metin sıralaması/.test(turkce.son), turkce.cikti);
  const kabul = await is.calistir("bak", { ...komsuAdres("komsu_tr"), YEREL_FARKI: "kabul" });
  dogru("YEREL_FARKI=kabul: sıralama engel değil, not", /not: İki sunucuda farklı: .*metin sıralaması\. YEREL_FARKI=kabul ile bilerek geçildi/.test(kabul.cikti) && !/İki sunucuda/.test(kabul.son), kabul.cikti);

  // Yanlış adres: boş ya da başka uygulamanın veritabanı kusursuz kopyalanır, panel boş açılırdı
  icinden(eski, "bulut_yonetici", "postgres", `create database "komsu_baska" owner "${GIZLI.eskiRol}"`);
  for (const [ne, sql] of [["boş", "select 1"], ["başka uygulamanın", "create table musteriler as select g as id from generate_series(1, 50) g"], ["panelin ama boş", "create schema drizzle; create table drizzle.__drizzle_migrations as select 1 as id, 1700000000000 as created_at; create table users as select 1 as id; create table branches as select 1 as id; create table ingredients (id int)"]]) {
    icinden(eski, GIZLI.eskiRol, "komsu_baska", sql, "-h", "127.0.0.1", "sahip");
    for (const kip of ["bak", "prova", "son"]) {
      const r = await is.calistir(kip, komsuAdres("komsu_baska"));
      const acik = icinden(eski, GIZLI.eskiRol, "komsu_baska", "show default_transaction_read_only", "-h", "127.0.0.1", "sahip") === "off";
      dogru(`${ne} veritabanı, ${kip}: panelin değil der, dondurmaz, işaret koymaz`, r.kod === 1 && /panelin dolu veritabanı değil/.test(r.son) && acik && is.bakim("select count(*) from tasima.kayit where kip = 'son' and sonuc = 'tamam'") === "0", r.cikti);
    }
  }

  // Veritabanının sahibi değiliz: dondurma role yazılır
  icinden(eski, "bulut_yonetici", "postgres", `alter database "${GIZLI.eskiVt}" owner to bulut_yonetici`);
  const y = yazici(eski);
  const rolden = await is.calistir("son");
  await y.durdur();
  dogru("sahibi olmadığımız veritabanı: role yazılan ayarla donar, kopya eksiksiz", rolden.kod === 0 && /rol düzeyinde/.test(rolden.cikti) && !(await eskiYazilir(eski)) && y.donuk > 0, rolden.cikti);
  const rolGeri = await is.calistir("geri");
  dogru("geri: role yazılan ayar da kalkar", rolGeri.kod === 0 && (await eskiYazilir(eski)), rolGeri.cikti);
  icinden(eski, "bulut_yonetici", "postgres", `alter database "${GIZLI.eskiVt}" owner to "${GIZLI.eskiRol}"`);

  // Kopya sürerken eskisinin yapısı değişirse prova bunu söyler
  const p = is.baslat("prova");
  await p.gor(/boş ve hazır/);
  await bekle(1200);
  const s = eskiSql(eski);
  await s.unsafe("create table public.arada_gelen (a int)").catch((e) => yaz(e.message));
  await p.bitti;
  dogru("prova sürerken eskisine tablo eklendi: eksik der", p.kod === 1 && /arada_gelen/.test(p.son), p.cikti);
  await s.unsafe("drop table public.arada_gelen");
  await s.end();

  // Dondurmayı atlayan tek yazma, bağlantısı açık kalıyor: sunucunun yazma sayacı onu 10 saniyeye kadar geç işler, son yine de görmeli
  const a = is.baslat("son");
  await a.gor(/donduruldu/);
  const atlayan = await atlayanAc(eski);
  await atlayan.unsafe(`insert into public."Panel Dışı Tablo" ("değer") values ('kopya sürerken')`);
  await a.bitti;
  dogru("son sürerken dondurmayı atlayan tek yazma: EKSİK der, işaret koymaz, eskisini açar", a.kod === 1 && /^EKSİK: /.test(a.son) && is.bakim("select count(*) from tasima.kayit where kip = 'son' and sonuc = 'tamam'") === "0" && (await eskiYazilir(eski)), a.cikti);
  await atlayan.end();
  sizintiDenetle(is, { komsu: true });
}

/** Depodaki compose dosyasını yer tutucuları doldurarak çalıştırır */
function composeAc(dosya, ad, degerler, ek, ortam = {}) {
  let metin = readFileSync(join(BURASI, dosya), "utf8");
  for (const [k, v] of Object.entries(degerler)) metin = metin.replaceAll(`__${k}__`, v);
  const kalan = metin.split("\n").filter((x) => !x.startsWith("#")).join("\n").match(/__[A-Z0-9_]+__/g);
  if (kalan) throw new Error(`Doldurulmamış yer tutucu: ${kalan}`);
  const klasor = join(YER, ad);
  mkdirSync(klasor, { recursive: true });
  writeFileSync(join(klasor, "compose.yml"), metin);
  for (const x of Object.values(ek.services)) x.tmpfs = ["/var/lib/postgresql:size=16m"]; // Yoksa imaj buraya kalıcı, adsız bir birim açar
  writeFileSync(join(klasor, "ek.yml"), JSON.stringify(ek));
  const calistir = (...a) => execFileSync("docker", ["compose", "-p", `${KOSU}-${ad}`, "-f", join(klasor, "compose.yml"), "-f", join(klasor, "ek.yml"), ...a], { encoding: "utf8", env: { ...process.env, ...ortam }, stdio: ["ignore", "pipe", "pipe"] });
  calistir("up", "-d");
  const kap = calistir("ps", "-a", "-q").trim();
  kaplar.push(kap);
  return { kap, calistir, gunluk: () => execFileSync("sh", ["-c", `docker logs ${kap} 2>&1`], { encoding: "utf8" }), durumu: () => JSON.parse(docker("inspect", "-f", "{{json .State}}", kap)) };
}
async function olsun(kosul, sn = 60) {
  for (let i = 0; i < sn * 5; i += 1) {
    if (await kosul()) return true;
    await bekle(200);
  }
  return false;
}

/** compose.gorev.yml: dosya commit adresinden iner, özeti tutmazsa çalışmaz; bağlanmış dosya da olur; yeniden başlatma zararsız */
async function compose(imajAdi) {
  const dosya = readFileSync(join(BURASI, "gorev.mjs"));
  const ozet = createHash("sha256").update(dosya).digest("hex");
  const commit = "0123456789abcdef0123456789abcdef01234567";
  writeFileSync(join(YER, "sunucu.mjs"), `import https from "node:https"; import { readFileSync } from "node:fs";
    https.createServer({ key: readFileSync("/y/kapi.key"), cert: readFileSync("/y/kapi.crt") }, (i, c) => { console.log(i.url); if (i.url !== "/ornek/depo/${commit}/scripts/tasima/gorev.mjs") return c.writeHead(404).end(); c.end(readFileSync("/g/gorev.mjs")); }).listen(443);`);
  const sahte = `${KOSU}-sahte-depo`;
  docker("run", "-d", "--name", sahte, "--network", AG, "--network-alias", "raw.githubusercontent.com", "-v", `${YER}:/y:ro`, "-v", `${BURASI}:/g:ro`, imajAdi, "node", "/y/sunucu.mjs");
  kaplar.push(sahte);
  const degerler = { DEPO: "ornek/depo", COMMIT: commit, SHA256: ozet, VERITABANI_AGI: AG };
  // Yalnız provada: node'lu imaj ve sahte sunucunun CA'sı
  const ek = (baglar = []) => ({ services: { gorev: { image: imajAdi, environment: { SSL_CERT_FILE: "/ca.crt" }, volumes: [`${join(YER, "ca.crt")}:/ca.crt:ro`, ...baglar] } } });

  const a = composeAc("compose.gorev.yml", "is1", degerler, ek(), { KIP: "anahtar", KOSU: "c1" });
  dogru("dosya iniyor, özeti tutuyor, görev çalışıyor", await olsun(() => /^GOREV_ACIK_ANAHTAR=acik1\./m.test(a.gunluk())), a.gunluk());
  await bekle(1500);
  dogru("bitince kapsayıcı günlüğü okunsun diye açık kalıyor", a.durumu().Running);
  const acik = deger(a.gunluk(), "GOREV_ACIK_ANAHTAR");
  docker("restart", "-t", "20", a.kap);
  dogru("yeniden başlayınca aynı KOSU hiçbir şey yapmıyor", await olsun(() => /daha önce çalıştı/.test(a.gunluk())), a.gunluk());
  const t = Date.now();
  a.calistir("stop");
  dogru("durdurma hemen bitiyor", Date.now() - t < 8000, `${Date.now() - t} ms`);
  const a2 = composeAc("compose.gorev.yml", "is1", degerler, ek(), { KIP: "anahtar", KOSU: "c2" });
  dogru("yeni KOSU ile yeniden kurulan servis aynı anahtarı buluyor", (await olsun(() => /^GOREV_ACIK_ANAHTAR=/m.test(a2.gunluk()))) && deger(a2.gunluk(), "GOREV_ACIK_ANAHTAR") === acik, a2.gunluk());

  const b = composeAc("compose.gorev.yml", "is2", { ...degerler, SHA256: ozet.replace(/^./, (x) => (x === "0" ? "1" : "0")) }, ek(), { KIP: "anahtar", KOSU: "c1" });
  dogru("özeti tutmayan dosya çalıştırılmıyor", (await olsun(() => !b.durumu().Running)) && b.durumu().ExitCode !== 0 && /FAILED/.test(b.gunluk()) && !/Başladı|GOREV_/.test(b.gunluk()), b.gunluk());
  const c = composeAc("compose.gorev.yml", "is3", { ...degerler, COMMIT: commit.replaceAll("0", "f") }, ek(), { KIP: "anahtar", KOSU: "c1" });
  dogru("inmeyen dosya: durur, hiçbir şey çalışmaz", (await olsun(() => !c.durumu().Running)) && c.durumu().ExitCode !== 0 && !/Başladı|GOREV_/.test(c.gunluk()), c.gunluk());
  const e = composeAc("compose.gorev.yml", "is4", { ...degerler, COMMIT: commit.replaceAll("0", "f") }, ek([`${join(BURASI, "gorev.mjs")}:/gorev/gorev.mjs:ro`]), {});
  dogru("bağlanmış dosya indirilmeden çalışıyor; KOSU boşsa hiçbir şey yapmıyor", (await olsun(() => /KOSU/.test(e.gunluk()))) && !/GOREV_/.test(e.gunluk()), e.gunluk());
}

/** compose.kapi.yml: Traefik + HAProxy + panelin kendi bağlantısı */
async function kapi(imajAdi) {
  const is = await yeniOrtam("kapi", imajAdi, { port: 1 });
  await yenidenBaslat(is);
  const adres = is.panelAcar(deger(is.kurSonucu.cikti, "PANEL_DATABASE_URL_SIFRELI"));
  const { gizli } = JSON.parse(docker("run", "--name", `${KOSU}-oku-${randomBytes(3).toString("hex")}`, "-v", `${is.durum}:/durum:ro`, "postgres:18-alpine", "cat", "/durum/anahtar.json"));
  suzgec.gizle(gizli);
  suzgec.gizle(new URL(adres).password);
  writeFileSync(join(YER, "dinamik.yml"), "tls:\n  certificates:\n    - certFile: /y/kapi.crt\n      keyFile: /y/kapi.key\n");
  const soket = (process.env.DOCKER_HOST ?? "unix:///var/run/docker.sock").replace("unix://", "");
  const traefik = `${KOSU}-traefik`;
  docker("run", "-d", "--name", traefik, "--network", AG, "-v", `${soket}:/var/run/docker.sock:ro`, "-v", `${YER}:/y:ro`, process.env.TASIMA_TRAEFIK ?? "traefik:v3.7.19",
    "--providers.docker=true", "--providers.docker.exposedbydefault=false", `--providers.docker.constraints=Label(\`deneme\`,\`${KOSU}\`)`, "--providers.file.filename=/y/dinamik.yml", "--entrypoints.http.address=:80", "--entrypoints.https.address=:443", "--log.level=ERROR",
    // Canlıdaki gibi adı var; burada sertifika alamaz, dosyadaki sertifika kullanılır
    "--certificatesresolvers.letsencrypt.acme.httpchallenge.entrypoint=http", "--certificatesresolvers.letsencrypt.acme.caserver=http://127.0.0.1:9/", "--certificatesresolvers.letsencrypt.acme.storage=/acme.json");
  kaplar.push(traefik);
  const komsu = `${KOSU}-komsu`;
  docker("run", "-d", "--name", komsu, "--network", AG, "-l", `deneme=${KOSU}`, "-l", "traefik.enable=true", "-l", "traefik.http.routers.komsu.rule=Host(`komsu.deneme.test`)", "-l", "traefik.http.routers.komsu.entrypoints=https", "-l", "traefik.http.routers.komsu.tls=true", "-l", "traefik.http.services.komsu.loadbalancer.server.port=80", "traefik/whoami");
  kaplar.push(komsu);
  // Canlıdaki gibi: Traefik çoktan açık. Açılırken durmuş kapsayıcıları da tek tek okur, o sürede gelen haberi kaçırır
  const T = ipsi(traefik);
  const komsuAcik = () => {
    try {
      return /Hostname/.test(execFileSync("curl", ["-sS", "--noproxy", "*", "--cacert", join(YER, "ca.crt"), "--resolve", `komsu.deneme.test:443:${T}`, "https://komsu.deneme.test/"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
    } catch {
      return false;
    }
  };
  dogru("aynı 443'teki komşu site çalışıyor", await olsun(komsuAcik, 60));
  const k = composeAc("compose.kapi.yml", "kapi", { ALAN_ADI: "veri.deneme.test", VERITABANI_SUNUCUSU: is.yeni, VERITABANI_AGI: AG }, { services: { kapi: { labels: [`deneme=${KOSU}`] } } });
  dogru("kapı sağlıklı", await olsun(() => k.durumu().Health?.Status === "healthy"), k.gunluk());
  dogru("kapının ayarında uyarı yok", !/\[(WARNING|ALERT)\](?!.*(IP changed|UP\/READY|administratively READY))/.test(k.gunluk()), k.gunluk());
  const ortam = { ...process.env, NODE_EXTRA_CA_CERTS: join(YER, "ca.crt"), ADRES: adres, TRAEFIK: T, YANLIS_AD: "komsu.deneme.test", SUPER_PAROLA: gizli };
  const istemci = (ne) => {
    const s = spawn("npx", ["tsx", "scripts/tasima/deneme/kapi-istemci.ts", ne], { cwd: KOK, env: ortam });
    s.cikti = "";
    s.stdout.on("data", (x) => (s.cikti += x));
    s.stderr.on("data", (x) => (s.hatalar = (s.hatalar ?? "") + x));
    s.bitti = new Promise((r) => s.on("close", r));
    s.satirlar = () => s.cikti.split("\n").filter((x) => x.startsWith("{")).map((x) => JSON.parse(x));
    return s;
  };
  for (const ne of ["guvenlik", "islevler"]) {
    const s = istemci(ne);
    await s.bitti;
    const r = s.satirlar();
    dogru(`${ne}: ${r.length} deneme koştu`, r.length === (ne === "guvenlik" ? 17 : 7), s.hatalar);
    for (const x of r) dogru(x.ad, x.tamam, x.ayrinti);
  }
  // Panelin kendisi tek pakette: başka adresten gelmesi için kapsayıcıda koşar
  execFileSync("npx", ["esbuild", "scripts/tasima/deneme/kapi-istemci.ts", "--bundle", "--platform=node", `--outfile=${join(YER, "istemci.cjs")}`, "--log-level=error"], { cwd: KOK, stdio: "inherit" });
  const kapta = (ad, ...ne) => {
    const isim = `${KOSU}-${ad}`;
    const s = spawn("docker", ["run", "--rm", "--name", isim, "--network", AG, "-v", `${YER}:/y:ro`, "-v", `${join(BURASI, "deneme")}:/d:ro`, "-e", `ADRES=${adres}`, "-e", `TRAEFIK=${T}`, "-e", "NODE_EXTRA_CA_CERTS=/y/ca.crt", "--entrypoint", "node", imajAdi, ...ne]);
    kaplar.push(isim);
    const x = { cikti: "", bitti: new Promise((r) => s.on("close", r)), dur: () => docker("stop", "-t", "1", isim) };
    for (const akis of [s.stdout, s.stderr]) akis.on("data", (v) => (x.cikti += v));
    return x;
  };
  const adresler = Array.from({ length: 4 }, (_, i) => kapta(`coklu${i}`, "/y/istemci.cjs", "coklu"));
  await Promise.all(adresler.map((a) => a.bitti));
  dogru("dört adresten 180 bağlantı (veritabanına giden sınır 150): fazlası sırada bekler, hepsi yanıt alır", adresler.every((a) => /"tamam":true/.test(a.cikti)), adresler.map((a) => a.cikti).join("\n"));
  for (const [ne, kip] of [["TLS kurup susan", "tls"], ["parolada susan", "paket"]]) {
    const s = kapta(`saldirgan-${kip}`, "/d/saldirgan.mjs", kip, "400", "60", T);
    await bekle(6000);
    const p = istemci("kusatma");
    await p.bitti;
    const [x] = p.satirlar();
    dogru(`tek adresten ${ne} 400 bağlantı varken panel hemen bağlanıyor`, x?.tamam, `${x?.ayrinti} ${s.cikti.trim().split("\n").at(-1)}`);
    dogru(`tek adresten ${ne} 400 bağlantı varken komşu site açık`, komsuAcik());
    s.dur();
  }
  const gunluk = execFileSync("sh", ["-c", `docker logs --since ${k.durumu().StartedAt} ${is.yeni} 2>&1`], { encoding: "utf8", maxBuffer: 1 << 28 });
  dogru("kapıdan dönenler veritabanına hiç ulaşmadı", gunluk.includes("kapi_dene") && !/authentication failed|no password assigned|database "postgres"/.test(gunluk), gunluk.split("\n").filter((x) => /FATAL/.test(x)).join("\n"));
  const u = new URL(adres);
  // libpq 17 ve sonrası TLS'te "postgresql" uygulama adını söyler, Traefik onu tanımayıp bağlantıyı kapatır: psql 16 geçer, 18 geçmez. Panel
  // (postgres.js) söylemez; yedek ve bakım zaten kapıdan değil, sunucunun içinden yapılır
  const psql = (surum) => spawnSync("docker", ["run", "--rm", "--name", `${KOSU}-kapidan-psql${surum}`, "--network", AG, "--add-host", `veri.deneme.test:${T}`, "-e", `PGPASSWORD=${u.password}`, "-v", `${join(YER, "ca.crt")}:/ca.crt:ro`, `postgres:${surum}-alpine`, "psql", "host=veri.deneme.test port=443 user=panel dbname=panel sslmode=verify-full sslrootcert=/ca.crt", "-Atc", "select 'girdi'"], { encoding: "utf8" });
  dogru("libpq 16 da kapıdan geçiyor", psql(16).stdout.trim() === "girdi");
  dogru("(bilinen sınır) libpq 18 kapıdan geçmiyor", /application protocol/.test(psql(18).stderr));

  // Kesintiler: panel yazarken
  const olc = async (ad, yap, enCok) => {
    const s = istemci("kesinti");
    await olsun(() => /hazır/.test(s.cikti));
    await bekle(3000);
    await yap();
    await bekle(enCok);
    s.stdin.write("dur\n");
    await s.bitti;
    const r = s.satirlar().find((x) => x.ad === "kesinti");
    const o = JSON.parse(r?.ayrinti ?? "{}");
    dogru(`${ad}: en uzun kesinti ${(o.enUzunMs / 1000).toFixed(1)} sn, ${o.onaylanan} yazma onaylandı, ${o.dusen} tanesi hata aldı, onaylanandan kaybolan yok`, r?.tamam && o.enUzunMs < enCok, `${r?.ayrinti} ${s.hatalar ?? ""}`);
  };
  await olc("veritabanı yeniden başladı", () => yenidenBaslat(is), 12_000);
  await olc("veritabanı çöktü ve kalktı", () => yenidenBaslat(is, "immediate"), 15_000);
  const once = ipsi(is.yeni);
  await olc("veritabanının iç adresi değişti", async () => {
    docker("network", "disconnect", AG, is.yeni);
    const yerTutan = `${KOSU}-adres-tutan`;
    docker("run", "-d", "--name", yerTutan, "--network", AG, "postgres:18-alpine", "sleep", "600");
    kaplar.push(yerTutan);
    docker("network", "connect", AG, is.yeni);
  }, 32_000);
  dogru("(iç adres gerçekten değişti)", ipsi(is.yeni) !== once, once);
  await olc("kapı yeniden başladı", () => docker("restart", "-t", "2", k.kap), 25_000);
  durdur(is);
  await bekle(12_000);
  const bekleyen = istemci("kapaliyken");
  await bekleyen.bitti;
  dogru("(kapalıyken iki deneme koştu)", bekleyen.satirlar().length === 2, bekleyen.hatalar);
  for (const x of bekleyen.satirlar()) dogru(x.ad, x.tamam);
  dogru("veritabanı kapalıyken kapı sağlıklı sayılıyor, komşu site çalışıyor", k.durumu().Health.Status === "healthy" && komsuAcik());
  docker("exec", is.yeni, "mv", "/tmp/dur", "/tmp/durdu");
  await hazirOlsun(is.yeni, "bakim", "panel");
  dogru("kapının ve Traefik'in günlüğünde parola yok", ![u.password, gizli].some((x) => (k.gunluk() + docker("logs", traefik)).includes(x)));
}

/** 500 MB'lık veritabanı, iki sunucu da diskte: prova ve son ne kadar sürer, panel ne kadar yazamaz */
async function olcum(surum, imajAdi, _eski, _kablo, tls) {
  const eski = await eskiSunucu(surum, tls, { disk: true, ad: "olcum" });
  await eskiVeri(eski, surum);
  // Panelin büyüyen verisine benzer karışım: hareket satırları, JSON kayıtları, sıkışmayan ikili belgeler (fotoğraf)
  icinden(eski, GIZLI.eskiRol, GIZLI.eskiVt, `
    create table public.olcum_hareket (id bigserial primary key, sube text not null, urun integer not null, adet numeric(12, 3), tutar numeric(14, 2), aciklama text, zaman timestamptz not null default now());
    insert into public.olcum_hareket (sube, urun, adet, tutar, aciklama, zaman) select 'sube-' || i % 5, i % 900, (i % 77) / 7.0, i % 9999 * 1.13, 'Uydurma hareket ğüşıöç ' || md5(i::text), timestamptz '2025-01-01' + i * interval '17 seconds' from generate_series(1, 1300000) i;
    create index on public.olcum_hareket (sube, zaman); create index on public.olcum_hareket (urun);
    create table public.olcum_kayit (id serial primary key, govde jsonb);
    insert into public.olcum_kayit (govde) select jsonb_build_object('no', i, 'kalemler', (select jsonb_agg(jsonb_build_object('ad', md5((i * k)::text), 'adet', k)) from generate_series(1, 12) k)) from generate_series(1, 60000) i;
    create table public.olcum_belge (id serial primary key, icerik bytea);
    alter table public.olcum_belge alter icerik set storage external;
    insert into public.olcum_belge (icerik) select (select string_agg(sha256((i || '/' || k)::text::bytea), ''::bytea) from generate_series(1, 8000) k) from generate_series(1, 500) i;
    analyze;`, "-h", "127.0.0.1", "sahip");
  yaz(`    eski veritabanı: ${icinden(eski, "bulut_yonetici", GIZLI.eskiVt, "select pg_size_pretty(pg_database_size(current_database()))")}`);
  const kablo = await kabloKur({ host: ipsi(eski), port: 5432 }, tls);
  const is = await yeniOrtam(`olcum${surum}`, imajAdi, kablo, { disk: true });
  await yenidenBaslat(is);
  for (const kip of ["prova", "son"]) {
    const y = yazici(eski);
    let [sonYazma, kesintiBasi] = [y.yazilan, null];
    const izle = setInterval(() => {
      if (y.yazilan !== sonYazma) [sonYazma, kesintiBasi] = [y.yazilan, null];
      else kesintiBasi ??= Date.now();
    }, 100);
    const t = Date.now();
    const r = await is.calistir(kip);
    const sure = (Date.now() - t) / 1000;
    clearInterval(izle);
    await y.durdur();
    dogru(`${kip}: ${sure.toFixed(0)} sn; panel ${kip === "son" ? `son ${((Date.now() - (kesintiBasi ?? Date.now())) / 1000).toFixed(0)} saniyesinde yazamadı` : "hep yazabildi"}`, r.kod === 0 && /^EKSİKSİZ/.test(r.son), r.cikti);
    for (const x of r.cikti.split("\n").filter((z) => /^\[|^EKSİKSİZ/.test(z))) yaz(`      ${x}`);
  }
  await is.calistir("geri");
  kablo.kapat();
}

const HEPSI = { tam, bozma, kopma, kapali, disk, sinirda, olcum };
/** Eski sunucu istemeyen, sürüme bağlı olmayan bölümler */
const BIR_KEZ = { compose, kapi };

// --------------------------------------------------------------------------------------------------------------- giriş

async function ana() {
  yerVarMi();
  try {
    docker("network", "inspect", AG);
  } catch {
    docker("network", "create", AG);
  }
  const imajAdi = imaj();
  const tls = sertifikalar();
  const taniDisi = PARCALAR.find((p) => !HEPSI[p] && !BIR_KEZ[p]);
  if (taniDisi) throw new Error(`Bölüm yok: ${taniDisi}`);
  const kos = async (ad, f, ...degerler) => {
    bolum = ad;
    const [t, ilk] = [Date.now(), kaplar.length];
    console.log(`\n== ${bolum}`);
    yerVarMi();
    try {
      await f(...degerler);
    } catch (e) {
      dogru(`bölüm yarıda kaldı: ${String(e?.message ?? e).split("\n")[0].slice(0, 200)}`, false, e?.stack ?? e);
    }
    kaplariDurdur(ilk);
    console.log(`   (${Math.round((Date.now() - t) / 1000)} sn)`);
  };
  for (const p of PARCALAR.filter((x) => BIR_KEZ[x])) await kos(p, BIR_KEZ[p], imajAdi);
  const surumlu = PARCALAR.filter((x) => HEPSI[x]);
  for (const surum of surumlu.length ? SURUMLER : []) {
    bolum = `Postgres ${surum}`;
    console.log(`\n== Postgres ${surum}: eski sunucu`);
    const eski = await eskiSunucu(surum, tls);
    await eskiVeri(eski, surum);
    const kablo = await kabloKur({ host: ipsi(eski), port: 5432 }, tls);
    for (const p of surumlu) {
      // Yarıda kalmış bölüm eskisini donuk ya da kabloyu kapalı bırakmış olabilir
      Object.assign(kablo, { kip: "acik", kesmeBayti: Infinity, degistir: null });
      await eskiyiCoz(eski);
      await kos(`Postgres ${surum} · ${p}`, HEPSI[p], surum, imajAdi, eski, kablo, tls);
    }
    kablo.kapat();
    kaplariDurdur();
  }
}

ana().catch((e) => {
  yaz(e?.stack ?? e);
  sonuclar.push({ ad: `beklenmeyen hata: ${e.message}`, tamam: false });
}).finally(() => {
  kaplariDurdur();
  const dusen = sonuclar.filter((x) => !x.tamam);
  if (kitaplikDustu) yaz(`postgres kitaplığı ${kitaplikDustu} kez kapanan bağlantıya yazarken hata attı`);
  yaz(`\n${sonuclar.length - dusen.length}/${sonuclar.length} geçti${dusen.length ? `; düşen:\n${dusen.map((x) => `  ${x.ad}`).join("\n")}` : ""}`);
  process.exit(dusen.length ? 1 : 0);
});
