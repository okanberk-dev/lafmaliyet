// Asistanın sayım satırı, ay bazlı ayar ve müdür yarısı, veritabanısız (docs/ASISTAN-ISLEMLER.md § 1.19; docs/planlar/
// asistan-2.md § 9 madde 6, AS1-6): müdüre açılan işlemler sözleşmeden, müdürün araç listesi ve istemi, kart aracının rol
// kapısı, ayarın kapsam sorusu, ses kanalı ve kaynak kuralları. Veritabanıyla uçtan uca: tests/asistan-sayim-ayar-db.test.ts.
// Claude'a istek gitmez.

import assert from "node:assert/strict";
import { test } from "node:test";

import { monthAmbiguity, SETTING_CHANGE, settingScopeQuestion } from "../src/lib/assistant/ambiguity";
import { OP_META, opAllowed } from "../src/lib/assistant/op-contract";
import { ARAC_ADLARI, OP_GRUPLARI, OP_NAMES, OP_SPECS, type OpName } from "../src/lib/assistant/op-specs";
import type { OpCard } from "../src/lib/assistant/ops";
import { DEFAULT_SUGGESTIONS, MANAGER_SUGGESTIONS, suggestionsFor } from "../src/lib/assistant/page-context";
import type { AssistantTurn } from "../src/lib/assistant/protocol";
import { canOpen } from "../src/lib/roles";
import { opTools, type OpToolContext } from "../src/server/ai/assistant/op-tools";
import { MANAGER_PROMPT, SYSTEM_PROMPT } from "../src/server/ai/assistant/prompt";
import { managerAssistantTools, MANAGER_READS } from "../src/server/ai/assistant/tool-defs";
import { ASLA_VERILMEYEN } from "../src/server/asistan-ses/matris";
import { turkceKaynak } from "./helpers/turkce-kaynak";

const read = turkceKaynak;
/** Yorumsuz kaynak (kaynak kuralları yorumdaki sözcüklere takılmasın) */
const code = (p: string) => read(p).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

/** Müdüre açık işlemler: tek tek seçildi (rolünün ekranda yaptığı, şubeye özgü, tutar yazmayan işler) */
const MANAGER_OPS: readonly OpName[] = [
  "zayi_ikram_ekle",
  "vardiya_hucre_yaz",
  "vardiya_hafta_yaz",
  "vardiya_hafta_kopyala",
  "vardiya_gun_bosalt",
  "sayim_miktari",
  // T25, § 2.8
  "kontrol_maddesi_yanitla",
  "karaoke_sayaci_baslat",
  "karaoke_uzat",
  "karaoke_bitir",
  "hatirlaticim_kaydet",
  "hatirlaticim_tamamla",
  "hatirlaticim_ertele",
];
/** Modelin gördüğü adlar: karaoke ve kişisel hatırlatıcının kartları tek araçta (§ 1.22) */
const MANAGER_ARACLARI = ["zayi_ikram_ekle", "vardiya_hucre_yaz", "vardiya_hafta_yaz", "vardiya_hafta_kopyala", "vardiya_gun_bosalt", "sayim_miktari", "kontrol_maddesi_yanitla", "karaoke_islemi", "hatirlaticim_islemi"];

const never = async (): Promise<never> => {
  throw new Error("çağrılmaz");
};
const fakeCard = (tool: OpName): OpCard => ({
  id: "00000000-0000-4000-8000-000000000001",
  tool,
  title: "Kart",
  subject: "Kart",
  branch: "Tuzla",
  day: "Aralık 2026",
  lines: [],
  effects: ["stok"],
  undo: "Geri al",
  undoable: true,
  warnings: [],
  money: [],
  note: null,
  expiresAt: new Date(Date.now() + 600_000).toISOString(),
});

test("sözleşme: müdür yalnız seçilmiş on üç işlemde; personel hiçbirinde; yönetici hepsinde", () => {
  assert.deepEqual(
    OP_NAMES.filter((n) => opAllowed(n, "manager")),
    OP_SPECS.map((s) => s.name).filter((n) => MANAGER_OPS.includes(n)),
  );
  assert.equal(OP_NAMES.filter((n) => opAllowed(n, "staff")).length, 0);
  assert.equal(OP_NAMES.filter((n) => opAllowed(n, "accountant")).length, 0);
  assert.ok(OP_NAMES.every((n) => opAllowed(n, "admin")));
  // Ay bazlı ayar işletme geneli ve yöneticinin (Ayarlar müdüre kapalı)
  assert.deepEqual(OP_META.aylik_ayar_degistir.roles, ["admin"]);
  assert.equal(OP_META.aylik_ayar_degistir.scope, "isletme");
  assert.equal(OP_META.aylik_ayar_degistir.money, true);
  // Sayım şubeye özgü, tutar yazmaz, kartla geri alınır (ilk sayım hariç: önizleme undoable false)
  assert.deepEqual([OP_META.sayim_miktari.scope, OP_META.sayim_miktari.money, OP_META.sayim_miktari.undo], ["sube", false, "kart"]);
});

test("müdürün araç listesi: yalnız stok okumaları ve müdüre açık işlemler; Claude bağlantısı, rehberler ve plan yok", () => {
  const names = managerAssistantTools({ plan: never, stockAccess: never, ledger: never, recentEntries: async () => [] }).map((t) => t.name);
  // Önce stok okumaları (stockTools'un sırasıyla), sonra işlem araçları katalog sırasıyla
  assert.deepEqual(names.slice(0, 2).sort(), [...MANAGER_READS].sort());
  assert.deepEqual(names.slice(2), ARAC_ADLARI.filter((n) => MANAGER_ARACLARI.includes(n)));
  assert.equal(names.length, 11);
  assert.deepEqual(MANAGER_READS, ["stok_durumu", "stok_hareketleri"]);
  for (const hidden of ["ay_ozeti", "urun_karliligi", "odemeler", "kasa_raporlari", "panel_rehberi", "islem_rehberi", "stok_donemi", "vardiya", "cok_adimli_plan"]) assert.ok(!names.includes(hidden), hidden);
  // Yöneticinin listesi: bütün işlem araçları katalog sırasıyla (gruptaki kartlar tek araç, T24)
  assert.deepEqual(
    opTools({ plan: never }).map((t) => t.name),
    ARAC_ADLARI,
  );
  // Gruplu araç müdüre ancak içindeki her kart müdürünse açılır: karışık grup yok
  for (const [ad, g] of Object.entries(OP_GRUPLARI)) for (const n of Object.values(g.isler)) assert.equal(MANAGER_OPS.includes(n), MANAGER_ARACLARI.includes(ad), n);
});

test("kart aracı: personel kart açamaz; müdür aracı planı müdürle (şubesiyle) çağırır", async () => {
  const calls: { name: string; user: OpToolContext["user"] }[] = [];
  const tools = opTools({ plan: async (name, _input, ctx) => (calls.push({ name, user: ctx.user }), fakeCard(name as OpName)) }, "manager");
  const sayim = tools.find((t) => t.name === "sayim_miktari")!;
  const staff: OpToolContext = { base: "", now: new Date(), user: { id: 9, role: "staff" }, cards: { count: 0 } };
  await assert.rejects(sayim.run({ hammadde: "Süt", miktar: 1 }, staff), /yalnız yönetici/);
  assert.equal(calls.length, 0);
  const cards: OpCard[] = [];
  const manager: OpToolContext = { base: "", now: new Date(), user: { id: 5, role: "manager", branchId: "tuzla" }, cards: { count: 0 }, emitCard: (c) => cards.push(c) };
  const out = (await sayim.run({ hammadde: "Süt", miktar: 1 }, manager)) as Record<string, unknown>;
  assert.equal(out.kart, "gösterildi");
  assert.deepEqual(calls, [{ name: "sayim_miktari", user: { id: 5, role: "manager", branchId: "tuzla" } }]);
  assert.equal(cards.length, 1);
});

test("müdürün istemi: kendi şubesi, kendi araçları, kendi ekranları; tutar ve öteki şube yok; yöneticinin istemi ayrı", () => {
  for (const n of [...MANAGER_ARACLARI, ...MANAGER_READS]) assert.ok(MANAGER_PROMPT.includes(n), n);
  // Yöneticinin işlem ve okuma araçları müdürün isteminde geçmez
  for (const n of OP_NAMES.filter((x) => !MANAGER_OPS.includes(x))) assert.ok(!MANAGER_PROMPT.includes(n), n);
  for (const n of ["ay_ozeti", "urun_karliligi", "zam_etkisi", "tedarikci_ozeti", "odemeler", "islem_rehberi", "panel_rehberi", "cok_adimli_plan", "fis_fotografi"]) assert.ok(!MANAGER_PROMPT.includes(n), n);
  assert.match(MANAGER_PROMPT, /Maaş, ücret, işçilik tutarı, maliyet, kâr, fiyat, ciro, tedarikçi borcu ve öteki şubeler bu asistanda yok/);
  // Ekran listesi müdürün açabildiği yollardan
  const paths = [...MANAGER_PROMPT.matchAll(/^- [^:\n]+: (\/panel[^\s(]*)/gm)].map((m) => m[1]);
  assert.ok(paths.length > 5, String(paths.length));
  for (const p of paths) assert.ok(canOpen("manager", p), p);
  for (const closed of ["/panel/maaslar", "/panel/ayarlar", "/panel/gelir-gider", "/panel/urunler", "/panel/tedarikciler"]) assert.ok(!paths.includes(closed), closed);
  // Yöneticinin istemi müdürünkünü içermez (ayrı sabit blok; önbellek ikisinde de bayt bayt sabit)
  assert.ok(!SYSTEM_PROMPT.includes("Seninle konuşan, kendi şubesini yöneten bir müdür"));
  assert.match(SYSTEM_PROMPT, /^Sen L'Affogato kafesinin Asil yönetim panelindeki \(ladmin\.laffogato\.net\) yardımcı asistansın\. Seninle konuşan, paneli kullanan bir yönetici\./);
});

test("öneriler: müdürde her ekranda kendi işleri; yöneticide bugünkü gibi", () => {
  assert.deepEqual(suggestionsFor("/panel/kasa", "manager"), MANAGER_SUGGESTIONS);
  assert.deepEqual(suggestionsFor(null, "manager"), MANAGER_SUGGESTIONS);
  assert.deepEqual(suggestionsFor(null), DEFAULT_SUGGESTIONS);
  assert.ok(suggestionsFor("/panel/kasa").includes("Bugünkü kasa farkını açıkla"));
});

test("ayarın kapsamı: söylenmediyse her zaman sorulur ('şu aydan / yalnız bu ay'); söylendiyse ya da konuşma yoksa sorulmaz", () => {
  const said = (...t: string[]): AssistantTurn[] => t.map((text, i) => ({ role: i % 2 ? "assistant" : "user", text }));
  const ask = (turns: AssistantTurn[] | undefined) => monthAmbiguity({ turns, month: "2026-12", names: ["Tuzla", "Marina"], topic: SETTING_CHANGE, question: settingScopeQuestion() });
  const q = ask(said("KDV'yi %20 yap"));
  assert.equal(q?.text, "Yeni değer hangi aylarda geçerli?");
  assert.deepEqual(
    q?.options.map((o) => o.label),
    ["Aralık 2026 ve sonraki her ay", "Yalnız Aralık 2026"],
  );
  assert.equal(ask(said("KDV'yi bu aydan itibaren %20 yap")), null);
  assert.equal(ask(said("Fire payı yalnız bu ay %6 olsun")), null);
  // Kapsamı yalnız açık söz söyler: ayarın adı ("ayda gün", "aylık"), çıplak "bu ay" ya da ay adı, tek başına "sadece" ve
  // "her zamanki gibi" kapsam değildir (soru gelir; modelin seçtiği kapsamla kart açılmaz)
  for (const text of [
    "Yemek kartı ayda 20 gün olsun",
    "KDV'yi bu ay %20 yap",
    "KDV'yi Aralık'ta %20 yap",
    "Sadece KDV'yi %20 yap",
    "Kartlı satış oranını %70 yap, her zamanki gibi",
    "Fire payını aylık %4 yap",
    "Her ayarı bırak, sadece bu ayarı %20 yap",
  ]) {
    assert.equal(ask(said(text))?.text, settingScopeQuestion(), text);
  }
  for (const text of [
    "Yemek kartı her ay 22 gün olsun",
    "KDV Ocak itibarıyla %20",
    "KDV'yi kalıcı olarak %20 yap",
    "Bundan böyle KDV %20",
    "Sonraki aylarda da KDV %20 olsun",
    "KDV Aralık ve sonrası %20",
    "Sadece Aralık'ta KDV %10",
    "Fire payı yalnızca bu ay için %6",
    "Bu aya özel fire %6",
    "Bir seferlik fire %6",
  ]) {
    assert.equal(ask(said(text)), null, text);
  }
  // Sorunun seçeneğiyle verilen yanıt kapsamı söyler
  for (const answer of ["Aralık 2026 ve sonraki her ay", "Yalnız Aralık 2026"]) {
    assert.equal(ask(said("Yemek kartı ayda 20 gün olsun", `${settingScopeQuestion()}\n\n[Seçenekli soru: …]`, answer)), null, answer);
  }
  assert.equal(ask(undefined), null, "konuşmayı vermeyen kanal (ses; ayar kartı orada yok)");
  // Önceki kartın kapsamı yeni isteğe taşınmaz
  assert.notEqual(ask(said("Fire bu aydan itibaren %4", "[Onay kartı: Fire payı — yapıldı]", "KDV'yi %20 yap")), null);
});

test("ses kanalı: sayım ve ayar kartı sesli asistanda yok; yazma aracı eklenmedi", () => {
  for (const n of ["sayim_miktari", "aylik_ayar_degistir"]) assert.ok((ASLA_VERILMEYEN as readonly string[]).includes(n), n);
});

test("kaynak: müdür planda kendi şubesine daralır, kartı tutarsız; onay ve Geri al müdürde işlem ve şube denetler", () => {
  const plan = code("src/server/assistant-ops/plan.ts");
  assert.match(plan, /return \{ scope: own\[0\]\.id, branches: own, role: "manager", subeler \};/);
  assert.equal((plan.match(/ownBranch\(me, /g) ?? []).length, 2, "tek kart ve planın her adımı");
  assert.equal((plan.match(/forRole\(rc\.role, /g) ?? []).length, 2);
  // Şubelerle sınırlı yöneticide de kişisel satır yok (T37); müdürde tutar hiç yok
  assert.match(plan, /if \(role === "admin" && !sinirli\) return card;/);
  assert.match(plan, /return \{ \.\.\.card, money: sinirli && !OP_META\[name\]\.moneyPersonal \? card\.money : \[\], lines: card\.lines\.filter\(\(l\) => !l\.personal\) \};/);
  const confirm = code("src/server/assistant-ops/confirm.ts");
  assert.equal((confirm.match(/if \(!mayUse\(me\)\) return refused\(m\.yalnizYonetici\);/g) ?? []).length, 4, "onay, vazgeç, oku, geri al");
  assert.equal((confirm.match(/opRefusal\(me, /g) ?? []).length, 5, "sormadan önce; yazan çağrıda ve Geri al'da tek kart ve plan");
  assert.match(confirm, /if \(me\.role !== "admin" && branch !== me\.branchId\) return soz\(\)\.mudurSubesi;/);
  // Müdürün vardiya kartı ücret hesaplamaz
  const preview = code("src/server/assistant-ops/preview.ts");
  assert.match(preview, /ctx\.role === "manager" \? NO_WAGES : await partTimeMoney\(/);
  assert.equal((preview.match(/ctx\.role !== "manager"\);/g) ?? []).length, 3, "üç toplu vardiya kartı");
  // Uç: müdürün istemi ve araçları kurulumdan; fiş fotoğrafı yalnız yöneticide
  const service = code("src/server/ai/assistant/service.ts");
  assert.match(service, /acikAraclar\(manager \? MANAGER_TOOLS : ses \? ASSISTANT_TOOLS\.filter\(\(t\) => t\.name !== HAFIZA_TOOL\) : ASSISTANT_TOOLS\)/);
  assert.match(service, /system: sinirli \? sinirliIstem\(dil\) : sistemIstemi\(manager \? "manager" : "admin"/);
  const handler = code("src/server/ai/assistant/handler.ts");
  assert.match(handler, /if \(parsed\.data\.photo && me\.role !== "admin"\) return json\(400,/);
  assert.match(handler, /system: setup\.system \?\? SYSTEM_PROMPT,/);
  // Ekran: müdürde (ve şubelerle sınırlı yöneticide) kamera düğmesi ve sesli sekme yok
  const widget = code("src/components/panel/assistant/panel-assistant.tsx");
  assert.match(widget, /\{rol !== "admin" \? null : \(\s*<>\s*<button/);
});
