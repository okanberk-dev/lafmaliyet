// Hangi veritabanı (src/server/db/adres.ts; docs/DEPLOY.md § 4 › Veritabanının adresi): kararı tek yer verir. Panel, göçler ve
// betikler aynı veritabanını görür; yeni adres varken eskisine sessizce dönülmez. Kaynak taraması: adres değişkenlerini
// başka hiçbir dosya okumaz.
// Çalıştırma: npx tsx --test tests/veritabani-adresi.test.ts

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { inspect } from "node:util";
import { test } from "node:test";

import ts from "typescript";

import { muhurle, panelAnahtari } from "../src/lib/muhurlu-kutu";
import { createDb } from "../src/server/db";
import { AdresHatasi, adresTanimli, islemAdresi, panelAdresi, veritabaniYeri, yalnizBuAdres } from "../src/server/db/adres";

const KOK = join(__dirname, "..");
const GIZLI = "deneme-icin-uydurma-en-az-otuz-iki-karakter-0123456789";
const HAVUZLU = "postgres://eskikisi:eski-uydurma@eski-pooler.deneme.test/eskidb?sslmode=require";
const DOGRUDAN = "postgres://eskikisi:eski-uydurma@eski.deneme.test/eskidb?sslmode=require";
const YENI = "postgres://panel:yeni-uydurma@veri.deneme.test:443/panel?sslmode=verify-full";
const BASKA_YENI = "postgres://panel:baska-uydurma@baska.deneme.test:443/panel?sslmode=verify-full";
const ESKI_ORTAM = { DATABASE_URL: HAVUZLU, DATABASE_URL_UNPOOLED: DOGRUDAN, POSTGRES_URL: HAVUZLU };
const muhurlu = (adres = YENI, gizli = GIZLI) => muhurle(panelAnahtari(gizli).acik, "yeni-adres", adres);

/** Hata açık bir ayar hatasıdır ve hiçbir adresi, parolayı ya da kutuyu taşımaz */
const ayarHatasi = (ad: string, gizliler: string[], ileti: RegExp) => (e: unknown) => {
  assert.ok(e instanceof AdresHatasi, `${ad}: AdresHatasi bekleniyordu`);
  assert.equal(e.code, "VERITABANI_ADRESI_YOK", ad);
  assert.match(e.message, ileti, ad);
  const yazi = inspect(e, { depth: 6 });
  const sizan = gizliler.filter((g) => g && yazi.includes(g)).length;
  assert.equal(sizan, 0, `${ad}: hata ${sizan} gizli değer taşıyor`);
  return true;
};

test("yeni adres yoksa bugünkü gibi: panel havuzlu adresi, göç ve betikler havuzsuz adresi kullanır", () => {
  assert.deepEqual(panelAdresi(ESKI_ORTAM), { url: HAVUZLU, yer: "eski" });
  assert.deepEqual(islemAdresi(ESKI_ORTAM), { url: DOGRUDAN, yer: "eski" });
  assert.deepEqual(panelAdresi({ POSTGRES_URL: HAVUZLU }), { url: HAVUZLU, yer: "eski" });
  assert.deepEqual(islemAdresi({ DATABASE_URL: HAVUZLU }), { url: HAVUZLU, yer: "eski" });
  assert.deepEqual(islemAdresi({ POSTGRES_URL: HAVUZLU }), { url: HAVUZLU, yer: "eski" });
  // Panel havuzsuz adresi hiç kullanmaz: yalnız o verilmişse adres yok sayılır (bugünkü gibi)
  assert.equal(panelAdresi({ DATABASE_URL_UNPOOLED: DOGRUDAN }), null);
  assert.equal(panelAdresi({}), null);
  assert.equal(islemAdresi({}), null);
  assert.equal(veritabaniYeri(ESKI_ORTAM), "eski");
  assert.equal(veritabaniYeri({}), "eski");
});

test("taşıma sürerken panel eskisine havuzsuz bağlanır: havuzlayıcı (PgBouncer 1.26+) dondurmayı istemciler için geri alıyor", () => {
  const tasima = { ...ESKI_ORTAM, TASIMA_ALICI: "acik1.deneme" };
  assert.deepEqual(panelAdresi(tasima), { url: DOGRUDAN, yer: "eski" });
  assert.deepEqual(islemAdresi(tasima), { url: DOGRUDAN, yer: "eski" });
  assert.deepEqual(panelAdresi({ ...tasima, TASIMA_ALICI: " " }), { url: HAVUZLU, yer: "eski" }, "boş değer verilmemiş sayılır");
  assert.deepEqual(panelAdresi({ ...tasima, DATABASE_URL_UNPOOLED: "" }), { url: HAVUZLU, yer: "eski" }, "havuzsuz adres yoksa panel yine açılır");
  assert.deepEqual(panelAdresi({ ...tasima, PANEL_DATABASE_URL: YENI }), { url: YENI, yer: "yeni" }, "yeni adres hep öne geçer");
});

test("yeni adres varsa panel de göçler de yalnız onu kullanır; Neon'un havuzsuz adresi yok sayılır", () => {
  for (const ortam of [
    { ...ESKI_ORTAM, PANEL_DATABASE_URL: YENI },
    { ...ESKI_ORTAM, PANEL_DATABASE_URL_SIFRELI: muhurlu(), AUTH_SECRET: GIZLI },
    { PANEL_DATABASE_URL: YENI },
    // Düz adres mühürlüden önce gelir (panel kendi sunucusuna taşındığında); mühürlü kutu o zaman hiç açılmaz
    { ...ESKI_ORTAM, PANEL_DATABASE_URL: YENI, PANEL_DATABASE_URL_SIFRELI: muhurlu(BASKA_YENI), AUTH_SECRET: GIZLI },
    { ...ESKI_ORTAM, PANEL_DATABASE_URL: YENI, PANEL_DATABASE_URL_SIFRELI: "bozuk" },
  ]) {
    assert.deepEqual(panelAdresi(ortam), { url: YENI, yer: "yeni" });
    assert.deepEqual(islemAdresi(ortam), { url: YENI, yer: "yeni" }, "göç panelle aynı veritabanında");
    assert.equal(veritabaniYeri(ortam), "yeni");
    assert.equal(adresTanimli(ortam), true);
  }
});

test("boş ve yalnız boşluk olan değer verilmemiş sayılır", () => {
  for (const bos of ["", " ", "\n"]) {
    assert.deepEqual(panelAdresi({ ...ESKI_ORTAM, PANEL_DATABASE_URL: bos, PANEL_DATABASE_URL_SIFRELI: bos }), { url: HAVUZLU, yer: "eski" });
    assert.deepEqual(panelAdresi({ DATABASE_URL: bos, POSTGRES_URL: HAVUZLU }), { url: HAVUZLU, yer: "eski" });
    assert.deepEqual(islemAdresi({ DATABASE_URL_UNPOOLED: bos, DATABASE_URL: HAVUZLU }), { url: HAVUZLU, yer: "eski" });
    assert.equal(veritabaniYeri({ PANEL_DATABASE_URL: bos, PANEL_DATABASE_URL_SIFRELI: bos }), "eski");
    assert.equal(adresTanimli({ DATABASE_URL: bos, PANEL_DATABASE_URL: bos }), false);
  }
  assert.equal(adresTanimli({ POSTGRES_URL: HAVUZLU }), true);
  assert.equal(adresTanimli({ PANEL_DATABASE_URL_SIFRELI: "bozuk" }), true, "açılamayan adres de tanımlıdır: derleme atlanmaz, hatayla durur");
  // Yapıştırırken araya giren boşluk adresi bozmaz
  assert.equal(panelAdresi({ PANEL_DATABASE_URL: ` ${YENI}\n` })?.url, YENI);
});

test("açılamayan yeni adres açık hatadır: eski veritabanına sessizce dönülmez", () => {
  const baskaGizli = `${GIZLI}-degisti`;
  const kutu = muhurlu();
  const gizliler = ["eski-uydurma", "yeni-uydurma", "deneme.test", kutu, GIZLI, baskaGizli];
  const durumlar: [string, Record<string, string>, RegExp][] = [
    ["AUTH_SECRET değişmiş", { PANEL_DATABASE_URL_SIFRELI: kutu, AUTH_SECRET: baskaGizli }, /PANEL_DATABASE_URL_SIFRELI açılamadı.*AUTH_SECRET/],
    ["AUTH_SECRET yok", { PANEL_DATABASE_URL_SIFRELI: kutu }, /PANEL_DATABASE_URL_SIFRELI açılamadı.*AUTH_SECRET/],
    ["bozuk kutu", { PANEL_DATABASE_URL_SIFRELI: kutu.slice(0, -6), AUTH_SECRET: GIZLI }, /PANEL_DATABASE_URL_SIFRELI açılamadı/],
    ["düz adres yanlış yere yazılmış", { PANEL_DATABASE_URL_SIFRELI: YENI, AUTH_SECRET: GIZLI }, /PANEL_DATABASE_URL_SIFRELI açılamadı/],
    ["başka amaca mühürlü", { PANEL_DATABASE_URL_SIFRELI: muhurle(panelAnahtari(GIZLI).acik, "eski-adres", YENI), AUTH_SECRET: GIZLI }, /PANEL_DATABASE_URL_SIFRELI açılamadı/],
    ["kutudan adres çıkmıyor", { PANEL_DATABASE_URL_SIFRELI: muhurlu("deneme"), AUTH_SECRET: GIZLI }, /PANEL_DATABASE_URL_SIFRELI anlaşılmadı/],
  ];
  for (const [ad, ek, ileti] of durumlar) {
    const ortam = { ...ESKI_ORTAM, ...ek };
    for (const [is, oku] of [["panel", () => panelAdresi(ortam)], ["göç", () => islemAdresi(ortam)]] as const) {
      assert.throws(oku, ayarHatasi(`${ad} (${is})`, gizliler, ileti), `${ad} (${is})`);
    }
    assert.equal(veritabaniYeri(ortam), "yeni", `${ad}: seçilen yer yine yenisi`);
  }
});

test("anlaşılmayan düz adres de hatadır: eksik parça Neon'un PG* değişkenlerinden tamamlanmaz", () => {
  // postgres.js eksik sunucu, kullanıcı, parola ve veritabanını PGHOST, PGUSER, PGPASSWORD, PGDATABASE'den alır; Vercel'de bunlar Neon'undur
  for (const [ad, adres] of [
    ["adres değil", "veri.deneme.test"],
    ["başka veritabanı türü", "mysql://panel:yeni-uydurma@veri.deneme.test/panel"],
    ["sunucusu yok", "postgres:///panel"],
    ["kullanıcısı yok", "postgres://veri.deneme.test:443/panel"],
    ["parolası yok", "postgres://panel@veri.deneme.test:443/panel"],
    ["veritabanı adı yok", "postgres://panel:yeni-uydurma@veri.deneme.test:443"],
    ["veritabanı adı boş", "postgres://panel:yeni-uydurma@veri.deneme.test:443/"],
  ] as const) {
    assert.throws(() => panelAdresi({ ...ESKI_ORTAM, PANEL_DATABASE_URL: adres }), ayarHatasi(ad, ["yeni-uydurma", "deneme.test"], /PANEL_DATABASE_URL anlaşılmadı/), ad);
  }
  // Bu bilgisayardaki deneme veritabanı parolasız olabilir
  assert.equal(panelAdresi({ PANEL_DATABASE_URL: "postgres://postgres@localhost/deneme" })?.yer, "yeni");
  assert.equal(panelAdresi({ PANEL_DATABASE_URL: "postgresql://postgres@127.0.0.1:5433/deneme" })?.yer, "yeni");
});

test("betiklerde kabukta verilen adres .env.local'dakinden önce gelir, içindeki yeni adresten de", () => {
  const kabuk = { DATABASE_URL: "postgres://postgres:postgres@localhost/deneme" };
  const dosya = { ...ESKI_ORTAM, PANEL_DATABASE_URL: YENI };
  // process.env, .env.local okununca ikisinin birleşimidir
  assert.deepEqual(islemAdresi(kabuk, { ...dosya, ...kabuk }), { url: kabuk.DATABASE_URL, yer: "eski" });
  assert.deepEqual(islemAdresi({}, dosya), { url: YENI, yer: "yeni" });
  assert.equal(islemAdresi({ DATABASE_URL: "" }, {}), null);
  // Kabukta verilen kutunun anahtarı .env.local'da olabilir
  const kutuKabuk = { PANEL_DATABASE_URL_SIFRELI: muhurlu() };
  assert.deepEqual(islemAdresi(kutuKabuk, { ...kutuKabuk, AUTH_SECRET: GIZLI }), { url: YENI, yer: "yeni" });
});

test("panelin bağlantısı aynı kararı kullanır; adres yoksa bugünkü açık hata", () => {
  const onceki = { ...process.env };
  const kur = (ek: Record<string, string>) => Object.assign(process.env, { ...yalnizBuAdres(""), AUTH_SECRET: GIZLI, ...ek });
  try {
    // İstemci tembel: bağlantı açılmaz
    const secenek = () => {
      const { host, port, database, ssl } = createDb().$client.options;
      return { host: [...host], port: [...port], database, ssl };
    };
    kur({ ...ESKI_ORTAM, PANEL_DATABASE_URL_SIFRELI: muhurlu() });
    assert.deepEqual(secenek(), { host: ["veri.deneme.test"], port: [443], database: "panel", ssl: "verify-full" });
    kur(ESKI_ORTAM);
    assert.deepEqual(secenek(), { host: ["eski-pooler.deneme.test"], port: [5432], database: "eskidb", ssl: "verify-full" });
    kur({ ...ESKI_ORTAM, PANEL_DATABASE_URL_SIFRELI: muhurlu(YENI, `${GIZLI}-degisti`) });
    assert.throws(() => createDb(), AdresHatasi, "açılamayan adresle eskiye bağlanılmaz");
    kur({});
    assert.throws(() => createDb(), (e: unknown) => {
      assert.ok(e instanceof AdresHatasi);
      assert.equal(e.message, "DATABASE_URL tanımlı değil. Yerelde .env.local dosyasına, Vercel'de proje ortam değişkenlerine ekleyin.");
      return true;
    });
  } finally {
    for (const k of Object.keys(process.env)) if (!(k in onceki)) delete process.env[k];
    Object.assign(process.env, onceki);
  }
});

test("yalnız bu veritabanı: deneme betiği ortamdaki yeni adresi geçersiz kılar, .env.local onu geri getiremez", () => {
  const yerel = "postgres://postgres:postgres@localhost/deneme";
  const kirli: Record<string, string> = { ...ESKI_ORTAM, PANEL_DATABASE_URL: YENI, PANEL_DATABASE_URL_SIFRELI: muhurlu(), AUTH_SECRET: GIZLI };
  const ortam = { ...kirli, ...yalnizBuAdres(yerel) };
  assert.deepEqual(panelAdresi(ortam), { url: yerel, yer: "eski" });
  assert.deepEqual(islemAdresi(ortam), { url: yerel, yer: "eski" });
  // Next .env.local'ı okurken tanımlı (boş da olsa) değişkeni doldurmaz: sunucuyu açan betikler buna güvenir
  const dizin = mkdtempSync(join(tmpdir(), "lm-adres-"));
  writeFileSync(join(dizin, ".env.local"), `PANEL_DATABASE_URL=${YENI}\nDATABASE_URL=${HAVUZLU}\nDATABASE_URL_UNPOOLED=${DOGRUDAN}\n`);
  const adresTs = pathToFileURL(join(KOK, "src/server/db/adres.ts")).href;
  const kod = `
    import env from "@next/env";
    import { panelAdresi, islemAdresi } from ${JSON.stringify(adresTs)};
    const kabuk = { ...process.env };
    env.loadEnvConfig(${JSON.stringify(dizin)});
    console.log(JSON.stringify([panelAdresi(process.env)?.yer, islemAdresi(kabuk, process.env)?.yer, new URL(panelAdresi(process.env).url).hostname]));`;
  const kos = (ek: Record<string, string>) => {
    const { DATABASE_URL: _a, DATABASE_URL_UNPOOLED: _b, POSTGRES_URL: _c, PANEL_DATABASE_URL: _d, PANEL_DATABASE_URL_SIFRELI: _e, ...temiz } = process.env;
    void [_a, _b, _c, _d, _e];
    const r = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", kod], { cwd: KOK, encoding: "utf8", env: { ...temiz, NODE_ENV: "development", ...ek }, timeout: 60_000 });
    assert.equal(r.status, 0, r.stderr.replace(/:\/\/[^@\s]*@/g, "://***@"));
    return JSON.parse(r.stdout.trim().split("\n").at(-1)!);
  };
  assert.deepEqual(kos({ ...yalnizBuAdres(yerel) }), ["eski", "eski", "localhost"]);
  // Karşılaştırma: yalnız DATABASE_URL verilirse .env.local'daki yeni adres panelde öne geçerdi
  assert.deepEqual(kos({ DATABASE_URL: yerel }), ["yeni", "eski", "veri.deneme.test"]);
});

// ---------------------------------------------------------------------------- Kaynak taraması

/** Adresi ya da parçalarını taşıyan değişkenler: Neon entegrasyonunun ekledikleri de */
const ADRES_DEGISKENI = /^(PANEL_DATABASE_URL(_SIFRELI)?|DATABASE_URL(_UNPOOLED)?|POSTGRES_(URL\w*|PRISMA_URL|HOST|USER|PASSWORD|DATABASE)|(DATABASE_)?PG(HOST|PORT|USER|USERNAME|PASSWORD|DATABASE)(_UNPOOLED)?)$/;
/** Kararın tek yeri */
const TEK_YER = "src/server/db/adres.ts";
/** Adres değişkenini kendisi okuyan ya da yazan başka dosya: yalnız nedeniyle */
const ISTISNA: Record<string, string> = {};

/** Kodun (yorumlar hariç) adres değişkenine dokunduğu satırlar: `x.DATABASE_URL`, `x["…"]`, `{ DATABASE_URL }`, tek başına ad */
function adresOkuyanlar(dosya: string, metin: string): string[] {
  const sf = ts.createSourceFile(dosya, metin, ts.ScriptTarget.Latest, true, /\.[jt]sx$/.test(dosya) ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const bulunan: string[] = [];
  const gez = (n: ts.Node): void => {
    // İletinin içinde geçen ad ("Kullanım: DATABASE_URL=… npx …") okuma değildir; adın kendisi olan dizge öyledir
    if ((ts.isIdentifier(n) || ts.isStringLiteralLike(n)) && ADRES_DEGISKENI.test(n.text)) {
      bulunan.push(`${dosya}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1}`);
    }
    ts.forEachChild(n, gez);
  };
  gez(sf);
  return bulunan;
}

function kaynaklar(dizin: string): string[] {
  return readdirSync(join(KOK, dizin), { withFileTypes: true }).flatMap((g) => {
    const yol = `${dizin}/${g.name}`;
    if (g.isDirectory()) return kaynaklar(yol);
    return /\.(ts|tsx|mts|mjs|js|jsx|cjs)$/.test(g.name) ? [yol] : [];
  });
}

test("tarayıcı okumayı yakalar, yorumu ve iletiyi yakalamaz", () => {
  const say = (kod: string) => adresOkuyanlar("deneme.ts", kod).length;
  assert.equal(say("const u = process.env.DATABASE_URL;"), 1);
  assert.equal(say('const u = env["PANEL_DATABASE_URL"];'), 1);
  assert.equal(say("const { POSTGRES_URL: u } = process.env;"), 1);
  assert.equal(say("delete process.env.DATABASE_URL_UNPOOLED;"), 1);
  assert.equal(say("Object.assign(process.env, { DATABASE_URL: url });"), 1);
  assert.equal(say('for (const k of ["PGHOST", "PGPASSWORD"]) oku(k);'), 2);
  assert.equal(say("// process.env.DATABASE_URL\n/* DATABASE_URL */ const a = 1;"), 0);
  assert.equal(say('throw new Error("DATABASE_URL tanımlı değil");'), 0);
  assert.equal(say("const u = process.env.E2E_DATABASE_URL ?? process.env.TEST_DATABASE_URL;"), 0, "betiklerin kendi değişkenleri başka");
});

test("adres değişkenlerini yalnız src/server/db/adres.ts okur (panel, göçler ve bütün betikler)", () => {
  const dosyalar = [...kaynaklar("src"), ...kaynaklar("scripts").filter((f) => !f.startsWith("scripts/tasima/")), ...readdirSync(KOK).filter((f) => /\.(ts|mjs|js|cjs)$/.test(f))];
  assert.ok(dosyalar.length > 1500 && dosyalar.includes("drizzle.config.ts") && dosyalar.includes("scripts/predeploy.ts"), `${dosyalar.length} dosya tarandı`);
  const okuyan = new Map<string, string[]>();
  for (const f of dosyalar) {
    const metin = readFileSync(join(KOK, f), "utf8");
    // Ayrıştırma pahalı: adın hiç geçmediği dosyada okuma da olmaz
    if (!/DATABASE_URL|POSTGRES_|PG(HOST|PORT|USER|PASSWORD|DATABASE)/.test(metin)) continue;
    const satirlar = adresOkuyanlar(f, metin);
    if (satirlar.length) okuyan.set(f, satirlar);
  }
  assert.ok(okuyan.has(TEK_YER), "kararın yeri taramada görünüyor");
  okuyan.delete(TEK_YER);
  const fazla = [...okuyan].filter(([f]) => !(f in ISTISNA)).flatMap(([, s]) => s);
  assert.deepEqual(fazla, [], `adres değişkeni ${TEK_YER} dışında okunuyor; panelAdresi / islemAdresi, denemede yalnizBuAdres kullanın:\n${fazla.join("\n")}`);
  assert.deepEqual(Object.keys(ISTISNA).filter((f) => !okuyan.has(f)), [], "eskiyen istisna");
});
