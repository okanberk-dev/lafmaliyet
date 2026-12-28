// "Yapılacaklar" kartının başındaki ilerleme şeridi (src/app/panel/task-style.tsx TaskStrip): her iş bir çizgi. Çizgiler
// sığmayınca daralır; 18 işte şerit kartı, kart da telefonun sayfasını genişletiyordu (390 px ekranda 405 px sayfa).
//
// Çalıştırma: npx tsx --test tests/is-seridi.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import type { DayTask } from "../src/app/panel/bugun/logic";

import { istemciKancalari } from "./helpers/sunucu-cizimi";

istemciKancalari("/panel/bugun");

const DURUM = ["done", "todo", "warn", "later"] as const;
const isler = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ key: `is-${i}`, title: `İş ${i + 1}`, status: DURUM[i % 4], detail: "Açıklama", href: "/panel/kasa", action: "Aç" }) as unknown as DayTask);

/** 320 px telefonda başlığın yanına kalan yer: sayfa payı 2 × 16, kart payı 2 × 20, ikon 36, ara 12 */
const DAR = 320 - 32 - 40 - 36 - 12;

async function serit(n: number, dil: "tr" | "en") {
  const { TodayTasks } = await import("../src/app/panel/bugun/today-tasks");
  const html = renderToStaticMarkup(createElement(TodayTasks, { tasks: isler(n), admin: true, dil }));
  const m = /<span aria-hidden="true" class="([^"]*)">((?:<span class="[^"]*"><\/span>)+)<\/span>/.exec(html);
  assert.ok(m, `${n} iş (${dil}): şerit çizilir`);
  return { kap: m[1].split(" "), cizgiler: [...m[2].matchAll(/class="([^"]*)"/g)].map((x) => x[1].split(" ")) };
}

test("şerit: her iş bir çizgi; olağan sayıda (15'e kadar) görünüm aynı", async () => {
  for (const dil of ["tr", "en"] as const) {
    for (const n of [1, 6, 11, 15]) {
      const s = await serit(n, dil);
      assert.equal(s.cizgiler.length, n);
      assert.ok(s.kap.includes("flex") && s.kap.includes("gap-1"), s.kap.join(" "));
      for (const c of s.cizgiler) assert.ok(c.includes("h-1.5") && c.includes("w-3.5") && c.includes("rounded-full"), c.join(" "));
    }
  }
});

test("şerit 1-40 işte dar yere sığar: kap ve çizgiler daralabilir, en dar telefonda çizgi 3 px'in altına inmez", async () => {
  for (const dil of ["tr", "en"] as const) {
    for (let n = 1; n <= 40; n++) {
      const s = await serit(n, dil);
      assert.ok(s.kap.includes("min-w-0"), `${n} iş: kap içeriğinden dar olabilir`);
      assert.ok(!s.kap.some((c) => /^(shrink-0|flex-none|min-w-(?!0$).+|w-max|w-fit)$/.test(c)), s.kap.join(" "));
      for (const c of s.cizgiler) assert.ok(!c.some((x) => /^(shrink-0|flex-none|min-w-(?!0$).+)$/.test(x)), c.join(" "));
      const ara = Number(/^gap-([\d.]+)$/.exec(s.kap.find((c) => c.startsWith("gap-"))!)![1]) * 4;
      const cizgi = Math.min(14, (DAR - (n - 1) * ara) / n);
      assert.ok(cizgi >= 3, `${n} iş, ${ara} px ara: 320 px'te çizgi ${cizgi.toFixed(1)} px`);
    }
  }
});

test("Genel bakış'ın ay işleri kartı aynı şeridi kullanır; şerit başka yerde elle çizilmez", () => {
  for (const f of ["src/app/panel/bugun/today-tasks.tsx", "src/app/panel/dashboard-checklist.tsx"]) {
    const metin = readFileSync(f, "utf8");
    assert.match(metin, /<TaskStrip tasks=\{tasks\} \/>/, f);
    assert.doesNotMatch(metin, /TASK_BAR/, f);
  }
});
