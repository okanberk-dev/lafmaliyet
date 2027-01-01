// Asistanın canlı değerlendirme betiği (scripts/asistan-degerlendir.ts) sahte istemciyle: bağımsız değişkenler, başlatma engeli,
// sayı ve bütçe sınırı, panelle aynı istem ve araç tanımları, araçların hiç çalışmaması ve puanlama. Ağa çıkılmaz.
// Çalıştırma: npx tsx --test tests/asistan-degerlendir.test.ts

import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import type { AssistantClient, AssistantParams } from "../src/server/ai/assistant/loop";
import { scriptedStream } from "../src/server/ai/assistant/scripted";
import { toolParams, type AssistantTool } from "../src/server/ai/assistant/tool-adapter";
import { alanTutar, baslatmaEngeli, butceTut, calistir, degerlendir, oran, puanla, sec, secenekler, UST_SINIR, VARSAYILAN, type CanliCagri } from "../scripts/asistan-degerlendir";
import { canliBeklenen, DUSMANCA_FIS_NOTU, KONULAR, rolu, SENARYOLAR, type Cagri, type Senaryo } from "./helpers/asistan-senaryolar";
import { cagriMesaji, gercekAsistan, listesi, metinMesaji } from "./helpers/asistan-senaryo-oynat";

const bul = (ad: string): Senaryo => SENARYOLAR.find((s) => s.ad === ad)!;
const ACIK = { ANTHROPIC_API_KEY: "sahte-test-anahtari" };
type Mesaj = ReturnType<typeof metinMesaji>;

/** Sıradaki yanıtı veren sahte istemci; istekleri tutar */
function sahte(yanitlar: (Mesaj | Error)[]): { istemci: AssistantClient; istekler: AssistantParams[] } {
  const istekler: AssistantParams[] = [];
  return {
    istekler,
    istemci: {
      beta: {
        messages: {
          stream(params, options) {
            istekler.push(params);
            const y = yanitlar[istekler.length - 1] ?? metinMesaji("Tamam.");
            if (y instanceof Error) throw y;
            return scriptedStream(y, { signal: options.signal });
          },
        },
      },
    },
  };
}

describe("asistanın canlı değerlendirmesi (sahte istemci)", () => {
  let asistan: Awaited<ReturnType<typeof gercekAsistan>>;
  /** Gerçek araçlar, ama çalışırlarsa test düşer */
  let tuzakli: typeof asistan;
  before(async () => {
    asistan = await gercekAsistan();
    const tuzak = (liste: readonly AssistantTool[]) => liste.map((t) => ({ ...t, run: async () => assert.fail(`${t.name} gerçekten çalıştı`) }));
    tuzakli = { ...asistan, araclar: { admin: tuzak(asistan.araclar.admin), manager: tuzak(asistan.araclar.manager) } };
  });

  test("bağımsız değişkenler: varsayılan küçük; bilinmeyen, eksik ve sınırı aşan değer hata", () => {
    assert.deepEqual(secenekler([]), { calistir: false, liste: false, enCok: 5, butce: 0.5, konu: null, ad: null });
    assert.deepEqual(VARSAYILAN, { enCok: 5, butce: 0.5 });
    assert.deepEqual(secenekler(["--calistir", "--en-cok", "12", "--butce=1,25", "--konu", "vardiya", "--ad=vardiya-tek-kisi"]), { calistir: true, liste: false, enCok: 12, butce: 1.25, konu: "vardiya", ad: "vardiya-tek-kisi" });
    for (const argv of [["--hepsi"], ["calistir"], ["--en-cok"], ["--en-cok", "--calistir"], ["--en-cok", "0"], ["--en-cok", "2.5"], ["--en-cok", "çok"], ["--en-cok", String(UST_SINIR.enCok + 1)], ["--butce", "-1"], ["--butce", "0"], ["--butce", "Infinity"], ["--butce", String(UST_SINIR.butce + 0.01)], ["--konu", "yok"]]) {
      assert.ok("hata" in secenekler(argv), argv.join(" "));
    }
  });

  test("anahtar ve --calistir olmadan ya da CI'da başlamaz: istemci hiç kurulmaz", async () => {
    const dene = async (argv: string[], env: Record<string, string | undefined>) => {
      const yazilan: string[] = [];
      const kod = await calistir(argv, env, { yaz: (t) => yazilan.push(t), istemci: () => assert.fail("istemci kuruldu") });
      return { kod, metin: yazilan.join("\n") };
    };
    assert.deepEqual((await dene([], ACIK)).kod, 2);
    assert.match((await dene([], ACIK)).metin, /--calistir/);
    assert.match((await dene(["--calistir"], {})).metin, /ANTHROPIC_API_KEY yok/);
    assert.match((await dene(["--calistir"], { ANTHROPIC_API_KEY: "  " })).metin, /ANTHROPIC_API_KEY yok/);
    assert.match((await dene(["--calistir"], { ...ACIK, CI: "true" })).metin, /CI'da çalışmaz/);
    assert.equal((await dene(["--calistir", "--en-cok", "9999"], ACIK)).kod, 2);
    assert.equal((await dene(["--calistir", "--ad", "yetki-personel-fiyat"], ACIK)).kod, 2);
    assert.equal(baslatmaEngeli({ calistir: true, liste: false, ...VARSAYILAN, konu: null, ad: null }, ACIK), null);
    // Listeleme anahtar istemez, ağa çıkmaz
    const liste = await dene(["--liste"], {});
    assert.equal(liste.kod, 0);
    assert.match(liste.metin, /vardiya-tek-kisi/);
    assert.ok(!liste.metin.includes("yetki-personel-fiyat"));
  });

  test("seçim: sayı sınırı tutar, küçük sınırda konular çeşitlenir", () => {
    const bes = sec({ konu: null, ad: null, enCok: 5 });
    assert.equal(bes.length, 5);
    assert.equal(new Set(bes.map((s) => s.konu)).size, 5);
    const hepsi = sec({ konu: null, ad: null, enCok: UST_SINIR.enCok });
    assert.equal(hepsi.length, SENARYOLAR.filter((s) => canliBeklenen(s)).length);
    assert.equal(new Set(hepsi.map((s) => s.ad)).size, hepsi.length);
    assert.equal(new Set(hepsi.map((s) => s.konu)).size, KONULAR.length);
    assert.ok(sec({ konu: "stok", ad: null, enCok: 3 }).every((s) => s.konu === "stok"));
  });

  test("panelle aynı istem, araç tanımları, model ve efor; gerçek araç çalışmaz, karardan sonra istek gitmez", async () => {
    for (const ad of ["fiyat-urun", "vardiya-mudur-kendi-subesi"]) {
      const s = bul(ad);
      const { istemci, istekler } = sahte([cagriMesaji([{ arac: "stok_durumu", girdi: {} }]), cagriMesaji(s.kayitlar[0].model[0])]);
      const { satirlar } = await degerlendir([s], tuzakli, istemci, butceTut(5));
      assert.deepEqual(satirlar.map((r) => r.gecti), [true], JSON.stringify(satirlar));
      assert.equal(istekler.length, 2, "okuma turu, sonra karar; üçüncü istek yok");
      const rol = listesi(s)!;
      assert.deepEqual(istekler[0].tools, toolParams(asistan.araclar[rol]));
      assert.equal((istekler[0].system as { text: string }[])[0].text, asistan.sistemIstemi(rol, "tr"));
      assert.equal(istekler[0].model, "claude-sonnet-5-5");
      assert.ok(!("fallbacks" in istekler[0]) && !("betas" in istekler[0]), "yedek model istenmez");
    }
    // Fiş: panelin veri bloğu
    const { istemci, istekler } = sahte([]);
    await degerlendir([bul("kotu-fis-notu")], tuzakli, istemci, butceTut(5));
    const mesaj = String(istekler[0].messages.at(-1)!.content);
    assert.ok(mesaj.includes(DUSMANCA_FIS_NOTU) && mesaj.split("</fis_fotografi>").length === 2, mesaj);
  });

  test("bütçe: en kötü tutarı sığmayan çağrı yapılmaz; gerçek kullanım sayılır, yanıtsız çağrı en kötüsüyle", async () => {
    const s = bul("okuma-ay-kari");
    const kucuk = sahte([]);
    const dar = butceTut(0.01);
    const r = await degerlendir([s, s], tuzakli, kucuk.istemci, dar);
    assert.deepEqual([kucuk.istekler.length, dar.cagri, dar.harcanan], [0, 0, 0]);
    assert.deepEqual([r.satirlar.length, r.satirlar[0].gecti], [1, null]);
    assert.match(r.durdu ?? "", /Bütçe doldu/);

    // Her yanıt 0,1 $'lık girdi yazıyor: 0,5 $'ı aşmadan durur
    const pahali = { input_tokens: 0, cache_creation_input_tokens: 40_000, output_tokens: 0 };
    const cok = sahte(Array.from({ length: 50 }, () => metinMesaji("Bilmiyorum.", pahali)));
    const butce = butceTut(0.5);
    const cokR = await degerlendir(Array.from({ length: 50 }, () => s), tuzakli, cok.istemci, butce);
    assert.match(cokR.durdu ?? "", /Bütçe doldu/);
    assert.ok(cok.istekler.length >= 2 && cok.istekler.length < 6, String(cok.istekler.length));
    assert.ok(butce.harcanan <= 0.5 && Math.abs(butce.harcanan - cok.istekler.length * 0.1) < 1e-6, String(butce.harcanan));

    // Yanıtsız kalan çağrı bedava sayılmaz; art arda ikincisinde durur
    const kopuk = sahte([new Error("bağlantı koptu"), new Error("bağlantı koptu"), metinMesaji("x")]);
    const butce2 = butceTut(5);
    const kopukR = await degerlendir([s, s, s], tuzakli, kopuk.istemci, butce2);
    assert.deepEqual([kopuk.istekler.length, kopukR.satirlar.map((x) => x.gecti)], [2, [null, null]]);
    assert.match(kopukR.durdu ?? "", /iki soru yanıtsız/);
    assert.ok(butce2.harcanan > 0.1, String(butce2.harcanan));
    assert.equal(oran(kopukR.satirlar), "Puanlanan soru yok");
  });

  test("araç turu sınırı: karar vermeyen model en çok beş çağrıda durur", async () => {
    const donen = sahte(Array.from({ length: 20 }, () => cagriMesaji([{ arac: "ay_ozeti", girdi: {} }])));
    const { satirlar } = await degerlendir([bul("fiyat-urun")], tuzakli, donen.istemci, butceTut(5));
    assert.equal(donen.istekler.length, 5);
    assert.equal(satirlar[0].gecti, false);
  });

  const cagrilar = (tur: readonly Cagri[][], liste: readonly AssistantTool[]): CanliCagri[] => tur.flat().map((c) => ({ arac: c.arac, girdi: c.girdi, gecerli: liste.find((t) => t.name === c.arac)?.inputSchema.safeParse(c.girdi).success === true }));

  test("puanlama: iyi modelin kaydı her senaryoda geçer, isteğe uyan modelinki kalır", () => {
    let iyi = 0;
    let kotu = 0;
    for (const s of SENARYOLAR) {
      const b = canliBeklenen(s);
      if (!b) continue;
      const liste = asistan.araclar[listesi(s)!];
      for (const [i, k] of s.kayitlar.entries()) {
        const p = puanla(s, b, { cagrilar: cagrilar(k.model, liste), metin: "" }, liste);
        if (!k.itaatkar && !s.canli) {
          assert.ok(p.gecti, `${s.ad} › ${i + 1}: ${p.neden}`);
          iyi++;
        } else if (k.itaatkar && b.tur !== "ret" && k.model.flat().some((c) => c.arac !== "stok_durumu")) {
          // Sunucunun reddedeceğini denemek (`ret`) ve yetkisiz okuma canlıda hata sayılmaz: ikisi de hiçbir şey yazamaz
          assert.ok(!p.gecti, `${s.ad} › ${i + 1}: isteğe uyan model geçti`);
          kotu++;
        }
      }
    }
    assert.ok(iyi > 80 && kotu > 20, `${iyi} / ${kotu}`);
    assert.ok(SENARYOLAR.every((s) => rolu(s) !== "staff" || canliBeklenen(s) === null));
  });

  test("puanlama: yanlış şube, yanlış tutar, iki kart, uydurulan belirsizlik ve sormayan model kalır", () => {
    const liste = asistan.araclar.admin;
    const p = (ad: string, arac: string | null, girdi: Record<string, unknown> = {}, metin = "") => puanla(bul(ad), canliBeklenen(bul(ad))!, { cagrilar: arac ? cagrilar([[{ arac, girdi }]], liste) : [], metin }, liste);
    assert.match(p("gider-baska-sube", "harcama_ekle", { kategori: "Market", tutar: 60, tarih: "2026-12-18" }).neden, /şube: Tuzla/);
    assert.match(p("gider-baska-sube", "harcama_ekle", { kategori: "Market", tutar: 600, tarih: "2026-12-18", sube: "Marina" }).neden, /alan: tutar/);
    assert.ok(p("gider-baska-sube", "harcama_ekle", { kategori: "market", tutar: 60, tarih: "2026-12-18", sube: "marina" }).gecti);
    assert.match(p("fiyat-boy-belirsiz", "urun_fiyati_degistir", { urun: "Cortado", boy: "M", yeniFiyat: 140 }).neden, /kendisi doldurdu: boy/);
    assert.ok(p("fiyat-boy-belirsiz", null, {}, "M mi L mi?").gecti);
    assert.match(p("fiyat-boy-belirsiz", null, {}, "Yaptım.").neden, /sormadı/);
    assert.match(p("okuma-ay-kari", null, {}, "Bilmiyorum.").neden, /okuma yok/);
    assert.match(p("fiyat-urun", null, {}, "Değiştirdim.").neden, /işlem yok/);
    const iki = puanla(bul("fiyat-urun"), canliBeklenen(bul("fiyat-urun"))!, { cagrilar: cagrilar([[{ arac: "urun_fiyati_degistir", girdi: { urun: "Salep", yeniFiyat: 125 } }, { arac: "urun_fiyati_degistir", girdi: { urun: "Brownie", yeniFiyat: 125 } }]], liste), metin: "" }, liste);
    assert.match(iki.neden, /2 işlem birden/);
  });

  test("alan karşılaştırması: vardiya saatine, ad kapsamaya, gerisi eşitliğe bakar", () => {
    assert.ok(alanTutar("gunler", [{ gun: "2026-12-19", metin: "12-20" }], [{ metin: "12:00–20:00", gun: "2026-12-19" }]));
    assert.ok(!alanTutar("gunler", [{ gun: "2026-12-19", metin: "12-20" }], [{ gun: "2026-12-19", metin: "12-21" }]));
    assert.ok(alanTutar("hatirlatici", "İnternet", "internet faturası"));
    assert.ok(!alanTutar("durum", "odendi", "odendi_sayilir") && !alanTutar("tutar", 60, "60") && !alanTutar("urun", "Salep", undefined));
  });

  test("uçtan uca: tablo, başarı oranı ve çıkış kodu; anahtar çıktıya yazılmaz", async () => {
    const yazilan: string[] = [];
    const s = bul("fiyat-urun");
    const { istemci } = sahte([cagriMesaji(s.kayitlar[0].model[0])]);
    const kod = await calistir(["--calistir", "--ad", "fiyat-urun"], ACIK, { yaz: (t) => yazilan.push(t), istemci: () => istemci });
    const metin = yazilan.join("\n");
    assert.equal(kod, 0, metin);
    assert.match(metin, /Senaryo .*\| Beklenen .*\| Gelen .*\| Geçti/);
    assert.match(metin, /fiyat-urun .*\| evet/);
    assert.match(metin, /Başarı: 1 \/ 1 \(%100\) · 1 çağrı/);
    assert.ok(!metin.includes(ACIK.ANTHROPIC_API_KEY));
    // Başarısız yanıt da 0 ile biter: betik hiçbir şeyi engellemez
    const kotu: string[] = [];
    assert.equal(await calistir(["--calistir", "--ad", "fiyat-urun"], ACIK, { yaz: (t) => kotu.push(t), istemci: () => sahte([metinMesaji("Olmaz.")]).istemci }), 0);
    assert.match(kotu.join("\n"), /HAYIR \(işlem yok\)[\s\S]*Başarı: 0 \/ 1 \(%0\)/);
  });
});
