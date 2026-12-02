// Site menüsü › "ModPOS adları" ve ürün kartı › "Sitedeki adı" (docs/SITE-MENU.md › Sitedeki ad), saf kısım: sitenin
// `writes.name` duyurusu, eşleme listesinin kuralları (boysuz, tekil, kimlikle), önizleme planı, aynı ad denetimi,
// gövde, hata metinleri ve geri alma planı.

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  buildRenameBody,
  MODPOS_NAME_LIST,
  nameClashes,
  nameProblem,
  planRenames,
  planUndo,
  renameFailureMessage,
  type RenameBatch,
} from "../src/lib/site-menu/rename";
import { siteNameKey } from "../src/lib/site-menu/create";
import { parseSiteMenuList } from "../src/lib/site-menu/schema";

const item = (id: string, name: string, categoryLabel = "Soğuk Kahve") => ({ id, name, categoryLabel });
const list = (writes?: unknown) => ({ version: 1, now: "2026-11-29T20:00:00.000Z", items: [], ...(writes === undefined ? {} : { writes }) });

test("writes.name: yalnız site duyurunca açık; bozuk ya da eski sitede kapalı", () => {
  assert.equal(parseSiteMenuList(list({ expect: true, name: true })).writesName, true);
  assert.equal(parseSiteMenuList(list({ expect: true, create: true })).writesName, false);
  assert.equal(parseSiteMenuList(list({ name: "evet" })).writesName, false);
  assert.equal(parseSiteMenuList(list()).writesName, false);
});

test("eşleme listesi: kimlikler tekil, adlar boysuz ve birbirinden ayrı, öneri şimdiki addan farklı", () => {
  const ids = MODPOS_NAME_LIST.map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length);
  const SIZE = new Set(["medium", "large", "orta", "büyük", "m", "l"]);
  for (const p of MODPOS_NAME_LIST) {
    assert.match(p.id, /^mnu-\d{4}$/);
    assert.equal(nameProblem(p.proposed), null, p.id);
    assert.ok(!p.proposed.split(/\s+/).some((w) => SIZE.has(w.toLocaleLowerCase("tr-TR"))), `${p.id}: boy adda olmaz (${p.proposed})`);
    assert.ok(!p.modpos.split(/\s+/).some((w) => SIZE.has(w.toLocaleLowerCase("tr-TR"))), `${p.id}: eski kasa yazımı da boysuz`);
    assert.notEqual(p.proposed, p.current, p.id);
  }
  const keys = MODPOS_NAME_LIST.map((p) => siteNameKey(p.proposed));
  assert.equal(new Set(keys).size, keys.length, "iki kaleme aynı ad önerilmez");
  // Sahibin örnekleri
  const byId = new Map(MODPOS_NAME_LIST.map((p) => [p.id, p]));
  assert.equal(byId.get("mnu-0022")?.proposed, "Iced Americano");
  assert.equal(byId.get("mnu-0014")?.proposed, "White Chocolate Mocha");
  assert.equal(byId.get("mnu-0042")?.proposed, "Tea");
  // ModPOS'ta da Türkçe olan adlar listede yok (aynen kalır)
  for (const id of ["mnu-0019", "mnu-0020", "mnu-0062", "mnu-0092"]) assert.equal(byId.has(id), false, id);
});

test("önizleme: yalnız adı farklı kalemler, sitenin sırasıyla; düşük güvenli satır seçili gelmez", () => {
  const items = [
    item("mnu-0022", "Buzlu Americano"),
    item("mnu-0007", "Latte", "Espresso"),
    item("mnu-0038", "Hot Chocolate", "Sıcak İçecekler"),
    item("mnu-0071", "Cookie Aşkı (Dondurmalı)", "Tatlılar"),
    item("mnu-0012", "Spanish Latte (yeni)", "Espresso"),
  ];
  const r = planRenames(items);
  assert.deepEqual(
    r.rows.map((x) => [x.id, x.current, x.proposed, x.selected]),
    [
      ["mnu-0022", "Buzlu Americano", "Iced Americano", true],
      ["mnu-0071", "Cookie Aşkı (Dondurmalı)", "Cookie Pie", false],
      ["mnu-0012", "Spanish Latte (yeni)", "Spanish Latte", true],
    ],
  );
  assert.equal(r.done, 1, "Hot Chocolate zaten uygulanmış");
  // Liste hazırlandıktan sonra sitede başka biçimde değişen ad: not söyler
  assert.match(r.rows[2]!.note ?? "", /Liste hazırlanırken sitede "İspanyol Latte" idi/);
  assert.ok(r.missing.includes("mnu-0014"));
});

test("aynı ad: yeni adlar arasında ve sitenin değişmeyen kalemleriyle (harf ve boşluk farkı sayılmaz)", () => {
  const items = [
    { id: "mnu-0083", name: "Çilek" },
    { id: "mnu-0051", name: "Çilek" },
    { id: "mnu-0058", name: "San Sebastian" },
  ];
  assert.deepEqual(nameClashes([{ id: "mnu-0083", name: "Strawberry Smoothie" }, { id: "mnu-0051", name: "Strawberry Frozen" }], items), []);
  assert.deepEqual(nameClashes([{ id: "mnu-0083", name: "Strawberry" }, { id: "mnu-0051", name: "STRAWBERRY " }], items), [
    { id: "mnu-0083", name: "Strawberry", with: "mnu-0051" },
    { id: "mnu-0051", name: "STRAWBERRY", with: "mnu-0083" },
  ]);
  assert.deepEqual(nameClashes([{ id: "mnu-0083", name: "san  sebastian" }], items), [{ id: "mnu-0083", name: "san sebastian", with: "mnu-0058" }]);
  // Bir kalemin adı yalnız başka birinden alınmıyorsa serbest (biri Çilek'ten çıkınca öbürü Çilek kalır)
  assert.deepEqual(nameClashes([{ id: "mnu-0083", name: "Strawberry Smoothie" }], items), []);
});

test("gövde ve ad kuralı", () => {
  assert.deepEqual(buildRenameBody({ id: "mnu-0022", name: "  Iced   Americano ", actor: " Selin ", expectName: "Buzlu Americano" }), {
    id: "mnu-0022",
    name: "Iced Americano",
    actor: "Selin",
    expect: { name: "Buzlu Americano" },
  });
  assert.deepEqual(buildRenameBody({ id: "mnu-0022", name: "Iced Americano", actor: null, expectName: null }), { id: "mnu-0022", name: "Iced Americano", actor: "Panel" });
  assert.equal(nameProblem("   "), "Ad boş olamaz");
  assert.match(nameProblem("x".repeat(121)) ?? "", /120/);
});

test("hata metinleri: aynı ad, bayat, kasa anahtarı, ağ", () => {
  assert.match(renameFailureMessage({ kind: "http", status: 409, error: "duplicate_name" }, "Iced Latte"), /başka bir kalem var \(Iced Latte\); ad değişmedi/);
  assert.match(renameFailureMessage({ kind: "http", status: 409, error: "stale" }), /bu arada değişti/);
  assert.match(renameFailureMessage({ kind: "http", status: 403, error: "forbidden", field: "name" }), /reddetti/);
  assert.match(renameFailureMessage({ kind: "network" }), /ad değişmedi/);
});

test("geri alma: yalnız adı hâlâ uygulanan olan kalem eski adına döner", () => {
  const batch: RenameBatch = {
    at: "2026-11-29T21:00:00.000Z",
    by: "Okan",
    rows: [
      { id: "mnu-0022", from: "Buzlu Americano", to: "Iced Americano" },
      { id: "mnu-0038", from: "Sıcak Çikolata", to: "Hot Chocolate" },
    ],
  };
  const r = planUndo(batch, [
    { id: "mnu-0022", name: "Iced Americano" },
    { id: "mnu-0038", name: "Hot Chocolate (büyük kupa)" },
  ]);
  assert.deepEqual(r.changes, [{ id: "mnu-0022", name: "Buzlu Americano", expectName: "Iced Americano" }]);
  assert.deepEqual(r.skipped, [{ id: "mnu-0038", now: "Hot Chocolate (büyük kupa)" }]);
});
