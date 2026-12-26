import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

import { ESKI_INDIR_YOLU } from "../src/lib/asilpos/eski-adlar";
import { DIL_CEREZI, DIL_SCRIPT, dilCereziMetni, girisOncesiYol, OTURUM_DILI_CEREZI, oturumDiliCereziMetni } from "../src/lib/dil/cerez";

/** Dil çerezleri (docs/DIL.md › Ortak cihaz): giriş sayfasının dili cihazın, panelin dili kişinindir; ikisi karışmaz */

/** Boyamadan önceki betiği tarayıcısız çalıştırır; `<html lang>`'ın son değeri döner */
function lang(pathname: string, cookie: string): string {
  const document = { cookie, documentElement: { lang: "tr" } };
  vm.runInNewContext(DIL_SCRIPT, { location: { pathname }, document, RegExp });
  return document.documentElement.lang;
}

const GIRIS_EN = `${DIL_CEREZI}=en`;
const OTURUM_EN = `${OTURUM_DILI_CEREZI}=en`;

test("girişten önceki sayfalar cihazın giriş dilini, panel oturumun dilini okur", () => {
  for (const y of ["/giris", "/giris/iki-adim", "/davet", "/yonetim/giris", "/yonetim/parola", "/asilpos/indir/abc", `${ESKI_INDIR_YOLU}/abc`]) {
    assert.ok(girisOncesiYol(y), y);
    assert.equal(lang(y, GIRIS_EN), "en", y);
    assert.equal(lang(y, OTURUM_EN), "tr", `${y}: oturumun dili burada okunmaz`);
  }
  for (const y of ["/panel", "/panel/bugun", "/panel/magaza/satis", "/yonetim", "/baglan", "/giriscik"]) {
    assert.ok(!girisOncesiYol(y), y);
    assert.equal(lang(y, OTURUM_EN), "en", y);
    assert.equal(lang(y, GIRIS_EN), "tr", `${y}: giriş dili panelde okunmaz`);
  }
});

test("çerez yoksa ya da bozuksa sayfa Türkçe kalır; QR menüsü hiç değişmez", () => {
  for (const c of ["", "baska=en", `${OTURUM_DILI_CEREZI}=sw`, `${OTURUM_DILI_CEREZI}=enx`, `x${OTURUM_DILI_CEREZI}=en`, `${DIL_CEREZI}=EN`]) {
    assert.equal(lang("/panel", c), "tr", c);
    assert.equal(lang("/giris", c), "tr", c);
  }
  assert.equal(lang("/menu", `${GIRIS_EN}; ${OTURUM_EN}`), "tr");
  assert.equal(lang("/menu/tuzla", `${GIRIS_EN}; ${OTURUM_EN}`), "tr");
  assert.equal(lang("/panel", `a=1; ${OTURUM_EN}; b=2`), "en");
});

test("önceden çizilen iskeletin adı İngilizce sayfada HTML geldikçe düzelir; Türkçe sayfada gözlemci hiç kurulmaz", () => {
  /** Sayfayı parça parça getirir; iskeletlerin son adı ve gözlemcinin durumu */
  function yukle(cookie: string) {
    const iskelet = (ad: string | null, mesgul = true) => ({ ad, mesgul, setAttribute(_: string, v: string) { this.ad = v; } });
    const dugumler: ReturnType<typeof iskelet>[] = [];
    let bildir: (() => void) | null = null;
    let bitince: (() => void) | null = null;
    let kurulan = 0;
    class MutationObserver {
      constructor(f: () => void) { kurulan++; bildir = f; }
      observe() {}
      disconnect() { bildir = null; }
    }
    const document = {
      cookie,
      documentElement: { lang: "tr" },
      addEventListener: (ad: string, f: () => void) => { assert.equal(ad, "DOMContentLoaded"); bitince = f; },
      querySelectorAll: (secici: string) => {
        assert.equal(secici, '[aria-busy][aria-label="Yükleniyor"]');
        return dugumler.filter((d) => d.mesgul && d.ad === "Yükleniyor");
      },
    };
    vm.runInNewContext(DIL_SCRIPT, { location: { pathname: "/panel" }, document, RegExp, MutationObserver });
    const gelir = (...d: ReturnType<typeof iskelet>[]) => { dugumler.push(...d); bildir?.(); };
    return { iskelet, gelir, bitir: () => bitince?.(), dugumler, kurulan: () => kurulan, acik: () => bildir !== null };
  }
  const en = yukle(OTURUM_EN);
  en.gelir(en.iskelet("Yükleniyor"), en.iskelet("Yükleniyor", false), en.iskelet("Kişinin yazdığı"));
  assert.deepEqual(en.dugumler.map((d) => d.ad), ["Loading", "Yükleniyor", "Kişinin yazdığı"], "yalnız iskeletin adı");
  en.gelir(en.iskelet("Yükleniyor"));
  assert.equal(en.dugumler.at(-1)!.ad, "Loading");
  en.bitir();
  assert.equal(en.acik(), false, "belge bitince durur");
  for (const c of ["", `${OTURUM_DILI_CEREZI}=tr`]) {
    const tr = yukle(c);
    tr.gelir(tr.iskelet("Yükleniyor"));
    assert.deepEqual([tr.kurulan(), tr.dugumler[0].ad], [0, "Yükleniyor"], c);
  }
});

test("oturum dilinin aynası yalnız gerektiğinde yazılır: Türkçe gören kişide çerez oluşmaz", () => {
  assert.equal(oturumDiliCereziMetni("", "tr", true), null);
  assert.equal(oturumDiliCereziMetni(OTURUM_EN, "en", true), null);
  assert.match(oturumDiliCereziMetni("", "en", true) ?? "", /^ladmin-oturum-dil=en; Path=\/; Max-Age=\d+; SameSite=Lax; Secure$/);
  assert.match(oturumDiliCereziMetni(OTURUM_EN, "tr", false) ?? "", /^ladmin-oturum-dil=; Path=\/; Max-Age=0; SameSite=Lax$/);
  assert.match(dilCereziMetni("en", false), /^ladmin-dil=en; Path=\/; Max-Age=31536000; SameSite=Lax$/);
});

test("giriş sayfasının dili cihazındır: davet ve parola sayfasından geçişte de adres dil taşımaz, giriş sayfası adresteki dili okumaz", () => {
  const oku = (yol: string) => readFileSync(new URL(`../src/app/${yol}`, import.meta.url), "utf8");
  for (const d of ["davet/problem.tsx", "davet/set-password-form.tsx"]) {
    const adresler = [...oku(d).matchAll(/(?:href=|router\.replace\()(\S+?)[\s,)>]/g)].map((x) => x[1]);
    assert.ok(adresler.length, d);
    for (const a of adresler) assert.match(a, /^"\/giris(\?parola=yeni)?"$/, d);
  }
  assert.doesNotMatch(oku("giris/page.tsx"), /searchParams/);
});
