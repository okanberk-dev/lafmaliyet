// Asistanın çok adımlı planı, saf yarısı (AS1-4; docs/ASISTAN-ISLEMLER.md § 1.17): aracın şeması, planın tek kartı (adım
// adım fark ve para etkisi; para etkisi adımın önizlemesinin yazdığı, toplanmaz), kayıt sayısı ve iki adımın aynı kayda
// dokunması, sonuç ve geri alma iletileri, doğrulamaların birleşimi, işlem geçmişinde "plan #… · adım k/n", kartın sekmeden
// geri yüklenmesi, Claude'a giden özet (kişiye bağlı tutar yok), tek kart sayacının işlem araçlarıyla ortak olması ve
// kaynak taramaları (sohbet ucu uygulamaya uzanmaz; onay her adımda bayatlığı yeniden okur). Veritabanlı yarısı
// tests/asistan-plan-db.test.ts. Claude'a istek gitmez.

import assert from "node:assert/strict";
import { test } from "node:test";

import { activityViaLine, activityViaView, assistantPlanVia, isActivityVia, isPanelAssistantVia } from "../src/lib/activity-via";
import { QuestionError } from "../src/lib/assistant/ask";
import { ARAC_ADLARI, OP_NAMES, OP_TAIL, type OpName, PLAN_INPUT, PLAN_KAYDI, PLAN_SPEC, PLAN_TOOL, TEK_BASINA } from "../src/lib/assistant/op-specs";
import { planStepsOf, restoreSteps, serverCard, type OpCard, type OpCardState, type OpPlanStepCard } from "../src/lib/assistant/ops";
import {
  clashMessage,
  planCardBody,
  planClash,
  planDoneMessage,
  planReads,
  planRunMessage,
  planShortId,
  planUndoMessage,
  planVerify,
  readsWarning,
  stepKeys,
  stepList,
  stepRecords,
} from "../src/lib/assistant/plan-card";
import { PLAN_MAX_STEPS } from "../src/lib/assistant/plan-steps";
import { restoreCards } from "../src/lib/assistant/protocol";
import { ToolInputError } from "../src/lib/mcp/answers/common";
import { cardResult, opTools, planTool, type OpToolContext } from "../src/server/ai/assistant/op-tools";
import { SYSTEM_PROMPT } from "../src/server/ai/assistant/prompt";
import { allAssistantTools } from "../src/server/ai/assistant/tool-defs";
import { turkceKaynak } from "./helpers/turkce-kaynak";

const read = turkceKaynak;
const code = (p: string) =>
  read(p)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

function step(over: Partial<OpPlanStepCard> = {}): OpPlanStepCard {
  return {
    tool: "hammadde_fiyati_degistir",
    title: "Süt paket fiyatı 40 ₺ → 48 ₺",
    subject: "Süt",
    branch: "İşletme geneli",
    day: "20 Aralık 2026",
    lines: [{ label: "Paket fiyatı", from: "40,00 ₺", to: "48,00 ₺" }],
    effects: ["maliyet"],
    undo: "Sonuç kartındaki Geri al eski fiyatı yazar.",
    undoable: true,
    warnings: [],
    money: [{ label: "Paket fiyatı", delta: 8 }],
    ...over,
  };
}

function planCard(steps: OpPlanStepCard[]): OpCard {
  return { ...planCardBody(steps), id: "3f2a9c1b-0000-4000-8000-000000000000", tool: PLAN_TOOL, note: null, expiresAt: new Date(Date.now() + 600_000).toISOString() };
}

// ---------------------------------------------------------------- Şema

test("aracın şeması: 2–8 adım, adımın işlemi katalogdan, girdisi JSON metni; fazlası ve bilinmeyen alan reddedilir", () => {
  const ok = PLAN_INPUT.safeParse({ adimlar: [{ islem: "urun_tukendi_yap", girdi: '{"urun":"Latte"}' }, { islem: "hatirlatici_ekle", girdi: "{}" }] });
  assert.ok(ok.success);
  assert.equal(PLAN_INPUT.safeParse({ adimlar: [{ islem: "urun_tukendi_yap", girdi: "{}" }] }).success, false);
  assert.equal(PLAN_INPUT.safeParse({ adimlar: Array.from({ length: PLAN_MAX_STEPS + 1 }, () => ({ islem: "urun_tukendi_yap", girdi: "{}" })) }).success, false);
  assert.equal(PLAN_INPUT.safeParse({ adimlar: [{ islem: "urunu_sil", girdi: "{}" }, { islem: "urun_tukendi_yap", girdi: "{}" }] }).success, false);
  assert.equal(PLAN_INPUT.safeParse({ adimlar: [{ islem: "urun_tukendi_yap", girdi: "{}", fazla: 1 }, { islem: "urun_tukendi_yap", girdi: "{}" }] }).success, false);
  assert.equal(PLAN_MAX_STEPS, 8);
  // Gruptaki kart (T24): model grubun adını görür; sunucu kartın kendi adını da okur (saklanan adım onu taşır)
  const adim = (islem: string) => ({ adimlar: [{ islem, girdi: "{}" }, { islem: "urun_tukendi_yap", girdi: "{}" }] });
  assert.equal(PLAN_INPUT.safeParse(adim("hatirlatici_islemi")).success, true);
  assert.equal(PLAN_INPUT.safeParse(adim("hatirlatici_kapat")).success, false, "araç listesinde olmayan ad modele önerilmez");
  // Görünüm kartı yalnız tek başına (§ 1.17): plan uygulanırken şube değişmez
  assert.deepEqual([...TEK_BASINA], ["sube_gorunumu"]);
  for (const n of [...OP_NAMES, ...ARAC_ADLARI]) assert.equal(PLAN_KAYDI.safeParse(adim(n)).success, !TEK_BASINA.has(n as OpName), n);
  assert.equal(PLAN_KAYDI.safeParse(adim("urunu_sil")).success, false);
  // Plan bir işlem değil: katalogda (OP_NAMES) yok, adı silme ya da toplu demiyor
  assert.equal((OP_NAMES as readonly string[]).includes(PLAN_TOOL), false);
  assert.doesNotMatch(PLAN_TOOL, /sil|kaldir|toplu|hepsi|delete|remove|bulk|parola|sifre/);
  assert.match(PLAN_SPEC.description, /yalnız SON adım olabilir/);
});

// ---------------------------------------------------------------- Kart

test("planın kartı: adımların birleşimi; fark ve para etkisi adım adım (toplanmaz); geri alması olmayan son adım kartta söylenir", () => {
  const a = step();
  const b = step({ tool: "hatirlatici_ekle", title: "Kira hatırlatıcısı eklenecek", subject: "Kira", branch: "Tuzla", effects: ["nakit"], money: undefined });
  const c = step({ tool: "harcama_ekle", title: "Kırtasiye gideri 60 ₺", branch: "Tuzla", undoable: false, undo: "Aylık harcamalar'da satırı silin.", money: [{ label: "Aralık 2026 gideri", delta: 60, month: "2026-12" }], photoId: 12 });
  const body = planCardBody([a, b, c]);
  assert.equal(body.subject, "3 adım");
  assert.match(body.title, /^3 adımlı plan: Süt paket fiyatı 40 ₺ → 48 ₺; Kira hatırlatıcısı eklenecek; Kırtasiye gideri 60 ₺$/);
  assert.equal(body.branch, "İşletme geneli, Tuzla");
  assert.equal(body.day, "20 Aralık 2026");
  assert.deepEqual(body.effects, ["maliyet", "nakit"]);
  assert.deepEqual(body.lines, []);
  assert.equal(body.money, undefined, "para etkisi üstte toplanmaz");
  assert.deepEqual(body.steps?.map((s) => s.money), [a.money, undefined, c.money], "her adımın para etkisi kendi önizlemesininki");
  assert.equal(body.undoable, true);
  assert.match(body.undo, /tek Geri al 1–2\. adımları ters sırayla geri alır .* 3\. adım \(Kırtasiye gideri 60 ₺\) kartla geri alınmaz: Aylık harcamalar'da satırı silin\./);
  assert.equal(body.photoId, 12);
  assert.match(body.warnings[0], /ters sırayla geri alınır/);
  assert.match(planCardBody([a, a]).undo, /bütün adımları ters sırayla/);
  assert.match(planCardBody([a, c]).undo, /1\. adımı geri alır/);
  // Tarayıcının gördüğü kart: geçerli adımlar ya da (bozuksa / tek kartta) boş
  const card = planCard([a, b, c]);
  assert.equal(planStepsOf(card).length, 3);
  assert.deepEqual(planStepsOf({ steps: [a] }), []);
  assert.deepEqual(planStepsOf({ steps: [a, { title: 3 } as unknown as OpPlanStepCard] }), []);
  assert.deepEqual(planStepsOf({}), []);
  assert.equal(planShortId("3f2a9c1b-0000-4000-8000-000000000000"), "3f2a9c1b");
});

test("kayıt sayısı ve çakışma: toplu vardiyada değişen hücre; aynı ürün, hammadde, fatura ya da aynı haftanın vardiyası iki adımda olmaz", () => {
  assert.equal(stepRecords("hammadde_fiyati_degistir", { ingredientId: 1 }, {}), 1);
  assert.equal(stepRecords("vardiya_hucre_yaz", { changes: [{}, {}, {}] }, {}), 3);
  const rows = [
    { ref: "u:1", cells: ["10-18", "", "", "", "", "", ""] },
    { ref: "n:a", cells: ["", "", "izin", "", "", "", "12-20"] },
  ];
  assert.equal(stepRecords("vardiya_hafta_yaz", { rows }, { rows: [{ ref: "u:1", cells: ["", "", "", "", "", "", ""] }, { ref: "n:a", cells: ["", "", "", "", "", "", ""] }] }), 3);
  assert.deepEqual(stepKeys("urun_fiyati_degistir", { productId: 4 }), ["urun:4"]);
  assert.deepEqual(stepKeys("parasut_urun_bagla", { productKey: "k", ingredientId: 3, updatePrice: true }), ["parasut:k", "hammadde:3"]);
  assert.deepEqual(stepKeys("parasut_urun_bagla", { productKey: "k", ingredientId: 3, updatePrice: false }), ["parasut:k"]);
  assert.deepEqual(stepKeys("harcama_ekle", { amount: 5 }), []);
  assert.deepEqual(
    planClash([
      { name: "hammadde_fiyati_degistir", args: { ingredientId: 1 } },
      { name: "hammadde_fiyati_degistir", args: { ingredientId: 2 } },
      { name: "parasut_urun_bagla", args: { productKey: "x", ingredientId: 1, updatePrice: true } },
    ]),
    { at: [0, 2], key: "hammadde:1" },
  );
  assert.deepEqual(
    planClash([
      { name: "vardiya_hafta_yaz", args: { branchId: "tuzla", monday: "2026-12-21" } },
      { name: "vardiya_gun_bosalt", args: { branchId: "marina", monday: "2026-12-21" } },
      { name: "vardiya_hucre_yaz", args: { branchId: "tuzla", monday: "2026-12-21" } },
    ]),
    { at: [0, 2], key: "vardiya:tuzla:2026-12-21" },
  );
  assert.equal(planClash([{ name: "harcama_ekle", args: {} }, { name: "harcama_ekle", args: {} }]), null);
  assert.match(clashMessage({ at: [0, 2], key: "hammadde:1" }), /^1\. ve 3\. adım aynı kaydı değiştiriyor; .*Plan kartı açılmadı\.$/);
});

test("paylaşılan kayıt: aynı tedarikçinin hesabındaki paraya dayanan iki fatura adımı çakışır; ayrıca ödenen ya da başka hesap çakışmaz", () => {
  const paid = (invoiceId: number, cari?: number) => ({ name: "fatura_odendi" as const, args: { invoiceId }, ...(cari ? { keys: [`cari:${cari}`] } : {}) });
  // Önizleme hesaptaki parayı sayacağını söyledi (keys): iki fatura, aynı hesap
  const c = planClash([paid(1, 7), paid(2, 7)]);
  assert.deepEqual(c, { at: [0, 1], key: "cari:7" });
  assert.match(clashMessage(c!), /^1\. ve 2\. adım aynı tedarikçinin hesabındaki sayılmamış ödemeden sayılacak; 2\. adımın kartı 1\. adımın harcayacağı parayı yeniden sayardı\. Plan kartı açılmadı: .*ayricaOdendi/);
  // Biri ayrıca ödendi (hesaptaki para sayılmaz: keys yok) ya da başka tedarikçi: çakışmaz
  assert.equal(planClash([paid(1, 7), paid(2)]), null);
  assert.equal(planClash([paid(1, 7), paid(2, 8)]), null);
  // Hesabı değiştiren ama ondan saymayan adımlar yan yana olur; hesaptan sayan adımla olmaz (sıra fark etmez)
  const degistirir = (invoiceId: number) => ({ ...paid(invoiceId), touches: ["acik:7"] });
  const ode = { name: "tedarikci_odemesi_ekle" as const, args: { cardId: 7 }, keys: ["cari:7", "acik:7"] };
  assert.equal(planClash([degistirir(1), degistirir(2)]), null);
  assert.equal(planClash([degistirir(1), paid(2, 7)]), null, "ayrıca ödenen fatura, hesaptaki parayı sayan öteki faturayı değiştirmez");
  assert.equal(planClash([{ ...ode, touches: ["acik:7"] }]), null, "adım kendisiyle çakışmaz");
  for (const adimlar of [[degistirir(1), ode], [ode, degistirir(1)]]) assert.deepEqual(planClash(adimlar), { at: [0, 1], key: "acik:7", hesap: true });
  assert.match(clashMessage({ at: [0, 1], key: "acik:7", hesap: true }), /^1\. ve 2\. adım aynı tedarikçinin hesabını değiştiriyor/);
});

test("kartın hesabına giren kayıt: ürünün fiyatı ve reçetesindeki hammaddenin fiyatı aynı planda; sıra fark etmez, uyarı adımın kartında", () => {
  const ing = (ingredientId: number) => ({ name: "hammadde_fiyati_degistir" as const, args: { ingredientId } });
  const prod = (productId: number, ...ids: number[]) => ({ name: "urun_fiyati_degistir" as const, args: { productId }, reads: ids.map((i) => `hammadde:${i}`) });
  assert.deepEqual(planReads([ing(1), prod(4, 1, 2)]), [[], [0]]);
  assert.deepEqual(planReads([prod(4, 1, 2), ing(3), ing(2)]), [[2], [], []]);
  // Paraşüt eşleşmesi fiyatı da güncelliyorsa o da hammaddenin fiyatını değiştirir
  assert.deepEqual(planReads([{ name: "parasut_urun_bagla", args: { productKey: "k", ingredientId: 1, updatePrice: true } }, prod(4, 1)]), [[], [0]]);
  assert.deepEqual(planReads([{ name: "parasut_urun_bagla", args: { productKey: "k", ingredientId: 1, updatePrice: false } }, prod(4, 1)]), [[], []]);
  // Reçetede olmayan hammadde ya da reçetesiz ürün: uyarı yok
  assert.deepEqual(planReads([ing(9), prod(4, 1)]), [[], []]);
  assert.deepEqual(planReads([ing(1), prod(4)]), [[], []]);
  assert.equal(
    readsWarning("urun_fiyati_degistir", [0]),
    "Birim maliyet ve marj hammaddelerin şimdiki fiyatıyla hesaplandı; bu plandaki 1. adım bu ürünün reçetesindeki bir hammaddenin fiyatını değiştiriyor: plandan sonra maliyet ve marj buradakinden farklı olur.",
  );
  assert.match(readsWarning("urun_fiyati_degistir", [2, 0]), /bu plandaki 1\. ve 3\. adım bu ürünün/);
});

// ---------------------------------------------------------------- İletiler

test("sonuç ve geri alma iletileri: hangi adım, neden, ne geri alındı, ne uygulanmış kaldı; doğrulamaların birleşimi", () => {
  assert.equal(stepList([2, 0]), "1. ve 3. adım");
  assert.equal(stepList([0, 1, 3]), "1., 2. ve 4. adım");
  assert.equal(planDoneMessage(3), "3 adımın hepsi yapıldı.");
  assert.equal(planRunMessage({ status: "failed", failedAt: 0, error: "Ürün bulunamadı", stillApplied: [] }, 0), "1. adım yapılamadı: Ürün bulunamadı. Hiçbir şey değişmedi.");
  assert.equal(planRunMessage({ status: "failed", failedAt: 2, error: "Değer değişti.", stillApplied: [] }, 2), "3. adım yapılamadı: Değer değişti. Önceki adımlar geri alındı; hiçbir şey değişmedi.");
  assert.equal(
    planRunMessage({ status: "unknown", failedAt: 1, error: "x (geri alma da tamamlanamadı: y)", stillApplied: [0] }, 0),
    "2. adımda sorun çıktı: x (geri alma da tamamlanamadı: y). Hâlâ uygulanmış: 1. adım. 2. adım da yazmış olabilir. Sonucu ilgili ekranlarda denetleyin; kart yeniden onaylanamaz.",
  );
  const cards = [step(), step(), step({ undo: "Ekrandan silin." })];
  assert.equal(planUndoMessage({ status: "undone", messages: ["a", "b", "c"], manual: [] }, cards), "Plan geri alındı (3 adım).");
  assert.equal(planUndoMessage({ status: "undone", messages: ["a", "b"], manual: [2] }, cards), "Plan geri alındı (2 adım). 3. adım kartla geri alınmaz: Ekrandan silin.");
  assert.equal(
    planUndoMessage({ status: "partial", error: "bu arada değişmiş", stillApplied: [0, 1], messages: ["c"], manual: [] }, cards),
    "2. adım geri alınamadı: bu arada değişmiş. 1 adım geri alındı. Hâlâ uygulanmış: 1. ve 2. adım.",
  );
  assert.deepEqual(planVerify([{ state: "match" }, { state: "match" }]), { state: "match" });
  assert.deepEqual(planVerify([{ state: "match" }, { state: "unread" }]), { state: "unread" });
  assert.deepEqual(planVerify([{ state: "unread" }, { state: "mismatch", diffs: ["Paket fiyatı: okunan 4,80 ₺, beklenen 48,00 ₺"] }]), {
    state: "mismatch",
    diffs: ["2. adım: Paket fiyatı: okunan 4,80 ₺, beklenen 48,00 ₺"],
  });
});

// ---------------------------------------------------------------- İşlem geçmişi

test("işlem geçmişi: planın adımı 'asistan aracılığıyla · plan #… · adım k/n'; tek kart ve sesli asistan aynen", () => {
  const via = assistantPlanVia("3f2a9c1b", 2, 3);
  assert.equal(via, "asistan:plan:3f2a9c1b:2/3");
  assert.ok(isActivityVia(via));
  assert.deepEqual(activityViaView(via), { assistant: true, onBehalf: false, text: "asistan aracılığıyla", step: "plan #3f2a9c1b · adım 2/3" });
  assert.equal(activityViaLine(via, "Ali"), "Ali (asistan aracılığıyla) · plan #3f2a9c1b · adım 2/3");
  const iki = assistantPlanVia("3f2a9c1b", 2, 3, "iki-onay");
  assert.equal(iki, "asistan:plan:3f2a9c1b:2/3:iki-onay");
  assert.ok(isActivityVia(iki));
  assert.equal(activityViaLine(iki, "Ali"), "Ali (asistan aracılığıyla, iki onayla) · plan #3f2a9c1b · adım 2/3");
  // Eskiler bayt bayt aynı
  assert.deepEqual(activityViaView("asistan"), { assistant: true, onBehalf: false, text: "asistan aracılığıyla" });
  assert.equal(activityViaLine("asistan", "Ali"), "Ali (asistan aracılığıyla)");
  assert.equal(activityViaLine("asistan-sesli", "Ayşe"), "Asistan (adına: Ayşe) (sesli)");
  // Biçim dışı değer tanınmaz
  for (const bad of ["asistan:plan:XYZ:1/2", "asistan:plan:3f2a9c1b:0/3", "asistan:plan:3f2a9c1b:2", "asistan:plan:3f2a9c1b:2/3 ", "asistan:plan:3f2a9c1b:2/3:uc-onay", "asistan:plan:3f2a9c1b:2/3:"]) {
    assert.equal(isActivityVia(bad), false, bad);
    assert.equal(activityViaView(bad), null, bad);
  }
  // Mal girişinin kaynağı: tek kart ve planın adımı panel asistanıdır; sesli asistan değil
  assert.ok(isPanelAssistantVia("asistan"));
  assert.ok(isPanelAssistantVia(via));
  assert.equal(isPanelAssistantVia("asistan-sesli"), false);
  assert.equal(isPanelAssistantVia(null), false);
  assert.match(code("src/server/actions/stok-girisi.ts"), /source: isPanelAssistantVia\(currentVia\(\)\) \? "asistan" : "panel"/);
});

// ---------------------------------------------------------------- Tarayıcı

test("kartın durumu: adımların durumu sunucudan gelir, sekmeye yazılır ve bozuksa düşer; tek kart aynen", () => {
  const card = planCard([step(), step()]);
  const steps = [
    { status: "undone" as const, message: "Eski fiyat yazıldı" },
    { status: "failed" as const, message: "Fiyat yazılamadı" },
  ];
  assert.deepEqual(restoreSteps(steps, 2), steps);
  assert.equal(restoreSteps(steps, 3), undefined, "adım sayısı tutmazsa yok");
  assert.equal(restoreSteps([{ status: "bitti" }, { status: "done" }], 2), undefined);
  assert.deepEqual(restoreSteps([{ status: "done", verify: "mismatch", fazla: 1 }, { status: "failed", verify: "mismatch" }], 2), [{ status: "done", verify: "mismatch" }, { status: "failed" }]);
  const restored = restoreCards([{ card, status: "failed", message: "x", steps }]);
  assert.deepEqual(restored?.[0].steps, steps);
  // İşlenirken kaydedilen plan sunucudan yeniden okunur, son bilinen adımlar kalır
  const running = restoreCards([{ card, status: "running", steps }]);
  assert.equal(running?.[0].status, "unknown");
  assert.equal(running?.[0].recheck, true);
  assert.deepEqual(running?.[0].steps, steps);
  // Tek kartta adım alanı yok (eski kartlar bayt bayt aynı)
  const single = { ...card, tool: "urun_tukendi_yap", steps: undefined };
  assert.deepEqual(Object.keys(restoreCards([{ card: single, status: "done", steps }])![0]).sort(), ["card", "status"]);
  // Sunucunun durumu kartın adımlarını yeniler; gelmezse öncekiler kalır
  const state: OpCardState = { card, status: "pending", steps };
  assert.deepEqual(serverCard(state, { status: "done", undoUntil: null }, "m", [{ status: "done" }, { status: "done" }]).steps, [{ status: "done" }, { status: "done" }]);
  assert.deepEqual(serverCard(state, { status: "done", undoUntil: null }, "m").steps, steps);
  assert.equal("steps" in serverCard({ card, status: "pending" }, { status: "done", undoUntil: null }, "m"), false);
});

// ---------------------------------------------------------------- Araç

function ctx(over: Partial<OpToolContext> = {}): OpToolContext & { emitted: OpCard[]; questions: unknown[] } {
  const emitted: OpCard[] = [];
  const questions: unknown[] = [];
  return { base: "", now: new Date(), user: { id: 7, role: "admin" }, emitCard: (c) => emitted.push(c), emitQuestion: (q) => questions.push(q), cards: { count: 0 }, emitted, questions, ...over };
}

test("araç: plan kartı açar, Claude'a adım adım özet (kişiye bağlı tutar yok); tek kart sayacı işlem araçlarıyla ortak; soru ekrana; personel açamaz", async () => {
  const shift = step({ tool: "vardiya_hafta_yaz", title: "2 kişinin vardiyası", lines: [{ label: "Ayşe · Cum 25", from: "Planlanmadı", to: "10:00–18:00" }], money: [{ label: "Aralık 2026 part-time ücreti (ayın bütün planı)", delta: 1250 }] });
  const card = planCard([step(), shift]);
  let mode: "ok" | "question" | "error" = "ok";
  const tool = planTool({
    planSteps: async () => {
      if (mode === "question") throw new QuestionError("2. adım (zayi_ikram_ekle): Hangi şube?", { field: "sube", text: "Hangi şube?", options: [{ label: "Tuzla", value: "Tuzla" }] });
      if (mode === "error") throw new ToolInputError("1. adım: bulunamadı");
      return card;
    },
  });
  assert.equal(tool.name, PLAN_TOOL);
  assert.ok(tool.description.endsWith(OP_TAIL));
  const c = ctx();
  const out = await tool.run({ adimlar: [] }, c);
  assert.equal(c.emitted.length, 1);
  assert.match(String(out.durum), /henüz hiçbir şey değişmedi/);
  const adimlar = out.adimlar as { adim: number; islem: string; satirlar: string[]; paraEtkisi?: string[] }[];
  assert.deepEqual(
    adimlar.map((a) => [a.adim, a.islem]),
    [
      [1, "hammadde_fiyati_degistir"],
      [2, "vardiya_hafta_yaz"],
    ],
  );
  assert.deepEqual(adimlar[0].paraEtkisi, ["Paket fiyatı: +8,00 ₺"]);
  // Part-time ücreti kişiye bağlı: tutar modele gitmez (tek kartın kuralı)
  assert.deepEqual(adimlar[1].paraEtkisi, ["Part-time ücret farkı kartta gösterildi (tutar yalnız kartta)"]);
  assert.doesNotMatch(JSON.stringify(out), /1\.250|1250/);
  assert.deepEqual(cardResult(card), out);
  // Aynı yanıtta ikinci kart (plan ya da tek işlem) açılmaz
  await assert.rejects(tool.run({}, c), /zaten bir onay kartı/);
  const ops = opTools({ plan: async (name) => ({ ...card, tool: name, steps: undefined }) });
  await assert.rejects(ops[0].run({ urun: "Latte" }, c), /zaten bir onay kartı/);
  // Soru: ekrana seçenekler, hak geri verilir
  mode = "question";
  const q = ctx();
  await assert.rejects(tool.run({}, q), QuestionError);
  assert.equal(q.questions.length, 1);
  assert.equal(q.cards!.count, 0);
  mode = "error";
  await assert.rejects(tool.run({}, q), ToolInputError);
  assert.equal(q.cards!.count, 0);
  // Personel kart açamaz
  mode = "ok";
  const staff = ctx({ user: { id: 9, role: "staff" } });
  await assert.rejects(tool.run({}, staff), /yalnız yönetici/);
  assert.equal(staff.emitted.length, 0);
});

test("araç listesi: plan aracı en sonda (önceki araçların baytları değişmez); istem aracı tanıtır ve tek kart kuralı sürer", () => {
  const deps = {
    unlinked: async () => ({ items: [], total: 0 }),
    kapali: async () => null,
    plan: async () => planCard([step(), step()]),
  } as unknown as Parameters<typeof allAssistantTools>[1];
  const without = allAssistantTools([], deps).map((t) => t.name);
  const withPlan = allAssistantTools([], { ...deps, planSteps: async () => planCard([step(), step()]) }).map((t) => t.name);
  assert.deepEqual(withPlan.slice(0, -1), without);
  assert.equal(withPlan[withPlan.length - 1], PLAN_TOOL);
  assert.ok(SYSTEM_PROMPT.includes("bir yanıtta en çok BİR işlem aracı çağır"));
  assert.ok(SYSTEM_PROMPT.includes("TEK cok_adimli_plan kartıyla hazırla"));
});

// ---------------------------------------------------------------- Kaynak

test("kaynak: plan sohbet ucunda yalnız önizler; onay her adımı tek kartın yolundan geçirir (yeniden ayrıştırma, rol, bayatlık, şube, iz)", () => {
  // Sohbet ucu: uygulama, onay ve sözleşme yok; önizleme ve rol sözleşmeden
  const plan = code("src/server/assistant-ops/plan.ts");
  assert.doesNotMatch(plan, /from "\.\/(apply|confirm|contract|verify)"/);
  assert.doesNotMatch(plan, /from "@\/server\/actions\//);
  const planSteps = plan.slice(plan.indexOf("export async function planSteps("));
  for (const must of ["opAllowed(a.islem, me.role)", "OP_INPUTS[a.islem].safeParse(json)", "previewOf(st.name).preview(", "checkPlan(", "planClash(", "createStepPlan("]) assert.ok(planSteps.includes(must), must);
  // Onay tarafı
  const confirm = code("src/server/assistant-ops/confirm.ts");
  const body = confirm.slice(confirm.indexOf("async function confirmSteps("));
  for (const must of [
    "stepsOf(row)",
    // Rol sözleşmeden, müdürde şube de (AS1-6; opRefusal → canUse)
    "opRefusal(me, st.parts.name, st.row.branch)",
    "runPlan(steps, runner)",
    "runViaAssistantPlan(short, i + 1, n,",
    "scoped(st.row,",
    "const stale = await staleOf(st);",
    "verifyDone(st.row, st.parts,",
    "undoPlan(steps, applied, runner)",
  ]) {
    assert.ok(body.includes(must), must);
  }
  // Bayatlık iki kez: önce bütün adımlar (hiçbiri yazılmadan), sonra her adımın hemen öncesinde
  assert.equal((body.match(/await staleOf\(st\)/g) ?? []).length, 2);
  const stepsOf = confirm.slice(confirm.indexOf("async function stepsOf("), confirm.indexOf("async function confirmSteps("));
  for (const must of ["PLAN_KAYDI.safeParse(row.input)", "partsOf(r)", "rows.length !== n", "checkPlan("]) assert.ok(stepsOf.includes(must), must);
  // Adım satırı kendi başına tüketilmez, okunmaz, vazgeçilmez, geri alınmaz
  const store = code("src/server/assistant-ops/store.ts");
  assert.match(store, /const bekleyen = [\s\S]{0,300}?isNull\(s\.assistantOps\.planId\)/);
  for (const fn of ["consumePlan", "ilkOnayiYaz", "consumeIkinci"]) {
    const start = store.indexOf(`export async function ${fn}(`);
    assert.match(store.slice(start, store.indexOf("export ", start + 10)), /\.where\(\s*(and\(\s*)?bekleyen\(id, userId, now\)/, fn);
  }
  for (const fn of ["getPlan", "cancelPlan", "claimUndo", "settleStuck", "expirePlan", "finishPlan", "finishUndo"]) {
    const start = store.indexOf(`export async function ${fn}(`);
    const end = store.indexOf("export ", start + 10);
    assert.match(store.slice(start, end), /isNull\(s\.assistantOps\.planId\)/, fn);
  }
  // Ses kanalına yazma aracı eklenmez: plan aracı yalnız panelin araç listesinde
  for (const f of ["src/server/asistan-ses/belge-varsayilan.ts", "src/server/asistan-ses/belge.ts"]) assert.doesNotMatch(read(f), /cok_adimli_plan|planSteps/, f);
});
