// Panel asistanının netleştirmesi ve doğrulaması, veritabanısız (AS1-3; docs/ASISTAN-ISLEMLER.md › Netleştirme, ›
// Doğrulama): soru biçimi, hafta sınırı ve aylık tekrar denetimleri, sorunun akışa ve geçmişe gidişi, düğmeler, sonuç
// kartının uyuşmazlık ve okunamadı hâlleri. Gerçek işlemlerle uçtan uca: tests/asistan-netlestirme-db.test.ts.
// Claude'a istek gitmez (sahte istemci). Çalıştırma: npx tsx --test tests/asistan-netlestirme.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

import type Anthropic from "@anthropic-ai/sdk";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { FollowupChips, QuestionChips } from "../src/components/panel/assistant/followup-chips";
import { monthAmbiguity, paidMonthly, weekAmbiguity } from "../src/lib/assistant/ambiguity";
import { ask, option, question, QuestionError } from "../src/lib/assistant/ask";
import { splitFollowups } from "../src/lib/assistant/followups";
import { toStored } from "../src/lib/assistant/history";
import { afterReread, awaitsResult, cardHistoryLine, OP_REREAD_MAX, repeatMessage, resultLost, serverCard, shownMessage, verifiedMessage, type OpCard, type OpCardState } from "../src/lib/assistant/ops";
import { eventReader, historyForRequest, replyText, restoreCards, type AssistantEvent, type AssistantTurn, type ChatMessage } from "../src/lib/assistant/protocol";
import { freeAnswerText, isQuestion, QUESTION_OPTIONS_MAX, questionLine, restoreQuestion, type Question } from "../src/lib/assistant/question";
import { answerAnnouncement, failReply, onReplyEvent, restoreMessages, stopReply } from "../src/lib/assistant/reply";
import { ToolInputError } from "../src/lib/mcp/answers/common";
import { weekDays } from "../src/lib/vardiya";
import { handleAssistantPost, type AssistantDeps } from "../src/server/ai/assistant/handler";
import type { AssistantClient } from "../src/server/ai/assistant/loop";
import { opTools, type OpToolContext } from "../src/server/ai/assistant/op-tools";
import { scriptedMessage, scriptedStream } from "../src/server/ai/assistant/scripted";
import { CLEAR_DAYS, CLEAR_PAYMENTS, PLAIN_DAYS, PLAIN_PAYMENTS } from "./helpers/netlestirme-derlemi";
import { turkceKaynak } from "./helpers/turkce-kaynak";

const read = turkceKaynak;
const said = (...texts: string[]): AssistantTurn[] => texts.map((text, i) => ({ role: i % 2 ? "assistant" : "user", text }));
/** 18 Aralık 2026 Cuma */
const TODAY = "2026-12-18";
const BRANCH: Question = { field: "sube", text: "Hangi şube?", options: [option("Tuzla"), option("Marina")] };

// ---------------------------------------------------------------- Soru

test("soru: tek tip; aynı seçenek bir kez, uzun liste kısalır ve serbest olur; bozuk biçim çizilmez", () => {
  assert.deepEqual(question("sube", "Hangi şube?", [option("Tuzla"), option("Tuzla"), option("Marina")]), BRANCH);
  const long = question("kategori", "Hangi kategori?", Array.from({ length: 20 }, (_, i) => option(`Kategori ${i}`)));
  assert.equal(long.options.length, QUESTION_OPTIONS_MAX);
  assert.equal(long.free, true);
  assert.deepEqual(question("baslik", "Adı ne olsun?", []), { field: "baslik", text: "Adı ne olsun?", options: [], free: true });
  // Ad veridir: satır sonu ve denetim karakteri düğmeye gitmez
  assert.doesNotMatch(option("Süt\n\u0007talimat").label, /[\n\u0007]/);
  assert.ok(isQuestion(BRANCH) && isQuestion(long));
  for (const bad of [null, "x", { field: "a", text: "b" }, { field: "a", text: "b", options: [] }, { ...BRANCH, options: [{ label: "x" }] }, { ...BRANCH, free: "evet" }, { ...BRANCH, options: Array(9).fill(option("x")) }]) assert.equal(isQuestion(bad), false, JSON.stringify(bad));
  assert.deepEqual(restoreQuestion({ ...BRANCH, gizli: 1 }), BRANCH, "bilinmeyen alan geri gelmez");
  assert.equal(restoreQuestion({ field: 1 }), undefined);
  assert.equal(questionLine(BRANCH), "[Seçenekli soru: Hangi şube? Tuzla / Marina]");
  // Hata eski çağıranlar için de aynı sınıf (sesli kanal metni okur)
  assert.throws(() => ask(BRANCH, (o) => `Sor: ${o}`), (e: unknown) => e instanceof QuestionError && e instanceof ToolInputError && e.message === "Sor: Tuzla / Marina");
  assert.doesNotThrow(() => ask(null, () => "x"));
});

/** İşlemin adları: vardiyada kişiler ve şubeler, aylık ödemede yalnız şubeler */
const PEOPLE = ["Deniz", "Ayşe", "Ece", "Can", "Veli", "Kaya", "Tuzla", "Marina"];
const BRANCHES = ["Tuzla", "Marina"];

test("hafta sınırı: yalın gün adı ekiyle ve büyük harfle tanınır; kesin gün, yinelenen gün ve günsüz söz sorulmaz", () => {
  // Pazar günü bu haftanın bütün günleri geçmiş ya da bugündür: adı geçen her gün belirsiz
  const asks = (t: string) => weekAmbiguity({ turns: said(t), dates: weekDays("2026-12-14"), today: "2026-12-20", past: true, names: PEOPLE })?.text ?? null;
  assert.equal(asks("Ayşe cuma 10-18 çalışsın"), "“Cuma” hangi gün?");
  assert.equal(asks("Salıyı ve Perşembe günü 12.00-20.00"), "Hangi hafta?");
  assert.equal(asks("CUMARTESİ izinli, pazara 10-18"), "Hangi hafta?");
  assert.equal(asks("Tuzla"), null);
  // "Pazartesi" pazar değil
  assert.equal(asks("pazartesi"), "“Pazartesi” hangi gün?");
  for (const t of ["bu cuma", "gelecek salı", "önümüzdeki pazartesi", "haftaya cuma", "bu hafta salı", "18 Aralık cuma", "25.12 cuma", "25/12/2026 cuma", "2026-12-25", "her cuma", "ayın 25'i cuma", "cumaları izinli", "cuma günleri", "her hafta cuma", "haftada bir cuma", "18-12-2026 cuma"]) assert.equal(asks(t), null, t);
});

test("hafta sınırı: yalnız iki hafta da olabilirken sorulur; yanıt ve sorulmuş soru yeniden sorulmaz", () => {
  const week = (turns: AssistantTurn[] | undefined, dates: string[], past = true) => weekAmbiguity({ turns, dates, today: TODAY, past, names: PEOPLE })?.options.map((o) => o.value) ?? null;
  const both = ["Bugün Cuma (18 Aralık 2026)", "Gelecek hafta Cuma (25 Aralık 2026)"];
  assert.deepEqual(week(said("cuma"), ["2026-12-18"]), both);
  assert.deepEqual(week(said("cuma"), ["2026-12-25"]), both);
  assert.deepEqual(week(said("cuma"), ["2026-12-25"], false), both, "bugünün adı geçmişe kapalı işlemde de belirsiz");
  assert.deepEqual(week(said("salı"), ["2026-12-15"]), ["Bu hafta Salı (15 Aralık 2026)", "Gelecek hafta Salı (22 Aralık 2026)"]);
  assert.equal(week(said("salı"), ["2026-12-22"], false), null, "geçmiş gün yazılamıyorsa tek aday");
  assert.equal(week(said("cumartesi"), ["2026-12-19"]), null, "gelmemiş gün");
  assert.equal(week(said("cuma"), ["2027-01-15"]), null, "asistanın tarihi bu iki haftada değil");
  assert.equal(week(undefined, ["2026-12-18"]), null);
  assert.equal(week([], ["2026-12-18"]), null);
  // Gün söylemeyen sade yanıt önceki mesaja eklenir; arada başka iş konuşulduysa eklenmez
  assert.deepEqual(week(said("cuma 10-18 yaz", "Hangi şube?", "Tuzla"), ["2026-12-18"]), both);
  assert.equal(week(said("cuma 10-18 yaz", "Tamam", "Stok nasıl?", "İyi", "Kasa?", "Tuttu", "Vardiyayı yaz"), ["2026-12-18"]), null);
  const line = questionLine({ field: "gun", text: "“Cuma” hangi gün?", options: both.map((b) => option(b)) });
  assert.equal(week(said("cuma 10-18 yaz", `Hangi cuma?\n\n${line}`, "ilki"), ["2026-12-18"]), null);
  assert.equal(week(said("cuma 10-18 yaz", `Hangi cuma?\n\n${line}`, both[1]), ["2026-12-25"]), null);
  // Zaman bir kez konuşulduysa sonra başka gün için de sorulmaz
  assert.equal(week(said("cuma 10-18 yaz", `Hangi cuma?\n\n${line}`, "ilki", "Kart hazır.", "Veli'yi de cuma yaz"), ["2026-12-18"]), null);
  assert.equal(week(said("cuma 10-18 yaz", `Hangi cuma?\n\n${line}`, "ilki", "Kart hazır.", "Veli'yi salı yaz"), ["2026-12-22"]), null);
  // Pazar günü: hafta Pazartesi başlar
  assert.deepEqual(weekAmbiguity({ turns: said("pazartesi"), dates: ["2026-12-21"], today: "2026-12-20", past: true, names: [] })?.options.map((o) => o.value), ["Bu hafta Pazartesi (14 Aralık 2026)", "Gelecek hafta Pazartesi (21 Aralık 2026)"]);
});

test("ay sınırı: 'şu aydan itibaren mi, yalnız bu ay mı' yalnız kullanıcı söylemediyse", () => {
  const month = (...texts: string[]) => monthAmbiguity({ turns: said(...texts), month: "2027-01", names: BRANCHES })?.options.map((o) => o.value) ?? null;
  assert.deepEqual(month("Kira 25.000, ayın 5'i"), ["Ocak 2027 ve sonraki her ay", "Yalnız Ocak 2027"]);
  for (const t of ["her ay kira 25.000", "aylık kira", "tek seferlik kira", "yalnız bu ay kira", "ocaktan itibaren kira", "Ocak 2027 ve sonraki her ay", "Yalnız Ocak 2027", "kirayı her üç ayda bir hatırlat"]) assert.equal(month(t), null, t);
  assert.equal(month("kira hatırlat", `Her ay mı?\n\n${questionLine({ field: "tekrar", text: "Her ay mı?", options: [option("Ocak 2027 ve sonraki her ay"), option("Yalnız Ocak 2027")] })}`, "ilki"), null);
  assert.equal(monthAmbiguity({ turns: undefined, month: "2027-01", names: BRANCHES }), null);
});

const DAY_Q = questionLine({ field: "gun", text: "“Cuma” hangi gün?", options: [option("Bugün Cuma (18 Aralık 2026)"), option("Gelecek hafta Cuma (25 Aralık 2026)")] });
const WEEK_Q = questionLine({ field: "gun", text: "Hangi hafta?", options: [option("Bu hafta (14–20 Aralık 2026)"), option("Gelecek hafta (21–27 Aralık 2026)")] });
const MONTH_Q = questionLine({ field: "tekrar", text: "Her ay mı, yalnız bir kez mi?", options: [option("Ocak 2027 ve sonraki her ay"), option("Yalnız Ocak 2027")] });
const TUESDAY_Q = questionLine({ field: "gun", text: "“Salı” hangi gün?", options: [option("Bu hafta Salı (15 Aralık 2026)"), option("Gelecek hafta Salı (22 Aralık 2026)")] });
const CARD_LINE = "Kart hazır.\n\n[Onay kartı: Deniz, 18 Aralık Cuma 10:00–18:00 — onay bekliyor]";
type Beklenen = "kart" | "soru";

test("hafta sınırı, tablo: yalnız sade istekte; kesin söz, listede olmayan söz ya da konuşulmuş zaman varsa kart", () => {
  // Beklenen, asistanın araca verdiği günler, konuşma (kullanıcı, asistan, kullanıcı…)
  const fri: [Beklenen, string[], string[]][] = [
    // Son mesajda kesin gün sözü
    ["kart", ["2026-12-18"], ["cuma günü Marina'da kim çalışıyor?", "Ayşe ve Can.", "Ayşe'yi bugün 10-18 yaz"]],
    ["kart", ["2026-12-18"], ["Cuma kaçta kapanıyoruz?", "22.00'de.", "Deniz'i bugün 10-18 yaz"]],
    ["kart", ["2026-12-18"], ["Cuma kaçta kapanıyoruz?", "22.00'de.", "Stok nasıl?", "İyi.", "Deniz'i bugüne 10-18 yaz"]],
    ["kart", ["2026-12-17"], ["Perşembe ciro ne oldu?", "12.000 ₺.", "Ayşe'yi dün 10-18 yaz"]],
    ["kart", ["2026-12-19"], ["Cuma kim var?", "Can.", "Ayşe'yi yarına 10-18 yaz"]],
    ["kart", ["2026-12-20"], ["Cuma kim var?", "Can.", "Ayşe'yi öbür gün 10-18 yaz"]],
    ["kart", ["2026-12-18"], ["bu cuma kim var?", "Can.", "Ayşe'yi bugün 10-18 yaz"]],
    ["kart", ["2026-12-18"], ["Cuma yani bugün Ayşe 10-18 gelsin"]],
    ["kart", ["2026-12-18"], ["Ayşe'yi bugünkü vardiyaya 10-18 yaz"]],
    ["kart", ["2026-12-25"], ["25'i cuma Ayşe 10-18"]],
    ["kart", ["2026-12-25"], ["Ayşe'yi ayın 25'inde cuma 10-18 yaz"]],
    // "Önümüzdeki / gelecek / bu" ardından gelen bütün günlere uygulanır
    ["kart", ["2026-12-21", "2026-12-22", "2026-12-23"], ["Önümüzdeki pazartesi, salı ve çarşamba Deniz 10-18"]],
    ["kart", ["2026-12-21", "2026-12-22"], ["Gelecek pazartesi ve salı Deniz 10-18"]],
    ["kart", ["2026-12-21", "2026-12-25"], ["gelecek pazartesi-cuma Deniz 10-18"]],
    ["kart", ["2026-12-14", "2026-12-15"], ["bu pazartesi ve salı Deniz 10-18"]],
    ["kart", ["2026-12-21", "2026-12-25"], ["gelecek pazartesi ile cuma Deniz 10-18"]],
    ["kart", ["2026-12-22", "2026-12-23"], ["Gelecek salı Deniz'i 10-18, çarşamba 12-20 yaz"]],
    // Mesajda kesin bir gün varsa yalın olanı da sorulmaz (şüphede kart)
    ["kart", ["2026-12-18", "2026-12-22"], ["Cuma Ayşe 10-18, gelecek salı Deniz 12-20"]],
    // Hafta ya da gün daha önce konuşuldu (asistanın "hangi gün?" sorusu da sayılır)
    ["kart", ["2026-12-21", "2026-12-22"], ["Gelecek haftanın vardiyasını yazacağız", "Kim, hangi gün?", "Deniz pazartesi ve salı 10-18"]],
    ["kart", ["2026-12-15"], ["Bu haftanın vardiyasını düzeltelim", "Kim, hangi gün?", "Ayşe salı 10-18"]],
    ["kart", ["2026-12-21"], ["Haftaya vardiyasını yazalım", "Kimin?", "Deniz", "Hangi gün?", "pazartesi", "Saat?", "10-18"]],
    ["kart", ["2026-12-18"], ["Gelecek haftanın vardiyasını yazacağız", "Kim, hangi gün?", "Deniz cuma 10-18"]],
    ["kart", ["2026-12-18"], ["Vardiyayı yazalım", "Kim, hangi gün?", "Deniz cuma 10-18"]],
    // Sorudan sonraki ilk mesaj yanıttır, ne yazılırsa yazılsın
    ...["ilk cuma", "ikinci cuma", "cuma, bugün", "bugünkü cuma", "diğer cuma", "25'i cuma", "cuma", "ilki", "bugün", "bu cuma", "evet"].map((y): [Beklenen, string[], string[]] => ["kart", ["2026-12-18"], ["Deniz cuma 10-18", `Hangi cuma?\n\n${DAY_Q}`, y]]),
    ["kart", ["2026-12-18"], ["Deniz cuma 10-18", `Hangi cuma?\n\n${DAY_Q}`, "ilk cuma", "Anlayamadım, bugün mü?", "ilk cuma dedim"]],
    ["kart", ["2026-12-18"], ["Deniz cuma 10-18", `Hangi cuma?\n\n${DAY_Q}`, "cuma", "Anlayamadım.", "cuma dedim"]],
    ["kart", ["2026-12-15"], ["Deniz pazartesi, salı 10-18", `Hangi hafta?\n\n${WEEK_Q}`, "salı"]],
    ["kart", ["2026-12-18"], ["Deniz cuma 10-18", `Hangi cuma?\n\n${DAY_Q}`, "cuma", `Hangi şube?\n\n${questionLine(BRANCH)}`, "Tuzla, cuma"]],
    // Düzeltmede ve aynı güne ikinci kişide sorulmaz
    ["kart", ["2026-12-18"], ["Deniz cuma 10-18", `Hangi cuma?\n\n${DAY_Q}`, "ilki", CARD_LINE, "cuma 12-20 olsun"]],
    ["kart", ["2026-12-18"], ["Deniz cuma 10-18", `Hangi cuma?\n\n${DAY_Q}`, "ilki", CARD_LINE, "saati 12-20 yap", CARD_LINE, "cumayı 14-22 yap"]],
    ["kart", ["2026-12-18"], ["Deniz cuma 10-18", `Hangi cuma?\n\n${DAY_Q}`, "ilki", CARD_LINE, "Veli'yi de cuma yaz"]],
    ["kart", ["2026-12-18"], ["Deniz'in cumasını sonra konuşuruz", "Peki.", "Deniz'i cuma 10-18 yap"]],
    // İşaret satırını göndermeyen eski sekme: asistanın kendi cümlesi sayılır, soru dönmez
    ...["bugün", "ilki", "cuma", "cuma işte"].map((y): [Beklenen, string[], string[]] => ["kart", ["2026-12-18"], ["Deniz cuma 10-18", "Hangi cuma: bugün mü (18 Aralık), gelecek hafta mı (25 Aralık)?", y]]),
    ["kart", ["2026-12-18"], ["Deniz cuma 10-18", "Bugün 18.12.2026 mı, 25.12.2026 mı?", "cuma"]],
    ["kart", ["2026-12-18"], ["Deniz cuma 10-18", "Haftayı seçin.", "cuma"]],
    // Kısa gün adları; "geçen haftaki saatlerle" listede olmayan söz
    ["soru", ["2026-12-18"], ["Cum Ayşe 10-18"]],
    ["soru", ["2026-12-21"], ["Pzt Ayşe 10-18"]],
    ["kart", ["2026-12-18"], ["Cuma Ayşe'yi geçen haftaki saatlerle yaz"]],
    ["kart", ["2026-12-11"], ["Geçen haftanın cuma vardiyasını düzelt, Ayşe 10-18"]],
    ["kart", ["2026-12-11"], ["Geçen hafta Ayşe cuma 10-18 çalışmıştı, yaz"]],
    // "Sal", "Per" ve "Paz" başka sözle karışır: gün sayılmaz
    ["kart", ["2026-12-17"], ["Per Ayşe 10-18"]],
    // Olağan yalın gün
    ...["cuma Ayşe 10-18", "CUMA Ayşe 10-18", "cumaya Ayşe 10-18", "Cuma'ya Ayşe 10.00 - 18.00", "Cuma günü Ayşe 9.30-17.30", "cum Ayşe 10-18", "Deniz'i cuma yap"].map((y): [Beklenen, string[], string[]] => ["soru", ["2026-12-18"], [y]]),
    ["soru", ["2026-12-15"], ["SALI Ayşe 10-18"]],
    ["soru", ["2026-12-16"], ["çar Ayşe 10-18"]],
    ["kart", ["2026-12-19"], ["cumartesi Ayşe 10-18"]],
    ...["18.12 cuma", "18 Aralık cuma", "18/12 cuma", "ayın 18'i cuma", "bu cuma", "gelecek cuma", "haftaya cuma"].map((y): [Beklenen, string[], string[]] => ["kart", ["2026-12-18"], [`${y} Ayşe 10-18`]]),

    // Koşul 1: önceki sade mesaj isteğe eklenir; listede olmayan tek söz ya da araya giren kart ve soru keser
    ["soru", ["2026-12-18"], ["Deniz'i cuma yaz", "Saat kaçtan kaça?", "12-20", "Hangi şube?", "Tuzla"]],
    ["kart", ["2026-12-18"], ["Deniz'i cuma yaz", "Saat kaçtan kaça?", "12-20", "Hangi şube?", "Tuzla", "Not ekleyeyim mi?", "hayır"]],
    ["soru", ["2026-12-18"], ["Deniz cuma 10-18", "Not ekleyeyim mi?", "saati 12-20 yap"]],
    ["kart", ["2026-12-18"], ["Deniz cuma 10-18", CARD_LINE, "saati 12-20 yap"]],
    // Koşul 2: zaman konuşmanın neresinde, hangi konuda geçerse geçsin kart
    ["kart", ["2026-12-25"], ["Gelecek cuma için vardiya yazacağız", "Kimi, hangi saatlerde?", "Deniz cuma 12-20"]],
    ["kart", ["2026-12-18"], ["Bu cumanın vardiyasını düzeltelim", "Kimi?", "Deniz cuma 12-20"]],
    ["kart", ["2026-12-25"], ["25 Aralık cuma vardiyasını yazalım", "Kimi?", "Deniz cuma 12-20"]],
    ["kart", ["2026-12-18"], ["Bugünün vardiyasını düzeltelim", "Kimi?", "Deniz cuma 12-20"]],
    ["kart", ["2026-12-18"], ["Bu hafta ciro ne kadar?", "84.000 ₺.", "Deniz'i cuma 12-20 yaz"]],
    ["kart", ["2026-12-18"], ["Bu hafta ciro ne kadar?", "84.000 ₺.", "Süt ne kadar kaldı?", "12 litre.", "Deniz'i cuma 10-18 yaz"]],
    ["kart", ["2026-12-18"], ["Yarın kim açıyor?", "Can.", "Süt ne kadar kaldı?", "12 litre.", "Deniz'i cuma 10-18 yaz"]],
    ["kart", ["2026-12-18"], ["Yarın kim açıyor?", "Can.", "Süt ne kadar kaldı?", "12 litre.", "Kasa tuttu mu?", "Evet.", "Deniz'i cuma 10-18 yaz"]],
    ["soru", ["2026-12-18"], ["Ciro ne kadar?", "84.000 ₺.", "Deniz'i cuma 12-20 yaz"]],
    ["kart", ["2026-12-23"], ["Gelecek haftanın vardiyasını yazacağız", "Kim?", "Deniz pazartesi 10-18", CARD_LINE, "Can salı 12-20", CARD_LINE, "Veli çarşamba 10-18"]],
    ["kart", ["2026-12-25"], ["Gelecek cuma Deniz 10-18", "Hangi şube?", "Tuzla", CARD_LINE, "Not ekle", CARD_LINE, "Hayır, cuma 12-20"]],
    ["kart", ["2026-12-22"], ["Gelecek cuma Deniz 10-18", "Hangi şube?", "Tuzla", CARD_LINE, "Not ekle", CARD_LINE, "Veli salı 12-20"]],
    // … sorulmuş soru ve açılmış kart da: sonraki düzeltme, ikinci kişi ve başka gün sorulmaz
    ...["Hayır, cuma 14-22 yaz", "yok, Deniz cuma 12-20", "cuma 12-20", "cuma 12'de başlasın", "cuma 12-20 olacaktı", "Veli'yi de cuma 12-20 yap"].map((y): [Beklenen, string[], string[]] => ["kart", ["2026-12-18"], ["Deniz cuma 12-20", `Hangi cuma?\n\n${DAY_Q}`, "Bugün Cuma (18 Aralık 2026)", CARD_LINE, y]]),
    ["kart", ["2026-12-18"], ["Deniz cuma 10-18", `Hangi cuma?\n\n${DAY_Q}`, "ilki", CARD_LINE, "Ayşe cumartesi 10-18", CARD_LINE, "Can cumartesi 12-20", CARD_LINE, "cuma 14-22 yaz"]],
    ["kart", ["2026-12-15"], ["Deniz pazartesi, salı 10-18", `Hangi hafta?\n\n${WEEK_Q}`, "ilki", CARD_LINE, "salı 12-20 olsun"]],
    ["kart", ["2026-12-22"], ["Deniz cuma 10-18", `Hangi cuma?\n\n${DAY_Q}`, "ilki", CARD_LINE, "Veli salı 10-18", `Hangi salı?\n\n${TUESDAY_Q}`, "ilki", CARD_LINE, "salı 12-20 olsun"]],
    ["kart", ["2026-12-18"], ["Deniz cuma 10-18", `Aşağıdan birini seçin.\n\n${DAY_Q}`, "fark etmez"]],
    ["kart", ["2026-12-22"], ["Kaya'yı cuma 10-18 yap", `Hangi cuma?\n\n${DAY_Q}`, "ilki", CARD_LINE, "Deniz'i salı 12-20 yap"]],
    ["kart", ["2026-12-16"], ["Deniz pazartesi, salı 10-18", `Hangi hafta?\n\n${WEEK_Q}`, "ilki", CARD_LINE, "Can'ı çarşamba 12-20 yap"]],
    ["kart", ["2026-12-15", "2026-12-18"], ["Deniz cuma 10-18", `Hangi cuma?\n\n${DAY_Q}`, "ilki", CARD_LINE, "Veli salı ve cuma 10-18"]],
    ["kart", ["2026-12-22"], ["Kaya'yı cuma 10-18 yap", `Hangi cuma?\n\n${DAY_Q}`, "Bugün Cuma (18 Aralık 2026)", CARD_LINE, "Deniz'i salı 12-20 yap"]],
    ["kart", ["2026-12-21"], ["Kaya'yı cuma 10-18 yap", `Hangi cuma?\n\n${DAY_Q}`, "Bugün Cuma (18 Aralık 2026)", CARD_LINE, "Deniz'i salı 12-20 yap", CARD_LINE, "Veli'yi çarşamba 10-18 yap", CARD_LINE, "Can'ı pazartesi 10-18 yap"]],
    // … asistanın cümlesi de: günü ya da haftayı andıysa kart, anmadıysa soru
    ...["Cuma günü saat kaçtan kaça çalışsın?", "Cuma günü 10-18 mi, 12-20 mi?", "Bu haftanın toplamına da bakayım mı?", "Deniz'i cuma için hangi şubeye yazayım: Tuzla mı, Marina mı?", "18 Aralık Cuma günü saat kaçtan kaça?"].flatMap((q): [Beklenen, string[], string[]][] => [
      ["kart", ["2026-12-18"], ["Deniz'i cuma yaz", q, "12-20"]],
      ["kart", ["2026-12-25"], ["Deniz'i cuma yaz", q, "12-20"]],
    ]),
    ["soru", ["2026-12-18"], ["Deniz'i cuma yaz", "Saat kaçtan kaça çalışsın?", "12-20"]],
    ["soru", ["2026-12-25"], ["Deniz'i cuma yaz", "Saat kaçtan kaça çalışsın?", "12-20"]],
    ["kart", ["2026-12-18"], ["Ciro ne kadar?", "84.000 ₺. Bu haftanın toplamına da bakayım mı?", "Deniz'i cuma 10-18 yaz"]],
    ...["Hangi hafta?", "Hangi cuma?", "“Cuma” hangi gün?", "Bugün mü, gelecek hafta mı?", "Bugünkü cuma mı, haftaya mı?", "Bu hafta mı gelecek hafta mı?", "18 Aralık mı, 25 Aralık mı?"].map((q): [Beklenen, string[], string[]] => ["kart", ["2026-12-18"], ["Deniz'i cuma yaz", q, "ilki"]]),
    ["kart", ["2026-12-18"], ["Deniz'i cuma yaz", `Cuma için hangi şubeye yazayım?\n\n${questionLine(BRANCH)}`, "Tuzla"]],
    ["kart", ["2026-12-18"], ["Deniz'i cuma yaz", `18 Aralık Cuma için hangi şubeye yazayım?\n\n${questionLine(BRANCH)}`, "Tuzla"]],
    ["kart", ["2026-12-18"], ["Cuma ciro ne oldu?", "11 Aralık Cuma 9.000 ₺.", "Deniz'i cuma 10-18 yaz"]],
    // Yinelenen gün ve tireli tarih
    ...["Her hafta cuma kasa sayımı hatırlat", "Cuma günleri kasa sayımı hatırlat", "Cumaları kasa sayımı hatırlat", "Her cuma kasa sayımı hatırlat", "haftada bir cuma günü kasa sayımı hatırlat", "18-12-2026 cuma Deniz 12-20"].map((y): [Beklenen, string[], string[]] => ["kart", ["2026-12-18"], [y]]),
    ["kart", ["2026-12-18"], ["Cuma kim var?", "Can.", "Cumaları kasa sayımı hatırlat"]],
    // Bugünü söyleyen öteki sözler, önceki mesajdaki günü belirsiz saydırmaz
    ...["bu akşam", "bu sabah", "bu gece", "akşama", "şimdi", "bugün"].map((y): [Beklenen, string[], string[]] => ["kart", ["2026-12-18"], ["Cuma kim var?", "Can.", `Deniz'i ${y} 10-18 yaz`]]),
  ];
  const run = (today: string, past: boolean, rows: [Beklenen, string[], string[]][]) => {
    for (const [beklenen, dates, texts] of rows) assert.equal(weekAmbiguity({ turns: said(...texts), dates, today, past, names: PEOPLE }) ? "soru" : "kart", beklenen, texts.join(" | "));
  };
  run(TODAY, true, fri);
  run(TODAY, false, [
    ["kart", ["2026-12-18"], ["Cuma kim var?", "Can.", "bugün için internet faturası hatırlat"]],
    ["soru", ["2026-12-25"], ["cuma için internet faturası hatırlat"]],
    ["kart", ["2026-12-18"], ["Bu hafta hangi faturaları ödeyeceğim?", "İnternet.", "Cumaya elektrik faturasını hatırlat"]],
    ["kart", ["2026-12-25"], ["Gelecek hafta hangi ödemeler var?", "İnternet.", "Cumaya elektrik faturasını hatırlat"]],
  ]);
  // Çarşamba: salı dündür. Pazar: pazartesi yarındır
  run("2026-12-16", true, [["kart", ["2026-12-15"], ["Salı kasa tuttu mu?", "Evet.", "Ayşe'ye dün 10-18 yaz"]]]);
  run("2026-12-20", true, [["kart", ["2026-12-21"], ["Pazartesi ciro ne oldu?", "9.000 ₺.", "Yarın Ayşe 10-18"]]]);
});

test("ay sınırı, tablo: yalnız sade ödeme isteğinde; dönem ya da tekrar konuşmada geçtiyse kart", () => {
  const rent = "5 Ocak'ta depo kirası 12.000 hatırlat";
  const rentCard = "Kart hazır.\n\n[Onay kartı: Hatırlatıcı eklenecek: Depo kirası — yapıldı]";
  const rows: [Beklenen, string[]][] = [
    ["soru", [rent]],
    ["soru", ["5 Ocak'ta SGK primi 18.000 hatırlat"]],
    // Koşul 2: dönem ya da tekrar konuşmanın neresinde geçerse geçsin kart
    ["kart", ["Bu ay ciro ne kadar?", "310.000 ₺.", rent]],
    ["kart", ["Aylık ciro tablosu lazım", "Ay sonu ekranında.", rent]],
    ["kart", [rent, `Her ay mı?\n\n${MONTH_Q}`, "Ocak 2027 ve sonraki her ay", rentCard, "SGK primi için 5 Ocak'ta hatırlatıcı olsun"]],
    ["kart", ["Her ay 5'inde kira 12.000 hatırlat", rentCard, "5 Ocak'ta SGK primi 18.000 hatırlat"]],
    ["kart", [rent, `Her ay mı?\n\n${MONTH_Q}`, "ilki", rentCard, "5 Ocak'ta kira ve aidat hatırlat"]],
    ["kart", [rent, `Her ay mı?\n\n${MONTH_Q}`, "Ocak 2027 ve sonraki her ay", rentCard, "Marina'nın kirasını da 5 Ocak'a ekle, 30.000"]],
    // Kullanıcı tekrarı söyledi: kaç düzeltme gelirse gelsin sorulmaz
    ["kart", ["Her ay 5'inde kira 12.000 hatırlat", "Hangi şube?", "Tuzla", rentCard, "tutarı 13.000 yap", rentCard, "gününü 6 Ocak yap"]],
    ["kart", ["Her ayın 5'inde depo kirası 12.000 hatırlat", "Hangi şube?", "Tuzla", rentCard, "tutarı 13.000 yap", rentCard, "3 gün önce hatırlatsın"]],
    ["kart", ["Her ay 5'inde kira 12.000 hatırlat", rentCard, "kira tutarını 13.000 yap"]],
    ["kart", ["Her ay 5'inde kira 12.000 hatırlat", "Hangi şube?", "Tuzla'nın kirası"]],
    // Soru soruldu: yanıt ne olursa olsun yinelenmez
    ["kart", [rent, `Her ay mı?\n\n${MONTH_Q}`, "ilki", "Hangi şube?", "Tuzla", rentCard, "tutarı 26.000 yap"]],
    ["kart", [rent, `Her ay mı?\n\n${MONTH_Q}`, "Ocak 2027 ve sonraki her ay", "Hangi şube?", "Tuzla", rentCard, "tutarı 26.000 yap", rentCard, "gününü 6 Ocak yap"]],
    ["kart", [rent, `Her ay mı?\n\n${MONTH_Q}`, "kira işte", rentCard, "kirayı 26.000 yap"]],
    // Eski sekme: işaret satırı yok
    ...["evet", "ilki", "ikincisi", "tamam ilk seçenek"].map((y): [Beklenen, string[]] => ["kart", [rent, "Her ay mı hatırlatayım, yalnız bir kez mi?", y]]),
    ["kart", [rent, "Her ay mı hatırlatayım, yalnız bir kez mi?", "evet", "Her ay mı, tek sefer mi?", "ilki"]],
    // Düzeltme, hangi fiille yazılırsa yazılsın
    ...["Hayır, kirayı 13.000 yaz", "yok, kira 13.000", "kira 13 bin, yanlış yazmışım", "kiranın tutarı 13.000 olacaktı"].map((y): [Beklenen, string[]] => ["kart", [rent, `Her ay mı?\n\n${MONTH_Q}`, "Ocak 2027 ve sonraki her ay", rentCard, y]]),
    // Koşul 1: önceki sade mesaj isteğe eklenir; listede olmayan tek söz ya da araya giren kart ve soru keser
    ["soru", [rent, "Hangi şube?", "Tuzla"]],
    ["kart", [rent, "Hangi şube?", "Tuzla", "Kaç gün önce hatırlatayım?", "3"]],
    ["kart", [rent, "Hangi şube?", "Tuzla", "Kaç gün önce hatırlatayım?", "3", "Not ekleyeyim mi?", "hayır"]],
    ["soru", [rent, "Not ekleyeyim mi?", "tutarı 13.000 yap"]],
    ["kart", [rent, rentCard, "tutarı 13.000 yap"]],
    ["kart", [rent, "Hangi şube?", "Tuzla, her ay"]],
    ["kart", [rent, `Hangi şube?\n\n${questionLine(BRANCH)}`, "Tuzla"]],
    ["kart", [rent, `Aşağıdan birini seçin.\n\n${MONTH_Q}`, "fark etmez"]],
    ["kart", ["Her ay yapılacaklar için hatırlatıcı kur", "Hangi iş?", "Kasa sayımı", "Kaçında?", "Vazgeçtim", "Peki.", rent]],
    ["kart", ["Her ay için hatırlatıcı kur", "Ne için?", "kira 12.000, 5 Ocak"]],
    ["kart", ["Her ay 5'inde kira 12.000 hatırlat", "Hangi şube?", "Tuzla", rentCard, "3 gün önce hatırlat", rentCard, "kirayı 13.000 yap"]],
    // Asistan "her ay" ya da "aylık" dediyse kart, demediyse soru
    ["soru", ["Depo kirasını hatırlat", "Tutarı ne kadar, ilk ödeme hangi gün?", "12.000, 5 Ocak"]],
    ["kart", ["Depo kirasını hatırlat", "Her ayın kaçında ödeniyor ve tutarı ne?", "5'i, 12.000"]],
    ["kart", ["Depo kirasını hatırlat", "Aylık tutarı ne kadar, ilk ödeme hangi gün?", "12.000, 5 Ocak"]],
    ...["Her ay mı?", "Bir kez mi, her ay mı?", "Her ay tekrar etsin mi?", "Tek seferlik mi?"].map((q): [Beklenen, string[]] => ["kart", [rent, q, "evet"]]),
    // Eksik sözler
    ...["Ocak ayının kirasını 5 Ocak'ta hatırlat", "Ocak kirasını ayın 5'inde hatırlat", "2027 Ocak kirasını hatırlat", "Kira 5 Ocak, sonraki aylarda da", "Kira her 5'inde 12.000", "Kira aydan aya 12.000, 5 Ocak", "Kira 5 Ocak, tek ödeme", "Ocak için kirayı 5 Ocak'ta hatırlat", "Kirayı Ocak, Şubat ve Mart hatırlat", "Kira 5 Ocak, devamlı", "Kirayı yıl boyunca hatırlat", "Bundan sonra kirayı 5 Ocak'ta hatırlat", "Kira 5 Ocak, periyodik"].map((x): [Beklenen, string[]] => ["kart", [x]]),
    ["soru", ["5 Ocak kira 12.000 hatırlat"]],
    ...["bir seferliğine", "bu seferlik", "1 kez", "tek kez", "önümüzdeki ay", "gelecek ay", "tek seferlik", "bir kez", "bir kereliğine", "bir defalık"].map((x): [Beklenen, string[]] => ["kart", [`${x} depo kirası 12.000 hatırlat, 5 Ocak`]]),
    // Listede olmayan söz ("bu Ayşe'nin")
    ["kart", ["Bu Ayşe'nin maaşı, 5 Ocak'ta hatırlat"]],
    // Ödeme konuşmada hiç geçmedi: şüphede kart
    ["kart", ["5 Ocak'ta ev sahibine 12.000 hatırlat"]],
  ];
  for (const [beklenen, texts] of rows) assert.equal(monthAmbiguity({ turns: said(...texts), month: "2027-01", names: BRANCHES }) ? "soru" : "kart", beklenen, texts.join(" | "));
  // Hangi hatırlatıcıda: türü ya da ödeme türündeki başlığı; "kiracı", "kiralık" ve "kiraz" değil
  for (const [tur, baslik] of [["kira", "Depo"], ["maas", "Deniz"], ["odeme", "SGK primi"], ["odeme", "Site aidatı"], ["fatura", "Yazılım aboneliği"], ["odeme", "Depo kirası"], ["vergi", "SGK"], ["odeme", "Kiralar"]]) assert.equal(paidMonthly(tur, baslik), true, baslik);
  for (const [tur, baslik] of [["diger", "Kiracıyla görüşme"], ["odeme", "Kiracı depozitosu"], ["diger", "Kiralık makine teslimi"], ["odeme", "Kiralık makine"], ["odeme", "Kiraz alımı"], ["diger", "Kira sözleşmesini imzala"], ["odeme", "Tabela taksiti"]]) assert.equal(paidMonthly(tur, baslik), false, baslik);
});

test("netleştirme derlemi: belirsiz olmayan 192 istekte kart; olağan belirsiz istekte soru, yanıttan sonra yinelenmez", () => {
  const asked: string[] = [];
  let count = 0;
  for (const { today, past, rows } of CLEAR_DAYS) {
    for (const [dates, ...texts] of rows) {
      count++;
      if (weekAmbiguity({ turns: said(...texts), dates, today, past, names: PEOPLE })) asked.push(texts.join(" | "));
    }
  }
  for (const texts of CLEAR_PAYMENTS) {
    count++;
    if (monthAmbiguity({ turns: said(...texts), month: "2027-01", names: BRANCHES })) asked.push(texts.join(" | "));
  }
  assert.deepEqual([count, asked], [192, []]);

  assert.deepEqual([PLAIN_DAYS.length, PLAIN_PAYMENTS.length], [16, 6]);
  const answers = (q: Question) => [...q.options.map((o) => o.value), "ilki", "ikincisi", "evet", "bugün", "her ay"];
  for (const [today, dates, text, first, second] of PLAIN_DAYS) {
    const ask = (...texts: string[]) => weekAmbiguity({ turns: said(...texts), dates, today, past: true, names: PEOPLE });
    const q = ask(text);
    assert.ok(q, text);
    assert.deepEqual(q.options.map((o, i) => o.value.includes([first, second][i])), [true, true], text);
    for (const y of answers(q)) for (const reply of [`Hangisi?\n\n${questionLine(q)}`, "Bugün mü, gelecek hafta mı?"]) assert.equal(ask(text, reply, y), null, `${text} | ${y}`);
    for (const reply of [CARD_LINE, `Hangisi?\n\n${questionLine(q)}`]) assert.equal(ask(text, reply, text), null, `${text} | yeniden`);
  }
  for (const text of PLAIN_PAYMENTS) {
    const ask = (...texts: string[]) => monthAmbiguity({ turns: said(...texts), month: "2027-01", names: BRANCHES });
    const q = ask(text);
    assert.ok(q, text);
    for (const y of answers(q)) for (const reply of [questionLine(q), "Her ay mı?"]) assert.equal(ask(text, reply, y), null, `${text} | ${y}`);
    assert.equal(ask(text, questionLine(q), text), null, `${text} | yeniden`);
  }
});

test("sade istek: adlar araca verilenden gelir; zaman söyleyen başlık ve listede olmayan tek söz kart açtırır", () => {
  const day = (text: string, names: string[], past = true) => (weekAmbiguity({ turns: said(text), dates: ["2026-12-18"], today: TODAY, past, names }) ? "soru" : "kart");
  assert.equal(day("Vera cuma 10-18", ["Vera"]), "soru");
  assert.equal(day("Vera'yı cuma 10-18 yaz", ["Vera Günay Yılmaz"]), "soru");
  assert.equal(day("Vera cuma 10-18", []), "kart");
  assert.equal(day("Vera cuma 10-18 fazla mesai", ["Vera"]), "kart");
  // Yalın sayı gün olabilir ("cuma 18"); saat aralığı ve tutar değildir
  for (const t of ["Vera cuma 18", "Vera cuma 18.12", "Vera cuma 21-27", "Vera cuma 18/12 10-18", "Vera cuma 18'i 10-18"]) assert.equal(day(t, ["Vera"]), "kart", t);
  for (const t of ["Vera cuma 10:30-18:45", "Vera cuma 09.00–18.00", "Vera cuma 10'dan 18'e"]) assert.equal(day(t, ["Vera"]), "soru", t);
  // Hatırlatıcının başlığı: kendi sözleri sadedir, zaman söylüyorsa değildir
  assert.equal(day("Cuma noter randevusu hatırlat", ["Noter randevusu"], false), "soru");
  assert.equal(day("cumaya noter randevusunu 1.500 TL hatırlat", ["Noter randevusu"], false), "soru");
  for (const [t, title] of [["Her cuma kasa sayımı hatırlat", "Her cuma kasa sayımı"], ["15 günde bir cuma günü kasa sayımı hatırlat", "15 günde bir kasa sayımı"], ["Yılbaşı cuma kapalıyız hatırlat", "Yılbaşı kapalıyız"], ["Cuma hafta kapanışı hatırlat", "Hafta kapanışı"]]) assert.equal(day(t, [title], false), "kart", t);
  // İki haftaya yayılan günlerde hiçbir seçenek doğru olmazdı; haftanın içinde kalanda soru
  const days = (text: string, dates: string[]) => (weekAmbiguity({ turns: said(text), dates, today: TODAY, past: true, names: PEOPLE }) ? "soru" : "kart");
  assert.equal(days("Deniz cumartesi, pazar, pazartesi 10-18", ["2026-12-19", "2026-12-20", "2026-12-21"]), "kart");
  assert.equal(days("Deniz cuma ve pazartesi 10-18", ["2026-12-18", "2026-12-21"]), "kart");
  assert.equal(days("Deniz pazartesi ve salı 10-18", ["2026-12-21", "2026-12-22"]), "soru");
  // Her ay sorusunda tutar, "5 Ocak" ve "ayın 5'i"; ikinci tarih ve yıl belli bir dönemdir
  const pay = (text: string) => (monthAmbiguity({ turns: said(text), month: "2027-01", names: BRANCHES }) ? "soru" : "kart");
  for (const t of ["Tuzla kirası 30.000, 5 Ocak", "Marina'nın kirasını ayın 5'inde hatırlat", "kira 12 bin TL 5 Ocak'a ekle", "SGK ve aidatı 31 Ocak'ta hatırlat"]) assert.equal(pay(t), "soru", t);
  for (const t of ["1 Ocak ve 1 Şubat kirasını hatırlat", "Ocak 2027 kirası 5 Ocak", "2027 kirasını 5 Ocak'ta hatırlat", "kira 5", "cuma kirayı hatırlat", "5 Ocak'ta 12.000 hatırlat", "kirayı 5 Ocak'ta 10-12 hatırlat"]) assert.equal(pay(t), "kart", t);
  // Önceki konuşmada dönemin adı da yeter
  assert.equal(monthAmbiguity({ turns: said("Ocak kirası belli mi?", "Evet, 12.000 ₺.", "5 Ocak'ta depo kirası 12.000 hatırlat"), month: "2027-01", names: BRANCHES }), null);
});

test("kaynak: işlemlerde belirsizlik hep seçenekli sorudur; düz metinle 'kullanıcıya sor' kalmadı", () => {
  for (const f of ["preview.ts", "resolve.ts", "shift-week.ts", "receipt.ts"]) {
    const src = read(`src/server/assistant-ops/${f}`);
    const plain = [...src.matchAll(/new ToolInputError\(([^\n]*)/g)].map((m) => m[1]).filter((t) => /kullanıcıya[^.]*sor|hangisi olduğunu/i.test(t));
    assert.deepEqual(plain, [], f);
  }
});

// ---------------------------------------------------------------- Akış, geçmiş, düğmeler

type Msg = Anthropic.Beta.Messages.BetaMessage;
type Block = Msg["content"][number];
const usage = { input_tokens: 100, output_tokens: 10, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
const toolUse = (name: string, input: unknown): Block => ({ type: "tool_use", id: "t1", name, input }) as Block;
const text = (t: string): Block => ({ type: "text", text: t, citations: null }) as Block;

test("uç: belirsizlikte kart yerine `question` olayı akar; asistana metin hata sonucu olarak gider; konuşma netleştirmeye verilir", async () => {
  const sent: { messages: { content: unknown }[] }[] = [];
  const client: AssistantClient = {
    beta: {
      messages: {
        stream(params, options) {
          sent.push(structuredClone(params) as never);
          const first = sent.length === 1;
          return scriptedStream(
            scriptedMessage({ content: [first ? toolUse("zayi_ikram_ekle", { tur: "zayi", urun: "Latte", miktar: 1 }) : text("Hangi şube?")], stop_reason: first ? "tool_use" : "end_turn", usage }),
            { signal: options.signal },
          );
        },
      },
    },
  };
  let seen: OpToolContext | null = null;
  const tools = opTools({
    plan: async (_name, _input, ctx) => {
      seen = ctx;
      throw new QuestionError("Panelde “Tümü” seçili; kullanıcıya sor (Tuzla, Marina).", BRANCH);
    },
  });
  const deps: AssistantDeps = {
    enabled: () => true,
    sameOrigin: () => true,
    user: async () => ({ id: 7, role: "admin" }),
    status: async () => ({ state: "on", usedToday: 0, cap: 60 }),
    start: async () => 1,
    finish: async () => {},
    setup: async () => ({ client, tools, toolCtx: { base: "", now: new Date() }, context: "C", scoped: (fn) => fn() }),
  };
  const history = said("Merhaba", "Buyurun");
  const body = JSON.stringify({ message: "1 latte döküldü", history });
  const res = await handleAssistantPost(new Request("https://ladmin.laffogato.net/api/asistan", { method: "POST", headers: { "content-type": "application/json" }, body }), deps);
  const r = eventReader();
  const events = [...r.push(await res.text()), ...r.end()];
  assert.deepEqual(events.filter((e) => e.type === "question"), [{ type: "question", question: BRANCH }]);
  assert.equal(events.some((e) => e.type === "card"), false);
  assert.equal(events.at(-1)?.type, "done");
  assert.deepEqual(seen!.turns, [...history, { role: "user", text: "1 latte döküldü" }]);
  assert.equal(seen!.cards!.count, 0, "kart hakkı harcanmaz");
  const result = (sent[1].messages.at(-1)!.content as { type: string; is_error?: boolean; content: string }[])[0];
  assert.equal(result.is_error, true);
  assert.match(result.content, /Tuzla, Marina/);
});

test("araç: durdurulan yanıtta soru ekrana konmaz", async () => {
  const stop = new AbortController();
  const questions: Question[] = [];
  const [tool] = opTools({
    plan: async () => {
      stop.abort();
      throw new QuestionError("Sor", BRANCH);
    },
  });
  await assert.rejects(tool.run({ urun: "Latte" }, { base: "", now: new Date(), user: { id: 7, role: "admin" }, emitCard: () => {}, emitQuestion: (q: Question) => questions.push(q), cards: { count: 0 }, signal: stop.signal } as OpToolContext), QuestionError);
  assert.deepEqual(questions, []);
});

test("tarayıcı: soru olayı doğrulanır; geçmişe kısa satırı gider; cihazdaki geçmişte yalnız görünen metin", () => {
  const r = eventReader();
  const events: AssistantEvent[] = r.push(`${JSON.stringify({ type: "question", question: BRANCH })}\n${JSON.stringify({ type: "question", question: { field: "x" } })}\n`);
  assert.deepEqual(events, [{ type: "question", question: BRANCH }], "biçimi bozuk soru atlanır");
  const messages: ChatMessage[] = [
    { role: "user", text: "1 latte döküldü" },
    { role: "assistant", text: "Hangi şube?", question: BRANCH },
  ];
  assert.equal(historyForRequest(messages)[1].text, "Hangi şube?\n\n[Seçenekli soru: Hangi şube? Tuzla / Marina]");
  // Sorusuz yanıtın geçmişi değişmez
  assert.equal(replyText({ text: "Merhaba" }), "Merhaba");
  assert.deepEqual(toStored(messages)[1], { role: "assistant", text: "Hangi şube?" });
});

test("düğmeler: seçenekler yanıtın altında ≥ 44 px düğme; takip önerilerinin çıktısı değişmedi; yanıt serbestse söylenir", () => {
  const html = renderToStaticMarkup(createElement(QuestionChips, { question: BRANCH, onPick: () => {} }));
  assert.match(html, /<ul aria-label="Hangi şube\?"[^>]*data-component="question">/);
  assert.equal((html.match(/<button type="button"/g) ?? []).length, 2);
  assert.match(html, /max-lg:min-h-11/);
  assert.match(html, />Tuzla<.*>Marina</);
  assert.doesNotMatch(html, /adını yazın/);
  assert.match(renderToStaticMarkup(createElement(QuestionChips, { question: { ...BRANCH, free: true }, onPick: () => {} })), /Aradığınız burada yoksa adını yazın\./);
  assert.equal(renderToStaticMarkup(createElement(QuestionChips, { question: { field: "baslik", text: "Adı ne olsun?", options: [], free: true }, onPick: () => {} })), "");
  // Dokununca seçeneğin değeri gider
  const picked: string[] = [];
  type Node = { type: unknown; props: { children?: unknown; onClick?: () => void; items?: unknown } };
  const buttons = (n: unknown): Node[] => {
    if (Array.isArray(n)) return n.flatMap(buttons);
    if (!n || typeof n !== "object" || !("props" in n)) return [];
    const node = n as Node;
    if (typeof node.type === "function") return buttons((node.type as (p: unknown) => unknown)(node.props));
    return node.type === "button" ? [node] : buttons(node.props.children);
  };
  // Bileşen kancayla çizilir (metin kataloğu): ağaç bir çizimin içinde gezilir
  const Bas = () => {
    for (const b of buttons(createElement(QuestionChips, { question: { ...BRANCH, options: [{ label: "Tuzla", value: "Tuzla şubesi" }] }, onPick: (v) => picked.push(v) }))) b.props.onClick!();
    return null;
  };
  renderToStaticMarkup(createElement(Bas));
  assert.deepEqual(picked, ["Tuzla şubesi"]);
  const follow = renderToStaticMarkup(createElement(FollowupChips, { items: ["Dün kasa tuttu mu?"], onPick: () => {} }));
  assert.match(follow, /^<ul aria-label="Önerilen sorular" class="flex flex-wrap gap-2 pt-1" data-component="followups"><li class="min-w-0"><button type="button" class="inline-flex min-h-9/);
  // Arayüz: soru yalnız son yanıtın altında, kart açılınca kalkar, soru varken takip önerisi yok
  const ui = read("src/components/panel/assistant/panel-assistant.tsx");
  assert.match(ui, /i === messages\.length - 1 && !busy && x\.question \? <QuestionChips question=\{x\.question\} onPick=\{sendChip\} disabled=\{blocked\} \/>/);
  assert.match(ui, /e\.type === "question"/);
  assert.match(ui, /patchLast\(\(x\) => onReplyEvent\(x, e\)\)/);
  assert.match(ui, /patchLast\(\(m\) => failReply\(m, message, keepText\)\)/);
  assert.match(ui, /patchLast\(\(x\) => stopReply\(x\)\)/);
  assert.match(ui, /return restoreMessages\(/);
  // Faturayı tedarikçinin adı ayırmaz: numarası, tarihi ya da tutarı istenir
  assert.equal(freeAnswerText({ field: "fatura", free: true }), "Aradığınız burada yoksa numarasını, tarihini ya da tutarını yazın.");
  assert.equal(freeAnswerText({ field: "fatura" }), null);
  assert.match(renderToStaticMarkup(createElement(QuestionChips, { question: { ...BRANCH, field: "fatura", free: true }, onPick: () => {} })), /numarasını, tarihini ya da tutarını yazın\./);
});

test("son yanıt: soru, kart, bitiş, hata, Durdur ve sekmeden geri yükleme", () => {
  const start: ChatMessage = { role: "assistant", text: "" };
  const play = (...events: AssistantEvent[]) => events.reduce((m, e) => onReplyEvent(m, e), start);
  const q: AssistantEvent = { type: "question", question: BRANCH };
  const done: AssistantEvent = { type: "done", reason: "end", left: 5 };
  const say = (t: string): AssistantEvent => ({ type: "text", text: t });
  // Metinsiz soruda sorunun kendisi yazılır; "Yanıt boş geldi" sayılmaz
  assert.deepEqual(play(q, done), { role: "assistant", text: "Hangi şube?", question: BRANCH });
  assert.deepEqual(play(done), { role: "assistant", text: "", failed: true, note: "Yanıt boş geldi." });
  // Metinli soruda metin kalır; düğmeler varken takip önerisi çıkmaz, seçeneksiz soruda çıkar
  const follow = "Şube?\n<takip>\nDün kasa tuttu mu?\n</takip>";
  assert.deepEqual(splitFollowups(follow).followups, ["Dün kasa tuttu mu?"]);
  assert.deepEqual(play(say("Şu"), say(follow.slice(2)), q, done), { role: "assistant", text: "Şube?", question: BRANCH });
  assert.deepEqual(play(say(follow), done).followups, ["Dün kasa tuttu mu?"]);
  // Kart açılınca aynı yanıttaki soru kalkar
  const carded = play(q, { type: "card", card: CARD }, done);
  assert.deepEqual([carded.question, carded.cards], [undefined, [{ card: CARD, status: "pending" }]]);
  // Hata: düğmeler kalkar (tur geçmişe gitmez, asistan neyin sorulduğunu bilmezdi); ret metni de atar
  const broken = play(say("Hangi şube?"), q, { type: "error", code: "server", message: "Servis yanıt vermedi." });
  assert.deepEqual([broken.question, broken.text, broken.failed, broken.note], [undefined, "Hangi şube?", false, "Servis yanıt vermedi."]);
  assert.deepEqual([play(say("Yarım"), { type: "error", code: "refusal", message: "Olmaz." }).text, failReply({ ...start, text: "x", question: BRANCH }, "Koptu.", false).question], ["", undefined]);
  // Durdur: metin gelmediyse düğmeler kalkar, geldiyse soru durur
  assert.deepEqual(stopReply(play(q)), { role: "assistant", text: "", question: undefined, note: "Durduruldu.", failed: true });
  assert.deepEqual(stopReply(play(say("Hangi şube?"), q)).question, BRANCH);
  // Araç adı yanıtı değiştirmez
  assert.equal(onReplyEvent(start, { type: "tool", name: "x", label: "Bakılıyor" } as AssistantEvent), start);
  // Sekmeden dönen sohbette soru yerindedir; bozuk soru ve mesaj düşer
  const saved = JSON.parse(JSON.stringify([{ role: "user", text: "1 latte döküldü", deep: true }, play(q, done), { role: "assistant", text: "x", question: { field: 1 } }, { role: "sistem", text: "x" }, null]));
  assert.deepEqual(restoreMessages(saved), [{ role: "user", text: "1 latte döküldü", deep: true }, { role: "assistant", text: "Hangi şube?", question: BRANCH }, { role: "assistant", text: "x" }]);
  assert.deepEqual(restoreMessages({}), []);
  // Ekran okuyucu: soru ve düğmelerin yeri; sorusuz yanıtta bugünkü duyuru
  assert.equal(answerAnnouncement("", BRANCH), "Hangi şube? Seçenekler yanıtın altında.");
  assert.equal(answerAnnouncement("Şubeyi seçin.", BRANCH), "Hangi şube? Seçenekler yanıtın altında.");
  assert.equal(answerAnnouncement("", { field: "baslik", text: "Hatırlatıcının adı ne olsun?", options: [], free: true }), "Hatırlatıcının adı ne olsun? Yanıtınızı yazın.");
  assert.deepEqual([answerAnnouncement(""), answerAnnouncement("**Ciro** [12.450 ₺](/panel). İkinci cümle.")], ["Yanıt hazır", "Yanıt hazır: Ciro 12.450 ₺."]);
  assert.match(read("src/components/panel/assistant/panel-assistant.tsx"), /setAnnounce\(\[answerAnnouncement\(split\.body, asked\), sonuc\]/);
});

// ---------------------------------------------------------------- Doğrulamanın kartı

const CARD: OpCard = {
  id: "op_1",
  tool: "hammadde_fiyati_degistir",
  title: "Süt paket fiyatı 48,00 ₺ olacak",
  subject: "Süt",
  branch: "Bütün şubeler",
  day: "18 Aralık 2026 Cuma",
  lines: [{ label: "Paket fiyatı", from: "40,00 ₺", to: "48,00 ₺" }],
  effects: [],
  warnings: [],
  undo: "Karttan 1 saat",
  undoable: true,
  note: null,
  expiresAt: "2026-12-18T10:00:00.000Z",
};

test("sonuç iletisi: tuttuysa aynı; tutmadıysa fark ve Geri al; okunamadıysa yapıldı ama doğrulanamadı", () => {
  const done = "Paket fiyatı değişti.";
  assert.equal(verifiedMessage(done, { state: "match" }, true), done);
  const diffs = ["Paket fiyatı: okunan 4,80 ₺, beklenen 48,00 ₺"];
  assert.equal(verifiedMessage(done, { state: "mismatch", diffs }, true), "Yapıldı ama beklenenle uyuşmuyor: Paket fiyatı: okunan 4,80 ₺, beklenen 48,00 ₺. Geri al'a basın ya da ilgili ekranda bakın.");
  assert.doesNotMatch(verifiedMessage(done, { state: "mismatch", diffs }, false), /Geri al'a basın/);
  assert.equal(verifiedMessage(done, { state: "unread" }, true), "Paket fiyatı değişti. Yazılan yeniden okunamadı, doğrulanamadı: ilgili ekranda bakın.");
  // Geri al'ın süresi geçtiyse olmayan düğmeye yönlendirmez: sunucunun iletisinde de, açık duran kartta da
  const mismatch = { state: "mismatch" as const, diffs };
  assert.equal(verifiedMessage(done, mismatch, "late"), "Yapıldı ama beklenenle uyuşmuyor: Paket fiyatı: okunan 4,80 ₺, beklenen 48,00 ₺. Geri alma süresi geçti; ilgili ekranda bakın.");
  const shown = { status: "done" as const, verify: "mismatch" as const, message: verifiedMessage(done, mismatch, true) };
  assert.equal(shownMessage(shown, true), shown.message);
  assert.equal(shownMessage(shown, false), verifiedMessage(done, mismatch, "late"));
  assert.equal(shownMessage({ ...shown, message: verifiedMessage(done, mismatch, false) }, false), verifiedMessage(done, mismatch, false), "kartla geri alınamayan işlemde metin aynı");
  // İlk yanıt ulaşmadıysa ikinci dokunuş da farkı söyler
  const twice = "Bu kart zaten yapıldı; ikinci kez uygulanmaz.";
  assert.equal(repeatMessage(twice, mismatch, true), `${twice} Yazılan beklenenle uyuşmuyor: ${diffs[0]}. Geri al'a basın ya da ilgili ekranda bakın.`);
  assert.equal(repeatMessage(twice, { state: "unread" }, true), `${twice} Yazılan yeniden okunamadı, doğrulanamadı: ilgili ekranda bakın.`);
  assert.equal(repeatMessage(twice, { state: "checking" }, true), `${twice} Yazılan yeniden okunuyor, sonucu birazdan burada yazar.`);
  for (const v of [undefined, { state: "match" as const }]) assert.equal(repeatMessage(twice, v, true), twice);
  // Geçmişe yalnız tutmadığı gider; farkın kendisi (tutar, kişi) gitmez
  const state = (over: Partial<OpCardState>): OpCardState => ({ card: CARD, status: "done", message: verifiedMessage(done, { state: "mismatch", diffs }, true), ...over });
  assert.equal(cardHistoryLine(state({ verify: "mismatch" })), "[Onay kartı: Süt paket fiyatı 48,00 ₺ olacak — yapıldı ama beklenenle uyuşmuyor]");
  assert.equal(cardHistoryLine(state({ verify: "unread" })), "[Onay kartı: Süt paket fiyatı 48,00 ₺ olacak — yapıldı, doğrulanamadı]");
  assert.equal(cardHistoryLine(state({})), "[Onay kartı: Süt paket fiyatı 48,00 ₺ olacak — yapıldı]");
  // Geri alınan kartta eski uyarı kalmaz
  assert.equal(cardHistoryLine(state({ status: "undone", verify: "mismatch" })), "[Onay kartı: Süt paket fiyatı 48,00 ₺ olacak — geri alındı]");
  assert.equal(toStored([{ role: "user", text: "x" }, { role: "assistant", text: "Kart hazır.", cards: [state({ verify: "mismatch" })] }])[1].text, "Kart hazır.\n\n[Onay kartı: Süt paket fiyatı 48,00 ₺ olacak — yapıldı ama beklenenle uyuşmuyor]");
  // Sekmeden dönen kart uyarısını korur; bozuk değer ve yapılmamış kart taşımaz
  assert.deepEqual(restoreCards([{ card: CARD, status: "done", message: "x", verify: "mismatch" }, { card: CARD, status: "done", message: "x", verify: "uydurma" }, { card: CARD, status: "failed", message: "x", verify: "unread" }]), [
    { card: CARD, status: "done", message: "x", verify: "mismatch" },
    { card: CARD, status: "done", message: "x" },
    { card: CARD, status: "failed", message: "x" },
  ]);
});

test("sonuç kartı: tutmayan uyarı tonunda ve Geri al ana düğme; okunamayanda Geri al bugünkü gibi; tutan kart değişmedi", () => {
  const require = createRequire(import.meta.url);
  const stub = (id: string, exports: unknown) => {
    const p = require.resolve(id);
    require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
  };
  stub("../src/server/actions/assistant-ops", { confirmAssistantOp: async () => {}, cancelAssistantOp: async () => {}, undoAssistantOp: async () => {}, readAssistantOp: async () => {} });
  const { OpCardView } = require("../src/components/panel/assistant/op-card") as typeof import("../src/components/panel/assistant/op-card");
  const render = (over: Partial<OpCardState>) =>
    renderToStaticMarkup(createElement(OpCardView, { state: { card: CARD, status: "done", message: "Sonuç.", undoUntil: new Date(Date.now() + 3_600_000).toISOString(), ...over } as OpCardState, onChange: () => {} }));
  const sirali = (sinif: string) => sinif.split(" ").sort().join(" ");
  const undoButton = (html: string) => sirali(/<button[^>]*class="([^"]*)"[^>]*>(?:(?!<\/button>).)*Geri al \(son/.exec(html)?.[1] ?? "");
  const good = render({});
  const bad = render({ verify: "mismatch", message: "Yapıldı ama beklenenle uyuşmuyor: Paket fiyatı: okunan 4,80 ₺, beklenen 48,00 ₺." });
  const blind = render({ verify: "unread" });
  // Tutan kart DP13 öncesindeki kartın aynısı (köşe DP9b'de hap: rounded-full; dokunmatikte öteki düğmeler gibi 48 px); düğmenin
  // sınıfı ve "Yapıldı" başlığı
  assert.equal(undoButton(good), sirali("inline-flex min-h-11 pointer-coarse:min-h-12 w-full cursor-pointer items-center justify-center gap-1.5 rounded-full bg-panel px-3 text-[14px] font-medium text-ink ring-1 ring-line-strong hover:bg-panel-deep focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none disabled:opacity-50"));
  assert.match(good, />Yapıldı</);
  assert.match(undoButton(bad), /(^| )bg-primary .*\btext-on-primary\b/);
  assert.match(undoButton(bad), /\bmin-h-11\b/);
  assert.match(bad, />Yapıldı, kontrol edin</);
  assert.match(bad, /Yapıldı ama beklenenle uyuşmuyor: Paket fiyatı: okunan 4,80 ₺/);
  assert.match(blind, />Yapıldı, doğrulanamadı</);
  assert.equal(undoButton(blind), undoButton(good));
  const tone = (html: string) => /role="status"[^>]*|aria-live="polite"[^>]*/.exec(html)?.[0] ?? html;
  assert.notEqual(tone(good).replace(/Yapıldı.*/, ""), tone(bad).replace(/Yapıldı.*/, ""), "ton değişir");
  // Süren doğrulama: uyarı tonu yok, Geri al yerinde ama kapalı (okunan değer görülmeden ezilmesin); kart yeniden okunur
  const checking = render({ verify: "checking" });
  assert.match(checking, />Yapıldı, kontrol ediliyor</);
  assert.equal(undoButton(checking), undoButton(good));
  const closed = (html: string) => /<button[^>]*disabled=""[^>]*>(?:(?!<\/button>).)*Geri al \(son/.test(html);
  assert.deepEqual([checking, good, bad, blind].map(closed), [true, false, false, false]);
  // Fark kartta yazmıyorsa sunucu bilir ve ezmez
  assert.match(read("src/components/panel/assistant/kart-onay.ts"), /undoAssistantOp\(card\.id, state\.verify === "mismatch"\)/);
  assert.match(read("src/components/panel/assistant/kart-onay.ts"), /if \(busy \|\| !awaitsResult\(state\)\) \{[\s\S]{0,160}setTimeout\(\(\) => \{\s*rereads\.current\+\+;[\s\S]{0,160}readAssistantOp\(card\.id\)\s*\.catch\(\(\) => null\)\s*\.then\(\(out\) => \{\s*if \(live\) onChange\(afterReread\(state, rereads\.current, out\)\);/);
  assert.deepEqual(restoreCards([{ card: CARD, status: "done", message: "x", verify: "checking" }]), [{ card: CARD, status: "done", message: "x", verify: "checking" }]);
  // Süren geri alma da yeniden okunur; düz "Yapıldı"da kalmaz, okuma bitmezse beklemede kalmaz
  const before = { card: CARD, status: "done", message: "x", verify: "checking" } as OpCardState;
  const undoing = serverCard(before, { status: "undoing", undoUntil: null }, "Geri alınıyor; sonucu birazdan burada yazar.");
  assert.deepEqual([undoing.status, undoing.verify, awaitsResult(undoing)], ["undoing", undefined, true]);
  const undoingHtml = render(undoing);
  assert.match(undoingHtml, />Geri alınıyor<[\s\S]*sonucu birazdan burada yazar/);
  assert.match(undoingHtml, /<button[^>]*disabled=""[^>]*>(?:(?!<\/button>).)*Geri alınıyor…/);
  assert.equal(awaitsResult(serverCard(undoing, { status: "undone", undoUntil: null }, "Geri alındı.")), false);
  assert.equal(awaitsResult(before), true);
  for (const s of [{ ...before, verify: undefined }, { ...before, verify: "mismatch" as const }, { ...before, status: "pending" as const }, { ...before, status: "undone" as const }]) assert.equal(awaitsResult(s), false, s.status);
  assert.deepEqual([resultLost(undoing).status, resultLost(before).status, resultLost(before).verify], ["unknown", "done", "unread"]);
  for (const s of [undoing, before]) assert.equal(awaitsResult(resultLost(s)), false);
  // Düşen okuma kartı bitirmez: yeni nesneyle bekler (zamanlayıcı yeniden kurulur), sonra gelen sonucu gösterir
  const found = { status: "refused", message: "Yapıldı ama beklenenle uyuşmuyor: okunan 52, beklenen 48.", undoUntil: null, current: { status: "done", undoUntil: null, verify: "mismatch" } } as const;
  const undone = { status: "refused", message: "Eski fiyat geri yazıldı.", undoUntil: null, current: { status: "undone", undoUntil: null } } as const;
  for (const [start, out, seen] of [[before, found, "mismatch"], [undoing, undone, undefined]] as const) {
    let state: OpCardState = start;
    for (let reads = 1; reads < OP_REREAD_MAX; reads++) {
      const next = afterReread(state, reads, null);
      assert.notEqual(next, state, "yeni nesne");
      assert.deepEqual(next, start);
      state = next;
    }
    const end = afterReread(state, OP_REREAD_MAX, out);
    assert.deepEqual([end.status, end.verify, end.message], [out.current.status, seen, out.message]);
    // Sayaç dolarsa beklemede kalmaz; hâlâ sürüyor yanıtı da sayılır. Plan yoksa hemen biter
    assert.deepEqual(afterReread(state, OP_REREAD_MAX, null), resultLost(start));
    assert.equal(awaitsResult(afterReread(state, OP_REREAD_MAX, { ...out, current: { status: start.status, undoUntil: null, verify: start.verify } })), false);
    assert.equal(awaitsResult(afterReread(state, 1, { status: "refused", message: "Kart bulunamadı.", undoUntil: null })), false);
  }
  // Süresi geçen Geri al: düğme de yönlendirmesi de yok
  const late = render({ verify: "mismatch", undoUntil: new Date(Date.now() - 1000).toISOString(), message: verifiedMessage("Paket fiyatı değişti.", { state: "mismatch", diffs: ["Paket fiyatı: okunan 4,80 ₺, beklenen 48,00 ₺"] }, true) });
  assert.doesNotMatch(late, /Geri al'a basın|Geri al&#x27;a basın|Geri al \(son/);
  assert.match(late, /Geri alma süresi geçti; ilgili ekranda bakın\./);
  // Geri alınan ve bekleyen kartta doğrulama uyarısı yok
  assert.match(render({ status: "undone", verify: "mismatch", undoUntil: null }), />Geri alındı</);
});
