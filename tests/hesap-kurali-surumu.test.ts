// Hesap kuralı sürümü altyapısı (EX1 PR 8; docs/AYARLAR.md §7): `hesapSurumu` ay bazlı bir ayardır (tamsayı 1..3, taban 1).
// Yalnız "şu aydan itibaren" girilir, geriye dönmez, kapalı aya düşen giriş reddedilir. Motor değeri okur
// (`hesapSurumuAt`); kural koduna yalnız `tekKurus` (sürüm ≥ 2, EX1 PR 9) aracılığıyla bakılır, sürüm 1 aylar hiç değişmez.
// Sürüm 2'nin kuralları tests/tek-kurus-surum2.test.ts'tedir. Sunucu tarafı (kapalı ay, "yalnız bu ay", geriye dönüş,
// kaldırınca taban) gerçek Postgres'te tests/ay-ayarlari-db.test.ts'tedir.
// Çalıştırma: npx tsx --test tests/hesap-kurali-surumu.test.ts

import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { dashboard } from "../src/lib/calc/insights";
import { createModel } from "../src/lib/calc/engine";
import type { Dataset } from "../src/lib/calc/types";
import { DEFAULT_SETTINGS, settingsFromRows } from "../src/lib/constants";
import { effectiveText } from "../src/app/panel/ayarlar/effective-picker";
import { ayarBolumuMetin } from "../src/app/panel/ayarlar/sayfa-metin";
import {
  BASE_MONTH,
  CALC_VERSION_KEY,
  CALC_VERSION_MAX,
  changeLogText,
  closedMonthIn,
  fromOnlyKey,
  isMonthSettingKey,
  MONTH_SETTING_KEYS,
  nonDecreasing,
  planChange,
  removalEffect,
  settingsAt,
  valueAt,
  versionChangeProblem,
  versionsOf,
  versionValueText,
  versionValueValid,
  VERSION_KEY_INFO,
  type SettingVersion,
} from "../src/lib/month-settings";
import { datasetFromSeed, type SeedData } from "./fixtures/baslangic";
import { motorKaynagi } from "./helpers/bolunmus-kaynak";
import { turkceKaynak } from "./helpers/turkce-kaynak";

const root = join(__dirname, "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");
const v = (fromMonth: string, value: number): SettingVersion => ({ key: CALC_VERSION_KEY, branchId: "", fromMonth, value });

test("hesapSurumu: ay bazlı anahtar, tamsayı 1..3, taban BASE_MONTH'ta 1; etiketi Hesap kuralı sürümü", () => {
  assert.ok(MONTH_SETTING_KEYS.includes(CALC_VERSION_KEY));
  assert.equal(isMonthSettingKey("hesapSurumu"), true);
  assert.deepEqual(VERSION_KEY_INFO.hesapSurumu, { label: "Hesap kuralı sürümü", kind: "int", max: 3, min: 1 });
  assert.equal(CALC_VERSION_MAX, 3);
  assert.equal(DEFAULT_SETTINGS.hesapSurumu, 1);
  for (const ok of [1, 2, 3]) assert.equal(versionValueValid("hesapSurumu", ok), true);
  for (const bad of [0, 4, 1.5, -1, Number.NaN, "2", null]) assert.equal(versionValueValid("hesapSurumu", bad), false, String(bad));
  // Bozuk sürüm satırı yok sayılır: ay tabana (1) düşer, hesap açılmaz
  assert.deepEqual(versionsOf([v("2026-10", 9), v("2026-11", 2.5), v("2026-12", 2)], "hesapSurumu").map((x) => x.fromMonth), ["2026-12"]);
  assert.equal(BASE_MONTH, "2000-01");
});

test("taban hep 1: settings tablosunda böyle bir satır olsa da okunmaz (satır bütün ayların kuralını açmasın)", () => {
  assert.equal(settingsFromRows([]).hesapSurumu, 1);
  assert.equal(settingsFromRows([{ key: "hesapSurumu", value: 3 }]).hesapSurumu, 1);
  assert.equal(settingsFromRows([{ key: "hesapSurumu", value: "bozuk" }]).hesapSurumu, 1);
});

test("yalnız 'şu aydan itibaren': 'yalnız bu ay' kipi bu anahtarda kapalı, öbür anahtarlarda açık", () => {
  assert.equal(fromOnlyKey("hesapSurumu"), true);
  assert.equal(fromOnlyKey("kdv"), false);
  assert.equal(fromOnlyKey("posRate"), false);
  const bad = versionChangeProblem("hesapSurumu", [], 1, 2, "2026-12", "only");
  assert.match(bad ?? "", /yalnız "şu aydan itibaren"/);
  assert.equal(versionChangeProblem("hesapSurumu", [], 1, 2, "2026-12", "from"), null);
  // Öbür anahtarlar etkilenmez
  assert.equal(versionChangeProblem("kdv", [], 0.1, 0.2, "2026-12", "only"), null);
  assert.equal(versionChangeProblem("isverenSgk", [{ key: "isverenSgk", branchId: "", fromMonth: "2027-01", value: 0.1 }], 0.1575, 0.5, "2026-12", "from"), null);
});

test("sürüm geriye dönmez: önceki aydakinden küçük değer reddedilir; eşit ve büyük kabul", () => {
  const sorted = [v(BASE_MONTH, 1), v("2026-10", 2)];
  assert.match(versionChangeProblem("hesapSurumu", sorted, 1, 1, "2026-12", "from") ?? "", /geriye dönmez: Kasım 2026 ayında sürüm 2/);
  assert.equal(versionChangeProblem("hesapSurumu", sorted, 1, 2, "2026-12", "from"), null);
  assert.equal(versionChangeProblem("hesapSurumu", sorted, 1, 3, "2026-12", "from"), null);
  // Girişin ayı kayıtlı sürümün ayıysa önceki ay bakılır: Ekim'deki 2'yi 1'e çevirmek (Eylül 1) geriye dönmez
  assert.equal(versionChangeProblem("hesapSurumu", sorted, 1, 1, "2026-10", "from"), null);
  // Sürümsüz (taban 1) ayda 1'den küçük zaten geçersiz değer; 1 kabul
  assert.equal(versionChangeProblem("hesapSurumu", [], 1, 1, "2026-12", "from"), null);
});

test("sonraki kayıtlı sürümden büyük değer de reddedilir (araya girince sonraki ay geriye dönerdi)", () => {
  const sorted = [v(BASE_MONTH, 1), v("2027-02", 2)];
  assert.match(versionChangeProblem("hesapSurumu", sorted, 1, 3, "2026-12", "from") ?? "", /Şubat 2027 ayından itibaren sürüm 2 kayıtlı/);
  assert.equal(versionChangeProblem("hesapSurumu", sorted, 1, 2, "2026-12", "from"), null);
  assert.equal(versionChangeProblem("hesapSurumu", sorted, 1, 1, "2026-12", "from"), null);
});

test("planlanan her geçerli giriş sonrası sürüm dizisi hiçbir yerde düşmez", () => {
  const start = [v(BASE_MONTH, 1), v("2026-10", 2)];
  for (const value of [1, 2, 3]) {
    for (const month of ["2026-08", "2026-10", "2026-12", "2027-03"]) {
      if (versionChangeProblem("hesapSurumu", start, 1, value, month, "from")) continue;
      const plan = planChange(start, 1, value, month, "from");
      if (!plan) continue;
      const merged = new Map(start.map((x) => [x.fromMonth, x.value]));
      for (const u of plan.upserts) merged.set(u.fromMonth, u.value);
      for (const d of plan.deletes) merged.delete(d);
      assert.equal(nonDecreasing([...merged].map(([fromMonth, val]) => v(fromMonth, val)), 1), true, `${month} ← ${value}`);
    }
  }
  assert.equal(nonDecreasing([v("2026-10", 3), v("2026-11", 2)], 1), false);
  assert.equal(nonDecreasing([v("2026-10", 1)], 2), false, "taban 2 iken 1 geriye dönüştür");
  assert.equal(nonDecreasing([], 1), true);
});

test("sürüm satırı kaldırılınca taban (1) geri gelir; kapalı aya dokunan kaldırma closedMonthIn ile yakalanır", () => {
  const sorted = [v("2026-12", 2)];
  assert.equal(valueAt(sorted, 1, "2026-11"), 1);
  assert.equal(valueAt(sorted, 1, "2027-02"), 2);
  const eff = removalEffect(sorted, 1, "2026-12");
  assert.deepEqual(eff, { from: "2026-12", through: null, back: 1 });
  assert.equal(valueAt([], 1, "2027-02"), 1);
  // Kapalı ay (Dönem kapanışı) kaldırmanın değiştireceği aralıktaysa kilit
  assert.equal(closedMonthIn(eff, ["2026-12"]), "2026-12");
  assert.equal(closedMonthIn(eff, ["2026-09", "2026-11"]), null);
});

test("kapalı aydan itibaren sürüm girişi kapalı aya düşer; açık en eski aydan itibaren düşmez", () => {
  const closed = ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11"];
  const plan = (month: string) => planChange([], 1, 2, month, "from")!;
  assert.equal(closedMonthIn(plan("2026-11").affected, closed), "2026-11");
  assert.equal(closedMonthIn(plan("2026-06").affected, closed), "2026-07");
  assert.equal(closedMonthIn(plan("2026-12").affected, closed), null);
});

test("metin: işlem geçmişi ve liste 'sürüm N' der ('gün' değil)", () => {
  assert.equal(versionValueText("hesapSurumu", 2), "sürüm 2");
  assert.equal(changeLogText("hesapSurumu", 1, 2, { from: "2026-12", through: null }), "Hesap kuralı sürümü sürüm 1 → sürüm 2 (Aralık 2026'dan itibaren)");
  assert.equal(versionValueText("mealCardDays", 26), "26 gün");
});

// ------------------------------------------------------------------ Motor: okur, hiçbir rakam değişmez

const data: SeedData = JSON.parse(read("tests/fixtures/baslangic/veri.json"));
const NOW = "2026-12";
const AYLAR = data.months.map((m) => m.month);

function modelOf(versions?: SettingVersion[]) {
  const ds: Dataset = datasetFromSeed(data);
  ds.currentMonth = NOW;
  if (!versions) return createModel(ds);
  return createModel({ ...ds, settings: settingsAt(ds.settings, versions, NOW), settingsBase: ds.settings, settingVersions: versions });
}

/** Map'leri sıralı listeye çevirerek serileştirir (hücre değerleri, bölümler, satışlar, panel) */
const ser = (x: unknown) => JSON.stringify(x, (_k, val) => (val instanceof Map ? [...val.entries()].sort(([a], [b]) => String(a).localeCompare(String(b))) : val));

test("motor stOf(ay).hesapSurumu'nu okur: sürümsüz her ay 1, sürüm satırı ayında ve sonrasında yükselir", () => {
  const plain = modelOf();
  for (const ay of [...AYLAR, NOW, "2027-03"]) assert.equal(plain.hesapSurumuAt(ay), 1, ay);
  const m = modelOf([v(BASE_MONTH, 1), v("2026-09", 2), v("2026-12", 3)]);
  assert.deepEqual(
    ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12", "2027-01"].map((ay) => m.hesapSurumuAt(ay)),
    [1, 1, 2, 2, 2, 3, 3],
  );
  assert.equal(m.settings.hesapSurumu, 3, "bu ayın ayarı da sürümden gelir");
  assert.equal(m.settingsAt("2026-07").hesapSurumu, 1);
});

test("sürüm yükselince yalnız sürüm 2 ve üstü aylar değişir: sürüm 1 aylarda Gelir-gider, Satışlar ve Genel bakış aynı kalır", () => {
  const base = modelOf();
  // Sürüm 2'ye çıkan ilk ay Ekim: Temmuz–Eylül sürüm 1'de kalır (sürüm 3'ün personel kuralı tests/personel-bordro-surum3.test.ts'te)
  const raised = modelOf([v(BASE_MONTH, 1), v("2026-10", 2)]);
  for (const ay of AYLAR) {
    const pb = base.pnlMonth(ay);
    const pr = raised.pnlMonth(ay);
    if (ay < "2026-10") {
      assert.equal(ser({ ...pr, cells: [...pr.cells] }), ser({ ...pb, cells: [...pb.cells] }), `${ay} Gelir-gider`);
      assert.equal(ser(raised.monthSales(ay)), ser(base.monthSales(ay)), `${ay} Satışlar`);
      assert.equal(ser(dashboard(raised, ay)), ser(dashboard(base, ay)), `${ay} Genel bakış`);
    } else {
      // Sürüm 2 ve üstü: tek kuruş politikası, fark kuruş düzeyinde (tests/tek-kurus-surum2.test.ts)
      assert.notEqual(ser({ ...pr, cells: [...pr.cells] }), ser({ ...pb, cells: [...pb.cells] }), `${ay} Gelir-gider sürüm 2'de değişir`);
      assert.ok(Math.abs(pr.profit - pb.profit) < 0.1, `${ay}: kâr farkı kuruş düzeyinde`);
    }
    // Maaşlar (personel maliyeti) sürüm 3'ün konusu: sürüm 2'de hiçbir ayda değişmez
    assert.equal(ser(raised.personnelFor(ay)), ser(base.personnelFor(ay)), `${ay} Maaşlar`);
  }
});

test("motor sürüme tek yerden bakar: okuyucu (calcVersionOf), kural bayrağı (tekKurus) ve dışa verilen ad", () => {
  const src = motorKaynagi();
  const code = src.split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l));
  const uses = code.filter((l) => /hesapSurumu/.test(l));
  assert.equal(uses.length, 2, `beklenmedik kullanım:\n${uses.join("\n")}`);
  // calcVersionOf: tanım, tekKurus, yasalBordro ve dışa verilen ad; kural koduna sürüm numarası sızmaz (yalnız `tekKurus(ay)`
  // ve `yasalBordro(ay)` bayrakları; EX1 PR 10)
  const readers = code.filter((l) => /calcVersionOf/.test(l));
  assert.equal(readers.length, 4, `calcVersionOf kullanımı:\n${readers.join("\n")}`);
  assert.ok(readers.some((l) => /const tekKurus = .*calcVersionOf\(month\) >= 2/.test(l)));
  assert.ok(readers.some((l) => /const yasalBordro = .*calcVersionOf\(month\) >= 3/.test(l)));
  assert.ok(code.filter((l) => /tekKurus\(/.test(l)).length >= 8, "kural dalları tekKurus ile");
  // Sürüm 2'nin kodu da motordadır: bu listeye başka dosya eklenmedi (kural kodu sürümü yalnız engine.ts'ten alır)
  const allowed = new Set([
    "src/lib/month-settings.ts",
    "src/lib/constants.ts",
    "src/lib/calc/types.ts",
    "src/lib/calc/engine/model.ts",
    "src/server/actions/settings.ts",
    "src/server/setting-versions.ts",
    "src/app/panel/ayarlar/calc-version-card.tsx",
    "src/app/panel/ayarlar/page.tsx",
  ]);
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(join(root, dir), { withFileTypes: true })) {
      const p = `${dir}/${e.name}`;
      if (e.isDirectory()) walk(p);
      else if (/\.(ts|tsx)$/.test(e.name) && /hesapSurumu|CALC_VERSION/.test(read(p))) found.push(p);
    }
  };
  walk("src");
  assert.deepEqual(
    found.filter((p) => !allowed.has(p)),
    [],
    "kural sürümü yalnız motordaki tekKurus bayrağından alır; başka src dosyası ona bakmaz",
  );
});

// ------------------------------------------------------------------ Yalnız yönetici görür ve değiştirir

test("ayar yalnız yöneticiye görünür: Ayarlar sayfası requireAdmin ister, kart yalnız orada, eylem requireAdmin ile başlar", () => {
  const page = read("src/app/panel/ayarlar/page.tsx");
  const content = page.slice(page.indexOf("async function SettingsContent("));
  assert.match(content.split("\n")[1], /await requireAdmin\("sube"\)/, "sayfa içeriğinin ilk işi yönetici denetimi");
  assert.match(page, /<CalcVersionCard\b/);
  // Kart başka hiçbir ekrandan (Maaşlar, Şubeler, Gelir-gider, kasa, site, asistan) kullanılmaz
  const users: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(join(root, dir), { withFileTypes: true })) {
      const p = `${dir}/${e.name}`;
      if (e.isDirectory()) walk(p);
      else if (/\.(ts|tsx)$/.test(e.name) && /CalcVersionCard|saveCalcRuleVersion/.test(read(p))) users.push(p);
    }
  };
  walk("src");
  assert.deepEqual(users.sort(), ["src/app/panel/ayarlar/calc-version-card.tsx", "src/app/panel/ayarlar/page.tsx", "src/lib/yonetici-kapsami.ts", "src/server/actions/settings.ts"]);
  // Eylem: ilk iş yönetici denetimi; kip dışarıdan alınmaz ("from" sabit)
  const action = read("src/server/actions/settings.ts");
  const body = action.slice(action.indexOf("export async function saveCalcRuleVersion"));
  assert.match(body.slice(0, 400), /const me = await requireAdmin\("isletme"\);/);
  assert.match(body.slice(0, 900), /mode: "from"/);
  assert.doesNotMatch(body.slice(0, 900), /mode: eff|mode: input|mode: mode/);
  // Ayar formunun ve genel ayar şemasının (saveSettings) alanı değil: oradan yazılamaz
  assert.doesNotMatch(read("src/app/panel/ayarlar/fields.ts"), /hesapSurumu/);
  const schema = action.slice(action.indexOf("const settingsSchema"), action.indexOf("/** İşlem geçmişinde okunur ad"));
  assert.doesNotMatch(schema, /hesapSurumu/);
  // Ayarlar'ı yalnız yönetici açabilir (rol tablosu)
  assert.match(read("src/lib/roles.ts"), /Paraşüt, ayarlar, yedek, tam dışa aktarım, kullanıcı yönetimi, Claude bağlantısı", admin: true, manager: false, staff: false \}/);
  // Bölüm listesinde var ve Ayarlar kartı "Hesap kuralı sürümü" adını taşır
  assert.match(read("src/app/panel/ayarlar/sections.ts"), /id: "hesap-kurali", icon/);
  assert.equal(ayarBolumuMetin.tr["hesap-kurali"], "Hesap kuralı sürümü");
  const card = turkceKaynak("src/app/panel/ayarlar/calc-version-card.tsx");
  assert.match(card, /modes=\{FROM_ONLY\}/, "kart yalnız 'şu aydan itibaren' kipini sunar");
  // TERİM-1: "tek kuruş politikası" ve "yasal bordro" açıklama balonlu (src/lib/terimler.ts)
  assert.match(card, /Sürüm 2 \s*<Terim ad="tek kuruş">tek kuruş politikasıdır<\/Terim>/);
  // Muhasebe paketi ve çalışma kitabı motorun yuvarlanmış değerini kullanır (EX1 PR 11c); eski "henüz geçmedi" cümlesi kalktı
  assert.match(card, /Muhasebe paketi ve çalışma kitabı da Gelir-gider'in bu yuvarlanmış tutarlarını kullanır/);
  assert.doesNotMatch(card, /henüz geçmedi/);
  // Sürüm 3: personel gideri yasal bordrodan (EX1 PR 10); kapanmış aylar değişmez
  assert.match(card, /Sürüm 3, sürüm 2'nin kurallarına ek olarak personel giderini \s*<Terim ad="yasal bordro">yasal bordrodan<\/Terim>\s*hesaplar/);
  assert.match(card, /kapanmış aylar değişmez/);
  assert.doesNotMatch(card, /şimdilik sürüm 2 gibi/);
  // Kullanıcıya görünen metinde eski adlar geçmez
  assert.doesNotMatch(card, /lafmaliyet|ladmin/i);
});

test("geçmiş açık ay seçilince seçici genel 'rakam yeniden hesaplanır' yerine kartın notunu söyler (değişen yalnız sürüm 2 ve üstü)", () => {
  const past = { mode: "from", month: "2026-09" } as const;
  // Varsayılan metin diğer ayarlar için aynen kalır
  assert.match(effectiveText(past, "2026-12"), /yeniden hesaplanır/);
  // Kartın verdiği not onun yerine geçer
  const card = turkceKaynak("src/app/panel/ayarlar/calc-version-card.tsx");
  const note = /const PAST_NOTE = "([^"]+)"/.exec(card)?.[1] ?? "";
  assert.match(note, /sürüm 2 ve üstünde/);
  const text = effectiveText(past, "2026-12", note);
  assert.ok(text.includes(note));
  assert.doesNotMatch(text, /o ayların rakamı yeniden hesaplanır/);
  assert.match(card, /pastNote=\{PAST_NOTE\}/);
});
