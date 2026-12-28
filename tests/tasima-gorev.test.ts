// Veritabanı taşıma görevinin (scripts/tasima/gorev.mjs) veritabanı istemeyen parçaları: mühür, SCRAM doğrulayıcısı, çıktı
// süzgeci, koşu bekçisi, girdi denetimi, karşılaştırmanın kararı. Görevin bütünü gerçek sunucularla ayrıca denenir:
// scripts/tasima/deneme.mjs (Docker ister, burada koşmaz).
// Çalıştırma: npx tsx --test tests/tasima-gorev.test.ts

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createDecipheriv, createHash, createHmac, createPrivateKey, createPublicKey, diffieHellman, hkdfSync } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { inspect } from "node:util";

import * as g from "../scripts/tasima/gorev.mjs";

const GOREV = join(__dirname, "..", "scripts/tasima/gorev.mjs");
const PAROLA = "uydurma/Parola+1?&%";
const ADRES = `postgres://eski_sahip:${encodeURIComponent(PAROLA)}@ep-uydurma-ad-123.deneme.test/eski_veri?sslmode=require`;
const yeniKlasor = () => mkdtempSync(join(tmpdir(), "tasima-gorev-"));

/** Görevin söylediği hata: açık bir ileti, içinde hiçbir gizli değer yok */
const gorevHatasi = (ad: string, kalip: RegExp, gizliler: string[] = []) => (e: unknown) => {
  assert.ok(e instanceof g.GorevHatasi, `${ad}: GorevHatasi bekleniyordu, gelen: ${inspect(e).slice(0, 200)}`);
  assert.match(e.message, kalip, ad);
  const yazi = inspect(e, { depth: 6 });
  assert.equal(gizliler.filter((x) => yazi.includes(x)).length, 0, `${ad}: hata gizli değer taşıyor`);
  return true;
};

// ---------------------------------------------------------------------------------------------------------------- mühür

test("mühür: yalnız alıcı, yalnız aynı amaçla, aynen açar; her kutu başkadır", () => {
  const cift = g.anahtarCifti();
  assert.match(cift.acik, /^acik1\.[A-Za-z0-9_-]{43}$/);
  assert.equal(g.acikAnahtar(cift.ozel), cift.acik);
  for (const amac of ["eski-adres", "yeni-adres"]) {
    for (const metin of [ADRES, "ğüşıöç ĞÜŞİÖÇ € 漢字 👍", "a", "x".repeat(50_000)]) assert.equal(g.muhruAc(cift.ozel, amac, g.muhurle(cift.acik, amac, metin)), metin);
  }
  const [a, b] = [g.muhurle(cift.acik, "eski-adres", ADRES), g.muhurle(cift.acik, "eski-adres", ADRES)];
  assert.match(a, /^v1\.[A-Za-z0-9_-]+$/);
  assert.notEqual(a, b);
  assert.notEqual(a.slice(3, 45), b.slice(3, 45), "gecici anahtar yinelenmez");
  // Kopyalarken araya giren boşluk ve satır sonu kutuyu bozmaz
  assert.equal(g.muhruAc(cift.ozel, "eski-adres", `  ${a}\n`), ADRES);
});

test("mühür sözleşmedeki tarifin kendisi: kutu yalnız node:crypto ile, tariften açılır", () => {
  // RFC 7748 § 6.1'deki Bob: ham anahtarın doğru okunduğunu dışarıdan bir değer sınar
  const ham = Buffer.from("5dab087e624a8a4b79e17f8b83800ee66f3bb1292618b6fd1c2f8b27ff88e0eb", "hex");
  const acikHam = Buffer.from("de9edb7d7b7dc1b4d35b61c2ece435373f8343c85b78674dadfc7e146f882b4f", "hex");
  assert.equal(g.acikAnahtar(`ozel1.${ham.toString("base64url")}`), `acik1.${acikHam.toString("base64url")}`);
  const ozel = createPrivateKey({ key: Buffer.concat([Buffer.from("302e020100300506032b656e04220420", "hex"), ham]), format: "der", type: "pkcs8" });
  for (const amac of ["eski-adres", "yeni-adres"]) {
    const k = Buffer.from(g.muhurle(`acik1.${acikHam.toString("base64url")}`, amac, ADRES).slice(3), "base64url");
    const gecici = k.subarray(0, 32);
    const gonderen = createPublicKey({ key: Buffer.concat([Buffer.from("302a300506032b656e032100", "hex"), gecici]), format: "der", type: "spki" });
    const anahtar = Buffer.from(hkdfSync("sha256", diffieHellman({ privateKey: ozel, publicKey: gonderen }), Buffer.concat([gecici, acikHam]), `asil-panel/tasima/v1/${amac}`, 32));
    const c = createDecipheriv("aes-256-gcm", anahtar, k.subarray(32, 44));
    c.setAAD(Buffer.from(amac, "utf8"));
    c.setAuthTag(k.subarray(44, 60));
    assert.equal(Buffer.concat([c.update(k.subarray(60)), c.final()]).toString("utf8"), ADRES);
  }
});

test("mühür: başka amaç, başka alıcı, bozuk ya da yarım kutu açılmaz; hata içerik taşımaz", () => {
  const cift = g.anahtarCifti();
  const kutu = g.muhurle(cift.acik, "eski-adres", ADRES);
  const boz = (yer: number) => {
    const b = Buffer.from(kutu.slice(3), "base64url");
    b[yer] ^= 1;
    return `v1.${b.toString("base64url")}`;
  };
  const gizliler = ["uydurma", "deneme.test", kutu.slice(5, 45), cift.ozel.slice(6)];
  for (const [ad, is] of [
    ["başka amaç", () => g.muhruAc(cift.ozel, "yeni-adres", kutu)],
    ["başka alıcı", () => g.muhruAc(g.anahtarCifti().ozel, "eski-adres", kutu)],
    ["gecici anahtar", () => g.muhruAc(cift.ozel, "eski-adres", boz(3))],
    ["nonce", () => g.muhruAc(cift.ozel, "eski-adres", boz(35))],
    ["etiket", () => g.muhruAc(cift.ozel, "eski-adres", boz(50))],
    ["şifreli metin", () => g.muhruAc(cift.ozel, "eski-adres", boz(70))],
    ["yarım", () => g.muhruAc(cift.ozel, "eski-adres", kutu.slice(0, -4))],
    ["yalnız başlık", () => g.muhruAc(cift.ozel, "eski-adres", kutu.slice(0, 82))],
    ["başka sürüm", () => g.muhruAc(cift.ozel, "eski-adres", kutu.replace(/^v1/, "v2"))],
    ["düz adres", () => g.muhruAc(cift.ozel, "eski-adres", ADRES)],
    ["boş", () => g.muhruAc(cift.ozel, "eski-adres", "")],
    ["base64url olmayan", () => g.muhruAc(cift.ozel, "eski-adres", `${kutu.slice(0, 40)}+/${kutu.slice(42)}`)],
  ] as const) assert.throws(is, gorevHatasi(ad, /mühür|kutu/i, gizliler), ad);
  for (const [ad, acik] of [["boş", ""], ["kısa", cift.acik.slice(0, -4)], ["başka tür", cift.acik.replace("acik1", "acik2")], ["etkisiz nokta", `acik1.${Buffer.alloc(32).toString("base64url")}`]] as const) {
    assert.throws(() => g.muhurle(acik, "yeni-adres", ADRES), gorevHatasi(ad, /açık anahtar/i, gizliler), ad);
  }
  assert.throws(() => g.muhurle(cift.acik, "yeni-adres", ""), gorevHatasi("boş metin", /boş/i));
});

// --------------------------------------------------------------------------------------------------------- doğrulayıcı

test("SCRAM doğrulayıcısı RFC 7677'nin örneğini doğrular", () => {
  const tuz = Buffer.from("W22ZaJ0SNY7soEsUEjb6gQ==", "base64");
  const d = g.scramDogrulayici("pencil", tuz, 4096);
  const m = /^SCRAM-SHA-256\$(\d+):([^$]+)\$([^:]+):(.+)$/.exec(d);
  assert.ok(m, "biçim Postgres'in rolpassword biçimi");
  assert.equal(m[1], "4096");
  assert.equal(m[2], "W22ZaJ0SNY7soEsUEjb6gQ==");
  const [saklanan, sunucu] = [Buffer.from(m[3], "base64"), Buffer.from(m[4], "base64")];
  const ileti = "n=user,r=rOprNGfwEbeRWgbNEkqO,r=rOprNGfwEbeRWgbNEkqO%hvYDpWUa2RaTCAfuxFIlj)hNlF$k0,s=W22ZaJ0SNY7soEsUEjb6gQ==,i=4096,c=biws,r=rOprNGfwEbeRWgbNEkqO%hvYDpWUa2RaTCAfuxFIlj)hNlF$k0";
  const hmac = (k: Buffer) => createHmac("sha256", k).update(ileti).digest();
  assert.equal(hmac(sunucu).toString("base64"), "6rriTRBi23WpRR/wtup+mMhUZUn/dB5nLTJRsjl95G4=", "sunucunun imzası");
  const kanit = Buffer.from("dHzbZapWIk4jUhN+Ute9ytag9zjfMHgsqmmiz7AndVQ=", "base64");
  const imza = hmac(saklanan);
  const istemci = Buffer.from(kanit.map((x, i) => x ^ imza[i]));
  assert.equal(createHash("sha256").update(istemci).digest("base64"), m[3], "istemcinin kanıtı");
});

test("doğrulayıcı gizliyi taşımaz, tuz verilmezse her seferinde başkadır; ASCII dışı gizli kabul edilmez", () => {
  const gizli = "Uydurma_gorev-gizlisi-0123456789";
  const [a, b] = [g.scramDogrulayici(gizli), g.scramDogrulayici(gizli)];
  assert.notEqual(a, b);
  assert.ok(!a.includes(gizli));
  assert.match(a, /^SCRAM-SHA-256\$4096:[A-Za-z0-9+/]{22}==\$[A-Za-z0-9+/]{43}=:[A-Za-z0-9+/]{43}=$/);
  // SASLprep ASCII dışını değiştirebilir: görev kendi gizlisini ASCII üretir, başkasını hiç denemez
  assert.throws(() => g.scramDogrulayici("şifre"), gorevHatasi("Türkçe harf", /ASCII/));
  assert.throws(() => g.scramDogrulayici(""), gorevHatasi("boş", /boş/i));
});

// ---------------------------------------------------------------------------------------------------------------- adres

test("adres: parçalar çözülür, eksik ya da havuzlu adres reddedilir, hata adresi taşımaz", () => {
  assert.deepEqual(g.adresCoz(`${ADRES}&channel_binding=require&options=endpoint%3Dep-uydurma`), {
    sunucu: "ep-uydurma-ad-123.deneme.test", kapi: "5432", kullanici: "eski_sahip", parola: PAROLA, veritabani: "eski_veri", secenek: "endpoint=ep-uydurma", kanal: "require",
  });
  assert.equal(g.adresCoz("postgresql://a:b@c.deneme.test:6000/d").kapi, "6000");
  const gizliler = ["uydurma", "deneme.test", "eski_sahip"];
  for (const [ad, adres, kalip] of [
    ["havuzlu ad", ADRES.replace("-123.", "-123-pooler."), /havuzlu/i],
    ["pgbouncer", `${ADRES}&pgbouncer=true`, /havuzlu/i],
    ["başka tür", ADRES.replace("postgres:", "mysql:"), /postgres:\/\//],
    ["parolasız", "postgres://eski_sahip@ep-uydurma.deneme.test/x", /parola/],
    ["kullanıcısız", "postgres://ep-uydurma.deneme.test/x", /kullanıcı/],
    ["veritabanısız", "postgres://eski_sahip:uydurma@ep-uydurma.deneme.test/", /veritabanı/],
    ["adres değil", "ep-uydurma.deneme.test", /anlaşılmadı/],
    ["boş", "", /anlaşılmadı/],
  ] as const) assert.throws(() => g.adresCoz(adres), gorevHatasi(ad, kalip, gizliler), ad);
});

// --------------------------------------------------------------------------------------------------------------- süzgeç

test("süzgeç: adresin her parçası, her yazılışıyla ve IP'ler [gizli] olur", () => {
  const s = g.suzgecKur();
  s.adres(g.adresCoz(ADRES));
  const gizli = "gorevin-kendi-gizlisi-0123456789abcdef";
  s.gizle(gizli);
  const sizan = (metin: string) => ["ep-uydurma-ad-123", "deneme.test", "eski_sahip", "eski_veri", PAROLA, encodeURIComponent(PAROLA), gizli, "203.0.113.7", "2001:db8::7"].filter((x) => metin.includes(x));
  for (const satir of [
    `psql: error: connection to server at "ep-uydurma-ad-123.deneme.test" (203.0.113.7), port 5432 failed: FATAL:  password authentication failed for user "eski_sahip"`,
    `connection to server at "ep-uydurma-ad-123.deneme.test" (2001:db8::7), port 5432 failed: Connection refused`,
    `bağlanılan: ${ADRES}`,
    `FATAL:  database "eski_veri" does not exist`,
    `PGPASSWORD=${PAROLA} ${encodeURIComponent(PAROLA)} ${JSON.stringify(PAROLA)}`,
    `ep-uydurma-ad-123 uyanıyor; ${gizli}`,
    `başka bir adres: postgresql://baska:birsey@203.0.113.7:5432/x`,
  ]) {
    const cikan = s.suz(satir);
    assert.deepEqual(sizan(cikan), [], cikan);
    assert.match(cikan, /\[gizli\]/);
    assert.ok(!cikan.includes("birsey"));
  }
  // Tanınmayan ama belli ki sunucu adı olan yazılar da
  assert.equal(s.suz("compute.uydurma-bolge-1.aws.neon.tech yanıt vermedi").includes("neon.tech"), false);
  // Süzgecin önceden bilemeyeceği adlar: sertifikanın içindeki ad, çözülemeyen ad
  for (const [satir, kalmaz] of [
    ['server certificate for "baska-ad.deneme.test" (and 2 other names) does not match host name "x.deneme.test"', "deneme.test"], ['could not translate host name "bilinmeyen.deneme.test" to address', "deneme.test"],
    ['connection to server at "aradaki.deneme.test", port 5432 failed', "deneme.test"], ['connection to server on socket "/gizli/yol/.s.PGSQL.5432" failed', "gizli/yol"],
  ]) assert.equal(s.suz(satir).includes(kalmaz), false, satir);
});

test("süzgeç: olağan yazıya dokunmaz", () => {
  const s = g.suzgecKur();
  s.adres(g.adresCoz("postgres://panel:uydurma-parola-1@eski.deneme.test/panel"));
  for (const satir of [
    "EKSİKSİZ: 132 tablo, 48213 satır, 103 sayaç birebir aynı",
    "Eski sunucu: Postgres 17.12, boyut 512 MB, saat 12:34:56, tarih 2026-12-27 15:41:00+00",
    "tanım: CHECK (((tur)::text = 'a'::text)) ve a::date, b::bytea, now()::date",
    `sütun public.users.email: text`,
    "sürüm 18.7.1.2 değil 18.7",
  ]) assert.equal(s.suz(satir), satir);
  // "panel" hem eski kullanıcının hem veritabanının adı: gizlenir, geri kalan yazı okunur kalır
  assert.equal(s.suz('user "panel" ve panelin'), 'user "[gizli]" ve panelin');
});

test("süzgeç: gizli değer iki parçaya bölünse de satır bütünüyle süzülür; son yarım satır da çıkar", () => {
  const s = g.suzgecKur();
  s.adres(g.adresCoz(ADRES));
  const satirlar: string[] = [];
  const akis = s.akis((x: string) => satirlar.push(x));
  const ham = Buffer.from(`birinci ${PAROLA} satır ğü\nikinci ep-uydurma-ad-123.deneme.test`, "utf8");
  for (let i = 0; i < ham.length; i += 3) akis.yaz(ham.subarray(i, i + 3));
  akis.bitir();
  assert.deepEqual(satirlar, ["birinci [gizli] satır ğü", "ikinci [gizli]"]);
});

// ----------------------------------------------------------------------------------------------------------- koşu bekçisi

test("koşu bekçisi: aynı KOSU bir kez; yeniden başlatma, yarım kalan kayıt ve tuhaf adlar bunu değiştirmez", () => {
  const k = yeniKlasor();
  for (const kosu of ["2026-12-28/prova 1", "../../etc/x", "ğüş 👍", "a"]) {
    assert.deepEqual(g.kosuBaslat(k, kosu, "prova"), { yeni: true });
    const ikinci = g.kosuBaslat(k, kosu, "prova");
    assert.equal(ikinci.yeni, false);
    assert.equal(ikinci.onceki?.bitti, undefined, "bitmeden kesilen koşu da bir daha çalışmaz");
    g.kosuBitir(k, kosu, "tamam: 3 tablo");
    // Başka kiple de çalışmaz: değer bir kez kullanılır
    const ucuncu = g.kosuBaslat(k, kosu, "son");
    assert.equal(ucuncu.yeni, false);
    assert.equal(ucuncu.onceki?.sonuc, "tamam: 3 tablo");
    assert.equal(ucuncu.onceki?.kip, "prova");
  }
  const dosyalar = readdirSync(join(k, "kosular"));
  assert.equal(dosyalar.length, 4);
  for (const d of dosyalar) {
    assert.match(d, /^[0-9a-f]{32}\.json$/, "dosya adı KOSU'dan gelmez");
    assert.equal(statSync(join(k, "kosular", d)).mode & 0o777, 0o600);
  }
  // Disk dolunca yarım kalmış (boş) kayıt da "başladı" sayılır
  writeFileSync(join(k, "kosular", dosyalar[0]), "");
  const eski = ["2026-12-28/prova 1", "../../etc/x", "ğüş 👍", "a"].filter((x) => createHash("sha256").update(x).digest("hex").slice(0, 32) === dosyalar[0].slice(0, 32));
  assert.equal(g.kosuBaslat(k, eski[0], "prova").yeni, false);
});

test("koşu bekçisi: kayıt yazılamıyorsa koşu başlamaz", () => {
  const k = yeniKlasor();
  writeFileSync(join(k, "kosular"), "klasör değil dosya");
  assert.throws(() => g.kosuBaslat(k, "x", "son"), gorevHatasi("yazılamayan kayıt", /kaydı yazılamadı/));
});

// ------------------------------------------------------------------------------------------------------------------ girdi

const TAM = () => {
  const [gorev, panel] = [g.anahtarCifti(), g.anahtarCifti()];
  return { KIP: "prova", KOSU: "k1", YENI_SUNUCU: "yeni.deneme.test", KAPI: "veri.deneme.test:443", PANEL_ACIK_ANAHTAR: panel.acik, ESKI_ADRES_MUHURLU: g.muhurle(gorev.acik, "eski-adres", ADRES) };
};

test("girdi: her kip kendi istediğini ister, eksik olanın adı söylenir", () => {
  const tam = TAM();
  const ister: Record<string, string[]> = {
    anahtar: [], kur: ["YENI_SUNUCU", "KAPI", "PANEL_ACIK_ANAHTAR"], bak: ["ESKI_ADRES_MUHURLU"], prova: ["YENI_SUNUCU", "ESKI_ADRES_MUHURLU"],
    son: ["YENI_SUNUCU", "ESKI_ADRES_MUHURLU"], geri: ["YENI_SUNUCU", "ESKI_ADRES_MUHURLU"], kapat: ["YENI_SUNUCU"], durum: [],
  };
  assert.deepEqual([...g.KIPLER].sort(), Object.keys(ister).sort());
  for (const [kip, gerekli] of Object.entries(ister)) {
    assert.equal(g.girdiOku({ ...tam, KIP: kip }).kip, kip);
    for (const ad of ["YENI_SUNUCU", "KAPI", "PANEL_ACIK_ANAHTAR", "ESKI_ADRES_MUHURLU"]) {
      const eksik = { ...tam, KIP: kip, [ad]: " " };
      if (gerekli.includes(ad)) assert.throws(() => g.girdiOku(eksik), gorevHatasi(`${kip} ${ad}`, new RegExp(ad)), `${kip} ${ad}`);
      else assert.equal(g.girdiOku(eksik).kip, kip, `${kip}: ${ad} istenmez`);
    }
    assert.throws(() => g.girdiOku({ ...tam, KIP: kip, KOSU: "" }), gorevHatasi(`${kip} KOSU`, /KOSU/));
  }
});

test("girdi: tanınmayan kip, doldurulmamış yer tutucu ve bozuk değer reddedilir; değerler iletide geçmez", () => {
  const tam = TAM();
  for (const [ad, ek, kalip] of [
    ["kip yok", { KIP: "" }, /KIP/],
    ["kip yanlış", { KIP: "Son" }, /KIP/],
    ["yer tutucu", { YENI_SUNUCU: "__YENI_SUNUCU__" }, /YENI_SUNUCU.*yer tutucu/],
    ["yer tutucu koşu", { KOSU: "__KOSU__" }, /KOSU.*yer tutucu/],
    ["sunucu yerine adres", { YENI_SUNUCU: "postgres://x:uydurma@y/z" }, /YENI_SUNUCU/],
    ["sunucuda seçenek", { YENI_SUNUCU: "x -c uydurma" }, /YENI_SUNUCU/],
    ["kapı numarasız", { KIP: "kur", KAPI: "veri.deneme.test" }, /KAPI/],
    ["kapı adres", { KIP: "kur", KAPI: "https://veri.deneme.test:443" }, /KAPI/],
    ["kapı büyük numara", { KIP: "kur", KAPI: "veri.deneme.test:70000" }, /KAPI/],
    ["açık anahtar bozuk", { KIP: "kur", PANEL_ACIK_ANAHTAR: "acik1.abc" }, /PANEL_ACIK_ANAHTAR/],
    ["kutu yerine düz adres", { ESKI_ADRES_MUHURLU: ADRES }, /ESKI_ADRES_MUHURLU/],
    ["çok uzun koşu", { KOSU: "x".repeat(500) }, /KOSU/],
  ] as const) assert.throws(() => g.girdiOku({ ...tam, ...ek }), gorevHatasi(ad, kalip, ["uydurma", "deneme.test"]), ad);
  const g1 = g.girdiOku({ ...tam, KIP: "kur", KOSU: " k 1 \n", YENI_SUNUCU: "vt-1a2b:6543" });
  assert.equal(g1.kosu, "k 1");
  assert.deepEqual(g1.yeniSunucu, { sunucu: "vt-1a2b", kapi: "6543" });
  assert.deepEqual(g.girdiOku(tam).yeniSunucu, { sunucu: "yeni.deneme.test", kapi: "5432" });
});

// --------------------------------------------------------------------------------------------------------- karşılaştırma

const resim = () => ({
  tablolar: { "public.a": { satir: "3", ozet: "1:2:3:4" }, "public.b": { satir: "0", ozet: "0:0:0:0" } } as Record<string, { satir: string; ozet: string }>,
  sayaclar: { "public.a_id_seq": { son: "10", cagrildi: true, artis: "1", dongu: false }, "public.geri": { son: "-9", cagrildi: true, artis: "-3", dongu: false } } as Record<string, { son: string; cagrildi: boolean; artis: string; dongu: boolean }>,
  nesneler: { "table public.a": "r|p|", "table column public.a.id": "1|integer|dolu|nextval('public.a_id_seq'::regclass)", "index public.a_pkey": "CREATE UNIQUE INDEX a_pkey ON public.a USING btree (id)" } as Record<string, string>,
  buyukNesneler: { satir: "2", ozet: "5:6:7:8" },
  ozetGorunumler: { "public.o": { dolu: true, satir: "2", ozet: "1:1:1:1", taze: true } } as Record<string, { dolu: boolean; satir: string; ozet: string; taze: boolean }>,
  ayarlar: { "veritabanı search_path": "public" } as Record<string, string>,
  davranis: { TimeZone: "UTC" } as Record<string, string>,
});

test("karşılaştırma: aynı iki resimde fark yoktur", () => {
  assert.deepEqual(g.farkBul(resim(), resim()), { farklar: [], notlar: [], ilerleyen: 0 });
});

test("karşılaştırma: her tür bozulma adıyla söylenir", () => {
  type Resim = ReturnType<typeof resim>;
  const boz: [string, (y: Resim) => unknown, RegExp][] = [
    ["değişen değer", (y) => (y.tablolar["public.a"].ozet = "1:2:3:5"), /public\.a.*satır sayısı aynı.*içerik farklı/],
    ["eksik satır", (y) => (y.tablolar["public.a"] = { satir: "2", ozet: "0:1:2:3" }), /public\.a.*3.*2/],
    ["fazla satır", (y) => (y.tablolar["public.b"] = { satir: "1", ozet: "9:9:9:9" }), /public\.b.*0.*1/],
    ["eksik tablo", (y) => delete y.tablolar["public.b"], /public\.b.*yenisinde yok/],
    ["fazla tablo", (y) => (y.tablolar["public.c"] = { satir: "0", ozet: "0:0:0:0" }), /public\.c.*eskisinde yok/],
    ["geride kalan sayaç", (y) => (y.sayaclar["public.a_id_seq"].son = "9"), /public\.a_id_seq.*10.*9/],
    ["çağrılmamış sayaç", (y) => (y.sayaclar["public.a_id_seq"].cagrildi = false), /public\.a_id_seq/],
    ["eksik sayaç", (y) => delete y.sayaclar["public.geri"], /public\.geri.*yenisinde yok/],
    ["eksik dizin", (y) => delete y.nesneler["index public.a_pkey"], /dizin public\.a_pkey.*yenisinde yok/],
    ["değişen varsayılan", (y) => (y.nesneler["table column public.a.id"] = "1|integer|dolu|1"), /sütun public\.a\.id.*farklı/],
    ["fazla nesne", (y) => (y.nesneler["trigger t on public.a"] = "x"), /tetik t on public\.a.*eskisinde yok/],
    ["büyük nesne", (y) => (y.buyukNesneler = { satir: "1", ozet: "5:6:7:8" }), /büyük nesne.*2.*1/i],
    ["bayat özet görünüm", (y) => (y.ozetGorunumler["public.o"].taze = false), /özet görünüm public\.o/],
    ["boş özet görünüm", (y) => (y.ozetGorunumler["public.o"].dolu = false), /özet görünüm public\.o/],
    ["veritabanı ayarı", (y) => (y.ayarlar["veritabanı search_path"] = "x"), /ayar.*search_path/i],
    ["eksik ayar", (y) => delete y.ayarlar["veritabanı search_path"], /ayar.*search_path/i],
    ["davranış", (y) => (y.davranis.TimeZone = "Europe/Istanbul"), /TimeZone/],
  ];
  for (const [ad, is, kalip] of boz) {
    const yeni = resim();
    is(yeni);
    const { farklar } = g.farkBul(resim(), yeni);
    assert.ok(farklar.some((f: string) => kalip.test(f)), `${ad}: ${JSON.stringify(farklar)}`);
  }
});

test("karşılaştırma: yeni sürümün başka yazdığı tanım ancak eski yapının yeni sunucuda okunmuş hâliyle birebir aynıysa fark değildir", () => {
  const ad = "table constraint k on public.a";
  const [eski, yeni, olcu] = [resim(), resim(), {} as Record<string, string>];
  eski.nesneler[ad] = "CHECK ((((a) AND (b)) AND (c)))";
  yeni.nesneler[ad] = "CHECK (((a) AND (b) AND (c)))";
  assert.equal(g.farkBul(eski, yeni).farklar.length, 1, "ölçü yoksa farktır");
  olcu[ad] = "CHECK (((a) AND (b) AND (c)))";
  const r = g.farkBul(eski, yeni, { olcu });
  assert.deepEqual(r.farklar, []);
  assert.equal(r.notlar.length, 1);
  yeni.nesneler[ad] = "CHECK (((a) AND (b)))";
  assert.equal(g.farkBul(eski, yeni, { olcu }).farklar.length, 1, "ölçüyle de tutmayan tanım farktır");
});

test("karşılaştırma: panel yazarken alınan provada sayaç iki okumanın arasında olmalı", () => {
  const eski = { ...resim(), sayaclarSonra: { ...resim().sayaclar, "public.a_id_seq": { ...resim().sayaclar["public.a_id_seq"], son: "14" }, "public.geri": { ...resim().sayaclar["public.geri"], son: "-15" } } };
  const dene = (a: string, b: string) => {
    const yeni = resim();
    yeni.sayaclar["public.a_id_seq"].son = a;
    yeni.sayaclar["public.geri"].son = b;
    return g.farkBul(eski, yeni);
  };
  for (const [a, b] of [["10", "-9"], ["12", "-12"], ["14", "-15"]]) assert.deepEqual(dene(a, b), { farklar: [], notlar: [], ilerleyen: 2 }, `${a} ${b}`);
  assert.equal(dene("9", "-9").farklar.length, 1, "geride kalan");
  assert.equal(dene("15", "-9").farklar.length, 1, "ilerideki");
  assert.equal(dene("10", "-6").farklar.length, 1, "geri sayanda geride kalan");
  // Kımıldamayan sayaç yine birebir aynı olmalı
  const y = resim();
  y.sayaclar["public.geri"].son = "-9";
  assert.equal(g.farkBul({ ...eski, sayaclarSonra: resim().sayaclar }, { ...y, sayaclar: { ...y.sayaclar, "public.a_id_seq": { ...y.sayaclar["public.a_id_seq"], son: "11" } } }).farklar.length, 1);
});

test("işlem sayacı: satırda saklanan numaraların ötesine geçmeyen kopya eksiktir", () => {
  // Stok defterinin tetikleri saklanan numarayı o anki işlemin numarasıyla karşılaştırır: eşitlik bile yeter
  const dene = (saklanan: bigint, sayac: bigint) => g.farkBul(resim(), { ...resim(), islemNo: { saklanan, sayac } }).farklar;
  assert.deepEqual(dene(BigInt(500), BigInt(501)), []);
  assert.deepEqual(dene(BigInt(0), BigInt(3)), [], "numara saklayan satır yok");
  for (const sayac of [BigInt(500), BigInt(499), BigInt(3)]) assert.match(dene(BigInt(500), sayac).join(), /işlem sayacı.*500/i);
});

test("işlem sayacının hedefi: eskisinin de saklananın da ötesi; çok uzaksa saklananın ötesi yeter, o da uzaksa kopya başlamaz", () => {
  const h = (saklanan: bigint, eskiSayac: bigint, yeniSayac = BigInt(800)) => g.islemNoHedefi({ saklanan, eskiSayac, yeniSayac });
  assert.equal(h(BigInt(400_000), BigInt(500_000)), BigInt(501_000));
  assert.equal(h(BigInt(700_000), BigInt(500_000)), BigInt(701_000), "eskisi de başka sunucudan taşınmışsa saklanan numara sayacından büyük olabilir");
  assert.equal(h(BigInt(400_000), BigInt(9_000_000_000)), BigInt(401_000));
  assert.equal(h(BigInt(0), BigInt(9_000_000_000)), BigInt(1000), "numara saklayan satır yoksa ilerletmek şart değil");
  assert.equal(h(BigInt(8_999_999_999), BigInt(9_000_000_000)), null);
  assert.equal(h(BigInt(8_999_999_999), BigInt(9_000_000_000), BigInt(8_999_000_000)), BigInt(9_000_001_000), "sınır uzaklıkladır, numarayla değil");
});

test("sıralama uyarısı: yalnız C ve C.UTF-8 sıralaması uyarısız geçer", () => {
  const u = (saglayici: string, sirala: string, yerel: string | null = null) => g.siralamaUyarisi({ saglayici, sirala, yerel });
  for (const x of ["C", "C.UTF-8", "C.utf8", "POSIX"]) assert.equal(u("c", x), null, x);
  assert.equal(u("b", "tr_TR.UTF-8", "C.UTF-8"), null, "yerleşik sağlayıcıda geçerli olan datlocale'dir");
  assert.match(u("c", "en_US.UTF-8")!, /en_US\.UTF-8/);
  assert.match(u("i", "C.UTF-8", "tr-TR")!, /tr-TR/);
  assert.match(u("d", "C.UTF-8", null)!, /C\.UTF-8/, "tanınmayan sağlayıcı");
});

test("ayar yazılırken: sunucunun bilmediği (noktalı) ayarın değeri gizli olabilir, yazılmaz", () => {
  assert.equal(g.ayarYaz("search_path", "public"), "search_path=public");
  assert.equal(g.ayarYaz("panel.anahtar", PAROLA), "panel.anahtar (değeri yazılmaz)");
  const [a, b] = [resim(), resim()];
  a.ayarlar["panel.anahtar"] = PAROLA;
  for (const deger of [undefined, "baska-gizli"]) {
    if (deger) b.ayarlar["panel.anahtar"] = deger;
    const { farklar } = g.farkBul(a, b);
    assert.match(farklar.join(), /ayar panel\.anahtar/);
    assert.equal([PAROLA, "baska-gizli"].filter((x) => farklar.join().includes(x)).length, 0);
  }
});

test("son satır: EKSİKSİZ ya da farklarıyla EKSİK", () => {
  assert.equal(g.sonSatir({ farklar: [], ilerleyen: 0 }, resim()), "EKSİKSİZ: 2 tablo, 3 satır, 2 sayaç birebir aynı");
  assert.equal(g.sonSatir({ farklar: [], ilerleyen: 1 }, resim()), "EKSİKSİZ: 2 tablo, 3 satır, 2 sayaç birebir aynı (1 sayaç kopya sürerken ilerledi, yenisi iki okumanın arasında)");
  assert.equal(g.sonSatir({ farklar: ["bir", "iki"], ilerleyen: 0 }, resim()), "EKSİK: 2 fark: bir; iki");
  const cok = Array.from({ length: 40 }, (_, i) => `fark ${i}`);
  assert.match(g.sonSatir({ farklar: cok, ilerleyen: 0 }, resim()), /^EKSİK: 40 fark: fark 0; .*fark 11; … \(ötekiler yukarıda\)$/);
});

// ------------------------------------------------------------------------------------------------ dosya olarak çalışınca

function calistir(ortam: Record<string, string>): Promise<{ kod: number | null; cikti: string }> {
  return new Promise((bitti) => {
    const c = spawn(process.execPath, [GOREV], { env: { PATH: process.env.PATH ?? "", NODE_ENV: "test", ...ortam } });
    let cikti = "";
    c.stdout.on("data", (d) => (cikti += d));
    c.stderr.on("data", (d) => (cikti += d));
    c.on("close", (kod) => bitti({ kod, cikti }));
  });
}
const deger = (cikti: string, ad: string) => new RegExp(`^${ad}=(\\S+)$`, "m").exec(cikti)?.[1];

test("anahtar: ilk koşuda üretir, yineleyince aynısını yazar; aynı KOSU hiçbir şey yapmaz; gizliler görünmez", async () => {
  const k = join(yeniKlasor(), "durum");
  mkdirSync(k);
  const ilk = await calistir({ DURUM_KLASORU: k, KIP: "anahtar", KOSU: "a1" });
  assert.equal(ilk.kod, 0, ilk.cikti);
  const [acik, dogrulayici] = [deger(ilk.cikti, "GOREV_ACIK_ANAHTAR"), deger(ilk.cikti, "YENI_VERITABANI_DOGRULAYICI")];
  assert.match(acik ?? "", /^acik1\.[A-Za-z0-9_-]{43}$/);
  assert.match(dogrulayici ?? "", /^SCRAM-SHA-256\$4096:/);
  const ikinci = await calistir({ DURUM_KLASORU: k, KIP: "anahtar", KOSU: "a2" });
  assert.equal(deger(ikinci.cikti, "GOREV_ACIK_ANAHTAR"), acik);
  assert.equal(deger(ikinci.cikti, "YENI_VERITABANI_DOGRULAYICI"), dogrulayici);
  const ayni = await calistir({ DURUM_KLASORU: k, KIP: "anahtar", KOSU: "a1" });
  assert.equal(ayni.kod, 0);
  assert.match(ayni.cikti, /daha önce çalıştı/);
  assert.equal(deger(ayni.cikti, "GOREV_ACIK_ANAHTAR"), undefined);
  // Gizliler dosyada, 0600; çıktıda yok
  const gizliler = readdirSync(k).filter((d) => d !== "kosular");
  assert.ok(gizliler.length >= 1);
  for (const d of gizliler) {
    assert.equal(statSync(join(k, d)).mode & 0o777, 0o600, d);
    const icerik = JSON.parse(readFileSync(join(k, d), "utf8")) as Record<string, string>;
    const gizli = [icerik.ozel, icerik.gizli].filter(Boolean);
    assert.equal(gizli.length, 2);
    const hepsi = ilk.cikti + ikinci.cikti + ayni.cikti;
    assert.equal(gizli.filter((x) => hepsi.includes(x) || hepsi.includes(x.replace(/^ozel1\./, ""))).length, 0, "gizli çıktıda");
    assert.equal(g.acikAnahtar(icerik.ozel), acik);
  }
});

test("aynı anda başlayan görevler: aynı KOSU'yu yalnız biri çalıştırır; ilk anahtarı da yalnız biri üretir", async () => {
  const k = yeniKlasor();
  const ayni = await Promise.all(Array.from({ length: 6 }, () => calistir({ DURUM_KLASORU: k, KIP: "anahtar", KOSU: "tek" })));
  assert.equal(ayni.filter((x) => deger(x.cikti, "GOREV_ACIK_ANAHTAR")).length, 1);
  assert.equal(ayni.filter((x) => /daha önce çalıştı/.test(x.cikti)).length, 5);
  const k2 = yeniKlasor();
  const baska = await Promise.all(Array.from({ length: 6 }, (_, i) => calistir({ DURUM_KLASORU: k2, KIP: "anahtar", KOSU: `b${i}` })));
  assert.equal(new Set(baska.map((x) => deger(x.cikti, "GOREV_ACIK_ANAHTAR"))).size, 1);
  assert.equal(new Set(baska.map((x) => deger(x.cikti, "YENI_VERITABANI_DOGRULAYICI"))).size, 1);
});

test("yanlış girdi: çıkış 2, açık ileti, yığın izi yok; KOSU harcanmaz", async () => {
  const k = yeniKlasor();
  const r = await calistir({ DURUM_KLASORU: k, KIP: "son", KOSU: "s1", YENI_SUNUCU: "yeni.deneme.test" });
  assert.equal(r.kod, 2, r.cikti);
  assert.match(r.cikti, /ESKI_ADRES_MUHURLU/);
  assert.doesNotMatch(r.cikti, /\n\s+at /);
  assert.equal(g.kosuBaslat(k, "s1", "son").yeni, true, "yanlış girdiyle KOSU kullanılmış sayılmaz");
});

test("anahtarı olmayan görev adresi açamaz: önce anahtar kipi istenir", async () => {
  const { ESKI_ADRES_MUHURLU } = TAM();
  const r = await calistir({ DURUM_KLASORU: yeniKlasor(), KIP: "bak", KOSU: "b", ESKI_ADRES_MUHURLU });
  assert.notEqual(r.kod, 0);
  assert.match(r.cikti, /KIP=anahtar/);
  assert.ok(!r.cikti.includes("deneme.test"));
});

// --------------------------------------------------------------------------------------- herkese açık depoda gizli yoktur

test("taşıma dosyalarında gerçek adres, IP ya da doldurulmuş yer tutucu yok", () => {
  const kok = join(__dirname, "..", "scripts/tasima");
  const dosyalar = readdirSync(kok, { recursive: true, encoding: "utf8" }).filter((d) => statSync(join(kok, d)).isFile());
  assert.ok(dosyalar.length >= 3);
  // Belgelerin örnek aralıkları (RFC 5737), Docker'ın ad sunucusu, yerel adresler, uydurma sürüm numarası
  const serbest = /^(127\.0\.0\.\d+|0\.0\.0\.0|192\.0\.2\.\d+|198\.51\.100\.\d+|203\.0\.113\.\d+|10\.0\.0\.0)$/;
  for (const d of dosyalar) {
    const icerik = readFileSync(join(kok, d), "utf8");
    const ipler = [...icerik.matchAll(/(?<![\d.])\d{1,3}(?:\.\d{1,3}){3}(?![\d.])/g)].map((m) => m[0]).filter((x) => !serbest.test(x));
    assert.deepEqual(ipler, [], `${d}: IP`);
    assert.doesNotMatch(icerik, /sslip\.io|nip\.io|laffogato|ladmin/i, d);
  }
  for (const d of ["compose.gorev.yml", "compose.kapi.yml"]) {
    const icerik = readFileSync(join(kok, d), "utf8");
    assert.match(icerik, /__[A-Z0-9_]+__/, `${d}: yer tutucular duruyor`);
    assert.doesNotMatch(icerik, /^\s*ports:/m, `${d}: sunucuda yeni kapı açılmaz`);
  }
  const gorev = readFileSync(join(kok, "compose.gorev.yml"), "utf8");
  assert.ok(gorev.indexOf("sha256sum -c") > 0 && gorev.indexOf("sha256sum -c") < gorev.indexOf("exec node"), "özet denetimi çalıştırmadan önce");
  assert.match(gorev, /restart: ["']no["']/);
});
