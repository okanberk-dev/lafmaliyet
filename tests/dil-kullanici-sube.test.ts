// Kullanıcılar'ın bütün parçaları iki dilde (docs/DIL.md): liste, roller, ekleme ve düzenleme pencereleri, "Giriş bilgileri",
// parola onayı. Türkçesi ekran çevrilmeden önceki çizimle aynı (tests/fixtures/para-altin/dil-kullanici-sube), İngilizcesinde
// Türkçe söz kalmaz; kişiye giden mesaj okuyanın değil kişinin dilinde. Rol tablosu mağazada mağazanın işini anlatır, yetki
// hücreleri `can`'dandır.
//
// Çalıştırma: npx tsx --test tests/dil-kullanici-sube.test.ts

import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { createElement, type ComponentProps, type ReactNode } from "react";

import type { Dil } from "../src/lib/dil";
import { cozHata } from "../src/lib/dil/hata";
import { turkceKalanlar } from "../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";
import { kullaniciHata } from "../src/lib/kullanici-hata-metin";
import { MAGAZA_YETKI_TABLOSU } from "../src/lib/perakende/magaza-yetkileri";
import { rolIpucu, rolYetkiMetin, yetkiSatirlari } from "../src/lib/rol-yetki-metin";
import { ASSIGNABLE_ROLES, can, ROLE_HINTS, ROLE_PERMISSIONS } from "../src/lib/roles";
import { ekranTipteAcik } from "../src/lib/sube-tipi";

import { kafeSozleri, okunanSozler } from "./helpers/kafe-sozu";
import { dildeCiz, eylemleriTaklitEt, GIRIS_BILGILERI, kullaniciCizimleri, kullaniciMetinleri, SUBELER, turkceIz } from "./helpers/kullanici-cizimleri";
import { altin } from "./helpers/para-altin";

eylemleriTaklitEt();

const kacis = (x: string) => x.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#x27;");
const MAGAZA = { businessType: "perakende", sector: null, country: "KE" };

describe("Kullanıcılar: Türkçesi aynı, İngilizcesi eksiksiz", () => {
  let cizimler: Record<string, (dil: Dil) => string>;
  let mesaj: typeof import("../src/app/panel/kullanicilar/access").credentialsText;
  before(async () => {
    cizimler = await kullaniciCizimleri();
    mesaj = (await import("../src/app/panel/kullanicilar/access")).credentialsText;
  });

  test("Türkçe çizim ekran çevrilmeden önceki gibi", () => {
    altin("dil-kullanici-sube/kullanicilar-parcalari", Object.fromEntries(Object.entries(cizimler).map(([ad, f]) => [ad, turkceIz(f("tr"))])));
  });

  test("onay, bağlantı ve uyarı metinlerinin Türkçesi aynı", async () => {
    altin("dil-kullanici-sube/kullanicilar-metinleri", await kullaniciMetinleri("tr"));
  });

  test("İngilizce çizimde Türkçe söz kalmaz (kişiye giden mesaj hariç: o kişinin dilinde)", () => {
    const mesajlar = GIRIS_BILGILERI.map((i) => kacis(mesaj(i)));
    const kalan: string[] = [];
    for (const [ad, ciz] of Object.entries(cizimler)) {
      const html = mesajlar.reduce((h, m) => h.replace(m, ""), ciz("en"));
      const soz = okunanSozler(html);
      for (const t of turkceKalanlar(soz, TURKCE_ASCII)) kalan.push(`${ad}: "${t}" … ${soz.slice(Math.max(0, soz.indexOf(t) - 50), soz.indexOf(t) + 50)}`);
    }
    assert.deepEqual(kalan, []);
  });

  test("onay, bağlantı ve uyarı metinlerinin İngilizcesi: aynı durumlar, Türkçe söz yok", async () => {
    const [tr, en] = [await kullaniciMetinleri("tr"), await kullaniciMetinleri("en")];
    assert.deepEqual(Object.keys(en), Object.keys(tr));
    const kalan: string[] = [];
    // Rozetin türü (`tur`) kod, okunan söz `metin`
    const soz = (v: unknown) => JSON.stringify(Array.isArray(v) ? v.map((r) => (r as { metin: string }).metin) : v);
    for (const [ad, v] of Object.entries(en)) for (const t of turkceKalanlar(soz(v), TURKCE_ASCII)) kalan.push(`${ad}: ${t} (${soz(v)})`);
    assert.deepEqual(kalan, []);
    // Tehlike işareti dile bağlı değil
    for (const [ad, v] of Object.entries(tr)) assert.equal((v as { danger?: boolean } | null)?.danger, (en[ad] as { danger?: boolean } | null)?.danger, ad);
  });

  test("“Giriş bilgileri”: pencere okuyanın, mesaj kişinin dilinde", async () => {
    const { AccessSheet } = await import("../src/app/panel/kullanicilar/access-sheet");
    for (const info of GIRIS_BILGILERI)
      for (const kisi of [undefined, "en"] as const) {
        const bilgi = { ...info, ...(kisi ? { dil: kisi } : {}) };
        for (const okuyan of ["tr", "en"] as const) {
          const html = dildeCiz(okuyan, createElement(AccessSheet, { info: bilgi, emailConfigured: true, onClose: () => undefined }));
          assert.ok(html.includes(kacis(mesaj(bilgi))), `${info.kind} ${info.reason}: okuyan ${okuyan}, kişi ${kisi ?? "tr"}`);
          assert.equal(/Send by email/.test(html), okuyan === "en");
        }
      }
  });

  test("formların gönderdiği değerler dile bağlı değil: rol, şube, dil ve seçenekler", () => {
    const degerler = (html: string) => [...html.matchAll(/<(?:option|input type="(?:radio|checkbox|hidden)")[^>]*>/g)].map((m) => m[0].replace(/ (?:aria-label|class|title)="[^"]*"/g, ""));
    for (const [ad, ciz] of Object.entries(cizimler)) assert.deepEqual(degerler(ciz("en")), degerler(ciz("tr")), ad);
    assert.ok(Object.values(cizimler).some((c) => /<option value="a"/.test(c("en"))), "seçenekler okunuyor");
  });

  test("her ret iki dilde: Türkçesi kayıtlı, İngilizcesi ayrı", () => {
    for (const [ad, metin] of Object.entries(kullaniciHata.tr)) assert.equal(cozHata(metin, "en"), kullaniciHata.en[ad as keyof typeof kullaniciHata.en], ad);
  });
});

describe("Roller kartı", () => {
  const hucre = (x: Record<(typeof ASSIGNABLE_ROLES)[number], boolean>) => ASSIGNABLE_ROLES.map((r) => x[r]);

  test("kafede ve Tümü'nde satırlar src/lib/roles.ts'inkiler: sıra, hücre ve Türkçe söz aynı; İngilizcesi her satırda", () => {
    for (const isYeri of ["kafe", "karma"] as const) {
      const tr = yetkiSatirlari("tr", isYeri);
      const en = yetkiSatirlari("en", isYeri);
      assert.deepEqual(tr.map((x) => [x.id, x.label, ...hucre(x)]), ROLE_PERMISSIONS.map((x) => [x.id, x.label, ...hucre(x)]));
      assert.deepEqual(en.map((x) => [x.id, ...hucre(x)]), tr.map((x) => [x.id, ...hucre(x)]));
      for (const x of en) assert.ok(x.label && !tr.some((y) => y.label === x.label), x.id);
      for (const r of ASSIGNABLE_ROLES) assert.equal(rolIpucu(r, "tr", isYeri), ROLE_HINTS[r]);
    }
  });

  test("mağazada kafenin sözü yok, iki dilde; satırların sırası ve hücreleri aynı", () => {
    const sozler = (dil: Dil) => [...yetkiSatirlari(dil, "magaza").map((x) => x.label), ...ASSIGNABLE_ROLES.map((r) => rolIpucu(r, dil, "magaza"))].join(" · ");
    for (const dil of ["tr", "en"] as const) assert.deepEqual(kafeSozleri(sozler(dil)), []);
    assert.deepEqual(yetkiSatirlari("en", "magaza").map((x) => [x.id, ...hucre(x)]), yetkiSatirlari("tr", "magaza").map((x) => [x.id, ...hucre(x)]));
    assert.deepEqual(turkceKalanlar(sozler("en"), TURKCE_ASCII), []);
  });

  test("mağazada düşen satırlar kafenin ekranlarıdır, kalanların hücreleri kafedekiyle aynı", () => {
    const magaza = yetkiSatirlari("tr", "magaza");
    const kafe = yetkiSatirlari("tr", "kafe");
    /** Satırın anlattığı ekran: mağazada kapalı */
    const KAPALI = { siparisler: "/panel/siparisler", karaoke: "/panel/karaoke", zayi: "/panel/zayi", receteler: "/panel/receteler", sayim: "/panel/sayim", receteOnayi: "/panel/receteler", hammaddeFiyatlari: "/panel/hammaddeler" };
    assert.deepEqual(kafe.filter((k) => !magaza.some((x) => x.id === k.id)).map((k) => k.id).sort(), Object.keys(KAPALI).sort());
    for (const yol of Object.values(KAPALI)) assert.equal(ekranTipteAcik(yol, MAGAZA), false, yol);
    for (const x of magaza) {
      const k = kafe.find((y) => y.id === x.id);
      if (k) assert.deepEqual(hucre(x), hucre(k), x.id);
    }
  });

  test("mağazanın kendi satırları mağaza yetkileriyle bir: sayım, stok onayı, ürünler", () => {
    const satir = (id: string) => yetkiSatirlari("tr", "magaza").find((x) => x.id === id)!;
    const EKRAN = { stok: "sayim", stokOnayi: "stok", urunler: "urunler" };
    for (const [id, ekran] of Object.entries(EKRAN)) {
      const [yetenek] = MAGAZA_YETKI_TABLOSU.find((x) => x.id === ekran)!.yetenek!;
      assert.deepEqual(hucre(satir(id)), ASSIGNABLE_ROLES.map((r) => can(r, yetenek)), id);
    }
    // Mağazanın kendi sözü olan her satır tabloda; fazladan metin yok
    for (const dil of ["tr", "en"] as const) for (const id of Object.keys(rolYetkiMetin(dil).satirMagaza)) assert.equal(yetkiSatirlari(dil, "magaza").filter((x) => x.id === id).length, 1, id);
  });

  test("kart ve rol seçimi mağazada mağazanın, kafede ve Tümü'nde bugünkü sözle", async () => {
    const { NewUserDialog, RolesCard, SubeSecenekleri } = await import("../src/app/panel/kullanicilar/users-client");
    const kart = createElement(RolesCard, {});
    const ekle = createElement(SubeSecenekleri, { branches: SUBELER, zorunlu: false } as ComponentProps<typeof SubeSecenekleri>, createElement(NewUserDialog, { konsolUrl: null, onClose: () => undefined, onCreated: () => undefined }));
    // Hazır parola her çizimde başkadır: karşılaştırmada sabit
    const ciz = (dil: Dil, govde: ReactNode, isYeri?: "magaza" | "karma") => dildeCiz(dil, govde, { isYeri }).replace(/value="[A-Za-z0-9]{4}-[A-Za-z0-9]{4}-[A-Za-z0-9]{4}"/g, 'value="P"');
    for (const govde of [kart, ekle])
      for (const dil of ["tr", "en"] as const) {
        assert.deepEqual(kafeSozleri(ciz(dil, govde, "magaza")), [], dil);
        assert.equal(ciz(dil, govde, "karma"), ciz(dil, govde), "Tümü'nde kafenin tablosu");
        assert.notEqual(ciz(dil, govde, "magaza"), ciz(dil, govde));
      }
    assert.match(ciz("en", kart, "magaza"), /Stock counts, goods receipts, stock removals/);
  });
});
