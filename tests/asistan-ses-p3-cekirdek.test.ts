// Sesli asistanın iş yapması, saf çekirdek (docs/ASISTAN-SES.md › Sesle iş yapma): doğrudan kart araçlarının op-specs'ten üretilmesi,
// onay sözleri, basış ve döküm defteri, seste söylenecek cümleler (tutar hiçbirinde yok). Ağ, veritabanı ve tarayıcı yok.

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { onaySozu } from "../src/lib/asistan-ses/onay-sozu";
import { dogrudanAracMi, DOGRUDAN_ARACLAR, opAracTanimlari, SIK_ISLER } from "../src/lib/asistan-ses/op-araclari";
import { DOKUM_EN_GEC_MS, OTURMA_MS, sozDefteri, SON_DOKUM_BEKLE_MS } from "../src/lib/asistan-ses/soz-defteri";
import { acanIs, kartSozu, retSozu, sesleKesinlesir, sesleOnaylanir, soruSozu, tutarli } from "../src/lib/asistan-ses/soylenen";
import { OP_META } from "../src/lib/assistant/op-contract";
import { OP_INPUTS, OP_NAMES, PLAN_TOOL, TEK_BASINA, type OpName } from "../src/lib/assistant/op-specs";
import type { OpCard, OpCardState } from "../src/lib/assistant/ops";
import { SORMA_SINIFI } from "../src/lib/assistant/sorma-sinifi";
import { elevenLabsGovdeSemasi } from "../src/server/asistan-ses/elevenlabs";

const HEMEN = OP_NAMES.filter((n) => SORMA_SINIFI[n] === "hemen" && !TEK_BASINA.has(n));

describe("doğrudan kart araçları", () => {
  test("bütün hemen işler ve 6-8 sık iş; ücret işi yok", () => {
    for (const n of HEMEN) assert.ok(DOGRUDAN_ARACLAR.includes(n), n);
    assert.ok(SIK_ISLER.length >= 6 && SIK_ISLER.length <= 8);
    assert.deepEqual([...DOGRUDAN_ARACLAR].sort(), [...HEMEN, ...SIK_ISLER].sort());
    for (const n of DOGRUDAN_ARACLAR) assert.notEqual(OP_META[n].moneyPersonal, true, n);
    for (const n of SIK_ISLER) assert.notEqual(SORMA_SINIFI[n], "hemen", n);
    assert.ok(dogrudanAracMi("urun_tukendi_yap"));
    assert.ok(!dogrudanAracMi("personel_ise_giris") && !dogrudanAracMi("toString") && !dogrudanAracMi(PLAN_TOOL));
  });

  test("panelin şube görünümü sesle değişmez: görüşme tek şubeye bağlı", () => {
    assert.deepEqual([...TEK_BASINA], ["sube_gorunumu"]);
    assert.equal(SORMA_SINIFI.sube_gorunumu, "hemen", "ekranda açık söylenince hemen");
    assert.ok(!dogrudanAracMi("sube_gorunumu") && !DOGRUDAN_ARACLAR.includes("sube_gorunumu"));
    assert.ok(!dogrudanAracMi("site_satislarini_yenile"));
    assert.ok(!opAracTanimlari().some((t) => /sube_gorunumu/.test(t.description)));
  });

  test("tanım OP_INPUTS'tan üretilir: aynı alanlar, yalnız modelin notu ve fiş fotoğrafı yok", () => {
    const tanimlar = opAracTanimlari();
    assert.deepEqual(tanimlar.map((t) => t.name), [...DOGRUDAN_ARACLAR]);
    for (const t of tanimlar) {
      const asil = Object.keys(OP_INPUTS[t.name].shape).filter((k) => k !== "not" && k !== "fisFotografi");
      assert.deepEqual(Object.keys(t.inputSchema.shape), asil, t.name);
      const govde = elevenLabsGovdeSemasi(t.inputSchema, t.description);
      assert.deepEqual(Object.keys(govde.properties ?? {}), asil, t.name);
      assert.ok(t.description.length <= 1000, `${t.name}: ${t.description.length}`);
      assert.doesNotMatch(t.description, /fisFotografi|islem_rehberi/, t.name);
      assert.match(t.description, /soyle/, t.name);
    }
  });

  test("iki kez sorulan işin açıklaması onayı ajanın veremeyeceğini söyler", () => {
    for (const t of opAracTanimlari()) {
      if (SORMA_SINIFI[t.name] === "ikiKez") assert.match(t.description, /iki kez sorar/, t.name);
      if (SORMA_SINIFI[t.name] !== "hemen") assert.match(t.description, /onayı sen veremezsin/i, t.name);
    }
  });
});

describe("onay sözü: yalnız tam eşleşen söz", () => {
  const tutar: [string, ReturnType<typeof onaySozu>][] = [
    ["Evet.", "evet"],
    ["evet, yap", "evet"],
    ["Evet… evet", "evet"],
    ["Onaylıyorum", "evet"],
    ["Olur.", "evet"],
    ["Evet, ekle", "evet"],
    ["EVET İŞARETLE", "evet"],
    ["evet kaydet", "evet"],
    ["Yes, add it.", "evet"],
    ["yes set it", "evet"],
    ["Yes, please.", "evet"],
    ["KESİN YAP", "kesin"],
    ["Evet, kesin", "kesin"],
    ["I’m sure", "kesin"],
    ["Hayır", "hayir"],
    ["vazgeçtim", "hayir"],
    ["Never mind.", "hayir"],
    ["geri al", "geriAl"],
    ["Undo that.", "geriAl"],
  ];
  for (const [soz, karar] of tutar) test(`"${soz}" → ${karar}`, () => assert.equal(onaySozu(soz), karar));
  for (const soz of ["evet ama dört yüz olsun", "evet mi", "evet değil", "latte bitti", "", "tamam", "ok", "evet hayır", "geri al sonra latteyi kapat", "onaylandı", "yapıldı", "evet latte", "olur mu", "olur mu?", "Olur?", "olur ?", "Olur? Olur.", "evet aç", "olur ama yarın", "tamam olur", "evet tamam", "ekle", "aç", "kaydet", "add it", "evet ekle bir de süt", "yes but make it four hundred"])
    test(`"${soz}" onay değil`, () => assert.equal(onaySozu(soz), null));

  test("evet aç yalnız açan işin kartında onay", () => {
    assert.equal(onaySozu("Evet, aç.", true), "evet");
    assert.equal(onaySozu("aç", true), null);
    for (const is of [{ tool: "urun_satisa_ac" }, { tool: "kontrol_listesi_ac" }, { tool: "hammadde_aktiflik", soz: { tur: "evet" } }] as const) assert.ok(acanIs(is), is.tool);
    for (const is of [{ tool: "urun_tukendi_yap" }, { tool: "urun_kapali_tut" }, { tool: "hammadde_aktiflik", soz: { tur: "hayir" } }, { tool: "hammadde_aktiflik" }] as const) assert.ok(!acanIs(is), is.tool);
  });
});

describe("basış ve döküm defteri", () => {
  test("bırakmadan, dökümsüz ve oturmadan söz hazır değildir", () => {
    const d = sozDefteri();
    const no = d.bas(1_000);
    assert.equal(d.hazir(no, 2_000), false);
    d.dokum("latte bitti", 2_500);
    assert.equal(d.hazir(no, 2_600), false, "düğme basılı");
    d.birak(2_700);
    assert.equal(d.hazir(no, 2_700 + OTURMA_MS), false, "döküm bırakmadan önce geldi: devamı gelebilir");
    assert.equal(d.hazir(no, 2_700 + SON_DOKUM_BEKLE_MS), true);
    assert.equal(d.son()?.metin, "latte bitti");
  });

  test("döküm bırakınca gelir (olağan): kısa oturma süresi yeter", () => {
    const d = sozDefteri();
    const no = d.bas(0);
    d.birak(1_500);
    d.dokum("latte bitti", 2_200);
    assert.equal(d.hazir(no, 2_200 + OTURMA_MS - 1), false);
    assert.equal(d.hazir(no, 2_200 + OTURMA_MS), true);
  });

  test("tek basışın iki dökümü tek sözdür", () => {
    const d = sozDefteri();
    const no = d.bas(0);
    d.dokum("gidere üç yüz", 1_500);
    d.birak(3_000);
    d.dokum("kırk yaz", 3_600);
    assert.equal(d.soz(no)?.metin, "gidere üç yüz kırk yaz");
  });

  test("gecikmiş döküm kendi basışına yazılır, yeni basışa değil", () => {
    const d = sozDefteri();
    const a = d.bas(0);
    d.birak(1_000);
    const b = d.bas(1_800);
    d.dokum("evet", 2_600);
    assert.equal(d.soz(a)?.metin, "evet");
    assert.equal(d.soz(b)?.metin, "");
  });

  test("dökümü gelmeyen birkaç basış varsa söz ilkinin başında söylenmiş sayılır: sorudan önceki evet sonraki sessiz basışa kapılmaz", () => {
    for (const suren of [true, false]) {
      const d = sozDefteri();
      d.bas(0); // "evet"
      d.birak(1_200);
      d.bas(1_500); // sessiz
      d.birak(2_000);
      d.bas(2_300);
      if (!suren) d.birak(3_300);
      assert.equal(d.dokum("evet", 3_500)?.basladi, 0, String(suren));
    }
  });

  test("yeni basışın ilk anında gelen döküm öncekinin devamıdır", () => {
    const d = sozDefteri();
    const a = d.bas(0);
    d.birak(1_000);
    d.dokum("evet", 1_700);
    const b = d.bas(2_000);
    d.dokum("evet", 2_300);
    assert.equal(d.soz(a)?.metin, "evet evet");
    assert.equal(d.soz(b)?.metin, "");
  });

  test("boş basıştan uzun süre sonra gelen döküm son basışındır", () => {
    const d = sozDefteri();
    d.bas(0);
    d.birak(900);
    const b = d.bas(8_000);
    d.birak(9_000);
    d.dokum("evet", 9_600);
    assert.equal(d.soz(b)?.metin, "evet");
  });

  test("basışsız ve çok geç döküm söz sayılmaz", () => {
    const d = sozDefteri();
    d.dokum("evet", 100);
    assert.equal(d.son(), null);
    const no = d.bas(1_000);
    d.birak(2_000);
    d.dokum("evet", 2_001 + DOKUM_EN_GEC_MS);
    assert.equal(d.soz(no)?.metin, "");
  });

  test("yazılan ileti bekletmeden sözdür; önceki sözler ayrı verilir", () => {
    const d = sozDefteri();
    d.yaz("latte bitti mi", 0);
    const no = d.yaz("bugün ciro kaç", 5_000);
    assert.equal(d.hazir(no, 5_000), true);
    assert.equal(d.son()?.metin, "bugün ciro kaç");
    assert.deepEqual(d.onceki(no), ["latte bitti mi"]);
  });

  test("her söz bir kez kullanılır", () => {
    const d = sozDefteri();
    const no = d.yaz("evet", 0);
    assert.equal(d.kullan(no), true);
    assert.equal(d.kullan(no), false);
    assert.equal(d.kullanildi(no), true);
  });
});

const TUTAR = "4.500,00 ₺";
const kart = (tool: string, over: Partial<OpCard> = {}): OpCard => ({
  id: "00000000-0000-4000-8000-000000000001",
  tool,
  title: `İş yazılacak: ${TUTAR}`,
  subject: `Süt A.Ş. · ${TUTAR}`,
  branch: "Marina",
  day: "1 Ocak 2027 Cuma",
  lines: [{ label: "Tutar", from: null, to: TUTAR }],
  effects: [],
  undo: "Geri al",
  undoable: true,
  warnings: [`Hesapta ${TUTAR} var`],
  money: [{ label: "Ocak gideri", delta: 4500 }],
  note: `4500 lira`,
  expiresAt: "2027-01-01T12:00:00.000Z",
  ...over,
});
const DURUMLAR: Omit<OpCardState, "card">[] = [
  { status: "pending" },
  { status: "pending", message: `Tutar tutmadı: ${TUTAR}` },
  { status: "done", message: `Yazıldı: ${TUTAR}`, undoUntil: "2027-01-01T13:00:00.000Z" },
  { status: "done", message: `Farklı: ${TUTAR}`, verify: "mismatch" },
  { status: "failed", message: `Yapılamadı: ${TUTAR}` },
  { status: "unknown", message: TUTAR },
  { status: "cancelled" },
  { status: "expired" },
  { status: "undone", message: TUTAR },
  { status: "running" },
];

describe("seste söylenen cümle", () => {
  test("hiçbir işin hiçbir durumunda tutar söylenmez (iki dil, iki aşama)", () => {
    for (const tool of [...OP_NAMES, PLAN_TOOL]) {
      for (const dil of ["tr", "en"] as const) {
        for (const d of DURUMLAR) {
          for (const ikinci of [false, true]) {
            const s = kartSozu({ card: kart(tool), ...d }, { dil, ikinci, geriAlinir: true });
            assert.ok(s.length > 0);
            assert.doesNotMatch(s, /\d|₺|lira/, `${tool} ${d.status}: ${s}`);
          }
        }
      }
    }
  });

  test("her işin söylenen adı ayrı: iki iş aynı cümleyle sorulmaz, yapıldı denmez (iki dil)", () => {
    const TURLER: Partial<Record<OpName, string[]>> = { zayi_ikram_ekle: ["zayi", "ikram"] };
    for (const n of ["hammadde_tahmini", "hammadde_aktiflik", "nakit_tahmin_kalemi", "kontrol_listesi_etkinlik", "bulgu_cozuldu"] as const) TURLER[n] = ["evet", "hayir"];
    for (const dil of ["tr", "en"] as const) {
      const adlar = new Map<string, string>();
      for (const tool of OP_NAMES)
        for (const tur of [undefined, ...(TURLER[tool] ?? [])]) {
          const s = kartSozu({ card: kart(tool, { ...(tur ? { soz: { tur } } : {}) }), status: "done" }, { dil, ikinci: false, geriAlinir: false });
          // Türü kartta yazmayan eski kart genel adı söyler; öteki hepsi ayrı
          assert.equal(adlar.get(s), undefined, `${dil}: ${tool} ile ${adlar.get(s)}: ${s}`);
          adlar.set(s, `${tool}_${tur ?? ""}`);
        }
      assert.equal(adlar.size, OP_NAMES.length + 12);
    }
  });

  test("mal girişi, sayım, zayi ve ikramda miktar ve birim söylenir; tutar yine söylenmez", () => {
    const soz = (tool: OpName, s: OpCard["soz"], dil: "tr" | "en" = "tr", ikinci = true) => kartSozu({ card: kart(tool, { subject: "Süt", branch: "Tuzla", money: undefined, lines: [], soz: s }), status: "pending" }, { dil, ikinci, geriAlinir: false });
    const q = (sayi: string, birim: string) => ({ miktar: { sayi, birim } });
    assert.match(soz("sayim_miktari", q("12", "LT")), /^Sayım miktarı: Süt, 12 litre, Tuzla\. Kesin yapayım mı\?/);
    assert.match(soz("mal_girisi_ekle", q("12,25", "KG")), /^Mal girişi: Süt, 12,25 kilo, Tuzla\. Kesin yapayım mı\?/);
    assert.match(soz("zayi_ikram_ekle", { tur: "zayi", ...q("1.500", "ml") }, "tr", false), /^Zayi: Süt, 1\.500 mililitre, Tuzla\./);
    assert.match(soz("zayi_ikram_ekle", { tur: "ikram", ...q("2", "adet") }, "en", false), /^On the house: Süt, 2 pieces, Tuzla\./);
    assert.match(soz("sayim_miktari", q("1", "DİLİM"), "en"), /^Counted quantity: Süt, 1 slice, Tuzla\./);
    // Birimi tanınmayan miktar söylenmez; başka işte hiç
    for (const m of [q("4.500,00", "₺"), q("1.250", ""), q("45 lira", "adet"), q("12", "TL")]) assert.match(soz("sayim_miktari", m), /^Sayım miktarı: Süt, Tuzla\./);
    assert.doesNotMatch(soz("harcama_ekle", q("4.500", "adet")), /\d/);
    assert.doesNotMatch(soz("urun_fiyati_degistir", q("4.500", "adet")), /\d/);
  });

  test("ödeme, cari, kasadan çıkan ve nakit planında kişi, tedarikçi adı da söylenmez", () => {
    for (const tool of ["fatura_odendi", "tedarikci_odemesi_ekle", "faturasiz_alim_odendi", "hatirlatici_odendi", "tedarikci_borcu_ekle", "kasadan_cikan_ekle", "faturasiz_alim_ertele", "faturasiz_alim_vadesi", "nakit_bakiye", "nakit_tahmin_kalemi"]) {
      const s = kartSozu({ card: kart(tool, { subject: "Süt A.Ş." }), status: "pending" }, { dil: "tr", ikinci: false, geriAlinir: false });
      assert.doesNotMatch(s, /Süt/, `${tool}: ${s}`);
      assert.match(s, /Marina/, tool);
    }
    assert.match(kartSozu({ card: kart("fatura_odendi"), status: "pending" }, { dil: "tr", ikinci: false, geriAlinir: false }), /Ekrandaki ödemeyi yazayım mı\?/);
  });

  test("soru ve sonuç işin adını ve şubesini söyler; geri alma yalnız alınabilirken", () => {
    const k = kart("urun_tukendi_yap", { subject: "Latte", branch: "Bütün şubeler (menü ortak)", money: undefined });
    const soru = kartSozu({ card: k, status: "pending" }, { dil: "tr", ikinci: false, geriAlinir: false });
    assert.match(soru, /Latte/);
    assert.match(soru, /Bütün şubeler/);
    assert.match(soru, /\?$/);
    const sonuc = kartSozu({ card: k, status: "done" }, { dil: "tr", ikinci: false, geriAlinir: true });
    assert.match(sonuc, /^Yapıldı/);
    assert.match(sonuc, /geri al/i);
    assert.doesNotMatch(kartSozu({ card: k, status: "done" }, { dil: "tr", ikinci: false, geriAlinir: false }), /geri al/i);
    assert.match(kartSozu({ card: k, status: "done" }, { dil: "en", ikinci: false, geriAlinir: true }), /^Done/);
  });

  test("tutar yazan işte ikinci soru ekrana yollar", () => {
    const s = kartSozu({ card: kart("urun_fiyati_degistir", { subject: "Latte M" }), status: "pending" }, { dil: "tr", ikinci: true, geriAlinir: false });
    assert.match(s, /ekrandan/i);
    assert.match(s, /Kesin yap/);
  });

  test("sesle kesinleşme yalnız tutar yazmayan kartta", () => {
    const yalin = { subject: "Süt", money: undefined, lines: [] };
    assert.equal(sesleKesinlesir(kart("mal_girisi_ekle", yalin)), true);
    assert.equal(sesleKesinlesir(kart("zayi_ikram_ekle", yalin)), true);
    for (const t of OP_NAMES.filter((n) => OP_META[n].money)) assert.equal(sesleKesinlesir(kart(t, yalin)), false, t);
    for (const t of ["nakit_bakiye", "hakedis_ay_kaydi", "sabit_gider_bitir", "yatirim_kaydi", "fiyat_onerisini_onayla", "fiyat_kararini_geri_al", "urun_ac", "hammadde_ac"]) assert.equal(sesleKesinlesir(kart(t, yalin)), false, t);
    assert.equal(sesleKesinlesir(kart("mal_girisi_ekle")), false, "para etkisi satırı var");
    assert.equal(sesleKesinlesir(kart("mal_girisi_ekle", { ...yalin, confirmAmounts: [{ label: "Tutar", amount: 10 }] })), false);
    const adim = (tool: OpName) => ({ ...kart(tool, yalin), steps: undefined });
    assert.equal(sesleKesinlesir(kart(PLAN_TOOL, { ...yalin, steps: [adim("zayi_ikram_ekle"), adim("harcama_ekle")] })), false);
    assert.equal(sesleKesinlesir(kart(PLAN_TOOL, { ...yalin, steps: [adim("zayi_ikram_ekle"), adim("zayi_ikram_ekle")] })), true);
    assert.equal(sesleKesinlesir(kart(PLAN_TOOL, yalin)), false, "adımları okunamayan plan");
  });

  test("bir kez sorulan tutarlı işte ilk onay da ekrandan; iki kez sorulanda ilk onay sesle", () => {
    assert.equal(sesleOnaylanir(kart("fatura_odendi")), true);
    assert.equal(sesleOnaylanir(kart("harcama_ekle", { sinif: "birKez" })), false, "sunucu bir kez soruyorsa o onay sondur");
    assert.equal(sesleOnaylanir(kart("hatirlatici_kapat", { sinif: "birKez" })), false);
    assert.match(kartSozu({ card: kart("hatirlatici_kapat", { sinif: "birKez" }), status: "pending" }, { dil: "tr", ikinci: false, geriAlinir: false }), /ekrandan onaylayın/);
    assert.equal(sesleOnaylanir(kart("zayi_ikram_ekle", { sinif: "birKez", subject: "Süt", money: undefined })), true);
  });

  test("adı söylenemeyen malzemenin miktarı sesle kesinleşmez: kişi neyi onayladığını duymuyor", () => {
    const k = (tool: OpName, over: Partial<OpCard> = {}) => kart(tool, { subject: "Bardak 5 binlik", money: undefined, lines: [], soz: { miktar: { sayi: "2", birim: "kg" } }, ...over });
    for (const tool of ["mal_girisi_ekle", "sayim_miktari"] as const) {
      assert.equal(sesleOnaylanir(k(tool, { sinif: "ikiKez" })), true, `${tool}: ilk onay yazmaz`);
      assert.equal(sesleKesinlesir(k(tool)), false, tool);
      assert.match(kartSozu({ card: k(tool), status: "pending" }, { dil: "tr", ikinci: true, geriAlinir: false }), /ekrandan/i);
    }
    assert.equal(sesleOnaylanir(k("zayi_ikram_ekle", { sinif: "birKez" })), false);
    assert.equal(sesleKesinlesir(k(PLAN_TOOL as OpName, { steps: [k("zayi_ikram_ekle")] })), false);
    assert.equal(sesleKesinlesir(k("mal_girisi_ekle", { subject: "Bardak 8 oz" })), true);
  });

  test("tutar tanıma", () => {
    for (const x of ["4.500 ₺", "₺120", "150 lira", "12.500,50", "1,250.00", "2500 KES", "450 TL", "85,50"]) assert.ok(tutarli(x), x);
    for (const x of ["Usta avansı 480 liralık", "480 liraya", "480 LİRA", "50 kuruş", "50 kuruş kaldı", "50 KURUŞ", "480 euro", "480 dolar", "480 dolarlık", "480 dollars", "Usta avansı 50 bin", "50 bine", "50 BİN", "1,2 milyon", "2 million", "KES 480", "TRY 480", "TL 480", "480 TL'ye", "480 şilinlik"]) assert.ok(tutarli(x), x);
    for (const x of ["Depozito 200 sterlin", "480 pound", "480 STERLİNLİK", "Depozito 50k", "50K", "1,5k", "50 binle", "50 biner", "Depozito bin beş yüz lira", "İKİ YÜZ DOLAR", "yüz elli liralık", "beşyüz TL", "yarım milyon lira", "two hundred dollars", "fifty pounds"]) assert.ok(tutarli(x), x);
    for (const x of ["Binbir Gıda", "iki bin adet bardak", "Milyoner kek", "Lira Kırtasiye", "dolar yeşili", "Poundcake", "5 kilo", "On Numara Lira Kırtasiye", "Beş Yıldız Otel"]) assert.ok(!tutarli(x), x);
    for (const x of ["Latte", "Latte 300 ml", "V60", "2 litre süt", "1 Ocak", "3 bina", "Kesme şeker 2", "5 kesme", "Trypan 3", "2 kurulum"]) assert.ok(!tutarli(x), x);
  });

  test("seçenekli soru: tutarlı seçenek okunmaz, ekrana yollar", () => {
    const acik = soruSozu({ text: "Hangi şube?", options: [{ label: "Tuzla", value: "Tuzla" }, { label: "Marina", value: "Marina" }] }, "hatirlatici_ekle", "tr");
    assert.match(acik, /Hangi şube\?/);
    assert.match(acik, /Tuzla/);
    const fatura = soruSozu({ text: "Hangi fatura?", options: [{ label: `Süt · ${TUTAR}`, value: "1" }] }, "fatura_vadesi_ertele", "tr");
    assert.doesNotMatch(fatura, /\d|Süt/);
    assert.match(fatura, /ekranda/i);
    const odeme = soruSozu({ text: "Hangi fatura?", options: [{ label: "Süt A.Ş.", value: "1" }] }, "fatura_odendi", "tr");
    assert.doesNotMatch(odeme, /Süt/);
  });

  test("ret nedeni: tutarsız ve sese açık işte söylenir, öteki sabit cümle", () => {
    assert.match(retSozu("Menüde 'Late' bulunamadı.", "urun_tukendi_yap", "tr"), /bulunamadı/);
    assert.doesNotMatch(retSozu(`Fatura ${TUTAR} bulunamadı`, "fatura_vadesi_ertele", "tr"), /\d/);
    assert.doesNotMatch(retSozu("Süt A.Ş. bulunamadı", "fatura_odendi", "tr"), /Süt/);
    assert.match(retSozu("Süt A.Ş. bulunamadı", "fatura_odendi", "tr"), /ekranda/i);
  });
});
