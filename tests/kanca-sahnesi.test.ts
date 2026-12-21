// Kanca sahnesinin kendisi (tests/helpers/kanca-sahnesi.ts): durum değişince yeniden çizim, etkilerin bağımlılığa göre
// çalışıp temizlenmesi, geçişin bitmesini bekleme ve geçişteki güncellemenin ertelenmesi, portal ve sahte tarayıcı nesneleri. Kaynak metnine bakan testlerin
// yerine geçen davranış testleri buna dayanır (P4).
// Çalıştırma: npx tsx --test tests/kanca-sahnesi.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import { createElement, useEffect, useMemo, useState, useTransition, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { sahne, sahteOrtam, turAdi, yazi } from "./helpers/kanca-sahnesi";

function Sayac({ adim }: { adim: number }): ReactNode {
  const [n, setN] = useState(0);
  const iki = useMemo(() => n * 2, [n]);
  return createElement("button", { onClick: () => setN((x) => x + adim) }, `${n}/${iki}`);
}

test("durum: işleyici durumu değiştirince bileşen yeniden çizilir; prop değişince yeni değer okunur", () => {
  const s = sahne(Sayac, { adim: 1 });
  const dugme = () => s.tek((e) => e.type === "button");
  assert.equal(yazi(dugme()), "0/0");
  (dugme().props.onClick as () => void)();
  assert.equal(yazi(dugme()), "1/2");
  s.ciz({ adim: 5 });
  (dugme().props.onClick as () => void)();
  assert.equal(yazi(dugme()), "6/12");
});

test("etki: bağımlılık değişince önce eskisinin temizliği, sonra yenisi; kaldırınca temizlik", () => {
  const gunluk: string[] = [];
  function E({ k }: { k: string }) {
    useEffect(() => {
      gunluk.push(`kur ${k}`);
      return () => void gunluk.push(`sök ${k}`);
    }, [k]);
    return null;
  }
  const s = sahne(E, { k: "a" });
  s.ciz({ k: "a" });
  s.ciz({ k: "b" });
  s.kaldir();
  assert.deepEqual(gunluk, ["kur a", "sök a", "kur b", "sök b"]);
});

test("geçiş: bekle() söz bitene dek bekler, bekleme durumu çizime yansır; portal ve alt bileşen adı okunur", async () => {
  let coz: () => void = () => {};
  function G() {
    const [pending, start] = useTransition();
    const [bitti, setBitti] = useState(false);
    return createElement(
      "div",
      null,
      createElement("button", {
        disabled: pending,
        onClick: () =>
          start(async () => {
            await new Promise<void>((r) => (coz = r));
            setBitti(true);
          }),
      }),
      bitti ? createPortal(createElement(Sayac, { adim: 1 }), { nodeType: 1 } as unknown as Element) : null,
    );
  }
  const s = sahne(G, {});
  const dugme = () => s.tek((e) => e.type === "button");
  (dugme().props.onClick as () => void)();
  assert.equal(dugme().props.disabled, true);
  const bekle = s.bekle();
  coz();
  await bekle;
  assert.equal(dugme().props.disabled, false);
  assert.equal(s.portallar().length, 1);
  assert.deepEqual(s.bul((e) => turAdi(e) === "Sayac").length, 1);
});

test("geçiş (React 19): eylemin eşzamanlı bölümündeki durum eylem bitince, await'ten sonraki hemen; dışarıdaki hemen", async () => {
  let bitir = () => {};
  const kayit: string[] = [];
  function Liste(): ReactNode {
    const [disari, setDisari] = useState("yok");
    const [ici, setIci] = useState("yok");
    const [sonra, setSonra] = useState("yok");
    const [, start] = useTransition();
    kayit.push(`${disari}/${ici}/${sonra}`);
    return createElement("button", {
      onClick: () => {
        setDisari("var");
        start(async () => {
          setIci("var");
          await new Promise<void>((r) => (bitir = r));
          setSonra("var");
          await new Promise((r) => setImmediate(r));
        });
      },
    });
  }
  const s = sahne(Liste, {});
  (s.tek((e) => e.type === "button").props.onClick as () => void)();
  assert.equal(kayit.at(-1), "var/yok/yok", "geçişin içindeki güncelleme bekler");
  bitir();
  await new Promise((r) => setImmediate(r));
  assert.equal(kayit.at(-1), "var/yok/var", "await'ten sonraki hemen");
  await s.bekle();
  assert.equal(kayit.at(-1), "var/var/var", "eylem bitince geçişinki de");
});

test("sahte ortam: dinleyiciler gerçek EventTarget'ta; açık dinleyici sayısı; eski hâline döner", () => {
  const o = sahteOrtam({ window: { innerWidth: 390 } });
  try {
    let n = 0;
    const fn = () => void n++;
    window.addEventListener("resize", fn);
    window.dispatchEvent(new Event("resize"));
    assert.equal(n, 1);
    assert.equal(o.acik(), 1);
    window.removeEventListener("resize", fn);
    assert.equal(o.acik(), 0);
    assert.equal(window.innerWidth, 390);
  } finally {
    o.kaldir();
  }
  assert.equal(typeof (globalThis as { window?: unknown }).window, "undefined");
});
