// Ayarlar › Dönem kapanışı › "Ayı kapat" penceresinin ön kontrolü (docs/DONEM-KAPANISI.md § 4a; src/lib/kapanis-oncesi.ts):
// hangi işler kapanışı ilgilendirir ve sırası (sayım en üstte), Tuzla ve Marina ayrı satırlar, işletme geneli su bir kez,
// şubeli bağlantılar, şubelerin görünümüne girmeyen faturalar (şubesi seçilmemiş, işletme geneli) "İşletme geneli"nde bir kez;
// pencerenin metni ve düğmesi (açık iş var, yok, okunuyor, okunamadı, bir şube okunamadı). Açıklamalar
// Genel bakış'ın "Bu ayın işleri" kuralından aynen gelir (başlangıç verisiyle, src/app/panel/dashboard-tasks.tsx).
// Çalıştırma: npx tsx --test tests/kapanis-oncesi.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { monthTaskFacts, monthTasks, type MonthTask } from "../src/app/panel/dashboard-tasks";
import { createModel } from "../src/lib/calc/engine";
import { dashboard, referenceSalesMonth, resolveCurrentMonth, type MonthState } from "../src/lib/calc/insights";
import type { Dataset } from "../src/lib/calc/types";
import {
  ISLETME_FATURALARI_AD,
  ISLETME_GENELI_AD,
  isletmeFaturaSatiri,
  KAPANIS_ACIKLAMASI,
  KAPANIS_ISLERI,
  KAPATMADAN_ONCE,
  kapanisOnKontrolu,
  kapanisPenceresi,
  KONTROL_EDILIYOR,
  OKUNAMADI,
  subeliAdres,
  type AyIsi,
} from "../src/lib/kapanis-oncesi";
import { datasetFromSeed, type SeedData } from "./fixtures/baslangic";

const root = join(__dirname, "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");
const TUZLA = { id: "tuzla", name: "Tuzla" };
const MARINA = { id: "marina", name: "Marina" };

const task = (key: string, status: string, href = `/panel/x?ay=2026-11`): AyIsi => ({ key, title: `${key} başlık`, status, detail: `${key} ${status} açıklama`, href, action: `${key} eylem` });

/** Tuzla: sayım yok, kasa günü eksik (sorun), fatura kontrol bekliyor, su girilmedi; harcama sonraya, satış tamam, ödeme gecikti */
const tuzla: AyIsi[] = [
  task("satis", "done", "/panel/satislar?ay=2026-11"),
  task("gun", "warn", "/panel/kasa?ay=2026-11"),
  task("fatura", "todo", "/panel/faturalar?durum=kontrol#kasa-faturali"),
  task("harcama", "later", "/panel/harcamalar?ay=2026-11"),
  task("su", "todo", "/panel/gelir-gider?yil=2026&ara=su+gideri"),
  task("sayim", "todo", "/panel/sayim?ay=2026-11"),
  task("odeme", "warn", "/panel/hatirlaticilar"),
];
/** Marina: eşleşmeyen satış, su girilmedi (işletme geneli: Tuzla'nınkiyle aynı), sayım tamam, ödeme yaklaşıyor */
const marina: AyIsi[] = [
  task("satis", "todo", "/panel/satislar?ay=2026-11&durum=eslesmeyen#satirlar"),
  task("gun", "done", "/panel/satislar?ay=2026-11#m-days"),
  task("fatura", "done", "/panel/faturalar?ay=2026-11"),
  task("su", "todo", "/panel/gelir-gider?yil=2026&ara=su+gideri"),
  task("sayim", "done", "/panel/sayim?ay=2026-11"),
  task("odeme", "todo", "/panel/hatirlaticilar"),
];

test("seçim: yalnız sayım, satış, gün, fatura, harcama, su; yalnız yapılacak ve sorunlu; ödeme hiç girmez", () => {
  assert.deepEqual([...KAPANIS_ISLERI], ["sayim", "satis", "gun", "fatura", "harcama", "su"]);
  const r = kapanisOnKontrolu("2026-11", [
    { sube: TUZLA, isler: tuzla },
    { sube: MARINA, isler: marina },
  ]);
  assert.equal(r.month, "2026-11");
  assert.deepEqual(r.okunamayan, []);
  assert.deepEqual(
    r.satirlar.map((s) => `${s.subeAdi}:${s.key}`),
    // Şube şube (Tuzla ve Marina ayrı satırlar), şubenin içinde sayım en üstte; su işletme geneli, bir kez, en sonda
    ["Tuzla:sayim", "Tuzla:gun", "Tuzla:fatura", "Marina:satis", "İşletme geneli:su"],
  );
  assert.ok(!r.satirlar.some((s) => s.key === ("odeme" as string)), "ödeme bugüne bağlı: pencereye girmez");
  assert.ok(!r.satirlar.some((s) => s.key === "harcama"), "'sonra' durumundaki iş girmez");
  const [sayim, gun] = r.satirlar;
  assert.deepEqual(sayim, {
    subeId: "tuzla",
    subeAdi: "Tuzla",
    key: "sayim",
    baslik: "sayim başlık",
    aciklama: "sayim todo açıklama",
    href: "/panel/sayim?ay=2026-11&sube=tuzla",
    eylem: "sayim eylem",
    sorun: false,
  });
  assert.equal(gun.sorun, true);
  const su = r.satirlar.at(-1)!;
  assert.equal(su.subeId, null);
  assert.equal(su.href, "/panel/gelir-gider?yil=2026&ara=su+gideri&sube=hepsi", "SU GİDERİ satırı yalnız Tümü'de: bağlantı Tümü seçili");
});

test("bağlantı: ay ve süzgeç işin adresinde kalır, şube ?sube= ile seçili, bölüm (#) sonda", () => {
  assert.equal(subeliAdres("/panel/sayim?ay=2026-11", "marina"), "/panel/sayim?ay=2026-11&sube=marina");
  assert.equal(subeliAdres("/panel/satislar?ay=2026-11#m-days", "tuzla"), "/panel/satislar?ay=2026-11&sube=tuzla#m-days");
  assert.equal(subeliAdres("/panel/faturalar?durum=kontrol#kasa-faturali", "tuzla"), "/panel/faturalar?durum=kontrol&sube=tuzla#kasa-faturali");
  assert.equal(subeliAdres("/panel/ayarlar#asilpos", "marina"), "/panel/ayarlar?sube=marina#asilpos");
  assert.equal(subeliAdres("/panel/hatirlaticilar", "a b"), "/panel/hatirlaticilar?sube=a%20b");
  const r = kapanisOnKontrolu("2026-11", [{ sube: TUZLA, isler: tuzla }]);
  assert.equal(r.satirlar.find((s) => s.key === "fatura")!.href, "/panel/faturalar?durum=kontrol&sube=tuzla#kasa-faturali");
});

test("seçim: okunamayan şube adıyla döner, öbürünün işleri yine listelenir; su yalnız okunan şubeden", () => {
  const r = kapanisOnKontrolu("2026-11", [
    { sube: TUZLA, isler: null },
    { sube: MARINA, isler: marina },
  ]);
  assert.deepEqual(r.okunamayan, ["Tuzla"]);
  assert.deepEqual(
    r.satirlar.map((s) => `${s.subeAdi}:${s.key}`),
    ["Marina:satis", "İşletme geneli:su"],
  );
  // Açık işi olmayan şube satır vermez
  const bos = kapanisOnKontrolu("2026-11", [{ sube: MARINA, isler: marina.map((t) => ({ ...t, status: t.key === "odeme" ? "warn" : "done" })) }]);
  assert.deepEqual(bos, { month: "2026-11", satirlar: [], okunamayan: [] });
});

test("şubelerin görünümüne girmeyen faturalar: 'İşletme geneli'nde bir kez, Tümü seçili bağlantıyla; su'dan önce", () => {
  // Yalnız kontrol bekleyen: Faturalar'ın kontrol süzgeci
  assert.deepEqual(isletmeFaturaSatiri("2026-11", { kontrol: 2, subesiz: 0 }), {
    subeId: null,
    subeAdi: ISLETME_GENELI_AD,
    key: "fatura",
    baslik: "Faturalar",
    aciklama: "2 fatura kontrol bekliyor (şubesi seçilmemiş ya da işletme geneli); doğruysa tek dokunuşla onaylayın.",
    href: "/panel/faturalar?ay=2026-11&durum=kontrol&sube=hepsi",
    eylem: "Kontrol et",
    sorun: false,
  });
  // Yalnız şubesi seçilmemiş: şubesi seçilmemişlerin süzgeci
  const subesiz = isletmeFaturaSatiri("2026-11", { kontrol: 0, subesiz: 3 })!;
  assert.equal(subesiz.aciklama, "3 faturanın şubesi seçilmemiş: şube seçiliyken hiçbir şubede görünmüyor. Şubesini seçin.");
  assert.equal(subesiz.href, "/panel/faturalar?ay=2026-11&durum=subesiz&sube=hepsi");
  assert.equal(subesiz.eylem, "Şubesini seç");
  // İkisi birden: önce kontrol, bağlantı kontrol süzgecine
  const ikisi = isletmeFaturaSatiri("2026-11", { kontrol: 1, subesiz: 1 })!;
  assert.match(ikisi.aciklama, /^1 fatura kontrol bekliyor .* 1 faturanın şubesi seçilmemiş/);
  assert.equal(ikisi.href, "/panel/faturalar?ay=2026-11&durum=kontrol&sube=hepsi");
  assert.equal(isletmeFaturaSatiri("2026-11", { kontrol: 0, subesiz: 0 }), null);

  const r = kapanisOnKontrolu(
    "2026-11",
    [
      { sube: TUZLA, isler: tuzla, faturaYok: false },
      { sube: MARINA, isler: marina, faturaYok: false },
    ],
    { kontrol: 1, subesiz: 0 },
  );
  assert.deepEqual(
    r.satirlar.map((s) => `${s.subeAdi}:${s.key}`),
    ["Tuzla:sayim", "Tuzla:gun", "Tuzla:fatura", "Marina:satis", "İşletme geneli:fatura", "İşletme geneli:su"],
  );
  const v = kapanisPenceresi({ durum: "okundu", sonuc: r });
  assert.equal(v.baslik, `${KAPATMADAN_ONCE}: 6 açık iş`);
  assert.deepEqual(v.gruplar.at(-1)!.satirlar.map((s) => s.key), ["fatura", "su"], "işletme geneli tek grupta");
  // Şubesiz ve kontrol bekleyen fatura yokken satır yok, öbür satırlar aynen
  const yok = kapanisOnKontrolu("2026-11", [{ sube: TUZLA, isler: tuzla }, { sube: MARINA, isler: marina }], { kontrol: 0, subesiz: 0 });
  assert.deepEqual(yok, kapanisOnKontrolu("2026-11", [{ sube: TUZLA, isler: tuzla }, { sube: MARINA, isler: marina }]));
});

test("ayda şubesi seçilmemiş fatura varken şubeye 'fatura yok' yazılmaz; şubenin öbür fatura işi (kontrol, kasa alımı) yine yazılır", () => {
  const faturaYok = (status: string) => [task("fatura", status, "/panel/faturalar?ay=2026-11"), task("sayim", "done")];
  const r = kapanisOnKontrolu(
    "2026-11",
    [
      { sube: TUZLA, isler: faturaYok("todo"), faturaYok: true },
      { sube: MARINA, isler: faturaYok("todo"), faturaYok: false },
    ],
    { kontrol: 0, subesiz: 1 },
  );
  assert.deepEqual(r.satirlar.map((s) => `${s.subeAdi}:${s.key}`), ["Marina:fatura", "İşletme geneli:fatura"]);
  // Şubesiz fatura yokken "fatura yok" yine yazılır (Genel bakış'taki gibi)
  const bos = kapanisOnKontrolu("2026-11", [{ sube: TUZLA, isler: faturaYok("todo"), faturaYok: true }], { kontrol: 2, subesiz: 0 });
  assert.deepEqual(bos.satirlar.map((s) => `${s.subeAdi}:${s.key}`), ["Tuzla:fatura", "İşletme geneli:fatura"]);
});

test("işletme geneli faturalar okunamadıysa not adıyla söyler, şubelerin listesi yine gösterilir; okunmadıysa (verilmedi) bakılmaz", () => {
  const r = kapanisOnKontrolu("2026-11", [{ sube: TUZLA, isler: tuzla, faturaYok: false }], null);
  assert.deepEqual(r.okunamayan, [ISLETME_FATURALARI_AD]);
  assert.ok(r.satirlar.some((s) => s.subeId === "tuzla"));
  const v = kapanisPenceresi({ durum: "okundu", sonuc: r });
  assert.equal(v.okunamadi, "Açık işler okunamadı: İşletme geneli faturalar");
  assert.equal(v.onay, "Yine de kapat");
  assert.deepEqual(kapanisOnKontrolu("2026-11", [{ sube: TUZLA, isler: tuzla }]).okunamayan, []);
});

test("pencere: açık iş yoksa bugünkü gibi (sabit açıklama, 'Ayı kapat', ek metin yok)", () => {
  const v = kapanisPenceresi({ durum: "okundu", sonuc: { month: "2026-11", satirlar: [], okunamayan: [] } });
  assert.deepEqual(v, { onay: "Ayı kapat", bekle: false, durumSatiri: null, baslik: null, metin: null, okunamadi: null, okunamadiMetni: null, gruplar: [] });
  // Sabit açıklama bugünkü metnin aynısı (stok sayımının kesinleşeceği cümle dahil)
  assert.equal(
    KAPANIS_ACIKLAMASI,
    "Bu ayın faturaları ve harcamaları düzeltilemez, silinemez. Bu aya tarihli yeni fatura ya da harcama gelirse hesaplara girmez, burada kararınızı bekler. Gerekirse ayı yeniden açabilirsiniz. Ay kapanınca o ayın stok sayımı da kesinleşir: sürekli stok açık şubelerde ertesi sabah stok defterinin açılışı donar ya da dönemi mühürlenir ve bu, ay yeniden açılsa da geri alınmaz.",
  );
});

test("pencere: açık iş varsa 'Kapatmadan önce' listesi şube şube ve 'Yine de kapat' (engellemez)", () => {
  const sonuc = kapanisOnKontrolu("2026-11", [
    { sube: TUZLA, isler: tuzla },
    { sube: MARINA, isler: marina },
  ]);
  const v = kapanisPenceresi({ durum: "okundu", sonuc });
  assert.equal(v.onay, "Yine de kapat");
  assert.equal(v.bekle, false);
  assert.equal(v.durumSatiri, null);
  assert.equal(v.baslik, `${KAPATMADAN_ONCE}: 5 açık iş`);
  assert.match(v.metin ?? "", /düzeltilemez/);
  assert.equal(v.okunamadi, null);
  assert.deepEqual(
    v.gruplar.map((g) => [g.ad, g.satirlar.map((s) => s.key)]),
    [
      ["Tuzla", ["sayim", "gun", "fatura"]],
      ["Marina", ["satis"]],
      ["İşletme geneli", ["su"]],
    ],
  );
});

test("pencere: okunurken 'Kontrol ediliyor' ve onay bekler; okunamadıysa not, kapatma yine yapılır", () => {
  const okunuyor = kapanisPenceresi({ durum: "okunuyor" });
  assert.equal(okunuyor.durumSatiri, KONTROL_EDILIYOR);
  assert.match(okunuyor.durumSatiri ?? "", /^Kontrol ediliyor/);
  assert.equal(okunuyor.bekle, true);
  assert.equal(okunuyor.onay, "Ayı kapat");
  assert.deepEqual(okunuyor.gruplar, []);

  const dustu = kapanisPenceresi({ durum: "okunamadi" });
  assert.equal(dustu.okunamadi, OKUNAMADI);
  assert.equal(dustu.okunamadi, "Açık işler okunamadı");
  assert.match(dustu.okunamadiMetni ?? "", /yine kapatabilirsiniz/);
  assert.equal(dustu.bekle, false, "okunamadıysa kapatma yapılabilir");
  assert.equal(dustu.onay, "Ayı kapat");
  assert.equal(dustu.baslik, null);

  // Bir şube okunamadı: öbürünün listesi ve okunamayanın adı birlikte
  const yarim = kapanisPenceresi({ durum: "okundu", sonuc: kapanisOnKontrolu("2026-11", [{ sube: TUZLA, isler: tuzla }, { sube: MARINA, isler: null }]) });
  assert.equal(yarim.onay, "Yine de kapat");
  assert.equal(yarim.okunamadi, "Açık işler okunamadı: Marina");
  assert.deepEqual(yarim.gruplar.map((g) => g.ad), ["Tuzla", "İşletme geneli"]);
  // Hiç açık iş yok ama bir şube okunamadı: düğme "Ayı kapat", not okunamayanı söyler
  const yalnizNot = kapanisPenceresi({ durum: "okundu", sonuc: { month: "2026-11", satirlar: [], okunamayan: ["Tuzla", "Marina"] } });
  assert.equal(yalnizNot.onay, "Ayı kapat");
  assert.equal(yalnizNot.okunamadi, "Açık işler okunamadı: Tuzla, Marina");
  assert.equal(yalnizNot.baslik, null);
});

test("açıklamalar Genel bakış'ın 'Bu ayın işleri'nden aynen: ayın durumu ve referans ayı dashboard()'unkiyle aynı (başlangıç verisi)", () => {
  const data: SeedData = JSON.parse(read("tests/fixtures/baslangic/veri.json"));
  const ds: Dataset = { ...datasetFromSeed(data), currentMonth: "2026-10" };
  const model = createModel(ds);
  for (const month of ["2026-07", "2026-08", "2026-09"]) {
    const d = dashboard(model, month);
    const genel = monthTasks(monthTaskFacts(model, month, d.monthState, d.refMonth, { payments: null, parasut: null }));
    // Sunucunun kısa yolu (src/server/actions/period-precheck.ts): dashboard() kurulmadan aynı durum ve referans ay
    const current = resolveCurrentMonth(model);
    const state: MonthState = !current || month < current ? "closed" : month === current ? "running" : "future";
    assert.equal(state, d.monthState, month);
    assert.equal(referenceSalesMonth(model, month), d.refMonth, month);
    const r = kapanisOnKontrolu(month, [{ sube: TUZLA, isler: genel }]);
    const open = genel.filter((t: MonthTask) => t.key !== "odeme" && (t.status === "todo" || t.status === "warn"));
    assert.equal(r.satirlar.length, open.length, month);
    for (const s of r.satirlar) {
      const t = genel.find((x) => x.key === s.key)!;
      assert.equal(s.aciklama, t.detail, `${month} ${s.key}: açıklama aynen`);
      assert.equal(s.baslik, t.title);
      assert.equal(s.eylem, t.action);
      assert.equal(s.href, subeliAdres(t.href, s.subeId ?? "hepsi"));
    }
    if (r.satirlar.some((s) => s.key === "sayim")) assert.equal(r.satirlar[0].key, "sayim", `${month}: sayım en üstte`);
  }
});

test("kaynak: pencere ön kontrolü bağlar; okuma yalnız yöneticinin, yalnız okur, kapanış ve Genel bakış değişmez", () => {
  const client = read("src/app/panel/ayarlar/period-client.tsx");
  // Sabit açıklama tek yerden; açık iş yokken açıklama yalnız o metin (bugünkü pencere)
  assert.match(client, /description=\{\s*extra \? \([\s\S]*?\{KAPANIS_ACIKLAMASI\}[\s\S]*?\) : \(\s*KAPANIS_ACIKLAMASI\s*\)\s*\}/);
  assert.match(client, /confirmLabel=\{view\.onay\}/);
  assert.match(client, /confirmDisabled=\{view\.bekle\}/);
  assert.match(client, /<Button onClick=\{askClose\} disabled=\{pending \|\| !picked\}>/);
  // Pencere açılınca ve yalnız seçilen ay için okunur; Ayarlar'ın açılışında (sunucu kartı) okunmaz
  assert.match(client, /readPrecheck\(picked\.month\)/);
  assert.doesNotMatch(read("src/app/panel/ayarlar/period-card.tsx"), /period-precheck|monthTasks|loadModel/);
  // Bağlantılar dokunmatikte 44 px
  assert.match(client, /<Link href=\{s\.href\}[^>]*min-h-11/);

  const action = read("src/server/actions/period-precheck.ts");
  assert.match(action, /^"use server";/);
  const body = action.slice(action.indexOf("export async function periodPrecheck"));
  assert.match(body, /return attempt\(async \(\): Promise<AyKapanisOnKontrolu> => \{\s*await requireAdmin\(\);/);
  // Kurallar tek yerde: Genel bakış'ın işleri ve saf seçim; ana para birimli açık fiziksel şubeler
  assert.match(action, /import \{ monthCashOuts, monthTaskFacts, monthTasks, type MonthTask \} from "@\/app\/panel\/dashboard-tasks";/);
  assert.match(action, /toplamaSubeleri\(await listBranches\(db\)\)/);
  assert.match(action, /capped\(branchTasks\(b, m, cash\), MODEL_WAIT_MS, null\)/);
  // Şubelerin görünümüne girmeyen faturalar bir kez, kipe göre (iki kez sayılmasın) ve süre sınırıyla; yalnız sayı okunur
  assert.match(action, /sharedShownFor\(branches\[0\]\.id\)[\s\S]*?isletmeFaturalari\(db, m, shown\)[\s\S]*?MODEL_WAIT_MS,\s*null,?\s*\)/);
  assert.doesNotMatch(action.slice(action.indexOf("async function isletmeFaturalari"), action.indexOf("export async function periodPrecheck")), /amount|payable|sum\(/);
  // Yalnız okur: yazım, işlem geçmişi ve yenileme yok
  const code = action.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  for (const bad of [/\.(insert|update|delete|transaction|execute)\(/, /logActivity/, /refresh\(/, /closePeriod/]) assert.doesNotMatch(code, bad);
});
