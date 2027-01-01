// Asistanın personel ve reçete kartları ve yüksek riskli kartın çift onayı (AS1-5; docs/ASISTAN-ISLEMLER.md § 1.18),
// veritabanısız: ücret çizelgesinin "şu aydan itibaren" ve "yalnız bu ay" kuralı (önceki aylar hiçbir zaman değişmez),
// yeniden yazılan tutarın denetimi, ücretin kapsam sorusu, kişiye bağlı tutarın modele gitmemesi, planın kartında çift
// onayın tutarları ve çakışma, sözleşme ve kaynak taraması. Veritabanıyla uçtan uca: tests/asistan-personel-db.test.ts.
// Çalıştırma: npx tsx --test tests/asistan-personel.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import { monthAmbiguity, PAY_CHANGE, PAY_WORDS } from "../src/lib/assistant/ambiguity";
import { OP_META, personalMoneyNote, typedAmountMatches } from "../src/lib/assistant/op-contract";
import { OP_INPUTS, OP_NAMES, type OpName, PLAN_SPEC } from "../src/lib/assistant/op-specs";
import { confirmAmountsOf, OP_TTL_MS, type OpCard, type OpPlanStepCard } from "../src/lib/assistant/ops";
import { planCardBody, planClash, readsWarning } from "../src/lib/assistant/plan-card";
import type { AssistantTurn } from "../src/lib/assistant/protocol";
import { changedPayMonths, payAt, payTimelineChange, sameTimeline, timelineOf, type PayChange, type PayTimeline } from "../src/lib/staff-pay";
import { cardResult } from "../src/server/ai/assistant/op-tools";
import { ASLA_VERILMEYEN, SES_ARAC_ADLARI } from "../src/server/asistan-ses/matris";
import { turkceKaynak } from "./helpers/turkce-kaynak";

const read = turkceKaynak;
const code = (p: string) =>
  read(p)
    .split("\n")
    .filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l))
    .join("\n");

const pay = (netSalary: number, extras = 0, dailyWage = 0, mealCard = false) => ({ netSalary, extras, mealCard, dailyWage });
const change = (over: Partial<PayChange> & Pick<PayChange, "month" | "pay">): PayChange => ({ onlyMonth: false, startMonth: null, ...over });
const months = (from: string, n: number) => Array.from({ length: n }, (_, i) => {
  const [y, m] = from.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + i, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
});

// ---------------------------------------------------------------- Ücret çizelgesi

test("ücret: 'şu aydan itibaren' o aya sürüm yazar, önceki aylar hiçbir zaman değişmez (verisi olmayanlar da)", () => {
  // Başladığı ayı boş kişi: taban değişmez, her zaman sürüm (ekranın 'all'ı ve taban yazımı yok)
  const t = timelineOf(pay(30_000, 1_000), []);
  const next = payTimelineChange(t, change({ month: "2027-01", pay: { netSalary: 35_000 } }));
  assert.deepEqual(next, { base: pay(30_000, 1_000), versions: [{ fromMonth: "2027-01", ...pay(35_000, 1_000) }] });
  assert.deepEqual(changedPayMonths(t, next, months("2025-01", 36)), months("2027-01", 12));
  // Başladığı ay değişiklik ayıysa taban yazılır (önceki ay zaten yok)
  const started = payTimelineChange(t, change({ month: "2027-01", startMonth: "2027-01", pay: { netSalary: 35_000 } }));
  assert.deepEqual(started, { base: pay(35_000, 1_000), versions: [] });
  // Verilmeyen alan o ayın değerinde kalır; yemek kartı işareti hiç değişmez
  const meal = timelineOf(pay(30_000, 500, 0, true), [{ fromMonth: "2026-10", ...pay(32_000, 700, 0, true) }]);
  const extras = payTimelineChange(meal, change({ month: "2027-01", pay: { extras: 900 } }));
  assert.deepEqual(payAt(extras, "2027-01"), pay(32_000, 900, 0, true));
  assert.deepEqual(payAt(extras, "2026-12"), pay(32_000, 700, 0, true));
});

test("ücret: sonraki planlı değişiklik kalır, gereksiz sürüm kalkar, aynı değer değişiklik değildir", () => {
  const t = timelineOf(pay(30_000), [{ fromMonth: "2027-03", ...pay(40_000) }]);
  const next = payTimelineChange(t, change({ month: "2027-01", pay: { netSalary: 35_000 } }));
  assert.deepEqual(next.versions.map((v) => [v.fromMonth, v.netSalary]), [["2027-01", 35_000], ["2027-03", 40_000]]);
  // O ayın sürümü bir önceki ayla aynı olunca kalkar (Maaşlar ekranının kuralı)
  const back = payTimelineChange(next, change({ month: "2027-01", pay: { netSalary: 30_000 } }));
  assert.ok(sameTimeline(back, t));
  // Değer zaten buysa çizelge aynı (kart "değişiklik yok" der)
  assert.ok(sameTimeline(payTimelineChange(t, change({ month: "2027-01", pay: { netSalary: 30_000 } })), t));
});

test("ücret: 'yalnız bu ay' sonraki ayı eski tutarına sabitler; kişinin son ayı olsa da (son ay sonradan uzayabilir)", () => {
  const t = timelineOf(pay(30_000), []);
  const only = payTimelineChange(t, change({ month: "2027-01", onlyMonth: true, pay: { netSalary: 45_000 } }));
  assert.deepEqual(only.versions.map((v) => [v.fromMonth, v.netSalary]), [["2027-01", 45_000], ["2027-02", 30_000]]);
  assert.deepEqual(changedPayMonths(t, only, months("2026-06", 18)), ["2027-01"]);
  // Kişinin son ayına bakmaz: son ayında da sonraki ay eski tutarında yazılır (son ay sonradan uzar ya da kalkarsa
  // "yalnız o ay" sonraki aylara geçmez; aralık dışındaki sürüm hesaba girmez). Veritabanında: asistan-personel-db
  assert.doesNotMatch(code("src/lib/staff-pay.ts"), /endMonth/);
  // Sonraki ayda zaten sürüm varsa ona dokunulmaz
  const planned = timelineOf(pay(30_000), [{ fromMonth: "2027-02", ...pay(33_000) }]);
  const keep = payTimelineChange(planned, change({ month: "2027-01", onlyMonth: true, pay: { netSalary: 45_000 } }));
  assert.deepEqual(keep.versions.map((v) => [v.fromMonth, v.netSalary]), [["2027-01", 45_000], ["2027-02", 33_000]]);
  // Part-time: günlük ücret
  const pt = timelineOf(pay(0, 0, 1_200), []);
  const daily = payTimelineChange(pt, change({ month: "2027-01", onlyMonth: true, pay: { dailyWage: 1_500 } }));
  assert.deepEqual([payAt(daily, "2026-12").dailyWage, payAt(daily, "2027-01").dailyWage, payAt(daily, "2027-02").dailyWage], [1_200, 1_500, 1_200]);
});

// ---------------------------------------------------------------- Çift onay

test("çift onay: yeniden yazılan tutar kuruşu kuruşuna aynı olmalı; Türkçe ve İngilizce yazım, ₺ ve TL olur", () => {
  for (const s of ["12.500", "12500", "12.500,00", "12500.00", "₺12.500", "12.500 TL", " 12 500 "]) assert.equal(typedAmountMatches(s, 12_500), true, s);
  for (const s of ["12.499", "12,5", "125", "", "%12500", "12500%", "on iki bin", "x".repeat(41)]) assert.equal(typedAmountMatches(s, 12_500), false, s);
  assert.equal(typedAmountMatches("1.250,50", 1250.5), true);
  assert.equal(typedAmountMatches("1250,51", 1250.5), false);
  for (const v of [12_500, null, undefined, ["12500"], { v: 12_500 }]) assert.equal(typedAmountMatches(v, 12_500), false, String(v));
  assert.equal(typedAmountMatches("100", Number.NaN), false);
});

test("çift onay: yüksek riskli altı işlem; önizlemeleri tutarı verir, kart açılırken ve onayda sunucu denetler", () => {
  assert.deepEqual(OP_NAMES.filter((n) => OP_META[n].risk === "yuksek").sort(), ["fatura_odendi", "faturasiz_alim_odendi", "personel_ise_giris", "personel_ucret_degistir", "tedarikci_borcu_ekle", "tedarikci_odemesi_ekle"]);
  const preview = read("src/server/assistant-ops/preview.ts");
  assert.equal((preview.match(/^ {8}confirmAmounts[,:]/gm) ?? []).length, 6);
  const plan = code("src/server/assistant-ops/plan.ts");
  assert.equal((plan.match(/doubleConfirm\((name|st\.name), /g) ?? []).length, 2);
  // Onay: tüketimden önce saklı kartla (tarayıcının kartı değil), yalnız ikinci aşamada; sunucu eylemi yazılanı iletir
  const confirm = code("src/server/assistant-ops/confirm.ts");
  const tutar = confirm.indexOf("retypeRefusal(row, istek.anahtar ? typed : null");
  assert.ok(tutar > 0 && tutar < confirm.indexOf("consumeIkinci(row.id"));
  assert.match(confirm, /\(row\.preview \?\? \{\}\) as \{ card\?:/);
  assert.match(code("src/server/actions/assistant-ops.ts"), /confirmOp\(opUser\(me\), opId, new Date\(\), Array\.isArray\(typed\)/);
  // Kart: tutar alanları ikinci soruda, Kesin yap yazılanlar tutunca; aynı işlevle denetlenir
  const ui = code("src/components/panel/assistant/op-card.tsx");
  assert.match(code("src/components/panel/assistant/kart-onay.ts"), /confirmAssistantOp\(card\.id, anahtar \? typed : \[\]/);
  assert.match(ui, /typedAmountMatches\(/);
  assert.match(ui, /inputMode="decimal"/);
});

const step = (over: Partial<OpPlanStepCard>): OpPlanStepCard => ({
  tool: "urun_fiyati_degistir",
  title: "Latte M fiyatı 90 ₺ olacak",
  subject: "Latte M",
  branch: "Bütün şubeler (menü ortak)",
  day: "21 Aralık Pazartesi 2026",
  lines: [],
  effects: [],
  undo: "Sonuç kartındaki Geri al eski fiyatı geri yazar.",
  undoable: true,
  warnings: [],
  ...over,
});

test("çift onay: planın kartı yüksek riskli adımların tutarlarını adım sırasıyla taşır; yoksa alan hiç yazılmaz", () => {
  const plain = planCardBody([step({}), step({ tool: "urun_tukendi_yap" })]);
  assert.equal("confirmAmounts" in plain, false);
  const body = planCardBody([
    step({}),
    step({ tool: "fatura_odendi", confirmAmounts: [{ label: "Faturanın tutarı", amount: 600 }] }),
    step({ tool: "personel_ucret_degistir", confirmAmounts: [{ label: "Yeni net maaş (aylık)", amount: 35_000 }, { label: "Yeni ek ödeme (aylık)", amount: 2_000 }] }),
  ]);
  assert.deepEqual(confirmAmountsOf(body), [
    { label: "2. adım: Faturanın tutarı", amount: 600 },
    { label: "3. adım: Yeni net maaş (aylık)", amount: 35_000 },
    { label: "3. adım: Yeni ek ödeme (aylık)", amount: 2_000 },
  ]);
  // Bozuk (tarayıcıdan gelen) tutar yok sayılır
  assert.deepEqual(confirmAmountsOf({ confirmAmounts: [{ label: "x", amount: Number.NaN }, null, { label: 3, amount: 1 }] as never }), []);
});

test("plan: aynı kişinin ücreti ve son ayı, aynı ürünün iki reçete önerisi tek planda olmaz; işe giriş yalnız son adım", () => {
  assert.deepEqual(planClash([{ name: "personel_ucret_degistir", args: { id: 7 } }, { name: "personel_bitis_ayi", args: { id: 7 } }])?.key, "personel:7");
  assert.equal(planClash([{ name: "personel_ucret_degistir", args: { id: 7 } }, { name: "personel_bitis_ayi", args: { id: 8 } }]), null);
  assert.equal(planClash([{ name: "recete_degisikligi_oner", args: { productId: 3 } }, { name: "recete_degisikligi_oner", args: { productId: 3 } }])?.key, "recete-oneri:3");
  assert.equal(planClash([{ name: "personel_ise_giris", args: { name: "Ali" } }, { name: "personel_ise_giris", args: { name: "Ali" } }]), null);
  assert.equal(OP_META.personel_ise_giris.undo, "ekran");
  assert.match(PLAN_SPEC.description, /tedarikci_odemesi_ekle, tedarikci_borcu_ekle, faturasiz_alim_odendi, faturasiz_alim_islemi › bekle, personel_ise_giris, kasa_satiri_islemi › gidere_yaz, kasa_epostasini_yeniden_gonder, giderler_islemi ile YENİ kayıt, site_satislarini_yenile\) yalnız SON adım/);
  assert.match(readsWarning("recete_degisikligi_oner", [0]), /^Birim maliyet ve kâr farkı hammaddelerin şimdiki fiyatıyla/);
});

// ---------------------------------------------------------------- Netleştirme

const said = (...texts: string[]): AssistantTurn[] => texts.map((text, i) => ({ role: i % 2 ? "assistant" : "user", text }));
const payAsk = (turns: AssistantTurn[] | undefined, kisi = "Ahmet") => monthAmbiguity({ turns, month: "2027-01", names: [kisi, "Tuzla", "Marina", ...PAY_WORDS], topic: PAY_CHANGE });

test("ücret: kapsam söylenmediyse 'şu aydan itibaren mi, yalnız bu ay mı' her zaman sorulur (plan § 4.4 zorunlu soru); söylendiyse kart", () => {
  for (const text of [
    "Ahmet'in maaşı 40 bin olsun",
    "Ahmet'in net maaşını 40.000 yap",
    "Ahmet'in günlük ücreti 1500 TL olsun",
    "Ahmet'e zam yap 45 bin",
    "Tuzla Ahmet maaş 40000",
    // Sade olmayan istek de: yüksek riskli işte soru sunucuda zorlanır (modelin seçtiği kapsamla kart açılmaz)
    "Ahmet'in maaşını 40 bine çıkar",
    "Ahmet'in maaşı 40 bin olsun çünkü terfi aldı",
    // Çıplak "bu ay", ay adı, "aylık" (ücretin adı) ve tek başına "sadece" kapsam söylemez (AS1-6 incelemesi; önceden kart açılıyordu)
    "Ahmet'in maaşı bu ay 40.000 olsun",
    "Ahmet'in maaşı Ocak'ta 40 bin olsun",
    "Ahmet'in aylık maaşı 40 bin olsun",
    "Sadece Ahmet'in maaşı 40 bin olsun",
  ]) {
    const q = payAsk(said(text));
    assert.ok(q, text);
    assert.deepEqual([q.field, q.text, q.options.map((o) => o.value)], ["kapsam", "Yeni ücret hangi aylarda geçerli?", ["Ocak 2027 ve sonraki her ay", "Yalnız Ocak 2027"]], text);
  }
  for (const text of [
    "Ahmet'in maaşı ocaktan itibaren 40 bin olsun",
    "Ahmet'in maaşı yalnız bu ay 40 bin olsun",
    "Ahmet'in maaşı sadece ocakta 40 bin",
    "Ahmet'in maaşı her ay 40 bin olsun",
    "Ahmet'in maaşı artık 40.000",
    "Bundan sonra Ahmet'in maaşı 40 bin",
    "Ahmet'in işe girişini yap",
  ]) {
    assert.equal(payAsk(said(text)), null, text);
  }
  // Sorudan sonra yeniden sorulmaz; konuşmayı vermeyen kanalda (sesli) sorulmaz
  assert.equal(payAsk(said("Ahmet'in maaşı 40 bin olsun", "Yeni ücret hangi aylarda geçerli?\n\n[Seçenekli soru: …]", "Yalnız Ocak 2027")), null);
  assert.equal(payAsk(undefined), null);
  // Başka bir soru (şube) kapsamı söylemez; önceki kartın kapsamı yeni isteğe taşınmaz
  assert.ok(payAsk(said("Ahmet'in maaşı 40 bin olsun", "Hangi şube?\n\n[Seçenekli soru: …]", "Tuzla")));
  assert.ok(payAsk(said("Ayşe'nin maaşı yalnız bu ay 30 bin olsun", "[Onay kartı: …]", "Ahmet'in maaşı da 40 bin olsun")));
  // Hatırlatıcının sorusu değişmedi
  const rem = monthAmbiguity({ turns: said("5 Ocak'ta depo kirası 12.000 hatırlat"), month: "2027-01", names: ["Tuzla", "Marina"] });
  assert.deepEqual([rem?.field, rem?.text], ["tekrar", "Her ay mı, yalnız bir kez mi?"]);
});

// ---------------------------------------------------------------- Gizlilik

const opCard = (over: Partial<OpCard>): OpCard => ({
  id: "11111111-2222-4333-8444-555555555555",
  tool: "personel_ucret_degistir",
  title: "Ahmet Yılmaz için ücret değişecek (Tuzla, Ocak 2027 itibarıyla)",
  subject: "Ahmet Yılmaz",
  branch: "Tuzla",
  day: "Ocak 2027",
  lines: [
    { label: "Kişi", to: "Ahmet Yılmaz" },
    { label: "Net maaş (aylık)", from: "30.000,00 ₺", to: "35.000,00 ₺", personal: true },
    { label: "Geçerli olduğu aylar", to: "Ocak 2027 ve sonrası; önceki aylar eski tutarla" },
  ],
  effects: ["gelirGider", "nakit"],
  money: [{ label: "Ocak 2027 ve sonrası bordro maliyeti (işveren, aylık)", delta: 7_342.18, month: "2027-01" }],
  undo: "Sonuç kartındaki Geri al önceki ücreti geri yazar (bu arada değişmediyse).",
  undoable: true,
  warnings: [],
  confirmAmounts: [{ label: "Yeni net maaş (aylık)", amount: 35_000 }],
  note: null,
  expiresAt: new Date(Date.now() + OP_TTL_MS).toISOString(),
  ...over,
});

test("gizlilik: personel kartının ücreti, bordro farkı ve çift onay tutarı modele gitmez; kişi ve ay gider", () => {
  for (const tool of ["personel_ise_giris", "personel_bitis_ayi", "personel_ucret_degistir"] as const) {
    assert.equal(OP_META[tool].moneyPersonal, true, tool);
    const out = JSON.stringify(cardResult(opCard({ tool })));
    assert.doesNotMatch(out, /₺|30\.000|35\.000|35000|7\.342|7342/, tool);
    assert.match(out, /Net maaş \(aylık\): \(tutar yalnız kartta\)/, tool);
    assert.match(out, /Bordro maliyeti farkı kartta gösterildi \(tutar yalnız kartta\)/, tool);
    assert.match(out, /Ahmet Yılmaz/, tool);
    assert.equal(personalMoneyNote(tool), "Bordro maliyeti farkı kartta gösterildi (tutar yalnız kartta)");
  }
  // Planın adımında da
  const plan = opCard({ tool: "cok_adimli_plan", lines: [], money: [], steps: [step({ tool: "personel_ucret_degistir", lines: opCard({}).lines, money: opCard({}).money })] });
  assert.doesNotMatch(JSON.stringify(cardResult(plan)), /₺|35\.000|7\.342/);
  // Vardiyanın metni ve reçete önerisinin (kişiye bağlı olmayan) tutarı değişmedi
  assert.equal(personalMoneyNote("vardiya_hucre_yaz"), "Part-time ücret farkı kartta gösterildi (tutar yalnız kartta)");
  const recipe = JSON.stringify(cardResult(opCard({ tool: "recete_degisikligi_oner", lines: [{ label: "Süt", from: "200 ml", to: "220 ml" }], money: [{ label: "Birim maliyet (adet başına, onaylanırsa)", delta: 1.2 }], confirmAmounts: undefined })));
  assert.match(recipe, /Süt: 200 ml → 220 ml/);
  assert.match(recipe, /\+1,20 ₺/);
  assert.equal(OP_META.recete_degisikligi_oner.moneyPersonal, undefined);
});

// ---------------------------------------------------------------- Sözleşme ve kaynak

/** AS1-5'in dört kartı */
const YENI: readonly OpName[] = ["personel_ise_giris", "personel_bitis_ayi", "personel_ucret_degistir", "recete_degisikligi_oner"];

test("sözleşme: dört yeni araç yan yana; girdileri strict; dar eylemler, saveStaff ve saveRecipe yok", () => {
  // AS1-5'in dört aracı, AS1-6'nın ikisinden hemen önce (önceki araçların sırası değişmez; yeni kartlar sona eklenir)
  const ilk = OP_NAMES.indexOf(YENI[0]);
  assert.deepEqual(OP_NAMES.slice(ilk, ilk + 6), [...YENI, "sayim_miktari", "aylik_ayar_degistir"]);
  assert.deepEqual(
    Object.fromEntries(YENI.map((n) => [n, [OP_META[n].risk, OP_META[n].action, OP_META[n].undo]])),
    {
      personel_ise_giris: ["yuksek", "costs.ts:hireStaff", "ekran"],
      personel_bitis_ayi: ["orta", "costs.ts:endStaff", "kart"],
      personel_ucret_degistir: ["yuksek", "costs.ts:setStaffPay", "kart"],
      recete_degisikligi_oner: ["orta", "recipe-requests.ts:proposeRecipeChanges", "kart"],
    },
  );
  // Fazla alan ve kapsamsız ücret geçmez; tutarsız ücret geçmez
  assert.equal(OP_INPUTS.personel_ucret_degistir.safeParse({ kisi: "Ahmet", netMaas: 40_000, kapsam: "bu_aydan_itibaren", id: 5 }).success, false);
  assert.equal(OP_INPUTS.personel_ucret_degistir.safeParse({ kisi: "Ahmet", netMaas: 40_000 }).success, false);
  assert.equal(OP_INPUTS.personel_ucret_degistir.safeParse({ kisi: "Ahmet", kapsam: "yalniz_bu_ay" }).success, false);
  assert.equal(OP_INPUTS.personel_ucret_degistir.safeParse({ kisi: "Ahmet", netMaas: 40_000, kapsam: "yalniz_bu_ay", ay: "2027-1" }).success, false);
  assert.equal(OP_INPUTS.personel_ucret_degistir.safeParse({ kisi: "Ahmet", netMaas: 40_000, kapsam: "bu_aydan_itibaren", ay: "2027-01" }).success, true);
  assert.equal(OP_INPUTS.personel_bitis_ayi.safeParse({ kisi: "Ahmet", sonAy: null }).success, true);
  assert.equal(OP_INPUTS.personel_ise_giris.safeParse({ kisi: "Ahmet", tur: "stajyer" }).success, false);
  assert.equal(OP_INPUTS.recete_degisikligi_oner.safeParse({ urun: "Latte", hammadde: "Süt", miktar: 0 }).success, false);
  // Dar eylemler tek kişiye dokunur: saveStaff'ın yolu (liste, silme, 'all') yok
  const costs = code("src/server/actions/costs.ts");
  const narrow = costs.slice(costs.indexOf("export async function hireStaff"), costs.indexOf("export async function deleteStaffVersion"));
  assert.doesNotMatch(narrow, /saveStaff\(|effectiveFrom: "all"|"all"/);
  for (const fn of ["hireStaff", "setStaffPay", "restoreStaffPay"]) {
    assert.match(narrow, new RegExp(`export async function ${fn}\\([\\s\\S]*?await requireAdmin\\((?:"sube")?\\);\\s*await ekranAcikOlmali\\("/panel/personel"\\);`), fn);
  }
  assert.equal((narrow.match(/assertPayMonthsOpen\(tx, /g) ?? []).length, 3);
  assert.equal((narrow.match(/assertLegalClosedKept\(tx, lock, \[data\.id\]\)/g) ?? []).length, 2);
  // Ses kanalına yazma aracı eklenmez
  for (const n of [...YENI, "sayim_miktari", "aylik_ayar_degistir"]) {
    assert.ok((ASLA_VERILMEYEN as readonly string[]).includes(n), n);
    assert.equal((SES_ARAC_ADLARI as readonly string[]).includes(n), false, n);
  }
});

test("ücret çizelgesi saf: veritabanı ve sunucu yok", () => {
  const src = code("src/lib/staff-pay.ts");
  assert.doesNotMatch(src, /@\/server|server-only|getDb/);
  const t: PayTimeline = timelineOf(pay(1), [{ fromMonth: "2027-02", ...pay(2) }, { fromMonth: "2027-01", ...pay(3) }]);
  assert.deepEqual(t.versions.map((v) => v.fromMonth), ["2027-01", "2027-02"]);
});
