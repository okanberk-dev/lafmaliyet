// Pencere açıkken başka sayfaya geçilince (src/components/ui/gizlenen-pencere.ts): Next önceki sayfayı saklar, açık kalan
// modal pencere yeni sayfanın dokunuşlarını keserdi.
// Çalıştırma: npx tsx --test tests/gizlenen-pencere.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import type { RefObject } from "react";

import { pencereAcildi, useGizlenenPencere } from "../src/components/ui/gizlenen-pencere";

import { tsDosyalari } from "./helpers/dil-katalog";
import { sahne } from "./helpers/kanca-sahnesi";

function pencere(o: { bagli?: boolean; acilis?: string[]; ad?: string } = {}) {
  const el = {
    open: true,
    isConnected: o.bagli ?? true,
    kapanma: 0,
    close: () => void ((el.open = false), (el.kapanma += 1)),
    showModal: () => void ((el.open = true), o.acilis?.push(o.ad ?? "")),
  };
  let gizlendi: RefObject<boolean> | null = null;
  const dugum = el as unknown as HTMLDialogElement;
  const ref = { current: dugum };
  const s = sahne(({ acik }: { acik: boolean }) => {
    gizlendi = useGizlenenPencere(ref, acik);
    return null;
  }, { acik: true });
  pencereAcildi(dugum);
  return { el, s, gizlendi: () => gizlendi!.current };
}
const siradakiAdim = () => new Promise((r) => setTimeout(r, 5));

test("sayfa gizlenince pencere tarayıcıda kapanır, dönünce geri açılır; ikisi de kişinin kapatması sayılmaz", async () => {
  const p = pencere();
  assert.deepEqual([p.el.open, p.gizlendi()], [true, false]);
  p.s.gizle();
  await siradakiAdim();
  assert.deepEqual([p.el.open, p.el.kapanma, p.gizlendi()], [false, 1, true]);
  p.s.geriDon();
  assert.equal(p.gizlendi(), true, "geri açılana kadar pencerenin kendi açılış etkisi araya girmez");
  await siradakiAdim();
  assert.deepEqual([p.el.open, p.gizlendi()], [true, false]);
});

test("iç içe pencereler ilk açılış sırasıyla döner: React içtekini önce çalıştırsa da onay ana pencerenin arkasında kalmaz", async () => {
  const acilis: string[] = [];
  const dis = pencere({ acilis, ad: "pencere" });
  const ic = pencere({ acilis, ad: "onay" });
  for (const p of [ic, dis]) p.s.gizle();
  await siradakiAdim();
  for (const p of [ic, dis]) p.s.geriDon();
  await siradakiAdim();
  assert.deepEqual(acilis, ["pencere", "onay"]);
});

test("gizliyken sayfa pencereyi kapattıysa dönünce açılmaz; açılmayı beklerken yeniden gizlenirse sonraki dönüş açar", async () => {
  const p = pencere();
  p.s.gizle();
  await siradakiAdim();
  p.s.ciz({ acik: false });
  await siradakiAdim();
  assert.deepEqual([p.el.open, p.gizlendi()], [false, false]);

  const r = pencere();
  r.s.gizle();
  await siradakiAdim();
  r.s.geriDon();
  r.s.gizle();
  await siradakiAdim();
  assert.deepEqual([r.el.open, r.gizlendi()], [false, true], "gizli sayfanın penceresi açılıp yeni sayfayı örtmez");
  r.s.geriDon();
  await siradakiAdim();
  assert.equal(r.el.open, true);
});

test("geliştirmedeki çift çalıştırma pencereyi kapatmaz", async () => {
  const p = pencere();
  p.s.geriDon();
  await siradakiAdim();
  assert.deepEqual([p.el.open, p.el.kapanma, p.gizlendi()], [true, 0, false]);
});

test("belgeden sökülen pencereye dokunulmaz (odağı pencerenin kendi temizliği geri verir)", async () => {
  const p = pencere({ bagli: false });
  p.s.kaldir();
  await Promise.resolve();
  assert.equal(p.el.kapanma, 0);
});

/** Yorum satırları atılmış kaynak */
const yorumsuz = (kaynak: string) => kaynak.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");

test("her yerel pencere gizlenmeyi karşılar: ortak kanca ya da kendi temizliğinde kapatma", () => {
  const acan = tsDosyalari("src").filter((f) => /\.showModal\(\)/.test(readFileSync(f, "utf8")));
  assert.ok(acan.length >= 7, "tarama boş değil");
  for (const f of acan) {
    const kaynak = readFileSync(f, "utf8");
    assert.ok(/useGizlenenPencere\(\w+/.test(kaynak) || /return \(\) => \{\s*if \(el\??\.open\) (?:\{|el\.close)/.test(yorumsuz(kaynak)), `${f}: pencere açıkken sayfa değişirse yeni sayfa tıklanamaz kalır`);
    // Kapanma olayını dinleyen pencere, gizlenmenin olayını kişinin kapatması saymaz
    if (/<dialog[\s\S]*?onClose=/.test(kaynak) && /useGizlenenPencere/.test(kaynak)) assert.match(kaynak, /gizlendi\.current/, f);
    // Kendi açılışı kancanınkinin önüne geçmez ve sırasını yazar (iç içe pencereler)
    if (/useGizlenenPencere\(/.test(kaynak) && !f.endsWith("gizlenen-pencere.ts")) {
      assert.match(kaynak, /!gizlendi\.current\) \{|\|\| gizlendi\.current\) return/, `${f}: açılış etkisi`);
      assert.match(kaynak, /\.showModal\(\);\s*pencereAcildi\(/, `${f}: açılış sırası`);
    }
  }
});
