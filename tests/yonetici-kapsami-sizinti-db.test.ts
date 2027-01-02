// Yöneticinin şube kapsamı: sızıntı süpürmesi (docs/ROLLER.md › Şubelerle sınırlı yönetici), gerçek Postgres'te. Öbür dosyalar
// alan alan sınar; bu dosya kaydın kendisini gezer: panelin bütün sayfaları ve kabuk (menü, şube seçici, komut paleti) iki kafe
// ve iki yurt dışı mağazasıyla, her şubede "IZ-<şube>" izli kayıtlarla çizilir. İstemciye giden veri de taranır.
// - sınırlı yönetici: açık (KAPSAMLI_YUZEYLER) her sayfada şubeleri dışındaki iz, ad ve kimlik yok; kaydı olmayan sayfa açılmaz;
//   öbür şubenin kaydı kimliğiyle açılmaz (yeni sayfa da kendiliğinden süpürmeye girer);
// - asıl yönetici ile bütün şubeleri gören yönetici: her sayfada aynı veri, bütün şubeler;
// - müdür ve personel: kendi şubesinin verisi gelir, öbür şubelerin izi gelmez.
//
// YONETICI_KAPSAMI_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test kendi geçici
// veritabanını açar, göçleri uygular, sonunda siler. Parolalar çalışma anında üretilir.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/yonetici-kapsami-sizinti-db.test.ts

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { eq, inArray, sql } from "drizzle-orm";

import { ALL_BRANCHES } from "../src/lib/branches";
import { KAPSAMLI_YUZEYLER } from "../src/lib/yonetici-kapsami";
import * as s from "../src/server/db/schema";
import { izler, KAFE_MALZEMESI, katalogIzi, KISILER, MAGAZALAR, SAYFALAR, sizinti, SUBELER, supurmeKur, type Cizim, type Kisi, type Sube, type Supurme } from "./helpers/panel-supurmesi";
import { YARDIM_GORUNUMLERI, YARDIM_SABIT_YAZ, yardimOzeti, yardimSabiti, yardimSabitiniYaz } from "./helpers/yardim-sabit";

const SERVER_URL = process.env.YONETICI_KAPSAMI_TEST_DATABASE_URL;

describe("Yöneticinin şube kapsamı: sızıntı süpürmesi", { skip: !SERVER_URL && "YONETICI_KAPSAMI_TEST_DATABASE_URL yok" }, () => {
  let panel: Supurme;
  let db: Supurme["db"];
  let ciz: Supurme["ciz"];
  let kayitOf: Supurme["kayitOf"];

  before(async () => {
    panel = await supurmeKur(SERVER_URL!, `lm_kapsam_sizinti_${process.pid}`);
    ({ db, ciz, kayitOf } = panel);
  });

  after(async () => {
    await panel?.kapat();
  });

  /** Çizimin saatten bağımsız metni (sayfanın "şimdi"si iki çizimde ayrıdır) */
  const sabitMetin = (r: Cizim) => JSON.stringify(r).replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "AN").replace(/\b1[6-9]\d{11}\b/g, "MS");

  test("sınırlı yönetici: açık her sayfada ve kabukta öbür şubelerin izi, adı ve kimliği yok; kendi kayıtları gelir", async () => {
    const sorunlar: string[] = [];
    let kendi = 0;
    for (const k of ["n", "l"] as const) {
      const disi = k === "n" ? "nairobi" : "mombasa";
      for (const yol of ["kabuk", ...Object.keys(KAPSAMLI_YUZEYLER)]) {
        const bizim = KISILER[k].gorur[0];
        for (const [cerez, sp] of [[null, {}], [disi, { sube: disi, ay: panel.ay }], [k === "l" ? "tuzla" : ALL_BRANCHES, { sube: ALL_BRANCHES }], [bizim, { ay: panel.ay }]] as const) {
          const r = await ciz(k, yol, { cerez, sp, id: kayitOf(yol, bizim) });
          sorunlar.push(...sizinti(r, k).map((x) => `${k} ${yol} (${cerez}): ${x}`));
          if ("agac" in r && r.agac.includes(`IZ-${bizim}`)) kendi++;
          if (KAPSAMLI_YUZEYLER[yol] === "isletme" && k === "l" && "kapali" in r && r.kapali !== panel.dal.KAPSAM_DISI_YOLU) sorunlar.push(`${k} ${yol}: ${r.kapali}`);
        }
      }
    }
    assert.deepEqual(sorunlar, []);
    assert.ok(kendi > 100, `kendi kayıtlarını gösteren çizim: ${kendi}`);
  });

  test("kabukta yazılı asistan: kafesi olan sınırlı yöneticiye pencere ve alt menü sekmesi gelir, olmayana ikisi de gelmez; küme belirteci istemciye gitmez", async () => {
    for (const k of ["n", "t", "l", "ikiMagaza", "magazaKanal", "kanal", "mudur", "genel", "personel"] as const)
      for (const cerez of [null, ALL_BRANCHES, KISILER[k].gorur[0] ?? null]) {
        const r = await ciz(k, "kabuk", { cerez });
        assert.ok("agac" in r, k);
        const pencere = ["n", "t", "mudur", "genel"].includes(k);
        assert.equal(r.agac.includes('"dugmeAdi":"Panel asistanı"'), pencere, `${k} (${cerez}): pencere`);
        assert.equal(r.agac.includes('"assistant":true'), pencere, `${k} (${cerez}): sekme`);
        assert.equal(r.agac.includes('"rol":"sinirli"'), k === "n" || k === "t", `${k} (${cerez}): görünüm`);
        assert.doesNotMatch(r.agac, /kume:/, `${k} (${cerez})`);
      }
  });

  test("kafesi olmayan sınırlı yönetici (iki mağaza, mağaza ile kanal, yalnız kanal): kafelerin kaydı, adı ve kataloğu hiçbir sayfada yok", async () => {
    const sorunlar: string[] = [];
    const tara = async (k: Kisi, not = "") => {
      for (const yol of ["kabuk", ...Object.keys(KAPSAMLI_YUZEYLER)])
        for (const cerez of [null, "online", ALL_BRANCHES, "tuzla"]) {
          const r = await ciz(k, yol, { cerez, id: kayitOf(yol, KISILER[k].gorur[0] ?? "tuzla") });
          sorunlar.push(...sizinti(r, k).map((x) => `${k}${not} ${yol} (${cerez}): ${x}`));
          const katalog = "agac" in r ? katalogIzi(k === "ikiMagaza" || k === "l" ? `${KAFE_MALZEMESI}|Deneme latte|Deneme kahve` : KAFE_MALZEMESI).exec(r.agac)?.[0] : null;
          if (katalog) sorunlar.push(`${k}${not} ${yol} (${cerez}): ${katalog}`);
        }
    };
    for (const k of ["ikiMagaza", "magazaKanal", "kanal", "l"] as const) await tara(k);
    // Aynı mağazalar Türk lirasıyla (konsolun çok şubeli kümede izin verdiği hâl): para birimi kapısı hiçbir ekranı kapatmaz
    await db.update(s.branches).set({ currency: "TRY", country: "TR", locale: "tr" }).where(inArray(s.branches.id, [...MAGAZALAR]));
    try {
      await tara("ikiMagaza", " (TL)");
      await tara("magazaKanal", " (TL)");
      await tara("l", " (TL)");
    } finally {
      await db.update(s.branches).set({ currency: "KES", country: "KE", locale: "en" }).where(inArray(s.branches.id, [...MAGAZALAR]));
    }
    assert.deepEqual(sorunlar, []);
  });

  test("Personelin Yardım'ı: mağazayla sınırlı yöneticide kafe adımları yok, mağazanın Yardım'ı var; kafeyle sınırlı yöneticide ve genel yöneticide kafe adımları", async () => {
    const yardim = async (k: Kisi, cerez: string | null = null) => {
      const r = await ciz(k, "/panel/yardim/personel", { cerez });
      assert.ok("agac" in r, k);
      return r.agac;
    };
    for (const k of ["l", "ikiMagaza"] as const) {
      const agac = await yardim(k);
      assert.doesNotMatch(agac, /Bar ekranı açık kalsın|Akşam kasa raporu|Zayi ve ikram/, k);
      // Mağazanın kendi Yardım'ı, şubenin dilinde (İngilizce); yönetici olarak onay soruları da var
      assert.match(agac, /Store help/, k);
      assert.match(agac, /Approving a count/, k);
      assert.doesNotMatch(agac, /Müdür ne yapar\?/, k);
    }
    const t = await yardim("t");
    assert.match(t, /Bar ekranı açık kalsın/);
    assert.match(t, /Müdür ne yapar\?/);
    const genel = await yardim("genel");
    assert.match(genel, /Bar ekranı açık kalsın/);
    assert.doesNotMatch(genel, /Müdür ne yapar\?|Müdür olarak/, "bütün şubeleri gören yöneticide bugünkü gibi");
    const mudur = await yardim("mudur");
    assert.match(mudur, /Müdür olarak/);
  });

  test("Personelin Yardım'ı: başlık içeriğin dilinde ve kendi lang'ıyla; kişi dil seçmediyse mağazada (şubelerle sınırlı yöneticinin Tümü'sü dahil) İngilizce, kafede Türkçe", async () => {
    const baslik = async (k: Kisi, cerez: string | null = null) => {
      const { html } = await panel.cizHtml(k, "/panel/yardim/personel", { cerez });
      return { ad: /<h1[^>]*>([^<]*)<\/h1>/.exec(html)?.[1], lang: /lang="en"/.test(html.slice(0, html.indexOf("<h1"))) };
    };
    for (const [k, cerez] of [["ikiMagaza", null], ["ikiMagaza", ALL_BRANCHES], ["ikiMagaza", "nairobi"], ["l", null], ["magazaKanal", "online"], ["genel", "nairobi"]] as const)
      assert.deepEqual(await baslik(k, cerez), { ad: "Help", lang: true }, `${k} (${cerez})`);
    for (const [k, cerez] of [["genel", ALL_BRANCHES], ["genel", "tuzla"], ["t", null], ["personel", null], ["subesiz", null]] as const)
      assert.deepEqual(await baslik(k, cerez), { ad: "Yardım", lang: false }, `${k} (${cerez})`);
    // İngilizce mağazaya kilitli personelde ve dilini seçen kişide sayfanın dili de o: ayrıca işaretlenmez
    assert.deepEqual(await baslik("magazaPersoneli"), { ad: "Help", lang: false }, "magazaPersoneli");
    await db.update(s.users).set({ locale: "en" }).where(inArray(s.users.id, [panel.ids.ikiMagaza, panel.ids.personel]));
    try {
      for (const k of ["ikiMagaza", "personel"] as const) assert.deepEqual(await baslik(k), { ad: "Help", lang: false }, k);
    } finally {
      await db.update(s.users).set({ locale: null }).where(inArray(s.users.id, [panel.ids.ikiMagaza, panel.ids.personel]));
    }
  });

  test("Reçete defteri mağazada kapalı: ekibinde başlık kartla aynı dilde İngilizce, kafede Türkçe ve açık", async () => {
    const ciz = async (k: Kisi) => (await panel.cizHtml(k, "/panel/receteler", {})).html;
    for (const k of ["magazaMuduru", "magazaPersoneli"] as const) {
      const html = await ciz(k);
      assert.match(html, /<h1[^>]*>Recipe book<\/h1>/, k);
      assert.doesNotMatch(html, /Reçete|Yazdır/, k);
    }
    for (const k of ["mudur", "personel"] as const) assert.match(await ciz(k), /<h1[^>]*>Reçete defteri<\/h1>/, k);
  });

  test("Kafenin Yardım'ı sabit: yöneticinin ve personelin sayfası kafede ve Tümü'de kayıtlı içerikle aynı (yazı, bağlantı, adlar); kütük okunamayınca da", async () => {
    const olcum: Record<string, string> = {};
    const olc = async (ek = "") => {
      for (const [ad, k, yol, cerez] of YARDIM_GORUNUMLERI) if (!ek || k === "genel") olcum[`${ad}${ek}`] = yardimOzeti(await panel.cizHtml(k, yol, { cerez }));
    };
    await olc();
    // Kütüğün sorgusu düşer, oturum okunur: iki sayfa da hata ekranı değil kafenin içeriğini açar
    await db.execute(sql`ALTER TABLE branches RENAME COLUMN sort_order TO sort_order_kapali`);
    try {
      await olc(" (kütük okunamıyor)");
    } finally {
      await db.execute(sql`ALTER TABLE branches RENAME COLUMN sort_order_kapali TO sort_order`);
    }
    if (YARDIM_SABIT_YAZ) yardimSabitiniYaz(olcum);
    assert.deepEqual(olcum, yardimSabiti(), "Kafenin Yardım'ı değişti: istenen değişiklikse YARDIM_SABIT_YAZ=1 ile kaydı yenileyin (tests/helpers/yardim-sabit.ts)");
  });

  test("tek kafeyle sınırlı yönetici: öbür kafenin kasa kartı, transferdeki adı ve kimliği yok; kendi kasası gelir", async () => {
    const { forgetPosTills } = await import("../src/server/pos/tills");
    const sorunlar: string[] = [];
    for (const kaynak of ["asilpos", "modpos"] as const) {
      await db.update(s.branches).set({ posSource: kaynak }).where(eq(s.branches.id, "tuzla"));
      forgetPosTills();
      for (const yol of ["kabuk", ...Object.keys(KAPSAMLI_YUZEYLER)]) {
        const r = await ciz("t", yol, { id: kayitOf(yol, "tuzla") });
        sorunlar.push(...sizinti(r, "t").map((x) => `${kaynak} ${yol}: ${x}`));
        if (kaynak === "asilpos" && "agac" in r && yol === "/panel/ayarlar") assert.match(r.agac, /98765/, "kendi kasasının günü");
        if ("agac" in r && yol === "/panel/sayim/mal-girisi") {
          assert.match(r.agac, /başka bir şube/);
          assert.doesNotMatch(r.agac, /iki şubedeki satırı/, "iptal düğmesi yok: öbür ucu onun değil");
        }
      }
    }
    await db.update(s.branches).set({ posSource: "asilpos" }).where(eq(s.branches.id, "tuzla"));
    forgetPosTills();
    assert.deepEqual(sorunlar, []);
  });

  test("sınırlı yönetici: kaydı olmayan sayfa açılmaz; öbür şubenin kaydı kimliğiyle açılmaz", async () => {
    const sorunlar: string[] = [];
    for (const k of ["n", "l"] as const) {
      for (const yol of SAYFALAR.filter((y) => !(y in KAPSAMLI_YUZEYLER))) {
        const r = await ciz(k, yol);
        // Eski adresler (şube ekleme, özel günler) veri okumadan yönlendirir. Yurt dışı şubesinde ekran önce para biriminden
        // kapanabilir: veri okumayan kart
        if ("agac" in r && !/"on":\[[^\]]*\],"locked":true/.test(r.agac)) sorunlar.push(`${k} ${yol}: açık`);
        sorunlar.push(...sizinti(r, k).map((x) => `${k} ${yol}: ${x}`));
      }
      for (const [yol, kayitlar] of Object.entries(panel.kimlik))
        for (const [b, id] of Object.entries(kayitlar) as [Sube, string][]) {
          if (KISILER[k].gorur.includes(b)) continue;
          for (const cerez of [null, b]) sorunlar.push(...sizinti(await ciz(k, yol, { cerez, id }), k).map((x) => `${k} ${yol} ${b} (${cerez}): ${x}`));
        }
    }
    assert.deepEqual(sorunlar, []);
  });

  test("asıl yönetici ile bütün şubeleri gören yönetici: her sayfada aynı veri; bütün şubelerin kaydı", async () => {
    const farkli = new Set<string>();
    const gecisFarki = new Set<string>();
    const izFarki: string[] = [];
    const gorulen = new Set<string>();
    for (const yol of ["kabuk", ...SAYFALAR])
      for (const b of [null, ...SUBELER]) {
        const o = { cerez: b, id: kayitOf(yol, b ?? "tuzla") };
        const genel = await ciz("genel", yol, o);
        const asil = await ciz("genel", yol, { ...o, asil: true });
        // Geçiş günü girilmemiş yurt dışı mağazası: asıl yönetici konsolun yolunu, öbürü kimden isteyeceğini okur
        const gecisYolu = ["/panel/kasa", "/panel/satislar"].includes(yol) && (MAGAZALAR as readonly (string | null)[]).includes(b);
        if (sabitMetin(genel) !== sabitMetin(asil)) (gecisYolu ? gecisFarki : farkli).add(yol);
        if (String(izler(genel)) !== String(izler(asil))) izFarki.push(`${yol} (${b ?? "Tümü"})`);
        if (b === null && "agac" in genel) for (const x of SUBELER) if (genel.agac.includes(`IZ-${x}`)) gorulen.add(`${x} ${yol}`);
      }
    assert.deepEqual(izFarki, [], "kayıtlar aynı");
    // Yalnız asıl yöneticinin işi olan düğme ve bağlantılar (konsol adresi, kasa anahtarı, kendi e-postasının kilidi, sayımı silme)
    assert.deepEqual([...farkli].sort(), ["/panel/ayarlar", "/panel/hesap", "/panel/kullanicilar", "/panel/magaza/sayim", "/panel/sube-ekleme", "/panel/subeler", "/panel/subeler/[id]"]);
    assert.deepEqual([...gecisFarki].sort(), ["/panel/kasa", "/panel/satislar"], "yalnız mağazada; kafelerde ve Tümü'de iki yöneticinin sayfası aynı");
    for (const b of SUBELER) for (const yol of ["/panel/kullanicilar", "/panel/onaylar", "/panel/ayarlar", "/panel/personel/belgeler"]) assert.ok(gorulen.has(`${b} ${yol}`), `${b} ${yol}`);
  });

  test("müdür ve personel: kendi şubesinin kaydı gelir, öbür şubelerin izi gelmez", async () => {
    const sorunlar: string[] = [];
    const kendi: Record<string, number> = {};
    for (const k of ["mudur", "personel", "magazaMuduru"] as const) {
      const bizim = KISILER[k].branchId!;
      for (const yol of ["kabuk", ...SAYFALAR])
        for (const cerez of [null, k === "magazaMuduru" ? "mombasa" : "nairobi"]) {
          const r = await ciz(k, yol, { cerez, id: kayitOf(yol, bizim) });
          // Yalnız kayıt izine bakılır: kafenin hesabında öbür kafenin adı şube listesinde gider (mağazanınki: magaza-hesap-gorunurluk-db)
          sorunlar.push(...izler(r).filter((x) => x.toLowerCase() !== `iz-${bizim}`).map((x) => `${k} ${yol} (${cerez}): ${x}`));
          if ("agac" in r && r.agac.includes(`IZ-${bizim}`)) kendi[k] = (kendi[k] ?? 0) + 1;
        }
    }
    assert.deepEqual(sorunlar, []);
    for (const k of ["mudur", "personel", "magazaMuduru"]) assert.ok((kendi[k] ?? 0) > 5, `${k}: ${kendi[k] ?? 0}`);
  });
});
