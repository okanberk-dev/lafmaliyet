// P5-Ş1-b: siteye bağlı ürün başka bir şubede satılırken bir şubenin menüsüne eklenince (Satıldığı şubeler › "Müşteri
// menüsünde de göster", Menüde › "Bu şubede satılsın") o şubenin bugünkü fiyatı Sabitleme'nin site yolundan şubenin kendi
// satırı olur (docs/SUBE.md › Hangi şubede satılacak; P5-Ş1'in bağlı ürün karşılığı). Saf kurallar: hangi eklemede
// sabitlenir (ana şube ve ilk şube hayır; kural şube adından değil ana şubenin kimliğinden), kopyanın tazeliği (sitenin
// üyelik yanıtındaki şube görünümüyle), fiyatın değişmemesi ve nedene göre bildirim ve işlem geçmişi metinleri. Davranış
// (sıra, site yazımı, kopya, kasa, işlem geçmişi) sahte siteyle: tests/urun-karti-menu-db.test.ts.
// Çalıştırma: npx tsx --test tests/sube-ekle-sabitle.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  type CreatedPin,
  listBranchView,
  PIN_ON_ADD_CONSEQUENCE,
  PIN_STALE_REASON,
  pinFailedOnAddText,
  pinFreshness,
  pinnedOnAddText,
  pinOnAddLogText,
  pinRow,
  pinsOnAdd,
  reportCreatedPins,
} from "../src/lib/prices/pin";
import { parseBranchView } from "../src/lib/site-menu/schema";

test("ana şube satarken öbür şubeye ekleme sabitlenir; ana şubeye ve ilk şubeye ekleme sabitlenmez", () => {
  const home = "tuzla";
  assert.equal(pinsOnAdd({ branch: "marina", homeBranch: home, sellingAfter: ["tuzla", "marina"] }), true, "Tuzla satarken Marina");
  assert.equal(pinsOnAdd({ branch: "tuzla", homeBranch: home, sellingAfter: ["marina", "tuzla"] }), false, "ana şubenin fiyatı tabanın kendisi");
  assert.equal(pinsOnAdd({ branch: "marina", homeBranch: home, sellingAfter: ["marina"] }), false, "ilk şube: başka şubede satılmıyor");
  assert.equal(pinsOnAdd({ branch: "marina", homeBranch: home, sellingAfter: [] }), false);
  // Ana şube satmazken kendi fiyatıyla satan başka şube varken (P10 eklemeye izin verdi): eklenen şube de kendi fiyatını alır
  assert.equal(pinsOnAdd({ branch: "kadikoy", homeBranch: home, sellingAfter: ["marina", "kadikoy"] }), true);
  // Ana şube bilinmiyorsa (eski kopya) yazılmaz: P10'un yazımı da reddeder
  assert.equal(pinsOnAdd({ branch: "marina", homeBranch: null, sellingAfter: ["tuzla", "marina"] }), false);
});

test("Tuzla ve Marina aynı kural: ana şube başka şube olsa da kural onun kimliğinden işler", () => {
  assert.equal(pinsOnAdd({ branch: "tuzla", homeBranch: "marina", sellingAfter: ["marina", "tuzla"] }), true);
  assert.equal(pinsOnAdd({ branch: "marina", homeBranch: "marina", sellingAfter: ["tuzla", "marina"] }), false);
});

test("sabitleme fiyatı değiştirmez: tabanı izleyen şube bugünkü fiyatıyla (iki boy tek satırda), kendi fiyatı olan şube hiç yazılmaz", () => {
  const base = { priceMinor: 18_500, priceMinorL: 20_500 };
  const t = Date.parse("2026-12-04T15:00:00Z");
  assert.deepEqual(pinRow(base, [], t), { priceMinor: 18_500, priceMinorL: 20_500 });
  assert.equal(pinRow(base, [{ priceMinor: 19_500, priceMinorL: 21_500, effectiveFrom: "2026-12-04T10:00:00Z" }], t), null, "kendi fiyatı var");
});

test("tazelik: sitenin yanıtındaki taban ve şubenin fiyatı kopyayla aynıysa sabitlenir; taban farklıysa, şubenin sitede bilinmeyen satırı varsa ya da yanıt yoksa hayır", () => {
  const t = Date.parse("2026-12-04T15:00:00Z");
  const base = { priceMinor: 18_500, priceMinorL: 0 };
  const follows = { priceMinor: 18_500, priceMinorL: 0, basePriceMinor: 18_500, basePriceMinorL: 0, priceFrom: null };
  assert.equal(pinFreshness({ base, rows: [], t }, follows), "fresh");
  // (a) Tuzla'nın fiyatı sitede değişti, panel duymadı: şubeye eski taban yazılırdı
  assert.equal(pinFreshness({ base, rows: [], t }, { ...follows, priceMinor: 20_000, basePriceMinor: 20_000 }), "stale");
  // (b) Şubenin sitede panelin bilmediği kendi satırı var: üstüne taban yazılırdı
  assert.equal(pinFreshness({ base, rows: [], t }, { ...follows, priceMinor: 19_500, priceFrom: "2026-12-04T10:00:00.000Z" }), "stale");
  // Aynı fiyatlı ama panelin bilmediği satır da (an farklı): kanıt yok
  assert.equal(pinFreshness({ base, rows: [], t }, { ...follows, priceFrom: "2026-12-04T10:00:00.000Z" }), "stale");
  // Panel şubenin satırını biliyor ve site aynısını söylüyor (an biçimi farklı olsa da aynı an)
  const rows = [{ priceMinor: 19_500, priceMinorL: 0, effectiveFrom: "2026-12-04T13:00:00+03:00" }];
  assert.equal(pinFreshness({ base, rows, t }, { ...follows, priceMinor: 19_500, priceFrom: "2026-12-04T10:00:00.000Z" }), "fresh");
  // Panel satırı biliyor ama site tabanla satıyor ("tabana dön" panele gelmedi)
  assert.equal(pinFreshness({ base, rows, t }, follows), "stale");
  // İki boy: L de karşılaştırılır; tek boyda L 0
  const two = { priceMinor: 18_500, priceMinorL: 22_000 };
  const twoView = { priceMinor: 18_500, priceMinorL: 22_000, basePriceMinor: 18_500, basePriceMinorL: 22_000, priceFrom: null };
  assert.equal(pinFreshness({ base: two, rows: [], t }, twoView), "fresh");
  assert.equal(pinFreshness({ base: two, rows: [], t }, { ...twoView, priceMinorL: 23_000, basePriceMinorL: 23_000 }), "stale");
  // Yanıtta şubenin görünümü yok: kanıt yok
  assert.equal(pinFreshness({ base, rows: [], t }, null), "unknown");
});

test("sitenin yanıtı: Tuzla dışındaki şubenin görünümü okunur, yoksa ya da bozuksa null", () => {
  const item = { id: "mnu-0501", name: "Latte", priceMinor: 19_500, priceMinorL: 0 };
  assert.deepEqual(parseBranchView({ item: { ...item, basePriceMinor: 18_500, basePriceMinorL: 0, priceFrom: "2026-12-04T10:00:00.000Z" } }), {
    priceMinor: 19_500,
    priceMinorL: 0,
    basePriceMinor: 18_500,
    basePriceMinorL: 0,
    priceFrom: "2026-12-04T10:00:00.000Z",
  });
  assert.equal(parseBranchView({ item: { ...item, basePriceMinor: 18_500, basePriceMinorL: 0, priceFrom: null } })?.priceFrom, null);
  assert.equal(parseBranchView({ item }), null, "Tuzla'nın görünümü (taban alanları yok)");
  assert.equal(parseBranchView({ item: { ...item, basePriceMinor: 18_500, basePriceMinorL: 0, priceFrom: "dün" } }), null);
  assert.equal(parseBranchView({ error: "stale" }), null);
});

test("P5-Ş1-c: yeni açılan kalemde şubenin görünümü sitenin listesinden; liste şube satırlarını göndermediyse kanıt yok", () => {
  const t = Date.parse("2026-12-04T15:00:00Z");
  const base = { priceMinor: 21_000, priceMinorL: 0 };
  const view = listBranchView(base, [], t);
  assert.deepEqual(view, { priceMinor: 21_000, priceMinorL: 0, basePriceMinor: 21_000, basePriceMinorL: 0, priceFrom: null });
  assert.equal(pinFreshness({ base, rows: [], t }, view), "fresh", "kopya listeyle aynı: sabitlenir");
  // Şubenin listede kendi satırı var (sitede kendi fiyatı): görünüm onu taşır; kopya bilmiyorsa yazılmaz, biliyorsa pinRow yazmaz
  const own = [{ priceMinor: 19_500, priceMinorL: 0, effectiveFrom: "2026-12-04T10:00:00.000Z" }];
  const ownView = listBranchView(base, own, t);
  assert.deepEqual(ownView, { priceMinor: 19_500, priceMinorL: 0, basePriceMinor: 21_000, basePriceMinorL: 0, priceFrom: "2026-12-04T10:00:00.000Z" });
  assert.equal(pinFreshness({ base, rows: [], t }, ownView), "stale");
  assert.equal(pinRow(base, own, t), null);
  // Taban listede değişmiş (kopya eski): yazılmaz
  assert.equal(pinFreshness({ base, rows: [], t }, listBranchView({ priceMinor: 23_000, priceMinorL: 0 }, [], t)), "stale");
  // İki boy; tek boyda L 0
  assert.deepEqual(listBranchView({ priceMinor: 18_000, priceMinorL: 22_000 }, [], t), { priceMinor: 18_000, priceMinorL: 22_000, basePriceMinor: 18_000, basePriceMinorL: 22_000, priceFrom: null });
  assert.equal(listBranchView({ priceMinor: 18_000, priceMinorL: -1 }, [], t)?.basePriceMinorL, 0);
  assert.equal(listBranchView(base, null, t), null, "liste satır göndermedi");
  assert.equal(pinFreshness({ base, rows: [], t }, null), "unknown");
});

test("bildirim: başarı P5-Ş1'inkiyle aynı; sabitlenemezse metin nedene göre (yeniden deneme yolu yalnız mümkünse)", () => {
  assert.equal(
    pinnedOnAddText("Marina", { M: 185, L: 0 }).replace(/ /g, " "),
    "Marina fiyatı 185 ₺ olarak şubenin kendi fiyatı oldu (fiyat değişmedi): ürünün satış fiyatı sonra değişince bu şubenin fiyatı onunla değişmez.",
  );
  const card = 'Fiyatlar › Şube fiyatı › Marina › "Bugünkü fiyatları bu şubeye sabitle"';
  // Sitenin ya da ağın hatası: "Tekrar dene" ve "; sabitlenmedi" yerine Sabitleme'nin yolu
  const error = pinFailedOnAddText("Marina", { why: "error", reason: `Siteye ulaşılamadı (HTTP 500); ${PIN_ON_ADD_CONSEQUENCE}. Tekrar dene.` });
  assert.equal(
    error,
    `Marina fiyatı şubenin kendi fiyatı olarak sabitlenemedi (Siteye ulaşılamadı (HTTP 500)); fiyat değişmedi. Sabitlenene dek ürünün fiyatı değişirse bu şubedeki fiyat da değişebilir: ${card} ile yeniden deneyin.`,
  );
  // Kopya sitedekiyle aynı değil (tazelik, 409 stale, Tuzla'nın panele gelmemiş zamanlı fiyatı): yazılmadı, şubenin ne
  // fiyatla sattığı söylenmez (bilinmiyor), eşitlenince karta bakılır
  for (const reason of Object.values(PIN_STALE_REASON)) {
    const stale = pinFailedOnAddText("Marina", { why: "stale", reason });
    assert.equal(
      stale,
      `Marina fiyatı şubenin kendi fiyatı olarak sabitlenmedi: ${reason}. Fiyat yazılmadı; panel siteyi yeniden okuyor. Birkaç dakika sonra ${card} listesine bakın: ürün oradaysa oradan sabitleyin, yoksa şubenin kendi fiyatı zaten var.`,
    );
    assert.doesNotMatch(stale, /satış fiyatıyla satıyor|tekrar dene|iptal edin|başka bir an/i);
  }
  assert.equal(PIN_STALE_REASON.row, "sitede bu şubeye aynı anda başka bir fiyat yazıldı", "409 stale'in kendi metni");
  const unsure = pinFailedOnAddText("Marina", { why: "unsure" });
  assert.match(unsure, /^Marina fiyatının sabitlenmesi doğrulanamadı: site 8 saniyede yanıt vermedi, sabitleme sitede yapılmış olabilir\./);
  assert.match(unsure, /listesine bakın: ürün oradaysa sabitlenmemiştir, oradan sabitleyin\.$/);
  // Site şube fiyatını kabul etmiyor: kart siteye bağlı kalemi listelemez, şimdi yeniden deneme önerilmez
  const unsupported = pinFailedOnAddText("Marina", { why: "unsupported" });
  assert.match(unsupported, /^Marina fiyatı şubenin kendi fiyatı olarak sabitlenemedi: site şube fiyatını henüz kabul etmiyor/);
  assert.match(unsupported, /Site şube fiyatını kabul edince .+ bu ürünü de listeler; oradan sabitleyin\.$/);
  assert.doesNotMatch(unsupported, /yeniden deneyin/);
  for (const text of [error, unsure, unsupported]) assert.doesNotMatch(text, /lafmaliyet|ladmin|P5|writeBranchRow|stale/i, "teknik ad yok");
  // Şubenin ne fiyatla sattığı kanıtsız söylenmez (iki boylu kalemde M kendi fiyatında, L tabanda olabilir)
  for (const text of [error, unsupported]) {
    assert.doesNotMatch(text, /satış fiyatıyla|o değişince/, text);
    assert.match(text, /Fiyat değişmedi|fiyat değişmedi/, "fiyatın yazılmadığı söylenir");
    assert.match(text, /[Ss]abitlenene dek ürünün fiyatı değişirse bu şubedeki fiyat da değişebilir/, "neden harekete geçmeli");
  }
});

test("yeni ürün (P5-Ş1-c): ürün açıldıktan sonra şube adı ya da İşlem geçmişi hata atarsa sonuç yine döner, hata günlüğe düşer", async (t) => {
  const pins: CreatedPin[] = [
    { branch: "marina", result: { kind: "pinned", price: { M: 185, L: 0 } } },
    { branch: "yan", result: { kind: "failed", why: "unsupported" } },
  ];
  const logged: unknown[][] = [];
  t.mock.method(console, "error", (...a: unknown[]) => void logged.push(a));
  // Şube adları okunamadı, kayıt yazılamadı: şubenin kimliğine düşer, sonuç döner
  const broken = await reportCreatedPins("Kek", pins, {
    branchNames: async () => {
      throw new Error("veritabanı yok");
    },
    log: async () => {
      throw new Error("kayıt yazılamadı");
    },
  });
  assert.deepEqual(broken.pinned, [{ branch: "marina", price: { M: 185, L: 0 } }]);
  assert.equal(broken.pinError, pinFailedOnAddText("yan", { why: "unsupported" }));
  assert.equal(logged.length, 3, "şube adları + iki kayıt");
  // Her şey yolundaysa: şube adı ve şube başına kayıt
  const lines: [string, string][] = [];
  const ok = await reportCreatedPins("Kek", pins, {
    branchNames: async () => new Map([["marina", "Marina"], ["yan", "Yan Şube"]]),
    log: async (branchId, detail) => void lines.push([branchId, detail]),
  });
  assert.deepEqual(ok.pinned, [{ branch: "Marina", price: { M: 185, L: 0 } }]);
  assert.equal(ok.pinError, pinFailedOnAddText("Yan Şube", { why: "unsupported" }));
  assert.deepEqual(
    lines.map(([b, d]) => [b, d.replace(/\u00a0/g, " ")]),
    [
      ["marina", "Kek · Marina · fiyatı şubenin kendi fiyatı oldu: 185 ₺ (değişmedi)"],
      ["yan", `Kek · Yan Şube · ${pinOnAddLogText({ why: "unsupported" })}`],
    ],
  );
  assert.deepEqual(await reportCreatedPins("Kek", [], { branchNames: async () => new Map(), log: async () => {} }), { pinned: [], pinError: null });
});

test("işlem geçmişi: yapılacak iş başta, neden sonda (kayıt 500 karakterde kesilir)", () => {
  const long = `Site kabul etmedi: ${"uzun açıklama ".repeat(25).trim()}; ${PIN_ON_ADD_CONSEQUENCE}.`;
  const error = pinOnAddLogText({ why: "error", reason: long });
  assert.ok(error.startsWith("fiyatı sabitlenemedi; Fiyatlar › Şube fiyatı › Sabitleme'den yeniden denenmeli ("), error);
  assert.equal(
    pinOnAddLogText({ why: "error", reason: `Siteye ulaşılamadı; ${PIN_ON_ADD_CONSEQUENCE}. Tekrar dene.` }),
    "fiyatı sabitlenemedi; Fiyatlar › Şube fiyatı › Sabitleme'den yeniden denenmeli (Siteye ulaşılamadı)",
  );
  assert.equal(
    pinOnAddLogText({ why: "stale", reason: PIN_STALE_REASON.different }),
    "fiyatı sabitlenmedi; eşitlenince Fiyatlar › Şube fiyatı › Sabitleme'den yeniden denenmeli (site ile panelin bildiği fiyat aynı değil)",
  );
  assert.match(pinOnAddLogText({ why: "unsure" }), /^fiyatın sabitlenmesi doğrulanamadı; Fiyatlar › Şube fiyatı › Sabitleme listesine bakılmalı/);
  assert.match(pinOnAddLogText({ why: "unsupported" }), /^fiyatı sabitlenemedi; site şube fiyatını kabul edince Fiyatlar › Şube fiyatı › Sabitleme'den sabitlenmeli/);
});
