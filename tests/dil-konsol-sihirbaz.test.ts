// Yönetim konsolunun dört sihirbazı iki dilde (docs/DIL.md): kasayı yeni bilgisayara taşı, şubeyi kapat, kasaları güncelle,
// AsilPOS'a geçir; adımlar, kontrol listesi, kapatmanın sonuçları, pencereler, bildirimler ve sayfaların adı. Türkçesi
// ekranlar çevrilmeden önceki gibi (tests/fixtures/para-altin/dil-konsol-sihirbaz), İngilizcesinde Türkçe söz kalmaz.
//
// Çalıştırma: npx tsx --test tests/dil-konsol-sihirbaz.test.ts

import assert from "node:assert/strict";
import { before, describe, mock, test } from "node:test";

import { isValidElement, Suspense, type ReactNode } from "react";

import { sihirbazMetin } from "../src/components/konsol-sihirbaz/metin";
import { YENI_KURULUM_ONEKI } from "../src/lib/asilpos/kasa-durumu";
import type { Dil } from "../src/lib/dil";
import { turkceKalanlar } from "../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";
import { konsolSihirbazAdlari } from "../src/lib/konsol-sihirbaz-adlari-metin";
import { sihirbazKuralMetin } from "../src/lib/konsol-sihirbazlari-metin";

import { eksikDegerler } from "./helpers/dil-deger";
import { okunanSozler } from "./helpers/kafe-sozu";
import { islemDilleri, kopyalamaBildirimleri, sayfaCizimleri, sayfaIskeletleri, sihirbazMetinleri, sihirbazOlaylari, sihirbazParcalari, sihirbazTaklitleri, SUBELER } from "./helpers/konsol-sihirbaz-cizimleri";
import { turkceIz } from "./helpers/kullanici-cizimleri";
import { altin } from "./helpers/para-altin";
import { olaylariKur, parcalariCiz, SIMDI, type OlaySonucu } from "./helpers/sube-cizimleri";

sihirbazTaklitleri();
mock.timers.enable({ apis: ["Date"], now: new Date(SIMDI) });

const DILLER = ["tr", "en"] as const;
/** Sahnenin `useId`'si kancanın sırasıdır: dil kancası eklenince değişir, ekranda yazmaz */
const iz = (html: string) => turkceIz(html.replace(/«s\d+»/g, "«s»"));

describe("konsol sihirbazları: Türkçesi aynı, İngilizcesi eksiksiz", () => {
  const metinler = {} as Record<Dil, Record<string, unknown>>;
  const cizimler = {} as Record<Dil, Record<string, string>>;
  const olaylar = {} as Record<Dil, Record<string, OlaySonucu>>;
  const sayfalar = {} as Record<Dil, Record<string, { html: string; baslik: unknown }>>;
  const kopya = {} as Record<Dil, unknown>;
  /** Geçiş sayfasının şube verisini istediği diller */
  const istenen = {} as Record<Dil, Dil[]>;
  let iskeletler: Awaited<ReturnType<typeof sayfaIskeletleri>> = {};
  before(async () => {
    const p = await sihirbazParcalari();
    const parca = parcalariCiz(p);
    const s = await sayfaCizimleri();
    iskeletler = await sayfaIskeletleri();
    for (const dil of DILLER) {
      metinler[dil] = await sihirbazMetinleri(dil);
      cizimler[dil] = Object.fromEntries(Object.entries(parca).map(([ad, f]) => [ad, f(dil)]));
      olaylar[dil] = {};
      for (const [ad, f] of Object.entries(olaylariKur(p, sihirbazOlaylari(dil)))) olaylar[dil][ad] = await f(dil);
      sayfalar[dil] = {};
      islemDilleri.length = 0;
      for (const [ad, f] of Object.entries(s)) sayfalar[dil][ad] = await f(dil);
      istenen[dil] = [...islemDilleri];
      kopya[dil] = await kopyalamaBildirimleri(dil);
    }
  });

  test("Türkçe kurallar çevrilmeden önceki gibi", () => altin("dil-konsol-sihirbaz/metinler", { ...metinler.tr, kopya: kopya.tr }));

  test("Türkçe çizim ekranlar çevrilmeden önceki gibi", () => altin("dil-konsol-sihirbaz/parcalar", Object.fromEntries(Object.entries(cizimler.tr).map(([ad, html]) => [ad, iz(html)]))));

  test("Türkçe sayfalar ve sekme adları çevrilmeden önceki gibi", () =>
    altin("dil-konsol-sihirbaz/sayfalar", Object.fromEntries(Object.entries(sayfalar.tr).map(([ad, x]) => [ad, { baslik: x.baslik, ...iz(x.html) }]))));

  test("dokununca Türkçe bildirim, pencere, hata ve gönderilen değer çevrilmeden önceki gibi", () =>
    altin("dil-konsol-sihirbaz/dokunuslar", Object.fromEntries(Object.entries(olaylar.tr).map(([ad, r]) => [ad, { ...r, html: iz(r.html), pencere: r.pencere && iz(r.pencere) }]))));

  const kalanlar = (soz: string) => turkceKalanlar(soz, TURKCE_ASCII).map((t) => `"${t}" … ${soz.slice(Math.max(0, soz.indexOf(t) - 50), soz.indexOf(t) + 50)}`);
  const duz = (v: unknown): string[] => (typeof v === "string" ? [v] : v && typeof v === "object" ? Object.values(v).flatMap(duz) : []);
  /** Taklit eylem onaydan sonra da aynı soruyu döner: öneki sunucunun işaretidir, gerçek ekranda bildirime düşmez */
  const bildirim = (r: OlaySonucu) => r.bildirimler.map((b) => `${b.metin} ${b.aciklama ?? ""}`.replace(YENI_KURULUM_ONEKI, "")).join(" ");
  /** Kuralın döndürdüğünün dile bağlı olmayan yanı: cümleler dışında her alan */
  const yapi = (v: unknown): unknown =>
    Array.isArray(v) ? v.map(yapi) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, ["baslik", "metin", "neden", "engel", "surum", "etiket", "ad", "eposta", "parola"].includes(k) ? x === null : yapi(x)])) : v;

  test("İngilizcesinde Türkçe söz kalmaz: kural, adım, pencere, bildirim, sayfa ve sekme adı", () => {
    const kalan = duz(metinler.en).flatMap((t) => kalanlar(t).map((k) => `kural: ${k}`));
    // Kuralların durum adları Türkçe kimliktir ("tamam", "kasa"): ekranda yazmaz
    const kimlik = new Set(duz(metinler.tr).filter((x) => /^[a-zA-Z-]+$/.test(x) && x.length < 16));
    for (const [ad, html] of Object.entries(cizimler.en)) kalan.push(...kalanlar(okunanSozler(html)).map((k) => `${ad}: ${k}`));
    for (const [ad, r] of Object.entries(olaylar.en)) for (const soz of [okunanSozler(r.html), okunanSozler(r.pencere ?? ""), bildirim(r)]) kalan.push(...kalanlar(soz).map((k) => `dokunuş, ${ad}: ${k}`));
    for (const [ad, x] of Object.entries(sayfalar.en)) kalan.push(...kalanlar(`${okunanSozler(x.html)} ${duz(x.baslik).join(" ").replace("· konsol", "")}`).map((k) => `sayfa, ${ad}: ${k}`));
    kalan.push(...duz(kopya.en).flatMap(kalanlar));
    assert.deepEqual([...new Set(kalan)].filter((k) => !kimlik.has(k.match(/^kural: "([^"]+)" … \1$/)?.[1] ?? "")), []);
  });

  test("İngilizcesi boş değer bırakmaz ve sayıya uyar", () => {
    assert.deepEqual([...eksikDegerler(sihirbazKuralMetin), ...eksikDegerler(sihirbazMetin)], []);
    const e = sihirbazMetin.en;
    assert.deepEqual([e.guncelle.gonder(1), e.guncelle.gonder(2), e.guncelle.gonderilemedi(1), e.guncelle.gonderilemedi(2)], ["Send to 1 till", "Send to 2 tills", "Couldn’t send to 1 till", "Couldn’t send to 2 tills"]);
    const baslik = (ad: string, tur: string) => (metinler.en[ad] as { sonuclar: { tur: string; baslik: string }[] }).sonuclar.find((x) => x.tur === tur)?.baslik;
    assert.deepEqual(
      [baslik("kapatma, hepsi var", "mudur"), baslik("kapatma, çok hesap, kurulum bekliyor", "mudur"), baslik("kapatma, hepsi var", "personel"), baslik("kapatma, çok hesap, kurulum bekliyor", "personel")],
      ["1 manager account will stop working", "2 manager accounts will stop working", "1 staff account will no longer be limited to this branch", "3 staff accounts will no longer be limited to this branch"],
    );
  });

  test("sayfanın adı ve sekme adı listedeki adla aynı", () => {
    for (const dil of DILLER)
      for (const [ad, x] of Object.entries(sayfalar[dil])) {
        const beklenen = konsolSihirbazAdlari(dil)[ad.split(",")[0] as keyof ReturnType<typeof konsolSihirbazAdlari>].baslik;
        assert.deepEqual(x.baslik, dil === "tr" ? beklenen : { absolute: `${beklenen} · konsol` }, `${dil} ${ad}`);
        assert.match(x.html.replaceAll("&#x27;", "'"), new RegExp(`<h1[^>]*>${beklenen}</h1>`), `${dil} ${ad}`);
      }
  });

  test("sayfanın önceden çizilen iskeleti dilsiz: dışarıda yalnız PageSkeleton, söz DilKoku'nun içinde", () => {
    const adi = (e: ReactNode) => (isValidElement(e) ? ((e.type as { name?: string }).name ?? "") : "");
    for (const [ad, govde] of Object.entries(iskeletler)) {
      assert.equal(govde.type, Suspense, ad);
      assert.deepEqual([adi(govde.props.fallback), adi(govde.props.children)], ["PageSkeleton", "DilKoku"], ad);
    }
    assert.equal(Object.keys(iskeletler).length, 4);
  });

  test("İngilizcesi terimleri tutar: kasa, geçiş günü, asıl sözler ve düğmeler", () => {
    const soz = (html: string) => okunanSozler(html).replaceAll("&#x27;", "'").replaceAll("&quot;", '"').replaceAll("&amp;", "&");
    const gecis = soz(cizimler.en["geçir, geçti"]);
    for (const x of ["Till software is AsilPOS", "Switch-over day to AsilPOS", "South has switched to AsilPOS", "Branch page", "On the old till"]) assert.ok(gecis.includes(x) || soz(cizimler.en["geçir, liste"]).includes(x), x);
    const tasi = soz(olaylar.en["taşı, kurulu kasa, adım 2"].html);
    for (const x of ["“Restore from the cloud”", "the owner", "Last day received: 24 November 2026"]) assert.ok(tasi.includes(x), x);
    const guncelle = soz(olaylar.en["güncelle, liste, adım 3, iki kasa"].html);
    for (const x of ["Update now (0.41.0)", "Up to date; nothing is sent", "Licence and updates"]) assert.ok(guncelle.includes(x) || soz(cizimler.en["güncelle, liste"]).includes(x), x);
    const kapat = soz(olaylar.en["kapat, kapandı"].html);
    for (const x of ["East is closed", "“Reopen the branch”"]) assert.ok(kapat.includes(x), `${x}: ${kapat}`);
    // Uzaktan'ın ürün adı iki dilde "AsilPOS Uzaktan"; "remote console" denmez
    const hepsi = [...Object.values(cizimler.en), ...Object.values(olaylar.en).map((r) => r.html)].map(soz).join(" ");
    assert.doesNotMatch(hepsi, /remote console|till program\b/i);
    assert.match(hepsi, /AsilPOS Uzaktan/);
  });

  test("dil yalnız sözü değiştirir: gönderilen değer, bildirimin türü, pencere, kuralın durumu", () => {
    for (const [ad, r] of Object.entries(olaylar.en)) {
      const tr = olaylar.tr[ad];
      assert.deepEqual(r.gonderilen, tr.gonderilen, ad);
      assert.deepEqual([r.bildirimler.map((b) => b.tur), r.pencere === null], [tr.bildirimler.map((b) => b.tur), tr.pencere === null], ad);
    }
    // Geçiş gününün sonuç cümleleri sayfada kurulur: şube verisi kişinin dilinde istenir
    for (const dil of DILLER) assert.deepEqual([...new Set(istenen[dil])], [dil]);
    assert.ok(Object.values(olaylar.en).filter((r) => r.gonderilen.length).length > 15, "kaydeden dokunuşlar okunuyor");
    assert.deepEqual(yapi(metinler.en), yapi(metinler.tr));
    // Kurulu kasa sorusu önekten tanınır: pencerede önek yazmaz, soru sunucunun cümlesidir
    for (const dil of DILLER) {
      const soru = okunanSozler(olaylar[dil]["taşı, kurulu kasa sorusu"].pencere ?? "");
      assert.ok(soru.includes("Replaces the old till.") && !soru.includes("Kurulu kasa:"), `${dil}: ${soru}`);
    }
  });

  test("veri yazıldığı gibi: şubenin adı, adres, sürüm, sunucunun iletisi", () => {
    for (const b of SUBELER.filter((x) => x.active)) for (const dil of DILLER) assert.ok(okunanSozler(cizimler[dil]["kapat, liste"]).includes(b.name), `${dil} ${b.name}`);
    for (const dil of DILLER) {
      assert.ok(olaylar[dil]["geçir, bağlantı gitti"].html.includes("south@ornek.com"), dil);
      assert.ok(olaylar[dil]["taşı, bağlantı gitti, e-posta gitmedi"].html.includes("Mailbox full"), dil);
      assert.ok(cizimler[dil]["güncelle, ulaşılamadı"].includes("Not reachable"), dil);
    }
  });
});
