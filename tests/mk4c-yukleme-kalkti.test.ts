// MK4-c (docs/planlar/modpos-veri-aktarimi.md §5.4'ün ekran kısmı): eski kasa (ModPOS) tarzı veri yükleme ekranları kalktı.
//   (1) Satışlar › eski kasa ürün listesi dosya yükleme / yapıştırma ve "Ayı temizle";
//   (2) Ayarlar › Eski kasa geçmişi (içe aktarma ve Geri al);
//   (3) Site menüsü › Eski kasa adları aracı.
// VERİ ve okumalar kalır: Satışlar'ın eski aylardaki yüklenmiş satırları (sales_lines), içe aktarılmış günler
// (modpos_import_days, modpos_imports), kasaya giden uç (bayt eşitliği: tests/mk4c-modpos-gunler-bayt-db.test.ts), Kasa
// ekranının eski gün görünümü. Bu dosya kaynağı tarar: kalkan bileşen ve eylem adları src'de yok; yazan yol yok; okuma
// kolları yerinde. Kaldırılan eylemlere eski sekmeden gelen istek Next'in eylem bulunamadı yanıtıyla (500 değil, 404 ve
// işaret başlığı) düşer, istemci bunu `UnrecognizedActionError` olarak alır ve "Kaydedilmedi: panel güncellendi, bu sekme eski.
// … (P-204)" der (src/components/ui/action-error.ts); eski ekranların istemcileri tryAction / useActionTransition kullanıyordu.
// Çalıştırma: npx tsx --test tests/mk4c-yukleme-kalkti.test.ts

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { ayarBolumuMetin } from "../src/app/panel/ayarlar/sayfa-metin";
import { SETTINGS_SECTIONS } from "../src/app/panel/ayarlar/sections";
import { SEMA_DOSYALARI, semaKaynagi } from "./helpers/bolunmus-kaynak";
import { turkceKaynak } from "./helpers/turkce-kaynak";

const root = join(__dirname, "..");
const read = turkceKaynak;
const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z", "src"], { cwd: root, encoding: "utf8" })
  .split("\0")
  .filter((f) => /\.(ts|tsx)$/.test(f) && existsSync(join(root, f)));

/** Kalkan bileşen, eylem ve işlev adları: src'de (yorumlar dahil) hiçbir yerde geçmez */
const KALKANLAR = [
  // Satışlar
  "ImportCard",
  "importSales",
  "parseSalesFile",
  "clearMonthSales",
  "previewMatches",
  "replaceConfirm",
  "salesFileProblem",
  "SALES_FILE_MAX_MB",
  // Ayarlar › Eski kasa geçmişi
  "ModposHistoryCard",
  "ModposHistoryForm",
  "ModposHistoryUndo",
  "importModposHistory",
  "previewModposHistory",
  "undoModposHistory",
  "writeModposImport",
  "undoModposImport",
  "planModposImport",
  "parseModposImport",
  "previewModposImport",
  "matchModposProduct",
  "loadModposKasaDurumlari",
  "modposKasaSatiri",
  // Site menüsü › Eski kasa adları
  "SiteNames",
  "applySiteNames",
  "undoSiteNames",
  "readRenameBatches",
  "undoRenameBatch",
];

test("kaynak taraması: kalkan bileşen ve eylem adları src'de yok", () => {
  assert.ok(files.length > 500, `${files.length} dosya taranıyor`);
  const bulunan: string[] = [];
  for (const f of files) {
    if (f === "src/lib/assistant/knowledge-data.ts") continue;
    const text = read(f);
    for (const ad of KALKANLAR) if (new RegExp(`\\b${ad}\\b`).test(text)) bulunan.push(`${f}: ${ad}`);
  }
  assert.deepEqual(bulunan, []);
  // Üretilmiş bilgi tabanı (docs/*.md'den) da kalkan adları anmaz
  const bilgi = read("src/lib/assistant/knowledge-data.ts");
  for (const ad of KALKANLAR) assert.doesNotMatch(bilgi, new RegExp(`\\b${ad}\\b`), `bilgi tabanı: ${ad}`);
});

test("kalkan dosyalar yok; Ayarlar bölüm listesinde 'Eski kasa geçmişi' yok", () => {
  for (const f of [
    "src/app/panel/ayarlar/modpos-gecmis-card.tsx",
    "src/app/panel/ayarlar/modpos-gecmis-client.tsx",
    "src/server/actions/modpos-gecmis.ts",
    "src/app/panel/urunler/site/site-names.tsx",
    "tests/modpos-gecmis-db.test.ts",
    "tests/modpos-ice-aktarim.test.ts",
  ]) assert.ok(!existsSync(join(root, f)), `${f} kalkmalıydı`);
  const ids: string[] = SETTINGS_SECTIONS.map((x) => x.id);
  assert.ok(!ids.includes("modpos-gecmis"));
  assert.ok(!Object.values(ayarBolumuMetin.tr).some((x) => /Eski kasa geçmişi/.test(x)));
  assert.doesNotMatch(read("src/app/panel/ayarlar/page.tsx"), /modpos-gecmis|ModposHistory/);
  assert.doesNotMatch(read("src/app/panel/urunler/site/page.tsx"), /SiteNames|site-names|planRenames/);
  assert.doesNotMatch(read("src/app/panel/satislar/page.tsx"), /ImportCard/);
  assert.doesNotMatch(read("src/app/panel/satislar/sales-client.tsx"), /<Dropzone|DropZone|type="file"|importSales|Ayı temizle/);
});

test("yazan yol yok: içe aktarılmış günler ve başlıkları yalnız okunur; ürün satırı yazan eylem yalnız elle satır", () => {
  const bulunan: string[] = [];
  for (const f of files) {
    const text = read(f);
    if (SEMA_DOSYALARI.includes(f)) continue;
    if (/\.(insert|update|delete)\(s\.modposImport(Days|s)\b/.test(text) || /into modpos_import(_days|s)\b|update modpos_import(_days|s)\b|delete from modpos_import(_days|s)\b/i.test(text)) bulunan.push(f);
  }
  assert.deepEqual(bulunan, [], "modpos_import_days ve modpos_imports'a yazan kod kalmadı");
  // Satışlar'ın eylem dosyası: yalnız satır düzenleme, eşleme ve ay bilgisi; yükleme ve toplu silme yok
  const actions = read("src/server/actions/sales.ts");
  for (const kalir of ["saveMonthInfo", "saveLine", "deleteLine", "setLineMatch", "applyLineMatches", "matchAsilposName", "applyAsilposMatches", "setLegacyMatch"])
    assert.match(actions, new RegExp(`export async function ${kalir}\\b`), `${kalir} yerinde`);
  assert.doesNotMatch(actions, /export async function (importSales|parseSalesFile|clearMonthSales)\b/);
  // sales_lines tablosu ve `import_batch` sütunu yerinde: eski aylardaki yüklenmiş satırlar okunmaya devam eder
  const schema = semaKaynagi();
  assert.match(schema, /export const salesLines = pgTable\(/);
  assert.match(schema, /export const modposImportDays = pgTable\(\s*"modpos_import_days"/);
  assert.match(schema, /export const modposImports = pgTable\("modpos_imports"/);
});

test("okumalar yerinde: loadImportedDays ve listModposImports; uç ve Kasa ekranı bunları okur; rota yolu değişmedi", () => {
  const gecmis = read("src/server/asilpos/modpos-gecmis.ts");
  assert.match(gecmis, /export async function loadImportedDays\(/);
  assert.match(gecmis, /export async function listModposImports\(/);
  assert.doesNotMatch(gecmis, /\.insert\(|\.update\(|\.delete\(|\.transaction\(/);
  assert.match(read("src/server/asilpos/modpos-gunler.ts"), /import \{ loadImportedDays \} from "\.\/modpos-gecmis";/);
  assert.match(read("src/app/panel/kasa/page.tsx"), /loadKasaImportedDays/);
  assert.ok(existsSync(join(root, "src/app/api/panel/pos/modpos-gunler/route.ts")));
  // Eski kasa kaydının gün görünümü ('Eski kasa kaydı') ve Komisyonlar'ın okuması dokunulmadı
  assert.match(read("src/app/panel/kasa/modpos-sheet.tsx"), /title="Eski kasa kaydı"/);
  assert.match(read("src/server/data/commission.ts"), /loadModposBrands/);
});

test("Satışlar: yükleme yerine salt okunur eski kasa notu; yazma düğmesi yok", () => {
  const client = read("src/app/panel/satislar/sales-client.tsx");
  assert.match(client, /export function LegacyListNote\(/);
  assert.match(client, /title="Eski kasa listesi salt okunur"/);
  assert.match(client, /artık yüklenmez/);
  const note = client.slice(client.indexOf("export function LegacyListNote("));
  assert.doesNotMatch(note, /<Button|<ButtonLink|onClick|useState|tryAction/, "not kartı salt okunur");
  assert.match(read("src/app/panel/satislar/page.tsx"), /<LegacyListNote/);
});

// Not: eski Satışlar istemcisi dosya çözümlemeyi (parseSalesFile) çıplak try/catch ile çağırıyordu; o yolda eski sekme
// "Dosya gönderilemedi. Bağlantıyı kontrol edip yeniden deneyin." der (500 dönmez, veri yazılmaz). tryAction ve
// useActionTransition'dan geçen çağrılar panelin güncellendiğini söyler; bu test yalnız o yardımcının içeriğini sabitler.
test("eylem bulunamadı hatası (eski sekme): yardımcı panelin güncellendiğini söyler (P-204)", () => {
  const src = read("src/components/ui/action-error.ts");
  assert.match(src, /unstable_isUnrecognizedActionError/);
  assert.match(src, /export const STALE_TEXT = istekCumlesi\(\{ kod: "P-204", kayit: null, kapali: null \}, "kayit", "tr"\);/);
  // Hatayı adıyla tanır (Next'in yardımcısı da öyle); metnin kendisi tests/saglamlik.test.ts'te
  assert.match(read("src/lib/uyari/siniflandir.ts"), /UnrecognizedActionError/);
});

test("Site menüsü: ürün kartının tek kalemlik 'Sitedeki adı' yazımı yerinde; toplu araç ve saklanan toplu kayıt okuyucusu yok", () => {
  const actions = read("src/server/actions/site-menu.ts");
  assert.match(actions, /export async function renameSiteItem\(/);
  assert.doesNotMatch(actions, /zRenameRows|applySiteNames|undoSiteNames/);
  const server = read("src/server/site-menu/rename.ts");
  assert.match(server, /export async function renameSiteItems\(user: \{ id\?: number; name: string \}, changes: readonly RenameChange\[\]\)/);
  assert.doesNotMatch(server, /writeRenameBatches|RenameBatch|integration_state \(key, value\)/);
  // Sözleşme: eşleme listesinin `modpos` alanı ve okuyucu tipler değişmez (tests/modpos-gorunmez.test.ts da sabitler)
  const lib = read("src/lib/site-menu/rename.ts");
  assert.match(lib, /export const MODPOS_NAME_LIST: readonly ModposName\[\]/);
  assert.match(lib, /modpos: string;/);
  assert.match(lib, /export function planRenames\(/);
});

test("bilgi tabanı ve belgeler kalkan yüklemeyi önermez (Sorun giderme tablosu)", () => {
  for (const f of ["docs/ASILPOS.md", "src/lib/assistant/knowledge-data.ts"]) {
    const t = read(f);
    assert.doesNotMatch(t, /Liste hangi güne kadar\?\\?" ile yeniden yükleyin/, f);
    assert.doesNotMatch(t, /ürün listesi Satışlar'a yüklenmiş olmalı/, f);
  }
});
