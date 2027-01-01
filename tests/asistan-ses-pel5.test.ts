// Asistanın (ElevenLabs ajanı) PEL-5'i (docs/ASISTAN-SES.md › Telaffuz sözlüğü, Saklama, Aydınlatma metni, Ayarlar ›
// Asistan): telaffuz sözlüğü (XML kaçışı, tekilleşme, kararlı sıra, özet; adlar değişmeyince ElevenLabs'e hiç çağrı yok,
// değişince tek sürüm ve yalnız panelin ajanına bağlama; telefon ajanı kimliğinde hiç çağrı yok; kapalıyken atlanır; hata
// fırlatmaz), SDK katmanı gerçek SDK ve sahte `fetch` ile (yol ve alan adları), maliyet kırılımı (gün / kişi / kanal, ay
// sonu tahmini, 100 USD eşiği, USD bilinmiyor), saklama sınırı (90 gün) ve aydınlatma metni (tek kaynak, iki ekranda,
// işletmeye özel ad yok). Veritabanı ve ağ yok.
// Çalıştırma: npx tsx --test tests/asistan-ses-pel5.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import { ElevenLabsClient } from "@elevenlabs/elevenlabs-js";

import { ASISTAN_KVKK_BASLIGI, ASISTAN_KVKK_METNI, asistanKvkk } from "../src/lib/asistan-kvkk";
import { AYLIK_UYARI_USD } from "../src/server/asistan-ses/bayrak";
import { SAKLAMA_GUN, saklamaSiniri, type KirilimSatiri } from "../src/server/asistan-ses/kayit";
import { TELEFON_AJANI, type Json } from "../src/server/asistan-ses/kurulum";
import { ESIGE_YAKIN_ORAN, maliyetKirilimi } from "../src/server/asistan-ses/maliyet";
import {
  aliasKurallari,
  BILINEN_OKUNUSLAR,
  plsUret,
  SOZLUK_ADI,
  sozlukOzeti,
  telaffuzDurumuOf,
  telaffuzEsitle,
  telaffuzMaddeleri,
  xmlKacis,
  YabanciAjanHatasi,
  type AliasKurali,
  type TelaffuzDeps,
  type TelaffuzDurumu,
  type TelaffuzIstemcisi,
} from "../src/server/asistan-ses/telaffuz";
import { telaffuzSdkIstemcisi } from "../src/server/asistan-ses/telaffuz-sdk";
import { turkceKaynak } from "./helpers/turkce-kaynak";
import { sesMetin } from "../src/lib/asistan-ses/ses-metin";

const read = turkceKaynak;

const AJAN = "agent_panel_ornek_0001";
const API_ANAHTARI = "sk_sahte-elevenlabs-api-anahtari-SIZMAMALI";
const YASAK_ADLAR = /L'Affogato|Laffogato|laffogato|Tuzla|Marina|lafmaliyet|ladmin/i;

// ---------------------------------------------------------------- Sözlük (saf)

test("telaffuz: XML kaçışı (metin ve öznitelik); .pls yalnız alias, tr-TR", () => {
  assert.equal(xmlKacis(`a&b<c>"d"'e'`), "a&amp;b&lt;c&gt;&quot;d&quot;&apos;e&apos;");
  const pls = plsUret([{ anahtar: "x&y", yazilislar: ["X&Y<z>", "x&y"], okunus: `"ka'fe"` }]);
  assert.match(pls, /<grapheme>X&amp;Y&lt;z&gt;<\/grapheme>/);
  assert.match(pls, /<grapheme>x&amp;y<\/grapheme>/);
  assert.match(pls, /<alias>&quot;ka&apos;fe&quot;<\/alias>/);
  assert.doesNotMatch(pls, /<phoneme>/, "Türkçe için yalnız alias");
  assert.match(pls, /^<\?xml version="1\.0" encoding="UTF-8"\?>\n<lexicon version="1\.0" xmlns="http:\/\/www\.w3\.org\/2005\/01\/pronunciation-lexicon" alphabet="ipa" xml:lang="tr-TR">/);
  assert.match(pls, /<\/lexicon>\n$/);
  // Boş sözlük de geçerli XML
  assert.equal(plsUret([]).split("\n").length, 4);
});

test("telaffuz: yalnız okunuşu bilinen sözcükler; büyük-küçük harf tekilleşir; sıra veriden bağımsız (aynı özet)", () => {
  const adlar = ["Iced Latte", "latte macchiato", "LATTE", "Sütlü Kruvasan Tabağı", null, undefined, "Cookie'li Brownie", "Doğu Şubesi", "Iced Latte"];
  const m = telaffuzMaddeleri(adlar);
  assert.deepEqual(
    m.map((x) => x.anahtar),
    ["brownie", "cookie", "iced", "latte", "macchiato"],
    "Türkçe ad ve bilinmeyen sözcük sözlüğe girmez; kesme işareti böler",
  );
  const latte = m.find((x) => x.anahtar === "latte")!;
  assert.deepEqual(latte.yazilislar, ["LATTE", "Latte", "latte"], "verideki yazılışlar + küçük ve baş harfi büyük; tekil ve kod noktası sırasında");
  assert.equal(latte.okunus, "late");
  // Kararlı: ters sıra ve tekrarlar aynı çıktıyı ve özeti verir
  const ters = telaffuzMaddeleri([...adlar].reverse().concat(["latte", "LATTE"]));
  assert.deepEqual(ters, m);
  assert.equal(sozlukOzeti(plsUret(ters)), sozlukOzeti(plsUret(m)));
  // Bilinmeyen bir ad özeti değiştirmez (yükleme olmaz); bilinen bir sözcük değiştirir
  assert.equal(sozlukOzeti(plsUret(telaffuzMaddeleri([...adlar, "Yeni Şube", "Ev Yapımı Limonata"]))), sozlukOzeti(plsUret(m)));
  assert.notEqual(sozlukOzeti(plsUret(telaffuzMaddeleri([...adlar, "Mocha"]))), sozlukOzeti(plsUret(m)));
  assert.match(sozlukOzeti("x"), /^[0-9a-f]{64}$/);
  // Kurallar: her yazılış bir alias kuralı (büyük-küçük harfe duyarlı, sözcük sınırında)
  const k = aliasKurallari(m);
  assert.equal(k.length, m.reduce((n, x) => n + x.yazilislar.length, 0));
  assert.deepEqual(k.find((x) => x.stringToReplace === "LATTE"), { type: "alias", stringToReplace: "LATTE", alias: "late", caseSensitive: true, wordBoundaries: true });
});

test("telaffuz: bilinen okunuşlar listesi genel menü sözcükleri; okunuşu yazılışıyla aynı madde yok; işletme adı yok", () => {
  for (const [k, v] of Object.entries(BILINEN_OKUNUSLAR)) {
    assert.equal(k, k.toLowerCase(), k);
    assert.match(k, /^\p{L}+$/u, k);
    assert.notEqual(v, k, `${k}: okunuşu yazılışıyla aynıysa sözlükte boşuna madde olur`);
    assert.ok(v.trim().length > 0, k);
  }
  for (const f of ["src/server/asistan-ses/telaffuz.ts", "src/server/asistan-ses/telaffuz-sdk.ts", "src/server/asistan-ses/telaffuz-sunucu.ts", "src/lib/asistan-kvkk.ts"]) {
    assert.doesNotMatch(read(f), YASAK_ADLAR, f);
  }
  assert.doesNotMatch(SOZLUK_ADI, YASAK_ADLAR);
});

test("telaffuz: saklanan durum bozuksa null (ilk yükleme gibi)", () => {
  const iyi = { ozet: "a".repeat(64), sozlukId: "pd_1", surumId: "v_1", ajanKimligi: AJAN, adet: 4, yuklendi: "2026-12-03T05:00:00.000Z" };
  assert.deepEqual(telaffuzDurumuOf(iyi), iyi);
  assert.equal(telaffuzDurumuOf(null), null);
  assert.equal(telaffuzDurumuOf([]), null);
  assert.equal(telaffuzDurumuOf({ ...iyi, sozlukId: "" }), null);
  assert.equal(telaffuzDurumuOf({ ...iyi, ozet: 5 }), null);
  // Boş özet: ara durum (sözlük yüklendi, bağlama bitmedi); sözlüğün kimliği korunur
  assert.deepEqual(telaffuzDurumuOf({ ...iyi, ozet: "" }), { ...iyi, ozet: "" });
  assert.equal(telaffuzDurumuOf({ ...iyi, adet: "x" })?.adet, 0);
});

// ---------------------------------------------------------------- Sabah işinin adımı (sahte istemci)

/** Bellekteki ElevenLabs: sözlükler, sürümler ve ajanların sözlük bağları; her çağrı sayılır */
class SahteTelaffuz implements TelaffuzIstemcisi {
  cagrilar: { yontem: string; hedef: string; govde?: unknown }[] = [];
  sozlukler = new Map<string, { surum: number; kurallar: AliasKurali[] | string }>();
  ajanlar = new Map<string, { pronunciationDictionaryId: string; versionId?: string }[]>([
    [AJAN, [{ pronunciationDictionaryId: "pd_baska", versionId: "v_baska" }]],
    [TELEFON_AJANI, [{ pronunciationDictionaryId: "pd_tel", versionId: "v_tel" }]],
  ]);
  hata: { yontem: string; e: unknown } | null = null;
  private n = 0;

  private kayit(yontem: string, hedef: string, govde?: unknown) {
    this.cagrilar.push({ yontem, hedef, govde });
    if (this.hata?.yontem === yontem) throw this.hata.e;
  }
  async sozlukOlustur(ad: string, pls: string) {
    this.kayit("sozlukOlustur", ad, pls);
    const id = `pd_${++this.n}`;
    this.sozlukler.set(id, { surum: 1, kurallar: pls });
    return { sozlukId: id, surumId: `${id}_v1` };
  }
  async kurallariYaz(sozlukId: string, kurallar: AliasKurali[]) {
    this.kayit("kurallariYaz", sozlukId, kurallar);
    const s = this.sozlukler.get(sozlukId);
    if (!s) return null;
    s.surum++;
    s.kurallar = kurallar;
    return { sozlukId, surumId: `${sozlukId}_v${s.surum}` };
  }
  async ajaninSozlukleri(agentId: string) {
    this.kayit("ajaninSozlukleri", agentId);
    const l = this.ajanlar.get(agentId);
    return l ? l.map((x) => ({ ...x })) : null;
  }
  async ajanaBagla(agentId: string, govde: Json) {
    this.kayit("ajanaBagla", agentId, govde);
    const l = (((govde.conversationConfig as Json).tts as Json).pronunciationDictionaryLocators ?? []) as { pronunciationDictionaryId: string; versionId?: string }[];
    this.ajanlar.set(agentId, l);
  }
}

const MENU = ["Doğu", "Iced Latte", "Cappuccino", "Sütlü Tatlılar", "Espresso Bazlı İçecekler"];

function deps(el: SahteTelaffuz, over: Partial<TelaffuzDeps> & { menu?: string[] } = {}) {
  const durum: { d: TelaffuzDurumu | null; yazma: number; kurulum: number } = { d: null, yazma: 0, kurulum: 0 };
  let menu = over.menu ?? MENU;
  const d: TelaffuzDeps = {
    acik: async () => true,
    agentId: AJAN,
    adlar: async () => menu,
    durumOku: async () => durum.d,
    durumYaz: async (x) => {
      durum.yazma++;
      durum.d = x;
    },
    istemci: () => {
      durum.kurulum++;
      return el;
    },
    now: () => new Date("2026-12-03T03:00:00Z"),
    ...over,
  };
  return { d, durum, menuyuDegistir: (m: string[]) => void (menu = m) };
}

test("telaffuz adımı: ilk yükleme .pls ile tek sözlük; yalnız panelin ajanına bağlanır, öteki bağ korunur; telefon ajanına hiç çağrı yok", async () => {
  const el = new SahteTelaffuz();
  const { d, durum } = deps(el);
  const r = await telaffuzEsitle(d);
  assert.deepEqual(r, { durum: "yuklendi", adet: 4, yeniSozluk: true });
  assert.deepEqual(
    el.cagrilar.map((c) => `${c.yontem} ${c.hedef}`),
    [`ajaninSozlukleri ${AJAN}`, `sozlukOlustur ${SOZLUK_ADI}`, `ajanaBagla ${AJAN}`],
    "önce ajan okunur (yoksa hiçbir şey yazılmaz)",
  );
  assert.match(el.cagrilar[1].govde as string, /<grapheme>Cappuccino<\/grapheme>\n {4}<grapheme>cappuccino<\/grapheme>\n {4}<alias>kapuçino<\/alias>/);
  assert.deepEqual(el.ajanlar.get(AJAN), [
    { pronunciationDictionaryId: "pd_baska", versionId: "v_baska" },
    { pronunciationDictionaryId: "pd_1", versionId: "pd_1_v1" },
  ]);
  assert.deepEqual(el.cagrilar[2].govde, { conversationConfig: { tts: { pronunciationDictionaryLocators: el.ajanlar.get(AJAN) } } }, "ajanın yalnız sözlük bağları yazılır");
  assert.deepEqual(el.ajanlar.get(TELEFON_AJANI), [{ pronunciationDictionaryId: "pd_tel", versionId: "v_tel" }]);
  assert.ok(!JSON.stringify(el.cagrilar).includes(TELEFON_AJANI));
  assert.equal(durum.yazma, 2, "ara durum (boş özet, bağlamadan önce) ve son durum");
  assert.match(durum.d!.ozet, /^[0-9a-f]{64}$/);
  assert.deepEqual({ ...durum.d!, ozet: "" }, { ozet: "", sozlukId: "pd_1", surumId: "pd_1_v1", ajanKimligi: AJAN, adet: 4, yuklendi: "2026-12-03T03:00:00.000Z" });
});

test("telaffuz adımı: adlar değişmeyince ElevenLabs'e HİÇ çağrı yok (istemci kurulmaz); değişince tek sürüm (kurallar) ve eski sürümün bağı yenisiyle değişir", async () => {
  const el = new SahteTelaffuz();
  const { d, durum, menuyuDegistir } = deps(el);
  await telaffuzEsitle(d);
  const ilk = el.cagrilar.length;
  const kurulum = durum.kurulum;
  // Aynı adlar (sırası farklı, bilinmeyen yeni bir ad eklenmiş): çağrı yok
  menuyuDegistir([...MENU].reverse().concat(["Yeni Şube"]));
  assert.deepEqual(await telaffuzEsitle(d), { durum: "ayni", adet: 4 });
  assert.equal(el.cagrilar.length, ilk);
  assert.equal(durum.kurulum, kurulum, "istemci kurulmaz");
  assert.equal(durum.yazma, 2);
  // Bilinen bir sözcük eklendi: aynı sözlüğe kuralların yeni sürümü (yeni sözlük yok), tek bağlama
  menuyuDegistir([...MENU, "Mocha Frappe"]);
  const r = await telaffuzEsitle(d);
  assert.deepEqual(r, { durum: "yuklendi", adet: 6, yeniSozluk: false });
  const yeni = el.cagrilar.slice(ilk);
  assert.deepEqual(yeni.map((c) => `${c.yontem} ${c.hedef}`), [`ajaninSozlukleri ${AJAN}`, "kurallariYaz pd_1", `ajanaBagla ${AJAN}`]);
  assert.deepEqual(el.ajanlar.get(AJAN), [
    { pronunciationDictionaryId: "pd_baska", versionId: "v_baska" },
    { pronunciationDictionaryId: "pd_1", versionId: "pd_1_v2" },
  ]);
  assert.equal(el.sozlukler.size, 1);
  assert.equal(durum.d!.surumId, "pd_1_v2");
  // ElevenLabs'te sözlük silinmişse (kurallar 404) yeni sözlük: yine tek sürüm, eski bağ kalkar
  el.sozlukler.clear();
  menuyuDegistir([...MENU, "Mocha Frappe", "Waffle"]);
  assert.deepEqual(await telaffuzEsitle(d), { durum: "yuklendi", adet: 7, yeniSozluk: true });
  assert.deepEqual(el.ajanlar.get(AJAN), [
    { pronunciationDictionaryId: "pd_baska", versionId: "v_baska" },
    { pronunciationDictionaryId: "pd_2", versionId: "pd_2_v1" },
  ]);
  assert.ok(!JSON.stringify(el.cagrilar).includes(TELEFON_AJANI));
  assert.deepEqual(el.ajanlar.get(TELEFON_AJANI), [{ pronunciationDictionaryId: "pd_tel", versionId: "v_tel" }]);
});

test("telaffuz adımı: kapalıyken, ajan kimliği yokken ya da bilinen ad yokken atlanır; telefon ajanının kimliğinde hiç çağrı yok", async () => {
  for (const over of [{ acik: async () => false }, { agentId: undefined }, { agentId: "  " }]) {
    const el = new SahteTelaffuz();
    const { d, durum } = deps(el, over);
    assert.deepEqual(await telaffuzEsitle(d), { durum: "kapali" });
    assert.equal(el.cagrilar.length, 0);
    assert.equal(durum.kurulum, 0);
  }
  // Ajan kimliği yokken açık mı diye bile bakılmaz
  let soruldu = 0;
  await telaffuzEsitle(deps(new SahteTelaffuz(), { agentId: undefined, acik: async () => (soruldu++, true) }).d);
  assert.equal(soruldu, 0);
  // Kimlik yanlışlıkla telefon ajanı: hiçbir çağrı, istemci kurulmaz, adlar okunmaz
  const el = new SahteTelaffuz();
  let okundu = 0;
  const t = deps(el, { agentId: TELEFON_AJANI, adlar: async () => (okundu++, MENU) });
  const r = await telaffuzEsitle(t.d);
  assert.equal(r.durum, "hata");
  assert.equal(el.cagrilar.length, 0);
  assert.equal(t.durum.kurulum, 0);
  assert.equal(okundu, 0);
  // Bilinen ad yok: çağrı yok
  const e2 = new SahteTelaffuz();
  const b = deps(e2, { menu: ["Doğu", "Sütlü Tatlılar"] });
  assert.deepEqual(await telaffuzEsitle(b.d), { durum: "bos" });
  assert.equal(e2.cagrilar.length, 0);
  assert.equal(b.durum.kurulum, 0);
});

test("telaffuz adımı: hata fırlatmaz, 'hata' döner (durum kodu ve kısa ileti; anahtar yok); ertesi gün yeniden denenir, ikinci sözlük ve biriken bağ yok", async () => {
  const hata = Object.assign(new Error(`Status code: 400 ${API_ANAHTARI}`), { statusCode: 400, body: { detail: { status: "invalid", message: "Dictionary rules are invalid" } } });
  for (const yontem of ["ajaninSozlukleri", "sozlukOlustur", "ajanaBagla"]) {
    const el = new SahteTelaffuz();
    el.hata = { yontem, e: hata };
    const { d, durum } = deps(el);
    const r = await telaffuzEsitle(d);
    assert.deepEqual(r, { durum: "hata", hata: "HTTP 400 Error: Dictionary rules are invalid" }, yontem);
    assert.ok(!JSON.stringify(r).includes(API_ANAHTARI));
    if (yontem === "ajanaBagla") {
      // Sözlük yüklendi, bağlama düştü: kimliği boş özetle saklandı (ertesi sabah "aynı" sayılmaz)
      assert.equal(durum.yazma, 1, yontem);
      assert.equal(durum.d!.ozet, "", yontem);
      assert.equal(durum.d!.sozlukId, "pd_1", yontem);
    } else {
      assert.equal(durum.yazma, 0, yontem);
      assert.equal(el.sozlukler.size, 0, `${yontem}: sözlük açılmadı`);
    }
    // Hata kalkınca ertesi çalıştırma yükler; ElevenLabs'te tek sözlük, ajanda bu sözlükten tek bağ
    el.hata = null;
    assert.equal((await telaffuzEsitle(d)).durum, "yuklendi", yontem);
    assert.equal(el.sozlukler.size, 1, `${yontem}: sözlük sayısı 1`);
    const bag = el.ajanlar.get(AJAN)!;
    assert.deepEqual(bag.map((x) => x.pronunciationDictionaryId), ["pd_baska", "pd_1"], yontem);
    assert.equal((await telaffuzEsitle(d)).durum, "ayni", yontem);
  }
  // Veritabanı okunamazsa da fırlatmaz
  const el = new SahteTelaffuz();
  const r = await telaffuzEsitle(deps(el, { adlar: async () => Promise.reject(new TypeError("bağlantı yok")) }).d);
  assert.deepEqual(r, { durum: "hata", hata: "TypeError" });
  const r2 = await telaffuzEsitle(deps(el, { acik: async () => Promise.reject(new Error("x")) }).d);
  assert.equal(r2.durum, "hata");
  // Panelin ajanı ElevenLabs'te yoksa
  const e3 = new SahteTelaffuz();
  e3.ajanlar.delete(AJAN);
  const r3 = await telaffuzEsitle(deps(e3).d);
  assert.equal(r3.durum, "hata");
  assert.match((r3 as { hata: string }).hata, /panelin ajanı bulunamadı/);
  // Ajan panelin değilse nedeni hatanın adı değil cümlesi söyler; ağ hatasının kendi iletisi (gizli taşıyabilir) yazılmaz
  const e4 = new SahteTelaffuz();
  e4.ajaninSozlukleri = async () => Promise.reject(new YabanciAjanHatasi());
  assert.deepEqual(await telaffuzEsitle(deps(e4).d), { durum: "hata", hata: "ELEVENLABS_PANEL_AGENT_ID panelin ajanı değil: sözlük yüklenmedi" });
});

test("telaffuz adımı: yarıda kalan yükleme birikmez (ajan yokken sözlük açılmaz; son durum yazılamazsa sonraki sabahlar aynı sözlüğe sürüm yükler)", async () => {
  // Ajan kimliği yanlış: beş sabah boyunca hiç sözlük açılmaz, yalnız ajan okunur
  const e1 = new SahteTelaffuz();
  e1.ajanlar.delete(AJAN);
  const t1 = deps(e1);
  for (let i = 0; i < 5; i++) assert.equal((await telaffuzEsitle(t1.d)).durum, "hata");
  assert.equal(e1.sozlukler.size, 0);
  assert.deepEqual([...new Set(e1.cagrilar.map((c) => c.yontem))], ["ajaninSozlukleri"]);
  assert.equal(t1.durum.yazma, 0);

  // Bağlama başarılı ama son durum yazılamıyor (adım kesildi, veritabanı hatası): ara durum sözlüğü tanıtır
  const e2 = new SahteTelaffuz();
  const t2 = deps(e2);
  const yazilan: TelaffuzDurumu[] = [];
  let durum: TelaffuzDurumu | null = null;
  t2.d.durumOku = async () => durum;
  t2.d.durumYaz = async (x) => {
    yazilan.push(x);
    if (x.ozet) throw new Error("veritabanı yok");
    durum = x;
  };
  for (let i = 0; i < 3; i++) assert.equal((await telaffuzEsitle(t2.d)).durum, "hata");
  assert.equal(e2.sozlukler.size, 1, "tek sözlük");
  assert.deepEqual(e2.ajanlar.get(AJAN), [
    { pronunciationDictionaryId: "pd_baska", versionId: "v_baska" },
    { pronunciationDictionaryId: "pd_1", versionId: "pd_1_v3" },
  ], "bu sözlükten tek bağ (en yeni sürüm)");
  assert.deepEqual(e2.cagrilar.filter((c) => c.yontem === "sozlukOlustur").length, 1);
  assert.ok(yazilan.filter((x) => x.ozet === "").length === 3);
  // Durum yeniden yazılabilince adım biter, ertesi sabah çağrı yok
  t2.d.durumYaz = async (x) => void (durum = x);
  assert.equal((await telaffuzEsitle(t2.d)).durum, "yuklendi");
  const n = e2.cagrilar.length;
  assert.deepEqual(await telaffuzEsitle(t2.d), { durum: "ayni", adet: 4 });
  assert.equal(e2.cagrilar.length, n);
  assert.equal(e2.sozlukler.size, 1);
  assert.ok(!JSON.stringify(e2.cagrilar).includes(TELEFON_AJANI));
});

test("sabah işi: telaffuz adımı süre sınırlı, hatası yakalanır (işin geri kalanı sürer); adlar panelin verisinden; ajan kimliği ortamdan", () => {
  const cron = read("src/app/api/cron/gunluk/route.ts");
  assert.match(cron, /import \{ asistanTelaffuzGuncelle \} from "@\/server\/asistan-ses\/telaffuz-sunucu";/);
  const gorev = cron.slice(cron.indexOf("const telaffuzTask"), cron.indexOf("const telaffuzTask") + 700);
  assert.match(gorev, /capped<string>\(/);
  assert.match(gorev, /\.catch\(\(e: Error\) => \{/);
  assert.match(gorev, /return `hata: \$\{r\.hata\}`;/, "işin yanıtı nedeni de taşır");
  // 20 sn kuyruğun 55 sn sınırından ölçülür (tailStepDeadline adımı 8 sn'ye keserdi)
  assert.match(gorev, /Math\.min\(20_000, jobStart \+ JOB_TAIL_DEADLINE_MS - Date\.now\(\)\)/);
  assert.doesNotMatch(gorev, /tailStepDeadline/);
  assert.match(cron, /telaffuzTask\(\),\n\s*asistanTask\(\),/);
  assert.match(cron, /hatalar, anahtar, asistan, telaffuz, mutabakat/);
  const sunucu = read("src/server/asistan-ses/telaffuz-sunucu.ts");
  assert.match(sunucu, /^import "server-only";/);
  assert.match(sunucu, /agentId: process\.env\.ELEVENLABS_PANEL_AGENT_ID,/);
  assert.match(sunucu, /asistanSesAyariOku\(process\.env, loadAsistanSesAyari\)/);
  for (const t of ["branches", "categories", "products", "ingredients"]) assert.match(sunucu, new RegExp(`s\\.${t}\\.name`), t);
  assert.match(sunucu, /TELAFFUZ_DURUM_ANAHTARI/);
  assert.doesNotMatch(sunucu, /console\./, "anahtar ya da yanıt günlüğe yazılmaz");
  // Yazmalar yalnız kurulumun tek kapısından (telefon ajanı korunur)
  const saf = read("src/server/asistan-ses/telaffuz.ts");
  const yazmalar = [...saf.matchAll(/istemci\.(sozlukOlustur|kurallariYaz|ajanaBagla)\(/g)];
  assert.equal(yazmalar.length, 3);
  for (const m of yazmalar) assert.match(saf.slice(Math.max(0, m.index! - 6), m.index!), /\(\) => $/, `${m[1]} kapının dışında`);
});

// ---------------------------------------------------------------- SDK katmanı (gerçek SDK, sahte fetch)

test("telaffuz SDK katmanı (gerçek SDK, sahte fetch): yollar ve alan adları; 404 null; ajana yalnız sözlük bağları", async () => {
  const istekler: { yontem: string; yol: string; govde: unknown }[] = [];
  const yanit = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const sahteFetch = (async (girdi: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof girdi === "string" ? girdi : girdi instanceof URL ? girdi.href : girdi.url);
    const yontem = (init?.method ?? "GET").toUpperCase();
    let govde: unknown = null;
    if (typeof init?.body === "string") govde = JSON.parse(init.body);
    else if (init?.body) {
      const metin = await new Response(init.body as BodyInit, { headers: init.headers }).text();
      govde = metin;
    }
    istekler.push({ yontem, yol: url.pathname, govde });
    const p = url.pathname;
    if (yontem === "POST" && p === "/v1/pronunciation-dictionaries/add-from-file")
      return yanit({ id: "pd_1", name: SOZLUK_ADI, created_by: "u", creation_time_unix: 1, version_id: "v_1", version_rules_num: 2 });
    if (yontem === "POST" && p === "/v1/pronunciation-dictionaries/pd_1/set-rules") return yanit({ id: "pd_1", version_id: "v_2", version_rules_num: 2 });
    if (yontem === "GET" && p === `/v1/convai/agents/${AJAN}`)
      return yanit({
        agent_id: AJAN,
        name: "Panel Asistanı",
        conversation_config: { tts: { model_id: "eleven_v4_turbo", pronunciation_dictionary_locators: [{ pronunciation_dictionary_id: "pd_baska", version_id: "v_b" }, { pronunciation_dictionary_id: "pd_1" }] } },
        metadata: { created_at_unix_secs: 1, updated_at_unix_secs: 2 },
        platform_settings: {},
        tags: [],
      });
    if (yontem === "PATCH" && p === `/v1/convai/agents/${AJAN}`) return yanit({ agent_id: AJAN, name: "Panel Asistanı", conversation_config: {}, metadata: { created_at_unix_secs: 1, updated_at_unix_secs: 3 }, platform_settings: {}, tags: [] });
    return yanit({ detail: { status: "not_found", message: "yok" } }, 404);
  }) as typeof fetch;
  const ist = telaffuzSdkIstemcisi(new ElevenLabsClient({ apiKey: API_ANAHTARI, fetch: sahteFetch, maxRetries: 0 }));

  const pls = plsUret(telaffuzMaddeleri(["Latte"]));
  assert.deepEqual(await ist.sozlukOlustur(SOZLUK_ADI, pls), { sozlukId: "pd_1", surumId: "v_1" });
  const olustur = istekler.at(-1)!;
  assert.equal(`${olustur.yontem} ${olustur.yol}`, "POST /v1/pronunciation-dictionaries/add-from-file");
  const cok = String(olustur.govde);
  assert.match(cok, /name="name"\r\n\r\nPanel asistanı telaffuz/);
  assert.match(cok, /name="file"; filename="panel-asistani\.pls"/);
  assert.ok(cok.includes("<alias>late</alias>"), ".pls dosyası gövdede");

  const kurallar = aliasKurallari(telaffuzMaddeleri(["Latte"]));
  assert.deepEqual(await ist.kurallariYaz("pd_1", kurallar), { sozlukId: "pd_1", surumId: "v_2" });
  const kural = istekler.at(-1)!;
  assert.equal(`${kural.yontem} ${kural.yol}`, "POST /v1/pronunciation-dictionaries/pd_1/set-rules");
  assert.deepEqual((kural.govde as Json).rules, [
    { type: "alias", string_to_replace: "Latte", alias: "late", case_sensitive: true, word_boundaries: true },
    { type: "alias", string_to_replace: "latte", alias: "late", case_sensitive: true, word_boundaries: true },
  ]);
  assert.equal(await ist.kurallariYaz("pd_silinmis", kurallar), null, "sözlük yoksa null (yeni sözlük açılır)");

  assert.deepEqual(await ist.ajaninSozlukleri(AJAN), [{ pronunciationDictionaryId: "pd_baska", versionId: "v_b" }, { pronunciationDictionaryId: "pd_1" }]);
  assert.equal(await ist.ajaninSozlukleri("agent_yok"), null);

  await ist.ajanaBagla(AJAN, { conversationConfig: { tts: { pronunciationDictionaryLocators: [{ pronunciationDictionaryId: "pd_1", versionId: "v_2" }] } } });
  const bag = istekler.at(-1)!;
  assert.equal(`${bag.yontem} ${bag.yol}`, `PATCH /v1/convai/agents/${AJAN}`);
  assert.deepEqual(bag.govde, { conversation_config: { tts: { pronunciation_dictionary_locators: [{ pronunciation_dictionary_id: "pd_1", version_id: "v_2" }] } } }, "yalnız sözlük bağları; ses modeli ve dil modeli gönderilmez");

  // Uçtan uca: ilk yükleme sonra aynı adlarla ikinci çalıştırmada hiç istek yok; telefon ajanına hiç istek yok
  istekler.length = 0;
  let durum: TelaffuzDurumu | null = null;
  const d: TelaffuzDeps = {
    acik: async () => true,
    agentId: AJAN,
    adlar: async () => ["Latte"],
    durumOku: async () => durum,
    durumYaz: async (x) => void (durum = x),
    istemci: () => ist,
    now: () => new Date("2026-12-03T03:00:00Z"),
  };
  assert.deepEqual(await telaffuzEsitle(d), { durum: "yuklendi", adet: 1, yeniSozluk: true });
  assert.deepEqual(
    istekler.map((i) => `${i.yontem} ${i.yol}`),
    [`GET /v1/convai/agents/${AJAN}`, "POST /v1/pronunciation-dictionaries/add-from-file", `PATCH /v1/convai/agents/${AJAN}`],
    "önce ajan okunur",
  );
  assert.deepEqual(istekler[2].govde, { conversation_config: { tts: { pronunciation_dictionary_locators: [{ pronunciation_dictionary_id: "pd_baska", version_id: "v_b" }, { pronunciation_dictionary_id: "pd_1", version_id: "v_1" }] } } });
  istekler.length = 0;
  assert.deepEqual(await telaffuzEsitle(d), { durum: "ayni", adet: 1 });
  assert.equal(istekler.length, 0, "adlar aynıyken hiç istek yok");
  assert.ok(!JSON.stringify(istekler).includes(TELEFON_AJANI));
});

// ---------------------------------------------------------------- Maliyet kırılımı

const satir = (gun: string, kisi: string | null, kanal: KirilimSatiri["kanal"], kredi: number, usd: number, usdsuz = 0, gorusme = 1): KirilimSatiri => ({ gun, kisi, kanal, gorusme, kredi, usd, usdsuz });

test("maliyet kırılımı: gün (en yeni önce), kişi (çoktan aza), kanal (sesli, yazılı, bilinmiyor); kartın USD kuralı", () => {
  const satirlar = [
    satir("2026-12-01", "Ayşe", "sesli", 2000, 0.5),
    satir("2026-12-02", "Ayşe", "yazili", 500, 0.1),
    satir("2026-12-02", "Ali", "sesli", 3000, 0.8),
    satir("2026-12-03", null, null, 100, 0.02),
    satir("2026-12-03", "  ", "yazili", 400, 0.05),
  ];
  const now = new Date("2026-12-03T09:00:00Z");
  const k = maliyetKirilimi(satirlar, 0.2, now);
  assert.deepEqual(k.gunler.map((g) => g.ad), ["2026-12-03", "2026-12-02", "2026-12-01"]);
  assert.deepEqual(k.kisiler.map((g) => [g.ad, g.kredi]), [["Ali", 3000], ["Ayşe", 2500], ["Bilinmiyor", 500]]);
  assert.deepEqual(k.kanallar.map((g) => [g.ad, g.gorusme, g.kredi]), [["sesli", 2, 5000], ["yazili", 2, 900], ["bilinmiyor", 1, 100]]);
  // Oran verilince USD = kredi / 1000 × oran (ElevenLabs'in bildirdiği değil)
  assert.ok(Math.abs(k.kisiler[0].usd! - 0.6) < 1e-9);
  // Oran yoksa ve hepsi bildirildiyse ElevenLabs'in USD'si
  const k2 = maliyetKirilimi(satirlar, null, now);
  assert.ok(Math.abs(k2.kanallar[0].usd! - 1.3) < 1e-9);
  assert.ok(Math.abs(k2.esik.usd - AYLIK_UYARI_USD) < 1e-9);
});

test("maliyet kırılımı: ay sonu tahmini ve 100 USD eşiği (uzak, yakın, aşıldı); İstanbul günü", () => {
  // 10 Aralık (İstanbul), 31 günlük ay
  const now = new Date("2026-12-10T12:00:00Z");
  const k = (usd: number) => maliyetKirilimi([satir("2026-12-05", "Ayşe", "yazili", 0, usd)], null, now);
  const uzak = k(30).esik;
  assert.equal(uzak.durum, "uzak");
  assert.ok(Math.abs(uzak.oran! - 0.3) < 1e-9);
  assert.ok(Math.abs(uzak.aySonu! - 93) < 1e-9, "30 / 10 gün × 31");
  assert.equal(k(40).esik.durum, "yakin", "ay sonu tahmini (124 $) eşiği geçiyor");
  assert.equal(k(AYLIK_UYARI_USD * ESIGE_YAKIN_ORAN).esik.durum, "yakin", "eşiğin %80'i");
  assert.equal(k(AYLIK_UYARI_USD).esik.durum, "asildi");
  assert.equal(k(150).esik.durum, "asildi");
  // İstanbul'da 1 Aralık (UTC'de 30 Kasım): geçen gün 1, ayın günü 31
  const ilkGun = maliyetKirilimi([satir("2026-12-01", "Ayşe", "sesli", 0, 2)], null, new Date("2026-11-30T22:30:00Z")).esik;
  assert.ok(Math.abs(ilkGun.aySonu! - 62) < 1e-9);
  assert.equal(ilkGun.durum, "uzak");
  // Şubat (28 gün)
  assert.ok(Math.abs(maliyetKirilimi([satir("2027-02-14", "A", "sesli", 0, 14)], null, new Date("2027-02-14T10:00:00Z")).esik.aySonu! - 28) < 1e-9);
  // Özel eşik
  assert.equal(maliyetKirilimi([satir("2026-12-05", "A", "sesli", 0, 30)], null, now, 20).esik.durum, "asildi");
});

test("maliyet kırılımı: USD bilinmiyorsa (oran yok, bildirilmeyen görüşme var) tahmin ve eşik durumu yok; boş ay", () => {
  const now = new Date("2026-12-10T12:00:00Z");
  const k = maliyetKirilimi([satir("2026-12-05", "Ayşe", "sesli", 1000, 0.3), satir("2026-12-06", "Ali", "yazili", 800, 0, 1)], null, now);
  assert.deepEqual(k.esik, { usd: AYLIK_UYARI_USD, oran: null, aySonu: null, durum: null });
  assert.equal(k.kisiler.find((x) => x.ad === "Ali")!.usd, null, "bildirilmeyen kişinin USD'si bilinmiyor");
  assert.ok(Math.abs(k.kisiler.find((x) => x.ad === "Ayşe")!.usd! - 0.3) < 1e-9, "hepsi bildirilen kişinin USD'si var");
  const bos = maliyetKirilimi([], null, now);
  assert.deepEqual(bos, { gunler: [], kisiler: [], kanallar: [], esik: { usd: AYLIK_UYARI_USD, oran: null, aySonu: null, durum: null } });
  // Oran varken boş ay: 0 $ ve uzak
  assert.equal(maliyetKirilimi([], 0.2, now).esik.durum, "uzak");
});

test("Ayarlar › Asistan kartı: kırılım (kanal, kişi, gün) ve eşiğe yakınlık görünür; kaynak yalnız görüşme kaydı (yeni dış çağrı yok); panelin biçimleri", () => {
  const kart = read("src/app/panel/ayarlar/asistan-card.tsx");
  assert.match(kart, /ayKirilimSatirlari\(getDb\(\), now\)/);
  assert.match(kart, /maliyetKirilimi\(satirlar, ayar\.binKrediUsd, now\)/);
  for (const b of ['baslik="Kanal"', 'baslik="Kişi"', 'baslik="Gün"', "Bu ayın ayrıntısı: gün, kişi ve kanal", 'role="progressbar"', "eşiğine yaklaşıyor", "bu hızla ay sonunda"]) assert.ok(kart.includes(b), b);
  assert.match(kart, /import \{ ortakBicim \} from "@\/lib\/dil\/ortak-bicim";/, "panelin biçimleri, okuyanın dilinde");
  assert.match(kart, /usdText/);
  assert.doesNotMatch(kart, /@elevenlabs|elevenlabs-istemci|telaffuz|fetch\(/, "kart ElevenLabs'e sormaz");
  const kayit = read("src/server/asistan-ses/kayit.ts");
  assert.match(kayit, /export async function ayKirilimSatirlari\(db: DB, now: Date\)/);
  assert.match(kayit, /\.groupBy\(gun, g\.userName, g\.kanal\)/);
  assert.match(kayit, /at time zone 'Europe\/Istanbul'/);
});

// ---------------------------------------------------------------- Saklama ve aydınlatma metni

test("saklama: sınır tam 90 × 24 saat önce; temizlik bu sınırı kullanır ve sabah işinde", () => {
  assert.equal(SAKLAMA_GUN, 90);
  const now = new Date("2026-12-03T05:00:00Z");
  assert.equal(saklamaSiniri(now).toISOString(), "2026-09-04T05:00:00.000Z");
  assert.equal(now.getTime() - saklamaSiniri(now).getTime(), 90 * 24 * 60 * 60 * 1000);
  const kayit = read("src/server/asistan-ses/kayit.ts");
  assert.match(kayit, /const sinir = saklamaSiniri\(now\);/);
  assert.match(kayit, /lt\(s\.asistanGorusmeleri\.createdAt, sinir\)/);
  assert.match(kayit, /lt\(s\.asistanOturumlari\.createdAt, sinir\)/);
  assert.match(read("src/app/api/cron/gunluk/route.ts"), /asistanKayitlariniTemizle\(getDb\(\), new Date\(\)\)/);
});

test("aydınlatma metni: tek kaynak; Ayarlar › Asistan'da ve asistan sekmesinde (katlanır); sade Türkçe; işletmeye özel ad ve eski panel adı yok", () => {
  const metin = [ASISTAN_KVKK_BASLIGI, ...ASISTAN_KVKK_METNI].join("\n");
  assert.doesNotMatch(metin, YASAK_ADLAR);
  assert.match(metin, /panelde 90 gün saklanır/);
  assert.match(metin, /Ses hizmetinde.*güncellendikten sonraki.*90 gün sonra silinir; öncekiler orada kalır/);
  assert.match(metin, /ses kaydı saklanmaz/);
  assert.match(metin, /üçüncü taraf ses hizmetine \(ElevenLabs\)/);
  assert.match(metin, /maaş/);
  // Paylaşılan veri olduğundan az gösterilmez: "ödemeler" toptan verilmez denmez (hatırlatıcılar ve faturalar tutarıyla gider)
  assert.doesNotMatch(metin, /ödemeler(?![a-zçğıöşü])/i);
  assert.match(metin, /Kira ve fatura hatırlatıcıları/);
  assert.match(metin, /tedarikçi faturaları/);
  // Sesle iş: söylenen tutar ve ad ses hizmetine gider, sesle sorulan iş yazılı asistana da gidebilir; "hiç verilmez" denmez
  assert.match(metin, /Sesle ödeme ya da kasadan çıkan para yazdırırsanız söylediğiniz ad ve tutar da ses hizmetine gider/);
  assert.match(metin, /yazılı asistanına da \(Anthropic\) gider/);
  assert.doesNotMatch(metin, /asistana hiç verilmez/);
  assert.match(sesMetin.en.kvkk.maddeler.join("\n"), /written assistant \(Anthropic\)/);
  assert.ok(Object.isFrozen(ASISTAN_KVKK_METNI));
  const kaynak = read("src/lib/asistan-kvkk.ts");
  assert.deepEqual([...kaynak.matchAll(/^import .* from "([^"]+)";$/gm)].map((m) => m[1]), ["@/lib/asistan-ses/ses-metin", "@/lib/dil"], "istemci güvenli: yalnız metin kataloğu ve dilin türü");
  assert.deepEqual([sesMetin.tr.kvkk.baslik, ...sesMetin.tr.kvkk.maddeler], [ASISTAN_KVKK_BASLIGI, ...ASISTAN_KVKK_METNI]);
  assert.equal(sesMetin.en.kvkk.maddeler.length, ASISTAN_KVKK_METNI.length, "İngilizcesi aynı maddelerle");
  // Ayarlar'ın kartı ve sekme aynı kaynaktan çizer (sekme kişinin dilinde)
  const kart = read("src/app/panel/ayarlar/asistan-card.tsx");
  const sekme = read("src/components/panel/assistant/sesli-asistan.tsx");
  assert.match(kart, /import \{ asistanKvkk \} from "@\/lib\/asistan-kvkk";/);
  assert.match(kart, /const kvkk = asistanKvkk\(\);/, "okuyanın dilinde (turkceKaynak dili düşürür)");
  assert.match(kart, /\{kvkk\.baslik\}/);
  assert.match(kart, /kvkk\.maddeler\.map\(/);
  assert.deepEqual([asistanKvkk("tr").baslik, ...asistanKvkk("tr").maddeler], [ASISTAN_KVKK_BASLIGI, ...ASISTAN_KVKK_METNI]);
  assert.match(sekme, /Asistan ve kişisel veriler/);
  assert.match(sekme, /m\.kvkk\.maddeler\.map\(/);
  assert.match(sekme, /<details[^>]*data-kvkk="asistan"/, "sekmede katlanır not");
  assert.doesNotMatch(sekme, /localStorage|sessionStorage/, "tarayıcı deposu yok");
  // Metin kopyalanmaz: başka kaynak dosyada aynı cümle yok
  for (const f of ["src/app/panel/ayarlar/asistan-card.tsx", "src/components/panel/assistant/sesli-asistan.tsx", "src/components/panel/assistant/panel-assistant.tsx"]) {
    assert.doesNotMatch(read(f), /ses kaydı saklanmaz|90 gün saklanır/, f);
  }
});
