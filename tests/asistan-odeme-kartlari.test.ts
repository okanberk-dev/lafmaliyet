// Panel asistanının var olan hatırlatıcı, fatura ve faturası beklenen kasadan alım kartları (T24; docs/ASISTAN-ISLEMLER.md
// § 1.22 ve § 2.4), veritabanı olmadan: gruplu araçların karta çevrilmesi, araç listesinin boyutu ve strict kümesi, silen ve
// boşaltan yolların kaynakta bulunmaması, modele giden özet, kartların iki dildeki metni, planın kayıt anahtarları, notun
// panelin yazdığı başı, istemin araç cümlesi. Gerçek eylemlerle uçtan uca: tests/asistan-odeme-kartlari-db.test.ts.
// Çalıştırma: npx tsx --test tests/asistan-odeme-kartlari.test.ts

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { before, test } from "node:test";

import { odemeKartMetin } from "../src/lib/assistant/odeme-kart-metin";
import { OP_META, opAllowed } from "../src/lib/assistant/op-contract";
import { ARAC_ADLARI, IslemHatasi, islemeCevir, OP_GRUPLARI, OP_INPUTS, OP_NAMES, OP_SPECS, type OpName, PLAN_INPUT, PLAN_KAYDI, PLAN_SPEC, tekArac } from "../src/lib/assistant/op-specs";
import { CARD_ONLY_LINE_TEXT, type OpCard } from "../src/lib/assistant/ops";
import { elleGeriYolu, planClash, stepKeys } from "../src/lib/assistant/plan-card";
import { CIKTI_PARA_SINIFI } from "../src/lib/cikti-para";
import { cardResult, opTools } from "../src/server/ai/assistant/op-tools";
import { MANAGER_PROMPT, SYSTEM_PROMPT } from "../src/server/ai/assistant/prompt";
import { toolParams } from "../src/server/ai/assistant/tool-adapter";
import { allAssistantTools, managerAssistantTools } from "../src/server/ai/assistant/tool-defs";
import { ASLA_VERILMEYEN } from "../src/server/asistan-ses/matris";

const ROOT = join(__dirname, "..");
const read = (f: string) => readFileSync(join(ROOT, f), "utf8");
/** Yorumsuz kaynak */
const code = (f: string) => read(f).replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/[^\n]*/g, "$1");

/** Bu dilimin on kartı, katalogdaki sırayla */
const KARTLAR = [
  "hatirlatici_duzenle",
  "hatirlatici_ertele",
  "hatirlatici_kapat",
  "sabit_giderden_hatirlatici",
  "fatura_vadesi_ertele",
  "fatura_vadesi_ayarla",
  "fatura_kategorisi",
  "fatura_kontrol_edildi",
  "kasadan_alim_gidere_yaz",
  "kasadan_alim_listeden_cikar",
] as const satisfies readonly OpName[];

let odemeler: typeof import("../src/server/assistant-ops/odemeler");
let tools: typeof import("../src/server/mcp/tools");
before(async () => {
  const require = createRequire(import.meta.url);
  const p = require.resolve("server-only");
  require.cache[p] = { id: p, filename: p, loaded: true, exports: {} } as unknown as NodeJS.Module;
  odemeler = await import("../src/server/assistant-ops/odemeler");
  tools = await import("../src/server/mcp/tools");
});

/** Bağlı okuyucuları olmayan araç listesi: yalnız ad, açıklama ve şema okunur */
const bos = new Proxy({}, { get: () => async () => ({}) }) as never;
const liste = () => toolParams(allAssistantTools(tools.TOOLS as never, bos));
const bayt = (x: unknown) => Buffer.byteLength(JSON.stringify(x));

// ---------------------------------------------------------------- Gruplu araçlar

test("katalog: on kart listenin sonunda, hepsi yalnız yöneticide; ses kanalında yok, para listesinde var", () => {
  assert.deepEqual(OP_NAMES.slice(OP_NAMES.indexOf("hatirlatici_duzenle"), OP_NAMES.indexOf("hatirlatici_duzenle") + KARTLAR.length), [...KARTLAR]);
  for (const n of KARTLAR) {
    assert.deepEqual(OP_META[n].roles, ["admin"], n);
    assert.deepEqual([opAllowed(n, "manager"), opAllowed(n, "staff" as never)], [false, false], n);
    // Yüksek riskli değil: çift onay istemez, bu yüzden gruba girebilir
    assert.notEqual(OP_META[n].risk, "yuksek", n);
    assert.ok((ASLA_VERILMEYEN as readonly string[]).includes(n), n);
    assert.ok(Object.hasOwn(CIKTI_PARA_SINIFI, `islem:${n}`), n);
  }
  for (const g of Object.keys(OP_GRUPLARI)) assert.ok((ASLA_VERILMEYEN as readonly string[]).includes(g), g);
});

test("gruplu araç: `is` karta çevrilir; öteki alanlar kartın kendi girdisidir; kartın bilmediği alan yok sayılmaz, hata olur", () => {
  assert.deepEqual(ARAC_ADLARI.slice(-25), ["hatirlatici_duzenle", "hatirlatici_islemi", "sabit_giderden_hatirlatici", "fatura_islemi", "kasa_satiri_islemi", "tedarikci_borcu_ekle", "faturasiz_alim_odendi", "faturasiz_alim_islemi", "urun_islemi", "urun_ac", "hammadde_islemi", "hammadde_ac", "fiyat_onerisi_islemi", "parasut_hammadde_degil", "nakit_plani_islemi", "ay_islemi", "giderler_islemi", "kasa_epostasini_yeniden_gonder", "bulgu_islemi", "kontrol_maddesi_yanitla", "kontrol_listesi_islemi", "karaoke_islemi", "hatirlaticim_islemi", "sube_gorunumu", "site_satislarini_yenile"]);
  // Her kart ya kendi adıyla araçtır ya tek bir grupta; grubun alanları kartlarının alanlarının birleşimidir
  for (const n of OP_NAMES) {
    const gruplar = Object.entries(OP_GRUPLARI).filter(([, g]) => (Object.values(g.isler) as string[]).includes(n));
    assert.equal(gruplar.length, tekArac(n) ? 0 : 1, n);
    assert.equal(ARAC_ADLARI.includes(n), tekArac(n), n);
  }
  for (const [ad, g] of Object.entries(OP_GRUPLARI)) {
    const alanlar = new Set(Object.values(g.isler).flatMap((n) => Object.keys(OP_INPUTS[n as OpName].shape)));
    assert.deepEqual(Object.keys(g.input.shape).filter((k) => k !== "is").sort(), [...alanlar].sort(), ad);
    assert.deepEqual([...(g.input.shape.is as { options: readonly string[] }).options].sort(), Object.keys(g.isler).sort(), ad);
    assert.equal(g.input.shape.is.safeParse(undefined).success, false, `${ad}: is zorunlu`);
    assert.doesNotMatch(ad, /sil|kaldir|toplu|hepsi/);
  }
  assert.deepEqual(islemeCevir("fatura_islemi", { is: "vade_ayarla", tedarikci: "Kuzey Süt", vade: "2027-01-20", sure: undefined }), { name: "fatura_vadesi_ayarla", input: { tedarikci: "Kuzey Süt", vade: "2027-01-20" } });
  assert.deepEqual(islemeCevir("hatirlatici_islemi", { is: "kapat", hatirlatici: "Aidat" }), { name: "hatirlatici_kapat", input: { hatirlatici: "Aidat" } });
  // Kartın kendi adı olduğu gibi geçer (saklı plan, planın adımı)
  const ham = { hatirlatici: "Aidat", sure: "ay" };
  assert.deepEqual(islemeCevir("hatirlatici_ertele", ham), { name: "hatirlatici_ertele", input: ham });
  const hata = (ad: string, girdi: unknown, metin: RegExp) => assert.throws(() => islemeCevir(ad, girdi), (e: unknown) => e instanceof IslemHatasi && metin.test(e.message), `${ad} ${JSON.stringify(girdi)}`);
  hata("hatirlatici_islemi", { is: "kapat", hatirlatici: "Aidat", sure: "ay" }, /“sure” bu işte kullanılmaz \(is=kapat: hatirlatici, not\)/);
  hata("fatura_islemi", { is: "kontrol_edildi", tedarikci: "Kuzey Süt", kategori: "Demirbaş" }, /“kategori” bu işte kullanılmaz/);
  hata("fatura_islemi", { tedarikci: "Kuzey Süt" }, /“is” gerekli \(vade_ertele, vade_ayarla, kategori, sube, kontrol_edildi\)/);
  hata("fatura_islemi", { is: "sil", tedarikci: "Kuzey Süt" }, /“is” gerekli/);
  hata("fatura_islemi", null, /“is” gerekli/);
  hata("fatura_islemi", { is: "constructor" }, /“is” gerekli/);
  hata("hatirlatici_sil", {}, /Bilinmeyen işlem/);
});

test("girdi şemaları: kimlik, silme, boşaltma, şube değiştirme ve kapatma alanı yok; fazla alan reddedilir", () => {
  const ok = (n: OpName, x: Record<string, unknown>) => OP_INPUTS[n].safeParse(x).success;
  assert.equal(ok("hatirlatici_duzenle", { hatirlatici: "Aidat", tutar: 950 }), true);
  for (const x of [{ tutar: null }, { tutar: 0 }, { tutar: -5 }, { aciklama: "" }, { aciklama: null }, { sube: "Marina" }, { etkin: false }, { muhtasarRolu: "degil" }, { reminderId: 3 }, { tarih: "2027-02-30" }]) {
    assert.equal(ok("hatirlatici_duzenle", { hatirlatici: "Aidat", ...x }), false, JSON.stringify(x));
  }
  assert.equal(ok("hatirlatici_ertele", { hatirlatici: "Aidat" }), false, "süre zorunlu");
  assert.equal(ok("hatirlatici_kapat", { hatirlatici: "Aidat", ac: true }), false);
  assert.equal(ok("fatura_vadesi_ayarla", { tedarikci: "Kuzey Süt", vade: null }), false, "vadeyi boşaltmak yok");
  assert.equal(ok("fatura_vadesi_ayarla", { tedarikci: "Kuzey Süt" }), false);
  assert.equal(ok("fatura_kategorisi", { tedarikci: "Kuzey Süt" }), false);
  assert.equal(ok("fatura_kontrol_edildi", { tedarikci: "Kuzey Süt", malAlisiSayilmasin: true }), false);
  assert.equal(ok("kasadan_alim_gidere_yaz", { gun: "2026-12-04" }), false, "kategori zorunlu");
  assert.equal(ok("kasadan_alim_listeden_cikar", { gun: "2026-12-04", geriAl: true }), false);
});

test("araç listesi: 78 araç, bayt tavanı; strict kümesi değişmedi; müdürde yalnız kendi işleri", () => {
  const p = liste();
  assert.equal(p.length, 78);
  // Her soruda modele giden liste: büyütmek bilerek yapılır (docs/ASISTAN-ISLEMLER.md § 1.22)
  assert.ok(bayt(p) <= 96_000, `${bayt(p)} bayt`);
  assert.deepEqual(
    p.filter((t) => t.strict).map((t) => t.name).sort(),
    ["ara", "asilpos_durumu", "hammadde_fiyati_degistir", "hatirlatici_odendi", "parasut_urun_bagla", "tedarikci_odemesi_ekle", "urun_satisa_ac", "urun_tukendi_yap"],
  );
  // Gruptaki kartların adı araç adı değildir, ama açıklamalardaki araç adları gerçek araçlardır
  for (const n of KARTLAR.filter((x) => !tekArac(x))) assert.ok(!p.some((t) => t.name === n), n);
  for (const t of p) for (const m of (t.description ?? "").matchAll(/\b(?:hatirlatici|fatura|kasa_satiri|faturasiz_alim|urun|hammadde|fiyat_onerisi|nakit_plani|ay|giderler|bulgu|kontrol_listesi|karaoke|hatirlaticim)_islemi\b/g)) assert.ok(p.some((x) => x.name === m[0]), `${t.name}: ${m[0]}`);
  // Müdür: on bir araç; ödeme, ürün, gider ve liste düzenleme kartlarının hiçbiri yok (§ 1.19)
  const mudurun = ["karaoke_islemi", "hatirlaticim_islemi"];
  const mudur = toolParams(managerAssistantTools(bos));
  assert.equal(mudur.length, 11);
  for (const n of [...KARTLAR, ...Object.keys(OP_GRUPLARI).filter((x) => !mudurun.includes(x))]) {
    assert.ok(!mudur.some((t) => t.name === n), n);
    assert.ok(!MANAGER_PROMPT.includes(n), n);
  }
  const mudurIslem = opTools({ plan: async () => assert.fail("çağrılmaz") }, "manager").map((t) => t.name);
  assert.deepEqual(mudurIslem.filter((n) => (KARTLAR as readonly string[]).includes(n) || Object.hasOwn(OP_GRUPLARI, n)), mudurun);
});

test("çok adımlı plana girmeyen iş: şube görünümü; adı ne modelin gördüğü ne saklanan planda geçer", () => {
  const plan = (islem: string) => ({ adimlar: [{ islem, girdi: "{}" }, { islem: "hatirlatici_ekle", girdi: "{}" }] });
  for (const sema of [PLAN_INPUT, PLAN_KAYDI]) {
    assert.equal(sema.safeParse(plan("sube_gorunumu")).success, false);
    assert.equal(sema.safeParse(plan("site_satislarini_yenile")).success, true);
  }
  assert.ok(ARAC_ADLARI.includes("sube_gorunumu"));
});

test("istem: yeni araçlar ve `is` değerleri kart cümlesinde; planın açıklaması adımın adını söyler", () => {
  const cumle = SYSTEM_PROMPT.split("\n").find((l) => l.startsWith("- Onay kartı hazırlayan işlem araçları:")) ?? "";
  for (const n of ARAC_ADLARI.slice(-25)) assert.ok(cumle.includes(n), n);
  for (const [ad, g] of Object.entries(OP_GRUPLARI)) assert.ok(cumle.includes(`is: ${Object.keys(g.isler).join(" | ")}`), ad);
  assert.match(PLAN_SPEC.description, /personel_ise_giris, kasa_satiri_islemi › gidere_yaz, kasa_epostasini_yeniden_gonder, giderler_islemi ile YENİ kayıt, site_satislarini_yenile\) yalnız SON adım/);
});

// ---------------------------------------------------------------- Kaynak: silen ve boşaltan yol yok

test("kaynak: hiçbir kart silen, bağı koparan ya da günü boşaltan bir çağrıya uzanmaz (dolaylı da)", () => {
  const dir = "src/server/assistant-ops";
  for (const f of readdirSync(join(ROOT, dir))) {
    const src = code(`${dir}/${f}`);
    for (const ad of ["deleteReminder", "undoCashOutInvoiceExpense", "dropCashOutInvoiceExpense", "deleteSupplierEntry", "removeAllocations", "unlinkDebts", "undoRecentPaid", "acceptStockOnly"]) {
      assert.equal(new RegExp(`\\b${ad}\\b`).test(src), false, `${f}: ${ad}`);
    }
  }
  const apply = code(`${dir}/apply.ts`);
  // restoreReminder'ın üçüncü değişkeni ertelenen kopyayı SİLER: her çağrı iki değişkenli
  const geri = [...apply.matchAll(/\brestoreReminder\(([^;]*)\);/g)].map((m) => m[1]);
  assert.ok(geri.length >= 4, String(geri.length));
  for (const g of geri) assert.match(g, /^args\.reminderId, (geriGoruntu\(before\)|prev as Parameters<typeof restoreReminder>\[1\])$/, g);
  // Vade hiçbir yoldan boşaltılmaz: yazılan gün kartın günü, geri alınan gün null olmadığı denetlenmiş eski gün
  assert.deepEqual([...apply.matchAll(/setInvoiceDueDate\(([^;]*)\);/g)].map((m) => m[1]).sort(), ["args.invoiceId, args.dueDate, { dueDate: before.dueDate }", "args.invoiceId, before.dueDate, { dueDate: now.dueDate }"]);
  assert.match(apply, /if \(before\.dueDate === null\) return fail\(vade\.geriElle\);\s*const \{ after \} = faturaGeri\.parse\(data\);/);
  // Kapalı hatırlatıcı "aç" ile açılmaz: gecikmiş dönem bugünden sonraya atılır, ödendi kaydı silinirdi
  assert.doesNotMatch(apply, /setReminderActive\([^)]*true\)/);
  // Dizi alan eylemler tek kayıtla; "mal alışı sayılmasın" kararı verilmez
  assert.deepEqual([...apply.matchAll(/confirmInvoices\(([^;:]*)\)(?:;| :)/g)].map((m) => m[1]).sort(), ["[args.invoiceId]", "[args.invoiceId], true", "[args.invoiceId], true"]);
  assert.deepEqual([...apply.matchAll(/setInvoiceCategory\(([^;]*)\);/g)].map((m) => m[1]).sort(), ["[{ id: args.invoiceId, category: args.category }]", "[{ id: args.invoiceId, category: before.category }]"]);
  assert.deepEqual([...apply.matchAll(/dismissCashOutInvoices\(([^;]*)\);/g)].map((m) => m[1]).sort(), ["{ ids: [args.cashOutId] }", "{ ids: [args.cashOutId], undo: true }"]);
  // Hatırlatıcının düzenlenmesi kartın gördüğünü eyleme de söyler (yazım işleminde kilitli karşılaştırma)
  assert.equal((apply.match(/saveReminder\(\{ id: args\.reminderId, [^;]*gorulen: kayitAlanlari\((?:before|now)\) \}\);/g) ?? []).length, 2);
  const eylem = code("src/server/actions/reminders.ts");
  assert.match(eylem, /const \[simdi\] = await tx\.select\(\)\.from\(s\.reminders\)\.where\(eq\(s\.reminders\.id, id\)\)\.limit\(1\)\.for\("update"\);/);
  // Düzenle, Ödendi, Ertele: denetim yazım işleminin içinde
  assert.equal((eylem.match(/if \((?:gorulen|gordu)\) await gorulenKilidi\(tx, /g) ?? []).length, 3);
  // Dönemi değiştiren kartlar ve sabit gider de gördüğünü söyler
  assert.match(apply, /markReminderDone\(args\.reminderId, undefined, before\);/);
  assert.match(apply, /postponeReminder\(args\.reminderId, args\.by, kayitAlanlari\(before\)\);/);
  assert.match(apply, /addFixedExpenseReminder\(args\.fixedExpenseId, args\.dueDate, true\);/);
  // Ekran bunları göndermez: davranışı değişmedi ("yine ekle" ikinci hatırlatıcıyı açar)
  for (const f of readdirSync(join(ROOT, "src/app/panel"), { recursive: true }) as string[]) {
    if (!/\.tsx?$/.test(f)) continue;
    const ekran = read(`src/app/panel/${f}`);
    if (!/server\/actions\/reminders"/.test(ekran)) continue;
    assert.doesNotMatch(ekran, /\bgorulen:|postponeReminder\([^)]*,[^)]*,|markReminderDone\([^;]*,[^;]*,|addFixedExpenseReminder\([^;]*, true\)/, f);
  }
});

test("kaynak: okuyucu modülü yalnız okur; önizleme kaydın şubesini para kapısından geçirir", () => {
  const src = code("src/server/assistant-ops/odemeler.ts");
  assert.doesNotMatch(src, /\.(insert|update|delete|transaction|execute)\(/);
  assert.doesNotMatch(src, /@\/server\/actions\//);
  const preview = code("src/server/assistant-ops/preview.ts");
  // Şubesi olan altı kart: kayıt bulunur bulunmaz, kart kurulmadan önce
  for (const [n, kayit] of [["hatirlatici_duzenle", "r"], ["hatirlatici_ertele", "r"], ["hatirlatici_kapat", "r"], ["sabit_giderden_hatirlatici", "f"], ["kasadan_alim_gidere_yaz", "r"], ["kasadan_alim_listeden_cikar", "r"]]) {
    assert.ok(preview.includes(`paraKartiKapisi("islem:${n}", ${kayit}.branchId, ctx.branches);`), n);
  }
});

// ---------------------------------------------------------------- Modele giden, plan, not

const kart = (x: Partial<OpCard>): OpCard => ({
  id: "3f2a9c1b-0000-4000-8000-000000000000",
  tool: "kasadan_alim_gidere_yaz",
  title: "Kasadan alım Aylık harcamalar'a yazılacak",
  subject: "4 Aralık alımı",
  branch: "Tuzla",
  day: "4 Aralık 2026",
  lines: [],
  effects: ["gelirGider"],
  undo: "",
  undoable: false,
  warnings: [],
  note: null,
  expiresAt: new Date(Date.now() + 600_000).toISOString(),
  ...x,
});

test("gizlilik: alışverişin yeri yalnız kartta; modele giden özette '(yalnız kartta)'", () => {
  const out = JSON.stringify(cardResult(kart({ lines: [{ label: "Yer", to: "Köşe Yapı Market", yalnizKart: true }, { label: "Tutar", to: "480,00 ₺" }] })));
  assert.doesNotMatch(out, /Köşe Yapı/);
  assert.ok(out.includes(`Yer: ${CARD_ONLY_LINE_TEXT}`), out);
  assert.match(out, /Tutar: 480,00 ₺/);
  // Tutar satırı sayılmaz: "(tutar yalnız kartta)" yanlış olurdu
  assert.doesNotMatch(out, /Yer: \(tutar yalnız kartta\)/);
});

test("çok adımlı plan: aynı hatırlatıcı, fatura, sabit gider ya da kasa satırı iki adımda değişemez (kayıt anahtarları)", () => {
  const k = (tool: OpName, args: Record<string, unknown>) => stepKeys(tool, args);
  assert.deepEqual(k("hatirlatici_duzenle", { reminderId: 4 }), k("hatirlatici_odendi", { reminderId: 4 }));
  for (const n of ["hatirlatici_ertele", "hatirlatici_kapat"] as const) assert.deepEqual(k(n, { reminderId: 4 }), k("hatirlatici_duzenle", { reminderId: 4 }), n);
  for (const n of ["fatura_vadesi_ertele", "fatura_vadesi_ayarla", "fatura_kategorisi", "fatura_kontrol_edildi"] as const) assert.deepEqual(k(n, { invoiceId: 9 }), k("fatura_odendi", { invoiceId: 9 }), n);
  assert.deepEqual(k("kasadan_alim_gidere_yaz", { cashOutId: 2 }), k("kasadan_alim_listeden_cikar", { cashOutId: 2 }));
  assert.notDeepEqual(k("kasadan_alim_gidere_yaz", { cashOutId: 2 }), k("kasadan_alim_gidere_yaz", { cashOutId: 3 }));
  assert.notDeepEqual(k("sabit_giderden_hatirlatici", { fixedExpenseId: 1 }), k("sabit_giderden_hatirlatici", { fixedExpenseId: 2 }));
  // Çakışan iki adım plan kartı açtırmaz; ayrı kayıtlar çakışmaz
  assert.deepEqual(planClash([{ name: "hatirlatici_duzenle", args: { reminderId: 4 } }, { name: "hatirlatici_odendi", args: { reminderId: 4 } }]), { at: [0, 1], key: "hatirlatici:4" });
  assert.equal(planClash([{ name: "hatirlatici_duzenle", args: { reminderId: 4 } }, { name: "hatirlatici_kapat", args: { reminderId: 5 } }]), null);
  // Farklı türden kayıtlar aynı kimliği taşısa da çakışmaz
  assert.notDeepEqual(k("hatirlatici_kapat", { reminderId: 2 }), k("kasadan_alim_gidere_yaz", { cashOutId: 2 }));
});

test("geri alınamayan kartın elle yolu iki dilde: gidere yazma her zaman, vade yalnız yazılı vadesi olmayan faturada; ötekilerin kartla geri alması var", () => {
  const { tr, en } = odemeKartMetin;
  assert.deepEqual([elleGeriYolu("kasadan_alim_gidere_yaz", "tr"), elleGeriYolu("kasadan_alim_gidere_yaz", "en")], [tr.kasa.geriYaz, en.kasa.geriYaz]);
  for (const n of ["fatura_vadesi_ertele", "fatura_vadesi_ayarla"]) assert.deepEqual([elleGeriYolu(n, "tr"), elleGeriYolu(n, "en")], [tr.vade.geriElle, en.vade.geriElle], n);
  for (const n of KARTLAR.filter((x) => !/^fatura_vadesi|gidere_yaz$/.test(x))) assert.equal(elleGeriYolu(n, "tr"), "", n);
});

test("not: panelin yazdığı baş korunur, yalnız kişinin yazısı ayrılır", () => {
  const { notAyir } = odemeler;
  assert.deepEqual(notAyir(null), { bas: "", kisi: "" });
  assert.deepEqual(notAyir("Havale açıklamasına daire no yaz"), { bas: "", kisi: "Havale açıklamasına daire no yaz" });
  assert.deepEqual(notAyir("Sabit giderlerden"), { bas: "Sabit giderlerden", kisi: "" });
  assert.deepEqual(notAyir("Sabit giderlerden · dekontu yükle"), { bas: "Sabit giderlerden", kisi: "dekontu yükle" });
  assert.deepEqual(notAyir("Ertelendi · asıl tarih 12.01.2027 · dekontu yükle"), { bas: "Ertelendi · asıl tarih 12.01.2027", kisi: "dekontu yükle" });
  assert.deepEqual(notAyir("Ertelendi · asıl tarih 12.01.2027 · Sabit giderlerden · dekontu yükle"), { bas: "Ertelendi · asıl tarih 12.01.2027 · Sabit giderlerden", kisi: "dekontu yükle" });
  // Aynı sözle başlayan ama panelin yazmadığı not kişinindir
  assert.deepEqual(notAyir("Sabit giderlerden biri"), { bas: "", kisi: "Sabit giderlerden biri" });
});

// ---------------------------------------------------------------- İki dil

test("metinler: her metin iki dilde, aynı biçimde; İngilizcesinde Türkçe sözcük yok, değişkenler ikisinde de geçer", () => {
  type Bolumler = Record<string, Record<string, unknown>>;
  const [TR, EN] = [odemeKartMetin("tr") as unknown as Bolumler, odemeKartMetin("en") as unknown as Bolumler];
  assert.deepEqual(Object.keys(TR), Object.keys(EN));
  let n = 0;
  for (const bolum of Object.keys(TR)) {
    assert.deepEqual(Object.keys(TR[bolum]).sort(), Object.keys(EN[bolum]).sort(), bolum);
    for (const k of Object.keys(TR[bolum])) {
      const [a, b] = [TR[bolum][k], EN[bolum][k]];
      assert.equal(typeof a, typeof b, `${bolum}.${k}`);
      const yaz = (f: unknown) => (typeof f === "function" ? (f as (...x: unknown[]) => string)("Xq1", k === "ertele" ? "hafta" : k === "cok" || k === "donemDuser" ? 9 : "Xq2", "Xq3") : (f as string));
      const [t, i] = [yaz(a), yaz(b)];
      assert.ok(t.trim() && i.trim(), `${bolum}.${k}`);
      assert.notEqual(t, i, `${bolum}.${k}: çevrilmemiş`);
      // Hizmetin adı (Paraşüt) iki dilde aynıdır; ötesi Türkçe harf taşımaz
      assert.doesNotMatch(i.replaceAll("Paraşüt", ""), /[ğışçöüİĞŞÇÖÜ]/, `${bolum}.${k}: ${i}`);
      assert.doesNotMatch(t + i, /undefined|\[object|—/, `${bolum}.${k}`);
      for (const x of ["Xq1", "Xq2", "Xq3"]) assert.equal(t.includes(x), i.includes(x), `${bolum}.${k}: ${x}`);
      n++;
    }
  }
  assert.ok(n > 80, String(n));
  // Araç adları iki dilde ve aracın kendi etiketiyle aynı: tests/dil-asistan.test.ts
  assert.equal(OP_SPECS.filter((x) => (KARTLAR as readonly string[]).includes(x.name)).length, 10);
});
