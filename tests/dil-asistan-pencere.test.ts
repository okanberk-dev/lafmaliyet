// Asistanın penceresi kişinin panel dilinde (docs/DIL.md › Onay kartları, docs/ASISTAN.md): öneriler, geçmiş, takip soruları,
// sesle yazma, sesli konuşmanın dili ve kartın düğmeleri. Türkçe görende her şey eskisiyle aynıdır; modelin okuduğu satır iki
// dilde de Türkçedir. Kartın sunucudaki yarısı tests/dil-asistan-kart-db.test.ts'te.
// Çalıştırma: npx tsx --test tests/dil-asistan-pencere.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { ucHatasi } from "../src/components/panel/assistant/pencere-metin";
import { belgeHataMetni } from "../src/lib/asistan-ses/belge";
import { YANIT_DILI_BAGLAMI } from "../src/lib/asistan-ses/ajan-kapisi";
import { baslatSecenekleri, kalanSure, oturumHataMetni, type OturumYaniti, sesAracEtiketi } from "../src/lib/asistan-ses/istemci";
import { cleanFollowup, splitFollowups } from "../src/lib/assistant/followups";
import { cardSummary, conversationTitle, parseConversations } from "../src/lib/assistant/history";
import { kartMetin } from "../src/lib/assistant/kart-metin";
import { typedAmountMatches } from "../src/lib/assistant/op-contract";
import { cardHistoryLine, type OpCard, type OpCardState } from "../src/lib/assistant/ops";
import { DEFAULT_SUGGESTIONS, MANAGER_SUGGESTIONS, PAGE_SUGGESTIONS, suggestionsFor } from "../src/lib/assistant/page-context";
import { historyForRequest, restoreCards } from "../src/lib/assistant/protocol";
import { configureRecognition, mergeTranscript, speechErrorText, type SpeechRecognitionLike } from "../src/lib/assistant/speech";
import type { Dil } from "../src/lib/dil";
import { uploadErrorText } from "../src/lib/photo-rules";

import { turkceKaynak } from "./helpers/turkce-kaynak";

const TURKCE = /[çğıöşüÇĞİÖŞÜ]/;

const KART: OpCard = {
  id: "0f8c1c1e-0000-4000-8000-000000000001",
  tool: "tedarikci_odemesi_ekle",
  title: "Packaging Co: 1,250.50 ₺ payment",
  subject: "Packaging Co",
  branch: null,
  day: null,
  lines: [{ label: "Amount", to: "1,250.50 ₺" }],
  effects: [],
  undo: "Undone from Suppliers.",
  undoable: false,
  warnings: [],
  confirmAmounts: [{ label: "Amount", amount: 1250.5 }],
  expiresAt: "2099-01-01T00:00:00.000Z",
  dil: "en",
} as unknown as OpCard;
const TR_KART = { ...KART, title: "Packaging Co: 1.250,50 ₺ ödeme", lines: [{ label: "Tutar", to: "1.250,50 ₺" }], undo: "Tedarikçiler'den geri alınır.", confirmAmounts: [{ label: "Tutar", amount: 1250.5 }], dil: undefined } as unknown as OpCard;
const durum = (card: OpCard, over: Partial<OpCardState> = {}): OpCardState => ({ card, status: "pending", message: "", undoUntil: null, ...over }) as OpCardState;

test("öneriler: her ekranın önerisi iki dilde aynı sayıda ve İngilizcede Türkçe harf yok; dil verilmezse bugünküler", () => {
  for (const rol of ["admin", "manager", "sinirli"] as const)
    for (const yol of ["/panel/bilinmeyen", ...PAGE_SUGGESTIONS.map((x) => x.path)]) {
      const [tr, en] = [suggestionsFor(yol, rol), suggestionsFor(yol, rol, "en")];
      assert.equal(en.length, tr.length, yol);
      for (const x of en) assert.doesNotMatch(x.replace("Paraşüt", ""), TURKCE, yol);
    }
  assert.deepEqual(suggestionsFor("/panel/bilinmeyen"), DEFAULT_SUGGESTIONS);
  assert.deepEqual(suggestionsFor("/panel", "manager"), MANAGER_SUGGESTIONS);
});

test("geçmiş: saklanan başlık olduğu gibi kalır; başlıksız sohbetin adı ve kartın satırı okuyanın dilinde", () => {
  const ham = JSON.stringify([{ id: "a1", title: "Bugün ciro ne?", updatedAt: "2026-12-24T10:00:00.000Z", messages: [{ role: "user", text: "Bugün ciro ne?" }] }]);
  assert.equal(parseConversations(ham, "en")[0].title, "Bugün ciro ne?");
  assert.deepEqual(parseConversations(ham, "en"), parseConversations(ham));
  assert.doesNotMatch(conversationTitle([], "en"), TURKCE);
  assert.notEqual(conversationTitle([], "en"), conversationTitle([]));
  const bitti = durum(KART, { status: "done", message: "Payment recorded." });
  assert.doesNotMatch(cardSummary(bitti, "en"), TURKCE);
  // Modele giden satır iki dilde Türkçe: netleştirme kuralları onu "[Onay kartı:" sözüyle tanır
  assert.equal(cardHistoryLine(bitti), "[Onay kartı: Packaging Co: 1,250.50 ₺ payment — yapıldı]");
  assert.match(historyForRequest([{ role: "user", text: "Pay" }, { role: "assistant", text: "The card is ready.", cards: [bitti] }])[1].text, /\[Onay kartı: /);
  // Sekmeden dönen İngilizce kart dilini korur: tutar yine o dilde okunur
  assert.equal(restoreCards([durum(KART)], "tr")?.[0].card.dil, "en");
  assert.equal(restoreCards([durum(TR_KART)], "en")?.[0].card.dil, undefined);
});

test("takip soruları: gövde dile bakmaz; İngilizcede işlem isteyen öneri düğme olmaz", () => {
  const metin = "Sales are up.\n<takip>\nHow about last week?\nChange the price of Mocha\n</takip>";
  assert.equal(splitFollowups(metin, false, "en").body, splitFollowups(metin).body);
  assert.deepEqual(splitFollowups(metin, false, "en").followups, ["How about last week?"]);
});

test("takip soruları: işlem fiiliyle aynı yazılan ad ya da soru düğme olur; gerçek işlem isteği yine olmaz", () => {
  for (const soru of [
    "End of day report for yesterday?",
    "End-of-month estimate?",
    "Add-on sales this week?",
    "Close to running out: which products?",
    "Record sales day this month?",
    "Set targets vs actual?",
    "Change in sales since last week?",
    "Increase in costs this month?",
    "Drop in revenue on Monday: why?",
    "Complete list of unpaid invoices?",
    "Write-offs this month?",
    "Do we owe anyone money?",
    "Do any products lose money?",
    "Do prices match the till?",
    "Do suppliers deliver on Sunday?",
    "Do the figures include VAT?",
    "Do all branches count?",
    "Do sales on Sunday beat Saturday?",
    "Do this week's sales include VAT?",
    "Do most of our staff work weekends?",
    "Do Tuzla and Marina sell the same cakes?",
    "Schedule for tomorrow?",
    "Increase in milk price?",
    "Raise in rent?",
    "Change in the price of milk?",
    "Drop in Friday evening sales?",
    "Lower sales than last week?",
    "Lower-margin products?",
    "Write-off totals?",
    "Transfer history?",
    "Set-up costs this month?",
    "Pay rises this year?",
  ])
    assert.equal(cleanFollowup(soru, "en"), soru, soru);
  for (const istek of [
    "End the shift now",
    "Add on Friday two lattes",
    "Add a reminder",
    "Close the till",
    "Close to customers on Friday",
    "Record sales of 500 for yesterday",
    "Set targets for January",
    "Change the price of Mocha",
    "Increase in-store prices",
    "Drop in a reminder",
    "Complete the count",
    "Write off 5 croissants",
    "Do the count",
    "End of day report, then close the till",
    "Add-on sales; delete the reminder",
    "Can you change the price?",
    "Do it",
    "Do it?",
    "Do that for all branches",
    "Do that for all branches?",
    "Do this for all products now?",
    "Do the same for suppliers today?",
    "Do the count for Friday?",
    "Do the orders?",
    "Do a status check for Friday?",
    "Pay day shift staff 500",
    "Do the payments for Friday?",
    "Do the orders on Friday morning?",
    "Do payments now?",
    "Do prices match the till? Change the price",
    "Do the figures and close the till?",
    "Can you do the shifts first?",
    "Can you do all branches quickly?",
    "Schedule Deniz on Friday",
    "Schedule for Friday two more people",
    "Increase the price",
    "Raise in Marina all prices",
    "Change in Tuzla the price of milk",
    "Increase in prices by 5%",
    "Drop in a new price",
    "Lower the price to less than 50?",
    "Lower prices to less than 50?",
    "Write-off 5 croissants",
    "Write-off the croissants",
    "Transfer 500 to Marina",
    "Transfer the history?",
    "Pay the rent",
    "Record sales of 500",
  ])
    assert.equal(cleanFollowup(istek, "en"), null, istek);
});

test("oturum kapandı: pencere, sesli görüşme, belge ve fiş yüklemesi kendi dilinde söyler; öteki hatalarda sunucunun metni", () => {
  const TR = "Oturum kapanmış; sayfayı yenileyip yeniden giriş yapın.";
  const EN = "You’ve been signed out; refresh the page and sign in again.";
  const yollar: Record<string, (status: number, metin: string, dil: Dil) => string> = {
    pencere: (status, metin, dil) => ucHatasi(status, metin, "genel", dil),
    ses: (status, hata, dil) => oturumHataMetni(status, { hata }, dil),
    belge: (status, hata, dil) => belgeHataMetni(status, { hata }, dil),
    fis: (status, error, dil) => uploadErrorText(status, { error }, dil),
  };
  for (const [ad, metni] of Object.entries(yollar)) {
    assert.equal(metni(401, TR, "en"), EN, ad);
    assert.equal(metni(401, EN, "tr"), TR, ad);
    assert.equal(metni(429, "Too often.", "en"), "Too often.", ad);
  }
  assert.equal(ucHatasi(500, undefined, "genel", "en"), "genel");
  // Kapının durumu ve soru aynı yoldan geçer (sorununki önce halMetni'nden: tests/asistan-sinirli-pencere.test.ts)
  const pencere = turkceKaynak("src/components/panel/assistant/panel-assistant.tsx");
  assert.match(pencere, /const hata = halMetni\(rol, body\?\.code, body\?\.error\);/);
  assert.equal(pencere.match(/ucHatasi\(res\.status, (?:body\?\.error|hata), /g)?.length, 2);
});

test("planın adımı: İngilizce durum yazısı Türkçesinden uzun değil (telefonda başlığa yer kalır)", () => {
  const enUzun = (dil: Dil) => Math.max(...[...Object.values(kartMetin(dil).dogrulamaBasi), ...Object.values(kartMetin(dil).durumBasi), kartMetin(dil).adimYapilmadi].map((x) => x.length));
  assert.ok(enUzun("en") <= enUzun("tr"), `${enUzun("en")} > ${enUzun("tr")}`);
  assert.equal(kartMetin.en.dogrulamaBasi.mismatch, kartMetin.en.dogrulamaBasligi.mismatch);
});

test("çift onayın tutarı kartın diliyle: İngilizce kartta iki türlü okunan yazım tutmaz, Türkçe kart eskisi gibi", () => {
  for (const [yazilan, en, tr] of [["1,250.50", true, true], ["1250.5", true, true], ["1.250,50", false, true], ["1,250.51", false, false], ["", false, false]] as const) {
    assert.equal(typedAmountMatches(yazilan, 1250.5, "en"), en, `en ${yazilan}`);
    assert.equal(typedAmountMatches(yazilan, 1250.5), tr, `tr ${yazilan}`);
  }
  assert.equal(typedAmountMatches("1.250", 1250, "en"), false);
  assert.equal(typedAmountMatches("1.250", 1.25, "en"), false);
  assert.equal(typedAmountMatches("1.250", 1250), true);
});

test("sesle yazma kişinin dilinde dinler; hata sözü de", () => {
  const r = () => ({}) as SpeechRecognitionLike;
  assert.equal(configureRecognition(r()).lang, "tr-TR");
  assert.equal(configureRecognition(r(), "en").lang, "en-GB");
  assert.equal(mergeTranscript("Bugün", "ciro ne"), mergeTranscript("Bugün", "ciro ne", "tr"));
  for (const kod of ["not-allowed", "no-speech", "network", "audio-capture"]) {
    const en = speechErrorText(kod, "en");
    assert.equal(en === null, speechErrorText(kod) === null, kod);
    if (en) assert.doesNotMatch(en, TURKCE);
  }
});

test("sesli konuşma: dil yalnız sunucu yazdıysa ajana gider; Türkçe görenin seçenekleri değişmez", () => {
  const yanit = { signedUrl: "wss://ornek.com", kanal: "sesli", bitis: "", enCokSureSn: 300, dinamikDegiskenler: { a: "1" } } as unknown as OturumYaniti;
  assert.equal("overrides" in baslatSecenekleri(yanit, {}, {}), false);
  assert.deepEqual((baslatSecenekleri({ ...yanit, dil: "en" }, {}, {}) as { overrides?: unknown }).overrides, { agent: { language: "en" } });
  const sekme = turkceKaynak("src/components/panel/assistant/sesli-asistan.tsx");
  // Ajan Türkçe başlar; dil bundan ayrıysa bağlanınca, sonra yalnız kişi dil değiştirince gider
  assert.match(sekme, /ajanDili\.current = "tr";\s*dilBildir\(\);/);
  assert.match(sekme, /yeni === ajanDili\.current\) return;/);
  assert.match(YANIT_DILI_BAGLAMI.en, /İngilizce yanıtla/);
  assert.doesNotMatch(sesAracEtiketi("bilinmeyen_arac", "en"), TURKCE);
  assert.equal(kalanSure(65), "1:05");
});

test("kartın düğmeleri okuyanın dilinde, içeriği hazırlandığı dilde; diller ayrıysa kart söyler", () => {
  const require = createRequire(import.meta.url);
  const stub = (id: string, exports: unknown) => {
    const p = require.resolve(id);
    require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
  };
  const bos = async () => {};
  stub("../src/server/actions/assistant-ops", { confirmAssistantOp: bos, cancelAssistantOp: bos, undoAssistantOp: bos, readAssistantOp: bos });
  const { OpCardView } = require("../src/components/panel/assistant/op-card") as typeof import("../src/components/panel/assistant/op-card");
  const { DilSaglayici } = require("../src/components/dil/dil-saglayici") as { DilSaglayici: (p: { dil: Dil; children?: ReactNode }) => ReactNode };
  const ciz = (card: OpCard, dil: Dil) => renderToStaticMarkup(createElement(DilSaglayici, { dil }, createElement(OpCardView, { state: durum(card), onChange: () => {} })));
  const yalin = (card: OpCard) => renderToStaticMarkup(createElement(OpCardView, { state: durum(card), onChange: () => {} }));

  assert.equal(ciz(TR_KART, "tr"), yalin(TR_KART), "Türkçe görende kart eskisi gibi");
  const [enEn, trEn, enTr] = [ciz(KART, "en"), ciz(TR_KART, "en"), ciz(KART, "tr")];
  assert.doesNotMatch(enEn.replace(/<[^>]*>/g, " "), TURKCE);
  assert.match(enEn, />Approve</);
  assert.match(enTr, />Onayla</);
  assert.match(trEn, />Approve</);
  // İçerik çevrilmez: neyin yazılacağı hazırlandığı gibi durur
  assert.match(trEn, /1\.250,50 ₺ ödeme/);
  assert.match(enTr, /1,250\.50 ₺ payment/);
  for (const [html, dil, kartin, var_] of [[enEn, "en", "en", false], [trEn, "en", "tr", true], [enTr, "tr", "en", true], [ciz(TR_KART, "tr"), "tr", "tr", false]] as const)
    assert.equal(html.includes(kartMetin(dil).baskaDil(kartin)), var_, `${kartin} kart, ${dil} panel`);
});
