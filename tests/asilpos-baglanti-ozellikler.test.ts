// Kasanın bağlantı yanıtındaki şube özellikleri (Ş-E6 panel payı; docs/ASILPOS.md › Şube özellikleri):
// `ozellikler: { garson }` imzadaki kasa anahtarının şubesinin garson özelliği; yalnız eklemedir. Saf kısım ve ucun kaynağı
// (veritabanlı uç testi: tests/kasa-baglanti-ozellikler-db.test.ts).
//
// - özellik: açık → true, kapalı → false; özelliği okunmamış (null) satır `branchFeatures` varsayılanını alır
//   (varsayılan şubede de öbür şubede de garson açık); şube yoksa null (alan gitmez);
// - uç: şube bir kez okunur (yeni sorgu yok), imzadaki anahtarın şubesinden; özete, günlüğe ve bağlantı değerlerine girmez.
//
// Çalıştırma: npx tsx --test tests/asilpos-baglanti-ozellikler.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { baglantiOzellikler } from "../src/lib/asilpos/baglanti-ozellikler";
import { branchFeatures } from "../src/lib/branch-features";
import { DEFAULT_BRANCH_ID } from "../src/lib/branches";

const read = (p: string) => readFileSync(join(__dirname, "..", p), "utf8");
const sube = (id: string, features: string[] | null, kind = "fiziksel") => ({ id, kind, active: true, features }) as Parameters<typeof baglantiOzellikler>[0] & object;

test("garson açık şube true, kapalı şube false; alanın tek anahtarı garson", () => {
  assert.deepEqual(baglantiOzellikler(sube("marina", ["siparis", "garson", "yemek_karti", "site"])), { garson: true });
  assert.deepEqual(baglantiOzellikler(sube("marina", ["siparis", "yemek_karti", "site"])), { garson: false });
  assert.deepEqual(baglantiOzellikler(sube("kadikoy", ["yemek_karti"])), { garson: false });
  assert.deepEqual(baglantiOzellikler(sube("kadikoy", ["yemek_karti", "garson"])), { garson: true });
  assert.deepEqual(baglantiOzellikler(sube("kadikoy", [])), { garson: false });
  assert.deepEqual(Object.keys(baglantiOzellikler(sube("marina", ["garson"]))!), ["garson"]);
});

test("özelliği okunmamış (null) satır branchFeatures varsayılanını alır: varsayılan şubede de öbür şubede de garson açık", () => {
  for (const id of [DEFAULT_BRANCH_ID, "marina", "kadikoy"]) {
    const b = sube(id, null);
    assert.deepEqual(baglantiOzellikler(b), { garson: branchFeatures(b).includes("garson") }, id);
    assert.deepEqual(baglantiOzellikler(b), { garson: true }, id);
  }
  // features alanı hiç yoksa da aynı (eski okuyucu)
  assert.deepEqual(baglantiOzellikler({ id: "marina", kind: "fiziksel", active: true }), { garson: true });
});

test("şube yoksa alan yok (null); fiziksel olmayan kanalın özelliği yok", () => {
  assert.equal(baglantiOzellikler(null), null);
  assert.deepEqual(baglantiOzellikler(sube("online", ["garson"], "online")), { garson: false });
});

test("uç: şube bir kez okunur, ozellikler o şubeden hesaplanır ve yanıta yalnız eklenir; özete ve günlüğe girmez", () => {
  const route = read("src/app/api/panel/pos/baglanti/route.ts");
  // Yeni sorgu yok: getBranch zaten çağrılıyor, sonucu kullanılır; imzadaki anahtarın şubesi (sorgudaki sube değil)
  assert.equal((route.match(/getBranch\(/g) ?? []).length, 1);
  assert.match(route, /const branchId = caller\.branchId;[\s\S]*const branch = await getBranch\(db, branchId\);/);
  assert.match(route, /const ozellikler = baglantiOzellikler\(branch\);/);
  assert.doesNotMatch(route, /baglantiOzellikler\([^)]*(sube|searchParams)/);
  // Şube yoksa alan gitmez; yanıtın öbür alanları önce ve aynen
  assert.match(route, /Response\.json\(\{ ok: true, \.\.\.out, \.\.\.\(dagitim \? \{ platform: dagitim \} : \{\}\), \.\.\.\(menu \? \{ menu \} : \{\}\), \.\.\.\(modpos \? \{ modpos \} : \{\}\), \.\.\.\(ozellikler \? \{ ozellikler \} : \{\}\), \.\.\.\(kimlik \? \{ kimlik \} : \{\}\), \.\.\.\(profil \? \{ profil \} : \{\}\), \.\.\.\(stok \? \{ stok \} : \{\}\), \.\.\.\(kisiler \? \{ kisiDilleri: kisiler \} : \{\}\) \}, \{ headers: NO_STORE \}\)/);
  // Şube profili (KP-3) en sonda ve aynı şubeden: varsayılan profilde null (alan gitmez; tests/kasa-profili.test.ts)
  assert.match(route, /const profil = kasaProfili\(branch\);/);
  // Özet yalnız `out` (bağlantı değerleri); günlük satırı ve rapor ozellikleri bilmez
  const govde = route.slice(route.indexOf("export async function GET"));
  assert.doesNotMatch(govde.slice(0, govde.indexOf("const ozellikler")), /ozellikler|garson/);
  assert.doesNotMatch(read("src/lib/asilpos/baglanti-dagitim.ts"), /ozellik|garson/i);
  for (const l of govde.match(/console\.\w+\([^;]*\);/g) ?? []) assert.doesNotMatch(l, /ozellik|garson/, l);
  // Sorgudan okunan alanlar: özellikler yeni alan istemez (`ksurum` kasanın sürümü, TUT-1 PR-6; `stok` kasanın mağaza stok
  // seviyesi, KP-46b: yalnız perakende ve stoğu açık şubede, yanıttan sonra saklanır)
  assert.deepEqual([...route.matchAll(/searchParams\.get\("(\w+)"\)/g)].map((m) => m[1]).sort(), ["kbuild", "kdil", "ksurum", "pdurum", "psurum", "stok", "sube", "uygulanan"]);
});
