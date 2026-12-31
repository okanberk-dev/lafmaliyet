// Pencere açıkken başka sayfaya geçilince (src/components/ui/gizlenen-pencere.ts): Next önceki sayfayı saklar, açık kalan
// modal pencere yeni sayfanın dokunuşlarını keserdi.
// Çalıştırma: npx tsx --test tests/gizlenen-pencere.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import type { RefObject } from "react";

import { useGizlenenPencere } from "../src/components/ui/gizlenen-pencere";

import { tsDosyalari } from "./helpers/dil-katalog";
import { sahne } from "./helpers/kanca-sahnesi";

function pencere(o: { bagli?: boolean } = {}) {
  const el = { open: true, isConnected: o.bagli ?? true, kapanma: 0, close: () => void ((el.open = false), (el.kapanma += 1)) };
  let gizlendi: RefObject<boolean> | null = null;
  const s = sahne(() => {
    gizlendi = useGizlenenPencere({ current: el as unknown as HTMLDialogElement });
    return null;
  }, {});
  return { el, s, gizlendi: () => gizlendi!.current };
}

test("sayfa gizlenince pencere tarayıcıda kapanır ve bu, kişinin kapatması sayılmaz", async () => {
  const p = pencere();
  assert.deepEqual([p.el.open, p.gizlendi()], [true, false]);
  p.s.kaldir();
  await Promise.resolve();
  assert.deepEqual([p.el.open, p.el.kapanma, p.gizlendi()], [false, 1, true]);
});

test("belgeden sökülen pencereye dokunulmaz (odağı pencerenin kendi temizliği geri verir)", async () => {
  const p = pencere({ bagli: false });
  p.s.kaldir();
  await Promise.resolve();
  assert.equal(p.el.kapanma, 0);
});

test("her yerel pencere gizlenmeyi karşılar: ortak kanca ya da kendi temizliğinde kapatma", () => {
  const acan = tsDosyalari("src").filter((f) => /\.showModal\(\)/.test(readFileSync(f, "utf8")));
  assert.ok(acan.length >= 7, "tarama boş değil");
  for (const f of acan) {
    const kaynak = readFileSync(f, "utf8");
    assert.ok(/useGizlenenPencere\(\w+\)/.test(kaynak) || /return \(\) => \{\s*(?:\/\/[^\n]*\s*)*if \(el\??\.open\) (?:\{|el\.close)/.test(kaynak), `${f}: pencere açıkken sayfa değişirse yeni sayfa tıklanamaz kalır`);
    // Kapanma olayını dinleyen pencere, gizlenmenin olayını kişinin kapatması saymaz
    if (/<dialog[\s\S]*?onClose=/.test(kaynak) && /useGizlenenPencere/.test(kaynak)) assert.match(kaynak, /gizlendi\.current/, f);
  }
});
