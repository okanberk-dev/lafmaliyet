// Ayarlar'ın aya bağlı bölümleri iki dilde (docs/DIL.md): dönem kapanışı ve kapatma penceresi, ay bazlı değişiklikler, hesap
// kuralı sürümü, stok değerleme, açılış öncesi kayıtlar. Türkçesi ekran çevrilmeden önceki gibi
// (tests/fixtures/para-altin/dil-ayarlar-ay), İngilizcesinde Türkçe söz kalmaz, kayıtlı ad ve notlar yazıldığı gibi.
//
// Çalıştırma: npx tsx --test tests/dil-ayarlar-ay.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { before, describe, mock, test } from "node:test";

import { acilisOncesiKartMetin } from "../src/app/panel/ayarlar/acilis-oncesi-metin";
import { ayDegisiklikleriMetin } from "../src/app/panel/ayarlar/ay-degisiklikleri-metin";
import { donemMetin } from "../src/app/panel/ayarlar/donem-metin";
import { hesapKuraliMetin } from "../src/app/panel/ayarlar/hesap-kurali-metin";
import { ayarBolumuMetin } from "../src/app/panel/ayarlar/sayfa-metin";
import { stokDegerlemeMetin } from "../src/app/panel/ayarlar/stok-degerleme-metin";
import { acilisOncesiHataMetin, acilisOncesiMetin } from "../src/lib/branch-backfill-metin";
import type { Dil } from "../src/lib/dil";
import { turkceKalanlar } from "../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";

import { ADAYLAR, ayMetinleri, ayOlaylari, ayParcalari, aySunucuCizimleri, ayTaklitleri } from "./helpers/ay-cizimleri";
import { okunanSozler } from "./helpers/kafe-sozu";
import { turkceIz } from "./helpers/kullanici-cizimleri";
import { altin } from "./helpers/para-altin";
import { olaylariKur, parcalariCiz, SIMDI, type OlaySonucu } from "./helpers/sube-cizimleri";

ayTaklitleri();
mock.timers.enable({ apis: ["Date"], now: new Date(SIMDI) });

const DILLER = ["tr", "en"] as const;

describe("Ayarlar'ın aya bağlı bölümleri: Türkçesi aynı, İngilizcesi eksiksiz", () => {
  const metinler = {} as Record<Dil, Record<string, unknown>>;
  const cizimler = {} as Record<Dil, Record<string, string>>;
  const olaylar = {} as Record<Dil, Record<string, OlaySonucu>>;
  before(async () => {
    const p = await ayParcalari();
    const parca = parcalariCiz(p);
    const sunucu = await aySunucuCizimleri();
    for (const dil of DILLER) {
      metinler[dil] = await ayMetinleri(dil);
      cizimler[dil] = Object.fromEntries(Object.entries(parca).map(([ad, f]) => [ad, f(dil)]));
      for (const [ad, f] of Object.entries(sunucu)) cizimler[dil][ad] = await f(dil);
      olaylar[dil] = {};
      for (const [ad, f] of Object.entries(olaylariKur(p, await ayOlaylari(dil)))) olaylar[dil][ad] = await f(dil);
    }
  });

  test("Türkçe metinler çevrilmeden önceki gibi", () => altin("dil-ayarlar-ay/metinler", metinler.tr));

  test("Türkçe çizim ekran çevrilmeden önceki gibi", () => altin("dil-ayarlar-ay/parcalar", Object.fromEntries(Object.entries(cizimler.tr).map(([ad, html]) => [ad, turkceIz(html)]))));

  test("dokununca Türkçe bildirim, pencere, hata ve gönderilen değer çevrilmeden önceki gibi", () =>
    altin("dil-ayarlar-ay/dokunuslar", Object.fromEntries(Object.entries(olaylar.tr).map(([ad, r]) => [ad, { ...r, html: turkceIz(r.html), pencere: r.pencere && turkceIz(r.pencere) }]))));

  const kalanlar = (soz: string) => turkceKalanlar(soz, TURKCE_ASCII).map((t) => `"${t}" … ${soz.slice(Math.max(0, soz.indexOf(t) - 50), soz.indexOf(t) + 50)}`);
  const duz = (v: unknown): string[] => (typeof v === "string" ? [v] : v && typeof v === "object" ? Object.entries(v).flatMap(([k, x]) => (k === "href" || k === "kind" || k === "key" ? [] : duz(x))) : []);
  const bildirim = (r: OlaySonucu) => r.bildirimler.map((b) => `${b.metin} ${b.aciklama ?? ""}`).join(" ");
  const soz = (ad: string) => okunanSozler(cizimler.en[ad]);
  const olaySozu = (ad: string) => okunanSozler(olaylar.en[ad].pencere ?? olaylar.en[ad].html);

  test("İngilizcesinde Türkçe söz kalmaz: her durum, pencere, bildirim ve ret", () => {
    const kalan: string[] = [];
    for (const [ad, v] of Object.entries(metinler.en)) kalan.push(...duz(v).flatMap((t) => kalanlar(t).map((k) => `${ad}: ${k}`)));
    for (const [ad, html] of Object.entries(cizimler.en)) kalan.push(...kalanlar(okunanSozler(html)).map((k) => `${ad}: ${k}`));
    for (const [ad, r] of Object.entries(olaylar.en)) for (const s of [okunanSozler(r.html), okunanSozler(r.pencere ?? ""), bildirim(r)]) kalan.push(...kalanlar(s).map((k) => `dokunuş, ${ad}: ${k}`));
    assert.deepEqual([...new Set(kalan)], []);
  });

  test("dokununca gönderilen değer, bildirimin türü ve açılan pencere iki dilde aynı", () => {
    for (const [ad, r] of Object.entries(olaylar.en)) {
      const tr = olaylar.tr[ad];
      assert.deepEqual(r.gonderilen, tr.gonderilen, ad);
      assert.deepEqual([r.bildirimler.map((b) => b.tur), r.pencere === null], [tr.bildirimler.map((b) => b.tur), tr.pencere === null], ad);
    }
    assert.ok(Object.values(olaylar.en).filter((r) => r.gonderilen.length).length > 20, "kaydeden dokunuşlar okunuyor");
  });

  test("dönem kapanışı İngilizcede: ay kapatılır, düğme ne yapacağını söyler", () => {
    assert.match(soz("dönem paneli"), /Close month/);
    assert.match(soz("dönem kapanışı, bir ay, tutuyor"), /Period closing Closed: October 2026/);
    assert.match(soz("dönem kapanışı, bir ay, tutuyor"), /12 invoices · 123,457\s₺ · 3 expenses · 4,500\s₺/);
    assert.match(soz("dönem kapanışı, bir ay, bir kayıt"), /1 invoice · .* · 1 expense · /);
    const bildirimi = (ad: string) => olaylar.en[ad].bildirimler[0];
    assert.deepEqual(bildirimi("ayı kapat"), { tur: "success", metin: "October 2026 closed", aciklama: "12 invoices, 1 expense recorded at closing" });
    assert.match(olaySozu("ayı kapat"), /Close October 2026\?/);
    assert.match(olaySozu("ayı kapat, açık işler"), /Close anyway/);
    assert.match(olaySozu("yeniden aç penceresi"), /Reopen August 2026\?/);
  });

  test("kişinin yazdığı veri iki dilde aynı: tedarikçi, açıklama, şube, kişi, kayıt adı", () => {
    const veri = ["Example Foods", "ABC2026000000012", "Example Paper", "Repairs", "Water pump", "Person 1"];
    for (const ad of veri) for (const dil of DILLER) assert.ok(cizimler[dil]["dönem kapanışı, dört kayıt bekliyor"].includes(ad), `${dil}: ${ad}`);
    for (const dil of DILLER) {
      const html = cizimler[dil]["açılış öncesi, her türden"];
      for (const i of ADAYLAR.filter((x) => x.title.startsWith("Item"))) assert.ok(html.includes(i.title), `${dil}: ${i.title}`);
      assert.ok(html.includes("spring 2026") && html.includes("2026-07"), `${dil}: yatırımın yazılan tarihi`);
    }
  });

  test("panelin kendi açtığı kategori ve kendi yazdığı açıklama İngilizcede okunur", () => {
    for (const ad of ["dönem kapanışı, dört kayıt bekliyor", "açılış öncesi, her türden"]) assert.match(soz(ad), /Cash purchases of supplies/, ad);
    assert.match(soz("açılış öncesi, her türden"), /Maintenance (&amp;|&) repairs/);
  });

  test("açılış öncesi kayıtların tutarı, dönemi ve tarihi İngilizce yazılır", () => {
    const m = metinler.en["önizlemeler"] as Record<string, { items: { id: number; detail: string; when: string; skip: string | null; review: string | null }[] }>;
    const satir = (id: number) => m["her türden"].items.find((i) => i.id === id)!;
    const duzBosluk = (s: string) => s.replace(/\u00a0/g, " ");
    assert.deepEqual([satir(1), satir(2), satir(5), satir(8), satir(11), satir(13)].map((i) => duzBosluk(i.detail)), ["12,000 ₺ · monthly", "1,250 ₺ · yearly", "1,234,567 ₺", "1,250.50 ₺", "2,500 ₺ · repeating", "2,500 ₺ · 15.12.2026"]);
    assert.deepEqual([satir(1), satir(2), satir(5), satir(6), satir(7), satir(8)].map((i) => i.when), ["From October 2026", "From the start", "No date", "spring 2026", "2026-07", "24.10.2026"]);
    assert.match(satir(8).skip ?? "", /^October 2026 is closed;/);
  });

  test("sunucunun Türkçe yazdığı sözler katalogdakiyle aynı: biri değişirse İngilizcesi bulunmazdı", () => {
    const sunucu = readFileSync(join(__dirname, "..", "src/server/branch-backfill.ts"), "utf8");
    const { donem, tekrarli, tarihsiz } = acilisOncesiMetin.tr;
    const { degisti, subesiDegisti, hedefBulunamadi, atamaBulunamadi, zatenGeriAlindi } = acilisOncesiHataMetin.tr;
    for (const soz of [...Object.values(donem), tekrarli, tarihsiz, degisti, subesiDegisti, hedefBulunamadi, atamaBulunamadi, zatenGeriAlindi]) assert.ok(sunucu.includes(`"${soz}"`), soz);
  });

  test("bölümün başlığı gezinmedeki adıyla aynı, iki dilde", () => {
    const basliklar = { "acilis-oncesi": acilisOncesiKartMetin, "ay-degisiklikleri": ayDegisiklikleriMetin, "hesap-kurali": hesapKuraliMetin, stok: stokDegerlemeMetin, donem: donemMetin } as const;
    for (const dil of DILLER) for (const [id, k] of Object.entries(basliklar)) assert.equal(k(dil).baslik, ayarBolumuMetin(dil)[id as keyof typeof basliklar], `${dil}: ${id}`);
  });

  test("sürüm kartının önizlemesi seçilen ayı ve sürümü söyler", () => {
    assert.match(olaySozu("sürüm 2 seç"), /From November 2026, version 2 will be used until the next saved change/);
    assert.match(olaySozu("sürüm 3 seç"), /statutory payroll/);
    assert.match(olaySozu("sürüm ileridekinden büyük"), /can’t/);
    assert.deepEqual(olaylar.en["sürüm kaydet, değişiklik yok"].bildirimler[0].metin, "No changes");
  });
});
