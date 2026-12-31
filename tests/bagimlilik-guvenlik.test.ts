// Güvenlik açığı kapatılan alt bağımlılıklar (exceljs zinciri; gerekçe docs/DEPLOY.md "Bağımlılık açıkları"):
// - unzipper 0.12.5 (GHSA-2756-j7rr-9464, yüksek: kardeş önekli yolla Zip Slip). exceljs 4.4.0 `^0.10.11` ister;
//   `overrides` › `exceljs` › `unzipper` ile zorlanır.
// - glob 15.0.14 (GHSA-c6wh-w8c3-cv3g, orta: kökte süslü parantez varken mutlak `ignore` deseni atlanır; 14.0.6'da kalan
//   dört açık da 15.0.14'te kapandı). archiver-utils 2.x/3.x `^7` ister; `overrides` › `archiver-utils` › `glob` ile zorlanır.
// - ws 8.23.4 (yüksek: bozuk çerçeveyle belleği ya da işlemciyi tüketme). Asistanın sesinin (ElevenLabs) bağlantısı kullanır;
//   üst paketin aralığı yamalı sürüme izin verir, yalnız kilit dosyası yükseldi.
// Dosya dört şeyi tutar: kilit dosyasında ve kurulu ağaçta açıklı sürüm kalmadı; exceljs zincirinin bu paketleri çağırdığı
// yollar yeni sürümlerle çalışıyor (akışlı okuyucu = unzipper.Parse, archiver-utils `file.expand` = glob.sync); unzipper
// derlemede paketlenmiyor (next.config.ts, gerekçe orada); iki açık gerçekten kapandı (zip'teki kardeş önekli yol hedef
// dizinin dışına yazılmaz; kökü süslü parantezli dizinde mutlak `ignore` deseni uygulanır; ikisi de tabandaki unzipper
// 0.10.14 ve glob 7.2.3'te, glob 14.0.5'te de düşer). exceljs bu paketleri bırakınca ya da kendi aralığı yamalı sürüme
// çıkınca override satırları (ve unzipper'ın serverExternalPackages girdisi) silinir, bu dosya da birlikte güncellenir.
// Çalıştırma: npx tsx --test tests/bagimlilik-guvenlik.test.ts

import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import { test } from "node:test";
import { crc32 } from "node:zlib";

import ExcelJS from "exceljs";

const root = join(__dirname, "..");
const YAMALI = { unzipper: "0.12.5", glob: "15.0.14", ws: "8.23.4" } as const;

/** "a.b.c" sürümlerini sayıca karşılaştırır (ön sürüm eki yok sayılır) */
function surumFarki(a: string, b: string): number {
  const x = a.split("-")[0].split(".").map(Number);
  const y = b.split("-")[0].split(".").map(Number);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

/** Kurulu ağaçta exceljs'in gördüğü zincir: her halka bir öncekinin bulunduğu yerden çözülür (npm'in yerleştirmesinden bağımsız) */
const kokten = createRequire(join(root, "package.json"));
const excelden = createRequire(kokten.resolve("exceljs"));
const archiverdan = createRequire(excelden.resolve("archiver"));
const zipStreamden = createRequire(archiverdan.resolve("zip-stream"));
const ARCHIVER_UTILS = [
  { ad: "archiver › archiver-utils", iste: createRequire(archiverdan.resolve("archiver-utils")), yukle: () => archiverdan("archiver-utils") },
  { ad: "zip-stream › archiver-utils", iste: createRequire(zipStreamden.resolve("archiver-utils")), yukle: () => zipStreamden("archiver-utils") },
];

function paketSurumu(iste: NodeJS.Require, ad: string): string {
  // glob'un `exports`'u package.json'u açar; unzipper'ın `exports`'u yok
  return (JSON.parse(readFileSync(iste.resolve(`${ad}/package.json`), "utf8")) as { version: string }).version;
}

test("kilit dosyası: unzipper, glob ve ws'nin her kopyası yamalı sürümde", () => {
  const kilit = JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8")) as { packages: Record<string, { version?: string }> };
  for (const [ad, enAz] of Object.entries(YAMALI)) {
    const kopyalar = Object.entries(kilit.packages).filter(([yol]) => yol === `node_modules/${ad}` || yol.endsWith(`/node_modules/${ad}`));
    assert.ok(kopyalar.length > 0, `${ad} kilit dosyasında yok (üst paketi bıraktıysa override satırı ve bu test güncellenir)`);
    for (const [yol, girdi] of kopyalar) {
      assert.ok(girdi.version && surumFarki(girdi.version, enAz) >= 0, `${yol} ${girdi.version} < ${enAz}`);
    }
  }
});

test("kilit dosyası: es-toolkit (yalnız recharts'tan gelir) 1.53.1 ya da sonrası", () => {
  const kilit = JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8")) as { packages: Record<string, { version?: string }> };
  const kopyalar = Object.entries(kilit.packages).filter(([yol]) => yol.endsWith("node_modules/es-toolkit"));
  assert.ok(kopyalar.length > 0, "recharts es-toolkit'i bıraktıysa bu test silinir");
  for (const [yol, girdi] of kopyalar) assert.ok(girdi.version && surumFarki(girdi.version, "1.53.1") >= 0, `${yol} ${girdi.version}`);
});

test("kurulu ağaç: exceljs'in unzipper'ı ve iki archiver-utils'in glob'u yamalı sürümde", () => {
  const unzipper = paketSurumu(excelden, "unzipper");
  assert.ok(surumFarki(unzipper, YAMALI.unzipper) >= 0, `exceljs › unzipper ${unzipper}`);
  for (const { ad, iste } of ARCHIVER_UTILS) {
    const glob = paketSurumu(iste, "glob");
    assert.ok(surumFarki(glob, YAMALI.glob) >= 0, `${ad} › glob ${glob}`);
  }
});

test("exceljs akışlı okuyucusu (unzipper.Parse) exceljs'in yazdığı kitabı load ile aynı okur", async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Ürünler");
  ws.addRow(["Barkod", "Ürün adı", "Fiyat"]);
  for (let i = 0; i < 40; i++) ws.addRow([String(8690000000000 + i), `Çay şekeri ${i} (ığüşöç)`, i * 12.5]);
  const bayt = Buffer.from(await wb.xlsx.writeBuffer());

  const yuklenen = new ExcelJS.Workbook();
  await yuklenen.xlsx.load(bayt as unknown as ArrayBuffer);
  const beklenen: unknown[] = [];
  yuklenen.worksheets[0].eachRow((row) => beklenen.push(row.values));

  // Kitap küçük parçalarla verilir: exceljs'in akışlı okuyucusu tek parça gelen küçük kitapta zip girişlerinin bir kısmını
  // işlemeden bitirebiliyor (unzipper 0.10.14 ile de; zamanlamaya bağlı). Panel bu okuyucuyu kullanmaz, `load` ile okur
  const parcalar = Array.from({ length: Math.ceil(bayt.length / 64) }, (_, i) => bayt.subarray(i * 64, (i + 1) * 64));
  const okuyucu = new ExcelJS.stream.xlsx.WorkbookReader(Readable.from(parcalar), { sharedStrings: "cache", worksheets: "emit" });
  const okunan: unknown[] = [];
  let sayfa = 0;
  for await (const sayfaOkuyucu of okuyucu) {
    sayfa++;
    for await (const row of sayfaOkuyucu) okunan.push(row.values);
  }
  assert.equal(sayfa, 1);
  assert.equal(okunan.length, 41);
  assert.deepEqual(okunan, beklenen);
  // row.values 1'den başlar (0. öğe boş)
  assert.deepEqual((okunan[40] as unknown[]).slice(1), ["8690000000039", "Çay şekeri 39 (ığüşöç)", 487.5]);
});

test("archiver-utils file.expand (glob.sync) yeni glob'la eskisi gibi eşler", () => {
  const dizin = mkdtempSync(join(tmpdir(), "bagimlilik-glob-"));
  try {
    writeFileSync(join(dizin, "a.txt"), "a");
    writeFileSync(join(dizin, "b.md"), "b");
    mkdirSync(join(dizin, "alt"));
    writeFileSync(join(dizin, "alt", "c.txt"), "c");
    for (const { ad, yukle } of ARCHIVER_UTILS) {
      const { file } = yukle() as { file: { expand: (opt: object, desen: string | string[]) => string[] } };
      assert.deepEqual(file.expand({ cwd: dizin }, "**/*.txt").sort(), ["a.txt", "alt/c.txt"], ad);
      assert.deepEqual(file.expand({ cwd: dizin, filter: "isFile" }, ["*", "!*.md"]).sort(), ["a.txt"], `${ad}: dışlama ve süzgeç`);
    }
  } finally {
    rmSync(dizin, { recursive: true, force: true });
  }
});

test("glob: kök (`root`) süslü parantezli dizindeyken mutlak `ignore` deseni yine uygulanır", () => {
  const kok = mkdtempSync(join(tmpdir(), "bagimlilik-glob-suslu-"));
  try {
    // 14.0.5'te kökün yolu desene kaçışsız girip `{a,b}` açılıyordu: `/gizli.txt` hiçbir dosyaya uymuyor, dosya listede kalıyordu
    const dizin = join(kok, "kok{a,b}");
    mkdirSync(dizin);
    writeFileSync(join(dizin, "acik.txt"), "a");
    writeFileSync(join(dizin, "gizli.txt"), "g");
    for (const { ad, iste } of ARCHIVER_UTILS) {
      const glob = iste("glob") as { sync: (desen: string, opt: object) => string[] };
      assert.deepEqual(glob.sync("*.txt", { cwd: dizin, root: dizin, ignore: ["/gizli.txt"] }).sort(), ["acik.txt"], ad);
    }
  } finally {
    rmSync(kok, { recursive: true, force: true });
  }
});

test("derleme: unzipper paketlenmez (next.config serverExternalPackages)", () => {
  // 0.12'nin S3'ten okuyan işlevi kurulu olmayan `@aws-sdk/client-s3`'ü işlevin içinde `require` eder; paketlenirse
  // Turbopack onu çözemez ve `next build` "Module not found" ile düşer (Vercel'de yayın da)
  const cfg = readFileSync(join(root, "next.config.ts"), "utf8");
  const m = /serverExternalPackages:\s*\[([^\]]*)\]/.exec(cfg);
  assert.ok(m, "serverExternalPackages var");
  assert.match(m[1], /"unzipper"/, "unzipper paketlenmez");
});

/** Sıkıştırmasız elle kurulmuş zip (CRC'li: unzipper girdiyi doğrular) */
function zip(girdiler: { ad: string; veri: Buffer }[]): Buffer {
  const yereller: Buffer[] = [];
  const merkez: Buffer[] = [];
  let ofset = 0;
  for (const { ad, veri } of girdiler) {
    const adB = Buffer.from(ad);
    const crc = crc32(veri) >>> 0;
    const y = Buffer.alloc(30);
    y.writeUInt32LE(0x04034b50, 0);
    y.writeUInt16LE(20, 4);
    y.writeUInt32LE(crc, 14);
    y.writeUInt32LE(veri.length, 18);
    y.writeUInt32LE(veri.length, 22);
    y.writeUInt16LE(adB.length, 26);
    const m = Buffer.alloc(46);
    m.writeUInt32LE(0x02014b50, 0);
    m.writeUInt16LE(20, 4);
    m.writeUInt16LE(20, 6);
    m.writeUInt32LE(crc, 16);
    m.writeUInt32LE(veri.length, 20);
    m.writeUInt32LE(veri.length, 24);
    m.writeUInt16LE(adB.length, 28);
    m.writeUInt32LE(ofset, 42);
    yereller.push(y, adB, veri);
    merkez.push(m, adB);
    ofset += 30 + adB.length + veri.length;
  }
  const dizin = Buffer.concat(merkez);
  const son = Buffer.alloc(22);
  son.writeUInt32LE(0x06054b50, 0);
  son.writeUInt16LE(girdiler.length, 8);
  son.writeUInt16LE(girdiler.length, 10);
  son.writeUInt32LE(dizin.length, 12);
  son.writeUInt32LE(ofset, 16);
  return Buffer.concat([...yereller, dizin, son]);
}

test("unzipper Extract: kardeş önekli yol (../hedef-kotu/) hedef dizinin dışına yazılmaz, içerideki girdi açılır", async () => {
  const kok = mkdtempSync(join(tmpdir(), "bagimlilik-zip-"));
  try {
    const hedef = join(kok, "hedef");
    mkdirSync(hedef);
    const bayt = zip([
      { ad: "ic/y.txt", veri: Buffer.from("iceride") },
      { ad: "../hedef-kotu/x.txt", veri: Buffer.from("disarida") },
    ]);
    const unzipper = excelden("unzipper") as { Extract: (o: { path: string }) => NodeJS.WritableStream };
    await new Promise<void>((tamam, hata) => {
      Readable.from([bayt]).pipe(unzipper.Extract({ path: hedef })).on("close", () => tamam()).on("error", hata);
    });
    assert.equal(readFileSync(join(hedef, "ic", "y.txt"), "utf8"), "iceride");
    assert.equal(existsSync(join(kok, "hedef-kotu")), false, "kardeş dizin oluşmadı");
    assert.equal(existsSync(join(dirname(hedef), "hedef-kotu", "x.txt")), false, "hedef dışına dosya yazılmadı");
  } finally {
    rmSync(kok, { recursive: true, force: true });
  }
});
