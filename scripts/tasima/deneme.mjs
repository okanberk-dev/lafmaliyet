// Veritabanı taşımasının provası: görevi (gorev.mjs) gerçek Postgres sunucularıyla baştan sona dener. Eski sunucu Neon'a benzetilir:
// süper kullanıcı olmayan sahip rol, zorunlu TLS, `neon` uzantısı ve şeması; içinde panelin bütün göçleri, başlangıç verisi, her
// tabloda uydurma satırlar ve sıra dışı nesneler (deneme/nesneler.sql) bulunur. `npm test` ve CI çalıştırmaz.
//
// Çalıştırma (Docker, openssl ve Node 24 ister; gizli ve gerçek adres istemez, internete yalnız imaj indirmek için çıkar):
//   node scripts/tasima/deneme.mjs                          hepsi (15 dakika kadar)
//   node scripts/tasima/deneme.mjs --surum=17 --parca=tam   tek sürüm, tek bölüm
// Bölümler: tam, bozma, kopma, kapali, disk, sinirda, olcum. `olcum` yalnız adıyla istenince koşar (500 MB veri).
// TASIMA_IMAJ: postgres:18-alpine + nodejs içeren hazır imaj (yoksa kurulur). Kapsayıcılar her koşuda yeni adla açılır, silinmez: sonunda
// yalnız durdurulur, verileri bellektedir.

import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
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
const PARCALAR = secenek("parca") ?? ["tam", "bozma", "kopma", "kapali", "disk", "sinirda"];
const KOSU = `lm-tasima-${new Date().toISOString().slice(5, 19).replace(/[-T:]/g, "")}-${randomBytes(2).toString("hex")}`;
const YER = mkdtempSync(join(process.env.TASIMA_YER ?? tmpdir(), `${KOSU}-`));
const AG = KOSU;

/** Uydurma gizliler: hiçbir çıktıda görünmemeli. Sınama yalnız sayısını yazar */
const GIZLI = { eskiParola: `uydurma/${randomBytes(9).toString("base64")}+'"?&%ğ`, eskiRol: `sahip_${randomBytes(3).toString("hex")}`, eskiVt: `eskivt_${randomBytes(3).toString("hex")}`, eskiAd: `ep-${randomBytes(3).toString("hex")}-uydurma` };
const ESKI_SUNUCU = `${GIZLI.eskiAd}.deneme.test`;

// Provanın kendi çıktısı da süzülür: hata iletileri komut satırını taşır
const suzgec = gorev.suzgecKur();
suzgec.gizle(GIZLI.eskiParola);
suzgec.ad(GIZLI.eskiRol, GIZLI.eskiVt, GIZLI.eskiAd);
const yaz = (x) => console.log(suzgec.suz(String(x)));

const bekle = (ms) => new Promise((r) => setTimeout(r, ms));
const docker = (...a) => execFileSync("docker", a, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28 }).trim();
const sonuclar = [];
const kaplar = [];
let bolum = "";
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
async function eskiSunucu(surum, tls, { disk = false } = {}) {
  const kap = `${KOSU}-eski${surum}`;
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
  icinden(kap, "bulut_yonetici", vt, `
    create schema neon; create extension neon schema neon; create table neon.ic_tablo (a int); insert into neon.ic_tablo values (1);
    create schema neon_auth authorization "${GIZLI.eskiRol}"; create table neon_auth.kullanicilar (id int); insert into neon_auth.kullanicilar values (1), (2);
    create extension pg_stat_statements; grant select on public.branches to baska_rol;
    alter database "${vt}" set "panel.ornek" = 'değer ''tek'' "çift" \\ ters';`);
  icinden(kap, GIZLI.eskiRol, vt, `alter database "${vt}" set search_path = "Ek Şema", "$user", public; alter database "${vt}" set timezone = 'GMT';
    alter role current_user in database "${vt}" set datestyle = 'ISO, DMY'; comment on database "${vt}" is 'Panelin ''eski'' veritabanı';`, "-h", "127.0.0.1", "sahip");
}

const dogrudan = (kap, vt = GIZLI.eskiVt) => `postgres://${GIZLI.eskiRol}:${encodeURIComponent(GIZLI.eskiParola)}@${ipsi(kap)}:5432/${vt}?sslmode=disable`;
const eskiSql = (kap, vt) => postgres(dogrudan(kap, vt), { max: 1, onnotice: () => {}, idle_timeout: 2 });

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
    const s = spawn("docker", ["run", "--name", kap, "--network", AG, "--add-host", `${ESKI_SUNUCU}:${this.gecit}`, ...(this.yeniKablo ? ["--add-host", `yeni-kablo.deneme.test:${this.gecit}`] : []), "-v", `${this.durum}:/durum`, "-v", `${join(YER, "ca.crt")}:/ca.crt:ro`,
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
  is.panelCifti = gorev.anahtarCifti();
  let sunucu = is.yeni;
  if (yeniKablodan) {
    is.kablo = await kabloKur({ host: ipsi(is.yeni), port: 5432 });
    sunucu = `yeni-kablo.deneme.test:${is.kablo.port}`;
  }
  is.ortam = { YENI_SUNUCU: sunucu, KAPI: "veri.deneme.test:443", PANEL_ACIK_ANAHTAR: is.panelCifti.acik, ESKI_ADRES_MUHURLU: gorev.muhurle(is.acik, "eski-adres", `postgresql://${GIZLI.eskiRol}:${encodeURIComponent(GIZLI.eskiParola)}@${ESKI_SUNUCU}:${eskiKablo.port}/${GIZLI.eskiVt}?sslmode=require&channel_binding=require`) };
  is.kurSonucu = await is.calistir("kur");
  is.bakim = (sql) => icinden(is.yeni, "bakim", "panel", sql);
  is.satirSayisi = () => Number(is.bakim("select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind in ('r', 'p') and n.nspname not in ('pg_catalog', 'information_schema', 'tasima') and n.nspname !~ '^pg_'"));
  is.temizMi = () => is.satirSayisi() === 0 && is.bakim("select count(*) from pg_largeobject_metadata") === "0" && is.bakim("select count(*) from pg_database where datname like 'tasima%'") === "0";
  return is;
}

/** `bicim`: fast (düzgün) ya da immediate (elektrik kesilmiş gibi) */
const durdur = (is, bicim = "fast") => docker("exec", "-u", "postgres", is.yeni, "sh", "-c", `touch /tmp/dur; pg_ctl stop -m ${bicim}`);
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

/** Hiçbir çıktıda gizli, adres ya da sunucu adı yok; yeni sunucunun günlüğünde de düz parola yok */
function sizintiDenetle(is) {
  const durum = JSON.parse(docker("run", "--name", `${KOSU}-oku-${randomBytes(3).toString("hex")}`, "-v", `${is.durum}:/durum`, "postgres:18-alpine", "sh", "-c", "cat /durum/anahtar.json 2>/dev/null || echo '{}'"));
  const panel = is.panelAdresi ? new URL(is.panelAdresi).password : undefined;
  const gizliler = [GIZLI.eskiParola, encodeURIComponent(GIZLI.eskiParola), GIZLI.eskiRol, GIZLI.eskiVt, GIZLI.eskiAd, "deneme.test", is.yeni, durum.gizli ?? is.gizli, durum.ozel?.slice(6) ?? is.ozel, panel, ipsiYa(is.yeni)].filter(Boolean);
  dogru("görevin hiçbir çıktısında gizli, adres ya da sunucu adı yok", gizliler.filter((x) => is.cikti.includes(x)).length === 0, `${gizliler.filter((x) => is.cikti.includes(x)).length} tane göründü (sıra: ${gizliler.map((x, i) => (is.cikti.includes(x) ? i : "")).join(" ")})`);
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
  is.panelAdresi = gorev.muhruAc(is.panelCifti.ozel, "yeni-adres", deger(is.kurSonucu.cikti, "PANEL_DATABASE_URL_SIFRELI"));
  const u = new URL(is.panelAdresi);
  dogru("kur: panelin adresi yalnız panelin anahtarıyla açılıyor", u.host === "veri.deneme.test:443" && u.username === "panel" && u.pathname === "/panel" && u.search === "?sslmode=verify-full" && u.password.length >= 40);
  await yenidenBaslat(is);
  const ikinci = await is.calistir("kur");
  const acilan = gorev.muhruAc(is.panelCifti.ozel, "yeni-adres", deger(ikinci.cikti, "PANEL_DATABASE_URL_SIFRELI") ?? "");
  dogru("kur yinelenince aynı adres, yeniden başlatma istenmez", ikinci.kod === 0 && acilan === is.panelAdresi && /Yeniden başlatma gerekmiyor/.test(ikinci.cikti), ikinci.cikti);
  const roller = is.bakim("select string_agg(rolname || ':' || rolsuper || ':' || rolcanlogin || ':' || rolcreatedb || ':' || rolcreaterole || ':' || rolbypassrls, ' ' order by rolname) from pg_roles where rolname !~ '^pg_'");
  dogru("roller: panel sıradan, bakım ve görev süper, kurucu girişe kapalı", roller === "bakim:true:true:false:false:false panel:false:true:false:false:false panel_ilk:true:false:true:true:true tasima:true:true:false:false:false", roller);
  const ag = docker("run", "--name", `${KOSU}-ag${surum}`, "--network", AG, "-e", `PGPASSWORD=${"x"}`, "postgres:18-alpine", "sh", "-c", `for r in bakim panel_ilk panel tasima; do psql -h ${is.yeni} -U $r -d panel -c 'select 1' >/dev/null 2>&1 && echo "$r girdi"; done; echo son`);
  dogru("parolasız roller ağdan giremiyor", ag === "son", ag);
  dogru("Coolify'ın sağlık sorusu ve yedeği `panel` ile çalışıyor", docker("exec", is.yeni, "sh", "-c", "psql -U panel -d panel -Atc 'SELECT 1' && pg_dump --format=custom --no-acl --no-owner --username panel panel | wc -c").startsWith("1\n"));

  const bak = await is.calistir("bak");
  dogru("bak: taşınabilir der", bak.kod === 0 && /^TAŞINABİLİR/.test(bak.son), bak.cikti);
  for (const [ne, kalip] of [
    ["sürüm", new RegExp(`Sürüm: PostgreSQL ${surum}\\.`)], ["saat dilimi", /TimeZone=GMT/], ["role yazılmış ayar", /DateStyle=ISO, DMY \(bizim rol, bu veritabanı\)/i], ["dışarıdaki şema", /Ek Şema: \d+ tablo.*panelin dışında, kopyalanır/],
    ["neon şemaları", /neon_auth: 1 tablo.*kopyalanmaz/], ["neon tablolarının adı", /neon_auth\.kullanicilar/], ["uzantılar", /citext .*hstore .*pg_trgm/], ["büyük nesneler", /3 büyük nesne/], ["yayın", /1 yayın/], ["özet görünüm", /3 özet görünüm/],
    ["satır güvenliği", /2 satır güvenliği kuralı/], ["göçler", /Uygulanmış göç: 16\d/], ["süper kullanıcı isteyen uzantı", /görev kendisi kurar: pg_stat_statements/], ["başka role verilmiş yetki", /Başka rollere verilmiş 1 tablo yetkisi/],
  ]) dogru(`bak söylüyor: ${ne}`, kalip.test(bak.cikti), bak.cikti);

  // Panel yazarken prova
  const y = yazici(eski);
  const prova = await is.calistir("prova");
  const provaYazilan = y.yazilan;
  dogru(`prova: panel yazarken eksiksiz (bu sırada ${provaYazilan} işlem yazıldı)`, prova.kod === 0 && /^EKSİKSİZ: \d+ tablo, \d+ satır, \d+ sayaç birebir aynı/.test(prova.son) && provaYazilan > 20 && !y.baska.length, `${prova.cikti}\n${y.baska.slice(0, 3)}`);
  yaz(`    ${prova.son}`);
  dogru("prova eskiyi dondurmadı", y.donuk === 0);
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
  if (surum === 18) dogru("bağımsız denetim: iki tarafın COPY satırları sıralanınca aynı", copyOzeti(eski, GIZLI.eskiRol, GIZLI.eskiVt) === copyOzeti(is.yeni, "bakim", "panel"));
  dogru("yeni veritabanında her şey panelin rolünün", is.bakim("select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname !~ '^(pg_|information_schema)' and c.relowner <> 'panel'::regrole and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype = 'e')") === "0");
  dogru("Neon'un nesneleri gelmedi", is.bakim("select count(*) from pg_namespace where nspname ~ '^neon'") === "0");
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
  dogru("geri iki kez zararsız", (await is.calistir("geri")).kod === 0 && (await eskiYazilir(eski)));
  const kapatErken = await is.calistir("kapat");
  dogru("kapat: panel kullanmadan kapatmaz", kapatErken.kod === 1 && /henüz kullanmıyor/.test(kapatErken.son), kapatErken.cikti);
  // Yeni veritabanındaki kopya elle değiştirilmişse silinmez
  is.bakim("update public.branches set name = name || ' '");
  const degisen = await is.calistir("son");
  dogru("değiştirilmiş kopya silinmez, eskisi dondurulmaz", degisen.kod === 1 && /değiştirilmiş/.test(degisen.son) && (await eskiYazilir(eski)) && is.satirSayisi() > 100, degisen.cikti);
  const son2 = await is.calistir("son", { DEGISEN_KOPYA: "sil" });
  dogru("bilerek istenince yeniden son: eksiksiz", son2.kod === 0 && /^EKSİKSİZ/.test(son2.son), son2.cikti);

  // Panelin ilk derlemesi: kullanım işareti (yazmadan)
  const kullan = `insert into tasima.kullanim (surum) select 'deneme' where exists (select 1 from tasima.kayit where kip = 'son' and sonuc = 'tamam' and bitti is not null) on conflict do nothing`;
  is.bakim(kullan);
  dogru("kullanım işareti bitmiş son varken konuyor", is.bakim("select count(*) from tasima.kullanim") === "1");
  const geriYazilmamis = await is.calistir("geri");
  dogru("geri: panel yenisini açtı ama hiçbir şey yazmadıysa dönülür", geriYazilmamis.kod === 0 && (await eskiYazilir(eski)) && is.bakim("select count(*) from tasima.kullanim") === "0", geriYazilmamis.cikti);
  is.bakim(kullan);
  dogru("bitmiş son yokken kullanım işareti konmuyor", is.bakim("select count(*) from tasima.kullanim") === "0");
  const son3 = await is.calistir("son");
  dogru("üçüncü son: eksiksiz", son3.kod === 0, son3.cikti);
  is.bakim(`${kullan}; insert into public."Panel Dışı Tablo" ("değer") values ('yeni panel yazdı')`);
  const once = is.bakim(`select count(*) from public."Panel Dışı Tablo"`);
  for (const [kip, kalip] of [["prova", /kullanıyor/], ["son", /kullanıyor/], ["kur", /kullanıyor/], ["geri", /bir şeyler değişti/]]) {
    const r = await is.calistir(kip, { DEGISEN_KOPYA: "sil" });
    dogru(`${kip}: panel yenisini kullanırken reddedilir, veri yerinde, eskisi donuk`, r.kod === 1 && kalip.test(r.son) && is.bakim(`select count(*) from public."Panel Dışı Tablo"`) === once && !(await eskiYazilir(eski)), r.cikti);
  }
  const durum = await is.calistir("durum");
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

function copyOzeti(kap, kullanici, vt) {
  return execFileSync("docker", ["exec", "-e", `PGPASSWORD=${GIZLI.eskiParola}`, "-e", "PGTZ=UTC", "-e", "PGDATESTYLE=ISO", kap, "bash", "-c", `set -o pipefail; pg_dump --data-only --no-owner --exclude-schema='neon*' --exclude-schema=tasima --exclude-extension='neon*' --restrict-key=x -U ${kullanici} ${vt} | grep -v '^--' | LC_ALL=C sort | sha256sum`], { encoding: "utf8" });
}

const BOZULACAK = "bozulacak-satir-isareti";
/** Karşılaştırmanın gördükleri: her bozukluk tek tek, sonra yolda gerçekten bozulan bir bayt */
async function bozma(surum, imajAdi, eski, kablo) {
  const is = await yeniOrtam(`bozma${surum}`, imajAdi, kablo, { yeniKablodan: true });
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
  dogru("iki görev aynı anda: ikincisi reddedilir, birincisi eksiksiz biter", birinci.kod === 0 && ikinci.kod === 1 && /başka bir görev/i.test(ikinci.son), `${birinci.cikti}\n${ikinci.cikti}`);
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
  sizintiDenetle(is);
}

const HEPSI = { tam, bozma, kopma, kapali, disk, sinirda };

// --------------------------------------------------------------------------------------------------------------- giriş

async function ana() {
  docker("network", "create", AG);
  const imajAdi = imaj();
  const tls = sertifikalar();
  for (const surum of SURUMLER) {
    bolum = `Postgres ${surum}`;
    console.log(`\n== Postgres ${surum}: eski sunucu`);
    const eski = await eskiSunucu(surum, tls);
    await eskiVeri(eski, surum);
    const kablo = await kabloKur({ host: ipsi(eski), port: 5432 }, tls);
    for (const p of PARCALAR) {
      if (!HEPSI[p]) throw new Error(`Bölüm yok: ${p}`);
      bolum = `Postgres ${surum} · ${p}`;
      const t = Date.now();
      console.log(`\n== ${bolum}`);
      await HEPSI[p](surum, imajAdi, eski, kablo, tls);
      console.log(`   (${Math.round((Date.now() - t) / 1000)} sn)`);
    }
    kablo.kapat();
  }
}

ana().catch((e) => {
  yaz(e?.stack ?? e);
  sonuclar.push({ ad: `beklenmeyen hata: ${e.message}`, tamam: false });
}).finally(() => {
  if (!process.env.TASIMA_ACIK_KALSIN) for (const k of kaplar) try { docker("stop", "-t", "1", k); } catch { /* zaten durmuş */ }
  const dusen = sonuclar.filter((x) => !x.tamam);
  if (kitaplikDustu) yaz(`postgres kitaplığı ${kitaplikDustu} kez kapanan bağlantıya yazarken hata attı`);
  yaz(`\n${sonuclar.length - dusen.length}/${sonuclar.length} geçti${dusen.length ? `; düşen:\n${dusen.map((x) => `  ${x.ad}`).join("\n")}` : ""}`);
  process.exit(dusen.length ? 1 : 0);
});
