// Sesli asistanın iş bağı ekranda (src/components/panel/assistant/sesli-is.ts): iş oturumu, gerçek kart kancası (kart-onay.ts, op-card.tsx)
// ve panelin uçları birlikte. Sunucu eylemleri, ağ ve saat sahtedir.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { after, afterEach, before, beforeEach, describe, mock, test } from "node:test";
import { createElement } from "react";

import { kartaSabit, tekAcilis } from "../src/lib/asistan-ses/ekran";
import { ISLEM_UCU } from "../src/lib/asistan-ses/is-istemci";
import type { OturumOzeti } from "../src/lib/asistan-ses/istemci";
import { KART_DURUMU_ARACI } from "../src/lib/asistan-ses/op-araclari";
import { soyleMetin } from "../src/lib/asistan-ses/soyle-metin";
import type { OpCard, OpCardState, OpOutcome } from "../src/lib/assistant/ops";
import type { Question } from "../src/lib/assistant/question";
import { sahne, sahteOrtam, turAdi, yazi } from "./helpers/kanca-sahnesi";
import { sesKarti } from "./helpers/sahte-ses";

const require = createRequire(import.meta.url);
const cagrilar: unknown[][] = [];
let yanit: () => OpOutcome;
const eylem = (ad: string) => async (...a: unknown[]) => {
  cagrilar.push([ad, ...a]);
  return yanit();
};
for (const [ad, exports] of [
  ["server-only", {}],
  ["../src/server/actions/assistant-ops", { confirmAssistantOp: eylem("onay"), cancelAssistantOp: eylem("vazgec"), undoAssistantOp: eylem("geriAl"), readAssistantOp: eylem("oku") }],
] as const) {
  const p = require.resolve(ad);
  require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
}
const { useSesliIs } = require("../src/components/panel/assistant/sesli-is") as typeof import("../src/components/panel/assistant/sesli-is");
const { OpCardView } = require("../src/components/panel/assistant/op-card") as typeof import("../src/components/panel/assistant/op-card");
type SesliIs = ReturnType<typeof useSesliIs>;

const OZET: OturumOzeti = { kanal: "sesli", enCokSureSn: 600, oturumKimligi: "o".repeat(24), sube: { id: "marina", ad: "Marina" }, tavan: false };
const BASI = Date.UTC(2027, 0, 1, 10);
const yapildi = (): OpOutcome => ({ status: "done", message: "Yapıldı.", undoUntil: new Date(Date.now() + 3_600_000).toISOString() });
const kart = (tool: string, over: Partial<OpCard> = {}) => sesKarti(tool, { expiresAt: new Date(Date.now() + 600_000).toISOString(), ...over });

describe("sesle iş ekranda", () => {
  let ortam: ReturnType<typeof sahteOrtam>;
  let islem: (govde: Record<string, unknown>) => Response;
  const istekler: { url: string; govde: Record<string, unknown> }[] = [];
  before(() => {
    ortam = sahteOrtam({
      window: {
        setTimeout: (...a: Parameters<typeof setTimeout>) => setTimeout(...a),
        fetch: async (url: string, init: RequestInit) => {
          const govde = JSON.parse(String(init.body)) as Record<string, unknown>;
          istekler.push({ url, govde });
          return govde.is === "olcum" ? Response.json({ tamam: true }) : islem(govde);
        },
        location: { pathname: "/panel", search: "" },
      },
      document: { documentElement: { lang: "tr" } },
    });
  });
  after(() => ortam.kaldir());
  beforeEach(() => {
    mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: BASI });
    cagrilar.length = 0;
    istekler.length = 0;
    yanit = yapildi;
  });
  afterEach(() => mock.timers.reset());

  const bosalt = async () => {
    for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r));
  };
  const ilerlet = async (ms: number) => {
    for (let t = 0; t < ms; t += 50) {
      mock.timers.tick(50);
      await bosalt();
    }
  };

  /** Sekmenin iş kısmı: kartlar gerçek OpCardView ile çizilir */
  const kur = () => {
    let o!: ReturnType<SesliIs["ac"]>;
    const kartlar = new Map<string, ReturnType<typeof sahne<Parameters<typeof OpCardView>[0]>>>();
    const metinler: string[] = [];
    const sorular: Question[] = [];
    const ayrilan: string[] = [];
    let is!: SesliIs;
    const degisti = (next: OpCardState) => kartlar.get(next.card.id)?.ciz({ state: next });
    const Sekme = ({ branch }: { branch: string }) => {
      is = useSesliIs({
        branch,
        kartEkle: (state) => void kartlar.set(state.card.id, sahne(OpCardView, { state, onChange: degisti, kumanda: is.kumanda, ipucu: (ikinci) => (ikinci ? "ikinci" : "ilk") })),
        kartDegisti: degisti,
        metinEkle: (m) => void metinler.push(m),
        soruEkle: (q) => void sorular.push(q),
        subeAyrildi: (s) => void ayrilan.push(s),
      });
      return createElement("p", null, is.evre);
    };
    const s = sahne(Sekme, { branch: "marina" });
    o = is.ac(OZET, "marina");
    const soyle = async (metin: string) => {
      o.bas();
      await ilerlet(1_000);
      o.birak();
      await ilerlet(400);
      o.dokum(metin);
      await ilerlet(700);
    };
    const arac = async (ad: string, girdi: unknown = {}) => {
      let y: { durum: string; soyle: string } | null = null;
      void o.araclar[ad](girdi).then((x) => (y = JSON.parse(x)));
      await ilerlet(1_500);
      return y as { durum: string; soyle: string } | null;
    };
    /** Görüşme kapanıp yeniden başlar; kartlar ekranda kalır */
    const yenidenBaglan = async () => {
      is.kapat();
      await ilerlet(50);
      o = is.ac(OZET, "marina");
    };
    return { s, o, yenidenBaglan, soyle, arac, metinler, sorular, ayrilan, evre: () => yazi(s.agac), is: () => is, kart: (i = -1) => [...kartlar.values()].at(i)!, kaldir: () => (kartlar.forEach((k) => k.kaldir()), s.kaldir()) };
  };
  const dugme = (k: ReturnType<ReturnType<typeof kur>["kart"]>, ad: string) => k.bul((e) => turAdi(e) === "button").find((e) => yazi(e).trim().startsWith(ad));

  test("hemen iş: söz iş ucuna gider, kart bir kez ses iziyle uygulanır, sonuç kartın durumundan söylenir", async () => {
    const e = kur();
    islem = () => Response.json({ tur: "kart", kart: kart("urun_tukendi_yap") });
    await e.soyle("latte bitti");
    const y = await e.arac("urun_tukendi_yap", { urun: "Latte" });
    assert.equal(y?.durum, "yapildi");
    assert.equal(istekler[0].url, ISLEM_UCU);
    assert.deepEqual([istekler[0].govde.soz, istekler[0].govde.sube, istekler[0].govde.temiz], ["latte bitti", "marina", true]);
    assert.equal(cagrilar.length, 1);
    assert.deepEqual(cagrilar[0][3], { niyet: "kendiliginden", kanal: "ses" });
    assert.equal(istekler.at(-1)?.govde.is, "olcum");
    assert.equal(e.evre(), "hazir");
    e.kaldir();
  });

  test("iki kez sorulan iş: iki ayrı basışta evet; birincisi yazmaz, ikincisi anahtarla gider, ikisinin izi ses", async () => {
    const e = kur();
    islem = () => Response.json({ tur: "kart", kart: kart("sayim_miktari", { sinif: "ikiKez" }) });
    await e.soyle("sütü on iki say");
    assert.equal((await e.arac("sayim_miktari", {}))?.durum, "onay_bekliyor");
    assert.match(yazi(e.kart().agac), /ilk/);
    assert.equal(e.evre(), "onay");
    await ilerlet(1_000);
    yanit = () => ({ status: "refused", message: "", undoUntil: null, ikinci: { anahtar: "k1", soru: "Kesin mi?" } });
    await e.soyle("evet");
    assert.equal((await e.arac(KART_DURUMU_ARACI))?.durum, "ikinci_onay_bekliyor");
    assert.equal(e.evre(), "ikinciOnay");
    assert.match(yazi(e.kart().agac), /ikinci/);
    await ilerlet(2_500);
    yanit = yapildi;
    await e.soyle("evet");
    assert.equal((await e.arac(KART_DURUMU_ARACI))?.durum, "yapildi");
    assert.deepEqual(cagrilar.map((c) => [c[0], c[3]]), [
      ["onay", { niyet: "onay", kanal: "ses" }],
      ["onay", { niyet: "onay", kanal: "ses", anahtar: "k1" }],
    ]);
    e.kaldir();
  });

  test("ekrandan onay: dokunuşun izi ekran; ajan kartın durumunu görür", async () => {
    const e = kur();
    islem = () => Response.json({ tur: "kart", kart: kart("harcama_ekle", { sinif: "birKez" }) });
    await e.soyle("bin lira temizlik harcaması yaz");
    const y = await e.arac("harcama_ekle", {});
    assert.doesNotMatch(y!.soyle, /\d/);
    await e.soyle("evet");
    assert.equal((await e.arac(KART_DURUMU_ARACI))?.durum, "onay_bekliyor", "tutar yazan işin onayı ekrandan");
    assert.deepEqual(cagrilar, []);
    (dugme(e.kart(), "Onayla")!.props.onClick as () => void)();
    await ilerlet(200);
    assert.deepEqual(cagrilar[0][3], { niyet: "onay", kanal: "ekran" });
    assert.equal((await e.arac(KART_DURUMU_ARACI))?.durum, "yapildi");
    e.kaldir();
  });

  test("sözle onaylanabilecek kart: ikinci sorusuyla bildirilir; yeniden bağlanınca eski kart ekrandan onaylanır", async () => {
    const e = kur();
    const acilan = kart("sayim_miktari", { sinif: "ikiKez" });
    const { id } = acilan;
    islem = () => Response.json({ tur: "kart", kart: acilan });
    await e.soyle("sütü on iki say");
    await e.arac("sayim_miktari", {});
    assert.deepEqual(e.is().acik, { id, ikinci: false });
    const ilk = e.is().acik;
    e.o.bas();
    await ilerlet(1_000);
    assert.equal(e.is().acik, ilk, "düğmeye basmak değiştirmez: liste yerinden oynamaz");
    yanit = () => ({ status: "refused", message: "", undoUntil: null, ikinci: { anahtar: "k1", soru: "Kesin mi?" } });
    e.o.birak();
    e.o.dokum("evet");
    await ilerlet(3_500);
    assert.deepEqual(e.is().acik, { id, ikinci: true });
    e.is().kapat();
    await ilerlet(50);
    assert.equal(e.is().acik, null);
    e.is().ac(OZET, "marina");
    await ilerlet(1_000);
    e.is().nabiz();
    assert.equal(e.is().acik, null, "yeni görüşme eski kartı tanımaz");
    e.kaldir();
  });

  test("önceki görüşmenin dokunulmamış kartı ekrandayken evet 'kart yok' demez, ekrana yollar; kartı hiçbir söz onaylamaz", async () => {
    const e = kur();
    islem = () => Response.json({ tur: "kart", kart: kart("sayim_miktari", { sinif: "ikiKez" }) });
    await e.soyle("sütü on iki say");
    await e.arac("sayim_miktari", {});
    await e.yenidenBaglan();
    await ilerlet(1_000);
    for (const soz of ["evet", "kesin yap", "hayır"]) {
      await e.soyle(soz);
      const y = await e.arac(KART_DURUMU_ARACI);
      assert.deepEqual([y?.durum, y?.soyle], ["onay_bekliyor", soyleMetin("tr").ekrandan], soz);
    }
    assert.deepEqual(cagrilar, []);
    assert.ok(dugme(e.kart(), "Onayla"));
    e.kaldir();
  });

  test("liste: kart son içerikken düğmelerinde durur; ardından yeni söz geldiyse sona iner, onay sözü sayılmaz", () => {
    const k = (status: string) => ({ tur: "kart", state: { status } });
    const kisi = (metin: string) => ({ tur: "kisi", metin });
    const ajan = { tur: "asistan", metin: "Yapayım mı?" };
    assert.equal(kartaSabit([]), false);
    assert.equal(kartaSabit([kisi("harcama ekle"), k("pending"), ajan]), true);
    assert.equal(kartaSabit([k("pending"), ajan, kisi("evet"), ajan]), true);
    assert.equal(kartaSabit([k("pending"), ajan, kisi("bugünkü ciro kaç"), ajan]), false);
    assert.equal(kartaSabit([k("pending"), kisi("ciro kaç"), ajan, k("pending"), ajan]), true, "yeni kart son içerik");
    assert.equal(kartaSabit([k("done"), ajan]), false);
  });

  test("görüşme açılırken ikinci açılış başlamaz; hata olsa da kilit açılır", async () => {
    const a = tekAcilis();
    let acilan = 0;
    let bitir!: () => void;
    const ilk = a.calistir(() => new Promise<string>((r) => (acilan++, (bitir = () => r("g")))));
    assert.equal(a.suruyor(), true);
    assert.equal(await a.calistir(async () => ++acilan), null);
    bitir();
    assert.equal(await ilk, "g");
    assert.equal(acilan, 1);
    await assert.rejects(a.calistir(() => Promise.reject(new Error("x"))), /x/);
    assert.equal(a.suruyor(), false);
    const s = readFileSync("src/components/panel/assistant/sesli-asistan.tsx", "utf8");
    assert.match(s, /const sesliBaslat = \(\) => acilis\.calistir\(sesliAc\);/);
    assert.match(s, /acilis\.calistir\(\(\) => baslat\("yazili"\)\)/);
    assert.equal(s.match(/\bbaslat\("/g)?.length, 2, "görüşme yalnız kilidin içinden açılır");
  });

  test("ekranın şubesi değişince kart kapanır, söz onaylamaz ve yeni istek gitmez; geri dönünce sürer", async () => {
    const e = kur();
    islem = () => Response.json({ tur: "kart", kart: kart("sayim_miktari", { sinif: "ikiKez" }) });
    await e.soyle("sütü on iki say");
    await e.arac("sayim_miktari", {});
    yanit = () => ({ status: "cancelled", message: "Vazgeçildi.", undoUntil: null });
    e.s.ciz({ branch: "bati" });
    await ilerlet(500);
    assert.deepEqual(e.ayrilan, ["Marina"]);
    assert.deepEqual(cagrilar.map((c) => c[0]), ["vazgec"]);
    const once = istekler.length;
    await e.soyle("sütü on üç say");
    assert.equal((await e.arac("sayim_miktari", { a: 1 }))?.durum, "sube");
    assert.equal(istekler.length, once);
    e.s.ciz({ branch: "marina" });
    await e.soyle("sütü on dört say");
    assert.equal((await e.arac("sayim_miktari", { a: 2 }))?.durum, "onay_bekliyor");
    e.kaldir();
  });

  test("görüşme bitince söz onaylamaz, kart ekranda kalır; sessizlikte nabız haber verir", async () => {
    const e = kur();
    islem = () => Response.json({ tur: "kart", kart: kart("sayim_miktari", { sinif: "ikiKez" }) });
    await e.soyle("sütü on iki say");
    await e.arac("sayim_miktari", {});
    e.o.ajanSoyledi("Yapayım mı?");
    await ilerlet(5_500);
    assert.equal(e.is().nabiz(), "etkin");
    await ilerlet(56_000);
    assert.equal(e.is().nabiz(), "sessiz");
    e.is().kapat();
    assert.equal(e.is().simdiki(), null);
    await e.soyle("evet");
    assert.deepEqual(cagrilar, []);
    assert.ok(dugme(e.kart(), "Onayla"));
    e.kaldir();
  });
});
