// Panel asistanının netleştirmesi ve doğrulaması, veritabanısız (AS1-3; docs/ASISTAN-ISLEMLER.md › Netleştirme, ›
// Doğrulama): soru biçimi, hafta sınırı ve aylık tekrar denetimleri, sorunun akışa ve geçmişe gidişi, düğmeler, sonuç
// kartının uyuşmazlık ve okunamadı hâlleri. Gerçek işlemlerle uçtan uca: tests/asistan-netlestirme-db.test.ts.
// Claude'a istek gitmez (sahte istemci). Çalıştırma: npx tsx --test tests/asistan-netlestirme.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { test } from "node:test";

import type Anthropic from "@anthropic-ai/sdk";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { FollowupChips, QuestionChips } from "../src/components/panel/assistant/followup-chips";
import { daysSaid, monthAmbiguity, weekAmbiguity } from "../src/lib/assistant/ambiguity";
import { ask, option, question, QuestionError } from "../src/lib/assistant/ask";
import { toStored } from "../src/lib/assistant/history";
import { cardHistoryLine, verifiedMessage, type OpCard, type OpCardState } from "../src/lib/assistant/ops";
import { eventReader, historyForRequest, replyText, restoreCards, type AssistantEvent, type AssistantTurn, type ChatMessage } from "../src/lib/assistant/protocol";
import { isQuestion, QUESTION_OPTIONS_MAX, questionLine, restoreQuestion, type Question } from "../src/lib/assistant/question";
import { ToolInputError } from "../src/lib/mcp/answers/common";
import { handleAssistantPost, type AssistantDeps } from "../src/server/ai/assistant/handler";
import type { AssistantClient } from "../src/server/ai/assistant/loop";
import { opTools, type OpToolContext } from "../src/server/ai/assistant/op-tools";
import { scriptedMessage, scriptedStream } from "../src/server/ai/assistant/scripted";

const ROOT = join(__dirname, "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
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

test("hafta sınırı: kullanıcının sözünden yalın gün, haftası belli gün ve açık tarih ayrılır; saat ve çoğul gün tarih sayılmaz", () => {
  const bare = (t: string) => {
    const r = daysSaid(t);
    return r === "set" ? r : [...r].sort();
  };
  assert.deepEqual(bare("Ayşe cuma 10-18 çalışsın"), [4]);
  assert.deepEqual(bare("Salıyı ve Perşembe günü 12.00-20.00"), [1, 3]);
  assert.deepEqual(bare("CUMARTESİ izinli, pazara 10-18"), [5, 6]);
  assert.deepEqual(bare("Tuzla"), []);
  // "Pazartesi" pazar değil, "cumaları" yinelenen gün
  assert.deepEqual(bare("pazartesi"), [0]);
  assert.deepEqual(bare("cumaları izinli"), []);
  for (const t of ["bu cuma", "gelecek salı", "önümüzdeki pazartesi", "haftaya cuma", "bu hafta salı", "18 Aralık cuma", "25.12 cuma", "25/12/2026 cuma", "2026-12-25", "her cuma", "ayın 25'i cuma"]) assert.equal(bare(t), "set", t);
});

test("hafta sınırı: yalnız iki hafta da olabilirken sorulur; yanıt ve sorulmuş soru yeniden sorulmaz", () => {
  const week = (turns: AssistantTurn[] | undefined, dates: string[], past = true) => weekAmbiguity({ turns, dates, today: TODAY, past })?.options.map((o) => o.value) ?? null;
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
  // Gün söylemeyen yanıt öncekine baktırır; eski istek (üçten önceki mesaj) sayılmaz
  assert.deepEqual(week(said("cuma 10-18 yaz", "Hangi şube?", "Tuzla"), ["2026-12-18"]), both);
  assert.equal(week(said("cuma 10-18 yaz", "Tamam", "Stok nasıl?", "İyi", "Kasa?", "Tuttu", "Vardiyayı yaz"), ["2026-12-18"]), null);
  const line = questionLine({ field: "gun", text: "“Cuma” hangi gün?", options: both.map((b) => option(b)) });
  assert.equal(week(said("cuma 10-18 yaz", `Hangi cuma?\n\n${line}`, "ilki"), ["2026-12-18"]), null);
  assert.equal(week(said("cuma 10-18 yaz", `Hangi cuma?\n\n${line}`, both[1]), ["2026-12-25"]), null);
  // Aynı sohbette yeni istek yeniden sorulur
  assert.deepEqual(week(said("cuma 10-18 yaz", `Hangi cuma?\n\n${line}`, "ilki", "Kart hazır.", "Veli'yi de cuma yaz"), ["2026-12-18"]), both);
  // Pazar günü: hafta Pazartesi başlar
  assert.deepEqual(weekAmbiguity({ turns: said("pazartesi"), dates: ["2026-12-21"], today: "2026-12-20", past: true })?.options.map((o) => o.value), ["Bu hafta Pazartesi (14 Aralık 2026)", "Gelecek hafta Pazartesi (21 Aralık 2026)"]);
});

test("ay sınırı: 'şu aydan itibaren mi, yalnız bu ay mı' yalnız kullanıcı söylemediyse", () => {
  const month = (...texts: string[]) => monthAmbiguity({ turns: said(...texts), month: "2027-01" })?.options.map((o) => o.value) ?? null;
  assert.deepEqual(month("Kira 25.000, ayın 5'i"), ["Ocak 2027 ve sonraki her ay", "Yalnız Ocak 2027"]);
  for (const t of ["her ay kira 25.000", "aylık kira", "tek seferlik kira", "yalnız bu ay kira", "ocaktan itibaren kira", "Ocak 2027 ve sonraki her ay", "Yalnız Ocak 2027", "kirayı her üç ayda bir hatırlat"]) assert.equal(month(t), null, t);
  assert.equal(month("kira hatırlat", `Her ay mı?\n\n${questionLine({ field: "tekrar", text: "Her ay mı?", options: [option("Ocak 2027 ve sonraki her ay"), option("Yalnız Ocak 2027")] })}`, "ilki"), null);
  assert.equal(monthAmbiguity({ turns: undefined, month: "2027-01" }), null);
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
  for (const b of buttons(createElement(QuestionChips, { question: { ...BRANCH, options: [{ label: "Tuzla", value: "Tuzla şubesi" }] }, onPick: (v) => picked.push(v) }))) b.props.onClick!();
  assert.deepEqual(picked, ["Tuzla şubesi"]);
  const follow = renderToStaticMarkup(createElement(FollowupChips, { items: ["Dün kasa tuttu mu?"], onPick: () => {} }));
  assert.match(follow, /^<ul aria-label="Önerilen sorular" class="flex flex-wrap gap-2 pt-1" data-component="followups"><li class="min-w-0"><button type="button" class="inline-flex min-h-9/);
  // Arayüz: soru yalnız son yanıtın altında, kart açılınca kalkar, soru varken takip önerisi yok
  const ui = read("src/components/panel/assistant/panel-assistant.tsx");
  assert.match(ui, /i === messages\.length - 1 && !busy && m\.question \? <QuestionChips question=\{m\.question\} onPick=\{sendChip\} disabled=\{blocked\} \/>/);
  assert.match(ui, /e\.type === "question"/);
  assert.match(ui, /status: "pending" \}\], question: undefined/);
  assert.match(ui, /split\.followups\.length && !m\.question\?\.options\.length/);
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
  const undoButton = (html: string) => /<button[^>]*class="([^"]*)"[^>]*>(?:(?!<\/button>).)*Geri al \(son/.exec(html)?.[1] ?? "";
  const good = render({});
  const bad = render({ verify: "mismatch", message: "Yapıldı ama beklenenle uyuşmuyor: Paket fiyatı: okunan 4,80 ₺, beklenen 48,00 ₺." });
  const blind = render({ verify: "unread" });
  // Tutan kart taban ağaçtaki kartın birebir aynısı: düğmenin sınıfı ve "Yapıldı" başlığı
  assert.equal(undoButton(good), "inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-panel px-3 text-[14px] font-medium text-ink ring-1 ring-line-strong hover:bg-panel-deep focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none disabled:opacity-50");
  assert.match(good, />Yapıldı</);
  assert.match(undoButton(bad), /\bbg-primary\b.*\btext-on-primary\b/);
  assert.match(undoButton(bad), /\bmin-h-11\b/);
  assert.match(bad, />Yapıldı, kontrol edin</);
  assert.match(bad, /Yapıldı ama beklenenle uyuşmuyor: Paket fiyatı: okunan 4,80 ₺/);
  assert.match(blind, />Yapıldı, doğrulanamadı</);
  assert.equal(undoButton(blind), undoButton(good));
  const tone = (html: string) => /role="status"[^>]*|aria-live="polite"[^>]*/.exec(html)?.[0] ?? html;
  assert.notEqual(tone(good).replace(/Yapıldı.*/, ""), tone(bad).replace(/Yapıldı.*/, ""), "ton değişir");
  // Geri alınan ve bekleyen kartta doğrulama uyarısı yok
  assert.match(render({ status: "undone", verify: "mismatch", undoUntil: null }), />Geri alındı</);
});
