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
