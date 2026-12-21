// Belge tarayıcı: uzun fiş birleştirme, gerçek yazılı sentetik Z raporuyla (Inter yazı tipi). Rapor parçalara bölünür,
// her parça başka ışıkta, gölgeyle, bulanıklıkla, gürültüyle, ölçek ve yatay kayma farkıyla "taranır"; birleşen görüntü
// raporun kendisine benzemeli, dikiş satır arasından geçmeli. Aynı şablonlu başka rapor, başka fiş, örtüşmeyen ya da
// yazısız örtüşen parçalar, tekrarlayan satırlar birleşmez (null: ayrı fotoğraf olarak yüklenir).
// src/lib/scan/stitch.ts; docs/FOTOGRAF.md › Belge tarama (kalite, yön, birleştirme).
// Çalıştırma: npx tsx --test tests/tarama-birlestirme.test.ts

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { cpus, loadavg, tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { createEngine } from "../src/components/panel/scan/engine";
import { scanDocument } from "../src/lib/scan";
import { resizeRgba, toGray, type RgbaImage } from "../src/lib/scan/image";
import { inkMap } from "../src/lib/scan/metin";
import { findOverlap, probeOverlap, stitchParts, STITCH_MIN_CONFIDENCE, type StitchOptions, type StitchResult } from "../src/lib/scan/stitch";
import { MAX_PHOTO_EDGE } from "../src/lib/photo-rules";
import { dikdortgen, dilim, dondur, fisSatirlari, kagitRgba, sahne, yaziCiz, zSatirlari, type Kagit, type SahneAyari } from "./helpers/tarama-yazi";

const Z = yaziCiz(zSatirlari(2, 20), { width: 576, size: 22 });
/** Aynı şablon, başka tutarlar (başka günün Z'si) */
const Z_BASKA = yaziCiz(zSatirlari(3, 20), { width: 576, size: 22 });

/** Kâğıdı yatayda kaydırır (parça kadrajda biraz sağda / solda çekilmiş) */
function kaydir(k: Kagit, dx: number): Kagit {
  const ink = new Float32Array(k.width * k.height);
  for (let y = 0; y < k.height; y++) {
    for (let x = 0; x < k.width; x++) {
      const sx = x - dx;
      if (sx >= 0 && sx < k.width) ink[y * k.width + x] = k.ink[y * k.width + sx];
    }
  }
  return { width: k.width, height: k.height, ink };
}

/** Parçanın taranmış hâli: ışık / bulanıklık ayarı, yatay kayma, sonra (taramanın çıktı ölçüsü) ölçek */
function parca(k: Kagit, y0: number, y1: number, o: Omit<SahneAyari, "width" | "height" | "corners"> = {}, sx = 1, sy = 1, dx = 0): RgbaImage {
  const img = kagitRgba(kaydir(dilim(k, y0, y1), dx), o);
  return sx === 1 && sy === 1 ? img : resizeRgba(img, Math.round(img.width * sx), Math.round(img.height * sy));
}

/**
 * İki görüntünün koyuluk ilintisi (kâğıdın yerel parlaklığına oranla: gölge ve ışık rengi karışmaz; aynı genişlikte).
 * `y0`, `y1` verilirse yalnız o satırlarda ve ikincisi ±3 satır kaydırılarak en iyisi (yerel denetim).
 */
function ilinti(a: RgbaImage, b: RgbaImage, y0?: number, y1?: number): number {
  const ga = inkMap(toGray(a)).dark;
  const gb = inkMap(toGray(b)).dark;
  const W = a.width;
  const one = (r0: number, r1: number, d: number) => {
    let n = 0;
    let sa = 0;
    let sb = 0;
    let sab = 0;
    let saa = 0;
    let sbb = 0;
    for (let y = r0; y < r1; y++) {
      if (y + d < 0 || y + d >= b.height || y >= a.height) continue;
      for (let x = 0; x < W; x++) {
        const va = ga[y * W + x];
        const vb = gb[(y + d) * W + x];
        n++;
        sa += va;
        sb += vb;
        sab += va * vb;
        saa += va * va;
        sbb += vb * vb;
      }
    }
    return (sab - (sa * sb) / n) / Math.sqrt((saa - (sa * sa) / n) * (sbb - (sb * sb) / n));
  };
  if (y0 === undefined || y1 === undefined) return one(0, Math.min(a.height, b.height), 0);
  let best = -1;
  for (let d = -3; d <= 3; d++) best = Math.max(best, one(Math.max(0, y0), Math.min(a.height, y1), d));
  return best;
}

/** Satırın koyuluğu (0–1; kâğıt ~0) */
function satirKoyulugu(img: RgbaImage, y: number): number {
  let s = 0;
  for (let x = 0; x < img.width; x++) {
    const p = (y * img.width + x) * 4;
    s += 1 - (0.299 * img.data[p] + 0.587 * img.data[p + 1] + 0.114 * img.data[p + 2]) / 240;
  }
  return Math.max(0, s / img.width);
}

const GERCEK = kagitRgba(Z, { blur: 0.7 });

// ---------------------------------------------------------------- tanı (yalnız düşüşte yazılır)
// CI'da ara sıra (400 koşuda 2) "üç parça" testinde stitchParts null döndü. 17 Aralık'taki düşüşte piksel özetleri
// aynıydı ve aynı girdiyle ikinci birleştirme başarılıydı: aynı süreçte aynı girdiye iki ayrı yanıt. Yerelde testin ilk iki
// adımını taze süreçte tekrarlayan betikle, yüklü 4 çekirdekte Node 24 ile ~1000 koşuda bir kez üretildi (iki parça
// birleşti, üç parça null): test sırasına ya da önceki testin bıraktığı duruma bağlı değil, sürecin o anına bağlı.
// Algoritmada rastgelelik, saat ya da modül düzeyinde durum yok (stitch.ts'in kullandığı modüllerde; detect.ts'in ortak
// tamponlarını birleştirme çağırmaz); Node 22 ve 24'te yorumlayıcı (--jitless), yalnız Sparkplug, hep TurboFan ve zorlanmış
// Maglev/OSR ile çıktı bit bit aynı (20 Ara 2026). Sürenin uzaması (8,7 sn) tanının kendi işidir (altı yoklama ve ikinci
// birleştirme ~3 kat), yük göstermez. Bir sonraki düşüşte nedeni günlükten okumak için: ortam (V8, işlemci, yük), düşen
// çağrının süresi, parçaların boyu ve piksel özeti (yeniden üretilen parçalarla karşılaştırmalı), her parça çiftinin
// örtüşme yoklaması (sayısal olmayan alanlar ayrıca), aynı girdiyle ikinci bir birleştirme ve aynı piksellerle taze
// süreçte (bayraksız ve --jitless) yeniden oynatma.

/** Baytların FNV-1a özeti (aynı girdinin aynı piksellerle üretildiğini görmek için) */
function ozet(data: ArrayLike<number>): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < data.length; i++) {
    h ^= data[i] & 0xff;
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

/** Float32Array'in bayt özeti (kâğıdın mürekkep haritası) */
function ozetF32(a: Float32Array): string {
  return ozet(new Uint8Array(a.buffer, a.byteOffset, a.byteLength));
}

/** Sonlu olmayan (NaN, ±Infinity) sayısal alanların adları */
function sonsuzAlanlar(o: object | null): string[] {
  if (!o) return [];
  return Object.entries(o)
    .filter(([, v]) => typeof v === "number" && !Number.isFinite(v))
    .map(([k, v]) => `${k}=${v}`);
}

/** Aynı pikselleri taze süreçte birleştirir (tests/helpers/tarama-yeniden-cocuk.ts); bayrak yoksa bayraksız */
function tazeSurecte(parts: readonly RgbaImage[], opts: StitchOptions, bayraklar: string[]): string {
  const dir = mkdtempSync(join(tmpdir(), "tarama-tani-"));
  try {
    const meta = {
      parts: parts.map((p, i) => {
        writeFileSync(join(dir, `parca-${i}.rgba`), p.data);
        return { width: p.width, height: p.height, file: `parca-${i}.rgba` };
      }),
      opts: { maxEdge: opts.maxEdge },
    };
    writeFileSync(join(dir, "meta.json"), JSON.stringify(meta));
    const cocuk = join(import.meta.dirname, "helpers", "tarama-yeniden-cocuk.ts");
    const r = spawnSync(process.execPath, [...bayraklar, "--import", "tsx", cocuk, dir], { encoding: "utf8", timeout: 180_000 });
    if (r.error) return `çalışmadı: ${r.error.message}`;
    return r.status === 0 ? r.stdout.trim() : `çıkış ${r.status ?? r.signal}: ${(r.stderr || r.stdout).trim().slice(-400)}`;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function birlesmeTanisi(baslik: string, parts: readonly RgbaImage[], r: StitchResult | null, ms: number, opts: StitchOptions, yeniden?: () => RgbaImage[]): string {
  const c = cpus();
  const satirlar: string[] = [
    baslik,
    `ortam: node ${process.version} (V8 ${process.versions.v8}) ${process.platform}/${process.arch}; bayraklar [${process.execArgv.join(" ")}]`,
    `işlemci: ${c.length} × ${c[0]?.model ?? "?"}; yük ${loadavg()
      .map((v) => v.toFixed(2))
      .join(" ")}; bellek ${Math.round(process.memoryUsage().rss / 2 ** 20)} MB`,
    `düşen birleştirme ${ms} ms sürdü`,
  ];
  satirlar.push(`kâğıt Z: ${Z.width}×${Z.height} mürekkep özeti ${ozetF32(Z.ink)}; yeniden çizilen ${ozetF32(yaziCiz(zSatirlari(2, 20), { width: 576, size: 22 }).ink)}`);
  const tekrar = yeniden?.();
  parts.forEach((p, i) => {
    const t = tekrar?.[i];
    const yeni = t ? `; yeniden üretilen ${t.width}×${t.height} ${ozet(t.data)}` : "";
    satirlar.push(`parça ${i}: ${p.width}×${p.height} özet ${ozet(p.data)}${yeni}`);
  });
  satirlar.push(`sonuç: ${r ? `sıra [${r.order.join(",")}], güven ${r.confidence}, eşleşme ${r.matches.length}, dikiş [${r.seams.join(",")}], ${r.image.width}×${r.image.height}` : "null"}`);
  for (let i = 0; i < parts.length; i++) {
    for (let j = 0; j < parts.length; j++) {
      if (i === j) continue;
      let satir: string;
      try {
        const pr = probeOverlap(parts[i], parts[j]);
        const b = pr.best;
        const nan = sonsuzAlanlar(b);
        satir = b
          ? `güven ${b.confidence} (eşik ${STITCH_MIN_CONFIDENCE}) skor ${b.score} şerit ${b.bandScore} fark ${b.margin} satır ${b.lines} ` +
            `blok ${b.blocks}/kötü ${b.badBlocks}/alt ${b.blockLow} kayma y ${b.offsetY} x ${b.offsetX} ölçek ${b.scaleX}×${b.scaleY} ` +
            `örtüşme ${b.overlap} dikiş ${b.seam}; sonlu değil: ${nan.length ? nan.join(" ") : "yok"}`
          : "aday yok";
        satir += `; nedenler: ${pr.reasons.length ? pr.reasons.join(",") : "-"}`;
      } catch (e) {
        satir = `yoklama hata verdi: ${e instanceof Error ? e.stack : String(e)}`;
      }
      satirlar.push(`yoklama ${i}→${j}: ${satir}`);
    }
  }
  try {
    const t0 = performance.now();
    const r2 = stitchParts(parts, opts);
    const ms2 = Math.round(performance.now() - t0);
    satirlar.push(`aynı girdiyle ikinci birleştirme (${ms2} ms): ${r2 ? `sıra [${r2.order.join(",")}], güven ${r2.confidence}` : "null"}`);
  } catch (e) {
    satirlar.push(`ikinci birleştirme hata verdi: ${e instanceof Error ? e.message : String(e)}`);
  }
  satirlar.push(`taze süreçte (bayraksız): ${tazeSurecte(parts, opts, [])}`);
  satirlar.push(`taze süreçte (--jitless): ${tazeSurecte(parts, opts, ["--jitless"])}`);
  return satirlar.join("\n");
}

/** Birleştirir; birleşmeli (ve sıra verilirse o sırada): tutmazsa tanıyla düşer; geçen koşuda tanı hesaplanmaz */
function birlesmeli(parts: readonly RgbaImage[], sira?: number[], yeniden?: () => RgbaImage[], opts: StitchOptions = {}): StitchResult {
  const t0 = performance.now();
  const r = stitchParts(parts, opts);
  const ms = Math.round(performance.now() - t0);
  if (!r) assert.fail(birlesmeTanisi("birleşmeli", parts, r, ms, opts, yeniden));
  if (sira && (r.order.length !== sira.length || r.order.some((v, i) => v !== sira[i]))) {
    assert.fail(birlesmeTanisi(`sıra [${r.order.join(",")}], beklenen [${sira.join(",")}]`, parts, r, ms, opts, yeniden));
  }
  return r;
}

test("iki parça: gölge, ışık, kayma ve ölçek farkıyla birleşir; dikiş satır arasından geçer", () => {
  const uret = () => [
    parca(Z, 0, 1150, { noise: 3, blur: 0.7, shadow: 0.25, seed: 1 }),
    // alt parça: sarı ve loş ışık, daha bulanık, 14 px sağda, %7 dar ve %5 kısa (başka uzaklıktan çekilmiş)
    parca(Z, 850, Z.height, { noise: 4, blur: 1, warm: 0.1, light: 0.88, seed: 2 }, 0.93, 0.95, 14),
  ];
  const [ust, alt] = uret();
  const r = birlesmeli([ust, alt], [0, 1], uret);
  const m = r.matches[0];
  assert.ok(Math.abs(m.offsetY - 850) <= 1.5, `dikey yer ${m.offsetY}`);
  assert.ok(Math.abs(m.scaleY - 1 / 0.95) <= 0.006, `dikey ölçek ${m.scaleY}`);
  assert.ok(Math.abs(m.scaleX - 1 / 0.93) <= 0.008, `yatay ölçek ${m.scaleX}`);
  // alt parçanın ortadaki sütunu üst parçada aynı yere düşer (±1,5 px)
  const xMid = (288 + 14) * 0.93;
  assert.ok(Math.abs(m.offsetX + m.scaleX * xMid - 288) <= 1.5, `yatay yer ${m.offsetX + m.scaleX * xMid}`);
  assert.ok(m.confidence >= 0.8, `güven ${m.confidence}`);
  assert.ok(m.overlap >= 295 && m.overlap <= 305, `örtüşme ${m.overlap}`);
  assert.equal(r.image.width, 576);
  assert.ok(Math.abs(r.image.height - Z.height) <= 3, `boy ${r.image.height} / ${Z.height}`);
  assert.equal(r.scale, 1);
  // birleşen görüntü raporun kendisine benzer; dikiş yazısız satırdan geçer
  const c = ilinti(r.image, GERCEK);
  assert.ok(c >= 0.9, `rapora benzerlik ${c.toFixed(3)}`);
  const seam = r.seams[0];
  assert.ok(seam > 850 && seam < 1150, `dikiş örtüşmede: ${seam}`);
  assert.ok(satirKoyulugu(GERCEK, seam) < 0.01, `dikiş satırı yazısız: ${satirKoyulugu(GERCEK, seam).toFixed(3)}`);
  assert.ok(r.timing >= 0);
});

test("üç parça karışık sırayla verilse de doğru sırada birleşir; kısa örtüşme de olur", () => {
  const uret = () => [
    parca(Z, 0, 760, { noise: 3, blur: 0.8, seed: 3 }),
    parca(Z, 640, 1380, { noise: 3, blur: 0.6, shadow: 0.3, seed: 4 }, 1.04, 1.06, -10),
    parca(Z, 1270, Z.height, { noise: 5, blur: 1.1, light: 0.8, seed: 5 }, 0.97, 0.97, 6),
  ];
  const [p0, p1, p2] = uret();
  const r = birlesmeli([p1, p0, p2], [1, 0, 2], () => {
    const [q0, q1, q2] = uret();
    return [q1, q0, q2];
  });
  assert.equal(r.matches.length, 2);
  assert.equal(r.seams.length, 2);
  // kısa örtüşmede (4 satır) dikey ölçek ~%1 kesinlikte bulunur: boy %1,5 içinde
  assert.ok(Math.abs(r.image.height - Z.height) <= 0.015 * Z.height, `boy ${r.image.height} / ${Z.height}`);
  // dikişlerin çevresi raporla örtüşür (alt parçanın ölçeği ~%1 şaşabildiği için bütün görüntü değil)
  for (const s of r.seams) {
    assert.ok(satirKoyulugu(GERCEK, s) < 0.01, `dikiş ${s} yazısız`);
    const c = ilinti(r.image, GERCEK, s - 80, s + 80);
    assert.ok(c >= 0.85, `dikiş ${s} çevresinde rapora benzerlik ${c.toFixed(3)}`);
  }
  // sıra denemesi kapalıysa verilen sıra tutmaz
  assert.equal(stitchParts([p1, p0, p2], { anyOrder: false }), null);
});

test("birleşmemesi gerekenler: başka günün Z'si, başka fiş, örtüşmeyen ve yazısız örtüşen parçalar", () => {
  const ust = parca(Z, 0, 1150, { noise: 3, blur: 0.7, seed: 6 });
  // aynı şablon (etiketler aynı), başka tutarlar; tam da örtüşmesi beklenen yerden kesilmiş
  for (const y0 of [850, 700]) {
    const baska = parca(Z_BASKA, y0, Z_BASKA.height, { noise: 3, blur: 0.8, seed: 7 });
    const p = probeOverlap(ust, baska);
    assert.ok(p.best && p.best.confidence < STITCH_MIN_CONFIDENCE, `başka Z (${y0}): ${JSON.stringify(p)}`);
    assert.ok(p.reasons.includes("ayrintida-tutmuyor"), p.reasons.join(","));
    assert.equal(stitchParts([ust, baska]), null);
  }
  // market fişi
  const fis = kagitRgba(yaziCiz(fisSatirlari(4, 20), { width: 576, size: 22 }), { noise: 3, blur: 0.7, seed: 8 });
  assert.equal(stitchParts([ust, fis]), null);
  // arada boşluk: alt parça üst parçanın bittiği yerden 80 px sonra başlıyor
  const kopuk = parca(Z, 1230, Z.height, { noise: 3, blur: 0.8, seed: 9 });
  assert.equal(findOverlap(ust, kopuk), null);
  assert.equal(stitchParts([ust, kopuk]), null);
  // örtüşen bölge yazısız (raporun sonundaki boş kâğıt): emin olunamaz
  const bos: Kagit = { width: 576, height: Z.height + 400, ink: new Float32Array(576 * (Z.height + 400)) };
  bos.ink.set(Z.ink);
  const a = parca(bos, 900, Z.height + 250, { noise: 3, blur: 0.7, seed: 10 });
  const b = parca(bos, Z.height + 30, Z.height + 400, { noise: 3, blur: 0.7, seed: 11 });
  assert.equal(stitchParts([a, b]), null);
});

test("tekrarlayan satırlar: örtüşme birden çok yerde tutuyorsa emin olunmaz", () => {
  const satir = { text: "KISIM 01  %10|*1.250,00" };
  const tekrar = yaziCiz([{ text: "Z RAPORU", align: "orta" as const }, ...Array.from({ length: 40 }, () => satir)], { width: 576, size: 22 });
  const ust = parca(tekrar, 0, 800, { noise: 3, blur: 0.7, seed: 12 });
  const alt = parca(tekrar, 560, tekrar.height, { noise: 3, blur: 0.9, seed: 13 });
  const p = probeOverlap(ust, alt);
  assert.ok(!p.best || p.best.confidence < STITCH_MIN_CONFIDENCE, JSON.stringify(p));
  assert.equal(stitchParts([ust, alt]), null);
});

test("uzun kenar sınırı: aşan birleşme küçültülür (varsayılan MAX_PHOTO_EDGE)", () => {
  assert.equal(MAX_PHOTO_EDGE, 4096);
  const uret = () => [parca(Z, 0, 1150, { noise: 3, blur: 0.7, seed: 14 }), parca(Z, 850, Z.height, { noise: 3, blur: 0.8, seed: 15 })];
  const [ust, alt] = uret();
  const r = birlesmeli([ust, alt], undefined, uret, { maxEdge: 1500 });
  assert.ok(Math.max(r.image.width, r.image.height) <= 1500, `${r.image.width}×${r.image.height}`);
  assert.ok(Math.abs(r.scale - 1500 / Z.height) < 0.01, `ölçek ${r.scale}`);
  assert.ok(Math.abs(r.seams[0] - r.matches[0].seam * r.scale) <= 2, "dikiş küçültülmüş ölçüde");
  // tek parça ya da çok küçük parça: birleştirilecek bir şey yok
  assert.equal(stitchParts([ust]), null);
  assert.equal(stitchParts([ust, { width: 40, height: 40, data: new Uint8ClampedArray(40 * 40 * 4) }]), null);
});

test("fotoğraftan: kadraja sığmayan Z iki fotoğrafta çekilir, taranır, birleşir (ters sırayla da)", () => {
  // kâğıt 0,9 ölçekte; ilk fotoğrafta altı, ikincisinde üstü kadraj dışında; ayrı ışık, eğiklik ve kayma
  const k = 0.9;
  const pw = Z.width * k;
  const ph = Z.height * k;
  const ust = sahne(Z, { width: 820, height: 1150, corners: dondur(dikdortgen((820 - pw) / 2, 60, pw, ph), 1.5), noise: 3, blur: 0.8, shadow: 0.2, seed: 21 });
  const alt = sahne(Z, { width: 820, height: 1150, corners: dondur(dikdortgen((820 - pw) / 2 + 12, -760, pw, ph), -1), noise: 3.5, blur: 1, warm: 0.1, light: 0.9, seed: 22 });
  const s1 = scanDocument(ust).image;
  const s2 = scanDocument(alt).image;
  const r = birlesmeli([s2, s1], [1, 0], () => [scanDocument(alt).image, scanDocument(ust).image]);
  assert.ok(Math.abs(r.image.height - ph) <= 0.01 * ph, `boy ${r.image.height} / ${ph.toFixed(0)}`);
  assert.ok(r.confidence >= 0.8, `güven ${r.confidence}`);
});

test("tarama ekranının motoru: 'Devamını çek' parçaları saklar, 'Kullan' birleştirir; tutmazsa parçalar ayrı döner", () => {
  // src/components/panel/scan/engine.ts (Worker'da çalışan kod): parça açılıp saklanır, yeni fotoğraf yüklenir
  const k = 0.9;
  const pw = Z.width * k;
  const ph = Z.height * k;
  const ust = sahne(Z, { width: 820, height: 1150, corners: dondur(dikdortgen((820 - pw) / 2, 60, pw, ph), 1.5), noise: 3, blur: 0.8, shadow: 0.2, seed: 21 });
  const alt = sahne(Z, { width: 820, height: 1150, corners: dondur(dikdortgen((820 - pw) / 2 + 12, -760, pw, ph), -1), noise: 3.5, blur: 1, warm: 0.1, light: 0.9, seed: 22 });
  const run = createEngine();
  const parcaEkle = (img: RgbaImage) => {
    run({ type: "load", image: img });
    const d = run({ type: "detect" });
    assert.ok(d.type === "detected" && d.detection.corners, "kâğıt bulunmalı");
    const r = run({ type: "part-add", corners: d.detection.corners, rotate: 0 });
    assert.equal(r.type, "parts");
  };
  parcaEkle(ust);
  parcaEkle(alt);
  const st = run({ type: "stitch", mode: "belge" });
  assert.ok(st.type === "stitched" && st.image, "birleşmeli");
  assert.equal(st.parts.length, 0);
  const oran = st.image.height / st.image.width;
  assert.ok(Math.abs(oran - ph / pw) <= 0.02 * (ph / pw), `oran ${oran.toFixed(2)} / ${(ph / pw).toFixed(2)}`);
  assert.equal(st.seams.length, 1);
  assert.equal(st.count, 2);

  // "Kullan": ekrandaki son parça saklanmadan katılır; iki kez basılsa da (ilki çöktüyse) parça iki kez girmez
  run({ type: "parts-reset" });
  parcaEkle(ust);
  run({ type: "load", image: alt });
  const dAlt = run({ type: "detect" });
  assert.ok(dAlt.type === "detected" && dAlt.detection.corners);
  const last = { corners: dAlt.detection.corners, rotate: 0 as const };
  for (let i = 0; i < 2; i++) {
    const s = run({ type: "stitch", mode: "belge", last });
    assert.ok(s.type === "stitched" && s.image && s.count === 2, `${i + 1}. basış: iki parça birleşmeli`);
  }

  // başka günün Z'si: birleşmez, iki parça ayrı (görünüm uygulanmış) döner; sıfırlayınca parça kalmaz
  run({ type: "parts-reset" });
  const baska = sahne(Z_BASKA, { width: 820, height: 1150, corners: dondur(dikdortgen((820 - pw) / 2 + 12, -760, pw, ph), -1), noise: 3, seed: 23 });
  parcaEkle(ust);
  parcaEkle(baska);
  const st2 = run({ type: "stitch", mode: "gri" });
  assert.ok(st2.type === "stitched" && st2.image === null && st2.parts.length === 2, "ayrı dönmeli");
  run({ type: "parts-reset" });
  const st3 = run({ type: "stitch", mode: "gri" });
  assert.ok(st3.type === "stitched" && st3.image === null && st3.parts.length === 0);
});
