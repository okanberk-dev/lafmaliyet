// Sesli asistan kişinin SON sözünün dilinde konuşur (docs/ASISTAN-SES.md › Yanıtın dili): söylenen cümleler panelin diliyle değil sözün
// diliyle kurulur, ekrandaki kart panelin dilinde kalır. Sözün dili src/lib/asistan-ses/soz-dili.ts'te tanınır.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";

import { option, question } from "../src/lib/assistant/ask";
import { gorunumKartMetin } from "../src/lib/assistant/gorunum-kart-metin";
import { gunlukKartMetin } from "../src/lib/assistant/gunluk-kart-metin";
import { kartMetin } from "../src/lib/assistant/kart-metin";
import { onizlemeMetin } from "../src/lib/assistant/onizleme-metin";
import { ajanaGonder, kapidanGecir } from "../src/lib/asistan-ses/ajan-kapisi";
import { onaySozu } from "../src/lib/asistan-ses/onay-sozu";
import { soyleMetin } from "../src/lib/asistan-ses/soyle-metin";
import { kartSozu } from "../src/lib/asistan-ses/soylenen";
import { sozDili } from "../src/lib/asistan-ses/soz-dili";
import { DILLER } from "../src/lib/dil";
import { sahteSes, sesKarti } from "./helpers/sahte-ses";

describe("sözün dili", () => {
  const INGILIZCE = [
    "ayran sold out",
    "make ayran sixty",
    "make limonata ninety",
    "latte's finished",
    "latte’s back on",
    "türk kahvesi on the house, one cup",
    "push Dükkân kirası back a week",
    "postpone Elektrik faturası by a month",
    "limonata ninety five please",
    "yes",
    "no",
    "undo that",
    "what's sold out today",
    "waste two kruvasan",
    "bin one san sebastian",
    "Çınar Ambalaj invoice paid in cash today",
    "I'm sure",
    "how much is the ayran",
    "san sebastian two thirty",
  ];
  const TURKCE = [
    "ayran bitti",
    "çayı kırk beş yap",
    "iced latte kalmadı",
    "Latte'yi satışa aç",
    "flat white tükeniyor",
    "evet",
    "hayır",
    "geri al",
    "kesin yap",
    "bugün neler tükendi",
    "cold brew'un fiyatı ne",
    "oat milk latte doksan olsun",
    "two and a cake bitti, tükendi yap",
    "dün kırtasiyeye yüz elli lira nakit verdim",
    "bin lira verdim",
    "İptal",
    "İki kek zayi",
    "İyi",
    // Adı İngilizce sözcüklerden oluşan ürün
    "Seven Up bitti",
    "All Day Breakfast bitti",
    "Cash and Carry faturası ödendi",
  ];
  /** Ürün adı, sayı, iki dilde de olan sözcük: önceki sözün dili sürer */
  const BELIRSIZ = ["", "latte", "iced latte", "San Sebastian", "türk kahvesi", "dükkân kirası", "90", "ok", "kruvasan iki", "flat white L", "on", "fatura no 5"];
  for (const s of INGILIZCE) test(`İngilizce: ${s}`, () => assert.equal(sozDili(s), "en"));
  for (const s of TURKCE) test(`Türkçe: ${s}`, () => assert.equal(sozDili(s), "tr"));
  for (const s of BELIRSIZ) test(`belirsiz: ${s || "(boş)"}`, () => assert.equal(sozDili(s), s === "kruvasan iki" ? "tr" : null));
});

test("onay sözleri panelin dilinden bağımsız eşleşir", () => {
  for (const [soz, anlam] of [["yes", "evet"], ["evet", "evet"], ["no", "hayir"], ["hayır", "hayir"], ["undo", "geriAl"], ["geri al", "geriAl"], ["kesin yap", "kesin"], ["i'm sure", "kesin"]] as const) assert.equal(onaySozu(soz), anlam, soz);
});

type Ses = ReturnType<typeof sahteSes>;
const iste = async (s: Ses, soz: string, arac: string, girdi: unknown = {}) => {
  await s.soyle(soz);
  const c = s.arac(arac, girdi);
  await s.ilerlet(3_500);
  return c.yanit!;
};
const de = (s: Ses, soz: string) => iste(s, soz, "kartDurumu");

describe("söylenen cümle kişinin son sözünün dilinde", () => {
  test("Türkçe panel, İngilizce komut: soru, ikinci soru ve sonuç İngilizce; sonra Türkçe söz Türkçe", async () => {
    const s = sahteSes();
    s.yanitla((g) => ({ tur: "kart", kart: sesKarti(g.arac, { sinif: "ikiKez", subject: "Süt", soz: { miktar: { sayi: "3", birim: "LT" } } as never }) }));
    assert.equal((await iste(s, "three litres of milk arrived", "mal_girisi_ekle")).soyle, "Goods in: Süt, 3 litres, Marina. It’s ready on screen, shall I do it?");
    const ikinci = await de(s, "yes");
    assert.deepEqual([ikinci.durum, ikinci.soyle], ["ikinci_onay_bekliyor", "Goods in: Süt, 3 litres, Marina. Are you sure? Press the button again and say yes."]);
    await s.ilerlet(3_000);
    const bitti = await de(s, "evet");
    assert.deepEqual([bitti.durum, bitti.soyle], ["yapildi", "Yapıldı. Mal girişi: Süt, 3 litre, Marina."]);
    assert.deepEqual(s.yazilan, ["kesin:mal_girisi_ekle"]);
  });

  test("İngilizce panel, Türkçe komut: cümle Türkçe", async () => {
    const s = sahteSes({ dil: "en" });
    assert.match((await iste(s, "ayran bitti", "urun_tukendi_yap")).soyle, /^Yapıldı\. Tükendi: Latte, Marina\./);
    assert.match((await iste(s, "ayran sold out", "urun_tukendi_yap", { urun: "x" })).soyle, /^Done\. /);
  });

  test("dili belli olmayan söz ve dokunulan seçenek dili değiştirmez", async () => {
    const s = sahteSes();
    s.yanitla(() => ({ tur: "soru", soru: question("boy", "Hangi boy?", [option("Büyük"), option("Orta")]) }));
    const soru = await iste(s, "make latte ninety", "urun_fiyati_degistir", { urun: "Latte" });
    assert.equal(s.o.dil(), "en");
    // Sunucu sorunun İngilizcesini vermediyse Türkçe cümle okunmaz
    assert.deepEqual([soru.durum, soru.soyle], ["soru", soyleMetin("en").secenekEkranda]);
    s.o.sec(s.sorular.at(-1)!, "Büyük");
    assert.equal(s.o.dil(), "en");
    await s.soyle("latte");
    assert.equal(s.o.dil(), "en");
    s.o.yaz("teşekkürler");
    assert.equal(s.o.dil(), "tr");
  });

  test("sunucuya kişinin dili yalnız panelinkinden ayrıysa gider; ekrandaki soru ve ret panelin dilinde kalır", async () => {
    const s = sahteSes();
    s.yanitla(() => ({ tur: "soru", soru: question("boy", "Hangi boy?", [option("Büyük"), option("Orta")]), sozlu: question("boy", "Which size?", [option("Large"), option("Medium")]) }));
    assert.equal((await iste(s, "make latte ninety", "urun_fiyati_degistir", { urun: "Latte" })).soyle, "Which size? Large, Medium?");
    assert.equal(s.sorular.at(-1)!.text, "Hangi boy?");
    s.yanitla(() => ({ tur: "ret", metin: "Latte zaten satışta.", sozlu: "Latte is already on sale." }));
    assert.equal((await iste(s, "latte's back on", "urun_satisa_ac")).soyle, "Latte is already on sale.");
    assert.ok(s.ekranda.includes("Latte zaten satışta."));
    s.yanitla(() => ({ tur: "ret", metin: "Latte zaten satışta." }));
    assert.equal((await iste(s, "put the latte back on", "urun_satisa_ac")).soyle, soyleMetin("en").ret);
    assert.equal((await iste(s, "latteyi satışa aç", "urun_satisa_ac")).soyle, "Latte zaten satışta.");
    assert.deepEqual(s.istekler.map((x) => x.dil), ["en", "en", "en", undefined]);
  });

  test("düğmenin adı ekranda yazdığı gibi söylenir: kart panelin dilinde", async () => {
    for (const [panel, istek, evet, beklenen] of [
      ["tr", "make latte ninety", "yes", /The last approval is on screen: check the card and tap Kesin yap\.$/],
      ["en", "latteyi doksan yap", "evet", /Son onay ekrandan: kartı kontrol edip Yes, do it düğmesine dokunun\.$/],
      ["tr", "latteyi doksan yap", "evet", /kartı kontrol edip Kesin yap'a dokunun\.$/],
      ["en", "make latte ninety", "yes", /check the card and tap Yes, do it\.$/],
    ] as const) {
      const s = sahteSes({ dil: panel });
      s.yanitla((g) => ({ tur: "kart", kart: sesKarti(g.arac, { sinif: "ikiKez", confirmAmounts: [{ label: "x", amount: 90 }] as never }) }));
      await iste(s, istek, "urun_fiyati_degistir");
      assert.match((await de(s, evet)).soyle, beklenen);
      await s.ilerlet(3_000);
      // Onay olmayan sözden sonra da
      assert.match((await de(s, istek)).soyle, new RegExp(beklenen.source.replace(/^.*(?=kartı|check)/, "")));
    }
    for (const dil of DILLER) assert.deepEqual(soyleMetin(dil).dugmeAdi, { onayla: kartMetin(dil).kart.onayla, kesin: kartMetin(dil).kart.kesinYap });
  });

  test("kartın sabit şube sözü söylenen dile çevrilir; şubenin kendi adı değişmez", () => {
    const de_ = (branch: string, dil: "tr" | "en") => kartSozu({ card: sesKarti("urun_tukendi_yap", { branch }), status: "pending" }, { dil, ikinci: false, geriAlinir: false });
    for (const dil of DILLER) {
      const baska = dil === "tr" ? "en" : "tr";
      const kartta = (d: "tr" | "en") => [onizlemeMetin(d).butunSubeler, onizlemeMetin(d).isletmeGeneli, gunlukKartMetin(d).hatirlatici.kisisel, gunlukKartMetin(d).butunSubeler, ...Object.values(gorunumKartMetin(d)).flatMap((v) => (v && typeof v === "object" && "butunSubeler" in v ? [String(v.butunSubeler)] : []))];
      kartta(dil).forEach((x, i) => assert.equal(de_(x, baska), de_(kartta(baska)[i], baska), x));
      for (const ad of ["Marina", "Tuzla"]) assert.ok(de_(ad, baska).includes(ad));
    }
  });
});

describe("ajana giden dil bilgisi", () => {
  const gonder = (dil: "tr" | "en") => {
    const g: string[] = [];
    ajanaGonder({ sendContextualUpdate: (x) => void g.push(x), sendUserMessage: () => assert.fail("ileti değil") }, { tur: "yanitDili", dil }, "tr");
    return g[0];
  };
  test("iki dil için ayrı bağlam; kapının yedek cümlesi de kişinin dilinde", async () => {
    assert.match(gonder("en"), /İngilizce yanıtla/);
    assert.match(gonder("tr"), /Türkçe yanıtla/);
    let dil: "tr" | "en" = "tr";
    const a = kapidanGecir({ x: async () => "120,50 ₺" }, () => dil);
    assert.equal(await a.x({}), soyleMetin("tr").ayrintiEkranda);
    dil = "en";
    assert.equal(await a.x({}), soyleMetin("en").ayrintiEkranda);
  });
  test("ekran bileşeni: dil her sözden sonra, yazılan iletiden ÖNCE bildirilir", () => {
    const kaynak = readFileSync(new URL("../src/components/panel/assistant/sesli-asistan.tsx", import.meta.url), "utf8");
    assert.match(kaynak, /simdiki\(\)\?\.yaz\(metin\);\s*dilBildir\(\);\s*ilet\(\{ tur: "yazilan", metin \}\);/);
    assert.match(kaynak, /isler\.dokum\(metin\);\s*dilBildir\(\);/);
  });
});
