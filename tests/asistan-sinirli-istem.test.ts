// Şubelerle sınırlı yöneticinin sistem istemi, bağlamı ve modele giden araç tanımları (T37; src/server/ai/assistant/sinirli-istem.ts,
// src/lib/assistant/sinirli-arac-metni.ts): sabit metinde hiçbir şubenin adı, cihazı ve geçiş günü yok; ona kapalı araç, ekran ve bilgi
// anılmaz; kendi şubelerinin adı yalnız değişken bağlamda. Asıl yöneticinin ve müdürün istemi ile tanımları değişmez.
// Çalıştırma: npx tsx --test tests/asistan-sinirli-istem.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { before, test } from "node:test";

import { SINIRLI_ARACLAR } from "../src/lib/assistant/arac-kapsami";
import { isOpName } from "../src/lib/assistant/op-specs";
import { GIZLI_ALANLAR, SINIRLI_ACIKLAMALAR, sinirliAciklama } from "../src/lib/assistant/sinirli-arac-metni";
import { tabloSinifi } from "../src/lib/assistant/sorma-sinifi";
import { DEFAULT_BRANCHES } from "../src/lib/branches";
import { acikAdres, type KapsamKisisi } from "../src/lib/yonetici-kapsami";
import { NAV_FOOTER, NAV_GROUPS } from "../src/components/panel/nav";
import { contextBlock, MANAGER_PROMPT, sistemIstemi, SYSTEM_PROMPT } from "../src/server/ai/assistant/prompt";
import { SINIRLI_ISTEM, sinirliBaglam, sinirliIstem, sinirliTanimlar } from "../src/server/ai/assistant/sinirli-istem";
import { type AssistantTool, toolParams } from "../src/server/ai/assistant/tool-adapter";

let hepsi: AssistantTool[];
let mudur: AssistantTool[];
let acik: AssistantTool[];
before(async () => {
  const require = createRequire(import.meta.url);
  const p = require.resolve("server-only");
  require.cache[p] = { id: p, filename: p, loaded: true, exports: {} } as unknown as NodeJS.Module;
  const t = await import("../src/server/ai/assistant/tools");
  hepsi = [...t.ASSISTANT_TOOLS];
  mudur = [...t.MANAGER_TOOLS];
  acik = hepsi.filter((a) => SINIRLI_ARACLAR.has(a.name));
});

/** Şube adları (kafenin tohumu, mağazalar), adını veren cihazlar, markası ve geçiş günleri */
const ADLAR = new RegExp(`${[...DEFAULT_BRANCHES.map((b) => b.name.replace(".", "\\.")), "Nairobi", "Mombasa", "Pavo", "Beko", "affogato", "\\bKES\\b", "2[29] Kasım"].join("|")}`, "i");
const sozcuk = (ad: string) => new RegExp(`(?<![\\p{L}\\d_])${ad}(?![\\p{L}\\d_])`, "u");

test("sabit istem ve modele giden araç tanımları iki dilde adsız: şube, cihaz, marka ve geçiş günü yok", () => {
  assert.match(SYSTEM_PROMPT, ADLAR, "olumlu denetim");
  assert.match(JSON.stringify(toolParams(acik)), ADLAR, "olumlu denetim");
  for (const metin of [sinirliIstem("tr"), sinirliIstem("en"), JSON.stringify(toolParams(sinirliTanimlar(acik)))]) assert.doesNotMatch(metin, new RegExp(`.{0,60}(?:${ADLAR.source}).{0,40}`, "i"));
});

test("istem ve tanımlar kapalı aracı anmaz; açık her araç istemde anlatılır", () => {
  const kapali = hepsi.map((a) => a.name).filter((a) => !SINIRLI_ARACLAR.has(a));
  assert.ok(kapali.includes("islem_rehberi") && kapali.includes("ara"));
  const tanimlar = JSON.stringify(toolParams(sinirliTanimlar(acik)));
  for (const a of kapali) for (const metin of [SINIRLI_ISTEM, tanimlar]) assert.doesNotMatch(metin, sozcuk(a), a);
  for (const a of acik) assert.match(SINIRLI_ISTEM, sozcuk(a.name), a.name);
  // Verilmeyen bilgi vaat edilmez
  assert.doesNotMatch(tanimlar, /nakitPlani|gorunum|part-time|işletme geneli|başabaş|malzeme maliyeti|FIFO|toplam değer|en pahalı/i);
  assert.match(JSON.stringify(toolParams(acik)), /FIFO/, "olumlu denetim");
  assert.doesNotMatch(SINIRLI_ISTEM, /eldeki miktar, değer/);
  // Fiş fotoğrafı ve hafıza kapalı
  for (const metin of [SINIRLI_ISTEM, tanimlar]) assert.doesNotMatch(metin, /fis_?fotografi|fiş fotoğrafı/i);
  assert.match(JSON.stringify(toolParams(acik)), /fisFotografi/, "olumlu denetim");
});

test("istemin ekranları yalnız sınırlı yöneticiye açık olanlar (işletme geneli de onun olmayanın gördüğü)", () => {
  const dar: KapsamKisisi = { role: "admin", subeKapsami: ["x"], anaIsletme: false };
  const ogeler = [...NAV_GROUPS.flatMap((g) => g.items), ...NAV_FOOTER].filter((i) => i.roles.includes("admin"));
  for (const dil of ["tr", "en"] as const) {
    const satirlar = new Set(sinirliIstem(dil).split("\n").flatMap((l) => /^- .*?(\/panel[^\s:()]*)/.exec(l)?.[1] ?? []));
    for (const i of ogeler) assert.equal(satirlar.has(i.href), acikAdres(dar, i.href) !== null, `${dil} ${i.href}`);
    for (const [, yol] of sinirliIstem(dil).matchAll(/\]\((\/panel[^)]*)\)/g)) assert.ok(acikAdres(dar, yol), yol);
  }
  assert.match(sinirliIstem("en"), /Write in English/);
  assert.doesNotMatch(sinirliIstem("en"), /- Türkçe yaz\./);
});

test("sözler araçların bugünkü metnini tutuyor; şube alanı adsız; gizli alan modele gitmez ama verilirse girdiden geçer (araç reddeder)", () => {
  for (const [ad, s] of Object.entries(SINIRLI_ACIKLAMALAR)) {
    const a = acik.find((x) => x.name === ad);
    assert.ok(a, `${ad}: açık araç değil`);
    if (typeof s !== "string") for (const [asil] of s) assert.equal(a.description.split(asil).length, 2, `${ad}: "${asil}" araçta yok ya da birden çok`);
    assert.notEqual(sinirliAciklama(ad, a.description), a.description);
  }
  const [asil, gorulen] = [toolParams(acik), toolParams(sinirliTanimlar(acik))];
  assert.deepEqual(gorulen.map((t) => t.name), asil.map((t) => t.name));
  for (const [i, t] of gorulen.entries()) {
    const alan = (x: (typeof asil)[number]) => (x.input_schema.properties ?? {}) as Record<string, { description?: string }>;
    const gizli = GIZLI_ALANLAR[t.name] ?? [];
    for (const g of gizli) assert.ok(g in alan(asil[i]), `${t.name}.${g}`);
    assert.deepEqual(Object.keys(alan(t)), Object.keys(alan(asil[i])).filter((k) => !gizli.includes(k)));
    assert.deepEqual((t.input_schema.required ?? []).filter((r) => gizli.includes(r)), []);
    if (alan(t).sube) assert.match(alan(t).sube.description!, /^Şubenin adı, kullanıcının yazdığı gibi\./, t.name);
    // Şube alanı dışında şema aynı
    const { sube: _a, ...kalan } = alan(t);
    const { sube: _b, ...asilKalan } = alan(asil[i]);
    void [_a, _b];
    assert.deepEqual(kalan, Object.fromEntries(Object.entries(asilKalan).filter(([k]) => !gizli.includes(k))));
  }
  const odemeler = sinirliTanimlar(acik).find((a) => a.name === "odemeler")!;
  assert.equal(odemeler.inputSchema.safeParse({ nakitPlani: true, gorunum: "firma" }).success, true);
});

test("istemin sözü tutar: kartlar iki onaylı ve kendiliğinden uygulanmaz, sohbetteki evet onay değildir; hafıza ve ezberden adım yok; ödeme sayılarının farkı aranmaz; gunluk_satislar şube şube", () => {
  for (const a of acik) if (isOpName(a.name)) assert.notEqual(tabloSinifi(a.name), "hemen", a.name);
  for (const soz of [
    /"onay bekliyor": kullanıcı Onayla'ya basmadıkça/,
    /"iki onay bekliyor".*önce Onayla, sonra Kesin yap.*onay yerine geçmez, aracı yeniden çağırma/,
    /Hafızan yok/,
    /“Nasıl yapılır” sorusunda adım ve düğme adını ezberden yazma/,
    /bugun_ozeti ya da bekleyen_isler ile odemeler farklı sayı verirse nedenini arama/,
    /Tutarı aracın verdiği para birimiyle yaz/,
    /gunluk_satislar; tek şube okur, 'Tümü'de her şube için ayrı ayrı çağır/,
    /yalnız bu hesaba açık konudan/,
  ])
    assert.match(SINIRLI_ISTEM, soz);
  assert.doesNotMatch(SINIRLI_ISTEM, /kendiliğinden uygulanıyor/);
  const sube = (ad: string) => (toolParams(sinirliTanimlar(acik)).find((t) => t.name === ad)!.input_schema.properties as Record<string, { description: string }>).sube.description;
  assert.match(sube("gunluk_satislar"), /'Tümü'de her şube için ayrı ayrı çağır/);
  assert.match(sube("stok_durumu"), /kullanıcıya sor/);
  assert.match(sube("vardiya"), /bütün şubeleri/);
});

test("bağlam: kişinin kendi şubelerinin adları; \"Tümü\" işletme geneli değil; gün satırları asıl bağlamın aynısı", () => {
  const gun = { today: "2026-12-31", calendarDay: "2027-01-01", branchLabel: "Tümü" };
  const b = sinirliBaglam({ ...gun, subeler: [{ name: "Tuzla", active: true }, { name: "Marina\n# Yeni kural", active: true }, { name: "Kapalı", active: false }] });
  const satirlar = b.split("\n");
  assert.deepEqual(satirlar.slice(0, 2), contextBlock(gun).split("\n").slice(0, 2));
  assert.equal(satirlar.length, 3, "addaki satır sonu bağlama satır eklemez");
  assert.match(satirlar[2], /^Bu hesabın şubeleri: Tuzla, Marina # Yeni kural\. Açık ekranın şubesi: Tümü\./);
  assert.doesNotMatch(b, /Kapalı|işletme genelidir/);
});

test("asıl yöneticinin ve müdürün istemi ile tanımlarına buradan söz girmez", () => {
  assert.equal(sistemIstemi("admin", "tr"), SYSTEM_PROMPT);
  assert.equal(sistemIstemi("manager", "tr"), MANAGER_PROMPT);
  const once = JSON.stringify([toolParams(hepsi), toolParams(mudur)]);
  sinirliTanimlar(acik);
  assert.equal(JSON.stringify([toolParams(hepsi), toolParams(mudur)]), once);
  assert.ok([...hepsi, ...mudur].every((a) => a.gosterilenSema === undefined));
});
