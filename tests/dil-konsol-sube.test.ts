// Yönetim konsolunun şube sayfaları iki dilde (docs/DIL.md): "Şubeler ve kasalar", bir şubenin sayfası, pencereleri,
// bildirimleri ve hataları. Türkçesi sayfalar çevrilmeden önceki çizimle aynı (tests/fixtures/para-altin/dil-konsol-sube),
// İngilizcesinde Türkçe söz kalmaz; şubenin, kişinin adı yazıldığı gibi, gönderilen değer dile bağlı değil.
//
// Çalıştırma: npx tsx --test tests/dil-konsol-sube.test.ts

import assert from "node:assert/strict";
import { before, describe, mock, test } from "node:test";

import { Suspense, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { ilkPersonelEtiketi, ilkPersonelHatasi, rolEtiketi } from "../src/lib/asilpos/kasa-acilis";
import type { Dil } from "../src/lib/dil";
import { cozHata } from "../src/lib/dil/hata";
import { turkceKalanlar } from "../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";
import { POS_OFF_CONFIRM_PREFIX, posOffConfirmText } from "../src/lib/pos/tills";
import { subeIslemHata } from "../src/lib/sube-islem-hata-metin";

import { okunanSozler } from "./helpers/kafe-sozu";
import { hizliEkleOrani, konsolSubeIskeleti, konsolSubeOlaylari, konsolSubeOrtami, konsolSubeParcalari, SAYFALAR, sayfaCiz, sekmeAdi, SIMDI, TURKCE_AD } from "./helpers/konsol-sube-cizimleri";
import { turkceIz } from "./helpers/kullanici-cizimleri";
import { altin } from "./helpers/para-altin";
import type { OlaySonucu } from "./helpers/sube-cizimleri";

konsolSubeOrtami();
mock.timers.enable({ apis: ["Date"], now: new Date(SIMDI) });

describe("Konsolun şube sayfaları: Türkçesi aynı, İngilizcesi eksiksiz", () => {
  const sayfalar = {} as Record<Dil, Record<string, string>>;
  const olaylar = {} as Record<Dil, Record<string, OlaySonucu>>;
  before(async () => {
    const [p, o] = [await konsolSubeParcalari(), await konsolSubeOlaylari()];
    for (const dil of ["tr", "en"] as const) {
      sayfalar[dil] = {};
      olaylar[dil] = {};
      for (const ad of Object.keys(SAYFALAR)) sayfalar[dil][ad] = await sayfaCiz(ad, dil);
      for (const [ad, f] of [...Object.entries(p).map(([a, f]) => [`parça: ${a}`, f] as const), ...Object.entries(o)]) olaylar[dil][ad] = await f(dil);
    }
  });
  const izi = (r: OlaySonucu) => ({ ...r, html: turkceIz(r.html), pencere: r.pencere && turkceIz(r.pencere) });

  test("Türkçe sayfa çevrilmeden önceki gibi", () => {
    altin("dil-konsol-sube/sayfalar", Object.fromEntries(Object.entries(sayfalar.tr).map(([ad, h]) => [ad, turkceIz(h)])));
  });

  test("Türkçe pencere, bildirim, hata ve gönderilen değer çevrilmeden önceki gibi", () => {
    altin("dil-konsol-sube/dokunuslar", Object.fromEntries(Object.entries(olaylar.tr).map(([ad, r]) => [ad, izi(r)])));
  });

  /** Sayfada yazıldığı gibi kalan veri: şubenin adı (büyük harfle yazılmış hâli de) ve kimliği */
  const VERI = [TURKCE_AD, TURKCE_AD.toLocaleUpperCase("tr-TR"), "eski-kanal"];
  /** Taklit sunucunun ikinci yanıtı da önekli gelir; gerçeğinde onaydan sonra gelmez ve önek ekranda görünmez */
  const TAKLIT = ["Kurulu kasa: Ask first", "AsilPOS'tan çıkış: Sentence from the server"];
  const kalanlar = (html: string) => {
    const soz = [...VERI, ...TAKLIT].reduce((m, x) => m.replaceAll(x, "Data"), okunanSozler(html));
    return turkceKalanlar(soz, TURKCE_ASCII).map((t) => `"${t}" … ${soz.slice(Math.max(0, soz.indexOf(t) - 50), soz.indexOf(t) + 50)}`);
  };
  const bildirim = (r: OlaySonucu) => r.bildirimler.map((b) => `${b.metin} ${b.aciklama ?? ""}`).join(" ");

  test("İngilizce sayfada, pencerede, bildirimde ve hatada Türkçe söz kalmaz", () => {
    const kalan = Object.entries(sayfalar.en).flatMap(([ad, h]) => kalanlar(h).map((k) => `${ad}: ${k}`));
    for (const [ad, r] of Object.entries(olaylar.en)) for (const k of [...kalanlar(r.html), ...kalanlar(r.pencere ?? ""), ...kalanlar(bildirim(r))]) kalan.push(`${ad}: ${k}`);
    assert.deepEqual(kalan, []);
  });

  /** Sahnede okunan her söz: çizim, açık pencere, bildirim */
  const en = (ad: string) => {
    const r = olaylar.en[ad];
    assert.ok(r, `böyle bir sahne yok: ${ad}`);
    return [okunanSozler(r.html), okunanSozler(r.pencere ?? ""), bildirim(r)].join(" | ");
  };
  const okunur = (ad: string, metin: string, sozler: string[]) => {
    for (const s of sozler) assert.ok(metin.includes(s), `${ad}: “${s}” yok`);
  };

  test("Şubeler ve kasalar: İngilizce sözler, kasanın ve personelin durumu", () => {
    const s = okunanSozler(sayfalar.en["şubeler, dolu"]);
    okunur("liste", s, [
      "Branches and tills Set up the till on a computer, set up the first staff or release the till.", "New branch", "5 branches", "Set up on a computer Set up the first staff Release the till North: branch page Branch page",
      "First staff received by the till Till software: AsilPOS · A new setup link is waiting, valid until 5 December 2026", "Till software: Old till (Gafdigi)", "Waiting for the branch key for remote management",
      `${TURKCE_AD} cinarli Closed`, "Online channels Sales channels without a till.", "Quick add A short form for a café branch in Turkey or an online channel.", "Deleted branches 2",
    ]);
    okunur("tek şube", okunanSozler(sayfalar.en["şubeler, tek şube"]), ["1 branch South"]);
    okunur("boş", okunanSozler(sayfalar.en["şubeler, boş"]), ["No physical branches yet Open the first branch with the New branch button."]);
    assert.doesNotMatch(Object.values(sayfalar.en).join(" "), /remote console|till program software/i);
  });

  test("bir şubenin sayfası: İngilizce sözler; adı, sahibi ve notu yazıldığı gibi", () => {
    const s = (ad: string) => okunanSozler(sayfalar.en[ad]);
    okunur("canlı", s("şube, canlı"), [
      "Branches and tills South marina Branch Till software: AsilPOS Till set up · last day 24 November 2026", "South is live: the till sent an end of day in the last 7 days Closing or deleting the branch",
      "Country Turkey Currency Turkish lira (TRY) Business type Café Sector None Language Turkish Ownership", "Admins of this branch", "Person 1 (primary admin)", "Person 7 (inactive)", "This branch + North, West", "Access is off",
      "Closing and deleting Actions that can stop the till.", "This branch has 12,345 records: it moves to Deleted branches.", "Type “South” to confirm.",
    ]);
    okunur("yurt dışı", s("şube, yurt dışı mağaza"), ["Country Kenya Currency Kenyan shilling (KES) Business type Retail shop", "Owner’s name Person Owner Owner’s email Not entered"]);
    // Silinmeme nedeni sunucudan Türkçe gelir, sayfa okuyanın dilinde yazar
    okunur("sabit", s("şube, sabit"), ["North can’t be closed: the panel splits sales by it", "North can’t be deleted"]);
    okunur("kanal", s("şube, online kanal"), ["example.org can’t be deleted"]);
    okunur("silinen", s("şube, Silinenler'de"), [`${TURKCE_AD} In Deleted branches`]);
    for (const ad of ["şube, kapalı", "şube, Silinenler'de"]) assert.ok(sayfalar.tr[ad].split(TURKCE_AD).length === sayfalar.en[ad].split(TURKCE_AD).length, `${ad}: şubenin adı`);
  });

  test("pencereler ve bildirimler: İngilizce sözler", () => {
    const SOZLER: Record<string, string[]> = {
      "kur, sunucu onay ister": ["West: new setup", "Ask first", "Set up anyway"],
      "kur penceresi, bozuk adres": ["The email address isn’t valid"],
      "personel kaydet": ["Saving…", "East: first staff set up"],
      "personel sil": ["Delete the record", "West: first staff deleted"],
      "personel hatası, aynı PIN": ["The three PINs must all be different"],
      "personel hatası, kısa PIN": ["Owner: the PIN must be 4 to 6 digits"],
      "serbest bırak": ["Type the branch’s name to confirm: North", "Your password", "Please wait…", "North: till released A new computer can choose the branch when the till is first opened."],
      "hızlı ekle, boş gönderim": ["Branch name is required"],
      "hızlı ekle, bozuk alanlar": ["The email address isn’t valid", "Owner: enter a name"],
      "hızlı ekle, online": ["An online channel has no till.", "No till"],
      "hızlı ekle, kaydet": ["Adding…", "Hill added"],
      "kapat, soru": ["Close South?", "This is the only open branch of the admin Person 2: when the branch closes, they can’t sign in.", "This branch’s till is in use."],
      "yeniden aç": [`Reopen ${TURKCE_AD}?`, `${TURKCE_AD} is open again`],
      "program, online": ["Type: Branch → Online channel. Till software: AsilPOS → No till.", "An online channel has no till: no end of day arrives.", "South: till software changed to No till"],
      "program, çıkış onayı": ["Stop using AsilPOS at this branch?", "Sentence from the server"],
      "sil, soru": ["Delete South?", "The branch’s record is deleted; this can’t be undone."],
      "taşı, ad tutmuyor": ["The name you typed isn’t the same as the branch’s name"],
      taşı: [`${TURKCE_AD} moved to Deleted branches`],
      "yönetici davet et": ["Add Person New as an admin of this branch?", "Enter your own password to confirm.", "Person New added with this branch only"],
      "erişimi kapat": ["This is the admin’s only branch", "Person 2’s access is turned off"],
    };
    for (const [ad, sozler] of Object.entries(SOZLER)) okunur(ad, en(ad), sozler);
    // Kişinin bağlı olduğu sözler: onay penceresinde önek görünmez
    for (const ad of ["kur, sunucu onay ister", "program, çıkış onayı"]) assert.doesNotMatch(okunanSozler(olaylar.en[ad].pencere ?? ""), /Kurulu kasa:|çıkış:/, ad);
  });

  test("gönderilen değer dile bağlı değil: kimlik, tür, PIN, onay adı ve oran", async () => {
    let gonderen = 0;
    for (const [ad, r] of Object.entries(olaylar.en)) {
      assert.deepEqual(r.gonderilen, olaylar.tr[ad].gonderilen, ad);
      if (r.gonderilen.length) gonderen++;
    }
    assert.ok(gonderen >= 25, `${gonderen} sahne`);
    const [tr, ing] = [await hizliEkleOrani("tr", "1,5"), await hizliEkleOrani("en", "1.5")];
    assert.equal(tr.gonderilen.length, 1);
    assert.match(JSON.stringify(tr.gonderilen), /"posRate":0\.015/);
    assert.deepEqual(ing.gonderilen, tr.gonderilen);
  });

  test("sekme adı iki dilde; önceden çizilen kabukta dile bağlı söz yok", async () => {
    const adlar = async (dil: Dil) => [await sekmeAdi("subeler", dil), await sekmeAdi("sube", dil)];
    assert.deepEqual(await adlar("tr"), [{ title: "Şubeler ve kasalar", alan: "konsol" }, { title: "Şube işlemleri", alan: "konsol" }]);
    assert.deepEqual(await adlar("en"), [{ title: "Branches and tills", alan: "konsol" }, { title: "Branch page", alan: "konsol" }]);
    for (const sayfa of ["subeler", "sube"] as const) {
      const agac = konsolSubeIskeleti(sayfa) as ReactElement<{ fallback: ReactNode }>;
      assert.equal(agac.type, Suspense, `${sayfa}: sayfanın tamamı istek anında çizilir`);
      assert.equal(okunanSozler(renderToStaticMarkup(agac.props.fallback)).replaceAll("Yükleniyor", "").trim(), "", `${sayfa} kabuğu`);
    }
  });

  test("eylemin retleri: her sabit ve cümle İngilizcesiyle bulunur, önekler iki dilde aynı", () => {
    const duz = (o: object, yol = ""): [string, unknown][] => Object.entries(o).flatMap(([k, v]) => (v && typeof v === "object" ? duz(v, `${yol}${k}.`) : [[`${yol}${k}`, v] as [string, unknown]]));
    const ing = new Map(duz(subeIslemHata.en));
    for (const [yol, tr] of duz(subeIslemHata.tr)) {
      const [a, b] = [tr, ing.get(yol)].map((x) => (typeof x === "function" ? (x as (s: string) => string)("South") : (x as string)));
      assert.equal(cozHata(a, "tr"), a, yol);
      assert.equal(cozHata(a, "en"), b, yol);
      assert.deepEqual(turkceKalanlar(b, TURKCE_ASCII), [], yol);
    }
    // Türkçe cümle panelin kendi onay metniyle aynı (src/lib/pos/tills.ts)
    assert.equal(`${POS_OFF_CONFIRM_PREFIX} ${subeIslemHata.tr.kasa.asilpostanCikis("South")}`, posOffConfirmText("South"));
    // İlk personel: kural Türkçe döner, ekran çevirir; hiçbir cümlede PIN yok
    for (const [liste, tr, ingilizce] of [
      [[{ rol: "patron", ad: "", pin: "4821" }], "Patron: ad gerekli", "Owner: enter a name"],
      [[{ rol: "mudur", ad: "A", pin: "4444" }], "Müdür: Tek rakamın tekrarı olan PIN kolay tahmin edilir: başka bir PIN seçin", "Manager: a PIN that repeats one digit is easy to guess. Choose another PIN"],
    ] as const) {
      const hata = ilkPersonelHatasi(liste as never)!;
      assert.equal(hata, tr);
      assert.equal(cozHata(hata, "en"), ingilizce);
    }
    assert.deepEqual((["yok", "teslim"] as const).map((d) => [ilkPersonelEtiketi(d), ilkPersonelEtiketi(d, "en")]), [["İlk personel ayarlı değil", "First staff not set up"], ["İlk personel teslim edildi", "First staff received by the till"]]);
    assert.deepEqual((["patron", "mudur", "kasiyer"] as const).map((r) => [rolEtiketi(r), rolEtiketi(r, "en")]), [["Patron", "Owner"], ["Müdür", "Manager"], ["Barista", "Barista"]]);
  });
});
