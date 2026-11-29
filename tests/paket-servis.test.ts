// Paket servis bağlantıları (docs/ASILPOS.md › Şube kurulumu › Paket servis bağlantıları), saf kurallar ve kaynak
// denetimi: alan listesi kasadakiyle aynı, değer kuralı kasanınkiyle aynı ve hata iletisi değeri taşımaz, eylemler yalnız
// yönetici, uç yalnız imzadaki kasanın şubesinin değerini verir, tablo yedeğe girmez. Veritabanında: paket-servis-db.test.ts.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { PAKET_SERVIS_ANAHTARLARI, PAKET_SERVIS_PLATFORMLARI, alanEtiketi, paketServisDegeri, paketServisPlatformu } from "../src/lib/asilpos/paket-servis";
import { TABLE_RULES } from "../src/lib/backup/format";

const read = (f: string) => readFileSync(f, "utf8");

test("alanlar kasanın CLOUD_KEY_GROUPS'u ile aynı ad, sıra ve etiketle (AsilPOS deposu, shared/baglanti.ts)", () => {
  // Kasadaki liste (CLOUD_KEY_GROUPS) ve etiketler (CONN_GROUPS); kasa yalnız bu adları tanır, değişirse ikisi birlikte
  assert.deepEqual(
    PAKET_SERVIS_PLATFORMLARI.map((p) => [p.id, p.label, p.fields.map((f) => f.key)]),
    [
      ["trendyol", "Trendyol", ["TRENDYOL_SUPPLIER_ID", "TRENDYOL_API_KEY", "TRENDYOL_API_SECRET", "TRENDYOL_EXECUTOR_EMAIL"]],
      ["yemeksepeti", "Yemeksepeti", ["YEMEKSEPETI_MW_URL", "YEMEKSEPETI_USERNAME", "YEMEKSEPETI_PASSWORD", "YEMEKSEPETI_REMOTE_ID"]],
    ],
  );
  const labels = Object.fromEntries(PAKET_SERVIS_PLATFORMLARI.flatMap((p) => p.fields.map((f) => [f.key, f.label])));
  assert.deepEqual(labels, {
    TRENDYOL_SUPPLIER_ID: "Satıcı no",
    TRENDYOL_API_KEY: "API anahtarı",
    TRENDYOL_API_SECRET: "Gizli anahtar",
    TRENDYOL_EXECUTOR_EMAIL: "İşlemi yapan e-posta",
    YEMEKSEPETI_MW_URL: "Middleware adresi",
    YEMEKSEPETI_USERNAME: "Kullanıcı adı",
    YEMEKSEPETI_PASSWORD: "Parola",
    YEMEKSEPETI_REMOTE_ID: "Restoranın POS kimliği",
  });
  assert.equal(PAKET_SERVIS_ANAHTARLARI.length, 8);
  // Trendyol'un kendi ekranındaki etiket parantez içinde (sahip oradan kopyalar)
  const t = paketServisPlatformu("trendyol")!;
  assert.deepEqual(
    t.fields.map(alanEtiketi),
    ["Satıcı no (Satıcı ID (Cari ID))", "API anahtarı (API Key)", "Gizli anahtar (API Secret)", "İşlemi yapan e-posta"],
  );
  assert.match(t.note ?? "", /Entegrasyon Referans Kodu ve Token gerekmez/);
  assert.equal(paketServisPlatformu("getir"), null);
});

test("değer kuralı kasanınkiyle aynı; boş değer değiştirmez; hata iletisi değeri taşımaz", () => {
  const key = paketServisPlatformu("trendyol")!.fields[1];
  const url = paketServisPlatformu("yemeksepeti")!.fields[0];
  assert.deepEqual(paketServisDegeri(key, "   "), { value: null });
  assert.deepEqual(paketServisDegeri(key, "  uydurma-anahtar-123  "), { value: "uydurma-anahtar-123" });
  const secret = "gizli deger-uydurma";
  for (const bad of [secret, `"${secret.replace(" ", "")}"`, `${secret.replace(" ", "")}\nikinci`, "x".repeat(501)]) {
    const r = paketServisDegeri(key, bad);
    assert.ok("error" in r, `reddedilir: ${bad.slice(0, 20)}`);
    assert.ok(!r.error.includes("uydurma") && !r.error.includes("xxxx"), `ileti değeri taşımaz: ${r.error}`);
    assert.ok(r.error.startsWith("API anahtarı:"), r.error);
  }
  assert.deepEqual(paketServisDegeri(url, "https://mw.ornek.invalid/"), { value: "https://mw.ornek.invalid" });
  assert.ok("error" in paketServisDegeri(url, "ftp://mw.ornek.invalid"));
  assert.ok("error" in paketServisDegeri(url, "mw.ornek.invalid"));
});

test("eylemler önce yönetici oturumunu ister; ekran yalnız kasası AsilPOS olan şubede", () => {
  const actions = read("src/server/actions/paket-servis.ts");
  const bodies = actions.split("export async function ").slice(1);
  assert.equal(bodies.length, 2);
  for (const b of bodies) assert.match(b, /^\w+\([^)]*\) \{\s*return attempt\(async \(\) => \{\s*const me = await requireAdmin\(\);/, b.slice(0, 40));
  const page = read("src/app/panel/subeler/[id]/page.tsx");
  assert.ok(page.indexOf("await requireAdmin();") > 0);
  assert.match(page, /const paketServisHere = tillHere && branch\.posSource === "asilpos";/);
  assert.match(page, /\{paketServis \? <PaketServisCard view=\{paketServis\} \/> : null\}/);
  // Kart değeri hiç almaz: görünümde değer alanı yok
  const server = read("src/server/asilpos/paket-servis.ts");
  assert.match(server, /export interface PaketServisAlanGorunumu \{\s*key: string;[^}]*state: PaketServisDurumu;\s*updatedAt: string \| null;\s*updatedBy: string \| null;\s*\}/);
});

test("uç: platform yalnız imzadaki kasanın şubesinin, sorgudaki şubenin değil; önbelleğe girmez; değer günlüğe yazılmaz", () => {
  const route = read("src/app/api/panel/pos/baglanti/route.ts");
  assert.match(route, /const branchId = caller\.branchId;[\s\S]*paketServisDagitimi\(getDb\(\), branchId\)/);
  assert.match(route, /\.\.\.\(platform \? \{ platform \} : \{\}\)/);
  assert.match(route, /"Cache-Control": "no-store"/);
  const logs = route.match(/console\.\w+\([^;]*\);/g) ?? [];
  assert.ok(logs.length >= 1);
  for (const l of logs) assert.doesNotMatch(l, /platform|anahtarlar/, l);
});

test("yedek: paket servis tablosu dosyaya yazılmaz (şifreli, başka AUTH_SECRET'la açılmaz)", () => {
  assert.ok(TABLE_RULES.pos_platform_keys?.skip);
});
