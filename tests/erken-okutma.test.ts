// Sayfa hazır olmadan okutulan barkod kaybolmaz (docs/MAGAZA-STOK.md › Kuyruk): betikler inmeden basılan tuşlar kancaya
// (use-barkod-okuyucu.ts) aynı sırayla geçer; IndexedDB'siz telefonda aynı anda yazılan okutmalar birbirini ezmez.
// Tarayıcı yok, kutu ve olaylar benzetim. Gerçek tarayıcı: scripts/magaza-okutma-kabugu-e2e.ts (5. senaryo).
// Çalıştırma: npx tsx --test tests/erken-okutma.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";

import { useBarkodOkuyucu } from "../src/components/barkod/use-barkod-okuyucu";
import type { IslemSonucu } from "../src/lib/barkod/okutma";
import { ARALIK_UST_MS, EN_AZ_UZUNLUK, GEC_SONEK_MS } from "../src/lib/barkod/algilayici";
import { depoAc } from "../src/components/magaza/sayim-depo";
import { ERKEN_OKUTMA_SCRIPT } from "../src/lib/perakende/erken-okutma";
import { okutmaSayfasi } from "../src/lib/perakende/okutma-kabugu";

import { sahne, sahteOrtam, type SahteOrtam } from "./helpers/kanca-sahnesi";

const HAVLU = "8680000000013";
const TEPSI = "8680000000044";
const g = globalThis as Record<string, unknown>;

// ---------------------------------------------------------------- Benzetim: kutu, olaylar, sayfa

class Oge extends EventTarget {
  isConnected = true;
  /** Görünmeyen öğenin (React'in gizli parçası) offsetParent'ı yoktur */
  offsetParent: unknown = {};
  constructor(readonly tagName: string) {
    super();
  }
  matches(secici: string) {
    return secici.endsWith(" [data-barkod-kutusu]") && okuyucuAcik && this.tagName === "INPUT" && !(this as unknown as Kutu).baska;
  }
  closest(secici: string) {
    return this.matches(` ${secici}`) ? this : null;
  }
  getAttribute() {
    return null;
  }
}
class Kutu extends Oge {
  type = "text";
  selectionStart = 0;
  selectionEnd = 0;
  #deger = "";
  constructor(readonly baska = false) {
    super("INPUT");
  }
  get value() {
    return this.#deger;
  }
  set value(v: string) {
    this.#deger = v;
    this.selectionStart = this.selectionEnd = v.length;
  }
  setSelectionRange(a: number, b: number) {
    [this.selectionStart, this.selectionEnd] = [a, b];
  }
  setRangeText(x: string, a: number, b: number) {
    this.value = this.#deger.slice(0, a) + x + this.#deger.slice(b);
  }
  focus() {
    odakla(this);
  }
}
const odakla = (o: Oge) => void ((ortam.document as unknown as { activeElement: Oge }).activeElement = o);
class Girdi extends Event {
  data: string | null;
  inputType: string;
  constructor(tur: string, o: EventInit & { data?: string | null; inputType?: string } = {}) {
    super(tur, o);
    this.data = o.data ?? null;
    this.inputType = o.inputType ?? "";
  }
}

class Tus extends Event {
  key: string;
  constructor(tur: string, o: EventInit & { key: string }) {
    super(tur, o);
    this.key = o.key;
  }
}

let ortam: SahteOrtam;
let govde: Oge;
let kutu: Kutu;
/** Sayfada okutma ekranı var mı, okuyucusu açık mı */
let ekranVar = true;
let okuyucuAcik = true;
let gozcu: (() => void) | null = null;
let konum = { pathname: "" };
const eski: Record<string, unknown> = {};

beforeEach(() => {
  ortam = sahteOrtam();
  [govde, kutu, ekranVar, okuyucuAcik, gozcu] = [new Oge("BODY"), new Kutu(), true, true, null];
  kutu.offsetParent = null;
  Object.assign(ortam.document, {
    body: govde,
    activeElement: govde,
    querySelector: (s: string) => (!ekranVar ? null : !s.includes("data-barkod-kutusu") ? govde : okuyucuAcik ? kutu : null),
  });
  const sahte = { Element: Oge, HTMLElement: Oge, HTMLInputElement: Kutu, HTMLTextAreaElement: class {}, HTMLSelectElement: class {}, InputEvent: Girdi, KeyboardEvent: Tus };
  for (const [ad, d] of Object.entries(sahte)) [eski[ad], g[ad]] = [g[ad], d];
});
afterEach(() => {
  ortam.kaldir();
  for (const [ad, d] of Object.entries(eski)) g[ad] = d;
});

/** Sayfanın başındaki betik */
const betik = (pathname = "/panel/magaza/sayim/7") =>
  new Function("window", "document", "location", "MutationObserver", ERKEN_OKUTMA_SCRIPT)(
    ortam.window,
    ortam.document,
    (konum = { pathname }),
    class {
      constructor(f: () => void) {
        gozcu = f;
      }
      observe() {}
      disconnect() {
        gozcu = null;
      }
    },
  );
/** Kutu ekranda göründü */
const gorun = () => {
  kutu.offsetParent = {};
  gozcu?.();
};
const odaktaki = () => (ortam.document as unknown as { activeElement: Oge }).activeElement;
const alan = (e: Event, zaman: number) => {
  Object.defineProperty(e, "target", { value: odaktaki() });
  Object.defineProperty(e, "timeStamp", { value: zaman });
  return e;
};
/** Tuşa basılır; yutulmazsa karakter odaktaki kutuya düşer. Durduruldu mu (Tab odağı taşımaz, Enter düğmeye basmaz) */
const tusla = (key: string, zaman: number) => {
  const e = alan(Object.assign(new Event("keydown", { cancelable: true }), { key, keyCode: 0, shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, isComposing: false, repeat: false }), zaman);
  const hedef = odaktaki();
  ortam.window.dispatchEvent(e);
  if (!e.defaultPrevented && key.length === 1 && hedef instanceof Kutu) hedef.setRangeText(key, hedef.selectionStart, hedef.selectionEnd);
  if (!e.defaultPrevented && key === "Backspace" && hedef instanceof Kutu) hedef.value = hedef.value.slice(0, -1);
  return e.defaultPrevented;
};
const okut = (kod: string, zaman: number, sonek: string | null = "Enter") => {
  [...kod].forEach((c, i) => tusla(c, zaman + i * 5));
  return sonek !== null && tusla(sonek, zaman + kod.length * 5);
};
/** DataWedge'in dize biçimi: metin odaktaki kutuya, odak düğmedeyse imlecin kaldığı okutma kutusuna tek seferde girer */
const dizeyle = (kod: string, zaman: number, cancelable = true, sonek = "Enter") => {
  const hedef = odaktaki() instanceof Kutu ? odaktaki() : kutu;
  const e = alan(new Girdi("beforeinput", { data: kod, inputType: "insertText", cancelable }), zaman);
  ortam.window.dispatchEvent(e);
  if (!e.defaultPrevented && hedef instanceof Kutu) hedef.setRangeText(kod, hedef.selectionStart, hedef.selectionEnd);
  return tusla(sonek, zaman + 2);
};
/** Ekran dinlemeye başlar. `bekletilen`: ekran hazır olana kadar okutmaların biriktiği sıra */
const ekran = (bekletilen?: { current: IslemSonucu[] | null }) => {
  const alinan: string[] = [];
  const s = sahne(() => {
    useBarkodOkuyucu({ etkin: true, bekletilen, onOkut: (o) => void alinan.push(o.kod), onHata: (h) => void alinan.push(`hata:${h.kod}`), tekrarSustur: false, ses: false, titresim: false });
    return null;
  }, {});
  return { alinan, kaldir: () => s.kaldir() };
};
const sessizlik = () => new Promise((r) => setTimeout(r, 200));

// ---------------------------------------------------------------- Testler

test("betikler inmeden okutulanlar ekran açılınca sırayla ve birer kez gelir; kutuda barkod kalmaz", () => {
  betik();
  okut(HAVLU, 1000);
  gorun();
  assert.equal(odaktaki(), kutu, "kutu görünür görünmez odakta: dize biçimi boşluğa gitmesin");
  okut(HAVLU, 1300);
  okut(TEPSI, 1600);
  dizeyle(HAVLU, 1900);
  dizeyle(TEPSI, 2200, false);
  const e = ekran();
  assert.deepEqual(e.alinan, [HAVLU, HAVLU, TEPSI, HAVLU, TEPSI]);
  assert.equal(kutu.value, "");
  e.kaldir();
  const yeniden = ekran();
  assert.deepEqual(yeniden.alinan, [], "bir daha işlenmez");
  okut(TEPSI, 3000);
  assert.deepEqual(yeniden.alinan, [TEPSI]);
  yeniden.kaldir();
});

test("sayfa tam okutmanın ortasında hazır olursa kod bölünmez", () => {
  for (const n of [1, 2, 5, 12, 13]) {
    betik();
    gorun();
    okut(TEPSI, 1000);
    [...HAVLU].slice(0, n).forEach((c, i) => tusla(c, 1300 + i * 5));
    const e = ekran();
    [...HAVLU].slice(n).forEach((c, i) => tusla(c, 1300 + (n + i) * 5));
    tusla("Enter", 1300 + 65);
    assert.deepEqual([e.alinan, kutu.value], [[TEPSI, HAVLU], ""], `${n} karakter önce`);
    e.kaldir();
  }
});

test("ekran saklanan bölümü geri getirene kadar okutmalar sırayla bekler; arada kutuda barkod kalmaz", () => {
  betik();
  gorun();
  okut(HAVLU, 1000);
  [...TEPSI].slice(0, 6).forEach((c, i) => tusla(c, 1300 + i * 5));
  const bekletilen: { current: IslemSonucu[] | null } = { current: [] };
  const e = ekran(bekletilen);
  [...TEPSI].slice(6).forEach((c, i) => tusla(c, 1330 + i * 5));
  tusla("Enter", 1365);
  assert.deepEqual([e.alinan, kutu.value], [[], ""]);
  assert.deepEqual(bekletilen.current?.map((x) => x.tur === "okundu" && x.okutma.kod), [HAVLU, TEPSI]);
  bekletilen.current = null;
  okut(HAVLU, 1700);
  assert.deepEqual(e.alinan, [HAVLU]);
  e.kaldir();
});

test("son eksiz okuyucunun kodu da gelir; elle yazılan kutuda kalır", async () => {
  betik();
  gorun();
  [..."12"].forEach((c, i) => tusla(c, 1000 + i * 150));
  okut(HAVLU, 1500, null);
  const e = ekran();
  await sessizlik();
  assert.deepEqual([e.alinan, kutu.value], [[HAVLU], "12"]);
  e.kaldir();
});

test("başka kutuya yazılan karışmaz; okutma ekranı olmayan sayfada tuş saklanmaz", () => {
  betik();
  const not = new Kutu(true);
  not.focus();
  okut(HAVLU, 1000);
  gorun();
  assert.equal(odaktaki(), not, "yazan kişinin odağı alınmaz");
  const e = ekran();
  assert.deepEqual([e.alinan, not.value], [[], HAVLU]);
  e.kaldir();

  // Okuyucusu kapalı mağaza: kutu tarayıcınındır, tuşları tutulmaz
  okuyucuAcik = false;
  betik();
  kutu.focus();
  okut(HAVLU, 1500);
  assert.equal(kutu.value, HAVLU);
  kutu.value = "";
  odakla(new Oge("BUTTON"));
  assert.deepEqual([dizeyle(HAVLU, 1700), okut(TEPSI, 1800), kutu.value], [false, false, HAVLU]);
  okuyucuAcik = true;

  // Kapanmış belge: sonradan yeniden açılırsa eski tuşlar okutma olmasın
  odakla(govde);
  ekranVar = false;
  betik();
  okut(HAVLU, 2000);
  ortam.document.dispatchEvent(new Event("DOMContentLoaded"));
  okut(TEPSI, 2300);
  const k = ekran();
  assert.deepEqual(k.alinan, []);
  k.kaldir();
});

test("betik yalnız belgenin okutma sayfasında dinler: kafenin ve öbür sayfaların tuşlarına karışmaz", () => {
  for (const yol of ["/panel/magaza/sayim/7", "/panel/magaza/mal-kabul/7/", "/panel/magaza/stok-cikisi/12", "/panel/magaza/depo-transferi/3", "/panel/magaza/sayim", "/panel/magaza/sayim/7/dosya", "/panel/magaza/urunler/7", "/panel", "/menu", "/giris"]) {
    const once = ortam.acik();
    betik(yol);
    assert.equal(ortam.acik() > once, okutmaSayfasi(yol) !== null, yol);
    (ortam.window.__erkenOkutma as (() => unknown) | undefined)?.();
    delete ortam.window.__erkenOkutma;
  }
  const kok = readFileSync(join(__dirname, "..", "src/app/layout.tsx"), "utf8");
  assert.match(kok, /<head>[\s\S]*__html: ERKEN_OKUTMA_SCRIPT[\s\S]*<\/head>/);
});

test("IndexedDB'siz telefonda aynı anda yazılan okutmalar birbirini ezmez", async () => {
  const kayit = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => kayit.get(k) ?? null, setItem: (k: string, v: string) => void kayit.set(k, v) } });
  const yaz = async (x: string) => (await depoAc()).degistir("k", (l) => [...((l as string[] | undefined) ?? []), x]);
  await Promise.all(["a", "b", "c"].map(yaz));
  assert.deepEqual(await (await depoAc()).oku("k"), ["a", "b", "c"]);
});

test("React etkileri bir tuşun ortasında çalıştırırsa o okutma iki kez sayılmaz: tuş kutunun dinleyicisine gitmez", () => {
  betik();
  gorun();
  // Betikten sonra kurulan her dinleyici (React'inki, kutununki) aynı tuşu görürdü
  let gorulen = 0;
  for (const tur of ["keydown", "beforeinput"]) ortam.window.addEventListener(tur, () => void gorulen++, { capture: true });
  okut(HAVLU, 1000);
  dizeyle(TEPSI, 1300);
  assert.equal(gorulen, 0);
  const e = ekran();
  assert.deepEqual([e.alinan, kutu.value], [[HAVLU, TEPSI], ""]);
  e.kaldir();

  // Kutu daha görünmeden: karakter gövdeye gider, etki onun ortasında çalışınca da bir kez sayılır
  betik();
  odakla(govde);
  let f: ReturnType<typeof ekran> | undefined;
  [...HAVLU].forEach((c, i) => {
    if (i === 12) ortam.window.addEventListener("keydown", () => (f ??= ekran()), { capture: true, once: true });
    tusla(c, 2000 + i * 5);
  });
  tusla("Enter", 2065);
  assert.deepEqual(f?.alinan, [HAVLU]);
  f?.kaldir();
});

test("odak düğmedeyken dize biçiminde gelen okutma da sayılır: barkod kutuya, son eki düğmeye gitmez", () => {
  betik();
  gorun();
  odakla(new Oge("BUTTON"));
  assert.equal(dizeyle(HAVLU, 1000), true, "Enter düğmeye basmaz");
  dizeyle(TEPSI, 1300, true, "Tab");
  assert.equal(kutu.value, "");
  // Kancanın saymadığı metin tutulmaz
  assert.equal(dizeyle("1234567890", 1600), false);
  assert.equal(kutu.value, "1234567890");
  kutu.value = "";
  const e = ekran();
  assert.deepEqual([e.alinan, kutu.value], [[HAVLU, TEPSI], ""]);
  e.kaldir();
});

test("Tab son ekli okutmanın Tab'ı odağı taşımaz; klavyeyle gezinenin Tab'ı taşır", () => {
  betik();
  gorun();
  assert.equal(tusla("Tab", 500), false, "okutma yok");
  assert.deepEqual([okut(HAVLU, 1000, "Tab"), okut(TEPSI, 1300, "Tab"), dizeyle(HAVLU, 1600, true, "Tab")], [true, true, true]);
  assert.equal(tusla("Tab", 2600), false, "okutmadan sonra gezinen");
  [..."1234567"].forEach((c, i) => tusla(c, 3000 + i * 150));
  assert.equal(tusla("Tab", 3950), false, "elle yazdıktan sonra gezinen");
  assert.deepEqual([EN_AZ_UZUNLUK, GEC_SONEK_MS, ARALIK_UST_MS * (EN_AZ_UZUNLUK - 1)], [6, 300, 175], "betikteki eşikler");
  const e = ekran();
  assert.deepEqual([e.alinan, kutu.value], [[HAVLU, TEPSI, HAVLU], "1234567"]);
  e.kaldir();
});

test("başka belgeye geçilince öncekinde okutulan ona yazılmaz, geri dönülünce de", () => {
  betik("/panel/magaza/sayim/7");
  gorun();
  okut(HAVLU, 1000);
  konum.pathname = "/panel/magaza/sayim/8";
  const sekiz = ekran();
  assert.deepEqual(sekiz.alinan, []);
  sekiz.kaldir();
  konum.pathname = "/panel/magaza/sayim/7";
  const yedi = ekran();
  assert.deepEqual(yedi.alinan, []);
  yedi.kaldir();
});

test("hazır olmadan elle yazılan sırasıyla işlenir: silinen karakter ve Enter yerinde", () => {
  betik();
  gorun();
  const gonderilen: string[] = [];
  kutu.addEventListener("keydown", (e) => {
    if ((e as Tus).key !== "Enter") return;
    gonderilen.push(kutu.value);
    kutu.value = "";
  });
  const yaz = (tuslar: string[], zaman: number) => tuslar.forEach((k, i) => tusla(k, zaman + i * 150));
  yaz([..."12", "Backspace", "3", "Enter"], 1000);
  yaz([..."45"], 3000);
  const e = ekran();
  assert.deepEqual([e.alinan, gonderilen, kutu.value], [[], ["13"], "45"]);
  e.kaldir();
});

test("tuşu yazmayan olay (otomatik doldurma, eklenti) ve sayfanın kendisine gelen olay saklanmaz, ekranı düşürmez", async () => {
  betik();
  gorun();
  const hatalar: unknown[] = [];
  const yakala = (h: unknown) => void hatalar.push(h);
  // Node'un EventTarget'ı dinleyicinin hatasını sonraki turda sürece atar
  process.on("uncaughtException", yakala);
  try {
    for (const [hedef, ek] of [
      [kutu, {}],
      [{}, { key: "a" }],
    ] as const) {
      const e = Object.assign(new Event("keydown", { cancelable: true }), ek);
      Object.defineProperty(e, "target", { value: hedef });
      ortam.window.dispatchEvent(e);
    }
    await new Promise((r) => setTimeout(r, 5));
  } finally {
    process.removeListener("uncaughtException", yakala);
  }
  assert.deepEqual(hatalar, []);
  assert.deepEqual((ortam.window as unknown as { __erkenOkutma: () => unknown[] }).__erkenOkutma(), []);
});
