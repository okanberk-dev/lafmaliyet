// P5-Ş1-b: siteye bağlı ürün başka bir şubede satılırken bir şubenin menüsüne eklenince (Satıldığı şubeler › "Müşteri
// menüsünde de göster", Menüde › "Bu şubede satılsın") o şubenin bugünkü fiyatı Sabitleme'nin site yolundan şubenin kendi
// satırı olur (docs/SUBE.md › Hangi şubede satılacak; P5-Ş1'in bağlı ürün karşılığı). Sınananlar: hangi eklemede
// sabitlenir (ana şube ve ilk şube hayır, şubeye özgü ad yok), bildirim metinleri (başarı P5-Ş1'inkiyle aynı; yazılamazsa
// nedeni, şubenin şimdilik tabanla sattığı ve yeniden deneme yolu), eylemin sırası (önce sitenin şube üyeliği, sonra
// sabitleme; yalnız eklemede) ve sunucunun var olan Sabitleme yolunu kullanması (yeni uç yok). Davranış sahte siteyle:
// tests/urun-karti-menu-db.test.ts. Saf ve kaynak denetimi.
// Çalıştırma: npx tsx --test tests/sube-ekle-sabitle.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { PIN_ON_ADD_CONSEQUENCE, pinFailedOnAddText, pinnedOnAddText, pinOnAddLogText, pinRow, pinsOnAdd, pinUnsureOnAddText } from "../src/lib/prices/pin";

const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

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

test("şubeye özgü kod yok: kural şube adlarından değil ana şubenin kimliğinden", () => {
  // Ana şube başka bir şube olsa da aynı kural (Tuzla ve Marina ayrımı yok)
  assert.equal(pinsOnAdd({ branch: "tuzla", homeBranch: "marina", sellingAfter: ["marina", "tuzla"] }), true);
  assert.equal(pinsOnAdd({ branch: "marina", homeBranch: "marina", sellingAfter: ["tuzla", "marina"] }), false);
  const server = read("src/server/prices/pin.ts");
  const start = server.indexOf("export async function pinAddedBranch");
  assert.ok(start >= 0, "sunucu işlevi var");
  assert.doesNotMatch(server.slice(start, server.indexOf("\n}\n", start)), /"tuzla"|"marina"|HOME_BRANCH_ID/, "şube adı ya da sabit ana şube yok");
});

test("sabitleme fiyatı değiştirmez: tabanı izleyen şube bugünkü fiyatıyla, kendi fiyatı olan şube hiç yazılmaz", () => {
  const base = { priceMinor: 18_500, priceMinorL: 20_500 };
  const t = Date.parse("2026-12-04T15:00:00Z");
  assert.deepEqual(pinRow(base, [], t), { priceMinor: 18_500, priceMinorL: 20_500 });
  assert.equal(pinRow(base, [{ priceMinor: 19_500, priceMinorL: 21_500, effectiveFrom: "2026-12-04T10:00:00Z" }], t), null, "kendi fiyatı var");
});

test("bildirim: başarı P5-Ş1'inkiyle aynı; yazılamazsa neden, şimdilik tabanla sattığı ve yeniden deneme yolu", () => {
  assert.equal(
    pinnedOnAddText("Marina", { M: 185, L: 0 }).replace(/\u00a0/g, " "),
    "Marina fiyatı 185 ₺ olarak şubenin kendi fiyatı oldu (fiyat değişmedi): ürünün satış fiyatı sonra değişince bu şubenin fiyatı onunla değişmez.",
  );
  // Yazımın hatası (writeBranchRow, sonuç PIN_ON_ADD_CONSEQUENCE): "Tekrar dene" ve "; sabitlenmedi" yerine yol söylenir
  const failed = pinFailedOnAddText("Marina", `Siteye ulaşılamadı (HTTP 500); ${PIN_ON_ADD_CONSEQUENCE}. Tekrar dene.`);
  assert.equal(
    failed,
    'Marina fiyatı şubenin kendi fiyatı olarak sabitlenemedi (Siteye ulaşılamadı (HTTP 500)). Marina bu ürünü şimdilik ürünün satış fiyatıyla satıyor (fiyat değişmedi), o değişince bu şubeninki de değişir. Fiyatlar › Şube fiyatı › Marina › "Bugünkü fiyatları bu şubeye sabitle" ile yeniden deneyin.',
  );
  assert.doesNotMatch(failed, /Tekrar dene/);
  assert.match(pinFailedOnAddText("Marina", "Tuzla'nın zamanlı fiyatı yürürlüğe girdi, panel bunu siteden henüz almadı; siteyle eşitlenince tekrar deneyin"), /sabitlenemedi \(Tuzla'nın zamanlı fiyatı yürürlüğe girdi, panel bunu siteden henüz almadı\)\./);
  assert.match(
    pinFailedOnAddText("Marina", `Site şube fiyatını henüz kabul etmiyor (laffogato.net güncel değil ya da menü çekilmedi); ${PIN_ON_ADD_CONSEQUENCE}.`),
    /sabitlenemedi \(Site şube fiyatını henüz kabul etmiyor \(laffogato\.net güncel değil ya da menü çekilmedi\)\)\./,
  );
  const unsure = pinUnsureOnAddText("Marina");
  assert.match(unsure, /^Marina fiyatının sabitlenmesi doğrulanamadı: site 8 saniyede yanıt vermedi, sabitleme sitede yapılmış olabilir\./);
  assert.match(unsure, /Fiyatlar › Şube fiyatı › Marina › "Bugünkü fiyatları bu şubeye sabitle"/);
  for (const text of [failed, unsure]) assert.doesNotMatch(text, /lafmaliyet|ladmin|P5|writeBranchRow/i, "teknik ad yok");
  // İşlem geçmişinin eki
  assert.equal(pinOnAddLogText({ reason: `Siteye ulaşılamadı; ${PIN_ON_ADD_CONSEQUENCE}. Tekrar dene.`, unsure: false }), "fiyatı sabitlenemedi (Siteye ulaşılamadı); Fiyatlar › Şube fiyatı › Sabitleme'den yeniden denenmeli");
  assert.match(pinOnAddLogText({ reason: "", unsure: true }), /^fiyatın sabitlenmesi doğrulanamadı/);
});

test("eylem: önce sitenin şube üyeliği, site kabul edince ve yalnız eklemede sabitleme; sonuç ve işlem geçmişi fiyatı ya da hatayı söyler", () => {
  const action = read("src/server/actions/sale-item-branches.ts");
  const fn = action.slice(action.indexOf("export async function setProductCustomerMenu"));
  const listed = fn.indexOf("await writeSiteListed(me,");
  const pin = fn.indexOf("await pinAddedBranch(me,");
  assert.ok(listed > 0 && pin > listed, "sabitleme üyelik yazımından sonra");
  assert.match(fn, /r\.changed && d\.listed \? await pinAddedBranch\(me,/, "yalnız gerçekten eklenince");
  assert.match(fn, /return \{ changed: r\.changed, branch: r\.branchName, pinned, pinError \};/);
  assert.match(fn, /fiyatı şubenin kendi fiyatı oldu: \$\{pair\(pinned\)\} \(değişmedi\)/, "P5-Ş1'in işlem geçmişi dili");
  assert.match(fn, /pin\?\.kind === "failed" \? ` · \$\{pinOnAddLogText\(pin\)\}`/, "yazılamadıysa işlem geçmişi de söyler");
});

test("sunucu: var olan Sabitleme yolu (writeBranchRow, pinRow, homeAhead); Kim P5-Ş1'inki; yalnız siteye bağlı şubede; yeni uç yok", () => {
  const server = read("src/server/prices/pin.ts");
  const start = server.indexOf("export async function pinAddedBranch");
  const fn = server.slice(start, server.indexOf("\n}\n", start));
  assert.match(fn, /await writeBranchRow\(\s*pinOnAddActor\(user\.name\),/);
  assert.match(fn, /pinRow\(siteItem, rows, t\)/);
  assert.match(fn, /homeAhead\(siteItem, homeRows, t\)/);
  assert.match(fn, /siteBagli\(target\)/);
  assert.doesNotMatch(fn, /callSite|fetch\(|\/api\//, "imzalı istek yalnız writeBranchRow'dan");
  // Bağsız ürünün yolu (P5-Ş1) siteye gitmez: setProductBranch sabitlemeyi panelde yapar
  const action = read("src/server/actions/sale-item-branches.ts");
  const own = action.slice(action.indexOf("export async function setProductBranch"), action.indexOf("export async function setProductCustomerMenu"));
  assert.doesNotMatch(own, /pinAddedBranch|writeSiteListed/);
});

test("ekranlar: Satıldığı şubeler ve Menüde kartı sabitlemeyi ya da yapılamadığını söyler", () => {
  for (const f of ["src/app/panel/urunler/[id]/branches-card.tsx", "src/app/panel/urunler/[id]/menu-card.tsx"]) {
    const card = read(f);
    assert.match(card, /res\.data\.pinError/, f);
    assert.match(card, /toast\.warning\(/, f);
  }
});
