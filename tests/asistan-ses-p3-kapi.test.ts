// Ses hizmetine giden metnin tek kapısı (src/lib/asistan-ses/ajan-kapisi.ts; docs/ASISTAN-SES.md › Sesle iş yapma): seçenek düğmesinin metni
// tutar taşıyorsa ya da işin konusu gizliyse ajana gitmez, panelin ucuna gider. Kapıdan geçmeyen gönderim kaynakta aranır.

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";

import { ajanaGonder, ajanaYanit, kapidanGecir, type AjanBaglantisi } from "../src/lib/asistan-ses/ajan-kapisi";
import { baslatSecenekleri, type OturumYaniti } from "../src/lib/asistan-ses/istemci";
import { PANEL_ASISTANI_ARACI, yoneticisizAraclar } from "../src/lib/asistan-ses/op-araclari";
import { soyleMetin } from "../src/lib/asistan-ses/soyle-metin";
import type { Question } from "../src/lib/assistant/question";
import { sahteSes, sesKarti } from "./helpers/sahte-ses";

const m = soyleMetin("tr");
const kod = (f: string) => readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const soru = (field: string, ...secenekler: string[]): Question => ({ field, text: "Hangisi?", options: secenekler.map((x) => ({ label: x, value: x })) });
const TUTAR = /\d[.,]\d{2}\b|₺|\d{4,}/;

/** Bağlantının yerine geçer: ses hizmetine giden her metin burada birikir */
function dinleyen() {
  const giden: string[] = [];
  const g: AjanBaglantisi = { sendUserMessage: (x) => void giden.push(x), sendContextualUpdate: (x) => void giden.push(x) };
  return { g, giden };
}

describe("seçenek düğmesi", () => {
  /** İş istenir, soru gelir, düğmeye dokunulur, ajan aracı aynı bilgilerle yeniden çağırır */
  const dokun = async (arac: string, girdi: Record<string, unknown>, q: Question, deger: string, dil: "tr" | "en" = "tr") => {
    const s = sahteSes({ dil });
    const { g, giden } = dinleyen();
    const araclar = kapidanGecir(s.o.araclar, dil);
    if (arac === PANEL_ASISTANI_ARACI) s.kopruyuYanitla(() => ({ kart: null, soru: q, metin: "", hata: null, temiz: true }));
    else s.yanitla(() => ({ tur: "soru", soru: q }));
    await s.soyle("ertele");
    const donen: string[] = [];
    void araclar[arac](girdi).then((x) => donen.push(x));
    await s.ilerlet(4_000);
    giden.push(ajanaGonder(g, s.o.sec(s.sorular.at(-1)!, deger), dil));
    s.yanitla((x) => ({ tur: "ret", metin: `Kart yok: ${JSON.stringify(x.secim ?? {})}` }));
    void araclar[arac](girdi).then((x) => donen.push(x));
    await s.ilerlet(4_000);
    return { s, giden, donen };
  };
  const ORNEKLER: [string, string, Record<string, unknown>, Question, string, Record<string, string> | null][] = [
    ["kasadan alım (yazılı asistandan)", PANEL_ASISTANI_ARACI, { istek: "kasap" }, soru("satir", "05.01.2027 · Kasap Ali · 480,00 ₺ · Tuzla", "05.01.2027 · Kasap Ali · 320,00 ₺ · Tuzla"), "05.01.2027 · Kasap Ali · 480,00 ₺ · Tuzla", null],
    ["faturasız alım", "faturasiz_alim_ertele", { tedarikci: "Süt A.Ş.", sure: "hafta" }, soru("alim", "Süt · 28.12.2026 · 1.250,00 ₺", "Süt · 29.12.2026 · 900,00 ₺"), "Süt · 28.12.2026 · 1.250,00 ₺", { alim: "Süt · 28.12.2026 · 1.250,00 ₺" }],
    ["fatura", "fatura_vadesi_ertele", { tedarikci: "Kuzey", sure: "hafta" }, soru("fatura", "02.01.2027 · KS-104 · 12.345,67 ₺", "03.01.2027 · KS-105 · 80,00 ₺"), "02.01.2027 · KS-104 · 12.345,67 ₺", { fatura: "02.01.2027 · KS-104 · 12.345,67 ₺" }],
    ["ödenen faturanın tedarikçisi (tutarsız ama konusu gizli)", "fatura_odendi", { tedarikci: "Süt", durum: "odendi" }, soru("tedarikci", "Süt A.Ş.", "Sütçü Ali"), "Süt A.Ş.", { tedarikci: "Süt A.Ş." }],
  ];
  for (const [ad, arac, girdi, q, deger, secim] of ORNEKLER) {
    for (const dil of ["tr", "en"] as const) {
      test(`${ad} (${dil}): ajana yalnız sabit cümle; tam metin panelin ucuna`, async () => {
        const { s, giden, donen } = await dokun(arac, girdi, q, deger, dil);
        assert.deepEqual([...new Set(giden)], [soyleMetin(dil).ekrandanSectim]);
        for (const x of [...giden, ...donen]) {
          assert.doesNotMatch(x, TUTAR, x);
          assert.doesNotMatch(x, /Kasap|Süt|KS-104/, x);
        }
        const son = (arac === PANEL_ASISTANI_ARACI ? s.kopruler : s.istekler).at(-1)!;
        assert.equal(son.soz, deger, "söz defterinde tam metin");
        if (secim) assert.deepEqual((son as (typeof s.istekler)[number]).secim, secim, "seçim panelin ucuna gider");
      });
    }
  }

  test("tutarsız ve sese açık seçenek ajana aynen gider; seçim ayrıca eklenmez", async () => {
    const { s, giden } = await dokun("urun_fiyati_degistir", { urun: "Latte", yeniFiyat: 90 }, soru("boy", "M boy", "L boy"), "M boy");
    assert.deepEqual([...new Set(giden)], ["M boy"]);
    assert.equal(s.istekler.at(-1)!.secim, undefined);
  });

  test("art arda iki seçim birlikte gider; yeni sözde eski seçim kalmaz", async () => {
    const s = sahteSes();
    const girdi = { tedarikci: "Süt", sure: "hafta" };
    s.yanitla(() => ({ tur: "soru", soru: soru("tedarikci", "Süt A.Ş.", "Sütçü Ali") }));
    await s.soyle("sütün alımını ertele");
    s.arac("faturasiz_alim_ertele", girdi);
    await s.ilerlet(2_000);
    s.yanitla(() => ({ tur: "soru", soru: soru("alim", "Süt · 28.12.2026 · 1.250,00 ₺", "Süt · 29.12.2026 · 900,00 ₺") }));
    s.o.sec(s.sorular.at(-1)!, "Süt A.Ş.");
    s.arac("faturasiz_alim_ertele", girdi);
    await s.ilerlet(2_000);
    s.o.sec(s.sorular.at(-1)!, "Süt · 28.12.2026 · 1.250,00 ₺");
    s.arac("faturasiz_alim_ertele", girdi);
    await s.ilerlet(2_000);
    assert.deepEqual(s.istekler.map((x) => x.secim), [undefined, { tedarikci: "Süt A.Ş." }, { tedarikci: "Süt A.Ş.", alim: "Süt · 28.12.2026 · 1.250,00 ₺" }]);
    await s.soyle("peynircinin alımını ertele");
    s.arac("faturasiz_alim_ertele", { tedarikci: "Peynirci", sure: "hafta" });
    await s.ilerlet(2_000);
    assert.equal(s.istekler.at(-1)!.secim, undefined);
  });

  test("gün sorusu konusu gizli işte de gizli değildir: yalnız gün yazar, ajan onu görüp doğru günü gönderir; tutarlıysa gizlidir", async () => {
    const gun = soru("gun", "Bugün Çarşamba (6 Ocak 2027)", "Gelecek hafta Çarşamba (13 Ocak 2027)");
    const { s, giden } = await dokun("faturasiz_alim_vadesi", { tedarikci: "Süt", vade: "2027-01-06" }, gun, gun.options[1].value);
    assert.deepEqual([...new Set(giden)], [gun.options[1].value]);
    assert.equal(s.istekler.at(-1)!.secim, undefined);
    const tutarli = soru("gun", "13 Ocak · 480,00 ₺", "6 Ocak");
    assert.deepEqual([...new Set((await dokun("faturasiz_alim_vadesi", {}, tutarli, "6 Ocak")).giden)], [m.ekrandanSectim]);
  });

  test("açık seçenekten önce seçilen gizli seçenek yitmez", async () => {
    const s = sahteSes();
    s.yanitla(() => ({ tur: "soru", soru: soru("tedarikci", "Süt A.Ş.", "Sütçü Ali") }));
    await s.soyle("sütün vadesi çarşamba olsun");
    s.arac("faturasiz_alim_vadesi", { tedarikci: "Süt" });
    await s.ilerlet(2_000);
    s.yanitla(() => ({ tur: "soru", soru: soru("gun", "Bugün", "Gelecek hafta") }));
    s.o.sec(s.sorular.at(-1)!, "Süt A.Ş.");
    s.arac("faturasiz_alim_vadesi", { tedarikci: "Süt" });
    await s.ilerlet(2_000);
    s.o.sec(s.sorular.at(-1)!, "Gelecek hafta");
    s.arac("faturasiz_alim_vadesi", { tedarikci: "Süt", vade: "2027-01-13" });
    await s.ilerlet(2_000);
    assert.deepEqual(s.istekler.at(-1)!.secim, { tedarikci: "Süt A.Ş." });
  });

  for (const dil of ["tr", "en"] as const)
    test(`seçenekli sorudan sonra kayıt bulunamazsa seçenekler yeniden ekrana gelir ve söz oraya yollar (${dil})`, async () => {
      const m = soyleMetin(dil);
      const odendi = dil === "en" ? "akın's invoice has been paid" : "akının faturası ödendi";
      const hangisi = soru("tedarikci", "Akın Gıda", "Akın Süt");
      const s = sahteSes({ dil });
      const cagir = async (arac = "fatura_odendi", tedarikci = "Akı") => {
        const d = s.arac(arac, { tedarikci, durum: "odendi" });
        await s.ilerlet(2_000);
        return [d.yanit?.durum, d.yanit?.soyle];
      };
      const bulunamadi = () => s.yanitla(() => ({ tur: "eksik", alanlar: ["tedarikci"], soyle: m.kayitYok }));
      const sorulsun = () => s.yanitla(() => ({ tur: "soru", soru: hangisi }));
      // Soru yokken kişiye söyletilir
      bulunamadi();
      s.o.yaz(odendi);
      assert.equal((await cagir())[1], m.kayitYok);
      sorulsun();
      s.o.yaz(odendi);
      await cagir("fatura_odendi", "Akın");
      // Ajan aynı sözde ikinci kez denedi: soru zaten ekranda
      bulunamadi();
      assert.deepEqual(await cagir("fatura_odendi", "Akı Gıda"), ["soru", m.secenektenSec]);
      assert.equal(s.sorular.length, 1);
      // Araya giren söz sorunun düğmelerini kapatır (sesli-asistan.tsx › sonSoru): soru yeniden gelir, seçilen karta yazılır
      s.o.yaz("akının");
      assert.deepEqual(await cagir(), ["soru", m.secenektenSec]);
      assert.equal(s.sorular.length, 2);
      s.o.sec(s.sorular[1], "Akın Gıda");
      s.yanitla(() => ({ tur: "kart", kart: sesKarti("fatura_odendi", { sinif: "ikiKez" }) }));
      await cagir();
      assert.deepEqual(s.istekler.at(-1)?.secim, { tedarikci: "Akın Gıda" });
      // Başka işte ya da sorudan sonra başka söz geçtiyse seçenekler o işin değildir
      sorulsun();
      s.o.yaz(odendi);
      await cagir("fatura_odendi", "Akın");
      bulunamadi();
      s.o.yaz("akının alımını ertele");
      assert.equal((await cagir("faturasiz_alim_ertele"))[1], m.kayitYok);
      s.o.yaz("kahvecininki ödendi");
      assert.equal((await cagir("fatura_odendi", "Kahveci"))[1], m.kayitYok);
    });

  test("eski ya da başka görüşmeden kalan soru: metni yine gizli, seçim eklenmez", () => {
    const s = sahteSes();
    assert.deepEqual(s.o.sec(soru("sube", "Tuzla"), "Tuzla"), { tur: "secenek", metin: "Tuzla", gizli: true });
  });
});

describe("kapı", () => {
  test("araç yanıtı: yalnız durum, cümle ve alan adı; tutarlı cümlenin yerine sabit cümle", () => {
    const m = soyleMetin.tr;
    const yanit = (x: object) => JSON.parse(ajanaYanit(JSON.stringify(x), "tr"));
    assert.deepEqual(yanit({ durum: "onay_bekliyor", soyle: "Tükendi: Latte, Marina. Yapayım mı?" }), { durum: "onay_bekliyor", soyle: "Tükendi: Latte, Marina. Yapayım mı?" });
    assert.deepEqual(yanit({ durum: "ret", soyle: "Borç 4.500,00 ₺", kart: { title: "4.500 ₺" } }), { durum: "ret", soyle: m.ayrintiEkranda });
    assert.deepEqual(yanit({ durum: "eksik", soyle: "Hangi gün?", eksik: ["tarih", "4.500 ₺", "ilkTarih"] }), { durum: "eksik", soyle: "Hangi gün?", eksik: ["tarih", "ilkTarih"] });
    assert.equal(yanit({ durum: "kesin", soyle: "Mal girişi: Süt, 12,25 kg, Tuzla." }).soyle, "Mal girişi: Süt, 12,25 kg, Tuzla.", "miktar tutar değildir");
    assert.equal(ajanaYanit("açıldı", "tr"), "açıldı");
    assert.equal(ajanaYanit("birden çok alan eşleşti: Tutar (kalan 1.250,00 ₺), Not", "tr"), m.ayrintiEkranda);
    assert.equal(ajanaYanit(JSON.stringify({ baska: "4.500 ₺" }), "en"), soyleMetin.en.ayrintiEkranda);
    assert.equal(ajanaYanit(undefined, "tr"), "");
  });

  test("bağlam: belgenin özeti ve yanıt dili sabit kalıptır; kişinin yazdığı aynen gider", () => {
    const { g, giden } = dinleyen();
    ajanaGonder(g, { tur: "belge", olay: { tur: "okundu", kalem: 3 } }, "tr");
    ajanaGonder(g, { tur: "yanitDili", dil: "en" }, "en");
    assert.equal(ajanaGonder(g, { tur: "yazilan", metin: "iki bin lira yaz" }, "tr"), "iki bin lira yaz");
    assert.equal(giden.length, 3);
    for (const x of giden.slice(0, 2)) assert.doesNotMatch(x, TUTAR);
  });

  test("görüşmeyi başlatan seçeneklerdeki araçlar kapıdan geçer", async () => {
    const y = { signedUrl: "wss://ornek.test", kanal: "sesli", enCokSureSn: 60, dinamikDegiskenler: {} } as unknown as OturumYaniti;
    const s = baslatSecenekleri(y, { a: async () => JSON.stringify({ durum: "ret", soyle: "120,50 ₺" }) }, {}, "tr");
    assert.deepEqual(JSON.parse(await s.clientTools.a({})), { durum: "ret", soyle: soyleMetin.tr.ayrintiEkranda });
  });
});

describe("kaynak: kapıdan geçmeyen gönderim yok", () => {
  const dosyalar = (readdirSync("src", { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f)).map((f) => join("src", f));
  const KAPI = "src/lib/asistan-ses/ajan-kapisi.ts";
  const ISTEMCI = "src/lib/asistan-ses/istemci.ts";
  const SEKME = "src/components/panel/assistant/sesli-asistan.tsx";

  test("kişinin iletisi ve bağlam yalnız kapıdan, araç yanıtları yalnız baslatSecenekleri'nden", () => {
    for (const f of dosyalar) {
      if (!/sendUserMessage|sendContextualUpdate|sendMultimodalMessage|clientTools|@elevenlabs\/client/.test(readFileSync(f, "utf8"))) continue;
      const s = kod(f);
      if (f !== KAPI) assert.doesNotMatch(s, /(?:\.|\[\s*["'`])(?:sendUserMessage|sendContextualUpdate|sendMultimodalMessage)\b/, f);
      if (f !== ISTEMCI) assert.doesNotMatch(s, /\bclientTools\b/, f);
      if (f !== SEKME) assert.doesNotMatch(s, /\bConversation\.startSession\b|import\(\s*["']@elevenlabs\/client/, f);
    }
    assert.match(kod(ISTEMCI), /clientTools: kapidanGecir\(/);
    const sekme = kod(SEKME);
    assert.match(sekme, /Conversation\.startSession\(\s*baslatSecenekleri\(/);
    assert.equal([...sekme.matchAll(/startSession\(/g)].length, 1);
  });

  test("sekmede ajana giden dört metin: yazılan, seçenek, belge, yanıt dili; seçenek düğmesi yazılan yolundan gitmez", () => {
    const sekme = kod(SEKME);
    assert.equal([...sekme.matchAll(/tur: "yazilan"/g)].length, 1);
    assert.doesNotMatch(sekme, /onPick=\{[^}]*gonder\(/);
    assert.match(sekme, /onPick=\{\(v\) => secenek\(s\.soru, v\)\}/);
    // Ekrandaki her gönderim kapının işlevinden
    assert.equal([...sekme.matchAll(/ajanaGonder\(/g)].length, 3, "yanıt dili, belge ve ileti");
  });

  test("oturumun dinamik değişkenleri: kişi, işletme, takvim ve imza; başka değişken eklenirse bu test düşer", () => {
    const s = kod("src/server/asistan-ses/oturum.ts");
    const blok = /dinamikDegiskenler: \{ (.*) \},/.exec(s)?.[1] ?? "";
    assert.deepEqual(
      blok.split(/, (?![^(]*\))/).map((x) => x.split(":")[0]),
      ["[OTURUM_DEGISKENI]", "kullanici_adi", "isletme", "[OTURUM_KIMLIGI_DEGISKENI]", "[TAKVIM_DEGISKENI]"],
    );
  });
});

describe("müdürün görüşmesi", () => {
  test("ajanın bütün iş araçlarının karşılığı var; hiçbiri istek göndermez, hepsi yazılı asistana yollar", async () => {
    const yonetici = Object.keys(sahteSes().o.araclar).sort();
    for (const dil of ["tr", "en"] as const) {
      const araclar = kapidanGecir(yoneticisizAraclar(() => dil), dil);
      assert.deepEqual(Object.keys(araclar).sort(), yonetici);
      for (const calis of Object.values(araclar)) assert.deepEqual(JSON.parse(await calis({ urun: "Latte" })), { durum: "yetki_yok", soyle: soyleMetin(dil).yalnizYonetici });
    }
    assert.match(soyleMetin("tr").yalnizYonetici, /yalnız yönetici yapabilir; yazılı asistandan deneyin/);
    const sekme = kod("src/components/panel/assistant/sesli-asistan.tsx");
    assert.match(sekme, /sesli\.rol !== "admin" \? yoneticisizAraclar\(isler\.dil\) :/);
    // Yazılı asistan müdüre açık: cümle boş yere yollamaz
    assert.match(kod("src/components/panel/assistant/assistant-gate.tsx"), /rol="manager"|rol=\{[^}]*\}/);
  });
});
