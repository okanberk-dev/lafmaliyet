// Panel asistanındaki "Panel asistanı / Sesli asistan" sekmeleri kitin Segmented görünümündedir (gri ray, seçili sekme
// beyaz hap); rolü sekme kalır (tablist / tab / aria-selected / tabpanel), Segmented'in radiogroup rolü alınmaz.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { turkceKaynak } from "./helpers/turkce-kaynak";

const pano = turkceKaynak("src/components/panel/assistant/panel-assistant.tsx");
const seg = readFileSync("src/components/ui/segmented.tsx", "utf8");

/** Sekme şeridinin JSX'i: `{sesli ? (` ile sekme panosu arasındaki parça */
function serit(): string {
  const bas = pano.indexOf("{sesli ? (");
  const son = pano.indexOf("{sesli && sesliYuklendi ? (");
  assert.ok(bas >= 0 && son > bas, "sekme şeridi bulunamadı");
  return pano.slice(bas, son);
}

test("sekmeler kitin Segmented rayını, seçeneğini ve kayan beyaz zeminini kullanır", () => {
  const s = serit();
  assert.match(pano, /import \{ SegmentedHighlight, segmentedItem, segmentedTrack \} from "@\/components\/ui\/segmented";/);
  assert.match(s, /<div role="tablist" aria-label="Asistan" className=\{cn\(segmentedTrack,/);
  assert.match(s, /className=\{cn\(segmentedItem,[^\n]*sekme === t \? "text-ink" : "text-ink-mute hover:text-ink"\)\}/);
  assert.match(s, /\{sekme === t \? <SegmentedHighlight id=\{`\$\{titleId\}-sekme`\} \/> : null\}/);
  // Eski ters görünüm (ray yok, seçili sekme gri hap) kalmadı
  assert.doesNotMatch(s, /bg-panel(?!-deep)/);
  // Koyu temada masaüstü penceresi (bg-surface) rayla aynı renk: ray orada bir ton açık (panel-deep), telefonda kitinki
  assert.match(pano, /"no-print fixed z-\[60\] flex flex-col overflow-hidden bg-surface /);
  assert.match(s, /className=\{cn\(segmentedTrack, "[^"]* lg:dark:bg-panel-deep"\)\}/);
  assert.doesNotMatch(s, /(?<!lg:)dark:bg-panel-deep/);
});

test("sekmelerin erişilebilirlik rolü korunur; radiogroup / radio / aria-checked kullanılmaz", () => {
  const s = serit();
  for (const p of [/role="tab"/, /aria-selected=\{sekme === t\}/, /aria-controls=\{`\$\{titleId\}-\$\{t\}-pano`\}/, /tabIndex=\{sekme === t \? 0 : -1\}/, /onKeyDown=\{onSekmeKey\}/, /data-asistan-sekme=\{t\}/]) {
    assert.match(s, p);
  }
  assert.doesNotMatch(s, /radiogroup|role="radio"|aria-checked/);
  assert.match(pano, /role="tabpanel" id=\{`\$\{titleId\}-sesli-pano`\} aria-labelledby=\{`\$\{titleId\}-sesli`\}/);
  assert.match(pano, /role: "tabpanel", id: `\$\{titleId\}-claude-pano`, "aria-labelledby": `\$\{titleId\}-claude`/);
});

test("telefonda sekme 44 px yüksek, 15 px yazı; koyu temada seçili sekmenin yazısı beyaz hap üstünde koyu", () => {
  const s = serit();
  assert.match(s, /max-lg:h-11 max-lg:px-4 max-lg:text-\[15px\]/);
  const item = /const item =\s*"([^"]+)"/.exec(seg)?.[1] ?? "";
  assert.match(item, /pointer-coarse:h-11/);
  // aria-checked (radio) ve aria-current (bağlantı) gibi aria-selected (sekme) de koyu yazıya geçer
  for (const c of ["dark:aria-checked:text-on-solid", "dark:aria-[current=page]:text-on-solid", "dark:aria-selected:text-on-solid"]) {
    assert.ok(item.split(" ").includes(c), c);
  }
  assert.match(seg, /export const segmentedTrack = track;/);
  assert.match(seg, /export const segmentedItem = item;/);
  assert.match(seg, /export function SegmentedHighlight\(/);
});

test("Segmented ve SegmentedLinks aynı vurguyu kullanmaya devam eder (görünüm değişmedi)", () => {
  assert.equal(seg.match(/<SegmentedHighlight id=\{`\$\{id\}-hl`\} \/>/g)?.length, 2);
  assert.match(seg, /role="radiogroup"/);
  assert.match(seg, /role="radio"\s+aria-checked=\{on\}/);
});
