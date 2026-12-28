// Mühürlü kutu (src/lib/muhurlu-kutu.ts; docs/planlar/coolify-tasima.md): veritabanı adresi taşınırken panel ile taşıma
// görevi (scripts/tasima/gorev.mjs) arasında yalnız mühürlü gider, aradaki kimse okuyamaz. Biçim iki tarafta ayrı yazılı:
// burada kutu bir kez de yalnız node:crypto ile, biçimin tarifinden kurulur; görevin kendisiyle karşılıklı açılır.
// Çalıştırma: npx tsx --test tests/muhurlu-kutu.test.ts

import assert from "node:assert/strict";
import { createCipheriv, createDecipheriv, createPrivateKey, createPublicKey, diffieHellman, hkdfSync, randomBytes } from "node:crypto";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { inspect } from "node:util";

import { acikAnahtar, anahtarCifti, muhruAc, MUHUR_AMACLARI, MuhurHatasi, muhurle, panelAnahtari, type MuhurAmaci } from "../src/lib/muhurlu-kutu";

const GIZLI = "deneme-icin-uydurma-en-az-otuz-iki-karakter-0123456789";
const ADRES = "postgres://deneme:uydurma-parola@eski.deneme.test/panel?sslmode=require";
const AMACLAR: MuhurAmaci[] = ["eski-adres", "yeni-adres"];

/** Ham 32 baytın DER sarmalı (RFC 8410) */
const ozelAnahtar = (ham: Buffer) => createPrivateKey({ key: Buffer.concat([Buffer.from("302e020100300506032b656e04220420", "hex"), ham]), format: "der", type: "pkcs8" });
const acikNesne = (ham: Buffer) => createPublicKey({ key: Buffer.concat([Buffer.from("302a300506032b656e032100", "hex"), ham]), format: "der", type: "spki" });
const hamAcik = (metin: string) => Buffer.from(metin.replace(/^acik1\./, ""), "base64url");
const kutuBaytlari = (kutu: string) => Buffer.from(kutu.replace(/^v1\./, ""), "base64url");

/** Tarifin kendisi: panelin kodundan bağımsız */
function anahtar(ortak: Buffer, geciciAcik: Buffer, aliciAcik: Buffer, amac: string): Buffer {
  return Buffer.from(hkdfSync("sha256", ortak, Buffer.concat([geciciAcik, aliciAcik]), `asil-panel/tasima/v1/${amac}`, 32));
}
function elleMuhurle(alici: string, amac: string, metin: string): string {
  const gecici = ozelAnahtar(randomBytes(32));
  const geciciAcik = createPublicKey(gecici).export({ format: "der", type: "spki" }).subarray(-32);
  const ortak = diffieHellman({ privateKey: gecici, publicKey: acikNesne(hamAcik(alici)) });
  const nonce = randomBytes(12);
  const sifre = createCipheriv("aes-256-gcm", anahtar(ortak, geciciAcik, hamAcik(alici), amac), nonce);
  sifre.setAAD(Buffer.from(amac, "utf8"));
  const govde = Buffer.concat([sifre.update(metin, "utf8"), sifre.final()]);
  return `v1.${Buffer.concat([geciciAcik, nonce, sifre.getAuthTag(), govde]).toString("base64url")}`;
}
function elleAc(ozelHam: Buffer, amac: string, kutu: string): string {
  const b = kutuBaytlari(kutu);
  const ozel = ozelAnahtar(ozelHam);
  const aliciAcik = createPublicKey(ozel).export({ format: "der", type: "spki" }).subarray(-32);
  const ortak = diffieHellman({ privateKey: ozel, publicKey: acikNesne(b.subarray(0, 32)) });
  const ac = createDecipheriv("aes-256-gcm", anahtar(ortak, b.subarray(0, 32), aliciAcik, amac), b.subarray(32, 44));
  ac.setAAD(Buffer.from(amac, "utf8"));
  ac.setAuthTag(b.subarray(44, 60));
  return Buffer.concat([ac.update(b.subarray(60)), ac.final()]).toString("utf8");
}

test("mühürlenen metin yalnız alıcının anahtarıyla, aynen açılır", () => {
  assert.deepEqual([...MUHUR_AMACLARI], AMACLAR);
  const alici = anahtarCifti();
  for (const amac of AMACLAR) {
    for (const metin of [ADRES, "ğüşıöç ĞÜŞİÖÇ € 漢字", "a", "x".repeat(20_000)]) {
      assert.equal(muhruAc(alici.ozel, amac, muhurle(alici.acik, amac, metin)), metin);
    }
  }
  // Aynı metin her seferinde başka bir kutu: gecici anahtar ve nonce yeni
  const [a, b] = [muhurle(alici.acik, "eski-adres", ADRES), muhurle(alici.acik, "eski-adres", ADRES)];
  assert.notEqual(a, b);
  assert.notDeepEqual(kutuBaytlari(a).subarray(0, 32), kutuBaytlari(b).subarray(0, 32), "gecici anahtar yinelenmez");
  assert.notDeepEqual(kutuBaytlari(a).subarray(32, 44), kutuBaytlari(b).subarray(32, 44), "nonce yinelenmez");
});

test("metin biçimi: acik1.<32 bayt> ve v1.<gecici 32 | nonce 12 | etiket 16 | şifreli metin>", () => {
  const alici = anahtarCifti();
  assert.match(alici.acik, /^acik1\.[A-Za-z0-9_-]{43}$/);
  assert.equal(hamAcik(alici.acik).length, 32);
  assert.equal(acikAnahtar(alici.ozel), alici.acik);
  const kutu = muhurle(alici.acik, "yeni-adres", ADRES);
  assert.match(kutu, /^v1\.[A-Za-z0-9_-]+$/);
  assert.equal(kutuBaytlari(kutu).length, 32 + 12 + 16 + Buffer.byteLength(ADRES));
});

test("biçim tarifin kendisi: elle kurulan kutu açılır, panelin kutusu elle açılır", () => {
  // RFC 7748 § 6.1'deki Bob: ham anahtarın doğru okunduğunu dışarıdan bir değer sınar
  const bobOzel = Buffer.from("5dab087e624a8a4b79e17f8b83800ee66f3bb1292618b6fd1c2f8b27ff88e0eb", "hex");
  const bobAcik = "de9edb7d7b7dc1b4d35b61c2ece435373f8343c85b78674dadfc7e146f882b4f";
  const bob = ozelAnahtar(bobOzel);
  assert.equal(acikAnahtar(bob), `acik1.${Buffer.from(bobAcik, "hex").toString("base64url")}`);
  for (const amac of AMACLAR) {
    assert.equal(muhruAc(bob, amac, elleMuhurle(acikAnahtar(bob), amac, ADRES)), ADRES);
    assert.equal(elleAc(bobOzel, amac, muhurle(acikAnahtar(bob), amac, ADRES)), ADRES);
  }
});

test("başka amaç, başka alıcı, bozuk ya da kısalmış kutu açılmaz; hata kutuyu ve metni taşımaz", () => {
  const alici = anahtarCifti();
  const kutu = muhurle(alici.acik, "yeni-adres", ADRES);
  const bozuk = (yer: number) => {
    const b = kutuBaytlari(kutu);
    b[yer] ^= 1;
    return `v1.${b.toString("base64url")}`;
  };
  const denemeler: [string, () => string][] = [
    ["başka amaç", () => muhruAc(alici.ozel, "eski-adres", kutu)],
    ["başka alıcı", () => muhruAc(anahtarCifti().ozel, "yeni-adres", kutu)],
    ["gecici anahtar", () => muhruAc(alici.ozel, "yeni-adres", bozuk(3))],
    ["nonce", () => muhruAc(alici.ozel, "yeni-adres", bozuk(35))],
    ["etiket", () => muhruAc(alici.ozel, "yeni-adres", bozuk(50))],
    ["şifreli metin", () => muhruAc(alici.ozel, "yeni-adres", bozuk(70))],
    ["kısalmış", () => muhruAc(alici.ozel, "yeni-adres", kutu.slice(0, -4))],
    ["yalnız başlık", () => muhruAc(alici.ozel, "yeni-adres", `v1.${kutuBaytlari(kutu).subarray(0, 59).toString("base64url")}`)],
    ["başka sürüm", () => muhruAc(alici.ozel, "yeni-adres", kutu.replace(/^v1\./, "v2."))],
    ["düz adres", () => muhruAc(alici.ozel, "yeni-adres", ADRES)],
    ["base64url olmayan", () => muhruAc(alici.ozel, "yeni-adres", `${kutu.slice(0, 40)}+/${kutu.slice(42)}`)],
    ["boş", () => muhruAc(alici.ozel, "yeni-adres", "")],
  ];
  for (const [ad, calistir] of denemeler) {
    assert.throws(calistir, (e: unknown) => {
      assert.ok(e instanceof MuhurHatasi, `${ad}: MuhurHatasi bekleniyordu`);
      const yazi = inspect(e, { depth: 5 });
      assert.ok(!yazi.includes("uydurma-parola") && !yazi.includes("eski.deneme.test") && !yazi.includes(kutu.slice(5, 45)), `${ad}: hata içeriği taşıyor`);
      return true;
    }, ad);
  }
  // Kopyalarken araya giren boşluk ve satır sonu kutuyu bozmaz (değer panele elle yapıştırılır)
  assert.equal(muhruAc(alici.ozel, "yeni-adres", `  ${kutu}\n`), ADRES);
});

test("alıcının anahtarı anlaşılmazsa mühürlenmez", () => {
  const alici = anahtarCifti();
  const kisa = `acik1.${hamAcik(alici.acik).subarray(0, 31).toString("base64url")}`;
  const sifir = `acik1.${Buffer.alloc(32).toString("base64url")}`;
  for (const [ad, acik] of [["boş", ""], ["kısa", kisa], ["başka tür", alici.acik.replace("acik1.", "acik2.")], ["özel karakter", `${alici.acik}!`], ["etkisiz nokta", sifir]] as const) {
    assert.throws(() => muhurle(acik, "eski-adres", ADRES), (e: unknown) => {
      assert.ok(e instanceof MuhurHatasi, ad);
      assert.ok(!inspect(e, { depth: 5 }).includes("uydurma-parola"), `${ad}: hata metni taşıyor`);
      return true;
    }, ad);
  }
  assert.throws(() => muhurle(alici.acik, "baska" as MuhurAmaci, ADRES), MuhurHatasi);
  assert.throws(() => muhurle(alici.acik, "eski-adres", ""), MuhurHatasi, "boş metin mühürlenmez");
});

test("panelin anahtarı AUTH_SECRET'tan türer: aynı gizliden hep aynısı, başkasından başkası; kısa gizli kabul edilmez", () => {
  const a = panelAnahtari(GIZLI);
  assert.equal(panelAnahtari(GIZLI).acik, a.acik);
  assert.notEqual(panelAnahtari(`${GIZLI}x`).acik, a.acik);
  assert.equal(acikAnahtar(a.ozel), a.acik);
  // Tarif: HKDF-SHA256(AUTH_SECRET, tuz yok, "asil-panel/tasima/v1/panel-anahtari")
  const ham = Buffer.from(hkdfSync("sha256", Buffer.from(GIZLI, "utf8"), Buffer.alloc(0), "asil-panel/tasima/v1/panel-anahtari", 32));
  assert.equal(acikAnahtar(ozelAnahtar(ham)), a.acik);
  assert.equal(muhruAc(panelAnahtari(GIZLI).ozel, "yeni-adres", muhurle(a.acik, "yeni-adres", ADRES)), ADRES);
  // Oturum anahtarıyla aynı sınır (src/server/auth/session.ts): 32 karakterden kısaysa anahtar türetilmez. Geliştirmenin
  // herkesin bildiği yedek anahtarı da kullanılmaz: ondan türeyen anahtara mühürlenen adresi herkes açardı
  for (const kotu of [undefined, "", "kisa", "x".repeat(31)]) {
    assert.throws(() => panelAnahtari(kotu), (e: unknown) => e instanceof MuhurHatasi && /AUTH_SECRET/.test(e.message) && !(kotu && e.message.includes(kotu)), String(kotu?.length));
  }
  // Günlüğe yazılsa da özel anahtar ve gizli görünmez
  const yazi = `${inspect(a, { depth: 5 })}${JSON.stringify(a)}`;
  assert.ok(!yazi.includes(GIZLI) && !yazi.includes(ham.toString("hex")) && !yazi.includes(ham.toString("base64url")) && !yazi.includes(ham.toString("base64")), "özel anahtar yazıya döküldü");
});

test("taşıma görevinin kendi kopyasıyla karşılıklı: iki taraf birbirinin kutusunu açar", async () => {
  // Görev sunucuda tek dosya olarak, bağımlılıksız çalışır; kutunun kodunu kendisi taşır. İkisi ayrışırsa adres açılamaz
  const gorev = (await import(pathToFileURL(join(__dirname, "..", "scripts/tasima/gorev.mjs")).href)) as {
    anahtarCifti: () => { acik: string; ozel: unknown };
    muhurle: (acik: string, amac: string, metin: string) => string;
    muhruAc: (ozel: unknown, amac: string, kutu: string) => string;
  };
  const gorevin = gorev.anahtarCifti();
  const panelin = panelAnahtari(GIZLI);
  assert.match(gorevin.acik, /^acik1\.[A-Za-z0-9_-]{43}$/);
  for (const metin of [ADRES, "ğüşıöç ĞÜŞİÖÇ € 漢字"]) {
    // Eski adres: panel mühürler, görev açar. Yeni adres: görev mühürler, panel açar
    assert.equal(gorev.muhruAc(gorevin.ozel, "eski-adres", muhurle(gorevin.acik, "eski-adres", metin)), metin);
    assert.equal(muhruAc(panelin.ozel, "yeni-adres", gorev.muhurle(panelin.acik, "yeni-adres", metin)), metin);
  }
  assert.throws(() => gorev.muhruAc(gorevin.ozel, "yeni-adres", muhurle(gorevin.acik, "eski-adres", ADRES)), "görev başka amacın kutusunu açmaz");
  assert.throws(() => muhruAc(panelin.ozel, "eski-adres", gorev.muhurle(panelin.acik, "yeni-adres", ADRES)), MuhurHatasi);
});
