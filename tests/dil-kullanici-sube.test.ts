// Kullanıcılar'ın bütün parçaları iki dilde (docs/DIL.md): liste, roller, ekleme ve düzenleme pencereleri, "Giriş bilgileri",
// parola onayı. Türkçesi ekran çevrilmeden önceki çizimle aynı (tests/fixtures/para-altin/dil-kullanici-sube), İngilizcesinde
// Türkçe söz kalmaz; kişiye giden mesaj okuyanın değil kişinin dilinde. Rol tablosu mağazada mağazanın açık ekranlarını
// anlatır, yetki hücreleri `can`'dandır; rol açıklaması formda seçilen şubeyi izler.
//
// Çalıştırma: npx tsx --test tests/dil-kullanici-sube.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, describe, test } from "node:test";

import { createElement } from "react";

import type { UserBranchOption, UserRow } from "../src/app/panel/kullanicilar/users-client";
import { NAV_FOOTER, NAV_GROUPS } from "../src/components/panel/nav";
import type { Dil } from "../src/lib/dil";
import { cozHata } from "../src/lib/dil/hata";
import { turkceKalanlar } from "../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";
import { ekranParadaAcik } from "../src/lib/ekran-para";
import { kullaniciHata } from "../src/lib/kullanici-hata-metin";
import { MAGAZA_YETKI_TABLOSU } from "../src/lib/perakende/magaza-yetkileri";
import { rolIpucu, rolYetkiMetin, satirinEkranlari, yetkiSatirlari } from "../src/lib/rol-yetki-metin";
import { ASSIGNABLE_ROLES, can, ROLE_HINTS, ROLE_PERMISSIONS } from "../src/lib/roles";
import { ekranTipteAcik, paraBirimiOf, type SubeTipi, TIPLI_EKRANLAR } from "../src/lib/sube-tipi";

import { kafeSozleri, okunanSozler } from "./helpers/kafe-sozu";
import { dildeCiz, eylemleriTaklitEt, GIRIS_BILGILERI, HESAPLAR, kullaniciCizimleri, kullaniciMetinleri, SUBELER, turkceIz } from "./helpers/kullanici-cizimleri";
import { altin } from "./helpers/para-altin";

eylemleriTaklitEt();

const kacis = (x: string) => x.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#x27;");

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

/** Şube tipleri: Türkiye'deki mağaza, yurt dışındaki mağaza ve kafe */
const TURK_MAGAZASI: SubeTipi = { businessType: "perakende", sector: "ev_yasam", country: "TR" };
const YABANCI_MAGAZA: SubeTipi = { businessType: "perakende", sector: "ev_yasam", country: "KE" };
const KAFE: SubeTipi = { businessType: "kafe", sector: null, country: "TR" };
const MAGAZALAR = { "Türkiye'deki mağaza": TURK_MAGAZASI, "yurt dışındaki mağaza": YABANCI_MAGAZA };

/** Ekran o şube seçiliyken menüde açık mı: tip ve ülke (src/lib/sube-tipi.ts), para birimi (src/lib/ekran-para.ts), mağazanın ekranı */
const acik = (yol: string, sube: SubeTipi) =>
  (!yol.startsWith("/panel/magaza") || sube.businessType === "perakende") && ekranTipteAcik(yol, sube) && ekranParadaAcik(yol, paraBirimiOf(sube.country), sube);

describe("Roller kartı", () => {
  type Hucreler = Record<(typeof ASSIGNABLE_ROLES)[number], boolean>;
  const hucre = (x: Hucreler) => ASSIGNABLE_ROLES.map((r) => x[r]);
  const DILLER = ["tr", "en"] as const;

  test("kafede ve Tümü'nde satırlar src/lib/roles.ts'inkiler: sıra, hücre ve Türkçe söz aynı; İngilizcesi her satırda", () => {
    for (const sube of [undefined, null, KAFE]) {
      const tr = yetkiSatirlari("tr", sube);
      const en = yetkiSatirlari("en", sube);
      assert.deepEqual(tr.map((x) => [x.id, x.label, ...hucre(x)]), ROLE_PERMISSIONS.map((x) => [x.id, x.label, ...hucre(x)]));
      assert.deepEqual(en.map((x) => [x.id, x.label, ...hucre(x)]), ROLE_PERMISSIONS.map((x) => [x.id, rolYetkiMetin.en.satir[x.id], ...hucre(x)]));
      for (const x of en) assert.ok(x.label && !tr.some((y) => y.label === x.label), x.id);
      for (const r of ASSIGNABLE_ROLES) assert.equal(rolIpucu(r, "tr", sube), ROLE_HINTS[r]);
    }
  });

  test("mağazada kafenin sözü yok, iki dilde; satırların sırası ve hücreleri aynı", () => {
    for (const [ad, sube] of Object.entries(MAGAZALAR)) {
      const sozler = (dil: Dil) => [...yetkiSatirlari(dil, sube).map((x) => x.label), ...ASSIGNABLE_ROLES.map((r) => rolIpucu(r, dil, sube))].join(" · ");
      for (const dil of DILLER) assert.deepEqual(kafeSozleri(sozler(dil)), [], ad);
      assert.deepEqual(yetkiSatirlari("en", sube).map((x) => [x.id, ...hucre(x)]), yetkiSatirlari("tr", sube).map((x) => [x.id, ...hucre(x)]));
      assert.deepEqual(turkceKalanlar(sozler("en"), TURKCE_ASCII), [], ad);
    }
  });

  /** Tablonun andığı ekran ve onu anan söz, iki dilde. Tablo bunlardan şubede açık olanları anar, kapalı olanları anmaz */
  const EKRANIN_SOZU: Record<string, readonly [tr: RegExp, en: RegExp]> = {
    "/panel": [/genel bakış/i, /overview/i],
    "/panel/bugun": [/Bugün: /, /Today: /],
    "/panel/onaylar": [/isteklerini onaylama/, /approving staff requests/i],
    "/panel/siparisler": [/Siparişler/, /Orders/],
    "/panel/karaoke": [/karaoke ve bar/i, /karaoke and the bar/i],
    "/panel/karaoke/doluluk": [/karaoke doluluğu/, /karaoke occupancy/],
    "/panel/kontrol": [/kontrol listeleri; son 7 gün/, /checklists; the last 7 days/],
    "/panel/vardiya": [/Vardiya planı: /, /Shift plan: /],
    "/panel/hatirlaticilarim": [/Kendi hatırlatıcıları/, /Their own reminders/],
    "/panel/hesap": [/Kendi parolası/, /Their own password/],
    "/panel/kasa": [/Gün sonu kasa raporu/, /End-of-day cash report/],
    "/panel/kasa/teslim": [/Teslim defteri/, /Handover log/],
    "/panel/zayi": [/Zayi ve ikram kaydı/, /Waste and comps/],
    "/panel/receteler": [/Reçete/, /recipe/i],
    "/panel/sayim": [/Stok sayımı/, /Stock count; adding/],
    "/panel/hammaddeler": [/Hammadde/, /ingredient/i],
    "/panel/urunler": [/kârlılık/, /profitability/],
    "/panel/magaza/sayim": [/Sayım, mal kabul/, /Stock counts, goods receipts/],
    "/panel/magaza/stok": [/stok özeti/, /stock summary/],
    "/panel/magaza/urunler": [/Ürünler, satış fiyatları/, /Products, sale prices/],
    "/panel/satislar": [/Satışlar/, /Sales\b/],
    "/panel/komisyonlar": [/komisyon/i, /commission/i],
    "/panel/analiz": [/analiz/i, /analysis/i],
    "/panel/faturalar": [/fatura/i, /invoice/i],
    "/panel/gelir-gider": [/gelir-gider/i, /income & expenses/i],
    "/panel/harcamalar": [/aylık harcama/i, /monthly spending/i],
    "/panel/giderler": [/sabit gider/i, /fixed expenses/i],
    "/panel/personel": [/maaşlar/i, /payroll/i],
    "/panel/personel/avans": [/avans/i, /advances/i],
    "/panel/personel/belgeler": [/personel belgeleri/i, /staff documents/i],
    "/panel/hatirlaticilar": [/Ödemeler/, /Payments/],
    "/panel/vergi": [/vergi/i, /\btax/i],
    "/panel/raporlar": [/karşılaştırma/i, /comparison/i],
    "/panel/raporlar/iscilik": [/[İi]şçilik/, /labour/i],
    "/panel/raporlar/kacak": [/kaçak/i, /leakage/i],
    "/panel/raporlar/kayip": [/kayıp önleme/i, /loss prevention/i],
    "/panel/parasut": [/Paraşüt/, /Paraşüt/],
    "/panel/ayarlar": [/(?<!şube )ayarlar, yedek/i, /(?<!branch )settings, backup/i],
    "/panel/kullanicilar": [/kullanıcı yönetimi/i, /user management/i],
  };
  /** Menüde olup tablonun kafede de anmadığı ekranlar: adı geçen bir ekranın yanındaki sayfalar */
  const TABLODA_YOK = ["/panel/tedarikciler", "/panel/hatirlaticilar/nakit", "/panel/tutarlilik", "/panel/menu", "/panel/urunler/site", "/panel/urunler/kasada", "/panel/urunler/fiyatlar", "/panel/subeler", "/panel/yardim", "/panel/yardim/personel"];

  test("tablo şubede açık her ekranı anar, kapalı olanı anmaz: Türkiye'deki mağaza, yurt dışındaki mağaza ve kafe", () => {
    // Menünün her ekranı ve şube tipine bağlı her ekran sorulur
    const menu = [...NAV_GROUPS.flatMap((g) => g.items), ...NAV_FOOTER].map((x) => x.href.split("#")[0]);
    assert.deepEqual([...new Set([...menu, ...TIPLI_EKRANLAR.map((e) => e.href)])].filter((yol) => !EKRANIN_SOZU[yol] && !TABLODA_YOK.includes(yol)), []);
    const yanlis: string[] = [];
    for (const [ad, sube] of Object.entries({ ...MAGAZALAR, kafe: KAFE }))
      for (const [i, dil] of DILLER.entries()) {
        const tablo = yetkiSatirlari(dil, sube).map((x) => x.label).join(" · ");
        for (const [yol, soz] of Object.entries(EKRANIN_SOZU)) if (soz[i].test(tablo) !== acik(yol, sube)) yanlis.push(`${ad} ${dil}: ${yol} ${acik(yol, sube) ? "açık, anılmıyor" : "kapalı, anılıyor"}`);
      }
    assert.deepEqual(yanlis, []);
  });

  test("mağazanın satırları: açık ekranı kalmayan düşer, öbürleri kalır; hücreler kafedekiyle aynı", () => {
    const kafe = yetkiSatirlari("tr", KAFE);
    for (const [ad, sube] of Object.entries(MAGAZALAR)) {
      const magaza = yetkiSatirlari("tr", sube);
      for (const k of kafe) {
        const satir = magaza.find((x) => x.id === k.id);
        const ekranlar = satirinEkranlari(k.id);
        // Tek ekransız satır "Bütün şubeler"dir: ekran değil, kapsam
        assert.equal(ekranlar.length === 0, k.id === "butunSubeler", k.id);
        assert.equal(Boolean(satir), !ekranlar.length || ekranlar.some((yol) => acik(yol, sube)), `${ad}: ${k.id}`);
        if (satir) assert.deepEqual(hucre(satir), hucre(k), k.id);
      }
      assert.deepEqual(magaza.filter((x) => !kafe.some((k) => k.id === x.id)).map((x) => x.id), ["stok", "stokOnayi", "urunler"]);
    }
    const idler = (sube: SubeTipi) => yetkiSatirlari("tr", sube).map((x) => x.id);
    assert.deepEqual(kafe.map((x) => x.id).filter((id) => !idler(TURK_MAGAZASI).includes(id)), ["siparisler", "karaoke", "zayi", "receteler", "sayim", "receteOnayi", "hammaddeFiyatlari"]);
    assert.deepEqual(idler(TURK_MAGAZASI).filter((id) => !idler(YABANCI_MAGAZA).includes(id)), ["odemeler", "vergi"]);
  });

  test("yurt dışındaki mağazanın tablosunda ve rol açıklamalarında Türkiye'nin cihazı, fotoğrafı ve kapalı ekranı yok", () => {
    const sozler = (dil: Dil, sube: SubeTipi) => [...yetkiSatirlari(dil, sube).map((x) => x.label), ...ASSIGNABLE_ROLES.map((r) => rolIpucu(r, dil, sube))].join(" · ");
    const YOK = { tr: /yazarkasa|Z raporu|fotoğraf|Paraşüt|[İi]şçilik/i, en: /cash register|Z report|photo|Paraşüt|payroll|labour/i };
    for (const dil of DILLER) {
      assert.doesNotMatch(sozler(dil, YABANCI_MAGAZA), YOK[dil]);
      assert.match(sozler(dil, TURK_MAGAZASI), YOK[dil]);
    }
    assert.equal(rolIpucu("manager", "tr", TURK_MAGAZASI), ROLE_HINTS.manager);
  });

  test("mağazanın kendi satırları mağaza yetkileriyle bir: sayım, stok onayı, ürünler", () => {
    const satir = (id: string) => yetkiSatirlari("tr", YABANCI_MAGAZA).find((x) => x.id === id)!;
    const EKRAN = { stok: "sayim", stokOnayi: "stok", urunler: "urunler" };
    for (const [id, ekran] of Object.entries(EKRAN)) {
      const [yetenek] = MAGAZA_YETKI_TABLOSU.find((x) => x.id === ekran)!.yetenek!;
      assert.deepEqual(hucre(satir(id)), ASSIGNABLE_ROLES.map((r) => can(r, yetenek)), id);
    }
    // Mağazanın kendi sözü olan her satır tabloda; fazladan metin yok
    for (const dil of DILLER) for (const id of [...Object.keys(rolYetkiMetin(dil).satirMagaza), ...Object.keys(rolYetkiMetin(dil).parca)]) assert.equal(yetkiSatirlari(dil, TURK_MAGAZASI).filter((x) => x.id === id).length, 1, id);
  });

  test("kart mağazada mağazanın, kafede ve Tümü'nde bugünkü sözle", async () => {
    const { RolesCard } = await import("../src/app/panel/kullanicilar/users-client");
    const ciz = (dil: Dil, sube?: SubeTipi | null) => dildeCiz(dil, createElement(RolesCard, { sube }));
    for (const dil of DILLER) {
      assert.deepEqual(kafeSozleri(ciz(dil, YABANCI_MAGAZA)), [], dil);
      for (const sube of [null, KAFE]) assert.equal(ciz(dil, sube), ciz(dil), "kafenin tablosu");
      for (const sube of Object.values(MAGAZALAR)) assert.notEqual(ciz(dil, sube), ciz(dil));
    }
    assert.match(ciz("en", YABANCI_MAGAZA), /Stock counts, goods receipts, stock removals/);
  });
});

describe("Rol açıklamaları formda seçilen şubeyi izler, seçicideki şubeyi değil", () => {
  const SECENEKLER: UserBranchOption[] = [...SUBELER, { id: "m", name: "East", subesizKalamaz: true, magaza: YABANCI_MAGAZA }, { id: "t", name: "West", subesizKalamaz: true, magaza: TURK_MAGAZASI }];
  const ROLLER = ["staff", "manager", "admin"] as const;
  /** Penceredeki üç rol kartının açıklaması */
  const aciklamalar = (html: string, ad: string) => [...html.matchAll(new RegExp(`name="${ad}"[\\s\\S]*?leading-5 text-ink-mute">([^<]*)<`, "g"))].map((x) => x[1]);
  const beklenen = (dil: Dil, sube: SubeTipi | null) => ROLLER.map((r) => kacis(rolIpucu(r, dil, sube)));
  const pencere = async (kim: Partial<UserRow>) => {
    const { SubeSecenekleri, UserDialog } = await import("../src/app/panel/kullanicilar/users-client");
    const user = { ...HESAPLAR.find((u) => u.id === 7)!, ...kim };
    const bos = () => undefined;
    const secenek = { branches: SECENEKLER, zorunlu: false, children: createElement(UserDialog, { user, meId: 1, konsolUrl: null, loginUrl: "https://ornek.com/giris", twoFactorRequired: false, linkBusy: false, onLink: bos, onAccess: bos, onClose: bos }) };
    return createElement(SubeSecenekleri, secenek);
  };

  test("düzenlemede: şubesiz ve kafenin kişisi kafenin, mağazanın kişisi mağazasının açıklamasıyla; seçicide mağaza da olsa", async () => {
    for (const isYeri of [undefined, "karma", "magaza"] as const)
      for (const dil of ["tr", "en"] as const)
        for (const [branchId, sube] of [[null, null], ["a", null], ["m", YABANCI_MAGAZA], ["t", TURK_MAGAZASI], ["listede-yok", null]] as const)
          for (const role of ["staff", "manager"] as const)
            assert.deepEqual(aciklamalar(dildeCiz(dil, await pencere({ role, branchId }), { isYeri }), "u-role"), beklenen(dil, sube), `${isYeri} ${dil} ${branchId} ${role}`);
  });

  test("eklemede: pencere şube seçilmeden açılır, kafenin açıklamasıyla; seçicide mağaza da olsa", async () => {
    const { NewUserDialog, SubeSecenekleri } = await import("../src/app/panel/kullanicilar/users-client");
    const secenek = { branches: SECENEKLER, zorunlu: false, children: createElement(NewUserDialog, { konsolUrl: null, onClose: () => undefined, onCreated: () => undefined }) };
    for (const isYeri of [undefined, "karma", "magaza"] as const)
      for (const dil of ["tr", "en"] as const) assert.deepEqual(aciklamalar(dildeCiz(dil, createElement(SubeSecenekleri, secenek), { isYeri }), "nu-role"), beklenen(dil, null));
  });

  test("seçim değişince açıklama da değişir: iki pencere de alanın durumundan okur", () => {
    const kaynak = readFileSync(new URL("../src/app/panel/kullanicilar/users-client.tsx", import.meta.url), "utf8");
    // Açıklamanın okuduğu durum, alanın yazdığı ve formun gönderdiği durumdur
    assert.equal(kaynak.split("const rolSecenekleri = useRolSecenekleri(hasBranch(role) ? branchId : null);").length, 3);
    for (const id of ["nu-branch", "u-branch"]) assert.ok(kaynak.includes(`<UserBranchField id="${id}" value={branchId} onChange={setBranchId} role={role} />`), id);
    assert.doesNotMatch(kaynak, /useIsYeri/, "seçicideki şube okunmaz");
  });
});
