// Kasaya giden AsilPOS Uzaktan anahtarı şubeye göre (src/lib/asilpos/uzaktan-anahtari.ts; docs/ASILPOS.md › Şubenin
// Uzaktan anahtarı): her mağaza ve yurt dışı şubesi kendi anahtarıyla, kafeler ortak anahtarla bağlanır; şubenin anahtarı
// tanımlı değilse Uzaktan çifti gitmez. Tuzla ve Marina'nın kurulum ve bağlantı yanıtı bayt bayt aynı. Şube anahtarını tanımayan
// kasa sürümü (0.88.0'dan eski) yanıtta hiçbir şey yazmaz, yeniden başlamaz.
// Bütün anahtarlar uydurma. Uçlar gerçek Postgres'te: tests/asilpos-kurulum-db.test.ts, tests/kasa-baglanti-ozellikler-db.test.ts
// Çalıştırma: npx tsx --test tests/uzaktan-anahtari.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";

import { createElement } from "react";

import { ciz } from "./helpers/sunucu-cizimi";

import { UzaktanAnahtariNotu } from "../src/components/sube-islemleri/uzaktan-anahtari";
import { anahtarUyarilari, ortakKasalar, type AnahtarUyumu } from "../src/lib/asilpos/anahtar-uyumu";
import { dagitilanBaglantilar } from "../src/lib/asilpos/baglanti-dagitim";
import { ESKI_ENV_ONEKI, TEL_UZAK_ADRES_ENV, TEL_UZAK_ANAHTAR_ENV, UZAK_ONCEKI_ENV } from "../src/lib/asilpos/eski-adlar";
import { kurulumBaglantilari } from "../src/lib/asilpos/kurulum";
import { kurulumMail } from "../src/lib/asilpos/kurulum-mail";
import { SUBE_ANAHTARI_ENV, subeAnahtarAdi, subeEtiketi, uzaktanDurumu, type UzaktanSubesi } from "../src/lib/asilpos/uzaktan-anahtari";

const read = (p: string) => readFileSync(join(__dirname, "..", p), "utf8");
const URL_ = "https://uzaktan.ornek.invalid";
const ORTAK = "c".repeat(40);
const SUBE = "k".repeat(44);
const SYNC = "k".repeat(43);
const ENV = { ASILPOS_CLOUD_URL: URL_, ASILPOS_CLOUD_SECRET: ORTAK, ASILPOS_SITE_URL: "https://site.ornek.invalid", ASILPOS_SITE_SECRET: "s".repeat(40) };

const TUZLA: UzaktanSubesi = { id: "tuzla", country: "TR", businessType: "kafe" };
const MARINA: UzaktanSubesi = { id: "marina", country: "TR", businessType: "kafe" };
const NAIROBI: UzaktanSubesi = { id: "nairobi-1", country: "KE", businessType: "perakende" };
/** Kuralın üç yüzü: yurt dışı mağaza, yurt dışı kafe, Türkiye'de mağaza */
const YABANCILAR: UzaktanSubesi[] = [NAIROBI, { id: "mombasa", country: "KE", businessType: "kafe" }, { id: "kadikoy-magaza", country: "TR", businessType: "perakende" }];

const kurulum = (sube: UzaktanSubesi | null, site: boolean, env: Record<string, string | undefined> = ENV) =>
  kurulumBaglantilari({ panelUrl: "https://panel.ornek.invalid", syncSecret: SYNC, site, sube, env });

/** Şube anahtarını tanımayan kasa sürümünün (0.88.0'dan eski) yazacakları: kasa deposu server/sync/baglanti-dagitim.ts dagitimFarki'nin beyaz listesi ve çift kuralı */
function eskiKasa(yanit: { surum: string; baglanti: Record<string, string> }, simdi: Record<string, string>): { yazilan: Record<string, string>; uygulandiSayilan: string } {
  const yeniAd = (k: string) => (k.startsWith(ESKI_ENV_ONEKI) ? `ASILPOS_${k.slice(ESKI_ENV_ONEKI.length)}` : k);
  const gelen = Object.fromEntries(Object.entries(yanit.baglanti).map(([k, v]) => [yeniAd(k), v]));
  const yazilan: Record<string, string> = {};
  for (const [adres, gizli] of [["ASILPOS_CLOUD_URL", "ASILPOS_CLOUD_SECRET"], ["LAFFOGATO_URL", "LAFFOGATO_SYNC_SECRET"]] as const) {
    if (!simdi[adres] || !gelen[adres] || !gelen[gizli]) continue;
    if (simdi[adres] !== gelen[adres]) yazilan[adres] = gelen[adres];
    if (simdi[gizli] !== gelen[gizli]) yazilan[gizli] = gelen[gizli];
  }
  return { yazilan, uygulandiSayilan: Object.keys(yazilan).length ? "" : yanit.surum };
}

describe("kafe: bugünkü yanıt bayt bayt", () => {
  // Değerler main'in 0.124.0 koduyla (bu kural gelmeden) aynı uydurma ortamdan yazdırıldı. Değişirse canlı kasalar ayarlarını
  // yeniden yazıp yeniden başlar
  const KURULUM_SITELI = `{"LAFMALIYET_URL":"https://panel.ornek.invalid","LAFMALIYET_SYNC_SECRET":"${SYNC}","${TEL_UZAK_ADRES_ENV}":"${URL_}","${TEL_UZAK_ANAHTAR_ENV}":"${ORTAK}","LAFFOGATO_URL":"https://site.ornek.invalid","LAFFOGATO_SYNC_SECRET":"${"s".repeat(40)}"}`;
  const DAGITIM_SITELI = `{"surum":"56869334f3fb95b5","baglanti":{"LAFFOGATO_SYNC_SECRET":"${"s".repeat(40)}","LAFFOGATO_URL":"https://site.ornek.invalid","${TEL_UZAK_ANAHTAR_ENV}":"${ORTAK}","${TEL_UZAK_ADRES_ENV}":"${URL_}"}}`;
  const DAGITIM_SITESIZ = `{"surum":"728452e6d5b80249","baglanti":{"${TEL_UZAK_ANAHTAR_ENV}":"${ORTAK}","${TEL_UZAK_ADRES_ENV}":"${URL_}"}}`;

  for (const sube of [TUZLA, MARINA]) {
    test(`${sube.id}: kurulum yanıtı, bağlantı yanıtı ve özeti aynı; şubenin anahtarı tanımlı olsa da panel onu göndermez`, () => {
      for (const env of [ENV, { ...ENV, [subeAnahtarAdi(sube.id)!]: SUBE }]) {
        assert.equal(JSON.stringify(kurulum(sube, true, env)), KURULUM_SITELI);
        assert.equal(JSON.stringify(dagitilanBaglantilar(env, { site: true, sube })), DAGITIM_SITELI);
        assert.deepEqual(uzaktanDurumu(sube, env), { durum: "ortak" });
      }
      // Anahtar sınamasının sürümü (şubesiz okuma) kasanın yanıtıyla aynı kalır
      assert.equal(JSON.stringify(dagitilanBaglantilar(ENV)), DAGITIM_SITELI);
    });
  }

  test("sitesiz Türkiye kafesi: ortak çift ve bugünkü özeti; ülkesi ve iş türü okunmuş varsayılan satır", () => {
    assert.equal(JSON.stringify(dagitilanBaglantilar(ENV, { site: false, sube: { id: "kadikoy", country: "TR", businessType: "kafe" } })), DAGITIM_SITESIZ);
  });
});

describe("mağaza ve yurt dışı şubesi: kendi anahtarıyla", () => {
  test("şubenin anahtarı tanımlı değil: kurulumda da bağlantı yanıtında da Uzaktan çifti yok (site bağından bağımsız)", () => {
    for (const sube of YABANCILAR) {
      assert.deepEqual(kurulum(sube, false), { LAFMALIYET_URL: "https://panel.ornek.invalid", LAFMALIYET_SYNC_SECRET: SYNC }, sube.id);
      assert.deepEqual(dagitilanBaglantilar(ENV, { site: false, sube }), { surum: "", baglanti: {} }, sube.id);
      for (const yanit of [kurulum(sube, true), dagitilanBaglantilar(ENV, { site: true, sube })]) assert.ok(!JSON.stringify(yanit).includes(ORTAK), sube.id);
      const ad = subeAnahtarAdi(sube.id);
      assert.deepEqual(uzaktanDurumu(sube, ENV), { durum: "bekliyor", ad, eksik: "yok" });
    }
  });

  test("şubenin anahtarı tanımlı: adres ve ASILPOS_CLOUD_SUBE_SECRET; özet şubenin", () => {
    const env = { ...ENV, ASILPOS_CLOUD_SECRET_NAIROBI1: ` ${SUBE} ` };
    assert.deepEqual(kurulum(NAIROBI, false, env), { LAFMALIYET_URL: "https://panel.ornek.invalid", LAFMALIYET_SYNC_SECRET: SYNC, [TEL_UZAK_ADRES_ENV]: URL_, [SUBE_ANAHTARI_ENV]: SUBE });
    const y = dagitilanBaglantilar(env, { site: false, sube: NAIROBI });
    assert.deepEqual(y.baglanti, { [SUBE_ANAHTARI_ENV]: SUBE, [TEL_UZAK_ADRES_ENV]: URL_ });
    assert.match(y.surum, /^[0-9a-f]{16}$/);
    assert.notEqual(y.surum, dagitilanBaglantilar(ENV, { site: false, sube: TUZLA }).surum);
    assert.ok(!JSON.stringify(y).includes(ORTAK) && !(TEL_UZAK_ANAHTAR_ENV in y.baglanti));
    assert.deepEqual(uzaktanDurumu(NAIROBI, env), { durum: "sube", ad: "ASILPOS_CLOUD_SECRET_NAIROBI1" });
    // Öbür şubenin anahtarı bu şubeye gitmez
    assert.deepEqual(dagitilanBaglantilar(env, { site: false, sube: YABANCILAR[1] }), { surum: "", baglanti: {} });
  });

  test("geçersiz şube anahtarı kullanılmaz: kısa, ortak anahtarla (iki adı, önceki değerleri) ya da başka şubeninkiyle aynı", () => {
    const ad = "ASILPOS_CLOUD_SECRET_NAIROBI1";
    const dene = (env: Record<string, string>, eksik: string) => {
      assert.deepEqual(dagitilanBaglantilar(env, { site: false, sube: NAIROBI }), { surum: "", baglanti: {} }, eksik);
      assert.deepEqual(Object.keys(kurulum(NAIROBI, false, env)), ["LAFMALIYET_URL", "LAFMALIYET_SYNC_SECRET"], eksik);
      assert.deepEqual(uzaktanDurumu(NAIROBI, env), { durum: "bekliyor", ad, eksik });
    };
    dene({ ...ENV, [ad]: ORTAK }, "ortakla-ayni");
    for (const ortakAdi of ["ASILPOS_CLOUD_SECRET_ONCEKI", TEL_UZAK_ANAHTAR_ENV, UZAK_ONCEKI_ENV]) dene({ ...ENV, [ortakAdi]: SUBE, [ad]: SUBE }, "ortakla-ayni");
    dene({ ...ENV, [ad]: SUBE, ASILPOS_CLOUD_SECRET_TUZLA: SUBE }, "baska-subeyle-ayni");
    dene({ ...ENV, [ad]: SUBE, ASILPOS_CLOUD_SECRET_TUZLA_ONCEKI: SUBE }, "baska-subeyle-ayni");
    dene({ ...ENV, [ad]: "k".repeat(31) }, "kisa");
    // Şubenin kendi önceki değeri engel değil (şube anahtarı değişimi)
    assert.equal(uzaktanDurumu(NAIROBI, { ...ENV, [ad]: SUBE, [`${ad}_ONCEKI`]: SUBE }).durum, "sube");
  });

  test("bilinmeyen şube (kütükte yok): Uzaktan çifti gitmez; panel Uzaktan'ı dağıtmıyorsa beklenen anahtar da yok", () => {
    assert.deepEqual(dagitilanBaglantilar(ENV, { site: false, sube: null }), { surum: "", baglanti: {} });
    assert.deepEqual(uzaktanDurumu(NAIROBI, {}), { durum: "kapali" });
    assert.deepEqual(uzaktanDurumu(TUZLA, { ASILPOS_CLOUD_URL: URL_ }), { durum: "kapali" });
    assert.deepEqual(kurulum(NAIROBI, false, { ASILPOS_CLOUD_SECRET_NAIROBI1: SUBE }), { LAFMALIYET_URL: "https://panel.ornek.invalid", LAFMALIYET_SYNC_SECRET: SYNC }, "adres yoksa anahtar da gitmez");
  });

  test("şubenin ortamdaki adı Uzaktan ve kasayla aynı kuralla (kasa deposu shared/baglanti.ts subeEtiketi)", () => {
    assert.deepEqual(["marina", "tuzla-2", "Kadıköy", "nairobi-1"].map(subeEtiketi), ["MARINA", "TUZLA2", "KADIKOY", "NAIROBI1"]);
    assert.equal(subeAnahtarAdi("nairobi-1"), "ASILPOS_CLOUD_SECRET_NAIROBI1");
    // ONCEKI ortak anahtarın önceki değerinin adı: o kimlikte şube anahtar alamaz
    assert.equal(subeAnahtarAdi("onceki"), null);
    assert.deepEqual(dagitilanBaglantilar({ ...ENV, ASILPOS_CLOUD_SECRET_ONCEKI: SUBE }, { site: false, sube: { ...NAIROBI, id: "onceki" } }), { surum: "", baglanti: {} });
  });
});

describe("şube anahtarını tanımayan kasa sürümü (0.88.0'dan eski): yanıt kasayı bozmaz", () => {
  const KURULU = { ASILPOS_CLOUD_URL: URL_, ASILPOS_CLOUD_SECRET: ORTAK };

  test("çift gelmeyince de tanımadığı ad gelince de hiçbir şey yazmaz (yeniden başlamaz)", () => {
    const anahtarsiz = dagitilanBaglantilar(ENV, { site: false, sube: NAIROBI });
    const anahtarli = dagitilanBaglantilar({ ...ENV, ASILPOS_CLOUD_SECRET_NAIROBI1: SUBE }, { site: false, sube: NAIROBI });
    assert.deepEqual(eskiKasa(anahtarsiz, KURULU), { yazilan: {}, uygulandiSayilan: "" });
    // Yeni adı tanımadığı hâlde `uygulanan` olarak bu özeti bildirir: panel bu yüzden "şube anahtarını aldı" DEMEZ
    assert.deepEqual(eskiKasa(anahtarli, KURULU), { yazilan: {}, uygulandiSayilan: anahtarli.surum });
    // Şube anahtarı kendi adıyla gider: ortak anahtarın adıyla gelen değeri kasa ortak anahtar olarak yazardı
    assert.deepEqual(eskiKasa({ surum: "a".repeat(16), baglanti: { [TEL_UZAK_ADRES_ENV]: URL_, [TEL_UZAK_ANAHTAR_ENV]: SUBE } }, KURULU).yazilan, { ASILPOS_CLOUD_SECRET: SUBE });
  });

  test("ortak anahtar değişince yeni değer yalnız kafelere gider", () => {
    const yeni = { ...ENV, ASILPOS_CLOUD_SECRET: "d".repeat(40) };
    assert.deepEqual(eskiKasa(dagitilanBaglantilar(yeni, { site: false, sube: NAIROBI }), KURULU).yazilan, {});
    assert.deepEqual(eskiKasa(dagitilanBaglantilar(yeni, { site: false, sube: TUZLA }), KURULU).yazilan, { ASILPOS_CLOUD_SECRET: "d".repeat(40) });
  });
});

describe("panelin ekranları ve uyum raporu", () => {
  const NOW = new Date("2026-12-22T09:00:00Z");
  const SURUM = dagitilanBaglantilar(ENV).surum;
  const at = "2026-12-22T08:00:00Z";
  const durum: AnahtarUyumu = {
    kasalar: { marina: { uygulanan: SURUM, guncel: SURUM, at }, "nairobi-1": { uygulanan: "eski", guncel: SURUM, at } },
    sinama: { at, surum: SURUM, tetik: "kasa", sonuc: { uzaktan: { durum: "ok", http: 200, anahtar: "simdiki", oncekiTanimli: true } } },
    destek: { uzaktan: true },
  };

  test("kendi anahtarıyla bağlanan kasa ortak değerlerin uyumuna sayılmaz; önceki anahtar silinmeden önce kasasına bakılır", () => {
    assert.deepEqual(Object.keys(ortakKasalar(durum, ["nairobi-1"]).kasalar), ["marina"]);
    assert.deepEqual(ortakKasalar(durum, []), durum);
    const kafe = anahtarUyarilari({ state: ortakKasalar(durum, ["nairobi-1"]), surum: SURUM, now: NOW, env: ENV });
    assert.equal(kafe[0].durum, "oncekiKaldi");
    assert.equal(kafe[0].steps.length, 3, "mağaza yokken adımlar bugünkü gibi");
    const magazali = anahtarUyarilari({ state: ortakKasalar(durum, ["nairobi-1"]), surum: SURUM, now: NOW, env: ENV, kendiAnahtarli: ["Nairobi"] });
    assert.deepEqual(magazali[0].steps.slice(1), kafe[0].steps);
    assert.match(magazali[0].steps[0], /^Önce Nairobi kasasına bakın: .*"Şube anahtarı kullanılıyor" demeli/);
  });

  test("Şube işlemleri'nin notu değişimin sırasını söyler: önce şube anahtarı, sonra ortak anahtar", async () => {
    const metin = async (uzaktan: Parameters<typeof UzaktanAnahtariNotu>[0]["uzaktan"], ekran: "kurulum" | "sube") =>
      (await ciz(createElement(UzaktanAnahtariNotu, { uzaktan, ekran }))).replace(/<svg[\s\S]*?<\/svg>/g, "").replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");
    const bekler = uzaktanDurumu(NAIROBI, ENV);
    const sube = await metin(bekler, "sube");
    assert.match(sube, /Uzaktan için şube anahtarı bekleniyor/);
    // Panel ortak anahtarın değişip değişmediğini bilmez: cümle iki durumda da doğru olmalı
    assert.doesNotMatch(sube, /yedek durmaz/);
    assert.match(sube, /ortak anahtar değişene dek/);
    assert.match(sube, /bulut yedeği ve uzaktan yönetim durur/);
    assert.match(sube, /satış ve gün sonu sürer/i);
    assert.match(sube, /ASILPOS_CLOUD_SECRET_NAIROBI1/);
    assert.match(await metin(bekler, "kurulum"), /Kasa yine kurulur/);
    for (const u of [uzaktanDurumu(TUZLA, ENV), uzaktanDurumu(NAIROBI, {}), null]) assert.equal((await metin(u, "sube")).trim(), "", "kafede ve Uzaktan'sız panelde not yok");
  });

  test("kasa sürümüne göre karar yok: panel kasanın hangi sürümde olduğuna bakmaz, sayı yalnız belgede", () => {
    for (const f of ["src/lib/asilpos/uzaktan-anahtari.ts", "src/lib/asilpos/baglanti-dagitim.ts", "src/lib/asilpos/kurulum.ts", "src/components/sube-islemleri/uzaktan-anahtari.tsx"]) assert.doesNotMatch(read(f), /\b0\.\d+\.\d+\b|ksurum/, f);
  });

  test("kurulum e-postası beklenen anahtarda uzaktan yönetimi vaat etmez", () => {
    const o = { branchName: "Nairobi", downloadUrl: "https://x.test/asilpos/indir/k", inviteUrl: null, loginUrl: "https://x.test/giris", until: "x" };
    assert.ok(kurulumMail(o).html.includes("şubesini, gün sonu bağlantısını ve uzaktan yönetimi kendiliğinden alır"));
    const bekler = kurulumMail({ ...o, uzaktanBekliyor: true }).html;
    assert.ok(bekler.includes("şubesini ve gün sonu bağlantısını kendiliğinden alır") && !bekler.includes("uzaktan yönetimi"));
  });

  test("bağlı mı: iki kurulum yolu ve bağlantı ucu şubeyi verir; konsol ve kurulum pencereleri beklenen anahtarı söyler; değer ekrana gitmez", () => {
    for (const f of ["src/server/asilpos/kurulum.ts", "src/server/asilpos/acilis.ts"]) assert.ok(read(f).includes("site: siteBagli(branch), sube: branch })"), f);
    const uc = read("src/app/api/panel/pos/baglanti/route.ts");
    assert.ok(uc.includes("dagitilanBaglantilar(process.env, { site, sube: uzaktanSubesi })"));
    assert.ok(uc.includes("if (rapor.guncel && ortakAnahtarli) after("), "kendi anahtarlı kasa ortak değerlerin raporuna yazılmaz");
    assert.ok(read("src/components/sube-ekleme/sube-ekleme-client.tsx").includes("useMetin(uzaktanAnahtariMetin).bekleniyor"), "Şubeler ve kasalar satırı");
    for (const f of ["src/components/sube-ekleme/sube-ekleme-client.tsx", "src/components/konsol-sihirbaz/kasa-tasi.tsx"]) assert.ok(read(f).includes('<UzaktanAnahtariNotu uzaktan={sonuc.uzaktan} ekran="kurulum" />'), f);
    assert.ok(read("src/app/yonetim/(konsol)/sube/[id]/page.tsx").includes('<UzaktanAnahtariNotu uzaktan={v.uzaktan} ekran="sube" />'));
    assert.ok(read("src/app/panel/hesap/page.tsx").includes("uzaktanAnahtariBekliyor("));
    // Ekrana giden durum yalnız ad ve neden taşır
    for (const env of [ENV, { ...ENV, ASILPOS_CLOUD_SECRET_NAIROBI1: SUBE }]) for (const s of [NAIROBI, TUZLA]) assert.ok(!/c{32}|k{32}/.test(JSON.stringify(uzaktanDurumu(s, env))));
  });
});
