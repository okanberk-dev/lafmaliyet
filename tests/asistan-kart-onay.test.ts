// Onay kartının ekrandaki akışı (docs/ASISTAN-ISLEMLER.md § 1.3a; src/components/panel/assistant/kart-onay.ts): kendiliğinden uygulanan
// kart, Onayla ve Kesin yap, yanıtı gelmeyen çağrı. Sunucu eylemleri sahtedir; aşamaların kendisi tests/asistan-iki-onay-db.test.ts'te.

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";

import { BRANCH_LEAVE } from "../src/components/ui/leave-guard";
import { kartMetin } from "../src/lib/assistant/kart-metin";
import { OP_IKINCI_EN_COK_MS, OP_KESIN_BEKLE_MS, type OpCard, type OpCardState, type OpOutcome } from "../src/lib/assistant/ops";
import { sonucMetin } from "../src/lib/assistant/sonuc-metin";
import { zamanla } from "./helpers/canli-sahnesi";
import { sahne, sahteOrtam, turAdi, yazi } from "./helpers/kanca-sahnesi";

const m = kartMetin.tr.kart;
const require = createRequire(import.meta.url);

type Cagri = [string, ...unknown[]];
const cagrilar: Cagri[] = [];
let yanit: (ad: string) => Promise<OpOutcome>;
const eylem = (ad: string) => async (...a: unknown[]) => {
  cagrilar.push([ad, ...a]);
  return yanit(ad);
};
for (const [ad, exports] of [
  ["server-only", {}],
  ["../src/server/actions/assistant-ops", { confirmAssistantOp: eylem("onay"), cancelAssistantOp: eylem("vazgec"), undoAssistantOp: eylem("geriAl"), readAssistantOp: eylem("oku") }],
] as const) {
  const p = require.resolve(ad);
  require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
}
const { OpCardView } = require("../src/components/panel/assistant/op-card") as typeof import("../src/components/panel/assistant/op-card");
const { kendiligindenUygula, YANIT_EN_COK_MS } = require("../src/components/panel/assistant/kart-onay") as typeof import("../src/components/panel/assistant/kart-onay");

let sira = 0;
const kart = (over: Partial<OpCard> = {}): OpCard => ({
  id: `00000000-0000-4000-8000-${String(++sira).padStart(12, "0")}`,
  tool: "hatirlatici_ekle",
  title: "Hatırlatıcı ekle: Deneme",
  subject: "Deneme",
  branch: "Marina",
  day: "",
  lines: [],
  effects: [],
  undo: "Sonuç kartındaki Geri al",
  undoable: true,
  warnings: [],
  note: null,
  expiresAt: new Date(Date.now() + 600_000).toISOString(),
  ...over,
});
const son = () => new Date(Date.now() + 3_600_000).toISOString();
const yapildi = (): OpOutcome => ({ status: "done", message: "Hatırlatıcı eklendi.", undoUntil: son() });
const ret = (over: Partial<OpOutcome> = {}): OpOutcome => ({ status: "refused", message: "Olmadı.", undoUntil: null, ...over });

describe("onay kartının ekranı", () => {
  let zaman: ReturnType<typeof zamanla>;
  let ortam: ReturnType<typeof sahteOrtam>;
  const gercek = { setTimeout, clearTimeout, setInterval, clearInterval };
  before(() => {
    zaman = zamanla();
    ortam = sahteOrtam({ window: { ...zaman.alanlar }, document: { documentElement: { lang: "tr" } } });
    Object.assign(globalThis, zaman.alanlar);
  });
  after(() => {
    Object.assign(globalThis, gercek);
    ortam.kaldir();
  });
  beforeEach(() => {
    cagrilar.length = 0;
    zaman.liste.length = 0;
    yanit = async () => yapildi();
  });

  /** Sayfadaki form: kaydedilmemiş değişiklik varsa şube geçişini iptal eder (useLeaveGuard), yoksa geçirir */
  const formla = async (kirli: boolean, olay: () => Promise<void>) => {
    const adresler: string[] = [];
    const w = window as unknown as Record<string, unknown>;
    Object.assign(w, {
      location: { pathname: "/panel/stok-sayimi", search: "?ay=2026-12" },
      dispatchEvent: (e: CustomEvent<string>) => {
        assert.deepEqual([e.type, e.cancelable], [BRANCH_LEAVE, true]);
        adresler.push(e.detail);
        return !kirli;
      },
    });
    try {
      await olay();
    } finally {
      delete w.location;
      delete w.dispatchEvent;
    }
    return adresler;
  };

  /** Kart kendi durumunu tutan bir kapta: sohbetin patchCard'ı gibi */
  const ac = (state: OpCardState, sube?: string) => {
    const gecmis: OpCardState[] = [];
    const s = sahne(OpCardView, {
      state,
      sube,
      onChange: (x) => {
        gecmis.push(x);
        s.ciz({ state: x });
      },
    });
    const dugmeler = () => s.bul((e) => turAdi(e) === "button").map((e) => ({ ad: yazi(e).trim(), kapali: e.props.disabled === true, bas: e.props.onClick as () => void }));
    const bas = async (ad: string) => {
      const d = dugmeler().find((x) => x.ad.startsWith(ad));
      assert.ok(d, `${ad} düğmesi yok: ${dugmeler().map((x) => x.ad).join(", ")}`);
      assert.equal(d.kapali, false, `${ad} kapalı`);
      d.bas();
      for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r));
    };
    return { s, gecmis, dugmeler, bas, adlar: () => dugmeler().map((x) => x.ad), hal: () => gecmis.at(-1) };
  };
  const isle = (ms: number) => zaman.acik(ms).forEach((z) => zaman.isle(z));

  test("hemen kart: canlı akıştan bir kez, onaysız niyetle çağrılır; önce işleniyor, sonra yapıldı ve Geri al", async () => {
    const card = kart({ sinif: "hemen" });
    const gelen: OpCardState[] = [];
    const next = await kendiligindenUygula(card, (x) => void gelen.push(x), "tr");
    assert.deepEqual(cagrilar, [["onay", card.id, [], { niyet: "kendiliginden", kanal: "ekran" }]]);
    assert.deepEqual(gelen.map((x) => x.status), ["running", "done"]);
    assert.equal(next?.status, "done");
    assert.equal(await kendiligindenUygula(card, () => assert.fail("ikinci kez uygulandı"), "tr"), null);
    assert.equal(cagrilar.length, 1);

    const g = ac(gelen[0]);
    assert.deepEqual(g.adlar(), [], "kendiliğinden uygulanırken düğme yok");
    assert.match(yazi(g.s.agac), /Söylediğiniz gibi yapılıyor/);
    g.s.ciz({ state: gelen[1] });
    assert.match(g.adlar().join(), /^Geri al \(son: \d\d:\d\d\)$/);
    g.s.kaldir();
  });

  test("hemen olmayan, sınıfı yazmayan ve süresi dolmuş kart kendiliğinden çağrılmaz; çizim hiçbir kartı uygulamaz", async () => {
    for (const card of [kart({ sinif: "birKez", neden: "ad" }), kart({ sinif: "ikiKez" }), kart(), kart({ sinif: "hemen", expiresAt: new Date(Date.now() - 1).toISOString() })]) {
      assert.equal(await kendiligindenUygula(card, () => assert.fail("durum değişti"), "tr"), null);
    }
    // Geçmişten, öneriden ya da sekmeden gelen `hemen` kart yalnız çizilir
    const g = ac({ card: kart({ sinif: "hemen" }), status: "pending" });
    await g.s.bekle();
    assert.deepEqual(cagrilar, []);
    assert.deepEqual(g.adlar(), ["Vazgeç", "Onayla"]);
    g.s.kaldir();
  });

  test("şube görünümü kartı: kaydedilmemiş form önce sorulur; form geçişi durdurursa hiçbir şey çağrılmaz, kart bekler", async () => {
    const gorunum = { once: "tuzla", sonra: "marina" };
    const card = kart({ sinif: "hemen", tool: "sube_gorunumu", gorunum });
    const gelen: OpCardState[] = [];
    assert.deepEqual(await formla(true, async () => void (await kendiligindenUygula(card, (x) => void gelen.push(x), "tr"))), ["/panel/stok-sayimi?ay=2026-12&sube=marina"], "şube seçicisinin adresi");
    assert.deepEqual([cagrilar, gelen.map((x) => [x.status, x.message])], [[], [["pending", m.kaydedilmemis]]]);

    const g = ac(gelen[0]);
    assert.deepEqual(await formla(true, () => g.bas("Onayla")), ["/panel/stok-sayimi?ay=2026-12&sube=marina"]);
    assert.deepEqual([cagrilar, g.hal()?.status, g.hal()?.message], [[], "pending", m.kaydedilmemis]);
    assert.equal((await formla(false, () => g.bas("Onayla"))).length, 1);
    assert.deepEqual([cagrilar.length, g.hal()?.status], [1, "done"]);

    // Geri al da görünümü değiştirir: önceki şubeyle sorulur, form durdurursa kart yapılmış kalır
    assert.deepEqual(await formla(true, () => g.bas("Geri al")), ["/panel/stok-sayimi?ay=2026-12&sube=tuzla"]);
    assert.deepEqual([cagrilar.length, g.hal()?.status, g.hal()?.message], [1, "done", m.kaydedilmemis]);
    assert.deepEqual(g.adlar().filter((a) => a.startsWith("Geri al")).length, 1, "yeniden denenebilir");
    g.s.kaldir();

    // Görünüm değiştirmeyen kart ve Vazgeç formu hiç sormaz
    assert.deepEqual(await formla(true, async () => void (await kendiligindenUygula(kart({ sinif: "hemen" }), () => {}, "tr"))), []);
    const v = ac({ card: kart({ sinif: "birKez", tool: "sube_gorunumu", gorunum }), status: "pending" });
    yanit = async () => ({ status: "cancelled", message: "Vazgeçildi.", undoUntil: null });
    assert.deepEqual(await formla(true, () => v.bas("Vazgeç")), []);
    assert.equal(v.hal()?.status, "cancelled");
    v.s.kaldir();
  });

  test("şube görünümü kartı: form bırakılıp görünüm değişince kart formu söylemez, görünümün değiştiğini söyler", async () => {
    const gorunum = { once: "tuzla", sonra: "marina" };
    const card = kart({ sinif: "hemen", tool: "sube_gorunumu", gorunum });
    // "Kaydetmeden geç" görünümü kartın dışından değiştirir; sohbet yeniden çizilirken ileti hangi dilde kaldıysa öyledir
    for (const message of [m.kaydedilmemis, kartMetin.en.kart.kaydedilmemis]) {
      const g = ac({ card, status: "pending", message }, "tuzla");
      assert.ok(yazi(g.s.agac).includes(message));
      g.s.ciz({ sube: "marina" });
      assert.ok(yazi(g.s.agac).includes(m.gorunumDegisti) && !yazi(g.s.agac).includes(message), yazi(g.s.agac));
      g.s.kaldir();
    }
    // Geri al'ı form durdurdu, sonra form bırakıldı: panel önceki görünümde
    const u = ac({ card, status: "done", message: m.kaydedilmemis, undoUntil: son() }, "marina");
    const sonuc = () => u.s.bul((e) => turAdi(e) === "Notice").map((e) => e.props.text);
    assert.deepEqual(sonuc(), [m.kaydedilmemis]);
    u.s.ciz({ sube: "tuzla" });
    assert.deepEqual(sonuc(), [m.gorunumDegisti]);
    u.s.kaldir();
    // Başka iletiye dokunulmaz
    const b = ac({ card, status: "pending", message: m.yanitYok }, "marina");
    assert.ok(yazi(b.s.agac).includes(m.yanitYok));
    b.s.kaldir();
  });

  test("şube görünümü kartı: görünüm değişmeyecekse form sorulmaz", async () => {
    const gorunum = { once: "tuzla", sonra: "marina" };
    const card = kart({ sinif: "birKez", tool: "sube_gorunumu", gorunum });
    const sorulan = async (state: OpCardState, sube: string, ad: string) => {
      cagrilar.length = 0;
      const g = ac(state, sube);
      const adres = await formla(true, () => g.bas(ad));
      g.s.kaldir();
      return [adres.length, cagrilar.length];
    };
    const bekleyen: OpCardState = { card, status: "pending" };
    const yapilan: OpCardState = { card, status: "done", message: "Görünüm: Marina.", undoUntil: son() };
    assert.deepEqual(await sorulan(bekleyen, "marina", "Onayla"), [0, 1], "panel zaten hedefte");
    assert.deepEqual(await sorulan(bekleyen, "tuzla", "Onayla"), [1, 0]);
    // Başka görünümdeki form korunur: kartın hazırlandığı görünüm başka sekmede seçilmiş olabilir
    assert.deepEqual(await sorulan(bekleyen, "kadikoy", "Onayla"), [1, 0]);

    assert.deepEqual(await sorulan(yapilan, "tuzla", "Geri al"), [0, 1], "panel zaten önceki görünümde");
    assert.deepEqual(await sorulan(yapilan, "kadikoy", "Geri al"), [0, 1], "görünüm arada değişti: sunucu reddeder");
    assert.deepEqual(await sorulan(yapilan, "marina", "Geri al"), [1, 0]);
    // Doğrulama tutmadıysa sunucu, okuduğu görünümden geri alır: form sorulur
    assert.deepEqual(await sorulan({ ...yapilan, verify: "mismatch" }, "kadikoy", "Geri al"), [1, 0]);
  });

  test("hemen kart: sunucu sorulmalı derse kart Onayla'yla kalır; yanıt gelmezse belirsizdir ve yinelenmez", async () => {
    yanit = async () => ret({ sorulmali: true, message: sonucMetin.tr.onay.sorulmali });
    const gelen: OpCardState[] = [];
    await kendiligindenUygula(kart({ sinif: "hemen" }), (x) => void gelen.push(x), "tr");
    assert.deepEqual([gelen.at(-1)?.status, gelen.at(-1)?.message], ["pending", sonucMetin.tr.onay.sorulmali]);

    cagrilar.length = 0;
    yanit = async () => {
      throw new TypeError("Failed to fetch");
    };
    await kendiligindenUygula(kart({ sinif: "hemen" }), (x) => void gelen.push(x), "tr");
    assert.deepEqual([gelen.at(-1)?.status, gelen.at(-1)?.message], ["unknown", m.belirsizYanit]);
    const g = ac(gelen.at(-1)!);
    await g.s.bekle();
    assert.equal(cagrilar.filter((c) => c[0] === "onay").length, 1, "iş yinelenmez, yalnız okunur");
    // Denetleme de düşerse kart bunu söyler, belirsiz kalır ve yeniden denetlenebilir
    assert.ok(g.hal()?.message?.startsWith(m.denetlenemedi), g.hal()?.message);
    await g.bas(m.denetle);
    assert.equal(g.hal()?.status, "unknown");
    assert.ok(g.hal()?.message?.startsWith(m.denetlenemedi), g.hal()?.message);
    yanit = async () => ret({ message: "Bu kart zaten yapıldı.", current: { status: "done", undoUntil: son() } });
    await g.bas(m.denetle);
    assert.equal(g.hal()?.status, "done");
    assert.equal(cagrilar.filter((c) => c[0] === "onay").length, 1);
    g.s.kaldir();
  });

  test("iki kez sorulan kart: Onayla yazmaz, soru açılır; Kesin yap solda, 2 sn kapalı ve anahtarla gider", async () => {
    const card = kart({ tool: "hammadde_fiyati", sinif: "ikiKez" });
    const g = ac({ card, status: "pending" });
    assert.match(yazi(g.s.agac), /iki kez sorulur/);
    yanit = async () => ret({ ikinci: { anahtar: "k1", soru: "Süt 40 ₺ olsun. Kesin yapılsın mı?" } });
    await g.bas("Onayla");
    assert.deepEqual(cagrilar, [["onay", card.id, [], { niyet: "onay", kanal: "ekran" }]]);
    assert.ok(g.gecmis.every((x) => x.status === "pending"), "birinci onayda kart işleniyor görünmez");
    const soru = g.s.bul((e) => turAdi(e) === "Notice")[0];
    assert.equal(yazi(soru.props.title as Parameters<typeof yazi>[0]), "Süt 40 ₺ olsun. Kesin yapılsın mı?");
    assert.equal(soru.props.text, m.kesinDegismedi);
    assert.deepEqual(g.dugmeler().map((d) => [d.ad, d.kapali]), [["Kesin yap", true], ["Geri", false]]);
    isle(OP_KESIN_BEKLE_MS);
    assert.equal(g.dugmeler()[0].kapali, false);
    yanit = async () => yapildi();
    await g.bas("Kesin yap");
    assert.deepEqual(cagrilar[1], ["onay", card.id, [], { niyet: "onay", kanal: "ekran", anahtar: "k1" }]);
    assert.deepEqual(g.gecmis.slice(-2).map((x) => x.status), ["running", "done"]);
    g.s.kaldir();
  });

  test("ikinci soru: Geri, anahtarın tutmaması ve iki dakika ilk adıma döndürür; hiçbiri yazmaz", async () => {
    const g = ac({ card: kart({ sinif: "ikiKez" }), status: "pending" });
    yanit = async () => ret({ ikinci: { anahtar: "k1", soru: "Emin misiniz?" } });
    await g.bas("Onayla");
    await g.bas("Geri");
    assert.deepEqual(g.adlar(), ["Vazgeç", "Onayla"]);
    assert.equal(cagrilar.length, 1);

    await g.bas("Onayla");
    isle(OP_KESIN_BEKLE_MS);
    yanit = async () => ret({ bastan: true, message: sonucMetin.tr.onay.bastan });
    await g.bas("Kesin yap");
    assert.deepEqual(g.adlar(), ["Vazgeç", "Onayla"]);
    assert.equal(g.hal()?.message, sonucMetin.tr.onay.bastan);

    yanit = async () => ret({ ikinci: { anahtar: "k2", soru: "Emin misiniz?" } });
    await g.bas("Onayla");
    const kac = cagrilar.length;
    isle(OP_IKINCI_EN_COK_MS);
    assert.deepEqual(g.adlar(), ["Vazgeç", "Onayla"]);
    assert.deepEqual([g.hal()?.status, g.hal()?.message], ["pending", sonucMetin.tr.onay.bastan]);
    assert.equal(cagrilar.length, kac);
    g.s.kaldir();
  });

  test("kartın süresi ikinci soru açıkken dolarsa soru kapanır: Kesin yap kalmaz, hiçbir şey çağrılmaz", async (t) => {
    const card = kart({ sinif: "ikiKez", expiresAt: new Date(Date.now() + 60_000).toISOString() });
    const g = ac({ card, status: "pending" });
    yanit = async () => ret({ ikinci: { anahtar: "k1", soru: "Emin misiniz?" } });
    await g.bas("Onayla");
    isle(OP_KESIN_BEKLE_MS);
    assert.equal(g.dugmeler()[0].kapali, false);
    const kac = cagrilar.length;
    const an = Date.now() + 61_000;
    t.mock.method(Date, "now", () => an);
    // Süre dolduğu an yeniden bakılır: 15 saniyelik sayaç beklenmez
    zaman.acik().filter((z) => !z.tekrar && z.ms > 50_000 && z.ms <= 60_050).forEach((z) => zaman.isle(z));
    assert.deepEqual(g.adlar(), []);
    const sonuc = g.s.bul((e) => turAdi(e) === "Notice")[0];
    assert.deepEqual([sonuc.props.title, sonuc.props.text], [kartMetin.tr.durumBasi.expired, m.suresiDoldu]);
    assert.equal(cagrilar.length, kac);
    g.s.kaldir();
  });

  test("tutar alanında Enter, Kesin yap hazırsa ona basmaktır; 2 sn dolmadan ya da tutar tutmadan hiçbir şey çağrılmaz", async () => {
    const card = kart({ tool: "fatura_odendi", sinif: "ikiKez", confirmAmounts: [{ label: "Faturanın tutarı", amount: 1250 }] });
    const g = ac({ card, status: "pending" });
    yanit = async () => ret({ ikinci: { anahtar: "k1", soru: "Emin misiniz?" } });
    await g.bas("Onayla");
    const alan = () => g.s.bul((e) => typeof e.type === "function" && Array.isArray(e.props.values))[0];
    const enter = () => alan().props.onEnter as (() => void) | undefined;
    (alan().props.onChange as (x: string[]) => void)(["1.250"]);
    assert.equal(enter(), undefined, "2 sn dolmadı");
    isle(OP_KESIN_BEKLE_MS);
    (alan().props.onChange as (x: string[]) => void)(["1.300"]);
    assert.equal(enter(), undefined, "tutar farklı");
    (alan().props.onChange as (x: string[]) => void)(["1.250"]);
    assert.equal(cagrilar.length, 1);
    yanit = async () => yapildi();
    enter()!();
    for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r));
    assert.deepEqual(cagrilar.at(-1), ["onay", card.id, ["1.250"], { niyet: "onay", kanal: "ekran", anahtar: "k1" }]);
    assert.equal(g.hal()?.status, "done");
    g.s.kaldir();
  });

  test("sonuçlanan kartta ekran okuyucu önce durumu okur: başlık işi gelecek zamanda söyler", () => {
    const ad = (state: OpCardState) => {
      const g = ac(state);
      const [bolum] = g.s.bul((e) => turAdi(e) === "section");
      const [h3] = g.s.bul((e) => turAdi(e) === "h3");
      const r = [bolum.props["aria-label"], yazi(h3)];
      g.s.kaldir();
      return r;
    };
    const card = kart({ sinif: "hemen" });
    assert.deepEqual(ad({ card, status: "pending" }), [m.ad(card.title), card.title]);
    const yapilan = ad({ card, status: "done", undoUntil: son() });
    assert.deepEqual(yapilan, [`${kartMetin.tr.durumBasi.done}. ${m.ad(card.title)}`, `${kartMetin.tr.durumBasi.done}. ${card.title}`]);
  });

  test("yanıtı gelmeyen çağrı: birinci onayda kart beklemede kalır, Kesin yap'ta belirsiz olur", async () => {
    const g = ac({ card: kart({ sinif: "ikiKez" }), status: "pending" });
    const kes = async () => {
      throw new TypeError("Failed to fetch");
    };
    yanit = kes;
    await g.bas("Onayla");
    assert.deepEqual([g.hal()?.status, g.hal()?.message], ["pending", m.yanitYok]);
    yanit = async () => ret({ ikinci: { anahtar: "k1", soru: "Emin misiniz?" } });
    await g.bas("Onayla");
    isle(OP_KESIN_BEKLE_MS);
    yanit = kes;
    await g.bas("Kesin yap");
    assert.deepEqual([g.hal()?.status, g.hal()?.message], ["unknown", m.belirsizYanit]);
    assert.deepEqual(g.adlar(), [m.denetle], "yeniden Kesin yap yok");
    g.s.kaldir();
  });

  test("yanıtı hiç gelmeyen çağrı süresi dolunca bırakılır: yazan çağrının sonucu belirsizdir, 'yapılmadı' denmez; geç yanıt kartı değiştirmez", async () => {
    let gec: (o: OpOutcome) => void = () => {};
    const asili = () => new Promise<OpOutcome>((f) => void (gec = f));
    const dolsun = async () => {
      isle(YANIT_EN_COK_MS);
      for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r));
    };

    yanit = asili;
    const gelen: OpCardState[] = [];
    const hemen = kendiligindenUygula(kart({ sinif: "hemen" }), (x) => void gelen.push(x), "tr");
    await dolsun();
    await hemen;
    assert.deepEqual([gelen.at(-1)?.status, gelen.at(-1)?.message, gelen.at(-1)?.recheck], ["unknown", m.belirsizYanit, true]);

    const g = ac({ card: kart({ sinif: "ikiKez" }), status: "pending" });
    await g.bas("Onayla");
    await dolsun();
    assert.deepEqual([g.hal()?.status, g.hal()?.message], ["pending", m.yanitYok], "birinci onay yazmaz");
    yanit = async () => ret({ ikinci: { anahtar: "k1", soru: "Emin misiniz?" } });
    await g.bas("Onayla");
    isle(OP_KESIN_BEKLE_MS);
    yanit = asili;
    await g.bas("Kesin yap");
    assert.equal(g.hal()?.status, "running");
    await dolsun();
    assert.deepEqual([g.hal()?.status, g.hal()?.message], ["unknown", m.belirsizYanit]);
    gec(yapildi());
    await dolsun();
    assert.equal(g.hal()?.status, "unknown");
    yanit = async () => ret({ message: "Bu kart zaten yapıldı.", current: { status: "done", undoUntil: son() } });
    await g.bas(m.denetle);
    assert.equal(g.hal()?.status, "done");

    yanit = asili;
    await g.bas("Geri al");
    await dolsun();
    assert.deepEqual([g.hal()?.status, g.hal()?.message, g.hal()?.recheck], ["done", m.yanitYok, true], "geri alınmış da olabilir");
    yanit = async () => ({ status: "undone", message: "Geri alındı.", undoUntil: null });
    await g.bas("Geri al");
    assert.deepEqual([g.hal()?.status, g.hal()?.recheck], ["undone", undefined]);
    assert.equal(zaman.acik(YANIT_EN_COK_MS).length, 0, "süre sayacı kapanır");
    g.s.kaldir();
  });

  test("sonucu denetle: iş sunucuda sürüyorsa ya da denetleme asılı kalırsa düğme kalır, yeniden denetlenebilir", async () => {
    const belirsiz = async () => {
      yanit = async () => {
        throw new TypeError("Failed to fetch");
      };
      const g = ac({ card: kart({ sinif: "birKez" }), status: "pending" });
      await g.bas("Onayla");
      assert.deepEqual([g.hal()?.status, g.adlar()], ["unknown", [m.denetle]]);
      return g;
    };
    const suruyor = async () => ret({ message: "Bu kartın durumu: Yapılıyor", current: { status: "running", undoUntil: null } });
    const bitti = async () => ret({ message: "Bu kart zaten yapıldı.", current: { status: "done", undoUntil: son() } });

    const g = await belirsiz();
    yanit = suruyor;
    await g.bas(m.denetle);
    assert.deepEqual([g.hal()?.status, g.hal()?.message, g.adlar()], ["unknown", "Bu kartın durumu: Yapılıyor", [m.denetle]]);
    yanit = bitti;
    await g.bas(m.denetle);
    assert.deepEqual([g.hal()?.status, g.hal()?.recheck], ["done", undefined]);
    g.s.kaldir();

    const a = await belirsiz();
    yanit = () => new Promise<OpOutcome>(() => {});
    await a.bas(m.denetle);
    assert.deepEqual(a.adlar(), [m.denetleniyor]);
    isle(YANIT_EN_COK_MS);
    for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r));
    assert.equal(a.hal()?.status, "unknown");
    assert.ok(a.hal()?.message?.startsWith(m.denetlenemedi), a.hal()?.message);
    yanit = bitti;
    await a.bas(m.denetle);
    assert.equal(a.hal()?.status, "done");
    a.s.kaldir();
    assert.equal(cagrilar.filter((c) => c[0] === "onay").length, 2, "iş yinelenmez");

    // Sayfa yenilenince kendiliğinden okunan kart da aynı
    yanit = suruyor;
    const once = cagrilar.length;
    const y = ac({ card: kart({ sinif: "birKez" }), status: "unknown", message: m.belirsizYanit, recheck: true });
    for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r));
    await y.s.bekle();
    assert.equal(cagrilar.length - once, 1, "açılışta bir kez okunur, yoklanmaz");
    assert.deepEqual([y.hal()?.status, y.adlar()], ["unknown", [m.denetle]]);
    y.s.kaldir();
  });

  test("yüksek riskli kart: tutar ikinci soruda yazılır, tutmadan Kesin yap açılmaz; ret gelirse soru ve yazılan kalır", async () => {
    const card = kart({ tool: "fatura_odendi", sinif: "ikiKez", confirmAmounts: [{ label: "Faturanın tutarı", amount: 1250 }] });
    const g = ac({ card, status: "pending" });
    const alan = () => g.s.bul((e) => typeof e.type === "function" && Array.isArray(e.props.values))[0];
    assert.equal(alan(), undefined, "ilk adımda tutar istenmez");
    yanit = async () => ret({ ikinci: { anahtar: "k1", soru: "Emin misiniz?" } });
    await g.bas("Onayla");
    isle(OP_KESIN_BEKLE_MS);
    const yaz = (v: string) => (alan().props.onChange as (x: string[]) => void)([v]);
    assert.equal(g.dugmeler()[0].kapali, true, "tutar boş");
    yaz("1.300");
    assert.equal(g.dugmeler()[0].kapali, true, "tutar farklı");
    yaz("1.250");
    assert.equal(g.dugmeler()[0].kapali, false);
    yanit = async () => ret({ message: sonucMetin.tr.onay.erken });
    await g.bas("Kesin yap");
    assert.deepEqual(cagrilar.at(-1), ["onay", card.id, ["1.250"], { niyet: "onay", kanal: "ekran", anahtar: "k1" }]);
    assert.equal(g.hal()?.message, sonucMetin.tr.onay.erken);
    assert.deepEqual(alan().props.values, ["1.250"]);
    g.s.kaldir();
  });
});
