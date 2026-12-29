// Veritabanı taşınırken derlemenin yazdıkları ve gizledikleri (docs/planlar/coolify-tasima.md): taşıma görevine verilen iki
// satır (panelin açık anahtarı, mühürlü eski adres) ilk bağlantıdan önce çıkar; adres ve parola hiçbir satırda, kütüphanenin
// hata metninde de görünmez. Yeni veritabanının kapısı gerçek Postgres'te: tests/predeploy-tasima-db.test.ts.
// Çalıştırma: npx tsx --test tests/predeploy-tasima.test.ts

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { inspect } from "node:util";

import { gunlukSuzgeci } from "../scripts/gunluk-suzgeci";
import { tasimaSatirlari } from "../scripts/predeploy-tasima";
import { anahtarCifti, muhruAc, muhurle, panelAnahtari } from "../src/lib/muhurlu-kutu";
import { gizliDegerler, panelAdresi } from "../src/server/db/adres";

const GIZLI = "uydurma-oturum-gizlisi-0123456789abcdef";
const PAROLA = "Uydurma/Parola+7&";
const ESKI = `postgres://eski_sahip:${encodeURIComponent(PAROLA)}@ep-uydurma-ad-42.eski.deneme.test/eski_veri?sslmode=require`;
const HAVUZLU = ESKI.replace("ad-42.", "ad-42-pooler.");
const YENI = "postgres://panel:YeniUydurmaParola99@veri.deneme.test/panel?sslmode=verify-full";
const gorev = anahtarCifti();
const CANLI = { VERCEL_ENV: "production", AUTH_SECRET: GIZLI, TASIMA_ALICI: gorev.acik, DATABASE_URL: HAVUZLU, DATABASE_URL_UNPOOLED: ESKI };

/** Metinde geçen gizli parçaların sayısı: düşen test gizliyi değil sayısını yazar */
const sizan = (metin: string, parcalar: string[]) => parcalar.filter((p) => metin.includes(p)).length;
const PARCALAR = [PAROLA, encodeURIComponent(PAROLA), "eski.deneme.test", "ep-uydurma-ad-42", "eski_sahip", "eski_veri", "veri.deneme.test", "YeniUydurmaParola99", GIZLI];

test("TASIMA_ALICI verilmiş canlı derleme iki satır yazar: panelin açık anahtarı ve yalnız görevin açabildiği eski adres", () => {
  const satirlar = tasimaSatirlari(CANLI);
  assert.equal(satirlar.length, 2);
  assert.equal(satirlar[0], `TAŞIMA panelin açık anahtarı: ${panelAnahtari(GIZLI).acik}`);
  const kutu = /^TAŞIMA mühürlü eski adres: (v1\.[A-Za-z0-9_-]+)$/.exec(satirlar[1])?.[1] ?? "";
  // Havuzsuz adres mühürlenir: döküm havuzdan alınamaz
  assert.ok(muhruAc(gorev.ozel, "eski-adres", kutu) === ESKI, "görev havuzsuz adresi açar");
  assert.equal(sizan(satirlar.join("\n"), PARCALAR), 0);
});

test("değişken yoksa, boşsa ya da derleme canlı değilse satır yok", () => {
  assert.deepEqual(tasimaSatirlari({ ...CANLI, TASIMA_ALICI: undefined }), []);
  assert.deepEqual(tasimaSatirlari({ ...CANLI, TASIMA_ALICI: "  " }), []);
  assert.deepEqual(tasimaSatirlari({ ...CANLI, VERCEL_ENV: "preview" }), []);
  assert.deepEqual(tasimaSatirlari({ ...CANLI, VERCEL_ENV: undefined }), []);
});

test("mühürlenemeyen adres derlemeyi durdurmaz: neden yazılır, gizli yazılmaz", () => {
  for (const [ad, ortam, kalip] of [
    ["alıcı anlaşılmıyor", { ...CANLI, TASIMA_ALICI: "acik1.bozuk" }, /^! TAŞIMA: eski adres mühürlenemedi \(Açık anahtar anlaşılmadı/],
    ["AUTH_SECRET kısa", { ...CANLI, AUTH_SECRET: "kisa" }, /^! TAŞIMA: panelin açık anahtarı yazılamadı \(.*AUTH_SECRET/],
    ["havuzsuz adres yok", { ...CANLI, DATABASE_URL_UNPOOLED: "" }, /^! TAŞIMA: eski adres mühürlenemedi \(DATABASE_URL_UNPOOLED tanımlı değil\)/],
  ] as const) {
    const satirlar = tasimaSatirlari(ortam);
    assert.equal(satirlar.length, 2, ad);
    assert.ok(satirlar.some((s) => kalip.test(s)), ad);
    assert.equal(sizan(satirlar.join("\n"), PARCALAR), 0, ad);
  }
});

test("derleme günlüğünün süzgeci: adresin hiçbir parçası geçmez, kütüphanenin hatasından da", () => {
  const suz = gunlukSuzgeci(gizliDegerler({ ...CANLI, PANEL_DATABASE_URL_SIFRELI: muhurle(panelAnahtari(GIZLI).acik, "yeni-adres", YENI) }));
  const hata = (ileti: string, ek: object) => inspect(Object.assign(new Error(ileti), ek));
  let baska: unknown;
  try {
    new URL(`postgres://eski_sahip:${PAROLA}@[bozuk/eski_veri`);
  } catch (e) {
    baska = e;
  }
  const metinler = [
    ESKI,
    HAVUZLU,
    YENI,
    `adres ${YENI.slice("postgres://".length)} idi`,
    hata("getaddrinfo ENOTFOUND ep-uydurma-ad-42.eski.deneme.test", { code: "ENOTFOUND", hostname: "ep-uydurma-ad-42.eski.deneme.test" }),
    hata("write CONNECT_TIMEOUT veri.deneme.test:5432", { address: "veri.deneme.test", port: 5432 }),
    hata('password authentication failed for user "eski_sahip"', { code: "28P01" }),
    hata('database "eski_veri" does not exist', { code: "3D000" }),
    hata('no pg_hba.conf entry for host "203.0.113.7", user "eski_sahip", database "eski_veri", no encryption', { code: "28000" }),
    hata('permission denied: role "eski_sahip"', {}),
    hata("Hostname/IP does not match certificate's altnames: Host: veri.deneme.test. is not in the cert's altnames: DNS:baska.eski.deneme.test", { host: "veri.deneme.test" }),
    inspect(baska),
    inspect({ options: { user: "eski_sahip", pass: PAROLA, password: PAROLA, database: "eski_veri", host: ["ep-uydurma-ad-42.eski.deneme.test"] } }),
    `AUTH_SECRET ${GIZLI}`,
  ];
  for (const [i, m] of metinler.entries()) {
    assert.ok(sizan(m, PARCALAR) > 0, `${i}: deneme metninde gizli yok, sınamıyor`);
    assert.equal(sizan(suz(m), PARCALAR), 0, `${i}. metinde gizli kaldı`);
  }
  for (const m of ["connect ECONNREFUSED 203.0.113.7:5432", "connect ETIMEDOUT 2001:db8::17:5432", inspect({ address: "2001:db8::17", port: 5432 })]) {
    assert.equal(sizan(suz(m), ["203.0.113.7", "2001:db8::17"]), 0, "sunucunun IP'si");
  }
  // Hatanın kendisi okunur kalır
  assert.match(suz(metinler[4]), /getaddrinfo ENOTFOUND \[gizli\]/);
  assert.match(suz(metinler[6]), /password authentication failed for user "\[gizli\]"/);
  const olagan = '✓ 3 migration uygulandı (2 sn)\nrelation "invoices" does not exist (42P01)\nPanel boş açılır: npm run db:restore, 0.186.0, 14:05:33, src/server/db/index.ts:41:7';
  assert.equal(suz(olagan), olagan);
});

test("panelin kendi adres hatası süzgeçten bozulmadan geçer: ne yazılacağı okunur", () => {
  for (const ortam of [{ PANEL_DATABASE_URL: "bozuk-uydurma-adres" }, { PANEL_DATABASE_URL_SIFRELI: muhurle(panelAnahtari(GIZLI).acik, "yeni-adres", "bozuk-uydurma-adres"), AUTH_SECRET: GIZLI }]) {
    let ileti = "";
    try {
      panelAdresi(ortam);
    } catch (e) {
      ileti = (e as Error).message;
    }
    assert.match(ileti, /anlaşılmadı: .*parola.*veritabanı/);
    assert.equal(gunlukSuzgeci(gizliDegerler(ortam))(ileti), ileti);
  }
});

test("süzgeç kısa ve sıradan değerleri aramaz: geliştirmedeki postgres:postgres@localhost metni bozmaz", () => {
  const suz = gunlukSuzgeci(gizliDegerler({ DATABASE_URL: "postgres://u:p@db/x" }));
  assert.equal(suz("npm run db:migrate updated x"), "npm run db:migrate updated x");
});

test("betiğin kendisi: satırlar bağlantıdan önce çıkar, veritabanı kapalıyken de; düşen derleme adres yazmaz", () => {
  const olu = ESKI.replace(/@.*?\//, "@kapali.invalid/");
  const r = spawnSync(process.execPath, ["--import", "tsx", "scripts/predeploy.ts"], {
    cwd: process.cwd(),
    encoding: "utf8",
    env: { PATH: process.env.PATH, HOME: process.env.HOME, ...CANLI, DATABASE_URL: olu, DATABASE_URL_UNPOOLED: olu, POSTGRES_URL: olu, PANEL_DATABASE_URL: "", PANEL_DATABASE_URL_SIFRELI: "", VERCEL_GIT_COMMIT_REF: "main" } as unknown as NodeJS.ProcessEnv,
    timeout: 90_000,
  });
  assert.equal(r.status, 1);
  const cikti = `${r.stdout}${r.stderr}`;
  const kutu = /^TAŞIMA mühürlü eski adres: (v1\.\S+)$/m.exec(r.stdout)?.[1] ?? "";
  assert.ok(muhruAc(gorev.ozel, "eski-adres", kutu) === olu, "kapalı veritabanının adresi de mühürlenir");
  assert.match(r.stdout, /^TAŞIMA panelin açık anahtarı: acik1\./m);
  assert.match(cikti, /^Veritabanı: eski$/m);
  assert.match(r.stderr, /Veritabanı hazırlığı başarısız/);
  assert.equal(sizan(cikti, [...PARCALAR, "kapali.invalid"]), 0);
});

test("açılamayan yeni adres derlemeyi durdurur: eski veritabanına bağlanılmaz", () => {
  const r = spawnSync(process.execPath, ["--import", "tsx", "scripts/predeploy.ts"], {
    cwd: process.cwd(),
    encoding: "utf8",
    env: { PATH: process.env.PATH, HOME: process.env.HOME, ...CANLI, TASIMA_ALICI: "", PANEL_DATABASE_URL: "", PANEL_DATABASE_URL_SIFRELI: muhurle(gorev.acik, "yeni-adres", YENI), VERCEL_GIT_COMMIT_REF: "main" } as unknown as NodeJS.ProcessEnv,
    timeout: 90_000,
  });
  assert.equal(r.status, 1);
  const cikti = `${r.stdout}${r.stderr}`;
  assert.match(r.stderr, /PANEL_DATABASE_URL_SIFRELI açılamadı/);
  assert.doesNotMatch(cikti, /Veritabanı: eski|Hedef|Havuzlu|ENOTFOUND/);
  assert.equal(sizan(cikti, PARCALAR), 0);
});
