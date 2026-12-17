// Şube seçicinin sekmeler arası duyurusu (PN16, src/lib/sube-yayini.ts; src/components/panel/branch-picker.tsx): başka
// sekmede seçim değişince bu sekme yenilenir (arka plandaysa öne gelince); aynı seçimde, kilitli kişide ve okunamayan
// iletide bir şey olmaz; yalnız gerçek değişiklik duyurulur, döngü olmaz.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { ALL_BRANCHES } from "../src/lib/branches";
import { duyurulacakSecim, SUBE_KANALI, subeYayiniAdimi, subeYayiniOku } from "../src/lib/sube-yayini";

const adim = (veri: unknown, scope: string, o: { locked?: boolean; gizli?: boolean } = {}) => subeYayiniAdimi({ veri, scope, locked: o.locked ?? false, gizli: o.gizli ?? false });

test("öbür sekmenin farklı seçimi: görünür sekme yenilenir, arka plandaki öne gelince", () => {
  assert.equal(adim({ scope: "marina" }, "tuzla"), "yenile");
  assert.equal(adim({ scope: ALL_BRANCHES }, "tuzla"), "yenile");
  assert.equal(adim({ scope: "tuzla" }, ALL_BRANCHES, { gizli: true }), "bekle");
});

test("aynı seçim, kilitli kişi ve okunamayan ileti: bir şey olmaz", () => {
  assert.equal(adim({ scope: "tuzla" }, "tuzla"), "yok");
  assert.equal(adim({ scope: "marina" }, "tuzla", { locked: true }), "yok");
  for (const bozuk of [null, undefined, "marina", 7, {}, { scope: "" }, { scope: 3 }, { scope: "x".repeat(65) }]) {
    assert.equal(adim(bozuk, "tuzla"), "yok", JSON.stringify(bozuk));
    assert.equal(subeYayiniOku(bozuk), null);
  }
  assert.deepEqual(subeYayiniOku({ scope: "marina", fazla: 1 }), { scope: "marina" });
});

test("yalnız gerçek değişiklik duyurulur; yenilenen sekmenin duyurusu öbüründe 'yok' (döngü yok)", () => {
  assert.equal(duyurulacakSecim(null, "tuzla"), null, "ilk çizim duyurulmaz");
  assert.equal(duyurulacakSecim("tuzla", "tuzla"), null);
  assert.equal(duyurulacakSecim("tuzla", "marina"), "marina");
  // A sekmesi Marina'ya geçti, duyurdu; B yenilendi ve Marina'yı duyurdu: A'da adım "yok"
  const b = duyurulacakSecim("tuzla", "marina");
  assert.equal(adim({ scope: b }, "marina"), "yok");
});

test("seçici kanala bağlı: değişikliği duyurur, duyuruda yeniler, kaydedilmemiş formu önce sorar", () => {
  const src = readFileSync(new URL("../src/components/panel/branch-picker.tsx", import.meta.url), "utf8");
  assert.equal(SUBE_KANALI, "laf-sube");
  assert.match(src, /new BroadcastChannel\(SUBE_KANALI\)/);
  assert.match(src, /postMessage\(\{ scope: secim \}/);
  assert.match(src, /subeYayiniAdimi\(/);
  assert.match(src, /visibilitychange/);
  assert.match(src, /dispatchEvent\(new CustomEvent\(BRANCH_LEAVE[\s\S]*router\.refresh\(\)/);
});
