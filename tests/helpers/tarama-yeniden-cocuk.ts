// Tarama birleştirme testinin tanısı: düşen birleştirmeyi aynı piksellerle TAZE bir süreçte yeniden oynatır (yalnız
// düşüşte, tests/tarama-birlestirme.test.ts çağırır). Taze süreçte birleştirme o sürecin ilk birleştirmesidir: düşen
// çağrının koşuluna (soğuk derleyici) en yakın olanı. Bayraksız ve --jitless (yorumlayıcı) koşulur; ikisi ayrışırsa sonuç
// derleme kademesine bağlıdır, ikisi de birleşirse düşüş o sürecin anına özgüdür.
//
// Girdi: klasör (meta.json + parça başına ham RGBA). Çıktı: tek satır JSON.

import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { RgbaImage } from "../../src/lib/scan/image";
import { stitchParts } from "../../src/lib/scan/stitch";

type Meta = { parts: { width: number; height: number; file: string }[]; opts: { maxEdge?: number } };

const dir = process.argv[2];
const meta = JSON.parse(readFileSync(join(dir, "meta.json"), "utf8")) as Meta;
const parts: RgbaImage[] = meta.parts.map((p) => ({ width: p.width, height: p.height, data: new Uint8ClampedArray(readFileSync(join(dir, p.file))) }));
const sonuc = (i: number) => {
  const t0 = performance.now();
  const r = stitchParts(parts, meta.opts);
  const ms = Math.round(performance.now() - t0);
  return r ? { deneme: i, ms, sira: r.order, guven: r.matches.map((m) => m.confidence) } : { deneme: i, ms, sonuc: null };
};
console.log(JSON.stringify([sonuc(1), sonuc(2)]));
