// İngilizce panelde asistanın sözleri karışmaz (docs/DIL.md › Onay kartları): modele giden kart özetinin sayıları kartın
// diliyle, planın geri alma sonucu basanın diliyle, girdi reddi kişiye genel sözle; geçmişten açılan sohbette kart satırı
// iki dilde tanınır (ücretin ve ayarın kapsamı yine sorulur). Türkçe metinler bayt bayt eskisi.
// Çalıştırma: npx tsx --test tests/dil-asistan-sozler.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

import { monthAmbiguity, PAY_CHANGE, PAY_WORDS, SETTING_CHANGE } from "../src/lib/assistant/ambiguity";
import { KartReddi, kisiyeRet } from "../src/lib/assistant/ask";
import { fromStored, toStored } from "../src/lib/assistant/history";
import { kartMetin } from "../src/lib/assistant/kart-metin";
import { onizlemeMetin } from "../src/lib/assistant/onizleme-metin";
import type { OpCard, OpCardState, OpPlanStepCard } from "../src/lib/assistant/ops";
import { planCardBody, planUndoMessage } from "../src/lib/assistant/plan-card";
import { historyForRequest, type ChatMessage } from "../src/lib/assistant/protocol";
import type { Dil } from "../src/lib/dil";
import { ToolInputError } from "../src/lib/mcp/answers/common";
import { cardResult } from "../src/server/ai/assistant/op-tools";

const TURKCE = /[çğıöşüÇĞİÖŞÜ]/;

const kart = (over: Partial<OpCard> = {}): OpCard => ({
  id: "0f8c1c1e-0000-4000-8000-000000000002",
  tool: "harcama_ekle",
  title: "Stationery: 12,500 KES expense",
  subject: "Stationery",
  branch: "Nairobi",
  day: "24 December 2026",
  lines: [{ label: "Amount", to: "12,500 KES" }],
  effects: ["gelirGider"],
  money: [{ label: "December 2026 expenses (Nairobi)", delta: 12_500, birim: "KES" }],
  undo: "x",
  undoable: false,
  warnings: [],
  note: null,
  expiresAt: "2099-01-01T00:00:00.000Z",
  dil: "en",
  ...over,
});
const adim = (over: Partial<OpPlanStepCard> = {}): OpPlanStepCard => {
  const { tool, title, subject, branch, day, lines, effects, money, undo, undoable, warnings } = kart();
  return { tool, title, subject, branch, day, lines, effects, money, undo, undoable, warnings, ...over };
};

/** Tutarla para biriminin arasındaki bölünmez boşluk düz boşluk olarak karşılaştırılır */
const duz = (v: unknown) => JSON.parse(JSON.stringify(v).replace(/\u00a0/g, " ")) as unknown;

test("modele giden kart özeti: para etkisi kartın yazımıyla (tek kart ve planın adımı); Türkçe kartta eskisi", () => {
  const ozet = cardResult(kart());
  assert.deepEqual(ozet.satirlar, ["Amount: 12,500 KES"]);
  assert.deepEqual(duz(ozet.paraEtkisi), ["December 2026 expenses (Nairobi): +12,500 KES"]);
  assert.deepEqual(duz(cardResult(kart({ dil: undefined })).paraEtkisi), ["December 2026 expenses (Nairobi): +12.500 KES"]);
  const lira = [{ label: "Price", delta: -1250.5 }];
  assert.deepEqual(duz(cardResult(kart({ money: lira })).paraEtkisi), ["Price: −1,250.50 ₺"]);
  assert.deepEqual(duz(cardResult(kart({ money: lira, dil: undefined })).paraEtkisi), ["Price: −1.250,50 ₺"]);
  const plan = (dil: Dil) => cardResult({ ...kart({ tool: "cok_adimli_plan", dil: dil === "en" ? "en" : undefined }), ...planCardBody([adim(), adim({ money: lira })], dil) });
  const etkiler = (dil: Dil) => (plan(dil).adimlar as { paraEtkisi: string[] }[]).flatMap((a) => a.paraEtkisi);
  assert.deepEqual(duz(etkiler("en")), ["December 2026 expenses (Nairobi): +12,500 KES", "Price: −1,250.50 ₺"]);
  assert.deepEqual(duz(etkiler("tr")), ["December 2026 expenses (Nairobi): +12.500 KES", "Price: −1.250,50 ₺"]);
});

test("planın geri alma sonucu basanın dilinde: elle geri alınan adımın yolu da; aynı dilde kartın kendi metni", () => {
  const ELLE = {
    tedarikci_odemesi_ekle: (d: Dil) => onizlemeMetin(d).tedarikci.geri,
    kasadan_cikan_ekle: (d: Dil) => onizlemeMetin(d).kasa.geri,
    harcama_ekle: (d: Dil) => onizlemeMetin(d).harcama.geri,
    zayi_ikram_ekle: (d: Dil) => onizlemeMetin(d).zayi.geri,
    mal_girisi_ekle: (d: Dil) => onizlemeMetin(d).giris.geri,
    personel_ise_giris: (d: Dil) => onizlemeMetin(d).personel.giris.geri,
    parasut_urun_bagla: (d: Dil) => onizlemeMetin(d).bagla.geriElle,
    sayim_miktari: (d: Dil) => onizlemeMetin(d).sayim.geriElle,
  };
  const r = { status: "undone" as const, messages: ["a"], manual: [1] };
  for (const [tool, yol] of Object.entries(ELLE))
    for (const [kartin, basan] of [["tr", "en"], ["en", "tr"], ["tr", "tr"], ["en", "en"]] as const) {
      const ileti = planUndoMessage(r, [adim(), adim({ tool, undo: yol(kartin) })], basan, kartin);
      assert.ok(ileti.endsWith(yol(basan)), `${tool}: ${ileti}`);
      if (kartin !== basan) assert.ok(!ileti.includes(yol(kartin)), tool);
    }
  // Aynı dilde kartta ne yazıyorsa o (eski kart, metni sonradan değişmiş olsa da)
  assert.match(planUndoMessage(r, [adim(), adim({ undo: "Ekrandan silin." })]), /2\. adım kartla geri alınmaz: Ekrandan silin\.$/);
  // Yolu katalogda olmayan işlem: öteki dilin metni yerine ilgili ekran
  const bilinmeyen = planUndoMessage(r, [adim(), adim({ tool: "hatirlatici_ekle", undo: "Sonuç kartındaki düğmeyle." })], "en", "tr");
  assert.equal(bilinmeyen, "The plan was undone (1 step). Step 2 can’t be undone from the card; check the screen concerned.");
});

test("girdi şemaya uymuyor: ret modelin okuduğu Türkçe metindir; İngilizce görene genel söz gider", async () => {
  const require = createRequire(import.meta.url);
  const p = require.resolve("server-only");
  require.cache[p] = { id: p, filename: p, loaded: true, exports: {} } as unknown as NodeJS.Module;
  const { planOp } = await import("../src/server/assistant-ops/plan");
  const genel = "The card couldn’t be opened.";
  for (const [girdi, neden] of [[{ hammadde: "Whole Milk", miktar: 0 }, "Miktar sıfırdan büyük olmalı"], [{ hammadde: "Whole Milk" }, "Miktar sayı olmalı"]] as const)
    for (const dil of ["tr", "en"] as const) {
      const e = await planOp({ id: 1, role: "admin" }, "mal_girisi_ekle", girdi, { scope: "tuzla", dil }).then(() => assert.fail("kart açıldı"), (x: unknown) => x);
      assert.ok(e instanceof ToolInputError && !(e instanceof KartReddi));
      assert.equal(e.message, `Girdi geçersiz: ${neden}`);
      assert.equal(kisiyeRet(e, dil, genel), dil === "tr" ? e.message : genel);
    }
});

// ---------------------------------------------------------------- Geçmişten açılan sohbet

const biten = (baslik: string, over: Partial<OpCardState> = {}): OpCardState => ({ card: kart({ title: baslik, dil: "en" }), status: "done", message: "", undoUntil: null, ...over }) as OpCardState;
/** Kapanıp geçmişten açılan sohbet, sonra yeni istek: sunucuya giden konuşma */
const gecmisten = (dil: Dil, mesajlar: ChatMessage[], yeni: string) => [
  ...historyForRequest(fromStored({ id: "a", title: "x", updatedAt: "2026-12-24T10:00:00.000Z", messages: toStored(mesajlar, dil) })),
  { role: "user" as const, text: yeni },
];

test("geçmişten açılan sohbet: önceki kartın kapsamı yeni isteğe taşınmaz, iki dilde de sorulur", () => {
  const ucret: ChatMessage[] = [
    { role: "user", text: "Set Jane's salary to 40,000 from January 2027 onwards" },
    { role: "assistant", text: "The card is ready.", cards: [biten("Jane’s pay will change (from January 2027)")] },
  ];
  const ayar: ChatMessage[] = [
    { role: "user", text: "Set the waste rate to 4% from January 2027 onwards" },
    { role: "assistant", text: "", cards: [biten("Waste rate will be 4% (from January 2027)", { verify: "unread" })] },
  ];
  for (const dil of ["tr", "en"] as const) {
    const turns = gecmisten(dil, ucret, "Set Peter's salary to 45,000");
    assert.ok(monthAmbiguity({ turns, month: "2027-01", names: ["Peter", ...PAY_WORDS], topic: PAY_CHANGE, dil: "en" }), `ücret ${dil}`);
    assert.ok(monthAmbiguity({ turns: gecmisten(dil, ayar, "Set VAT to 20%"), month: "2027-01", names: [], topic: SETTING_CHANGE, dil: "en" }), `ayar ${dil}`);
  }
  // Eski istemcinin yolladığı İngilizce satır da sunucuda karttır
  const eski = [...ucret.map(({ role, text }) => ({ role, text })), { role: "user" as const, text: "Set Peter's salary to 45,000" }];
  eski[1].text = toStored(ucret, "en")[1].text;
  assert.match(eski[1].text, /^The card is ready\.\n\n\[Approval card: /);
  assert.ok(monthAmbiguity({ turns: eski, month: "2027-01", names: ["Peter"], topic: PAY_CHANGE, dil: "en" }));
});

test("geçmişten açılan sohbet: karttan önceki istek yeni isteğe eklenmez (ödemenin tekrar sorusu), iki dilde de", () => {
  const mesajlar: ChatMessage[] = [
    { role: "user", text: "Add a rent reminder 12,000" },
    { role: "assistant", text: "Ready.", cards: [biten("Rent reminder")] },
  ];
  const sor = (turns: ReturnType<typeof gecmisten>) => monthAmbiguity({ turns, month: "2027-01", names: ["Tuzla"], dil: "en" });
  assert.ok(sor([{ role: "user", text: mesajlar[0].text }]), "kartsız konuşmada kira aylıktır, sorulur");
  for (const dil of ["tr", "en"] as const) assert.equal(sor(gecmisten(dil, mesajlar, "Add an electricity reminder 900 tl")), null, dil);
});

test("modele giden kart satırı geçmişten açılınca da Türkçe: durumun her hâli; sohbetin geri kalanı ve ekrandaki metin aynı", () => {
  const { durum, dogrulama } = kartMetin.tr;
  for (const [over, sonuc] of [
    ...Object.entries(durum).map(([status, ad]) => [{ status } as Partial<OpCardState>, ad] as const),
    ...Object.entries(dogrulama).map(([verify, ad]) => [{ status: "done", verify } as Partial<OpCardState>, ad] as const),
  ]) {
    const mesajlar: ChatMessage[] = [{ role: "user", text: "Pay" }, { role: "assistant", text: "Ready — see below.", cards: [biten("Packaging Co — 1,250.50 ₺", over)] }];
    const [, yanit] = gecmisten("en", mesajlar, "ok");
    assert.equal(yanit.text, `Ready — see below.\n\n[Onay kartı: Packaging Co — 1,250.50 ₺ — ${sonuc}]`);
    const ekran = toStored(mesajlar, "en")[1].text;
    assert.match(ekran, /\[Approval card: /);
    assert.doesNotMatch(ekran, TURKCE);
  }
  // Türkçe geçmiş bayt bayt aynı gider
  const tr = toStored([{ role: "user", text: "Öde" }, { role: "assistant", text: "Hazır.", cards: [biten("Ödeme")] }]);
  assert.equal(historyForRequest(fromStored({ id: "a", title: "x", updatedAt: "", messages: tr }))[1].text, tr[1].text);
});
