// Yönetim konsolunun Genel durum ve Lisans ve güncelleme sayfaları iki dilde (docs/DIL.md): sayılar, "Dikkat isteyenler"in her
// maddesi, şube kartları, sihirbazlar, kasaların satırları, parola pencereleri, kasadan ve Merkez'den gelen Türkçe metinler.
// Türkçesi ekran çevrilmeden önceki gibi (tests/fixtures/para-altin/dil-konsol-durum), İngilizcesinde Türkçe söz kalmaz.
//
// Çalıştırma: npx tsx --test tests/dil-konsol-durum.test.ts

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { before, describe, mock, test } from "node:test";

import type { Dil } from "../src/lib/dil";
import { ingilizceIletiMi } from "../src/lib/dil/hata";
import { turkceKalanlar } from "../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";

import { okunanSozler } from "./helpers/kafe-sozu";
import { durumOzeti, genelDurumlar, konsolDurumTaklitleri, konsolKabugu, konsolOlaylari, konsolParcalari, konsolSayfalari, pencereHatalari, YAZILAN } from "./helpers/konsol-durum-cizimleri";
import { turkceIz } from "./helpers/kullanici-cizimleri";
import { altin } from "./helpers/para-altin";
import { olaylariKur, parcalariCiz, SIMDI, type OlaySonucu } from "./helpers/sube-cizimleri";
import { istemciKancalari } from "./helpers/sunucu-cizimi";

istemciKancalari("/yonetim");
konsolDurumTaklitleri();
// Ağacı çözen yardımcı (coz) çocukları dizi yapar: React'in anahtar uyarısı ekranın değil testin
mock.method(console, "error", () => {});
mock.timers.enable({ apis: ["Date"], now: new Date(SIMDI) });

const DILLER = ["tr", "en"] as const;

describe("Genel durum ve Lisans ve güncelleme: Türkçesi aynı, İngilizcesi eksiksiz", () => {
  type Sayfa = { html: string; baslik: string; okumalar: string[] };
  const durum = {} as Record<Dil, Awaited<ReturnType<typeof genelDurumlar>>>;
  const cizim = {} as Record<Dil, Record<string, string>>;
  const olay = {} as Record<Dil, Record<string, OlaySonucu & { hata: string | null }>>;
  const sayfa = {} as Record<Dil, Record<string, Sayfa>>;
  before(async () => {
    const p = await konsolParcalari();
    const parca = parcalariCiz(p);
    const o = olaylariKur(p, konsolOlaylari());
    const s = await konsolSayfalari();
    for (const dil of DILLER) {
      durum[dil] = await genelDurumlar(dil);
      cizim[dil] = Object.fromEntries(Object.entries(parca).map(([ad, f]) => [ad, f(dil)]));
      olay[dil] = {};
      for (const [ad, f] of Object.entries(o)) olay[dil][ad] = { ...(await f(dil)), hata: pencereHatalari[ad] };
      sayfa[dil] = {};
      for (const [ad, f] of Object.entries(s)) sayfa[dil][ad] = await f(dil);
    }
  });
  const izler = (x: Record<string, string>) => Object.fromEntries(Object.entries(x).map(([ad, html]) => [ad, turkceIz(html)]));

  test("Türkçe özet, maddeler ve kartlar çevrilmeden önceki gibi", () =>
    altin("dil-konsol-durum/durumlar", Object.fromEntries(Object.entries(durum.tr).map(([ad, d]) => [ad, durumOzeti(d)]))));

  test("Türkçe çizim ekran çevrilmeden önceki gibi", () => {
    // İskeletin ortak kabı (Yukleniyor) aynı üç özniteliği başka sırayla yazar; kayıt eski sırayla
    const eskiSira = (html: string) => html.replace(/<div aria-busy="true" aria-label="Yükleniyor" class="([^"]*)">/g, '<div class="$1" aria-busy="true" aria-label="Yükleniyor">');
    altin("dil-konsol-durum/parcalar", izler(Object.fromEntries(Object.entries(cizim.tr).map(([ad, html]) => [ad, eskiSira(html)]))));
  });

  test("Türkçe sayfalar ve sekme başlıkları çevrilmeden önceki gibi", () =>
    altin("dil-konsol-durum/sayfalar", Object.fromEntries(Object.entries(sayfa.tr).map(([ad, x]) => [ad, { baslik: x.baslik, ...turkceIz(x.html) }]))));

  test("dokununca Türkçe bildirim, pencere, hata ve gönderilen değer çevrilmeden önceki gibi", () =>
    altin("dil-konsol-durum/dokunuslar", Object.fromEntries(Object.entries(olay.tr).map(([ad, r]) => [ad, { ...r, html: turkceIz(r.html), pencere: r.pencere && turkceIz(r.pencere) }]))));

  const kalanlar = (soz: string) => turkceKalanlar(soz, TURKCE_ASCII).map((t) => `"${t}" … ${soz.slice(Math.max(0, soz.indexOf(t) - 50), soz.indexOf(t) + 50)}`);
  const bildirim = (r: OlaySonucu) => r.bildirimler.map((b) => `${b.metin} ${b.aciklama ?? ""}`).join(" ");
  const soz = (html: string) => okunanSozler(html).replaceAll("&#x27;", "'").replace(/\s+([:;,.)])/g, "$1").replace(/\( /g, "(");
  /** Bilerek Türkçe yazılmış adlar: kişinin yazdığı gibi kalır */
  const adsiz = (metin: string) => Object.values(YAZILAN).reduce((m, ad) => m.replaceAll(ad, "X"), metin);

  test("İngilizcesinde Türkçe söz kalmaz: her madde, kart, satır, pencere, sayfa ve bildirim", () => {
    const kalan: string[] = [];
    for (const [ad, html] of Object.entries(cizim.en)) if (!ad.startsWith("iskelet")) kalan.push(...kalanlar(okunanSozler(html)).map((k) => `${ad}: ${k}`));
    for (const [ad, r] of Object.entries(olay.en)) for (const m of [okunanSozler(r.html), okunanSozler(r.pencere ?? ""), bildirim(r)]) kalan.push(...kalanlar(m).map((k) => `dokunuş, ${ad}: ${k}`));
    for (const [ad, x] of Object.entries(sayfa.en)) kalan.push(...kalanlar(adsiz(`${x.baslik} ${okunanSozler(x.html)}`)).map((k) => `${ad}: ${k}`));
    assert.deepEqual([...new Set(kalan)], []);
  });

  test("istekten önce çizilen kabukta dile bağlı metin yok; iskeletin adı sayfanın dilinden", async () => {
    for (const yol of ["genel", "lisans"] as const) assert.equal(soz(await konsolKabugu(yol)).replaceAll("Yükleniyor", "").trim(), "", yol);
    assert.doesNotMatch(readFileSync(join(__dirname, "../src/app/yonetim/(konsol)/genel-durum.tsx"), "utf8"), /aria-label="/);
  });

  test("sekme başlıkları konsolun bölüm adları; başlık konsolun adıyla biter", () => {
    assert.deepEqual([...new Set(Object.values(sayfa.en).map((x) => x.baslik))], ["Overview", "Licence and updates"]);
    for (const yol of ["page.tsx", "lisans/page.tsx"]) assert.match(readFileSync(join(__dirname, "../src/app/yonetim/(konsol)", yol), "utf8"), /sayfaBasligi\([\s\S]{0,120}"konsol"\)/, yol);
  });

  test("maddelerin sırası, rengi ve bağlantısı, kartların rengi ve sayılar iki dilde aynı", () => {
    for (const [ad, en] of Object.entries(durum.en)) {
      const tr = durum.tr[ad];
      const sade = (d: typeof en) => ({ ...durumOzeti(d), uzaktanHatasi: !!d.uzaktanHatasi, dikkat: d.dikkat.map(({ tur, ton, href, dis }) => ({ tur, ton, href, dis })), subeKartlari: d.subeKartlari.map((k) => ({ ...k, durum: "" })) });
      assert.deepEqual(sade(en), sade(tr), ad);
    }
    assert.equal(new Set(Object.values(durum.en).flatMap((d) => d.dikkat.map((m) => m.tur))).size, 12, "her madde türü okunuyor");
    assert.equal(new Set(Object.values(durum.en).flatMap((d) => d.subeKartlari.map((k) => k.durum))).size, 8, "her kart durumu okunuyor");
  });

  test("kartın ve satırın simgesi dile bağlı değil", () => {
    const simgeler = (html: string) => [...html.matchAll(/lucide-[a-z0-9-]+/g)].map((m) => m[0]);
    for (const [ad, html] of Object.entries(cizim.en)) assert.deepEqual(simgeler(html), simgeler(cizim.tr[ad]), ad);
    for (const ad of ["wifi", "wifi-off", "circle-check", "clock-3", "key-round", "circle-dashed"]) {
      assert.ok(Object.entries(cizim.en).some(([k, html]) => k.startsWith("kartlar") && html.includes(`lucide-${ad}`)), ad);
    }
  });

  test("Dikkat isteyenler: maddeler sade İngilizceyle", () => {
    const madde = (ad: string, tur: string) => durum.en[ad].dikkat.filter((m) => m.tur === tur).map((m) => `${m.baslik} | ${m.metin} | ${m.eylem}`);
    assert.deepEqual(madde("dolu", "kasa-sessiz"), ["South’s till hasn’t been seen for 24 hours | The till computer may be off or not connected to the internet. Ends of day and updates come through once the till connects. | Go to the branch"]);
    assert.deepEqual(madde("dolu", "kasa-eski-surum"), [
      "South’s till is on an old version | The till has 0.50.0; the latest version is 0.60.0. The till installs the new version while the day is closed. | Go to updates",
      "East’s till is on an old version | The till has an old version; the latest version is 0.60.0. The till installs the new version while the day is closed. | Go to updates",
    ]);
    assert.deepEqual(madde("dolu", "sube-gecis-yok"), ["West has no switch-over day | Until you enter it, the days that arrive count as trial days and the sales and reports look empty. Choose the first day of real sales. | Enter the day"]);
    assert.deepEqual(madde("gerçek gün geliyor", "sube-gecis-yok"), ["West has no switch-over day | Real days are arriving from the till, but they aren’t counted. Choose the first day of real sales. | Enter the day"]);
    assert.match(madde("bir kod", "kurtarma-kodu")[0], /^1 recovery code left \|/);
    assert.match(madde("iki kod", "kurtarma-kodu")[0], /^2 recovery codes left \|/);
    assert.match(madde("dolu", "iki-adim-yonetici")[0], /^2-step verification is off for 1 admin \|/);
    assert.match(madde("üç yöneticide iki adımlı yok", "iki-adim-yonetici")[0], /^2-step verification is off for 3 admins \|/);
  });

  test("özet: sayılar, tekil ve çoğul, Uzaktan'a ulaşılamayınca nedeni", () => {
    assert.match(soz(cizim.en["özet, dolu"]), /Tills online 2 \/ 3 tills online/);
    assert.match(soz(cizim.en["özet, dolu"]), /1 of 3 tills have it/);
    assert.match(soz(cizim.en["özet, sakin"]), /1 of 1 till has it/);
    assert.match(soz(cizim.en["özet, bir kapalı şube"]), /Open branches 1 1 closed branch /);
    assert.match(soz(cizim.en["özet, sakin"]), /No closed branches/);
    assert.match(soz(cizim.en["özet, Uzaktan kapalı"]), /AsilPOS Uzaktan couldn’t be reached\./);
    // Ucun tanınmayan Türkçe cümlesi yerine panelin cümlesi
    assert.match(soz(cizim.en["özet, Uzaktan'ın kendi cümlesi"]), /AsilPOS Uzaktan refused the request\./);
    assert.match(soz(sayfa.en["Lisans, ucun kendi cümlesi"].html), /AsilPOS Uzaktan refused the request\./);
    assert.match(soz(cizim.en["dikkat, bir kod"]), /1 item\b/);
    assert.match(soz(cizim.en["dikkat, dolu"]), /13 items/);
  });

  test("sihirbazların adı tek katalogdan", () => {
    const s = soz(cizim.en.sihirbazlar);
    for (const ad of ["New branch", "Quick add", "Move a till to a new computer", "Add an admin", "Close a branch", "Update a till", "Switch to AsilPOS"]) assert.ok(s.includes(ad), ad);
  });

  test("Merkez'in ve kasanın Türkçe metinleri kasanın kendi İngilizcesiyle; tanınmayan söz genel cümleyle", () => {
    const satir = (ad: string) => soz(cizim.en[`kasa, ${ad}`]);
    const lisans: Record<string, string> = {
      etkin: "Licence active",
      bitiyor: "The licence ends on 12 December 2026: 3 days left",
      "bir gün": "The licence ends on 1 May 2027: 1 day left",
      tarihli: "Licence active until 30 June 2027",
      deneme: "Trial period: 9 days left",
      "deneme, bir gün": "Trial period: 1 day left",
      "süre, uyarı": "The licence has expired: new sales close in 5 days",
      "pasif, uyarı": "The licence is inactive: new sales close in 1 day",
      "deneme, çevrimdışı": "The trial period has ended: the till can’t reach AsilPOS Merkez, so sales go on. The licence is checked when the internet is back",
      "süre, kapalı": "The licence has expired: new sales are closed. Records and reports stay open",
      "pasif, kapalı": "The licence is inactive: new sales are closed. Records and reports stay open",
      tanınmayan: "Licence not active",
    };
    for (const [ad, en] of Object.entries(lisans)) assert.ok(satir(`lisans, ${ad}`).includes(` ${en} `), `${ad}: ${satir(`lisans, ${ad}`)}`);
    assert.ok(satir("lisans iletisiz").includes("Licence not active"));
    assert.match(satir("engel, panel"), /The latest version 0\.60\.0 doesn’t support a menu that comes from the Asil admin panel, so it isn’t sent to this shop and its menu stays intact\./);
    assert.match(satir("engel, kip"), /The latest version 0\.60\.0 doesn’t support this till’s menu source, so it isn’t sent/);
    assert.match(satir("engel, profil"), /doesn’t support this shop’s branch profile \(country, currency, tax\)/);
    assert.match(satir("engel, tanınmayan"), /The latest version isn’t sent to this shop\./);
    const etiketler = Object.keys(cizim.en).filter((ad) => ad.startsWith("kasa, güncelleme, ")).map((ad) => /Update on the till: (.*?) (?=Update now|$)/.exec(soz(cizim.en[ad]))?.[1]);
    assert.deepEqual(etiketler, [
      "Up to date", "Installs after the end of day", "Installing now", "Waiting for a choice at the till", "Installed", "Downloading", "Installs once the day is closed",
      "Installing", "Trying the new version", "Something went wrong; it went back to the old version", "Something went wrong", "Updates are off", "Status not known", "Status not known",
    ]);
    assert.match(satir("sabit, panelden"), /Pinned by the Asil admin panel; the till moves to this version while the day is closed\./);
    assert.match(satir("sabit, kişiden"), /Pinned by Person Two \(printer trouble\); the till is running this version\./);
    assert.match(satir("sabit, adsız"), /Pinned: build 580 .*Pinned; the till moves/);
    assert.match(satir("sürümü bilinmiyor"), /Version unknown · day open · baska · last seen 25\.11\.2026 09:29/);
    assert.match(satir("gün kapalı, çevrimdışı"), /Version 0\.60\.0 · day closed · When I send it · last seen 24\.11\.2026 03:30 Offline/);
  });

  test("dokununca gönderilen değer ve bildirimin türü iki dilde aynı; parola hatası pencerede kalır", () => {
    for (const [ad, r] of Object.entries(olay.en)) {
      const tr = olay.tr[ad];
      assert.deepEqual(r.gonderilen, tr.gonderilen, ad);
      assert.deepEqual([r.bildirimler.map((b) => b.tur), r.pencere === null, r.hata === null], [tr.bildirimler.map((b) => b.tur), tr.pencere === null, tr.hata === null], ad);
    }
    assert.equal(olay.en["sabitle, sürüm kalmadı"].hata, "Choose a version");
    const pencere = (ad: string) => soz(olay.en[ad].pencere!);
    assert.match(pencere("güncelle"), /Update North’s till\? .*gets version 0\.60\.0 and installs it only while the day is closed; if the day is open, once it is closed\. .*Request update/);
    assert.match(pencere("güncelle, kanal okunmadı"), /gets the channel’s latest version and installs it/);
    assert.match(pencere("sabitlemeyi kaldır"), /Remove the version pin from North’s till\? .*Remove pin/);
    assert.match(pencere("sabitle"), /Pin a version on North’s till .*0\.50\.0 \(on the till now\) · 2026-10-01 .*Pin version/);
  });

  test("kişinin yazdığı adlar ve notlar iki dilde yazıldığı gibi", () => {
    for (const dil of DILLER) {
      for (const ad of [YAZILAN.sube]) assert.ok(sayfa[dil]["Genel durum, yazılan adlar"].html.includes(ad), `${dil}: ${ad}`);
      for (const ad of Object.values(YAZILAN)) assert.ok(sayfa[dil]["Lisans, yazılan adlar"].html.includes(ad), `${dil}: ${ad}`);
    }
  });

  test("oturum her sayfada veriden önce okunur", () => {
    for (const [ad, x] of Object.entries(sayfa.en)) {
      assert.equal(x.okumalar[0], "oturum", ad);
      assert.deepEqual(x.okumalar, sayfa.tr[ad].okumalar, ad);
    }
  });
});

test("ürünün İngilizce adı da AsilPOS Uzaktan: kataloglarda 'remote console' yok", () => {
  const src = join(__dirname, "../src");
  const dosyalar = (readdirSync(src, { recursive: true }) as string[]).filter((f) => f.endsWith("metin.ts"));
  assert.ok(dosyalar.length > 100);
  assert.deepEqual(dosyalar.filter((f) => /remote\s+console/i.test(readFileSync(join(src, f), "utf8"))), []);
  assert.equal(ingilizceIletiMi("AsilPOS Uzaktan couldn’t be reached."), true);
});
